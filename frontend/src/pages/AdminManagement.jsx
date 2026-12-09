import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { enterpriseApi } from '../api/client';
import { useAuth } from '../context/AuthContext';

const ROLE_LABELS = {
  admin: { text: 'Sistem Yöneticisi', badge: 'bg-purple-100 text-purple-800' },
  analyst: { text: 'Veri Analisti', badge: 'bg-blue-100 text-blue-800' },
  viewer: { text: 'İzleyici', badge: 'bg-slate-100 text-slate-700' },
};

export default function AdminManagement() {
  const { user, departments, refreshDepartments, getDepartmentPath } = useAuth();
  const [activeTab, setActiveTab] = useState('departments');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // --- Birim (Department) State ---
  const [deptForm, setDeptForm] = useState({ id: null, name: '', code: '', parent_id: '' });
  const [deptBusy, setDeptBusy] = useState(false);

  // --- Kullanıcı State ---
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userForm, setUserForm] = useState({
    id: null,
    email: '',
    full_name: '',
    password: '',
    role: 'analyst',
    department_id: '',
  });
  const [userBusy, setUserBusy] = useState(false);

  // --- Audit Log State ---
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logFilters, setLogFilters] = useState({ action: '', user_email: '', resource_type: '' });

  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'admin') {
    return (
      <div className="p-8">
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-800">
          Bu sayfaya yalnızca Sistem Yöneticisi (Admin) yetkisine sahip kullanıcılar erişebilir.
        </div>
      </div>
    );
  }

  const notify = (msg, isErr = false) => {
    if (isErr) {
      setError(msg);
      setSuccess('');
    } else {
      setSuccess(msg);
      setError('');
    }
  };

  const loadUsers = async () => {
    setUsersLoading(true);
    try {
      const list = await enterpriseApi.listUsers();
      setUsers(list);
    } catch (e) {
      notify(e.response?.data?.detail || 'Kullanıcılar yüklenemedi.', true);
    } finally {
      setUsersLoading(false);
    }
  };

  const loadLogs = async (overrideFilters) => {
    setLogsLoading(true);
    try {
      const f = overrideFilters || logFilters;
      const params = { limit: 150 };
      if (f.action.trim()) params.action = f.action.trim();
      if (f.user_email.trim()) params.user_email = f.user_email.trim();
      if (f.resource_type.trim()) params.resource_type = f.resource_type.trim();
      const list = await enterpriseApi.listAuditLogs(params);
      setLogs(list);
    } catch (e) {
      notify(e.response?.data?.detail || 'Denetim kayıtları yüklenemedi.', true);
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'users') loadUsers();
    if (activeTab === 'audit') loadLogs();
  }, [activeTab]);

  // --- Birim CRUD ---
  const handleDeptSubmit = async (e) => {
    e.preventDefault();
    setDeptBusy(true);
    try {
      const payload = {
        name: deptForm.name.trim(),
        code: deptForm.code.trim() || null,
        parent_id: deptForm.parent_id === '' ? null : Number(deptForm.parent_id),
      };
      if (deptForm.id) {
        await enterpriseApi.updateDepartment(deptForm.id, payload);
        notify('Birim bilgileri güncellendi.');
      } else {
        await enterpriseApi.createDepartment(payload);
        notify('Yeni birim tanımlandı.');
      }
      setDeptForm({ id: null, name: '', code: '', parent_id: '' });
      await refreshDepartments();
    } catch (err) {
      notify(err.response?.data?.detail || 'Birim kaydedilemedi.', true);
    } finally {
      setDeptBusy(false);
    }
  };

  const handleDeptDelete = async (dept) => {
    if (!window.confirm(`"${dept.name}" birimini silmek istediğinize emin misiniz?`)) return;
    try {
      await enterpriseApi.deleteDepartment(dept.id);
      notify('Birim silindi.');
      await refreshDepartments();
    } catch (err) {
      notify(err.response?.data?.detail || 'Birim silinemedi.', true);
    }
  };

  // --- Kullanıcı CRUD ---
  const handleUserSubmit = async (e) => {
    e.preventDefault();
    setUserBusy(true);
    try {
      const deptId = userForm.department_id === '' ? null : Number(userForm.department_id);
      if (userForm.id) {
        const payload = {
          full_name: userForm.full_name.trim(),
          role: userForm.role,
          department_id: deptId,
        };
        if (userForm.password.trim()) {
          payload.password = userForm.password.trim();
        }
        await enterpriseApi.updateUser(userForm.id, payload);
        notify('Kullanıcı bilgileri güncellendi.');
      } else {
        await enterpriseApi.createUser({
          email: userForm.email.trim(),
          full_name: userForm.full_name.trim(),
          password: userForm.password,
          role: userForm.role,
          department_id: deptId,
        });
        notify('Yeni kullanıcı oluşturuldu.');
      }
      setUserForm({ id: null, email: '', full_name: '', password: '', role: 'analyst', department_id: '' });
      await loadUsers();
    } catch (err) {
      notify(err.response?.data?.detail || 'Kullanıcı kaydedilemedi.', true);
    } finally {
      setUserBusy(false);
    }
  };

  const handleUserDelete = async (u) => {
    if (!window.confirm(`"${u.full_name}" (${u.email}) kullanıcısını silmek istiyor musunuz?`)) return;
    try {
      await enterpriseApi.deleteUser(u.id);
      notify('Kullanıcı silindi.');
      await loadUsers();
    } catch (err) {
      notify(err.response?.data?.detail || 'Kullanıcı silinemedi.', true);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Kurumsal Yönetim Merkezi</h1>
          <p className="text-sm text-slate-500">
            Daire başkanlıkları, kullanıcı yetki kapsamları ve sistem denetim kayıtları
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          {[
            { key: 'departments', label: 'Daire Başkanlıkları' },
            { key: 'users', label: 'Kullanıcı & Yetki' },
            { key: 'audit', label: 'Denetim İzi (Audit Log)' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setError('');
                setSuccess('');
                setActiveTab(tab.key);
              }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                activeTab === tab.key
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {success}
        </div>
      )}

      {/* SEKME 1: DAİRE BAŞKANLIKLARI / BİRİMLER */}
      {activeTab === 'departments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleDeptSubmit}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 h-fit"
          >
            <h2 className="text-base font-semibold text-slate-800">
              {deptForm.id ? 'Birimi Düzenle' : 'Yeni Daire Başkanlığı / Şube Ekle'}
            </h2>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Birim Adı *</label>
              <input
                required
                type="text"
                placeholder="Örn: Ulaşım Dairesi Başkanlığı"
                value={deptForm.name}
                onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Birim Kodu</label>
              <input
                type="text"
                placeholder="Örn: ULASIM-DB"
                value={deptForm.code}
                onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Üst Birim (Opsiyonel)
              </label>
              <select
                value={deptForm.parent_id}
                onChange={(e) => setDeptForm({ ...deptForm, parent_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Ana Daire Başkanlığı (Üst Birim Yok)</option>
                {departments
                  .filter((d) => d.id !== deptForm.id)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {getDepartmentPath(d.id)}
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                disabled={deptBusy}
                className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {deptBusy ? 'Kaydediliyor...' : deptForm.id ? 'Güncelle' : 'Birim Ekle'}
              </button>
              {deptForm.id && (
                <button
                  type="button"
                  onClick={() => setDeptForm({ id: null, name: '', code: '', parent_id: '' })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
                >
                  İptal
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <span className="font-semibold text-sm text-slate-800">
                Tanımlı Kurumsal Birimler ({departments.length})
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Kod</th>
                    <th className="px-4 py-3">Birim / Hiyerarşi</th>
                    <th className="px-4 py-3 text-right">İşlemler</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {departments.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-slate-400">
                        Henüz birim tanımlanmamış. Soldaki formdan ilk daire başkanlığını ekleyin.
                      </td>
                    </tr>
                  ) : (
                    departments.map((dept) => (
                      <tr key={dept.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          {dept.code || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{dept.name}</div>
                          {dept.parent_id && (
                            <div className="text-xs text-slate-500">
                              {getDepartmentPath(dept.id)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() =>
                              setDeptForm({
                                id: dept.id,
                                name: dept.name,
                                code: dept.code || '',
                                parent_id: dept.parent_id ?? '',
                              })
                            }
                            className="text-xs font-medium text-blue-600 hover:underline"
                          >
                            Düzenle
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeptDelete(dept)}
                            className="text-xs font-medium text-red-600 hover:underline"
                          >
                            Sil
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SEKME 2: KULLANICI & YETKİ YÖNETİMİ */}
      {activeTab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleUserSubmit}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 h-fit"
          >
            <h2 className="text-base font-semibold text-slate-800">
              {userForm.id ? 'Kullanıcı Yetkisini Düzenle' : 'Yeni Personel Hesabı Oluştur'}
            </h2>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Ad Soyad *</label>
              <input
                required
                type="text"
                value={userForm.full_name}
                onChange={(e) => setUserForm({ ...userForm, full_name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Kurumsal E-posta *
              </label>
              <input
                required
                disabled={Boolean(userForm.id)}
                type="email"
                placeholder="ad.soyad@samsun.bel.tr"
                value={userForm.email}
                onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {userForm.id ? 'Yeni Parola (Boş bırakılırsa değişmez)' : 'Geçici Parola *'}
              </label>
              <input
                required={!userForm.id}
                minLength={8}
                type="password"
                value={userForm.password}
                onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Sistem Rolü</label>
              <select
                value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="viewer">İzleyici (Sadece Panel Görüntüleme)</option>
                <option value="analyst">Veri Analisti (Rapor & Kaynak Oluşturma)</option>
                <option value="admin">Sistem Yöneticisi (Tam Yetki)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Bağlı Olduğu Birim
              </label>
              <select
                value={userForm.department_id}
                onChange={(e) => setUserForm({ ...userForm, department_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Kurumsal Genel (Birim Atanmamış)</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {getDepartmentPath(d.id)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                disabled={userBusy}
                className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {userBusy ? 'Kaydediliyor...' : userForm.id ? 'Güncelle' : 'Kullanıcı Ekle'}
              </button>
              {userForm.id && (
                <button
                  type="button"
                  onClick={() =>
                    setUserForm({
                      id: null,
                      email: '',
                      full_name: '',
                      password: '',
                      role: 'analyst',
                      department_id: '',
                    })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
                >
                  İptal
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <span className="font-semibold text-sm text-slate-800">
                Kayıtlı Kullanıcılar ({users.length})
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Personel</th>
                    <th className="px-4 py-3">Rol</th>
                    <th className="px-4 py-3">Birim Kapsamı</th>
                    <th className="px-4 py-3 text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usersLoading ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                        Yükleniyor...
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => {
                      const roleInfo = ROLE_LABELS[u.role] || {
                        text: u.role,
                        badge: 'bg-slate-100 text-slate-700',
                      };
                      return (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900">{u.full_name}</div>
                            <div className="text-xs text-slate-500">{u.email}</div>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${roleInfo.badge}`}
                            >
                              {roleInfo.text}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">
                            {getDepartmentPath(u.department_id)}
                          </td>
                          <td className="px-4 py-3 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() =>
                                setUserForm({
                                  id: u.id,
                                  email: u.email,
                                  full_name: u.full_name,
                                  password: '',
                                  role: u.role,
                                  department_id: u.department_id ?? '',
                                })
                              }
                              className="text-xs font-medium text-blue-600 hover:underline"
                            >
                              Düzenle
                            </button>
                            {u.id !== user.id && (
                              <button
                                type="button"
                                onClick={() => handleUserDelete(u)}
                                className="text-xs font-medium text-red-600 hover:underline"
                              >
                                Sil
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SEKME 3: DENETİM İZİ (AUDIT LOG) */}
      {activeTab === 'audit' && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="border-b border-slate-200 p-4 flex flex-wrap gap-3 items-end bg-slate-50">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">İşlem Kodu</label>
              <input
                type="text"
                placeholder="Örn: auth.login, report.export"
                value={logFilters.action}
                onChange={(e) => setLogFilters({ ...logFilters, action: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Kullanıcı E-posta
              </label>
              <input
                type="text"
                placeholder="personel@samsun.bel.tr"
                value={logFilters.user_email}
                onChange={(e) => setLogFilters({ ...logFilters, user_email: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Kaynak Tipi</label>
              <select
                value={logFilters.resource_type}
                onChange={(e) => setLogFilters({ ...logFilters, resource_type: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              >
                <option value="">Tümü</option>
                <option value="user">Kullanıcı (user)</option>
                <option value="department">Birim (department)</option>
                <option value="datasource">Veri Kaynağı (datasource)</option>
                <option value="report">Rapor (report)</option>
                <option value="dashboard">Panel (dashboard)</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => loadLogs()}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Filtrele
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Tarih / Saat</th>
                  <th className="px-4 py-3">Kullanıcı</th>
                  <th className="px-4 py-3">İşlem</th>
                  <th className="px-4 py-3">Kaynak</th>
                  <th className="px-4 py-3">IP Adresi</th>
                  <th className="px-4 py-3">Detay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logsLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      Kayıtlar yükleniyor...
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      Eşleşen denetim kaydı bulunamadı.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                        {log.created_at
                          ? new Date(log.created_at).toLocaleString('tr-TR')
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">
                        {log.user_email || 'Sistem'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-800">
                          {log.action}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {log.resource_type
                          ? `${log.resource_type}${log.resource_id ? ` #${log.resource_id}` : ''}`
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-500">
                        {log.ip_address || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-500 max-w-xs truncate">
                        {log.details ? JSON.stringify(log.details) : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}