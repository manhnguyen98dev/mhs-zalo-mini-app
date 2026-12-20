import React, { useEffect, useState } from 'react';
import { Page, useNavigate } from 'zmp-ui';
import { api } from '../api.js';
import { openChat } from 'zmp-sdk/apis';
import { useConfig } from '../config.jsx';
import ProductCard from '../components/ProductCard.jsx';

export default function Home() {
  const nav = useNavigate();
  const { shop: SHOP, sports: SPORTS, banner, shirtBanner } = useConfig();
  const [q, setQ] = useState('');
  const [featured, setFeatured] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api.products({ instock: true, size: 6 }).then((d) => setFeatured(d.items)).catch((e) => setErr(e.message));
  }, []);

  const search = (e) => { e.preventDefault(); nav(`/category?q=${encodeURIComponent(q)}`); };

  return (
    <Page className="page" hideScrollbar>
      <div className="top">
        <div className="row" style={{ gap: 12 }}>
          <img src="/logo.jpg" alt="Logo Mạnh Hoàng Sport" style={{ width: 48, height: 48, borderRadius: '50%', background: '#fff', border: '2px solid var(--yellow)' }} />
          <div>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#fff' }}>{SHOP.name}</h1>
            <span style={{ fontSize: 12, color: '#FFE7A3' }}>Thanh Hóa · Mở cửa {SHOP.hours}</span>
          </div>
        </div>
        <form className="search" onSubmit={search}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#777" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm vợt, giày, quả bóng…" aria-label="Tìm sản phẩm" />
        </form>
      </div>

      <div className="pad">
        <button className="hero" onClick={() => nav('/booking')}>
          <span className="tag">{banner.tag}</span>
          <span style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.25 }}>{banner.title}</span>
          <span style={{ fontSize: 13, color: '#D6D6D6' }}>{banner.sub}</span>
          <span className="btn" style={{ alignSelf: 'flex-start', marginTop: 6 }}>{banner.button}</span>
        </button>

        <div className="box" style={{ background: 'transparent', padding: 0 }}>
          <h2 className="h2">Danh mục</h2>
          <div className="scroll-x">
            {SPORTS.map((s) => (
              <button key={s.key} className="chip" onClick={() => nav(`/category?q=${encodeURIComponent(s.q)}&label=${encodeURIComponent(s.label)}`)}>{s.label}</button>
            ))}
          </div>
        </div>

        <button className="hero" style={{ background: 'var(--red)', flexDirection: 'row', alignItems: 'center', padding: 16 }} onClick={() => nav('/courts')}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
            <span style={{ fontWeight: 800, fontSize: 15 }}>Đặt sân cầu lông</span>
            <span style={{ fontSize: 12, fontWeight: 500 }}>Xem giờ trống 2 sân, giữ chỗ ngay trên app</span>
          </span>
          <span style={{ fontSize: 22, fontWeight: 700 }} aria-hidden="true">›</span>
        </button>

        <button className="hero" style={{ background: 'var(--yellow)', color: 'var(--ink)', flexDirection: 'row', alignItems: 'center', padding: 16 }} onClick={() => nav('/category?kind=shirt&label=' + encodeURIComponent(shirtBanner.title))}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
            <span style={{ fontWeight: 800, fontSize: 15 }}>{shirtBanner.title}</span>
            <span style={{ fontSize: 12, fontWeight: 500 }}>{shirtBanner.sub}</span>
          </span>
          <span style={{ fontSize: 22, fontWeight: 700 }} aria-hidden="true">›</span>
        </button>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="between"><h2 className="h2">Sản phẩm nổi bật</h2><a onClick={() => nav('/category')}>Xem tất cả</a></div>
          {err && <div className="empty">{err}</div>}
          {!featured && !err && <div className="empty">Đang tải…</div>}
          <div className="grid2">{(featured || []).map((p) => <ProductCard key={p.id} p={p} />)}</div>
        </div>

        <div className="box">
          <h2 className="h3">Cửa hàng</h2>
          <span style={{ fontSize: 13, lineHeight: 1.5 }}>{SHOP.address}<br />Zalo / Hotline: {SHOP.phoneText}</span>
          <div className="grid2">
            {SHOP.zaloOA
              ? <button className="btn" onClick={() => openChat({ type: 'oa', id: SHOP.zaloOA }).catch(() => { window.location.href = `https://zalo.me/${SHOP.zaloOA}`; })}>Chat Zalo</button>
              : <a className="btn" href={`tel:${SHOP.phone}`}>Gọi shop</a>}
            <a className="btn outline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(SHOP.address)}`}>Chỉ đường</a>
          </div>
        </div>
      </div>
    </Page>
  );
}
