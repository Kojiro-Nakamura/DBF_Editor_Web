import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import {
    DBFHandler,
    MAX_FILE_SIZE,
    MAX_COLUMNS,
    MAX_RECORDS,
    MAX_CELLS
} from '../src/core/dbf-handler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function buildRawDbf({
    version = 0x03,
    numRecords = 0,
    headerBytes = null,
    recordBytes = null,
    fields = [{ name: 'COL1', type: 'C', length: 10, decimal: 0 }],
    extraHeaderBytes = 0,
    includeTerminator = true,
    records = [],
    appendEof = true
} = {}) {
    const computedHeaderBytes = headerBytes ?? (32 + fields.length * 32 + (includeTerminator ? 1 : 0) + extraHeaderBytes);
    const computedRecordSize = recordBytes ?? (1 + fields.reduce((acc, f) => acc + f.length, 0));
    const bodySize = records.reduce((acc, r) => acc + r.length, 0) + (appendEof ? 1 : 0);
    const totalSize = Math.max(computedHeaderBytes + bodySize, 32 + fields.length * 32 + (includeTerminator ? 1 : 0) + extraHeaderBytes);

    const buf = new ArrayBuffer(totalSize);
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);

    view.setUint8(0, version);
    view.setUint32(4, numRecords, true);
    view.setUint16(8, computedHeaderBytes, true);
    view.setUint16(10, computedRecordSize, true);

    let offset = 32;
    for (const f of fields) {
        const nameBytes = new TextEncoder().encode(f.name).slice(0, 11);
        bytes.set(nameBytes, offset);
        view.setUint8(offset + 11, f.type.charCodeAt(0));
        view.setUint8(offset + 16, f.length);
        view.setUint8(offset + 17, f.decimal ?? 0);
        offset += 32;
    }
    if (includeTerminator && offset < totalSize) {
        view.setUint8(offset, 0x0D);
    }

    let bodyOffset = computedHeaderBytes;
    for (const r of records) {
        if (bodyOffset + r.length <= totalSize) {
            bytes.set(r, bodyOffset);
            bodyOffset += r.length;
        }
    }
    if (appendEof && bodyOffset < totalSize) {
        view.setUint8(bodyOffset, 0x1A);
    }
    return buf;
}

function makeFixedRecord(values, fields, deleted = 0x20) {
    const size = 1 + fields.reduce((acc, f) => acc + f.length, 0);
    const arr = new Uint8Array(size);
    arr.fill(0x20);
    arr[0] = deleted;
    let offset = 1;
    fields.forEach((f, i) => {
        const encoded = values[i] instanceof Uint8Array
            ? values[i]
            : new TextEncoder().encode(String(values[i] ?? ''));
        arr.set(encoded.slice(0, f.length), offset);
        offset += f.length;
    });
    return arr;
}

function setupEditorDom() {
    const dom = new JSDOM(`<!DOCTYPE html><html><body>
        <div id="spreadsheet"></div>
        <input id="formulaBar" type="text" disabled>
        <div id="selectedCellLabel">—</div>
        <button id="undoBtn" disabled></button>
        <button id="redoBtn" disabled></button>
        <span id="statusDimensions"></span>
        <div id="statusAverage" class="hidden"><span id="statusAverageVal"></span></div>
        <div id="statusCount" class="hidden"><span id="statusCountVal"></span></div>
        <div id="statusSum" class="hidden"><span id="statusSumVal"></span></div>
        <div id="customModal" class="hidden opacity-0">
            <div id="modalContent" class="scale-95">
                <h3 id="modalTitle"></h3>
                <p id="modalMessage"></p>
                <input id="modalInput" class="hidden">
                <button id="modalCancel"></button>
                <button id="modalConfirm"></button>
            </div>
        </div>
    </body></html>`);

    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Element = dom.window.Element;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.Event = dom.window.Event;
    globalThis.requestAnimationFrame = (cb) => cb();
    return dom;
}

// ==========================================
// 1. DBF Parser Security Tests
// ==========================================
test('DBFHandler.parse rejects invalid input types and invalid encodings', () => {
    assert.throws(() => DBFHandler.parse(null, 'UTF8'));
    assert.throws(() => DBFHandler.parse(new Uint8Array(64), 'UTF8'));
    const validBuf = buildRawDbf();
    assert.throws(() => DBFHandler.parse(validBuf, 'ASCII'));
    assert.throws(() => DBFHandler.parse(validBuf, ''));
    assert.throws(() => DBFHandler.parse(validBuf, undefined));
});

test('DBFHandler.parse rejects files smaller than 33 bytes', () => {
    assert.throws(() => DBFHandler.parse(new ArrayBuffer(0), 'UTF8'));
    assert.throws(() => DBFHandler.parse(new ArrayBuffer(32), 'UTF8'));
});

test('DBFHandler.parse rejects invalid DBF version bytes (e.g., PNG, ZIP, HTML)', () => {
    const pngBuf = buildRawDbf({ version: 0x89 });
    const zipBuf = buildRawDbf({ version: 0x50 });
    const htmlBuf = buildRawDbf({ version: 0x3C });
    assert.throws(() => DBFHandler.parse(pngBuf, 'UTF8'));
    assert.throws(() => DBFHandler.parse(zipBuf, 'UTF8'));
    assert.throws(() => DBFHandler.parse(htmlBuf, 'UTF8'));
});

test('DBFHandler.parse rejects invalid headerBytes (< 33 or > byteLength)', () => {
    assert.throws(() => DBFHandler.parse(buildRawDbf({ headerBytes: 10 }), 'UTF8'));
    assert.throws(() => DBFHandler.parse(buildRawDbf({ headerBytes: 32 }), 'UTF8'));
    const oversizedHeaderBuf = buildRawDbf();
    new DataView(oversizedHeaderBuf).setUint16(8, oversizedHeaderBuf.byteLength + 100, true);
    assert.throws(() => DBFHandler.parse(oversizedHeaderBuf, 'UTF8'));
});

test('DBFHandler.parse rejects missing 0x0D header terminator', () => {
    const buf = buildRawDbf({ includeTerminator: false });
    assert.throws(() => DBFHandler.parse(buf, 'UTF8'));
});

test('DBFHandler.parse rejects 0 fields, 0-length field, and invalid field type', () => {
    assert.throws(() => DBFHandler.parse(buildRawDbf({ fields: [] }), 'UTF8'));
    assert.throws(() => DBFHandler.parse(buildRawDbf({
        fields: [{ name: 'BADLEN', type: 'C', length: 0, decimal: 0 }]
    }), 'UTF8'));
    assert.throws(() => DBFHandler.parse(buildRawDbf({
        fields: [{ name: 'BADTYPE', type: 'X', length: 5, decimal: 0 }]
    }), 'UTF8'));
});

test('DBFHandler.parse rejects inconsistent recordBytes header', () => {
    const buf = buildRawDbf({
        fields: [{ name: 'A', type: 'C', length: 10, decimal: 0 }],
        recordBytes: 5
    });
    assert.throws(() => DBFHandler.parse(buf, 'UTF8'));
});

test('DBFHandler.parse rejects files exceeding MAX_FILE_SIZE', () => {
    const oversized = {
        byteLength: MAX_FILE_SIZE + 1
    };
    Object.setPrototypeOf(oversized, ArrayBuffer.prototype);
    assert.throws(() => DBFHandler.parse(oversized, 'UTF8'));
});

test('DBFHandler.parse rejects column count exceeding MAX_COLUMNS', () => {
    const fields = Array.from({ length: MAX_COLUMNS + 1 }, (_, i) => ({
        name: `C${i}`,
        type: 'C',
        length: 1,
        decimal: 0
    }));
    const buf = buildRawDbf({ fields });
    assert.throws(() => DBFHandler.parse(buf, 'UTF8'));
});

test('DBFHandler.parse handles crafted huge numRecords without OOM', () => {
    const fields = [{ name: 'A', type: 'C', length: 4, decimal: 0 }];
    const rec = makeFixedRecord(['test'], fields);
    const buf = buildRawDbf({ numRecords: 0xFFFFFFFF, fields, records: [rec] });
    const parsed = DBFHandler.parse(buf, 'UTF8');
    assert.equal(parsed.data.length, 1);
    assert.deepEqual(parsed.data[0], ['test']);
});

test('DBFHandler.parse rejects files exceeding MAX_RECORDS or MAX_CELLS', () => {
    const fields = [{ name: 'A', type: 'C', length: 1, decimal: 0 }];
    const recCount = MAX_RECORDS + 1;
    const headerSize = 32 + 32 + 1;
    const buf = new ArrayBuffer(headerSize + recCount * 2);
    const view = new DataView(buf);
    view.setUint8(0, 0x03);
    view.setUint32(4, recCount, true);
    view.setUint16(8, headerSize, true);
    view.setUint16(10, 2, true);
    new Uint8Array(buf).set(new TextEncoder().encode('A'), 32);
    view.setUint8(32 + 11, 'C'.charCodeAt(0));
    view.setUint8(32 + 16, 1);
    view.setUint8(64, 0x0D);
    assert.throws(() => DBFHandler.parse(buf, 'UTF8'));
});

test('DBFHandler.parse honors 0x0D terminator with VFP backlink padding and 0x1A EOF marker', () => {
    const fields = [{ name: 'NAME', type: 'C', length: 6, decimal: 0 }];
    const rec1 = makeFixedRecord(['first'], fields);
    const eofRec = makeFixedRecord(['nope'], fields, 0x1A);
    const recAfterEof = makeFixedRecord(['after'], fields);
    const buf = buildRawDbf({
        version: 0x30,
        numRecords: 3,
        fields,
        extraHeaderBytes: 263,
        records: [rec1, eofRec, recAfterEof]
    });
    const parsed = DBFHandler.parse(buf, 'UTF8');
    assert.equal(parsed.fields.length, 1);
    assert.equal(parsed.fields[0].name, 'NAME');
    assert.deepEqual(parsed.data, [['first']]);
});

test('DBFHandler.parse strips ASCII control chars from field names and NUL bytes from values', () => {
    const fields = [{ name: 'A\x00\x07\nB', type: 'C', length: 8, decimal: 0 }];
    const rawVal = new Uint8Array([0x41, 0x00, 0x42, 0x00, 0x20, 0x20, 0x20, 0x20]);
    const rec = makeFixedRecord([rawVal], fields);
    const buf = buildRawDbf({ numRecords: 1, fields, records: [rec] });
    const parsed = DBFHandler.parse(buf, 'UTF8');
    assert.equal(parsed.fields[0].name, 'A');
    assert.equal(parsed.data[0][0], 'AB');
});

test('DBFHandler.parse allows valid 0-record DBF and Shift-JIS / UTF-8 round-trips', async () => {
    const emptyBuf = buildRawDbf({ numRecords: 0 });
    const emptyParsed = DBFHandler.parse(emptyBuf, 'UTF8');
    assert.equal(emptyParsed.fields.length, 1);
    assert.deepEqual(emptyParsed.data, []);

    const sjisBlob = DBFHandler.write([['値1', '123']], ['日本語ヘッダ', 'NUM'], '932', []);
    const sjisParsed = DBFHandler.parse(await sjisBlob.arrayBuffer(), '932');
    assert.deepEqual(sjisParsed.data, [['値1', '123']]);
    assert.equal(sjisParsed.fields.length, 2);

    const utf8Blob = DBFHandler.write([['テスト', '42']], ['A,B', 'ID'], 'UTF8', []);
    const utf8Parsed = DBFHandler.parse(await utf8Blob.arrayBuffer(), 'UTF8');
    assert.equal(utf8Parsed.fields[0].name, 'A,B');
    assert.deepEqual(utf8Parsed.data, [['テスト', '42']]);
});

// ==========================================
// 2. DBF Writer Security Tests
// ==========================================
test('DBFHandler.write validates arguments, limits, and uint16 overflows', () => {
    assert.throws(() => DBFHandler.write([], [], 'UTF8', []));
    assert.throws(() => DBFHandler.write('bad', ['A'], 'UTF8', []));
    assert.throws(() => DBFHandler.write([['x']], ['A'], 'INVALID', []));

    const tooManyHeaders = Array.from({ length: MAX_COLUMNS + 1 }, (_, i) => `C${i}`);
    assert.throws(() => DBFHandler.write([[]], tooManyHeaders, 'UTF8', []));

    const tooManyRows = Array.from({ length: MAX_RECORDS + 1 }, () => ['']);
    assert.throws(() => DBFHandler.write(tooManyRows, ['A'], 'UTF8', []));

    // recordBytes > 65535 (300 columns * 255 bytes = 76,501 bytes)
    const wideHeaders = Array.from({ length: 300 }, (_, i) => `C${i}`);
    const wideFields = wideHeaders.map(name => ({ name, type: 'C', length: 255, decimal: 0 }));
    assert.throws(() => DBFHandler.write([[]], wideHeaders, 'UTF8', wideFields));

    // MAX_CELLS check
    const cellHeaders = Array.from({ length: 100 }, (_, i) => `C${i}`);
    const cellRows = Array.from({ length: Math.floor(MAX_CELLS / 100) + 1 }, () => []);
    assert.throws(() => DBFHandler.write(cellRows, cellHeaders, 'UTF8', []));
});

test('DBFHandler.write strips control chars from headers and clamps malformed originalFields', async () => {
    const blob = DBFHandler.write(
        [['ok']],
        ['\x01\x1FHEAD\x7F'],
        'UTF8',
        [{ name: 'HEAD', type: 'Z', length: 0, decimal: 999 }]
    );
    const parsed = DBFHandler.parse(await blob.arrayBuffer(), 'UTF8');
    assert.equal(parsed.fields[0].name, 'HEAD');
    assert.equal(parsed.fields[0].type, 'C');
    assert.equal(parsed.fields[0].length, 1);
    assert.equal(parsed.fields[0].decimal, 255);
});

// ==========================================
// 3. XSS, Code Execution & Editor Hardening Tests
// ==========================================
test('Editor prevents XSS, formula execution, CSV export, and oversized pastes', async () => {
    setupEditorDom();
    const { initEditor, destroyEditor } = await import('../src/core/editor.js');
    const { initModal } = await import('../src/utils/modal.js');
    initModal();

    const container = document.getElementById('spreadsheet');
    const xssHeaders = [
        { name: '<img src=x onerror=alert(1)>', type: 'C', length: 40, decimal: 0 },
        { name: '<script>alert(1)</script>', type: 'C', length: 40, decimal: 0 },
        { name: 'A,B', type: 'C', length: 20, decimal: 0 }
    ];
    const xssData = [
        ['<svg onload=alert(1)>', '=1+1', '=test']
    ];

    const instance = initEditor(container, xssData, xssHeaders);
    try {
        // Zero executable elements injected into spreadsheet container
        assert.equal(container.querySelectorAll('script, img, svg').length, 0);

        // Zero inline on* event handler attributes (strict script-src 'self' CSP compliance)
        const inlineHandlerEls = [...container.querySelectorAll('*')].filter(el =>
            [...el.attributes].some(attr => attr.name.toLowerCase().startsWith('on'))
        );
        assert.equal(inlineHandlerEls.length, 0, 'Spreadsheet DOM must have zero inline on* event handler attributes');

        // Headers and cells render as literal text
        assert.equal(instance.getHeader(0), '<img src=x onerror=alert(1)>');
        assert.equal(instance.getHeader(1), '<script>alert(1)</script>');
        assert.deepEqual(instance.getHeaders(true), [
            '<img src=x onerror=alert(1)>',
            '<script>alert(1)</script>',
            'A,B'
        ]);
        assert.equal(instance.getValueFromCoords(0, 0), '<svg onload=alert(1)>');
        assert.equal(instance.getValueFromCoords(1, 0), '=1+1');
        assert.equal(instance.getValueFromCoords(2, 0), '=test');

        // Security flags and defense-in-depth overrides
        assert.equal(instance.options.stripHTML, true);
        assert.equal(instance.options.stripHTMLOnCopy, true);
        assert.equal(instance.options.copyCompatibility, false);
        assert.equal(instance.options.parseFormulas, false);
        assert.equal(instance.options.secureFormulas, false);
        assert.equal(instance.options.allowExport, false);
        assert.equal(instance.executeFormula('=1+1'), '=1+1');

        // download() is a no-op
        const origCreateObjectURL = globalThis.URL.createObjectURL;
        let downloadCalled = false;
        globalThis.URL.createObjectURL = () => {
            downloadCalled = true;
            return 'blob:should-not-happen';
        };
        try {
            instance.download();
            assert.equal(downloadCalled, false);
        } finally {
            globalThis.URL.createObjectURL = origCreateObjectURL;
        }

        // onbeforepaste rejects oversized payload and row/col overflows
        const hugePaste = 'x'.repeat(5 * 1024 * 1024 + 1);
        assert.equal(instance.options.onbeforepaste(container, hugePaste, 0, 0), false);
        const tooManyColsPaste = Array(MAX_COLUMNS + 1).fill('a').join('\t');
        assert.equal(instance.options.onbeforepaste(container, tooManyColsPaste, 0, 0), false);
        assert.equal(instance.options.onbeforepaste(container, null, 0, 0), false);

        // Allowed normal paste passes through
        assert.equal(instance.options.onbeforepaste(container, 'a\tb', 0, 0), 'a\tb');
    } finally {
        destroyEditor(container);
    }
});

// ==========================================
// 4. Static Source & Build Output Security Checks
// ==========================================
test('Source code contains zero innerHTML usages in src/', () => {
    const srcFiles = [
        'src/main.js',
        'src/core/dbf-handler.js',
        'src/core/editor.js',
        'src/utils/modal.js'
    ];
    for (const relPath of srcFiles) {
        const content = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
        assert.equal(/\binnerHTML\b/.test(content), false, `Found innerHTML in ${relPath}`);
        assert.equal(/\bouterHTML\b/.test(content), false, `Found outerHTML in ${relPath}`);
        assert.equal(/\binsertAdjacentHTML\b/.test(content), false, `Found insertAdjacentHTML in ${relPath}`);
    }
});

test('Production build output enforces strict CSP, no-referrer, external theme script, and SW precache', (t) => {
    const distHtmlPath = path.join(ROOT_DIR, 'dist', 'index.html');
    if (!fs.existsSync(distHtmlPath)) {
        t.skip('dist/index.html not built yet');
        return;
    }

    const html = fs.readFileSync(distHtmlPath, 'utf8');
    const dom = new JSDOM(html);
    const doc = dom.window.document;

    const cspMeta = doc.querySelector('meta[http-equiv="Content-Security-Policy"]');
    assert.ok(cspMeta, 'CSP meta tag must exist');
    const csp = cspMeta.getAttribute('content') || '';
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /connect-src 'self'/);
    assert.match(csp, /object-src 'none'/);
    assert.doesNotMatch(csp, /'unsafe-eval'/);
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);

    const referrerMeta = doc.querySelector('meta[name="referrer"]');
    assert.equal(referrerMeta?.getAttribute('content'), 'no-referrer');

    const inlineScripts = [...doc.querySelectorAll('script')].filter(s => !s.hasAttribute('src'));
    assert.equal(inlineScripts.length, 0, 'Production index.html must have zero inline scripts');

    const themeScript = doc.querySelector('script[src*="theme-init.js"]');
    assert.ok(themeScript, 'External theme-init.js script tag must exist');
    assert.ok(fs.existsSync(path.join(ROOT_DIR, 'dist', 'theme-init.js')), 'dist/theme-init.js must exist');

    const swPath = path.join(ROOT_DIR, 'dist', 'sw.js');
    assert.ok(fs.existsSync(swPath), 'dist/sw.js must exist');
    const sw = fs.readFileSync(swPath, 'utf8');
    assert.match(sw, /theme-init\.js/, 'sw.js must precache theme-init.js');
    assert.match(sw, /assets\//, 'sw.js must precache built assets');
});
