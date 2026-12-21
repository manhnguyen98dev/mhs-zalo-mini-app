-- Đơn hàng tạo từ app: theo dõi trạng thái trên Pancake (webhook + kiểm tra định kỳ)
CREATE TABLE IF NOT EXISTS app_orders (
  order_id TEXT PRIMARY KEY,     -- mã đơn Pancake
  phone TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 0,  -- mã trạng thái Pancake (0 Mới, 3 Đã nhận, 6 Đã huỷ...)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  checked_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_app_orders_phone ON app_orders(phone);
CREATE INDEX IF NOT EXISTS idx_app_orders_check ON app_orders(status, checked_at);

-- Lịch sử đổi trạng thái (dùng cho tích điểm, giới thiệu bạn bè, tin Zalo báo khách)
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL,
  from_status INTEGER,
  to_status INTEGER NOT NULL,
  via TEXT NOT NULL,             -- webhook | poll
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id);
