let customModal, modalContent, modalTitle, modalMessage, modalInput, modalCancel, modalConfirm;
let modalConfirmCallback = null;
let hideModalTimer = null;

export function initModal() {
    customModal = document.getElementById('customModal');
    modalContent = document.getElementById('modalContent');
    modalTitle = document.getElementById('modalTitle');
    modalMessage = document.getElementById('modalMessage');
    modalInput = document.getElementById('modalInput');
    modalCancel = document.getElementById('modalCancel');
    modalConfirm = document.getElementById('modalConfirm');

    // モーダルのイベントリスナー
    modalCancel.addEventListener('click', hideModal);
    customModal.addEventListener('click', (e) => {
        if (e.target === customModal) hideModal();
    });

    modalConfirm.addEventListener('click', () => {
        if (modalConfirmCallback) {
            if (!modalInput.classList.contains('hidden')) {
                modalConfirmCallback(modalInput.value);
            } else {
                modalConfirmCallback();
            }
        }
        hideModal();
    });

    // エンターキーで確定 (IME変換中のEnterは無視する)
    modalInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            if (e.isComposing || e.keyCode === 229) return; // 変換中は発火させない
            e.preventDefault();
            modalConfirm.click();
        }
    });

    // ESCキーでキャンセル (モーダル表示中のみ)
    document.addEventListener('keydown', (e) => {
        if (!customModal.classList.contains('hidden') && e.key === 'Escape') {
            hideModal();
        }
    });
}

export function showModal(title, message, isAlert, isPrompt, defaultValue, callback) {
    if (hideModalTimer) {
        clearTimeout(hideModalTimer);
        hideModalTimer = null;
    }

    modalTitle.textContent = title;
    modalMessage.textContent = message;
    modalConfirmCallback = callback;

    // プロンプト（入力）モードの切り替え
    if (isPrompt) {
        modalInput.value = defaultValue || '';
        modalInput.classList.remove('hidden');
        modalMessage.classList.remove('mb-6');
        modalMessage.classList.add('mb-4');
    } else {
        modalInput.classList.add('hidden');
        modalInput.value = '';
        modalMessage.classList.remove('mb-4');
        modalMessage.classList.add('mb-6');
    }

    // アラートモード（キャンセル非表示、OKのみ）の切り替え
    if (isAlert) {
        modalCancel.style.display = 'none';
        modalConfirm.className = "btn-primary";
    } else {
        modalCancel.style.display = 'inline-flex';
        modalConfirm.className = isPrompt ? "btn-primary" : "btn-danger";
    }

    customModal.classList.remove('hidden');
    // アニメーション用
    requestAnimationFrame(() => {
        customModal.classList.remove('opacity-0');
        modalContent.classList.remove('scale-95');
        if (isPrompt) {
            modalInput.focus();
            modalInput.select(); // 入力しやすいよう全選択
        }
    });
}

export function hideModal() {
    customModal.classList.add('opacity-0');
    modalContent.classList.add('scale-95');
    if (hideModalTimer) {
        clearTimeout(hideModalTimer);
    }
    hideModalTimer = setTimeout(() => {
        customModal.classList.add('hidden');
        modalConfirmCallback = null;
        hideModalTimer = null;
    }, 200);
}

// 呼び出し用ヘルパー関数
export function showAlert(message) { showModal("お知らせ", message, true, false, null, null); }
export function showConfirm(message, callback) { showModal("確認", message, false, false, null, callback); }
export function showPrompt(title, message, defaultValue, callback) { showModal(title, message, false, true, defaultValue, callback); }

// エンコーディング選択モーダル
let encodingModalCallback = null;
let encodingKeyDownHandler = null;
let encodingHideTimer = null;

function createEncodingOptionNodes(title, desc, selected) {
    const body = document.createElement('span');
    body.className = 'encoding-option-body';

    const titleEl = document.createElement('span');
    titleEl.className = 'encoding-option-title';
    titleEl.textContent = title;

    const descEl = document.createElement('span');
    descEl.className = 'encoding-option-desc';
    descEl.textContent = desc;

    body.append(titleEl, descEl);

    const icon = document.createElement('span');
    icon.className = 'material-icons encoding-option-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = selected ? 'check_circle' : 'radio_button_unchecked';

    return [body, icon];
}

export function showEncodingPrompt(defaultEncoding, callback) {
    const encModal = document.getElementById('encodingModal');
    const encContent = document.getElementById('encodingModalContent');
    const btnSjis = document.getElementById('btnEncodingSjis');
    const btnUtf8 = document.getElementById('btnEncodingUtf8');
    const btnCancel = document.getElementById('encodingModalCancel');

    if (encodingHideTimer) {
        clearTimeout(encodingHideTimer);
        encodingHideTimer = null;
    }
    if (encodingKeyDownHandler) {
        document.removeEventListener('keydown', encodingKeyDownHandler);
        encodingKeyDownHandler = null;
    }

    encodingModalCallback = callback;
    let currentSelected = defaultEncoding === '932' ? '932' : 'UTF8';

    const updateVisuals = () => {
        const isSjis = currentSelected === '932';
        btnSjis.className = isSjis ? 'encoding-option-active' : 'encoding-option';
        btnSjis.replaceChildren(...createEncodingOptionNodes('Shift-JIS (日本語)', 'Windows / 従来の業務・GISデータ向け', isSjis));

        btnUtf8.className = !isSjis ? 'encoding-option-active' : 'encoding-option';
        btnUtf8.replaceChildren(...createEncodingOptionNodes('UTF-8', '国際標準・多言語テキスト向け', !isSjis));
    };

    const hide = () => {
        encModal.classList.add('opacity-0');
        encContent.classList.add('scale-95');
        if (encodingKeyDownHandler) {
            document.removeEventListener('keydown', encodingKeyDownHandler);
            encodingKeyDownHandler = null;
        }
        encModal.onclick = null;
        if (encodingHideTimer) {
            clearTimeout(encodingHideTimer);
        }
        encodingHideTimer = setTimeout(() => {
            encModal.classList.add('hidden');
            encodingHideTimer = null;
        }, 200);
    };

    const handleSjis = () => { hide(); if (encodingModalCallback) encodingModalCallback('932'); encodingModalCallback = null; };
    const handleUtf8 = () => { hide(); if (encodingModalCallback) encodingModalCallback('UTF8'); encodingModalCallback = null; };
    const handleCancel = () => { hide(); encodingModalCallback = null; };

    btnSjis.onclick = () => { currentSelected = '932'; updateVisuals(); handleSjis(); };
    btnUtf8.onclick = () => { currentSelected = 'UTF8'; updateVisuals(); handleUtf8(); };
    btnCancel.onclick = handleCancel;
    encModal.onclick = (e) => {
        if (e.target === encModal) handleCancel();
    };

    encodingKeyDownHandler = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (currentSelected === '932') handleSjis();
            else handleUtf8();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            currentSelected = currentSelected === '932' ? 'UTF8' : '932';
            updateVisuals();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            handleCancel();
        }
    };
    document.addEventListener('keydown', encodingKeyDownHandler);

    updateVisuals();
    encModal.classList.remove('hidden');
    requestAnimationFrame(() => {
        encModal.classList.remove('opacity-0');
        encContent.classList.remove('scale-95');
    });
}
