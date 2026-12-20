import * as EncodingPkg from 'encoding-japanese';
const Encoding = EncodingPkg.default || EncodingPkg;

export const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB
export const MAX_OUTPUT_SIZE = 100 * 1024 * 1024; // 100 MB
export const MAX_COLUMNS = 1024; // DBFヘッダー長(Uint16)上限に対して安全な列数上限
export const MAX_RECORDS = 100000;
export const MAX_CELLS = 1000000;

export const VALID_DBF_VERSIONS = new Set([
    0x02, 0x03, 0x04, 0x05, 0x07,
    0x30, 0x31, 0x32,
    0x43, 0x63,
    0x83, 0x8B, 0x8E,
    0xCB, 0xE5, 0xF5, 0xFB
]);

export const VALID_FIELD_TYPES = new Set([
    'C', 'N', 'F', 'D', 'L', 'M',
    'B', 'G', 'I', 'Y', 'T', 'O',
    'P', 'Q', 'V', 'W', '+', '@', '0'
]);

const CONTROL_CHARS_RE = /[\x00-\x1F\x7F]/g;

export function normalizeEncoding(encoding) {
    if (encoding === '932' || encoding === 'UTF8') {
        return encoding;
    }
    throw new Error('不正な文字コードが指定されました。');
}

export function stripControlChars(str) {
    return String(str ?? '').replace(CONTROL_CHARS_RE, '');
}

function clampInt(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(num)));
}

export const DBFHandler = {
    // DBFバイナリからデータを読み取る
    parse: function(arrayBuffer, encoding) {
        if (!(arrayBuffer instanceof ArrayBuffer)) {
            throw new Error("不正なファイルデータです。");
        }

        const safeEncoding = normalizeEncoding(encoding);
        const byteLength = arrayBuffer.byteLength;

        // ファイルサイズの下限・上限チェック（最小32バイトヘッダー + 0x0D終端）
        if (byteLength < 33) {
            throw new Error("ファイルサイズが小さすぎます。不正なDBFファイルです。");
        }
        if (byteLength > MAX_FILE_SIZE) {
            throw new Error(`ファイルサイズが上限（${Math.floor(MAX_FILE_SIZE / (1024 * 1024))}MB）を超えています。`);
        }

        const view = new DataView(arrayBuffer);

        const version = view.getUint8(0);
        if (!VALID_DBF_VERSIONS.has(version)) {
            throw new Error("DBFファイル形式のバージョンバイトが不正です。");
        }

        const numRecords = view.getUint32(4, true);
        const headerBytes = view.getUint16(8, true);
        const recordBytesHeader = view.getUint16(10, true);

        // ヘッダーサイズの妥当性チェック
        if (headerBytes < 33 || headerBytes > byteLength) {
            throw new Error("ヘッダーサイズが不正です。ファイルが破損している可能性があります。");
        }

        const fromEncoding = safeEncoding === '932' ? 'SJIS' : 'UTF8';
        let offset = 32;
        const fields = [];
        let foundTerminator = false;

        // フィールド（列）定義の読み込み
        while (offset < headerBytes) {
            if (view.getUint8(offset) === 0x0D) {
                foundTerminator = true;
                break;
            }
            if (offset + 32 > headerBytes) {
                throw new Error("フィールド定義が不正です。ファイルが破損している可能性があります。");
            }
            if (fields.length >= MAX_COLUMNS) {
                throw new Error(`列数が上限（${MAX_COLUMNS}列）を超えています。`);
            }

            const fieldNameBytes = new Uint8Array(arrayBuffer, offset, 11);
            let nameLen = 0;
            while (nameLen < 11 && fieldNameBytes[nameLen] !== 0) nameLen++;

            const rawFieldName = Encoding.codeToString(
                Encoding.convert(fieldNameBytes.subarray(0, nameLen), { to: 'UNICODE', from: fromEncoding })
            );
            const fieldName = stripControlChars(rawFieldName);
            const fieldType = String.fromCharCode(view.getUint8(offset + 11));
            const fieldLength = view.getUint8(offset + 16);
            const fieldDecimal = view.getUint8(offset + 17);

            if (!VALID_FIELD_TYPES.has(fieldType)) {
                throw new Error("不正なフィールド型が含まれています。");
            }
            if (fieldLength < 1) {
                throw new Error("不正なフィールド長（0バイト）が含まれています。");
            }

            fields.push({
                name: fieldName,
                type: fieldType,
                length: fieldLength,
                decimal: fieldDecimal
            });
            offset += 32;
        }

        if (!foundTerminator && view.getUint8(headerBytes - 1) !== 0x0D) {
            throw new Error("ヘッダー終端マーカーが見つかりません。不正なDBFファイルです。");
        }

        if (fields.length === 0) {
            throw new Error("フィールド定義が存在しません。不正なDBFファイルです。");
        }

        const computedRecordSize = 1 + fields.reduce((acc, f) => acc + f.length, 0);
        if (recordBytesHeader > 0 && recordBytesHeader < computedRecordSize) {
            throw new Error("レコード長がフィールド定義の合計と一致しません。ファイルが破損している可能性があります。");
        }

        const maxPossibleRecords = Math.floor((byteLength - headerBytes) / computedRecordSize);
        const recordsToRead = Math.min(numRecords, maxPossibleRecords);

        if (recordsToRead > MAX_RECORDS || recordsToRead * fields.length > MAX_CELLS) {
            throw new Error(`データサイズが上限（最大 ${MAX_RECORDS.toLocaleString()} 行・${MAX_CELLS.toLocaleString()} セル）を超えています。`);
        }

        // 実データの読み込み
        const data = [];
        offset = headerBytes;

        for (let i = 0; i < recordsToRead; i++) {
            if (offset >= byteLength) break; // 安全対策: ファイル終端に達したらループを抜ける

            const isDeleted = view.getUint8(offset);
            if (isDeleted === 0x1A) break; // EOFマーカー
            offset += 1; // 削除フラグ分進める

            const record = [];
            let isRecordValid = true;
            for (const field of fields) {
                // データが途切れている場合は無効としてループを抜ける
                if (offset + field.length > byteLength) {
                    isRecordValid = false;
                    break;
                }
                const valueBytes = new Uint8Array(arrayBuffer, offset, field.length);
                // Encoding.js で正しい文字コードに変換して文字列化
                const valueStr = Encoding.codeToString(
                    Encoding.convert(valueBytes, { to: 'UNICODE', from: fromEncoding })
                ).replace(/\0/g, '').trim();
                record.push(valueStr);
                offset += field.length;
            }

            if (!isRecordValid) break; // レコードが途切れていた場合は読み込みを終了

            if (isDeleted !== 0x2A) { // '*' (0x2A) は削除済みレコード
                data.push(record);
            }
        }
        return { fields, data };
    },

    // 編集後のデータから保存用DBFバイナリを作成する
    write: function(data, currentHeaders, encoding, originalFields = []) {
        const safeEncoding = normalizeEncoding(encoding);
        if (!Array.isArray(data)) {
            throw new Error("不正なテーブルデータです。");
        }
        if (!Array.isArray(currentHeaders) || currentHeaders.length === 0) {
            throw new Error("列定義が存在しません。");
        }
        if (currentHeaders.length > MAX_COLUMNS) {
            throw new Error(`列数が上限（${MAX_COLUMNS}列）を超えています。`);
        }
        const numRecords = data.length;
        if (numRecords > MAX_RECORDS || numRecords * currentHeaders.length > MAX_CELLS) {
            throw new Error(`データサイズが上限（最大 ${MAX_RECORDS.toLocaleString()} 行・${MAX_CELLS.toLocaleString()} セル）を超えています。`);
        }

        const safeOriginalFields = Array.isArray(originalFields) ? originalFields : [];

        // 現在の列名に基づいて新しいフィールド定義を作成する（列追加に対応するため）
        const toEncoding = safeEncoding === '932' ? 'SJIS' : 'UTF8';
        const fields = currentHeaders.map((header, colIndex) => {
            const sanitizedHeader = stripControlChars(header).trim() || `COL_${colIndex + 1}`;
            const existing = safeOriginalFields.find(f => f && f.name === sanitizedHeader);
            if (existing) {
                const type = VALID_FIELD_TYPES.has(existing.type) ? existing.type : 'C';
                return {
                    name: sanitizedHeader,
                    type,
                    length: clampInt(existing.length, 1, 255, 10),
                    decimal: clampInt(existing.decimal, 0, 255, 0)
                };
            }

            // 新規追加された列の場合は、データから長さと型を推測する
            let maxLength = 10;
            let isNumeric = true;
            data.forEach(row => {
                const val = row && row[colIndex] !== undefined && row[colIndex] !== null ? String(row[colIndex]) : '';
                let byteLen = val.length;
                if (toEncoding === 'SJIS') {
                    byteLen = Encoding.convert(Encoding.stringToCode(val), { to: 'SJIS', from: 'UNICODE' }).length;
                } else {
                    byteLen = new TextEncoder().encode(val).length;
                }
                if (byteLen > maxLength) maxLength = byteLen;
                if (val !== '' && isNaN(Number(val))) isNumeric = false;
            });
            return {
                name: sanitizedHeader.substring(0, 10), // DBFの列名は最大10文字
                type: isNumeric ? 'N' : 'C',
                length: Math.min(255, maxLength + 2), // 余白を持たせる
                decimal: 0
            };
        });

        const headerBytes = 32 + (fields.length * 32) + 1;
        let recordBytes = 1;
        fields.forEach(f => { recordBytes += f.length; });

        if (headerBytes > 65535) {
            throw new Error("ヘッダーサイズがDBF形式の上限（65,535バイト）を超えています。");
        }
        if (recordBytes > 65535) {
            throw new Error("1行あたりのバイト長がDBF形式の上限（65,535バイト）を超えています。");
        }

        const totalBytes = headerBytes + (numRecords * recordBytes) + 1;
        if (!Number.isSafeInteger(totalBytes) || totalBytes <= 0 || totalBytes > MAX_OUTPUT_SIZE) {
            throw new Error(`出力サイズが上限（${Math.floor(MAX_OUTPUT_SIZE / (1024 * 1024))}MB）を超えています。`);
        }

        const buffer = new ArrayBuffer(totalBytes);
        const view = new DataView(buffer);
        const uint8Array = new Uint8Array(buffer);

        // 1. DBFファイルヘッダーの作成
        view.setUint8(0, 0x03); // dBase III
        const now = new Date();
        view.setUint8(1, (now.getFullYear() - 1900) & 0xFF);
        view.setUint8(2, now.getMonth() + 1);
        view.setUint8(3, now.getDate());
        view.setUint32(4, numRecords, true);
        view.setUint16(8, headerBytes, true);
        view.setUint16(10, recordBytes, true);
        view.setUint8(29, safeEncoding === '932' ? 0x13 : 0x00); // 29バイト目 言語ID (0x13 = Shift-JIS)

        // 2. フィールド（列）定義の書き込み
        let offset = 32;
        fields.forEach(field => {
            let nameBytes;
            if (toEncoding === 'SJIS') {
                // 文字列を1文字ずつ減らしながら11バイトに収まるようにする
                let nameStr = field.name;
                let sjisArray = Encoding.convert(Encoding.stringToCode(nameStr), { to: 'SJIS', from: 'UNICODE' });
                while (sjisArray.length > 11 && nameStr.length > 0) {
                    nameStr = nameStr.slice(0, -1);
                    sjisArray = Encoding.convert(Encoding.stringToCode(nameStr), { to: 'SJIS', from: 'UNICODE' });
                }
                nameBytes = new Uint8Array(sjisArray);
            } else {
                let nameStr = field.name;
                let utf8Array = new TextEncoder().encode(nameStr);
                while (utf8Array.length > 11 && nameStr.length > 0) {
                    nameStr = nameStr.slice(0, -1);
                    utf8Array = new TextEncoder().encode(nameStr);
                }
                nameBytes = utf8Array;
            }
            uint8Array.set(nameBytes, offset);
            view.setUint8(offset + 11, field.type.charCodeAt(0));
            view.setUint8(offset + 16, field.length);
            view.setUint8(offset + 17, field.decimal);
            offset += 32;
        });
        view.setUint8(offset, 0x0D); // ヘッダー終端

        // 3. レコード（実データ）の書き込み
        offset = headerBytes;
        data.forEach(row => {
            view.setUint8(offset, 0x20); // 有効レコードフラグ (Space)
            offset += 1;

            fields.forEach((field, i) => {
                const val = row && row[i] !== undefined && row[i] !== null ? String(row[i]) : '';
                let encodedArray;

                if (toEncoding === 'SJIS') {
                    encodedArray = new Uint8Array(Encoding.convert(Encoding.stringToCode(val), { to: 'SJIS', from: 'UNICODE' }));
                } else {
                    encodedArray = new TextEncoder().encode(val);
                }

                // フィールド長に合わせてパディング（空白埋め）
                const finalArray = new Uint8Array(field.length);
                finalArray.fill(0x20);

                // 数値型の場合は右寄せ、それ以外は左寄せ
                if (field.type === 'N' || field.type === 'F') {
                    const start = Math.max(0, field.length - encodedArray.length);
                    finalArray.set(encodedArray.slice(0, field.length), start);
                } else {
                    finalArray.set(encodedArray.slice(0, field.length), 0);
                }

                uint8Array.set(finalArray, offset);
                offset += field.length;
            });
        });
        view.setUint8(offset, 0x1A); // ファイル終端 (EOF)

        return new Blob([buffer], { type: 'application/x-dbf' });
    }
};
