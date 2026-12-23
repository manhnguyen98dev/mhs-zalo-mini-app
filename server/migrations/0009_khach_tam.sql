-- Đơn app ghi tài khoản đặt (để khách chế độ tạm chỉ xem đơn của chính mình)
ALTER TABLE app_orders ADD COLUMN user_id TEXT;
CREATE INDEX IF NOT EXISTS idx_app_orders_user ON app_orders(user_id, created_at);
