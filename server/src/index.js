// Server trung gian: Mini App <-> Pancake POS.
// Giữ api key phía server, chỉ trả về các trường cần hiển thị (không lộ giá nhập).
//
// API cho app:
//   GET  /api/categories
//   GET  /api/products?category=<id>&q=<từ khoá>&page=1
//   GET  /api/products/<productId>
//   POST /api/orders     { customer, delivery, payment, items[], note }
//   POST /api/bookings   { service, racket?, shoe?, time, date, customer }
//   Tài khoản khách (/api/auth/*, /api/me*): xem src/account.js
//   Đặt sân (/api/courts*, /api/me/courts, /api/telegram/*): xem src/courts.js
//
// LƯU Ý: tên trường trong dữ liệu Pancake (retail_price, remain_quantity, fields...) viết theo
// cấu trúc phổ biến của Pancake POS. Kiểm tra bằng GET /api/debug/variations (chỉ bật khi DEBUG=1)
// rồi sửa hàm normalizeVariation() nếu lệch.

import { handleAccount, sessionUser } from './account.js';
import { codCheckout, vietQR, linkOrder, checkoutWebhook } from './checkout.js';
import { parsePromos, applyPromo, recordUse, pancakeVouchers, pancakeAutoPromos, bestAuto, pancakeProductPromos, withProductPromos, lineTotal } from './promo.js';
import { handleCourts, notifyText, morningReport, courtReminders, weeklyReport } from './courts.js';
import { trackOrder, pancakeWebhook, syncOpenOrders } from './orders-sync.js';
import { findCustomer } from './points.js';
import { sepayWebhook, claimPayCode, PAY_CODE } from './sepay.js';

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extra },
  });

async function getKey(env) {
  const b = env.PANCAKE_API_KEY;
  if (!b) throw new Error('Chưa cấu hình PANCAKE_API_KEY');
  return typeof b === 'string' ? b : await b.get(); // Secrets Store binding dùng .get()
}

export async function pancake(env, path, { method = 'GET', query = {}, body } = {}) {
  const key = await getKey(env);
  const url = new URL(`${env.PANCAKE_BASE}/shops/${env.SHOP_ID}${path}`);
  url.searchParams.set('api_key', key);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 500) }; }
  if (!res.ok || data.success === false) {
    const err = new Error(`Pancake ${res.status}`);
    err.detail = data;
    throw err;
  }
  return data;
}

const ids = (s) => new Set(String(s || '').split(',').map((x) => x.trim()).filter(Boolean));

// Bỏ dấu tiếng Việt để tìm kiếm / so tên
const plain = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

function kindOf(product, env) {
  const cats = (product.categories || []).map((c) => String(c.id ?? c));
  const name = plain(product.name);
  // Vợt cầu lông: theo danh mục cấu hình, hoặc tên có "vợt cầu lông"
  if (cats.some((c) => ids(env.RACKET_CATEGORY_IDS).has(c)) || /vot cau long/.test(name)) return 'racket';
  // Áo: theo danh mục cấu hình, hoặc tên bắt đầu bằng "áo" / có chữ "áo" riêng (không tính "quần áo")
  if (cats.some((c) => ids(env.SHIRT_CATEGORY_IDS).has(c)) || /(^|\s)ao(\s|$)/.test(name.replace(/quan ao/g, ''))) return 'shirt';
  return 'normal';
}

// Chuyển 1 biến thể Pancake sang dạng gọn cho app. CHỈ giữ trường công khai.
function normalizeVariation(v) {
  const attrs = (v.fields || []).map((f) => ({ name: f.name, value: f.value }));
  return {
    id: v.id,
    productId: v.product_id ?? v.product?.id,
    barcode: v.barcode || null,
    attrs, // ví dụ [{name:'Size', value:'41'}, {name:'Màu', value:'Trắng'}]
    basePrice: v.retail_price ?? v.price ?? null, // giá trên Pancake
    price: v.retail_price ?? v.price ?? null,     // giá bán trên app (có thể bị bảng giá Google Sheet thay)
    listPrice: null,                               // giá gạch ngang
    stock: v.remain_quantity ?? null,
    images: v.images || [],
    hidden: !!(v.is_hidden || v.is_removed),
  };
}

function groupProducts(variations, env) {
  const map = new Map();
  for (const v of variations) {
    if (v.is_hidden || v.is_removed) continue;
    const p = v.product || {};
    const pid = v.product_id ?? p.id;
    if (!map.has(pid)) {
      map.set(pid, {
        id: pid,
        name: p.name || v.name || '',
        categories: (p.categories || []).map((c) => ({ id: c.id, name: c.name })),
        kind: kindOf(p, env),
        image: p.image || (v.images || [])[0] || null,
        variations: [],
      });
    }
    map.get(pid).variations.push(normalizeVariation(v));
  }
  return [...map.values()].map((p) => {
    const prices = p.variations.map((x) => x.price).filter((x) => x != null);
    return { ...p, minPrice: prices.length ? Math.min(...prices) : null, inStock: env.TRACK_STOCK !== '1' || p.variations.some((x) => (x.stock ?? 1) > 0) };
  });
}

// Cache kiểu "dùng bản cũ, làm mới ngầm": quá hạn thì vẫn trả ngay bản đang có (giữ tối đa 1 ngày)
// và tải bản mới ở nền, để khách không phải chờ Pancake / Google Sheet (Zalo yêu cầu app tải dưới 10 giây)
async function swr(ctx, name, freshSec, produce) {
  const key = new Request(`https://cache.local/${name}`);
  const refresh = async () => {
    const value = await produce();
    if (value != null) await caches.default.put(key, new Response(JSON.stringify(value), { headers: { 'cache-control': 'max-age=86400', 'x-at': String(Date.now()) } }));
    return value;
  };
  const hit = await caches.default.match(key);
  if (hit) {
    const at = Number(hit.headers.get('x-at')) || 0;
    const value = await hit.json();
    if (Date.now() - at > freshSec * 1000) ctx.waitUntil(refresh().catch((e) => console.error('Làm mới cache lỗi', name, e.message)));
    return value;
  }
  return refresh();
}

async function cached(request, env, ctx, produce) {
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = json(await produce(), 200, { 'cache-control': `public, max-age=${env.CACHE_SECONDS || 300}` });
  ctx.waitUntil(cache.put(request, res.clone()));
  return res;
}

// Danh mục Pancake có thể lồng nhau (nodes/children) và tên nằm ở name hoặc text
function flatCats(list, parentId = null, out = []) {
  for (const c of list || []) {
    out.push({ id: c.id, name: c.name ?? c.text ?? c.title ?? '', parentId: c.parent_id ?? parentId });
    flatCats(c.nodes || c.children || c.sub_categories, c.id, out);
  }
  return out;
}

// Lấy hết các trang biến thể (Pancake trả theo trang)
async function allVariations(env, query) {
  const out = [];
  for (let page = 1; page <= 30; page++) {
    const d = await pancake(env, '/products/variations', { query: { ...query, page_size: 100, page_number: page } });
    const rows = d.data || [];
    out.push(...rows);
    const totalPages = d.total_pages ?? (d.total_entries ? Math.ceil(d.total_entries / 100) : null);
    if (!rows.length || rows.length < 100 || (totalPages && page >= totalPages)) break;
  }
  return out;
}

// Toàn bộ sản phẩm, cache chung một chỗ để tìm kiếm / lọc danh mục làm ở server
export async function allProducts(env, ctx) {
  return swr(ctx, 'all-products-v4', Number(env.CACHE_SECONDS || 300), async () => groupProducts(await allVariations(env, {}), env));
}

// ---- Bảng giá từ Google Sheet (tab "Giá Zalo" xuất bản dạng CSV) ----
// Cột: Mã vạch | SKU | Giá FB/Zalo | Giá niêm yết (SKU = mã biến thể Pancake khi SP chưa có mã vạch). Dòng không có trong bảng thì dùng giá Pancake.
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const num = (x) => { const n = parseInt(String(x || '').replace(/[^\d]/g, ''), 10); return Number.isFinite(n) && n > 0 ? n : null; };

async function priceTable(env, ctx) {
  if (!env.PRICE_CSV_URL) return new Map();
  const text = await swr(ctx, 'price-table-v2', Number(env.CACHE_SECONDS || 300), async () => {
    const r = await fetch(env.PRICE_CSV_URL, { redirect: 'follow' });
    if (!r.ok) { console.error('Không đọc được bảng giá', r.status); return null; }
    return r.text();
  });
  if (text == null) return new Map();
  const rows = parseCSV(text);
  const head = (rows.shift() || []).map(plain);
  const iCode = head.findIndex((h) => h.includes('ma vach'));
  const iSale = head.findIndex((h) => h.includes('zalo'));
  const iList = head.findIndex((h) => h.includes('niem yet'));
  const iSku = head.findIndex((h) => h.includes('sku'));
  const map = new Map();
  for (const r of rows) {
    const val = { sale: num(r[iSale]), list: num(r[iList]) };
    for (const i of [iCode, iSku]) {
      const code = i >= 0 ? String(r[i] || '').trim().toUpperCase() : '';
      if (code) map.set(code, val);
    }
  }
  return map;
}

// Gắn giá theo bảng giá vào danh sách sản phẩm (không sửa cache gốc)
function withPrices(list, table) {
  return list.map((p) => {
    const variations = p.variations.map((v) => {
      // Khớp theo mã vạch, không có mã vạch thì theo mã biến thể Pancake (cột SKU)
      const row = (v.barcode && table.get(String(v.barcode).trim().toUpperCase())) || table.get(String(v.id).toUpperCase()) || null;
      const price = row?.sale ?? v.basePrice;
      const list = row?.list && price != null && row.list > price ? row.list : null;
      return { ...v, price, listPrice: list };
    });
    const priced = variations.filter((v) => v.price != null);
    const cheapest = priced.sort((a, b) => a.price - b.price)[0];
    return { ...p, variations, minPrice: cheapest?.price ?? null, minListPrice: cheapest?.listPrice ?? null };
  });
}

async function pricedProducts(env, ctx) {
  const [list, table, rules] = await Promise.all([allProducts(env, ctx), priceTable(env, ctx),
    pancakeProductPromos(env, { pancake, ctx, flatCats }).catch((e) => { console.error('Đọc giảm giá sản phẩm Pancake lỗi', e.message); return []; })]);
  const priced = withPrices(list, table);
  if (!rules.length) return priced;
  return withProductPromos(priced, rules, rules.some((r) => r.sources.length) ? await orderSourceMatch(env, ctx) : []);
}

// Vợt chọn căng: thêm dòng cước (sản phẩm Pancake) nếu giỏ chưa có đủ; cước không có trên Pancake thì tính
// tiền theo cột Giá trị trong sheet (fee). Mua vợt miễn công căng nên chỉ tính tiền cước.
async function withStrings(env, ctx, items) {
  const rackets = items.filter((it) => it && it.racket && it.racket.string);
  if (!rackets.length) return { items, fee: 0, feeLines: [] };
  const [list, cfg] = await Promise.all([stringProducts(env, ctx).catch(() => []), appConfig(env, ctx).catch(() => ({}))]);
  const sp = cfg.stringPrices || {};
  const need = new Map(); let fee = 0; const feeLines = [];
  for (const it of rackets) {
    const qty = Math.max(1, Math.min(999, parseInt(it.quantity, 10) || 1));
    const name = String(it.racket.string);
    const s = list.find((x) => x.name === name && x.variationId);
    if (s) need.set(String(s.variationId), { s, qty: (need.get(String(s.variationId))?.qty || 0) + qty });
    else if (sp[name]) { fee += sp[name] * qty; feeLines.push(`Tiền cước ${name} x${qty}: ${(sp[name] * qty).toLocaleString('vi-VN')}đ`); }
  }
  const out = [...items];
  for (const [vid, { s, qty }] of need) {
    const have = items.filter((it) => String(it.variationId ?? it.variation_id) === vid && !it.racket).reduce((a, it) => a + Math.max(1, parseInt(it.quantity, 10) || 1), 0);
    if (qty > have) out.push({ variationId: s.variationId, quantity: qty - have, name: `Cước ${s.name} (căng cho vợt)` });
  }
  return { items: out, fee, feeLines };
}

async function stringProducts(env, ctx) {
  const [cfg, all] = await Promise.all([appConfig(env, ctx), pricedProducts(env, ctx)]);
  const chip = (cfg.categoryChips || []).find((c) => plain(c.label) === 'cuoc' && c.cat);
  const cats = chip ? ids(chip.cat) : new Set();
  const pool = all.filter((x) => (!cats.size || x.categories.some((c) => cats.has(String(c.id)))) && x.variations.some((v) => v.price != null));
  const key = (x) => plain(x).replace(/[^a-z0-9]/g, '');
  const item = (name, x) => {
    const v = [...x.variations].filter((y) => y.price != null).sort((a, b) => a.price - b.price)[0];
    return { name, productId: x.id, variationId: v.id, price: v.price, listPrice: v.listPrice ?? null, promoName: v.promoName || x.promoName || null, image: x.image || null };
  };
  const names = cfg.strings || [];
  if (!names.length) return pool.map((x) => item(x.name, x));
  return names.map((n) => {
    const k = key(n);
    const hit = pool.filter((x) => key(x.name).includes(k)).sort((a, b) => a.name.length - b.name.length)[0];
    return hit ? item(n, hit) : { name: n };
  });
}

// ---- Cài đặt app từ Google Sheet (tab "Cài đặt app" xuất bản dạng CSV) ----
// Cột: Mục | Tên | Giá trị | Tuỳ chọn | Ghi chú. Mục nào trống hoặc lỗi thì app dùng giá trị mặc định trong code.
async function configRows(env, ctx) {
  if (!env.CONFIG_CSV_URL) return [];
  const text = await swr(ctx, 'app-config-v2', Number(env.CACHE_SECONDS || 300), async () => {
    const r = await fetch(env.CONFIG_CSV_URL, { redirect: 'follow' });
    if (!r.ok) { console.error('Không đọc được Cài đặt app', r.status); return null; }
    const s = await r.text();
    if (/^\s*</.test(s)) { console.error('Cài đặt app chưa xuất bản dạng CSV'); return null; }
    return s;
  });
  if (text == null) return [];
  return parseCSV(text).slice(1).map((r) => r.map((c) => String(c || '').trim()));
}

// Mã giảm giá đọc riêng, không nằm trong /api/config (để khách không xem được danh sách mã)
export async function promos(env, ctx) {
  const rows = await configRows(env, ctx);
  const sheet = parsePromos(rows.filter((r) => plain(r[0]) === 'ma giam gia' && r[1]), plain);
  // Mã tạo trên Pancake (Khuyến mãi → Mã giảm giá); trùng tên thì dòng trong sheet được ưu tiên
  const pc = await pancakeVouchers(env, { pancake, ctx, flatCats }).catch((e) => { console.error('Đọc voucher Pancake lỗi', e.message); return []; });
  return [...sheet, ...pc.filter((v) => !sheet.some((x) => x.code === v.code))];
}

// Tính giảm giá cho giỏ: khuyến mãi tự động Pancake + mã khách nhập.
// Khuyến mãi loại "không cộng dồn" (exclude) chỉ lấy 1 trong 2, phần nào giảm nhiều hơn.
async function cartDiscounts(env, ctx, items, code, phone) {
  const base = await cartBase(env, ctx, items);
  const autos = await pancakeAutoPromos(env, { pancake, ctx, flatCats }).catch((e) => { console.error('Đọc khuyến mãi Pancake lỗi', e.message); return []; });
  const { best, hint } = bestAuto(autos, base, autos.some((p) => p.sources.length) ? await orderSourceMatch(env, ctx) : []);
  let promo = null; let promoError;
  if (code) {
    try { promo = await applyPromo(env, await promos(env, ctx), { code, scope: 'shop', subtotal: base.subtotal, phone, eligible: base.eligible }); }
    catch (e) { if (!e.status) throw e; promoError = e.message; }
  }
  let auto = best;
  let note;
  if (auto && promo && auto.exclude) {
    if (promo.discount >= auto.discount) { note = `${auto.name} không dùng chung với mã giảm giá, đã chọn mã vì giảm nhiều hơn`; auto = null; }
    else { note = `Mã ${promo.code} không dùng chung với ${auto.name}, đã chọn khuyến mãi vì giảm nhiều hơn`; promo = null; }
  }
  const discount = Math.min(base.subtotal, (auto?.discount || 0) + (promo?.discount || 0));
  return { prices: base.prices, subtotal: base.subtotal, stringFee: base.stringFee, added: base.added, auto, promo, promoError, note, hint, discount, total: base.subtotal - discount };
}

// Giỏ hàng -> tạm tính + hàm tính phần tiền thuộc các danh mục (cho mã giới hạn danh mục)
async function cartBase(env, ctx, rawItems) {
  const { items, fee } = await withStrings(env, ctx, Array.isArray(rawItems) ? rawItems.slice(0, 50) : []);
  const byId = new Map();
  for (const p of await pricedProducts(env, ctx)) for (const v of p.variations) byId.set(String(v.id), { v, cats: p.categories.map((c) => String(c.id)) });
  const lines = (Array.isArray(items) ? items.slice(0, 50) : []).map((it) => {
    const x = byId.get(String(it.variationId ?? it.variation_id));
    return x ? { price: lineTotal(x.v, Math.max(1, Math.min(999, parseInt(it.quantity, 10) || 1))), cats: x.cats } : null;
  }).filter(Boolean);
  // Giá hiện tại từng phân loại (đã gồm giá sale Pancake) để giỏ hàng cập nhật giá cũ lưu trong máy
  const prices = {};
  for (const it of Array.isArray(items) ? items.slice(0, 50) : []) {
    const x = byId.get(String(it.variationId ?? it.variation_id));
    if (x) prices[String(x.v.id)] = { price: x.v.price || 0, listPrice: x.v.listPrice || null, promoName: x.v.promoName || null };
  }
  return {
    prices,
    subtotal: lines.reduce((a, l) => a + l.price, 0) + fee,
    stringFee: fee,
    added: items.slice(Math.min(items.length, rawItems?.length || 0)).map((it) => ({ variationId: it.variationId, quantity: it.quantity, name: it.name })),
    eligible: (cats) => lines.filter((l) => l.cats.some((c) => cats.has(c))).reduce((a, l) => a + l.price, 0),
  };
}

export async function appConfig(env, ctx) {
  if (!env.CONFIG_CSV_URL) return {};
  const rows = await configRows(env, ctx);
  if (!rows.length) return {};
  const by = (m) => rows.filter((r) => plain(r[0]) === plain(m) && r[1]);
  const pick = (m, name) => by(m).find((r) => plain(r[1]) === plain(name))?.[2] || undefined;
  const slug = (x) => plain(x).replace(/[^a-z0-9]+/g, '-');
  const cfg = {};

  let phone = (pick('Cửa hàng', 'Hotline') || '').replace(/[^\d+]/g, '');
  if (/^\d{9}$/.test(phone)) phone = '0' + phone; // Sheet hay bỏ số 0 đầu
  const shop = {
    name: pick('Cửa hàng', 'Tên shop'), address: pick('Cửa hàng', 'Địa chỉ'), hours: pick('Cửa hàng', 'Giờ mở cửa'),
    phone: phone || undefined, phoneText: phone ? phone.replace(/^(\d{4})(\d{3})(\d+)$/, '$1.$2.$3') : undefined,
    zaloOA: pick('Cửa hàng', 'Zalo OA ID'),
    // Trang Chính sách & Điều khoản (Zalo yêu cầu ghi rõ đơn vị kinh doanh)
    company: pick('Cửa hàng', 'Đơn vị kinh doanh'), taxId: pick('Cửa hàng', 'Mã số thuế'), email: pick('Cửa hàng', 'Email'),
  };
  cfg.shop = shop;
  // Tích điểm (điểm Pancake): giá trị 1 điểm để app hiện "≈ X đ". Để trống = không hiện.
  cfg.pointValue = num(pick('Tích điểm', 'Giá trị 1 điểm (đ)')) || null;
  cfg.banner = { tag: pick('Banner', 'Nhãn'), title: pick('Banner', 'Tiêu đề'), sub: pick('Banner', 'Dòng phụ'), button: pick('Banner', 'Nút') };
  cfg.shirtBanner = { title: pick('Banner áo', 'Tiêu đề'), sub: pick('Banner áo', 'Dòng phụ') };
  const free = num(pick('Áo', 'Miễn phí in từ (số áo)'));
  if (free) cfg.freePrintMin = free;

  const sports = by('Môn').map((r) => ({ key: slug(r[1]), label: r[1], q: r[2] || r[1].toLowerCase() }));
  if (sports.length) cfg.sports = sports;
  const chips = by('Danh mục').map((r) => {
    const cat = r[3].replace(/[^\d,]/g, '');
    return cat ? { key: slug(r[1]), label: r[1], cat } : { key: slug(r[1]), label: r[1], q: r[2] || r[1].toLowerCase() };
  });
  if (chips.length) cfg.categoryChips = chips;
  const strings = by('Cước').map((r) => r[1]);
  if (strings.length) cfg.strings = strings;
  // Giá cước 1 vợt (cột Giá trị, đ; mua vợt miễn công căng). Để trống = app ghi "shop báo giá"
  const sp = {};
  for (const r of by('Cước')) { const v = num(r[2]); if (v) sp[r[1]] = v; }
  cfg.stringPrices = sp;
  const kg = by('Mức căng').map((r) => Math.round(parseFloat(r[1].replace(',', '.')) * 10)).filter((n) => n >= 80 && n <= 140);
  if (kg.length) cfg.kgPresets = kg;
  const tpls = by('Mẫu in').map((r, i) => {
    const o = plain(r[3]);
    const custom = o.includes('mo ta');
    return { id: custom ? 0 : i + 1, label: r[1], desc: r[2], number: o.includes('so'), club: o.includes('clb'), sponsor: o.includes('tai tro'), custom };
  });
  if (tpls.length) cfg.printTemplates = tpls;
  const times = by('Giờ lấy').map((r) => r[1]);
  if (times.length) cfg.pickupTimes = times;

  // Đặt sân (giá hiện công khai trong app) + tài khoản nhận cọc
  const n = (name) => num(String(pick('Sân', name) || '').replace(/[.,\s]/g, ''));
  const peak = String(pick('Sân', 'Giờ cao điểm') || '17-21').match(/(\d{1,2})\D+(\d{1,2})/);
  cfg.court = {
    count: n('Số sân') || 2,
    open: n('Giờ mở cửa') ?? 5,
    close: n('Giờ đóng cửa') || 22,
    step: n('Bước đặt (phút)') || 30,
    minMinutes: n('Tối thiểu mỗi buổi (phút)') || 60,
    priceWeekday: n('Giá ngày thường (đ/giờ)') || null,
    pricePeak: n('Giá cao điểm & cuối tuần (đ/giờ)') || null,
    priceMonthly: n('Giá cố định tháng (đ/giờ)') || null,
    peakFrom: peak ? Number(peak[1]) : 17,
    peakTo: peak ? Number(peak[2]) : 21,
    depositPct: n('Cọc tối thiểu (%)') || null,
    cancelHours: n('Huỷ trước (giờ)') ?? 4,
  };
  cfg.bank = { name: pick('Ngân hàng', 'Tên ngân hàng'), account: (pick('Ngân hàng', 'Số tài khoản') || '').replace(/\s/g, '') || undefined, owner: pick('Ngân hàng', 'Chủ tài khoản') };
  return cfg;
}

// ---- kiểm tra dữ liệu khách gửi lên ----
const PHONE = /^(0|\+84)\d{9}$/;
const str = (x, max = 200) => (typeof x === 'string' ? x.trim().slice(0, max) : '');

function checkCustomer(c = {}) {
  const name = str(c.name, 80);
  const phone = str(c.phone, 15).replace(/[\s.]/g, '');
  if (!name) throw Object.assign(new Error('Thiếu họ tên'), { status: 400 });
  if (!PHONE.test(phone)) throw Object.assign(new Error('Số điện thoại không hợp lệ'), { status: 400 });
  return { name, phone, address: str(c.address, 300) };
}

function racketNote(r, prices = {}) {
  if (!r) return '';
  const p = prices[str(r.string, 60)];
  return `CĂNG VỢT: cước ${str(r.string, 60) || '?'}, ${Number(r.kg).toFixed(1)} kg${p ? ` · tiền cước ${p.toLocaleString('vi-VN')}đ` : ''}, miễn công căng (tiền cước đã tính trong đơn)`;
}

function printNote(p) {
  if (!p) return '';
  const lines = [`IN ÁO: ${str(p.template, 40)}`];
  if (p.club) lines.push(`Tên CLB: ${str(p.club, 80)}`);
  if (p.sponsor) lines.push(`Nhà tài trợ: ${str(p.sponsor, 80)}`);
  if (p.players) lines.push(`Danh sách:\n${str(p.players, 2000)}`);
  if (p.custom) lines.push(`Mô tả mẫu: ${str(p.custom, 500)}`);
  lines.push('(Logo/ảnh mẫu: khách gửi qua Zalo OA)');
  return lines.join('\n');
}

// Nguồn đơn "Zalo Mini App" trên Pancake: tìm id theo tên (ORDER_SOURCE_NAME), cache 1 giờ. Không thấy thì bỏ qua.
async function orderSourceInfo(env, ctx) {
  const name = plain(env.ORDER_SOURCE_NAME || 'Zalo Mini App');
  const key = new Request('https://cache.local/order-source-v2');
  const hit = await caches.default.match(key);
  if (hit) return hit.json();
  let info = { id: null, parents: [] };
  try {
    const d = await pancake(env, '/order_source');
    const list = d.data || d.order_sources || [];
    // nguồn con nằm trong nguồn cha (vd "Zalo Mini App" thuộc "Zalo"): nhớ cả nguồn cha
    const flat = list.flatMap((x) => [{ ...x, parent: x.parent_id ?? null }, ...(x.children || x.sub_sources || []).map((c) => ({ ...c, parent: c.parent_id ?? x.id }))]);
    const me = flat.find((x) => plain(x.name ?? x.title) === name);
    if (me) info = { id: me.id, parents: me.parent != null ? [me.parent] : [] };
  } catch (e) { console.error('Không đọc được nguồn đơn', e.message); }
  if (info.id != null) ctx.waitUntil(caches.default.put(key, new Response(JSON.stringify(info), { headers: { 'cache-control': 'max-age=3600' } })));
  return info;
}
export async function orderSourceId(env, ctx) { return (await orderSourceInfo(env, ctx)).id; }
// Các mã nguồn coi là "đơn từ app" khi khuyến mãi Pancake giới hạn nguồn đơn (nguồn app + nguồn cha)
async function orderSourceMatch(env, ctx) { const i = await orderSourceInfo(env, ctx); return i.id == null ? [] : [i.id, ...i.parents].map(String); }

async function createOrder(env, body, ctx, uid = null) {
  const customer = checkCustomer(body.customer);
  // Giá lấy lại ở server, không tin giá app gửi lên
  const priceOf = new Map();
  for (const p of await pricedProducts(env, ctx)) for (const v of p.variations) priceOf.set(String(v.id), v);
  const raw = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
  if (!raw.length) throw Object.assign(new Error('Giỏ hàng trống'), { status: 400 });
  const { items, fee: stringFee, feeLines } = await withStrings(env, ctx, raw);

  const notes = ['[ĐƠN ZALO MINI APP]'];
  const stringPrices = (await appConfig(env, ctx).catch(() => ({}))).stringPrices || {};
  const pancakeItems = items.map((it) => {
    const qty = Math.max(1, Math.min(999, parseInt(it.quantity, 10) || 1));
    const extra = [racketNote(it.racket, stringPrices), printNote(it.print)].filter(Boolean).join('\n');
    if (extra) notes.push(`- ${str(it.name, 120)} x${qty}\n${extra}`);
    const v = priceOf.get(String(it.variationId));
    if (!v) throw Object.assign(new Error('Có sản phẩm không còn bán, vui lòng tải lại giỏ hàng'), { status: 400 });
    const item = { variation_id: v.id, quantity: qty };
    // Giá app (sheet) thấp hơn giá Pancake: gửi phần giảm mỗi sản phẩm để đơn trên POS đúng số tiền.
    // Giá sale từ khuyến mãi Pancake thì KHÔNG gửi: Pancake tự áp khuyến mãi đó khi tạo đơn (đơn #179 bị trừ 2 lần).
    if (!v.promoName && v.basePrice != null && v.price < v.basePrice) item.discount_each_product = v.basePrice - v.price;
    return item;
  });
  const subtotal = pancakeItems.reduce((a, it) => a + lineTotal(priceOf.get(String(it.variation_id)) || {}, it.quantity), 0) + stringFee;
  for (const l of feeLines) notes.push(l);
  const disc = await cartDiscounts(env, ctx, items, body.promo, customer.phone);
  if (body.promo && disc.promoError) throw Object.assign(new Error(disc.promoError), { status: 400 });
  const { promo, auto } = disc;
  if (auto) notes.push(`Khuyến mãi "${auto.name}": -${auto.discount.toLocaleString('vi-VN')}đ`);
  if (promo) notes.push(`Mã giảm giá ${promo.code}: -${promo.discount.toLocaleString('vi-VN')}đ`);
  const pickup = body.delivery === 'store';
  notes.push(pickup ? 'Nhận tại cửa hàng' : 'Giao tận nơi');
  notes.push(`Thanh toán: ${body.payment === 'bank' ? 'Chuyển khoản' : 'Tiền mặt khi nhận'}`);
  const payCode = body.payment === 'bank' && PAY_CODE.test(String(body.payCode || '')) ? String(body.payCode) : null;
  if (payCode) notes.push(`Nội dung chuyển khoản: ${payCode}`);
  if (body.note) notes.push(`Ghi chú khách: ${str(body.note, 500)}`);
  // Khách muốn dùng điểm tích lũy Pancake (chỉ khi trả tiền mặt): nhân viên trừ điểm trên POS khi xác nhận
  let pointsLine = '';
  if (body.usePoints && uid && !String(uid).startsWith('g') && body.payment !== 'bank') {
    const c = await findCustomer(env, pancake, customer.phone).catch(() => null);
    const pts = Math.floor(Number(c?.reward_point) || 0);
    if (pts > 0) pointsLine = `⭐ Khách muốn dùng điểm tích lũy (đang có ${pts.toLocaleString('vi-VN')} điểm): trừ điểm trên POS khi xác nhận đơn`;
    if (pointsLine) notes.push(pointsLine);
  }

  const order = {
    bill_full_name: customer.name,
    bill_phone_number: customer.phone,
    shipping_address: pickup ? undefined : { full_name: customer.name, phone_number: customer.phone, address: customer.address },
    items: pancakeItems,
    note: notes.join('\n'),
  };
  // Khuyến mãi tự động theo đơn của Pancake cũng do Pancake tự áp, chỉ gửi phần giảm của mã
  const sendDiscount = disc.discount - (auto?.discount || 0);
  if (sendDiscount > 0) order.total_discount = sendDiscount;
  if (stringFee > 0) order.surcharge = stringFee; // tiền cước chưa có sản phẩm trên Pancake
  const source = await orderSourceId(env, ctx);
  let res;
  if (source != null) {
    try { res = await pancake(env, '/orders', { method: 'POST', body: { ...order, order_sources: source } }); }
    catch (e) { console.error('Tạo đơn kèm nguồn lỗi, thử lại không kèm nguồn', JSON.stringify(e.detail || {}).slice(0, 300)); }
  }
  if (!res) res = await pancake(env, '/orders', { method: 'POST', body: order });
  const orderId = res.data?.id ?? res.id ?? null;
  const total = subtotal - disc.discount;
  // Đối chiếu tổng tiền Pancake tính với tổng app báo khách; lệch thì báo nhân viên trên Telegram
  const d = res.data || res;
  const pkTotal = [d.total_price_after_sub_discount, d.cod].map(Number).find((x) => Number.isFinite(x) && x > 0);
  if (pkTotal != null && Math.abs(pkTotal - total) >= 1000) {
    ctx.waitUntil(notifyText(env, `⚠️ Đơn #${orderId}: Pancake tính ${pkTotal.toLocaleString('vi-VN')}đ, app báo khách ${total.toLocaleString('vi-VN')}đ. Kiểm tra lại khuyến mãi trên đơn.`));
  }
  if (promo) ctx.waitUntil(recordUse(env, promo, customer.phone, `O${orderId ?? Date.now()}`));
  if (payCode && orderId) ctx.waitUntil(claimPayCode(env, payCode, orderId, total).catch((e) => console.error('Lưu mã chuyển khoản lỗi', e.message)));
  if (orderId) ctx.waitUntil(trackOrder(env, { id: orderId, phone: customer.phone, total, userId: uid }).catch((e) => console.error('Lưu đơn theo dõi lỗi', e.message)));
  const zaloOrderId = body.zaloOrderId ? String(body.zaloOrderId).slice(0, 64) : null;
  if (zaloOrderId && orderId) ctx.waitUntil(linkOrder(env, { zaloOrderId, kind: 'shop', ref: orderId, method: body.payment === 'bank' ? 'BANK' : 'COD', amount: total }));
  ctx.waitUntil(notifyText(env, [
    `🛒 ĐƠN MỚI TỪ ZALO MINI APP${orderId ? ` · #${orderId}` : ''}`,
    `Khách: ${customer.name} · ${customer.phone}`,
    ...items.map((it) => `• ${str(it.name, 120)} x${Math.max(1, parseInt(it.quantity, 10) || 1)}${it.racket ? ` (căng ${str(it.racket.string, 60)} ${Number(it.racket.kg).toFixed(1)}kg)` : ''}${it.print ? ' (in áo)' : ''}`),
    auto ? `KM ${auto.name}: -${auto.discount.toLocaleString('vi-VN')}đ` : '',
    promo ? `Mã ${promo.code}: -${promo.discount.toLocaleString('vi-VN')}đ` : '',
    `Tạm tính: ${total.toLocaleString('vi-VN')}đ · ${pickup ? 'Nhận tại cửa hàng' : `Giao: ${customer.address}`}`,
    `Thanh toán: ${body.payment === 'bank' ? 'Chuyển khoản' : 'Tiền mặt khi nhận'}`,
    body.note ? `Ghi chú: ${str(body.note, 300)}` : '',
    pointsLine,
    zaloOrderId && body.payment === 'bank' ? `Khách đã chuyển khoản qua Zalo${payCode ? ` (nội dung ${payCode})` : ''}, kiểm tra tài khoản rồi bấm Đã nhận tiền.` : '',
  ].filter(Boolean).join('\n'), zaloOrderId && body.payment === 'bank' && orderId ? { inline_keyboard: [[{ text: '✅ Đã nhận tiền', callback_data: `pay:${orderId}` }]] } : undefined));
  return { ok: true, orderId, total, discount: disc.discount };
}

async function createBooking(env, body, ctx) {
  const customer = checkCustomer(body.customer);
  const service = body.service === 'shoe' ? 'THAY ĐẾ GIÀY' : 'CĂNG VỢT';
  const lines = [`[ĐẶT LỊCH ZALO MINI APP] ${service}`, `Thời gian: ${str(body.time, 10)} ngày ${str(body.date, 20)}`];
  if (body.service === 'racket') lines.push(`${racketNote(body.racket)}, ${parseInt(body.racket?.count, 10) || 1} vợt`);
  if (body.service === 'shoe' && body.shoe?.desc) lines.push(`Mô tả: ${str(body.shoe.desc, 500)}`);
  const order = {
    bill_full_name: customer.name,
    bill_phone_number: customer.phone,
    items: env.SERVICE_VARIATION_ID ? [{ variation_id: env.SERVICE_VARIATION_ID, quantity: 1 }] : [],
    note: lines.join('\n'),
  };
  const res = await pancake(env, '/orders', { method: 'POST', body: order });
  const orderId = res.data?.id ?? res.id ?? null;
  ctx.waitUntil(notifyText(env, [`🧵 ${lines[0].replace('[ĐẶT LỊCH ZALO MINI APP] ', 'ĐẶT LỊCH ')}${orderId ? ` · #${orderId}` : ''}`, ...lines.slice(1), `Khách: ${customer.name} · ${customer.phone}`].join('\n')));
  return { ok: true, orderId };
}

export default {
  // Cron (wrangler.toml [triggers]): 6h sáng giờ VN gửi lịch sân hôm nay vào nhóm Telegram
  // Cron "*/15 * * * *": nhắc nhân viên các lượt sân sắp tới giờ chơi; thứ Hai 6h thêm báo cáo tuần trước
  async scheduled(event, env, ctx) {
    if (event.cron === '*/15 * * * *') {
      ctx.waitUntil(courtReminders(env).catch((e) => console.error('Nhắc lịch sân lỗi', e.message)));
      ctx.waitUntil(syncOpenOrders(env, { pancake, ctx }).catch((e) => console.error('Đồng bộ đơn lỗi', e.message)));
      return;
    }
    ctx.waitUntil(morningReport(env).catch((e) => console.error('Báo lịch sáng lỗi', e.message)));
    const vnDay = new Date(Date.now() + 7 * 3600e3).getUTCDay();
    if (vnDay === 1) ctx.waitUntil(weeklyReport(env, { pancake, appConfig, plain, ctx }).catch((e) => console.error('Báo cáo tuần lỗi', e.message)));
  },
  async fetch(request, env, ctx) {
    const origin = request.headers.get('origin') || '';
    const allow = env.ALLOWED_ORIGINS === '*' ? '*' : (ids(env.ALLOWED_ORIGINS).has(origin) ? origin : '');
    const cors = { 'access-control-allow-origin': allow, 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'content-type, authorization' };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    const url = new URL(request.url);
    const p = url.pathname;
    try {
      let res = await handleCourts(request, env, url, { json, pancake, appConfig, promos, allProducts, orderSourceId, plain, ctx })
        || await handleAccount(request, env, url, { json, pancake, appConfig, ctx });
      if (!res && request.method === 'POST' && p === '/api/sepay/webhook') {
        const r = await sepayWebhook(env, { json, pancake, appConfig, promos, allProducts, orderSourceId, plain, ctx }, request);
        res = json(r.body, r.status);
      }
      if (!res && request.method === 'POST' && p.startsWith('/api/pancake/webhook/')) {
        const r = await pancakeWebhook(env, { pancake, ctx }, request, p.split('/').pop());
        res = json(r.body, r.status);
      }
      if (res) {
        // route tài khoản đã xử lý
      } else if (request.method === 'GET' && p === '/api/categories') {
        res = await cached(request, env, ctx, async () => {
          const d = await pancake(env, '/categories');
          return flatCats(d.data || d.categories || []);
        });
      } else if (request.method === 'GET' && p === '/api/export.csv') {
        // Danh sách biến thể từ Pancake cho Google Sheet: =IMPORTDATA("<địa chỉ>/api/export.csv")
        const all = await allProducts(env, ctx);
        const esc = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
        const lines = [['Mã vạch', 'Tên sản phẩm', 'Phân loại', 'Giá Pancake', 'Danh mục', 'Mã biến thể Pancake'].map(esc).join(',')];
        for (const x of all) for (const v of x.variations) {
          lines.push([v.barcode || '', x.name, v.attrs.map((a) => a.value).join(' / '), v.basePrice ?? '', x.categories.map((c) => c.name).join(', '), v.id].map(esc).join(','));
        }
        res = new Response(lines.join('\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'public, max-age=300' } });
      } else if (request.method === 'POST' && p === '/api/cart/quote') {
        // Giỏ hàng: tạm tính, khuyến mãi tự động, mã giảm giá, câu nhắc mua thêm
        const b = await request.json();
        const uid = await sessionUser(env, request);
        const phone = uid && env.DB ? (await env.DB.prepare('SELECT phone FROM users WHERE id = ?').bind(uid).first().catch(() => null))?.phone : '';
        res = json(await cartDiscounts(env, ctx, b.items, b.code, phone || String(b.phone || '').replace(/[\s.]/g, '')), 200, { 'cache-control': 'no-store' });
      } else if (request.method === 'POST' && p === '/api/promo/check') {
        // Xem trước mã ở giỏ hàng; số tiền thật tính lại khi tạo đơn
        const b = await request.json();
        const uid = await sessionUser(env, request);
        const phone = uid && env.DB ? (await env.DB.prepare('SELECT phone FROM users WHERE id = ?').bind(uid).first().catch(() => null))?.phone : '';
        const base = Array.isArray(b.items) && b.items.length ? await cartBase(env, ctx, b.items) : null;
        const r = await applyPromo(env, await promos(env, ctx), { code: b.code, scope: b.scope === 'court' ? 'court' : 'shop',
          subtotal: base ? base.subtotal : Math.max(0, parseInt(b.subtotal, 10) || 0), eligible: base?.eligible, phone: phone || String(b.phone || '').replace(/[\s.]/g, '') });
        if (!r) throw Object.assign(new Error('Nhập mã giảm giá'), { status: 400 });
        res = json(r);
      } else if (request.method === 'GET' && p === '/api/config') {
        res = json(await appConfig(env, ctx), 200, { 'cache-control': `public, max-age=${env.CACHE_SECONDS || 300}` });
      } else if (request.method === 'GET' && p === '/api/strings') {
        // Cước để chọn khi căng vợt: sản phẩm cước trên Pancake (danh mục "Cước" trong Cài đặt app),
        // theo thứ tự các dòng "Cước" trong sheet; cước không có trên Pancake thì không kèm giá
        res = json(await stringProducts(env, ctx), 200, { 'cache-control': `public, max-age=${env.CACHE_SECONDS || 300}` });
      } else if (request.method === 'GET' && p === '/api/products') {
        const all = await pricedProducts(env, ctx);
        const cats = ids(url.searchParams.get('category')); // có thể nhiều id, cách nhau dấu phẩy
        const q = plain(url.searchParams.get('q'));
        const kind = url.searchParams.get('kind');
        const inStock = url.searchParams.get('instock') === '1';
        let list = all.filter((x) => (!cats.size || x.categories.some((c) => cats.has(String(c.id)))) && (!q || plain(x.name).includes(q))
          && (!kind || x.kind === kind) && (!inStock || x.inStock));
        const sort = url.searchParams.get('sort');
        if (sort === 'asc' || sort === 'desc') list = [...list].sort((a, b) => ((a.minPrice ?? 1e12) - (b.minPrice ?? 1e12)) * (sort === 'asc' ? 1 : -1));
        // Trang danh sách chỉ cần dữ liệu để vẽ thẻ sản phẩm; chi tiết biến thể lấy ở /api/products/:id
        const size = Math.min(60, Math.max(1, parseInt(url.searchParams.get('size'), 10) || 20));
        const pages = Math.max(1, Math.ceil(list.length / size));
        const page = Math.min(pages, Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1));
        const items = list.slice((page - 1) * size, page * size).map((x) => ({
          id: x.id, name: x.name, kind: x.kind, image: x.image, minPrice: x.minPrice, minListPrice: x.minListPrice, inStock: x.inStock, promoName: x.promoName,
        }));
        res = json({ items, total: list.length, page, pages }, 200, { 'cache-control': `public, max-age=${env.CACHE_SECONDS || 300}` });
      } else if (request.method === 'GET' && p.startsWith('/api/products/')) {
        const id = decodeURIComponent(p.split('/').pop());
        const all = await pricedProducts(env, ctx);
        res = json(all.find((x) => String(x.id) === id) || null);
      } else if (request.method === 'GET' && p.startsWith('/api/debug/') && env.DEBUG === '1') {
        // Xem cấu trúc dữ liệu gốc để chỉnh code. Đã xoá giá nhập / giá vốn.
        const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (/(import|cost|wholesale|last_imported|api_key)/i.test(k) ? undefined : v)));
        if (p === '/api/debug/categories') res = json(strip(await pancake(env, '/categories')));
        else {
          const d = await pancake(env, '/products/variations', { query: { page_size: 3 } });
          const { data, ...meta } = d;
          res = json(strip({ meta, sample: data }));
        }
      } else if (request.method === 'POST' && (p === '/api/orders' || p === '/api/bookings') && env.REQUIRE_LOGIN === '1' && !(await sessionUser(env, request))) {
        // Chống đơn rác: chỉ tài khoản Zalo đã đăng nhập mới đặt được
        res = json({ error: 'Vui lòng đăng nhập Zalo để đặt hàng' }, 401);
      } else if (request.method === 'POST' && (p === '/api/checkout/notify' || p === '/api/checkout/callback')) {
        // Webhook của Zalo Checkout SDK
        res = json(await checkoutWebhook(env, request, p.endsWith('notify') ? 'notify' : 'callback'));
      } else if (request.method === 'GET' && p === '/api/checkout/qr') {
        // Mã VietQR (chuỗi EMV) cho popup chuyển khoản của Zalo
        const cfg = await appConfig(env, ctx);
        const amount = Math.max(0, Math.round(Number(url.searchParams.get('amount')) || 0));
        res = json({ qrContent: amount ? vietQR(cfg.bank, amount, url.searchParams.get('info') || '') : null }, 200, { 'cache-control': 'no-store' });
      } else if (request.method === 'POST' && p === '/api/checkout/cod') {
        // Tham số + mac cho Payment.createOrder (COD). null = chưa cài key, app đặt như cũ
        const b = await request.json();
        const priceOf = new Map();
        for (const pr of await pricedProducts(env, ctx)) for (const v of pr.variations) priceOf.set(String(v.id), v);
        const raw = (Array.isArray(b.items) ? b.items.slice(0, 50) : []).map((it) => ({ variationId: it.variationId, quantity: Math.max(1, Math.min(999, parseInt(it.quantity, 10) || 1)), racket: it.racket || null }));
        const disc = await cartDiscounts(env, ctx, raw, b.promo, String(b.phone || '').replace(/[\s.]/g, ''));
        const { items, fee } = await withStrings(env, ctx, raw);
        const item = items.map((it) => ({ id: it.variationId, amount: lineTotal(priceOf.get(String(it.variationId)) || {}, it.quantity) }));
        if (fee) item.push({ id: 'cuoc', amount: fee });
        res = json({ checkout: await codCheckout(env, { amount: disc.total, desc: 'Đơn hàng Mạnh Hoàng Sport', item, extra: { src: 'cart' } }) }, 200, { 'cache-control': 'no-store' });
      } else if (request.method === 'POST' && p === '/api/orders') {
        res = json(await createOrder(env, await request.json(), ctx, await sessionUser(env, request)));
      } else if (request.method === 'POST' && p === '/api/bookings') {
        res = json(await createBooking(env, await request.json(), ctx));
      } else {
        res = json({ error: 'Không tìm thấy' }, 404);
      }
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return out;
    } catch (e) {
      console.error(e.message, JSON.stringify(e.detail || {}).slice(0, 1000));
      return json({ error: e.status ? e.message : 'Lỗi máy chủ, thử lại sau' }, e.status || 502, cors);
    }
  },
};
