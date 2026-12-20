import React, { useEffect, useState } from 'react';
import { Page, useNavigate } from 'zmp-ui';
import { api, SHOP, SPORTS } from '../api.js';
import ProductCard from '../components/ProductCard.jsx';

export default function Home() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [featured, setFeatured] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api.products().then((xs) => setFeatured(xs.filter((p) => p.inStock).slice(0, 6))).catch((e) => setErr(e.message));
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
          <span className="tag">DỊCH VỤ TẠI CỬA HÀNG</span>
          <span style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.25 }}>Căng vợt lấy liền,<br />chuẩn số kg bạn chọn</span>
          <span style={{ fontSize: 13, color: '#D6D6D6' }}>Đặt lịch trước, tới nơi lấy ngay không phải chờ</span>
          <span className="btn" style={{ alignSelf: 'flex-start', marginTop: 6 }}>Đặt lịch căng vợt</span>
        </button>

        <div className="box" style={{ background: 'transparent', padding: 0 }}>
          <h2 className="h2">Danh mục</h2>
          <div className="scroll-x">
            {SPORTS.map((s) => (
              <button key={s.key} className="chip" onClick={() => nav(`/category?q=${encodeURIComponent(s.q)}&label=${encodeURIComponent(s.label)}`)}>{s.label}</button>
            ))}
          </div>
        </div>

        <button className="hero" style={{ background: 'var(--yellow)', color: 'var(--ink)', flexDirection: 'row', alignItems: 'center', padding: 16 }} onClick={() => nav('/category?kind=shirt&label=' + encodeURIComponent('Áo đội, áo CLB'))}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
            <span style={{ fontWeight: 800, fontSize: 15 }}>Áo đội, áo CLB</span>
            <span style={{ fontSize: 12, fontWeight: 500 }}>Mua từ 10 áo miễn phí in logo đội</span>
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
            <a className="btn" href={`tel:${SHOP.phone}`}>Gọi shop</a>
            <a className="btn outline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(SHOP.address)}`}>Chỉ đường</a>
          </div>
        </div>
      </div>
    </Page>
  );
}
