import React, { useEffect, useMemo, useState } from 'react';
import { Page, Header, useParams, useNavigate, useSnackbar } from 'zmp-ui';
import { api, money } from '../api.js';
import { useConfig } from '../config.jsx';
import { useCart } from '../cart.jsx';
import KgPicker from '../components/KgPicker.jsx';
import { useStrings } from '../strings.js';

const isSize = (n) => /size|cỡ|kích/i.test(n);
const attrsText = (v) => v.attrs.map((a) => a.value).join(' · ');


export default function Product() {
  const { id } = useParams();
  const { strings: SHEET_STRINGS, stringPrices: SP = {}, printTemplates: PRINT_TEMPLATES, freePrintMin: FREE_PRINT_MIN } = useConfig();
  // Cước là sản phẩm Pancake: chọn cước thì giỏ có thêm 1 dòng cước (mua vợt miễn công căng)
  const strList = useStrings();
  const STRINGS = strList?.length ? strList.map((s) => s.name) : SHEET_STRINGS;
  const strItem = (n) => strList?.find((s) => s.name === n && s.variationId) || null;
  const strPrice = (n) => strItem(n)?.price ?? SP[n] ?? null;
  const nav = useNavigate();
  const cart = useCart();
  const { openSnackbar } = useSnackbar();
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState({}); // { [attrName]: value }
  const [qty, setQty] = useState(1);
  const [sizeQty, setSizeQty] = useState({}); // áo: { [variationId]: n }
  const [strung, setStrung] = useState(true);
  const [strPick, setStr] = useState('');
  const str = STRINGS.includes(strPick) ? strPick : STRINGS[0];
  const [kg, setKg] = useState(100);
  const [print, setPrint] = useState(false);
  const [tplPick, setTpl] = useState(null);
  const [club, setClub] = useState('');
  const [sponsor, setSponsor] = useState('');
  const [players, setPlayers] = useState('');
  const [custom, setCustom] = useState('');

  useEffect(() => { api.product(id).then(setP).catch((e) => setErr(e.message)); }, [id]);

  // Danh sách thuộc tính và giá trị (Size, Màu…)
  const attrs = useMemo(() => {
    const m = new Map();
    (p?.variations || []).forEach((v) => v.attrs.forEach((a) => { if (!m.has(a.name)) m.set(a.name, []); if (!m.get(a.name).includes(a.value)) m.get(a.name).push(a.value); }));
    return [...m.entries()].map(([name, values]) => ({ name, values }));
  }, [p]);

  const isShirt = p?.kind === 'shirt';
  const pickAttrs = isShirt ? attrs.filter((a) => !isSize(a.name)) : attrs;
  const matches = (v, names) => names.every((n) => !pick[n] || v.attrs.find((a) => a.name === n)?.value === pick[n]);
  const chosen = !isShirt && p ? p.variations.find((v) => attrs.every((a) => v.attrs.find((x) => x.name === a.name)?.value === pick[a.name])) : null;
  const shirtRows = isShirt && p ? p.variations.filter((v) => matches(v, pickAttrs.map((a) => a.name))) : [];
  const shirtTotal = shirtRows.reduce((s, v) => s + (sizeQty[v.id] || 0), 0);
  const T = PRINT_TEMPLATES.find((t) => t.id === tplPick) || PRINT_TEMPLATES[0];
  const tpl = T.id;

  function add(goCart) {
    if (isShirt) {
      if (!shirtTotal) return openSnackbar({ text: 'Chọn số lượng áo theo size', type: 'warning' });
      const printInfo = print ? { template: T.label, club: T.club ? club : '', sponsor: T.sponsor ? sponsor : '', players: T.custom ? '' : players, custom: T.custom ? custom : '' } : null;
      let first = true;
      shirtRows.forEach((v) => {
        const n = sizeQty[v.id] || 0;
        if (!n) return;
        cart.add({ variationId: v.id, productId: p.id, name: p.name, attrsText: attrsText(v), price: v.price, image: p.image, quantity: n,
          print: printInfo ? (first ? printInfo : { template: `${T.label} (cùng đơn in ở trên)` }) : null });
        first = false;
      });
    } else {
      if (attrs.length && !chosen) return openSnackbar({ text: 'Chọn đủ phân loại', type: 'warning' });
      const v = chosen || p.variations[0];
      cart.add({ variationId: v.id, productId: p.id, name: p.name, attrsText: attrsText(v), price: v.price, image: p.image, quantity: qty,
        racket: p.kind === 'racket' && strung ? { string: str, kg: kg / 10 } : null });
      const si = p.kind === 'racket' && strung ? strItem(str) : null;
      if (si) cart.add({ variationId: si.variationId, productId: si.productId, name: `Cước ${si.name}`, attrsText: 'căng cho vợt, miễn công căng', price: si.price, listPrice: si.listPrice, promoName: si.promoName, image: si.image, quantity: qty });
    }
    if (goCart) nav('/cart'); else openSnackbar({ text: 'Đã thêm vào giỏ', type: 'success' });
  }

  if (err) return <Page className="page"><Header title="Sản phẩm" /><div className="empty">{err}</div></Page>;
  if (!p) return <Page className="page"><Header title="Sản phẩm" /><div className="empty">Đang tải…</div></Page>;

  const price = chosen?.price ?? p.minPrice;
  const listPrice = chosen ? chosen.listPrice : p.minListPrice;
  return (
    <Page className="page" style={{ paddingBottom: 96 }}>
      <Header title={p.name} />
      {p.image ? <img src={p.image} alt="" style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover', display: 'block' }} /> : <div style={{ aspectRatio: '1/1', background: '#ECEAE5' }} />}

      <div className="sec" style={{ marginTop: 0, gap: 8 }}>
        <h1 style={{ margin: 0, fontSize: 19, fontWeight: 700, lineHeight: 1.35 }}>{p.name}</h1>
        <div className="row wrap" style={{ gap: 10, alignItems: 'baseline' }}>
          <span className="price" style={{ fontSize: 24, fontWeight: 800 }}>{money(price)}{isShirt ? ' / áo' : ''}</span>
          {listPrice && <span style={{ fontSize: 14, color: '#777', textDecoration: 'line-through' }}>{money(listPrice)}</span>}
          {listPrice && <span className="tag" style={{ fontSize: 12, padding: '2px 8px', borderRadius: 6 }}>-{Math.round((1 - price / listPrice) * 100)}%</span>}
        </div>
        {(chosen?.promoName || p.promoName) && <span className="tag" style={{ background: '#FDE7E7', color: 'var(--red)', fontWeight: 600 }}>🎁 {chosen?.promoName || p.promoName}</span>}
        {p.kind === 'racket' && <span className="tag" style={{ background: '#FFF3D1', fontWeight: 600 }}>Có thể căng luôn tại shop khi mua</span>}
        {isShirt && <span className="tag" style={{ background: '#FFF3D1', fontWeight: 600 }}>Có thể in logo, tên đội khi mua</span>}
      </div>

      {pickAttrs.length > 0 && (
        <div className="sec">
          {pickAttrs.map((a) => (
            <div key={a.name} className="lbl">
              <span>{a.name}: {pick[a.name] || 'chọn'}</span>
              <div className="row wrap">
                {a.values.map((val) => (
                  <button key={val} className={`opt ${pick[a.name] === val ? 'on' : ''}`} onClick={() => setPick({ ...pick, [a.name]: val })}>{val}</button>
                ))}
              </div>
            </div>
          ))}
          {!isShirt && (
            <div className="between">
              <span style={{ fontSize: 14, fontWeight: 600 }}>Số lượng</span>
              <div className="row" style={{ gap: 10 }}>
                <button className="step" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Giảm">−</button>
                <b style={{ minWidth: 24, textAlign: 'center' }}>{qty}</b>
                <button className="step" onClick={() => setQty(qty + 1)} aria-label="Tăng">+</button>
              </div>
            </div>
          )}
          {chosen && chosen.stock != null && chosen.stock <= 0 && <span className="note">Phân loại này tạm hết, nhắn shop để đặt trước.</span>}
        </div>
      )}

      {isShirt && (
        <div className="sec" style={{ gap: 6 }}>
          <h2 className="h3">Số lượng theo size</h2>
          <span className="muted">Mua cho cả đội: điền số áo từng size</span>
          {shirtRows.map((v) => {
            const n = sizeQty[v.id] || 0;
            const setN = (x) => setSizeQty({ ...sizeQty, [v.id]: Math.max(0, x) });
            return (
              <div key={v.id} className="between" style={{ height: 46, borderBottom: '1px solid #F0EEE9' }}>
                <span style={{ fontWeight: 600, fontSize: 14 }}>{v.attrs.find((a) => isSize(a.name))?.value || attrsText(v)}</span>
                <div className="row" style={{ gap: 10 }}>
                  <button className="step" onClick={() => setN(n - 1)} aria-label="Bớt 1 áo">−</button>
                  <b style={{ minWidth: 24, textAlign: 'center' }}>{n}</b>
                  <button className="step" onClick={() => setN(n + 1)} aria-label="Thêm 1 áo">+</button>
                </div>
              </div>
            );
          })}
          <div className="between" style={{ paddingTop: 6 }}><b>Tổng</b><b>{shirtTotal} áo</b></div>
        </div>
      )}

      {p.kind === 'racket' && (
        <div className="sec">
          <h2 className="h3">Căng vợt</h2>
          {[[false, 'Không căng', 'Nhận vợt khung, tự căng sau'], [true, 'Căng luôn tại shop', 'Miễn phí công căng, chỉ tính tiền cước']].map(([v, l, s]) => (
            <button key={l} className={`radio ${strung === v ? 'on' : ''}`} onClick={() => setStrung(v)}>
              <span className="dot" /><span style={{ display: 'flex', flexDirection: 'column' }}><b>{l}</b><span className="muted">{s}</span></span>
            </button>
          ))}
          {strung && <>
            <label className="lbl">Loại cước<select className="in" value={str} onChange={(e) => setStr(e.target.value)}>{STRINGS.map((s) => <option key={s} value={s}>{strPrice(s) ? `${s} · ${money(strPrice(s))}` : s}</option>)}</select></label>
            <KgPicker value={kg} onChange={setKg} />
            <span className="note warn" style={{ background: '#FFF3D1', color: '#7A5600', fontWeight: 500 }}>{strItem(str)
              ? <>Cước <b>{str}: {money(strItem(str).price)}</b> được thêm vào giỏ cùng vợt, miễn phí công căng.<br />Vợt + cước: <b>{money(((price || 0) + strItem(str).price) * qty)}</b>{qty > 1 ? ` (${qty} cây)` : ''}</>
              : strPrice(str)
              ? <>Tiền cước <b>{str}: {money(strPrice(str))}</b> (miễn phí công căng khi mua vợt), chưa gồm trong giá vợt, thanh toán khi nhận vợt.</>
              : <>⚠️ Miễn phí công căng, nhưng <b>tiền cước tính riêng</b>, chưa cộng vào giá vợt. Shop báo giá cước qua Zalo khi xác nhận đơn.</>}</span>
          </>}
        </div>
      )}

      {isShirt && (
        <div className="sec">
          <button className={`radio ${print ? 'on' : ''}`} onClick={() => setPrint(!print)}>
            <span style={{ width: 22, height: 22, borderRadius: 6, flexShrink: 0, border: print ? 0 : '2px solid #BBB', background: print ? 'var(--red)' : '#fff', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>{print ? '✓' : ''}</span>
            <span style={{ display: 'flex', flexDirection: 'column' }}><b>In logo / tên đội lên áo</b><span className="muted">Tuỳ chọn thêm khi mua áo</span></span>
          </button>
          {print && <>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Chọn mẫu in</span>
            {PRINT_TEMPLATES.map((t) => (
              <button key={t.id} className={`radio ${tpl === t.id ? 'on' : ''}`} onClick={() => setTpl(t.id)}>
                <span className="dot" /><span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><b>{t.label}</b><span className="muted" style={{ lineHeight: 1.4 }}>{t.desc}</span></span>
              </button>
            ))}
            {T.club && <label className="lbl">Tên CLB<input className="in" value={club} onChange={(e) => setClub(e.target.value)} placeholder="VD: CLB Cầu lông Lê Hương" /></label>}
            {T.sponsor && <label className="lbl">Tên nhà tài trợ (giữa ngực)<input className="in" value={sponsor} onChange={(e) => setSponsor(e.target.value)} /></label>}
            {!T.custom && <label className="lbl">{T.number ? 'Danh sách tên + số áo' : 'Danh sách tên in trên áo'}
              <textarea className="in" rows={4} value={players} onChange={(e) => setPlayers(e.target.value)} placeholder={T.number ? 'Mỗi dòng 1 người, VD:\nHùng - 10\nNam - 7' : 'Mỗi dòng 1 người, VD:\nHùng\nNam'} /></label>}
            {T.custom && <label className="lbl">Mô tả mẫu bạn muốn<textarea className="in" rows={3} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="In gì, ở vị trí nào, màu chữ…" /></label>}
            <span className="note">Gửi logo đội / ảnh mẫu qua Zalo của shop sau khi đặt đơn.</span>
            {shirtTotal >= FREE_PRINT_MIN
              ? <span className="note ok">Đủ {shirtTotal} áo: miễn phí in logo</span>
              : <span className="note">Thêm {FREE_PRINT_MIN - shirtTotal} áo nữa để được <b>miễn phí in logo</b>. Dưới {FREE_PRINT_MIN} áo, shop báo giá in qua Zalo.</span>}
          </>}
        </div>
      )}

      <div className="bar">
        <button className="btn outline big" style={{ flex: 1 }} onClick={() => add(false)}>Thêm vào giỏ</button>
        <button className="btn big" style={{ flex: 1 }} onClick={() => add(true)}>Mua ngay</button>
      </div>
    </Page>
  );
}
