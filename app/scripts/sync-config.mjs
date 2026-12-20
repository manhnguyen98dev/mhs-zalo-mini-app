// zmp deploy (chế độ "Deploy your existing project") đọc danh sách file từ app-config.json ở thư mục gốc.
// Plugin build lại ghi danh sách vào www/app-config.json và cộng dồn nếu gốc đã có.
// Nên: trước build xoá danh sách ở gốc, sau build chép danh sách mới từ www sang gốc.
import fs from 'node:fs';

const ROOT = 'app-config.json';
const OUT = 'www/app-config.json';
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const cfg = read(ROOT);
const keys = ['listCSS', 'listSyncJS', 'listAsyncJS'];

if (process.argv[2] === 'pre') {
  for (const k of keys) cfg[k] = [];
} else {
  const out = read(OUT);
  for (const k of keys) cfg[k] = [...new Set(out[k] || [])];
  console.log('app-config.json:', keys.map((k) => `${k}=${cfg[k].length}`).join(', '));
}
fs.writeFileSync(ROOT, JSON.stringify(cfg, null, 2) + '\n');
