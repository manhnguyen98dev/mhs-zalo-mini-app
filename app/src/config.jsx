import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, SHOP, SPORTS, CATEGORY_CHIPS, STRINGS } from './api.js';

// Giá trị mặc định khi chưa đọc được tab "Cài đặt app" trên Google Sheet.
export const DEFAULTS = {
  shop: { ...SHOP, zaloOA: '' },
  banner: {
    tag: 'DỊCH VỤ TẠI CỬA HÀNG',
    title: 'Căng vợt lấy liền, chuẩn số kg bạn chọn',
    sub: 'Đặt lịch trước, tới nơi lấy ngay không phải chờ',
    button: 'Đặt lịch căng vợt',
  },
  shirtBanner: { title: 'Áo đội, áo CLB', sub: 'Mua từ 10 áo miễn phí in logo đội' },
  freePrintMin: 10,
  sports: SPORTS,
  categoryChips: CATEGORY_CHIPS,
  strings: STRINGS,
  stringPrices: {},
  kgPresets: [96, 100, 104, 108, 112],
  printTemplates: [
    { id: 1, label: 'Mẫu 1', desc: 'Logo ngực · Tên · Số áo · Tên CLB', number: true, club: true },
    { id: 2, label: 'Mẫu 2', desc: 'Logo ngực · Tên · Số áo · Tên CLB · Nhà tài trợ giữa ngực', number: true, club: true, sponsor: true },
    { id: 3, label: 'Mẫu 3', desc: 'Logo ngực · Tên · Tên CLB', number: false, club: true },
    { id: 0, label: 'Mẫu khác', desc: 'Tự mô tả hoặc gửi ảnh mẫu qua Zalo', custom: true },
  ],
  pickupTimes: ['8h', '10h', '14h', '16h', '17h', '18h', '19h', '20h'],
  court: { count: 2, open: 5, close: 22, step: 30, minMinutes: 60, priceWeekday: null, pricePeak: null, priceMonthly: null, peakFrom: 17, peakTo: 21, depositPct: null, cancelHours: 4 },
  bank: { name: '', account: '', owner: '' },
};

const clean = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));

export function mergeConfig(remote = {}) {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    const v = remote[k];
    if (v == null) continue;
    if (Array.isArray(DEFAULTS[k])) { if (Array.isArray(v) && v.length) out[k] = v; }
    else if (typeof DEFAULTS[k] === 'object') out[k] = { ...DEFAULTS[k], ...clean(v) };
    else out[k] = v;
  }
  return out;
}

const Ctx = createContext(DEFAULTS);

export function ConfigProvider({ children }) {
  const [cfg, setCfg] = useState(DEFAULTS);
  useEffect(() => { api.config().then((c) => setCfg(mergeConfig(c))).catch(() => {}); }, []);
  return <Ctx.Provider value={cfg}>{children}</Ctx.Provider>;
}

export const useConfig = () => useContext(Ctx);
