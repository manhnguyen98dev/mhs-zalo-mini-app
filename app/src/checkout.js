// Thanh toán qua Zalo Checkout SDK (Zalo bắt buộc). Server ký tham số, app mở popup của Zalo.
// Trả về { zaloOrderId } khi khách xác nhận; {} khi máy chủ chưa cài Checkout hoặc Zalo bản cũ chưa hỗ trợ (đặt như cũ).
import { Payment, events, EventName } from 'zmp-sdk/apis';
import { api } from './api.js';

const unsupported = (e) => e?.code === -1404 || /not support|không hỗ trợ/i.test(e?.message || '');
const cancelled = () => Object.assign(new Error('Bạn chưa hoàn tất thanh toán, đơn chưa được gửi'), { cancelled: true });

// createOrder chỉ tạo giao dịch và mở trang Checkout; kết quả thật đến qua sự kiện PaymentDone / PaymentClose.
// resultCode: 1 thành công, 0 đang xử lý (COD đã xác nhận), -1 thất bại, -2 khách thoát không chọn.
function waitResult() {
  let off = () => {};
  const p = new Promise((resolve) => {
    const done = async (data) => {
      try { resolve(await Payment.checkTransaction({ data })); } catch (e) { resolve({ resultCode: -1, msg: e?.message }); }
    };
    const close = async (data) => {
      if (data?.resultCode === 0 && data?.zmpOrderId) {
        try { return resolve(await Payment.checkTransaction({ data: { zmpOrderId: data.zmpOrderId } })); } catch { /* dùng kết quả sự kiện */ }
      }
      resolve(data || { resultCode: -2 });
    };
    events.on(EventName.PaymentDone, done);
    events.on(EventName.PaymentClose, close);
    off = () => { events.off(EventName.PaymentDone, done); events.off(EventName.PaymentClose, close); };
    setTimeout(() => resolve({ resultCode: -2, timeout: true }), 15 * 60e3);
  });
  return { p: p.finally(() => off()), off };
}

// Thanh toán khi nhận hàng
export async function payCOD(body) {
  const { checkout } = await api.checkoutCod(body);
  if (!checkout) return {};
  const w = waitResult(); // nghe sự kiện trước khi mở Checkout
  try {
    const r = await Payment.createOrder(checkout);
    if (!r?.orderId) throw cancelled();
    const res = await w.p;
    if (!(res?.resultCode === 1 || res?.resultCode === 0)) throw cancelled();
    return { zaloOrderId: res.orderId || r.orderId };
  } catch (e) {
    w.off();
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
