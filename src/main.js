import { initModal, showAlert, showConfirm, showEncodingPrompt } from './utils/modal.js';
import { DBFHandler } from './core/dbf-handler.js';
import { initEditor, destroyEditor, getEditorInstance, triggerToolbarUpdate } from './core/editor.js';

// ==========================================
// DOM要素の取得
// ==========================================
const dropZone = document.getElementById('dropZone');
const fileInput = document.getElementById('fileInput');
const headerOpenBtn = document.getElementById('headerOpenBtn');
const uploadSection = document.getElementById('uploadSection');
const editorSection = document.getElementById('editorSection');
const spreadsheetContainer = document.getElementById('spreadsheet');
const closeBtn = document.getElementById('closeBtn');
const saveBtn = document.getElementById('saveBtn');
const encodingSelect = document.getElementById('encodingSelect');
const loading = document.getElementById('loading');
const themeToggleBtn = document.getElementById('themeToggleBtn');
const themeToggleIcon = document.getElementById('themeToggleIcon');
const themeColorMeta = document.getElementById('themeColorMeta');
const currentFileBadge = document.getElementById('currentFileBadge');
const currentFileNameEl = document.getElementById('currentFileName');
const statusEncodingEl = document.getElementById('statusEncoding');
const globalDropOverlay = document.getElementById('globalDropOverlay');
const installAppBtn = document.getElementById('installAppBtn');

let currentFileName = '';
let originalFields = [];
let dragCounter = 0;

function showLoading() { loading.classList.remove('hidden'); }
function hideLoading() { loading.classList.add('hidden'); }

// ==========================================
// テーマ・ステータス同期
// ==========================================
function applyTheme(theme) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = resolved;
    if (themeToggleIcon) {
        themeToggleIcon.textContent = resolved === 'dark' ? 'light_mode' : 'dark_mode';
    }
    if (themeColorMeta) {
        themeColorMeta.setAttribute('content', resolved === 'dark' ? '#111827' : '#ffffff');
    }
    try {
        localStorage.setItem('dbf-editor-theme', resolved);
    } catch {
        // ストレージ利用不可時はメモリ上の状態のみ維持
    }
}

function initTheme() {
    let initial = document.documentElement.dataset.theme || 'light';
    try {
        const stored = localStorage.getItem('dbf-editor-theme');
        if (stored === 'dark' || stored === 'light') {
            initial = stored;
        }
    } catch {
        // 無視
    }
    applyTheme(initial);

    if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', () => {
            const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
            applyTheme(current === 'dark' ? 'light' : 'dark');
        });
    }
}

function syncEncodingLabel() {
    if (!statusEncodingEl || !encodingSelect) return;
    statusEncodingEl.textContent = encodingSelect.value === '932' ? 'Shift-JIS' : 'UTF-8';
}

function setDragActive(active) {
    if (!uploadSection.classList.contains('hidden')) {
        dropZone.classList.toggle('is-dragover', active);
        if (globalDropOverlay) globalDropOverlay.classList.add('hidden');
    } else if (!editorSection.classList.contains('hidden')) {
        dropZone.classList.remove('is-dragover');
        if (globalDropOverlay) globalDropOverlay.classList.toggle('hidden', !active);
    }
}

function isFileDrag(e) {
    return Boolean(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
}

// ==========================================
// PWA インストール & ファイル関連付け起動
// ==========================================
function isRunningStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function initPwaInstall() {
    let deferredInstallPrompt = null;

    if (isRunningStandalone() && installAppBtn) {
        installAppBtn.classList.add('hidden');
    }

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        if (!isRunningStandalone() && installAppBtn) {
            installAppBtn.classList.remove('hidden');
        }
    });

    installAppBtn?.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        installAppBtn.disabled = true;
        try {
            await promptEvent.prompt();
            await promptEvent.userChoice;
        } finally {
            installAppBtn.disabled = false;
            installAppBtn.classList.add('hidden');
        }
    });

    window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        installAppBtn?.classList.add('hidden');
    });

    const standaloneMql = window.matchMedia('(display-mode: standalone)');
    standaloneMql.addEventListener?.('change', (e) => {
        if (e.matches) {
            installAppBtn?.classList.add('hidden');
        }
    });
}

function initLaunchQueue() {
    if ('launchQueue' in window && typeof window.launchQueue.setConsumer === 'function') {
        window.launchQueue.setConsumer(async (launchParams) => {
            if (!launchParams?.files?.length) return;
            try {
                const file = await launchParams.files[0].getFile();
                if (!file) return;
                if (!editorSection.classList.contains('hidden')) {
                    showConfirm("編集中のデータは破棄されます。\n新しいファイルを開きますか？", () => {
                        handleFileSelection(file);
                    });
                } else {
                    handleFileSelection(file);
                }
            } catch (err) {
                console.error(err);
                showAlert("ファイルの読み込み中にエラーが発生しました。\n" + err.message);
            }
        });
    }
}

// ==========================================
// 初期化
// ==========================================
initModal();
initTheme();
syncEncodingLabel();
initPwaInstall();
initLaunchQueue();

// ツールバーの更新をキー操作やクリックにもバインド
document.addEventListener('keyup', () => triggerToolbarUpdate(spreadsheetContainer));
document.addEventListener('mouseup', () => triggerToolbarUpdate(spreadsheetContainer));

if (encodingSelect) {
    encodingSelect.addEventListener('change', syncEncodingLabel);
}

// ==========================================
// イベントリスナーの登録
// ==========================================
headerOpenBtn.addEventListener('click', () => {
    if (!editorSection.classList.contains('hidden')) {
        showConfirm("編集中のデータは破棄されます。\n新しいファイルを開きますか？", () => {
            fileInput.value = '';
            fileInput.click();
        });
    } else {
        fileInput.value = '';
        fileInput.click();
    }
});

dropZone.addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
});

dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.value = '';
        fileInput.click();
    }
});

fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) handleFileSelection(e.target.files[0]);
});

// ファイルが既に開かれている状態でもドロップで開けるように、body全体にイベントを張る
document.body.addEventListener('dragenter', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragCounter++;
    setDragActive(true);
});

document.body.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
});

document.body.addEventListener('dragleave', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) {
        setDragActive(false);
    }
});

document.body.addEventListener('drop', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragCounter = 0;
    setDragActive(false);

    if (e.dataTransfer.files.length > 0) {
        const file = e.dataTransfer.files[0];
        if (!editorSection.classList.contains('hidden')) {
            showConfirm("編集中のデータは破棄されます。\n新しいファイルを開きますか？", () => {
                handleFileSelection(file);
            });
        } else {
            handleFileSelection(file);
        }
    }
});

document.body.addEventListener('dragend', () => {
    dragCounter = 0;
    setDragActive(false);
});

function handleFileSelection(file) {
    if (!file.name.toLowerCase().endsWith('.dbf')) {
        showAlert("DBFファイルを選択してください。");
        return;
    }
    const currentEncoding = encodingSelect.value || '932';
    showEncodingPrompt(currentEncoding, (selectedEncoding) => {
        // UIのセレクトボックスとステータス表示も合わせて変更しておく
        encodingSelect.value = selectedEncoding;
        syncEncodingLabel();
        processFile(file, selectedEncoding);
    });
}

saveBtn.addEventListener('click', saveDbfFile);
closeBtn.addEventListener('click', closeEditor);

// ==========================================
// ファイル操作・UI制御
// ==========================================
async function readFileAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = e => resolve(e.target.result);
        reader.onerror = () => reject(new Error("ファイルの読み込みに失敗しました"));
        reader.readAsArrayBuffer(file);
    });
}

async function processFile(file, encoding) {
    currentFileName = file.name;
    showLoading();

    try {
        const arrayBuffer = await readFileAsArrayBuffer(file);
        const parsed = DBFHandler.parse(arrayBuffer, encoding);

        originalFields = parsed.fields;
        let tableData = parsed.data;

        // データが空の場合の安全対策（1行分だけ空枠を作る）
        if (tableData.length === 0) {
            tableData = [Array(originalFields.length).fill("")];
        }

        // 先に画面を切り替えてから初期化（JSpreadsheetが正しいサイズを計算できるようにするため）
        uploadSection.classList.add('hidden');
        editorSection.classList.remove('hidden');

        // 保存・閉じるボタン・ファイル名バッジを表示
        saveBtn.classList.remove('hidden');
        closeBtn.classList.remove('hidden');
        if (currentFileBadge && currentFileNameEl) {
            currentFileNameEl.textContent = currentFileName;
            currentFileBadge.classList.remove('hidden');
        }
        syncEncodingLabel();

        // エディタを初期化
        initEditor(spreadsheetContainer, tableData, originalFields);

        // 初期表示時のボタン状態反映
        triggerToolbarUpdate(spreadsheetContainer);

    } catch (err) {
        console.error(err);
        showAlert("ファイルの読み込み中にエラーが発生しました。\n" + err.message);
    } finally {
        hideLoading();
    }
}

// 保存処理
function saveDbfFile() {
    const instance = getEditorInstance();
    if (!instance) return;
    showLoading();

    try {
        // 現在のデータを取得
        const data = instance.getData();
        // 現在のヘッダー名を取得
        const headers = instance.getHeaders().split(',');

        // DBFバイナリを生成
        const encoding = encodingSelect.value;
        const blob = DBFHandler.write(data, headers, encoding, originalFields);

        // ダウンロード処理
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = currentFileName || 'export.dbf';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        showAlert("保存が完了しました。");
    } catch (err) {
        console.error(err);
        showAlert("保存中にエラーが発生しました。\n" + err.message);
    } finally {
        hideLoading();
    }
}

// 閉じる処理
function closeEditor() {
    showConfirm("編集中のデータは破棄されます。\nエディタを閉じますか？", () => {
        destroyEditor(spreadsheetContainer);
        fileInput.value = '';
        originalFields = [];
        currentFileName = '';

        editorSection.classList.add('hidden');
        saveBtn.classList.add('hidden');
        closeBtn.classList.add('hidden');
        if (currentFileBadge && currentFileNameEl) {
            currentFileNameEl.textContent = '';
            currentFileBadge.classList.add('hidden');
        }
        uploadSection.classList.remove('hidden');
    });
}
