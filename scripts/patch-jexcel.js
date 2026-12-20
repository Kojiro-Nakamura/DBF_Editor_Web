import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const file = path.join(__dirname, '..', 'node_modules', 'jspreadsheet-ce', 'dist', 'index.js');

if (fs.existsSync(file)) {
    let code = fs.readFileSync(file, 'utf8');

    // リサイズの当たり判定を 6px から 15px に拡張するパッチ
    code = code.replace(/d\.width-\(e\.clientX-d\.left\)<6/g, 'd.width-(e.clientX-d.left)<15');
    code = code.replace(/n\.width-e\.offsetX<6/g, 'n.width-e.offsetX<15');
    code = code.replace(/d\.height-\(e\.clientY-d\.top\)<6/g, 'd.height-(e.clientY-d.top)<15');
    code = code.replace(/n\.height-e\.offsetY<6/g, 'n.height-e.offsetY<15');

    // Strict CSP (script-src 'self') 違反となるインラインイベント属性をJSプロパティへ置換
    code = code.replace(
        /obj\.corner\.setAttribute\("onselectstart","return false"\)/g,
        'obj.corner.onselectstart=function(){return!1}'
    );

    fs.writeFileSync(file, code);
    console.log('Successfully patched jspreadsheet-ce (15px resize hit area & CSP-safe corner handler).');
} else {
    console.log('jspreadsheet-ce not found, skipping patch.');
}
