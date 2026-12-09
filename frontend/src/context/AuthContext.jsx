import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { enterpriseApi } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('minibi_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [departments, setDepartments] = useState([]);

  const refreshDepartments = useCallback(async () => {
    if (!localStorage.getItem('minibi_token')) {
      setDepartments([]);
      return;
    }
    try {
      const list = await enterpriseApi.listDepartments();
      setDepartments(Array.isArray(list) ? list : []);
    } catch {
      // Oturum hazır değilse sessizce geç
    }
  }, []);

  useEffect(() => {
    if (!user || !localStorage.getItem('minibi_token')) {
      setDepartments([]);
      return;
    }
    refreshDepartments();
    enterpriseApi
      .getMe()
      .then((freshUser) => {
        localStorage.setItem('minibi_user', JSON.stringify(freshUser));
        setUser(freshUser);
      })
      .catch(() => {});
  }, [user?.id, refreshDepartments]);

  const login = async (email, password) => {
    const { data } = await api.post('/api/auth/login', { email, password });
    localStorage.setItem('minibi_token', data.access_token);
    localStorage.setItem('minibi_user', JSON.stringify(data.user));
    setUser(data.user);
    await refreshDepartments();
    return data.user;
  };

  const logout = async () => {
    try {
      if (localStorage.getItem('minibi_token')) {
        await enterpriseApi.logout();
      }
    } catch {
      // Token süresi dolmuşsa yine de temiz çıkışı tamamla
    } finally {
      localStorage.removeItem('minibi_token');
      localStorage.removeItem('minibi_user');
      setUser(null);
      setDepartments([]);
    }
  };

  const deptMap = useMemo(() => {
    const map = new Map();
    departments.forEach((d) => map.set(d.id, d));
    return map;
  }, [departments]);

  const getDepartmentName = useCallback(
    (departmentId) => {
      if (departmentId === null || departmentId === undefined) {
        return 'Kurumsal Genel';
      }
      return deptMap.get(departmentId)?.name || `Birim #${departmentId}`;
    },
    [deptMap]
  );

  const getDepartmentPath = useCallback(
    (departmentId) => {
      if (departmentId === null || departmentId === undefined) {
        return 'Kurumsal Genel (Tüm Birimler)';
      }
      const chain = [];
      const visited = new Set();
      let cursor = departmentId;
      while (cursor !== null && cursor !== undefined && !visited.has(cursor)) {
        visited.add(cursor);
        const item = deptMap.get(cursor);
        if (!item) break;
        chain.unshift(item.name);
        cursor = item.parent_id;
      }
      return chain.length > 0 ? chain.join(' › ') : `Birim #${departmentId}`;
    },
    [deptMap]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        login,
        logout,
        departments,
        refreshDepartments,
        getDepartmentName,
        getDepartmentPath,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);