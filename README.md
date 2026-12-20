# Mạnh Hoàng Sport – Zalo Mini App

Hai phần:

- `server/` – Cloudflare Worker đứng giữa mini app và Pancake POS. Giữ api key (Secrets Store), cache sản phẩm 5 phút, tạo đơn và lịch dịch vụ trên Pancake.
- `app/` – Zalo Mini App (React + ZaUI), theo thiết kế đã duyệt: Trang chủ, Danh mục, Chi tiết sản phẩm (căng vợt / in áo), Giỏ hàng, Đặt lịch.

## 1. Chạy server

```bash
cd server
npm install
npx wrangler login
npx wrangler deploy
```

Key đọc từ Secrets Store (`PANCAKE_API_KEY`, store `1ba8c02e…`), không nằm trong code.
Sau khi deploy, Wrangler in ra địa chỉ dạng `https://mhs-miniapp-api.<tai-khoan>.workers.dev`.

Kiểm tra nhanh trên trình duyệt:

- `<địa chỉ>/api/categories` – danh mục
- `<địa chỉ>/api/products` – sản phẩm

### Chỉnh cho khớp dữ liệu Pancake

1. Lấy id danh mục từ `/api/categories`, điền vào `wrangler.toml`:
   - `RACKET_CATEGORY_IDS` – danh mục vợt cầu lông (hiện tuỳ chọn căng vợt)
   - `SHIRT_CATEGORY_IDS` – danh mục áo (hiện tuỳ chọn in áo)
2. Nếu giá / tồn kho / size hiện sai: tạm thêm `DEBUG = "1"` vào `[vars]`, deploy, mở `/api/debug/variations` (đã lọc giá nhập), rồi sửa hàm `normalizeVariation()` trong `server/src/index.js`. Xong thì xoá `DEBUG`.
3. Đặt lịch dịch vụ tạo một đơn trên Pancake có ghi chú. Nếu Pancake không cho tạo đơn không có sản phẩm: tạo sản phẩm "Dịch vụ căng vợt / thay đế" giá 0 trên Pancake, điền id biến thể vào `SERVICE_VARIATION_ID`.
4. Khi chạy thật: đổi `ALLOWED_ORIGINS` từ `*` sang tên miền của mini app.

## 2. Chạy mini app

Cần Node.js và Zalo Mini App CLI (`npm i -g zmp-cli`).

```bash
cd app
npm install
copy .env.example .env      # rồi sửa VITE_API_BASE thành địa chỉ server
zmp login
zmp start                  # chạy thử trên máy
zmp deploy                 # đưa lên Zalo, quét QR để xem
```

- Đặt logo shop vào `app/public/logo.jpg`.
- Sửa loại cước trong `app/src/api.js` (`STRINGS`), và id danh mục cho từng môn (`SPORTS`).
- Nếu `zmp start` báo lỗi cấu hình: tạo khung mới bằng `zmp create` (chọn React), rồi chép thư mục `src/`, `app-config.json`, `public/` từ đây sang.

## Còn để sau

- Nút "Lấy số điện thoại từ Zalo": cần thêm bước xác thực ở server với App ID / secret của mini app.
- Gửi logo / ảnh mẫu ngay trong app: hiện khách gửi qua Zalo của shop.
