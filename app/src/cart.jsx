import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

const Ctx = createContext(null);
const KEY = 'mhs_cart_v1';

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}

// Mỗi dòng giỏ: { key, variationId, productId, name, attrsText, price, image, quantity, racket?, print? }
export function CartProvider({ children }) {
  const [items, setItems] = useState(load);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {} }, [items]);

  const api = useMemo(() => ({
    items,
    count: items.reduce((a, i) => a + i.quantity, 0),
    total: items.reduce((a, i) => a + (i.price || 0) * i.quantity, 0),
    add(line) {
      setItems((xs) => {
        // Gộp dòng chỉ khi cùng biến thể và không có tuỳ chọn riêng (căng vợt / in áo)
        const same = !line.racket && !line.print && xs.find((x) => x.variationId === line.variationId && !x.racket && !x.print);
        if (same) return xs.map((x) => (x === same ? { ...x, quantity: x.quantity + line.quantity } : x));
        return [...xs, { ...line, key: `${line.variationId}-${Date.now()}` }];
      });
    },
    setQty(key, q) { setItems((xs) => (q <= 0 ? xs.filter((x) => x.key !== key) : xs.map((x) => (x.key === key ? { ...x, quantity: q } : x)))); },
    clear() { setItems([]); },
  }), [items]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export const useCart = () => useContext(Ctx);
