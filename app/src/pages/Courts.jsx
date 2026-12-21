import PromoBox from '../components/PromoBox.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import { Page, Header, useNavigate, useSnackbar, useLocation } from 'zmp-ui';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useConfig } from '../config.jsx';
import { hm, DOW, todayVN, addDays, dowOf, dm } from '../courtUtil.js';

// Chia ngày thành 4 khung để mỗi hàng tối đa 10 ô, đủ chỗ ghi giờ trong ô
const PARTS = [['Sáng', 5, 10], ['Trưa', 10, 14], ['Chiều', 14, 18], ['Tối', 18, 22]];

export default function Courts() {
  const nav = useNavigate();
  const { openSnackbar } = useSnackbar();
  const auth = useAuth();
  const cfg = useConfig();
  const [kind, setKind] = useState('single');
  const [date, setDate] = useState(todayVN());
  const [data, setData] = useState(null);
  const [part, setPart] = useState(3);
  const [sel, setSel] = useState({}); // { [court]: { start, end } }
  const [weekdays, setWeekdays] = useState([]); // cố định tháng: các thứ trong tuần (0 = CN)
  const [pay, setPay] = useState('deposit');
  const [quote, setQuote] = useState(null);
  const [promoCode, setPromoCode] = useState('');
  const [note, setNote] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const c = data?.court || cfg.court;
  const step = c.step || 30;
  const baseDays = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(todayVN(), i)), []);
  const days = baseDays.includes(date) ? baseDays : [...baseDays, date];
  // Gia hạn lịch cố định: /courts?renew=<mã> -> điền sẵn 4 tuần tiếp theo (cùng sân, cùng giờ, cùng thứ)
  const { search } = useLocation();
  const [renewSel, setRenewSel] = useState(null);
  useEffect(() => {
    const code = new URLSearchParams(search).get('renew');
    if (!code || !auth.loggedIn) return;
    api.myCourts().then((d) => {
      const b = d.items.find((x) => x.code === code);
      if (!b) return;
      const dates = b.slots.map((x) => x.date).sort();
      setKind('monthly');
      setWeekdays([...new Set(dates.map(dowOf))]);
      setDate(addDays(dates[0], 28));
      const s0 = b.slots[0];
      setRenewSel(Object.fromEntries([...new Set(b.slots.map((x) => x.court))].map((ct) => [ct, { start: s0.start, end: s0.end }])));
      setPart(Math.max(0, PARTS.findIndex(([, a, z]) => s0.start >= a * 60 && s0.start < z * 60)));
    }).catch(() => {});
  }, [search, auth.loggedIn]);
  const monthly = kind === 'monthly';
  const wdKey = monthly ? [...weekdays].sort().join(',') : '';
  const load = () => api.courts(date, wdKey).then(setData).catch((e) => openSnackbar({ text: e.message, type: 'error' }));
  useEffect(() => { setSel(renewSel || {}); setData(null); load(); }, [date, wdKey, renewSel]);
  useEffect(() => { if (monthly && !weekdays.length) setWeekdays([dowOf(date)]); }, [monthly]);
  const minM = c.minMinutes || 60;
  const minText = minM % 60 === 0 ? `${minM / 60} giờ` : `${minM} phút`;
  useEffect(() => { setPhone((x) => x || auth.user?.phone || auth.defaultAddress?.phone || ''); }, [auth.user, auth.defaultAddress]);

  const [, pFrom, pTo] = PARTS[part];
  const from = Math.max(pFrom, c.open) * 60;
  const to = Math.min(pTo, c.close) * 60;
  const cols = [];
  for (let m = from; m < to; m += step) cols.push(m);
  const nowMin = !monthly && date === todayVN() ? Math.floor((Date.now() + 7 * 3600e3) % 864e5 / 60e3) : -1;
  const isBusy = (court, m) => m < nowMin || (data?.courts.find((x) => x.court === court)?.busy || []).some(([s, e]) => s < m + step && e > m);
  const isPeak = (m) => [0, 6].includes(dowOf(date)) || (m >= c.peakFrom * 60 && m < c.peakTo * 60);
  const slots = Object.entries(sel).map(([court, r]) => ({ court: Number(court), date, start: r.start, end: r.end }));

  function tap(court, m) {
    if (isBusy(court, m)) return;
    const r = sel[court];
    const free = (a, b) => { for (let x = a; x < b; x += step) if (isBusy(court, x)) return false; return true; };
    let next;
    // bấm ô đầu tiên: chọn luôn thời lượng tối thiểu (1 giờ) nếu còn trống
    if (!r) next = m + minM <= c.close * 60 && free(m, m + minM) ? { start: m, end: m + minM } : { start: m, end: m + step };
    else if (m >= r.start && m < r.end) next = null; // bấm lại vào ô đã chọn: bỏ chọn
    else if (m >= r.end) next = free(r.end, m + step) ? { start: r.start, end: m + step } : { start: m, end: m + step };
    else next = free(m, r.start) ? { start: m, end: r.end } : { start: m, end: m + step };
    setSel((x) => { const y = { ...x }; if (next) y[court] = next; else delete y[court]; return y; });
  }
  function quick(mins) {
    const [court, r] = Object.entries(sel)[0] || [];
    if (!r) return openSnackbar({ text: 'Bấm chọn ô giờ bắt đầu trước', type: 'warning' });
    const end = r.start + mins;
    for (let x = r.start; x < end; x += step) if (isBusy(Number(court), x) || end > c.close * 60) return openSnackbar({ text: 'Khung giờ này không đủ trống', type: 'warning' });
    setSel((y) => ({ ...y, [court]: { start: r.start, end } }));
  }

  useEffect(() => {
    if (!slots.length) return setQuote(null);
    let live = true;
    if (slots.some((x) => x.end - x.start < minM)) return setQuote(null);
    api.courtQuote({ slots, kind, pay, weekdays, promo: promoCode || undefined }).then((q) => live && setQuote(q)).catch(() => live && setQuote(null));
    return () => { live = false; };
  }, [JSON.stringify(slots), kind, pay, wdKey, promoCode]);

  async function submit() {
    if (!slots.length) return openSnackbar({ text: 'Chọn sân và giờ', type: 'warning' });
    if (slots.some((x) => x.end - x.start < minM)) return openSnackbar({ text: `Mỗi buổi đặt tối thiểu ${minText}`, type: 'warning' });
    if (monthly && !weekdays.length) return openSnackbar({ text: 'Chọn ít nhất 1 thứ trong tuần', type: 'warning' });
    setBusy(true);
    try {
      if (!auth.loggedIn) await auth.login({ name: '', phone });
      const b = await api.courtBook({ slots, kind, pay, weekdays, note, phone, name: auth.user?.name, promo: quote?.promo?.code });
      nav(`/court-pay/${b.code}`);
    } catch (e) {
      openSnackbar({ text: e.message, type: 'error' });
      if (e.status === 409) load();
    } finally { setBusy(false); }
  }

  const price = (p) => (p ? `${money(p)}/giờ` : 'liên hệ');
  const summary = slots.map((x) => `Sân ${x.court} · ${hm(x.start)}–${hm(x.end)}`).join(' + ');
  const W = Math.floor(282 / Math.max(cols.length, 1));

  return (
    <Page className="page" style={{ paddingBottom: 100 }}>
      <Header title="Đặt sân cầu lông" />
      <div className="pad" style={{ gap: 10, padding: '12px 16px' }}>
        <span className="muted" style={{ fontSize: 13 }}>{c.count} sân · mở {c.open}h–{c.close}h · mỗi ô {step} phút</span>
        <div className="grid2" style={{ gap: 8 }}>
          <button className={`opt ${kind === 'single' ? 'on' : ''}`} onClick={() => setKind('single')}>Đặt lẻ</button>
          <button className={`opt ${kind === 'monthly' ? 'on' : ''}`} onClick={() => setKind('monthly')}>Cố định theo tháng</button>
        </div>

        <div className="box">
          <h2 className="h3">{monthly ? 'Bắt đầu từ ngày' : 'Chọn ngày'}</h2>
          <div className="row" style={{ gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
            {days.map((d) => (
              <button key={d} className={`chip ${d === date ? 'on' : ''}`} style={{ height: 56, display: 'flex', flexDirection: 'column', justifyContent: 'center', borderRadius: 12, border: '1px solid #DDD', flex: 'none' }} onClick={() => setDate(d)}>
                <span style={{ fontSize: 12 }}>{d === todayVN() ? 'Hôm nay' : DOW[dowOf(d)]}</span><span>{dm(d)}</span>
              </button>
            ))}
          </div>
        </div>

        {monthly && (
          <div className="box">
            <div className="between"><h2 className="h3">Chơi vào các thứ</h2><span className="muted">chọn được nhiều thứ</span></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: 6 }}>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <button key={d} className={`opt ${weekdays.includes(d) ? 'on' : ''}`} style={{ padding: 0 }}
                  onClick={() => setWeekdays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d]))}>{DOW[d]}</button>
              ))}
            </div>
            <span className="note">Giữ cùng sân, cùng giờ vào {weekdays.length ? [1, 2, 3, 4, 5, 6, 0].filter((d) => weekdays.includes(d)).map((d) => DOW[d]).join(', ') : '…'} hằng tuần trong 4 tuần, từ <b>{dm(date)}</b> đến <b>{dm(data?.dates?.at(-1) || addDays(date, 27))}</b>{data?.dates ? ` (${data.dates.length} buổi)` : ''}. Gần hết hạn, bạn vào Lịch sân bấm <b>Gia hạn</b> để giữ tiếp 4 tuần sau từ {dm(addDays(date, 28))}. Ô xám là giờ đã có người đặt ở ít nhất 1 buổi.</span>
          </div>
        )}

        <div className="box">
          <div className="between"><h2 className="h3">Chọn sân & giờ</h2><span className="muted">tối thiểu {minText}/buổi</span></div>
          <div className="row" style={{ gap: 6 }}>
            {PARTS.map(([l, a, b], i) => <button key={l} className={`chip ${i === part ? 'on' : ''}`} style={{ border: '1px solid #DDD', flex: 1, padding: 0, height: 44, display: 'flex', flexDirection: 'column', justifyContent: 'center', lineHeight: 1.2 }} onClick={() => setPart(i)}>{l}<span style={{ fontSize: 11, fontWeight: 500 }}>{a}–{b}h</span></button>)}
          </div>
          {!data ? <div className="muted">Đang tải lịch sân…</div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {data.courts.map(({ court }) => (
                <div key={court} style={{ display: 'flex', alignItems: 'center' }}>
                  <div style={{ width: 48, flex: 'none', fontSize: 13, fontWeight: 700 }}>Sân {court}</div>
                  {cols.map((m) => {
                    const r = sel[court];
                    const on = r && m >= r.start && m < r.end;
                    const b = isBusy(court, m);
                    const bg = on ? 'var(--red)' : b ? '#D9D6CF' : isPeak(m) ? '#FFF3D1' : '#fff';
                    return <button key={m} aria-label={`Sân ${court} ${hm(m)}${b ? ' đã đặt' : ''}`} disabled={b} onClick={() => tap(court, m)}
                      style={{ width: W - 3, height: 44, marginRight: 3, flex: 'none', borderRadius: 7, border: on || b ? 0 : '1px solid #E6E4DF', background: bg, padding: 0, cursor: b ? 'default' : 'pointer',
                        fontSize: 9, fontWeight: m % 60 === 0 ? 700 : 500, letterSpacing: -0.3, color: on ? '#fff' : b ? '#9A9A9A' : '#1A1A1A', fontFamily: 'inherit' }}>{hm(m)}</button>;
                  })}
                </div>
              ))}
            </div>
          )}
          <div className="row" style={{ gap: 12, flexWrap: 'wrap', fontSize: 12, color: '#5A5A5A' }}>
            {[['#fff', 'Trống'], ['#FFF3D1', 'Cao điểm'], ['#D9D6CF', 'Đã đặt'], ['var(--red)', 'Bạn chọn']].map(([bg, l]) => (
              <span key={l} className="row" style={{ gap: 4 }}><i style={{ width: 14, height: 14, borderRadius: 4, background: bg, border: '1px solid #E6E4DF' }} />{l}</span>
            ))}
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Chọn nhanh:</span>
            {[60, 90, 120].map((m) => <button key={m} className="chip" style={{ border: '1px solid #DDD' }} onClick={() => quick(m)}>{String(m / 60).replace(".", ",")} giờ</button>)}
          </div>
        </div>

        <div className="note">
          T2–T6: <b>{price(c.priceWeekday)}</b> · Cao điểm {c.peakFrom}h–{c.peakTo}h và cả ngày T7, CN: <b>{price(c.pricePeak)}</b>
          {c.priceMonthly ? <><br />Cố định theo tháng: <b>{price(c.priceMonthly)}</b></> : null}
          <br />Huỷ trước <b>{c.cancelHours} giờ</b>. Sân được giữ sau khi shop xác nhận tiền chuyển khoản.
        </div>

        <div className="box">
          <h2 className="h3">Thanh toán</h2>
          <div className="grid2" style={{ gap: 8 }}>
            <button className={`opt ${pay === 'deposit' ? 'on' : ''}`} onClick={() => setPay('deposit')}>Cọc {c.depositPct || 100}%{quote?.amount != null ? <><br /><span className="muted">{money(Math.min(quote.amount, Math.ceil((quote.amount * (c.depositPct || 100)) / 100 / 1000) * 1000))}</span></> : null}</button>
            <button className={`opt ${pay === 'full' ? 'on' : ''}`} onClick={() => setPay('full')}>Chuyển full{quote?.amount != null ? <><br /><span className="muted">{money(quote.amount)}</span></> : null}</button>
          </div>
          {slots.length > 0 && <PromoBox applied={quote?.promo} error={promoCode && quote?.promoError} onApply={async (c) => setPromoCode(c)} onClear={() => setPromoCode('')} />}
          {quote?.discount > 0 && <div className="between" style={{ fontSize: 14 }}><span className="muted" style={{ fontSize: 14 }}>Tiền sân {money(quote.full)}</span><span style={{ color: 'var(--red)' }}>Giảm −{money(quote.discount)}</span></div>}
          <label className="lbl">Số điện thoại<input className="in" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xx xxx xxx" /></label>
          <label className="lbl">Ghi chú<input className="in" value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: cần thuê vợt, mua cầu" /></label>
        </div>
      </div>
      <div className="bar">
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <span className="muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{summary ? `${monthly ? `Cố định ${[1, 2, 3, 4, 5, 6, 0].filter((d) => weekdays.includes(d)).map((d) => DOW[d]).join(', ')}` : `${DOW[dowOf(date)]} ${dm(date)}`} · ${summary}` : 'Chưa chọn giờ'}</span>
          <span className="price" style={{ fontSize: 18, fontWeight: 800 }}>{quote?.amount != null ? money(quote.amount) : slots.length ? 'Liên hệ' : ''}</span>
        </div>
        <button className="btn big" disabled={busy || !slots.length} onClick={submit}>{busy ? 'Đang giữ sân…' : auth.loggedIn ? 'Đặt sân' : 'Đăng nhập & đặt'}</button>
      </div>
    </Page>
  );
}
