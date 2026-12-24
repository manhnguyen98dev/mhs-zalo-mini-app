import { payCOD, payBank } from '../checkout.js';
import React, { useEffect, useState } from 'react';
import { Page, Header, useNavigate, useSnackbar } from 'zmp-ui';
import { api, money } from '../api.js';
import { useCart } from '../cart.jsx';
import { useAuth } from '../auth.jsx';
import { useConfig } from '../config.jsx';
import { useStrings } from '../strings.js';
import PromoBox from '../components/PromoBox.jsx';

export default function Cart() {
  const cart = useCart();
  const nav = useNavigate();
  const { openSnackbar } = useSnackbar();
  const [delivery, setDelivery] = useState('ship');
  const [payment, setPayment] = useState('cod');
  const [f, setF] = useState({ name: '', phone: '', address: '', note: '' });
  const [busy, setBusy] = useState(false);
  // Điểm tích lũy Pancake: khách chọn dùng, nhân viên trừ trên POS khi xác nhận đơn (chỉ tiền mặt)
  const [pts, setPts] = useState(null);
  const [usePoints, setUsePoints] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const auth = useAuth();
  const { stringPrices: SP = {} } = useConfig();
  // Tiền cước (giá trong sheet; mua vợt được miễn công căng), thu khi nhận vợt, không cộng vào tổng tiền hàng
  // Cước có sản phẩm Pancake đã nằm trong giỏ như 1 sản phẩm; chỉ cước chưa có trên Pancake mới tính riêng ở đây
  const strList = useStrings();
  const asItem = (n) => !!strList?.find((x) => x.name === n && x.variationId);
  // Máy chủ tự cộng tiền cước vào tạm tính: thêm dòng cước Pancake còn thiếu (q.added) hoặc tính theo giá sheet (q.stringFee)
  const loose = cart.items.filter((i) => i.racket && !asItem(i.racket.string));
  const added = q?.added || [];
  const stringFee = (q?.stringFee || 0) + added.reduce((a, x) => a + (strList?.find((s) => String(s.variationId) === String(x.variationId))?.price || 0) * x.quantity, 0);
  const stringUnknown = loose.some((i) => !SP[i.racket.string] && !asItem(i.racket.string));
  useEffect(() => { if (auth.user?.phone && !auth.user?.guest) api.myPoints().then(setPts).catch(() => setPts(null)); }, [auth.user?.phone]);
  // Máy chủ tính khuyến mãi tự động (Pancake) + mã giảm giá cho giỏ hiện tại
  const [code, setCode] = useState('');
  const [q, setQ] = useState(null);
  const itemsKey = JSON.stringify(cart.items.map((i) => [i.variationId, i.quantity, i.racket?.string]));
  const loadQuote = (c) => api.cartQuote({ code: c || undefined, phone: f.phone, items: cart.items.map((i) => ({ variationId: i.variationId, quantity: i.quantity, racket: i.racket || undefined })) })
    .then((r) => { setQ(r); if (r?.prices) cart.syncPrices(r.prices); }).catch(() => setQ(null));
  useEffect(() => { if (cart.items.length) loadQuote(code); }, [itemsKey, code]);
  const promo = q?.promo || null;
  const discount = q?.discount || 0;
  // Tạm tính lấy từ máy chủ (tính giảm giá theo dòng giống Pancake); chưa có thì dùng giá trong máy
  const sub = q?.subtotal ?? cart.total;
  const grand = Math.max(0, sub - discount);
  // Điền sẵn từ địa chỉ mặc định / tài khoản Zalo (chỉ điền ô còn trống)
  const fill = (a) => setF((x) => ({ ...x, name: a.name || x.name, phone: a.phone || x.phone, address: a.address || x.address }));
  useEffect(() => {
    const a = auth.defaultAddress;
    setF((x) => ({ ...x,
      name: x.name || a?.name || auth.user?.name || '',
      phone: x.phone || a?.phone || auth.user?.phone || '',
      address: x.address || a?.address || '' }));
  }, [auth.user, auth.defaultAddress]);

  async function submit() {
    if (!f.name.trim() || !f.phone.trim()) return openSnackbar({ text: 'Điền họ tên và số điện thoại', type: 'warning' });
    if (delivery === 'ship' && !f.address.trim()) return openSnackbar({ text: 'Điền địa chỉ nhận hàng', type: 'warning' });
    setBusy(true);
    try {
      // Chỉ tài khoản Zalo mới đặt được (503 = máy chủ chưa bật tài khoản: tạm cho đặt như cũ)
      if (!auth.loggedIn) await auth.login({ name: f.name, phone: f.phone }).catch((e) => { if (e.status !== 503) throw e; });
      const items = cart.items.map((i) => ({ variationId: i.variationId, name: `${i.name} ${i.attrsText}`, quantity: i.quantity, racket: i.racket, print: i.print }));
      // Thanh toán qua Zalo Checkout trước, khách xác nhận xong mới gửi đơn
      // Mã nội dung chuyển khoản riêng cho đơn này: SePay đọc mã để tự xác nhận tiền về
      const payCode = payment === 'bank' ? `DH${Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0')}` : undefined;
      const pay = payment === 'bank'
        ? await payBank(grand, payCode, `Đơn hàng Mạnh Hoàng Sport (${cart.count} sản phẩm)`)
        : await payCOD({ items, promo: promo?.code, phone: f.phone });
      await api.order({
        customer: { name: f.name, phone: f.phone, address: f.address },
        delivery, payment, note: f.note, promo: promo?.code, items, zaloOrderId: pay.zaloOrderId, payCode,
        usePoints: usePoints && payment === 'cod' && pts?.points > 0 ? true : undefined,
      });
      cart.clear();
      openSnackbar({ text: 'Đặt hàng thành công! Shop sẽ liên hệ xác nhận qua Zalo.', type: 'success', duration: 4000 });
      nav('/', { replace: true });
    } catch (e) {
      openSnackbar({ text: e.message, type: e.cancelled ? 'warning' : 'error' });
    } finally { setBusy(false); }
  }

  if (!cart.items.length) return (
    <Page className="page"><Header title="Giỏ hàng" showBackIcon={false} />
      <div className="empty">Giỏ hàng trống<br /><br /><button className="btn" style={{ margin: '0 auto' }} onClick={() => nav('/category')}>Xem sản phẩm</button></div>
    </Page>
  );

  return (
    <Page className="page" style={{ paddingBottom: 170 }}>
      <Header title={`Giỏ hàng (${cart.count})`} showBackIcon={false} />
      <div className="pad" style={{ gap: 10, padding: '12px 16px' }}>
        <div className="box">
          {cart.items.map((i, idx) => (
            <div key={i.key} style={{ display: 'flex', gap: 12, paddingTop: idx ? 12 : 0, borderTop: idx ? '1px solid #EEE' : 0 }}>
              {/* bấm ảnh / tên để mở lại trang sản phẩm */}
              <button onClick={() => i.productId && nav(`/product/${i.productId}`)} aria-label={`Xem ${i.name}`} style={{ border: 0, padding: 0, background: 'none', flex: 'none', cursor: 'pointer' }}>
                {i.image ? <img src={i.image} alt="" style={{ width: 72, height: 72, borderRadius: 10, objectFit: 'cover', display: 'block' }} /> : <div style={{ width: 72, height: 72, borderRadius: 10, background: '#ECEAE5' }} />}
              </button>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 14, fontWeight: 500, cursor: 'pointer' }} onClick={() => i.productId && nav(`/product/${i.productId}`)}>{i.name}</span>
                {i.attrsText && <span className="muted">{i.attrsText}</span>}
                {i.racket && <span className="muted">Căng {i.racket.string}, {i.racket.kg.toFixed(1)} kg · <span style={{ color: '#7A5600' }}>{SP[i.racket.string] || asItem(i.racket.string) ? 'miễn công căng' : 'tiền cước shop báo sau'}</span></span>}
                {i.print && <span className="muted">In áo: {i.print.template}</span>}
                {i.promoName && <span style={{ fontSize: 12, color: 'var(--red)' }}>🎁 {i.promoName}</span>}
                <div className="between">
                  <span className="row" style={{ gap: 6, alignItems: 'baseline' }}>
                    <span className="price">{money(i.price)}</span>
                    {i.listPrice > i.price && <s className="muted" style={{ fontSize: 12 }}>{money(i.listPrice)}</s>}
                  </span>
                  <div className="row" style={{ gap: 8 }}>
                    <button className="step" style={{ width: 32, height: 32 }} onClick={() => cart.setQty(i.key, i.quantity - 1)} aria-label="Giảm">−</button>
                    <b>{i.quantity}</b>
                    <button className="step" style={{ width: 32, height: 32 }} onClick={() => cart.setQty(i.key, i.quantity + 1)} aria-label="Tăng">+</button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {q?.hint && <div className="note">🎁 {q.hint}</div>}
        <div className="box">
          <h2 className="h3">Nhận hàng</h2>
          <div className="row">
            <button className={`opt ${delivery === 'ship' ? 'on' : ''}`} style={{ flex: 1 }} onClick={() => setDelivery('ship')}>Giao tận nơi</button>
            <button className={`opt ${delivery === 'store' ? 'on' : ''}`} style={{ flex: 1 }} onClick={() => setDelivery('store')}>Nhận tại cửa hàng</button>
          </div>
          {auth.addresses.length > 1 && delivery === 'ship' && (
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {auth.addresses.map((a) => <button key={a.id} className={`chip ${f.address === a.address ? 'on' : ''}`} style={{ border: '1px solid #DDD' }} onClick={() => fill(a)}>{a.address.slice(0, 28)}</button>)}
            </div>
          )}
          <label className="lbl">Họ tên<input className="in" value={f.name} onChange={set('name')} placeholder="Nguyễn Văn A" /></label>
          <label className="lbl">Số điện thoại<input className="in" type="tel" value={f.phone} onChange={set('phone')} placeholder="09xx xxx xxx" /></label>
          {delivery === 'ship'
            ? <label className="lbl">Địa chỉ nhận hàng<input className="in" value={f.address} onChange={set('address')} placeholder="Số nhà, đường, phường/xã" /></label>
            : <span className="note">Nhận tại 192 đường 4A, Lê Hương · mở 7h–22h</span>}
          <label className="lbl">Ghi chú<input className="in" value={f.note} onChange={set('note')} /></label>
        </div>

        <div className="box">
          <h2 className="h3">Thanh toán</h2>
          <div className="row">
            <button className={`opt ${payment === 'cod' ? 'on' : ''}`} style={{ flex: 1 }} onClick={() => setPayment('cod')}>Tiền mặt khi nhận</button>
            <button className={`opt ${payment === 'bank' ? 'on' : ''}`} style={{ flex: 1 }} onClick={() => setPayment('bank')}>Chuyển khoản</button>
          </div>
          {pts?.points > 0 && (payment === 'cod'
            ? <label className="between" style={{ fontSize: 14, cursor: 'pointer' }}>
                <span>⭐ Dùng {pts.points.toLocaleString('vi-VN')} điểm tích lũy{pts.value > 0 ? ` (≈ ${money(pts.points * pts.value)})` : ''}<br /><span className="muted" style={{ fontSize: 12 }}>Shop trừ điểm vào đơn khi xác nhận</span></span>
                <input type="checkbox" checked={usePoints} onChange={(e) => setUsePoints(e.target.checked)} style={{ width: 20, height: 20 }} />
              </label>
            : <span className="muted" style={{ fontSize: 12 }}>⭐ Bạn có {pts.points.toLocaleString('vi-VN')} điểm, chọn Tiền mặt khi nhận để dùng điểm.</span>)}
          <PromoBox applied={promo} error={code && q?.promoError} onApply={async (c) => setCode(c)} onClear={() => setCode('')} />
          {q?.note && <span className="muted" style={{ fontSize: 12 }}>{q.note}</span>}
          <div className="between" style={{ fontSize: 14 }}><span className="muted" style={{ fontSize: 14 }}>Tạm tính</span><span>{money(sub - stringFee)}</span></div>
          {q?.auto && <div className="between" style={{ fontSize: 14, gap: 8 }}><span className="muted" style={{ fontSize: 14 }}>🎁 {q.auto.name}</span><span style={{ color: 'var(--red)', whiteSpace: 'nowrap' }}>−{money(q.auto.discount)}</span></div>}
          {promo && <div className="between" style={{ fontSize: 14 }}><span className="muted" style={{ fontSize: 14 }}>Mã {promo.code}</span><span style={{ color: 'var(--red)' }}>−{money(promo.discount)}</span></div>}
          {(stringFee > 0 || stringUnknown) && <div className="between" style={{ fontSize: 14, gap: 8 }}><span className="muted" style={{ fontSize: 14 }}>Tiền cước căng vợt<br /><span style={{ fontSize: 12 }}>miễn phí công căng · đã cộng vào tổng</span></span><span style={{ whiteSpace: 'nowrap' }}>{stringFee ? `${money(stringFee)}${stringUnknown ? ' + …' : ''}` : 'Shop báo khi xác nhận'}</span></div>}
          <div className="between" style={{ fontSize: 14 }}><span className="muted" style={{ fontSize: 14 }}>Phí giao hàng</span><span>{delivery === 'ship' ? 'Shop báo khi xác nhận' : 'Miễn phí'}</span></div>
          <span className="muted" style={{ fontSize: 12 }}>Bấm Đặt hàng là bạn đồng ý với <span style={{ color: 'var(--red)', textDecoration: 'underline' }} onClick={() => nav('/policy')}>Chính sách & Điều khoản</span> của shop.</span>
        </div>
      </div>
      {/* đặt trên thanh menu dưới (giỏ hàng là 1 tab nên menu vẫn hiện) */}
      <div className="bar" style={{ bottom: 'calc(64px + env(safe-area-inset-bottom))', paddingBottom: 12 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}><span className="muted">Tổng tiền hàng</span><span className="price" style={{ fontSize: 19, fontWeight: 800 }}>{money(grand)}</span></div>
        <button className="btn big" style={{ padding: '0 28px' }} disabled={busy} onClick={submit}>{busy ? 'Đang gửi…' : auth.loggedIn ? 'Đặt hàng' : 'Đăng nhập Zalo & đặt'}</button>
      </div>
    </Page>
  );
}
