import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authorize, getAccessToken, getPhoneNumber } from 'zmp-sdk/apis';
import { api, TOKEN_KEY } from './api.js';

// Tài khoản khách: đăng nhập bằng Zalo, số điện thoại (khi khách đồng ý), địa chỉ lưu sẵn.
const Ctx = createContext(null);
const save = (t) => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch {} };
const hasToken = () => { try { return !!localStorage.getItem(TOKEN_KEY); } catch { return false; } };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [addresses, setAddresses] = useState([]);
  const [ready, setReady] = useState(!hasToken());

  const refresh = useCallback(async () => {
    if (!hasToken()) { setUser(null); setAddresses([]); setReady(true); return; }
    try {
      const d = await api.me();
      setUser(d.user); setAddresses(d.addresses || []);
    } catch (e) {
      if (e.status === 401) { save(''); setUser(null); setAddresses([]); }
    } finally { setReady(true); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const value = useMemo(() => ({
    user, addresses, ready,
    loggedIn: !!user,
    defaultAddress: addresses.find((a) => a.isDefault) || addresses[0] || null,
    // guest = { name, phone }: nếu đăng nhập Zalo lỗi và máy chủ cho phép (tạm), dùng số điện thoại làm tài khoản
    async login(guest) {
      let d;
      try {
        try { await authorize({ scopes: ['scope.userInfo'] }); } catch { /* khách từ chối: vẫn đăng nhập được, chỉ thiếu tên/ảnh */ }
        d = await api.login(await getAccessToken());
      } catch (e) {
        if (!guest?.phone || e.status === 503) throw e;
        try { d = await api.guest(guest); } catch (g) { throw g.status === 403 ? e : g; }
      }
      save(d.token); setUser(d.user);
      await refresh();
      return d.user;
    },
    // Hỏi khách cho phép chia sẻ số điện thoại Zalo
    async sharePhone() {
      try { await authorize({ scopes: ['scope.userPhonenumber'] }); } catch { /* bỏ qua, getPhoneNumber sẽ hỏi lại */ }
      const { token: phoneToken } = await getPhoneNumber();
      if (!phoneToken) throw new Error('Bạn chưa đồng ý chia sẻ số điện thoại');
      const d = await api.phone(await getAccessToken(), phoneToken);
      setUser(d.user);
      return d.user;
    },
    async saveAddress(a) { const d = await api.saveAddress(a); setAddresses(d.addresses); return d.addresses; },
    async deleteAddress(id) { const d = await api.deleteAddress(id); setAddresses(d.addresses); },
    logout() { save(''); setUser(null); setAddresses([]); },
  }), [user, addresses, ready, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
