// Danh sách cước để chọn khi căng vợt, kèm giá sản phẩm cước trên Pancake (GET /api/strings). Tải 1 lần mỗi lần mở app.
import { useEffect, useState } from 'react';
import { api } from './api.js';

let cache = null;
export function useStrings() {
  const [list, setList] = useState(cache);
  useEffect(() => {
    if (cache) return;
    api.strings().then((r) => { cache = Array.isArray(r) ? r : []; setList(cache); }).catch(() => setList([]));
  }, []);
  return list;
}
