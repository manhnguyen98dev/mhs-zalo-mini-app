import React, { useEffect, useState } from 'react';
import { Page, Header, useNavigate, useSnackbar } from 'zmp-ui';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { dm } from '../courtUtil.js';

const FILTERS = [['upcoming', 'Sắp tới'], ['past', 'Đã chơi'], ['cancel', 'Đã huỷ']];
const LABEL = { pending: ['Chờ xác nhận', '#8A5A00', '#FFF8E1'], confirmed: ['Đã xác nhận', '#1E7B34', '#E8F5EC'], cancelled: ['Đã huỷ', '#5A5A5A', '#ECEAE5'], expired: ['Hết hạn giữ sân', '#5A5A5A', '#ECEAE5'] };

export default function MyCourts() {
  const auth = useAuth();
  const nav = useNavigate();
  const { openSnackbar } = useSnackbar();
  const [items, setItems] = useState(null);
  const [filter, setFilter] = useState('upcoming');
  const [busy, setBusy] = useState(false);
  const load = () => api.myCourts().then((d) => setItems(d.items)).catch((e) => { setItems([]); openSnackbar({ text: e.message, type: 'error' }); });
  useEffect(() => { if (auth.loggedIn) load(); }, [auth.loggedIn]);

  async function cancel(code) {
    setBusy(true);
    try { await api.courtCancel(code); openSnackbar({ text: 'Đã huỷ lịch', type: 'success' }); load(); }
    catch (e) { openSnackbar({ text: e.message, type: 'error' }); }
    finally { setBusy(false); }
  }

  if (!auth.loggedIn) return <Page className="page"><Header title="Lịch sân của tôi" /><div className="empty">Đăng nhập Zalo ở tab Tài khoản để xem lịch sân.</div></Page>;
  const shown = (items || []).filter((x) => x.group === filter);
  return (
    <Page className="page">
      <Header title="Lịch sân của tôi" />
      <div className="row" style={{ gap: 8, padding: '12px 16px 0' }}>
        {FILTERS.map(([k, l]) => <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      <div className="pad" style={{ gap: 10 }}>
        {items === null && <div className="empty">Đang tải…</div>}
        {items && !shown.length && <div className="empty">Chưa có lịch nào</div>}
        {shown.map((b) => {
          const [l, fg, bg] = LABEL[b.status] || LABEL.pending;
          const waitingPay = b.status === 'pending' && !b.paid;
          return (
            <div key={b.code} className="box" style={{ gap: 8 }}>
              <div className="between"><b style={{ fontSize: 14 }}>{b.code}</b><span style={{ fontSize: 12, fontWeight: 600, padding: '3px 8px', borderRadius: 6, color: fg, background: bg }}>{waitingPay ? 'Chờ chuyển cọc' : l}</span></div>
              <span style={{ fontSize: 13 }}>{b.title}</span>
              {b.kind === 'monthly' && b.status === 'confirmed' && (() => {
                const last = b.slots.map((x) => x.date).sort().at(-1);
                const daysLeft = Math.ceil((Date.parse(`${last}T00:00:00Z`) - Date.now()) / 864e5);
                return <span className="note" style={{ fontSize: 12 }}>Buổi cuối {dm(last)}{daysLeft <= 7 ? ' · sắp hết hạn' : ''}. Bấm <b>Gia hạn</b> để giữ tiếp 4 tuần sau, cùng sân, cùng giờ.</span>;
              })()}
              <div className="between">
                <span className="price">{money(b.amount)}</span>
                <div className="row" style={{ gap: 8 }}>
                  {waitingPay && <button className="btn" style={{ height: 36 }} onClick={() => nav(`/court-pay/${b.code}`)}>Chuyển cọc</button>}
                  {b.group === 'upcoming' && <button className="btn outline" style={{ height: 36 }} disabled={busy} onClick={() => cancel(b.code)}>Huỷ</button>}
                  {b.kind === 'monthly' && b.status === 'confirmed' && <button className="btn" style={{ height: 36 }} onClick={() => nav(`/courts?renew=${b.code}`)}>Gia hạn</button>}
                  {b.group !== 'upcoming' && b.kind !== 'monthly' && <button className="btn outline" style={{ height: 36 }} onClick={() => nav('/courts')}>Đặt lại</button>}
                </div>
              </div>
            </div>
          );
        })}
        <button className="btn big" onClick={() => nav('/courts')}>+ Đặt sân mới</button>
      </div>
    </Page>
  );
}
