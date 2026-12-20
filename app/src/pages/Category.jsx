import React, { useEffect, useMemo, useState } from 'react';
import { Page, Header, useLocation } from 'zmp-ui';
import { api } from '../api.js';
import { useConfig } from '../config.jsx';
import ProductCard from '../components/ProductCard.jsx';

export default function Category() {
  const { categoryChips: CATEGORY_CHIPS } = useConfig();
  const { search } = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const [chip, setChip] = useState(null); // một mục trong CATEGORY_CHIPS
  const [sort, setSort] = useState('asc');
  const [list, setList] = useState(null); // sản phẩm đã tải
  const [meta, setMeta] = useState({ total: 0, page: 0, pages: 0 });
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');
  const kind = params.get('kind');
  const q = chip ? chip.q || '' : params.get('q') || '';
  const cat = chip ? chip.cat || '' : params.get('cat') || '';

  const query = { category: cat, q, kind, sort, size: 20 };
  useEffect(() => {
    let live = true;
    setList(null); setErr('');
    api.products({ ...query, page: 1 })
      .then((d) => { if (live) { setList(d.items); setMeta(d); } })
      .catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [cat, q, kind, sort]);

  const loadMore = () => {
    setMore(true);
    api.products({ ...query, page: meta.page + 1 })
      .then((d) => { setList((xs) => [...(xs || []), ...d.items]); setMeta(d); })
      .catch((e) => setErr(e.message))
      .finally(() => setMore(false));
  };
  const shown = list || [];

  const title = chip ? chip.label : params.get('label') || (q ? `Tìm: ${q}` : 'Danh mục sản phẩm');

  return (
    <Page className="page">
      <Header title={title} />
      <div style={{ background: '#fff', padding: '10px 16px', borderBottom: '1px solid var(--line)' }}>
        <div className="scroll-x">
          <button className={`chip ${!chip ? 'on' : ''}`} style={{ background: !chip ? undefined : 'var(--bg)' }} onClick={() => setChip(null)}>Tất cả</button>
          {CATEGORY_CHIPS.map((c) => (
            <button key={c.key} className={`chip ${chip?.key === c.key ? 'on' : ''}`} style={{ background: chip?.key === c.key ? undefined : 'var(--bg)' }} onClick={() => setChip(c)}>{c.label}</button>
          ))}
        </div>
      </div>
      <div className="pad" style={{ gap: 12 }}>
        <div className="between muted" style={{ fontSize: 13 }}>
          <span>{list ? `${meta.total} sản phẩm` : ''}</span>
          <button className="opt" style={{ border: 0, background: 'none' }} onClick={() => setSort(sort === 'asc' ? 'desc' : 'asc')}>Giá {sort === 'asc' ? 'thấp → cao' : 'cao → thấp'}</button>
        </div>
        {err && <div className="empty">{err}</div>}
        {!list && !err && <div className="empty">Đang tải…</div>}
        {list && !shown.length && <div className="empty">Chưa có sản phẩm</div>}
        <div className="grid2">{shown.map((p) => <ProductCard key={p.id} p={p} />)}</div>
        {list && meta.page < meta.pages && (
          <button className="btn outline" onClick={loadMore} disabled={more}>{more ? 'Đang tải…' : `Xem thêm (${meta.total - shown.length} sản phẩm)`}</button>
        )}
      </div>
    </Page>
  );
}
