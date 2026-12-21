// Thanh toán qua Zalo Checkout SDK (Zalo bắt buộc). Server ký tham số, app mở popup của Zalo.
// Trả về { zaloOrderId } khi khách xác nhận; {} khi máy chủ chưa cài Checkout hoặc Zalo bản cũ chưa hỗ trợ (đặt như cũ).
import { Payment } from 'zmp-sdk/apis';
import { api } from './api.js';

const unsupported = (e) => e?.code === -1404 || /not support|không hỗ trợ/i.test(e?.message || '');
const cancelled = () => Object.assign(new Error('Bạn chưa hoàn tất thanh toán, đơn chưa được gửi'), { cancelled: true });

// Thanh toán khi nhận hàng
export async function payCOD(body) {
  const { checkout } = await api.checkoutCod(body);
  if (!checkout) return {};
  try {
    const r = await Payment.createOrder(checkout);
    if (!r?.orderId) throw cancelled();
    return { zaloOrderId: r.orderId };
  } catch (e) {
    if (unsupported(e)) return {};
    if (e?.cancelled) throw e;
    console.error('Checkout COD lỗi', e);
    throw Object.assign(new Error(e?.message ? `Thanh toán Zalo: ${e.message}` : 'Không mở được thanh toán Zalo'), { code: e?.code });
  }
}

// Chuyển khoản ngân hàng: popup Zalo mở sẵn app ngân hàng với mã VietQR
export async function payBank(amount, info, desc) {
  const { qrContent } = await api.checkoutQr(amount, info);
  if (!qrContent) return {};
  try {
    const r = await Payment.openCheckoutPopup({ amount, orderDescription: desc, qrContent, method: 'BANK' });
    if (r?.status === 'pay') return { zaloOrderId: r.orderId || null };
    throw cancelled();
  } catch (e) {
    if (unsupported(e)) return {};
    if (e?.cancelled) throw e;
    console.error('Checkout BANK lỗi', e);
    throw Object.assign(new Error(e?.message ? `Thanh toán Zalo: ${e.message}` : 'Không mở được thanh toán Zalo'), { code: e?.code });
  }
}
