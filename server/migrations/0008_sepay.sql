-- Mã nội dung chuyển khoản cho đơn hàng (app tạo, VD DHAB12CD) để SePay tự khớp tiền vào
CREATE TABLE IF NOT EXISTS pay_codes (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'shop',
  ref TEXT NOT NULL,               -- mã đơn Pancake
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | paid
  created_at INTEGER NOT NULL,
  paid_at INTEGER
);
-- Giao dịch tiền vào SePay gửi sang (chống trùng theo id, giữ lại giao dịch chưa khớp để khớp sau)
CREATE TABLE IF NOT EXISTS sepay_tx (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  matched TEXT,                    -- 'court:SXXXXX' | 'shop:DHXXXXXX'
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sepay_tx_unmatched ON sepay_tx(matched, created_at);
