-- Zalo Checkout SDK: nối mã đơn Zalo với đơn shop (Pancake) / lịch sân
CREATE TABLE IF NOT EXISTS checkout_orders (
  zalo_order_id TEXT PRIMARY KEY,
  kind TEXT,            -- 'shop' | 'court'
  ref TEXT,             -- mã đơn Pancake hoặc mã lịch sân
  method TEXT,          -- COD / BANK / ... (từ app hoặc notify của Zalo)
  amount INTEGER,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | paid | failed
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkout_ref ON checkout_orders(kind, ref);
