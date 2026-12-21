import React, { useEffect, useState } from 'react';
import { Page, Header, useNavigate, useSnackbar } from 'zmp-ui';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useCart } from '../cart.jsx';

const FILTERS = [['all', 'Tất cả'], ['open', 'Đang xử lý'], ['done', 'Hoàn thành'], ['cancel', 'Đã huỷ']];
const day = (d) => (d ? new Date(d).toLocaleDateString('vi-VN') : '');
const attrsText = (v) => (v.attrs || []).map((a) => a.value).join(' / ');

export default function Orders() {
  const auth = useAuth();
  const cart = useCart();
  const nav = useNavigate();
  const { openSnackbar } = useSnackbar();
  const [list, setList] = useState([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [state, setState] = useState('loading');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);

  const load = async (p) => {
    try {
      const d = await api.myOrders(p);
      if (d.needPhone) return setState('phone');
      setList((xs) => (p === 1 ? d.items : [...xs, ...d.items])); setPage(p); setMore(d.more); setState('ok');
    } catch (e) { setState('error'); openSnackbar({ text: e.message, type: 'error' }); }
  };
  useEffect(() => { if (auth.loggedIn) load(1); }, [auth.loggedIn, auth.user?.phone]);

  // Mua lại: lấy giá hiện tại của từng món rồi bỏ vào giỏ
  async function rebuy(o) {
    setBusy(true);
    let added = 0;
    try {
      for (const it of o.items) {
        if (!it.productId) continue;
        const p = await api.product(it.productId).catch(() => null);
        const v = p?.variations?.find((x) => String(x.id) === String(it.variationId));
        if (!v) continue;
        cart.add({ variationId: v.id, productId: p.id, name: p.name, attrsText: attrsText(v), price: v.price, image: p.image, quantity: it.quantity || 1 });
        added++;
      }
    } finally { setBusy(false); }
    if (added) nav('/cart'); else openSnackbar({ text: 'Các món trong đơn này hiện không còn bán', type: 'warning' });
  }

  if (!auth.loggedIn) return <Page className="page"><Header title="Đơn hàng của tôi" /><div className="empty">Đăng nhập Zalo ở tab Tài khoản để xem đơn.</div></Page>;
  if (state === 'phone') return (
    <Page className="page"><Header title="Đơn hàng của tôi" />
      <div className="pad"><div className="box" style={{ textAlign: 'center' }}>
        <span style={{ fontSize: 14 }}>Liên kết số điện thoại Zalo để xem các đơn bạn đã mua tại shop.</span>
        <button className="btn big" onClick={() => auth.sharePhone().catch((e) => openSnackbar({ text: e.message, type: 'error' }))}>Liên kết số điện thoại</button>
      </div></div>
    </Page>
  );

  const shown = list.filter((o) => filter === 'all' || o.group === filter);
  return (
    <Page className="page">
      <Header title="Đơn hàng của tôi" />
      <div className="row" style={{ gap: 8, padding: '12px 16px 0', overflowX: 'auto' }}>
        {FILTERS.map(([k, l]) => <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      <div className="pad" style={{ gap: 12 }}>
        {state === 'loading' && <div className="empty">Đang tải…</div>}
        {state === 'ok' && !shown.length && <div className="empty">Chưa có đơn nào</div>}
        {shown.map((o) => (
          <div key={o.id} className="box" style={{ gap: 10 }}>
            <div className="between"><b style={{ fontSize: 14 }}>Đơn #{o.id}</b><span className={o.group === 'cancel' ? 'muted' : 'tag'}>{o.status}</span></div>
            <span className="muted">{day(o.date)}{o.payment ? ` · ${o.payment}` : ''}</span>
            {o.items.map((it, i) => <span key={i} style={{ fontSize: 13 }}>{it.name} × {it.quantity}</span>)}
            <div className="between">
              <span className="price">{money(o.total)}</span>
              {o.items.some((it) => it.productId) && <button className="btn outline" style={{ height: 36 }} disabled={busy} onClick={() => rebuy(o)}>Mua lại</button>}
            </div>
          </div>
        ))}
        {more && <button className="btn outline" onClick={() => load(page + 1)}>Xem thêm</button>}
      </div>
    </Page>
  );
}
