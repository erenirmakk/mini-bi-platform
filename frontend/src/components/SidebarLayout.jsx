import { useEffect, useState } from 'react';
import { Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  Database,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  PlusCircle,
  Search,
  Settings,
  ShieldCheck,
  X,
  Bell,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDashboards } from '../context/DashboardContext';
import VarsLogo from './VarsLogo';
import api from '../api/client';

const ROLE_LABELS = {
  admin: 'Sistem Yöneticisi',
  analyst: 'Veri Analisti',
  viewer: 'Kurumsal İzleyici',
};

export default function SidebarLayout({ children }) {
  const {
    user,
    logout,
    departments,
    getDepartmentName,
    getDepartmentPath,
  } = useAuth();
  const {
    dashboards,
    createDashboard,
    createModalOpen,
    setCreateModalOpen,
  } = useDashboards();

  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [boardSearch, setBoardSearch] = useState('');
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [recentAlerts, setRecentAlerts] = useState([]);
  const [bellOpen, setBellOpen] = useState(false);

  const fetchAlertSummary = async () => {
    try {
      const { data } = await api.get('/api/alerts/notifications?unread_only=true&limit=6');
      setUnreadAlerts(data?.unread_count ?? 0);
      setRecentAlerts(data?.items || []);
    } catch {
      // Sessiz geç
    }
  };

  useEffect(() => {
    if (!user) return;
    fetchAlertSummary();
    const timer = setInterval(fetchAlertSummary, 45000);
    return () => clearInterval(timer);
  }, [user?.id]);

  const handleQuickAcknowledge = async (notifId) => {
    try {
      await api.post(`/api/alerts/notifications/${notifId}/read`);
      await fetchAlertSummary();
    } catch {
      // Sessiz geç
    }
  };

  // Yeni Panel Oluşturma Modal State
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newStatus, setNewStatus] = useState('draft');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  if (!user) return <Navigate to="/login" replace />;

  const isAdmin = user.role === 'admin';
  const canEdit = user.role === 'admin' || user.role === 'analyst';
  const selectableDepartments = isAdmin
    ? departments
    : departments.filter((d) => d.id === user.department_id);

  const filteredBoards = boardSearch.trim()
    ? dashboards.filter((d) =>
        d.title.toLocaleLowerCase('tr-TR').includes(boardSearch.toLocaleLowerCase('tr-TR'))
      )
    : dashboards;

  const isBoardActive = (id) => {
    if (location.pathname === `/dashboards/${id}`) return true;
    if (location.pathname === '/' && dashboards[0]?.id === id) return true;
    return false;
  };

  const openCreateModal = () => {
    setSelectedDeptId(user.department_id ? String(user.department_id) : '');
    setNewTitle('');
    setNewDesc('');
    setNewStatus('draft');
    setCreateError('');
    setCreateModalOpen(true);
    setMobileOpen(false);
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    setCreateError('');
    try {
      const deptId = selectedDeptId === '' ? null : Number(selectedDeptId);
      const created = await createDashboard({
        title: newTitle.trim(),
        description: newDesc.trim() || null,
        department_id: deptId,
        status: newStatus,
      });
      setCreateModalOpen(false);
      navigate(`/dashboards/${created.id}`);
    } catch (err) {
      setCreateError(err.response?.data?.detail || 'Panel oluşturulamadı.');
    } finally {
      setCreating(false);
    }
  };

  const toolNavClass = ({ isActive }) =>
    `relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
      collapsed ? 'justify-center px-2' : ''
    } ${
      isActive
        ? 'bg-[#0066B2] text-white shadow-sm ring-1 ring-white/15 before:content-[""] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-1 before:rounded-r before:bg-[#F37021]'
        : 'text-slate-300 hover:bg-white/10 hover:text-white'
    }`;

  const SidebarContent = (
    <div className="h-full flex flex-col bg-[#0B2E59] text-white select-none">
      {/* Üst kurumsal şerit: SBB Mavi -> SBB Turuncu -> Kırmızı */}
      <div className="h-1 w-full bg-gradient-to-r from-[#0066B2] via-[#F37021] to-[#C8102E] shrink-0" />

      {/* Marka + Daraltma Butonu */}
      <div
        className={`px-3.5 py-4 border-b border-white/10 flex items-center ${
          collapsed ? 'justify-center' : 'justify-between'
        } gap-2`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <VarsLogo compact />
          {!collapsed && (
            <div className="min-w-0">
              <div className="font-extrabold text-sm tracking-wide text-white truncate">
                Samsun Büyükşehir
              </div>
              <p className="text-[10px] text-sky-200/85 truncate flex items-center gap-1.5">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#F37021]" />
                <span>VARS • Veri Analitiği</span>
              </p>
            </div>
          )}
        </div>

        {!collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Menüyü Daralt"
            className="hidden lg:flex p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white transition"
          >
            <PanelLeftClose size={17} />
          </button>
        )}
      </div>

      {/* Daraltılmışken geri açma butonu */}
      {collapsed && (
        <div className="hidden lg:flex justify-center py-2 border-b border-white/10">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            title="Menüyü Genişlet"
            className="p-2 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white transition"
          >
            <PanelLeftOpen size={18} />
          </button>
        </div>
      )}

      {/* Kaydırılabilir Menü Gövdesi */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {/* BÖLÜM 1: PANELLERİM */}
        <div>
          <div
            className={`flex items-center ${
              collapsed ? 'justify-center' : 'justify-between'
            } px-2 mb-2`}
          >
            {!collapsed && (
              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300/80">
                Panellerim ({dashboards.length})
              </span>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={openCreateModal}
                title="Yeni Dashboard Oluştur"
                className={`flex items-center gap-1 rounded-md bg-[#F37021]/90 hover:bg-[#F37021] text-white shadow-sm transition ${
                  collapsed ? 'p-2' : 'px-2 py-1 text-[11px] font-semibold'
                }`}
              >
                <Plus size={14} />
                {!collapsed && <span>Yeni</span>}
              </button>
            )}
          </div>

          {!collapsed && dashboards.length > 5 && (
            <div className="relative mb-2">
              <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                value={boardSearch}
                onChange={(e) => setBoardSearch(e.target.value)}
                placeholder="Panel ara..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#071F3D] border border-white/10 rounded-lg text-white placeholder-slate-400 focus:outline-none focus:border-[#F37021]"
              />
            </div>
          )}

          <nav className="space-y-1">
            {filteredBoards.length === 0 ? (
              !collapsed &&
              (canEdit ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="w-full px-3 py-3 rounded-lg border border-dashed border-white/20 text-xs text-sky-200 hover:bg-white/5 hover:border-[#F37021]/60 transition text-center"
                >
                  + İlk Panelini Oluştur
                </button>
              ) : (
                <div className="px-3 py-3 rounded-lg border border-dashed border-white/15 text-xs text-sky-200/70 text-center">
                  Henüz yayında panel bulunmuyor.
                </div>
              ))
            ) : (
              filteredBoards.map((board) => {
                const active = isBoardActive(board.id);
                return (
                  <button
                    key={board.id}
                    type="button"
                    onClick={() => {
                      navigate(`/dashboards/${board.id}`);
                      setMobileOpen(false);
                    }}
                    title={board.title}
                    className={`relative w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-sm transition-all ${
                      collapsed ? 'justify-center px-2' : 'justify-between'
                    } ${
                      active
                        ? 'bg-[#0066B2] text-white font-semibold shadow-sm ring-1 ring-white/20 before:content-[""] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-1 before:rounded-r before:bg-[#F37021]'
                        : 'text-slate-200/90 hover:bg-white/10 hover:text-white font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <LayoutDashboard
                        size={16}
                        className={`shrink-0 ${active ? 'text-[#FFB380]' : ''}`}
                      />
                      {!collapsed && <span className="truncate">{board.title}</span>}
                    </span>
                    {!collapsed && (
                      <span className="flex items-center gap-1 shrink-0">
                        {board.status === 'draft' && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 font-semibold">
                            Taslak
                          </span>
                        )}
                        {board.status === 'archived' && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-400/20 text-slate-300 font-semibold">
                            Arşiv
                          </span>
                        )}
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${
                            active
                              ? 'bg-[#F37021] text-white'
                              : 'bg-white/10 text-sky-200'
                          }`}
                        >
                          {board.widget_count ?? 0}
                        </span>
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </nav>
        </div>

        {/* BÖLÜM 2: VERİ VE RAPOR ARAÇLARI */}
        <div className="pt-4 border-t border-white/10">
          {!collapsed && (
            <div className="px-2 mb-2 text-[10px] font-bold uppercase tracking-wider text-sky-300/80">
              Veri &amp; Tasarım
            </div>
          )}
          <nav className="space-y-1">
            {canEdit && (
              <NavLink
                to="/builder"
                onClick={() => setMobileOpen(false)}
                className={toolNavClass}
                title="Rapor Tasarımcısı"
              >
                <PlusCircle size={17} className="shrink-0" />
                {!collapsed && <span>Rapor Tasarımcısı</span>}
              </NavLink>
            )}
            <NavLink
              to="/datasources"
              onClick={() => setMobileOpen(false)}
              className={toolNavClass}
              title="Veri Kaynakları"
            >
              <Database size={17} className="shrink-0" />
              {!collapsed && <span>Veri Kaynakları</span>}
            </NavLink>
            <NavLink
              to="/alerts"
              onClick={() => setMobileOpen(false)}
              className={toolNavClass}
              title="Alarmlar & Uyarılar"
            >
              <Bell size={17} className="shrink-0" />
              {!collapsed && (
                <span className="flex-1 flex items-center justify-between">
                  <span>Alarmlar &amp; Uyarılar</span>
                  {unreadAlerts > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#C8102E] text-white font-bold">
                      {unreadAlerts}
                    </span>
                  )}
                </span>
              )}
            </NavLink>
          </nav>
        </div>

        {/* BÖLÜM 3: KURUMSAL YÖNETİM (YALNIZCA ADMIN) */}
        {isAdmin && (
          <div className="pt-4 border-t border-white/10">
            {!collapsed && (
              <div className="px-2 mb-2 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300/80">
                  Yönetim
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-[#F37021]" />
              </div>
            )}
            <nav className="space-y-1">
              <NavLink
                to="/admin"
                onClick={() => setMobileOpen(false)}
                className={toolNavClass}
                title="Kurumsal Yönetim Merkezi"
              >
                <Settings size={17} className="shrink-0 text-[#FFB380]" />
                {!collapsed && <span>Kurumsal Yönetim</span>}
              </NavLink>
            </nav>
          </div>
        )}
      </div>

      {/* Alt Kullanıcı Kartı, Birim Rozeti ve Çıkış */}
      <div className="p-3 border-t border-white/10 bg-[#071F3D]/85 shrink-0">
        {!collapsed ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#0066B2]/40 border border-[#F37021]/40 flex items-center justify-center shrink-0">
                  <ShieldCheck size={16} className="text-[#FFB380]" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{user.full_name}</div>
                  <div className="text-[10px] text-[#90E0EF] truncate">
                    {ROLE_LABELS[user.role] || user.role}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                title="Güvenli Çıkış"
                className="p-2 rounded-lg bg-white/10 hover:bg-[#C8102E] text-slate-200 hover:text-white transition shrink-0"
              >
                <LogOut size={15} />
              </button>
            </div>

            <div
              title={getDepartmentPath(user.department_id)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/5 border border-white/10 text-[10px] text-slate-200 truncate"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#F37021] shrink-0" />
              <span className="truncate">{getDepartmentName(user.department_id)}</span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={logout}
              title={`${user.full_name} (${getDepartmentName(user.department_id)}) — Güvenli Çıkış`}
              className="p-2 rounded-lg bg-white/10 hover:bg-[#C8102E] text-slate-200 hover:text-white transition"
            >
              <LogOut size={16} />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F6F9]">
      {/* Masaüstü Sabit Yan Menü */}
      <aside
        className={`hidden lg:block sticky top-0 h-screen shrink-0 shadow-lg z-30 transition-all duration-200 ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {SidebarContent}
      </aside>

      {/* Mobil Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[82vw] h-full shadow-2xl relative">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-3.5 right-3 z-10 p-1.5 rounded-lg bg-white/10 text-white"
            >
              <X size={18} />
            </button>
            {SidebarContent}
          </div>
          <div
            className="flex-1 bg-slate-900/60"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Sağ Ana İçerik Alanı */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Masaüstü Üst Bilgi ve Bildirim Zili Çubuğu */}
        <header className="hidden lg:flex sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-6 py-2.5 items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="font-bold text-[#0B2E59]">Samsun Büyükşehir Belediyesi</span>
            <span>•</span>
            <span>{getDepartmentName(user.department_id)}</span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setBellOpen((o) => !o)}
              className="relative inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-xs font-semibold text-[#0B2E59] transition"
            >
              <Bell size={15} className={unreadAlerts > 0 ? 'text-[#F37021]' : 'text-slate-500'} />
              <span>Uyarılar</span>
              {unreadAlerts > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#C8102E] text-white text-[10px] font-bold">
                  {unreadAlerts}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 mt-2 w-96 bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden z-50">
                <div className="bg-[#0B2E59] text-white px-4 py-3 flex items-center justify-between border-b-2 border-[#F37021]">
                  <span className="text-xs font-bold">Okunmamış Eşik Uyarıları ({unreadAlerts})</span>
                  <button
                    type="button"
                    onClick={() => {
                      setBellOpen(false);
                      navigate('/alerts');
                    }}
                    className="text-[11px] text-[#FFB380] hover:underline font-semibold"
                  >
                    Tümünü Yönet →
                  </button>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {recentAlerts.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      Okunmamış yeni alarm bulunmuyor.
                    </div>
                  ) : (
                    recentAlerts.map((item) => (
                      <div key={item.id} className="p-3.5 hover:bg-slate-50 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold text-[#0B2E59]">{item.title}</span>
                          <button
                            type="button"
                            onClick={() => handleQuickAcknowledge(item.id)}
                            title="İncelendi olarak işaretle"
                            className="text-[11px] text-emerald-700 hover:underline font-semibold inline-flex items-center gap-0.5 shrink-0"
                          >
                            <CheckCircle2 size={12} /> İncelendi
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-snug">{item.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Mobil Üst Çubuk */}
        <header className="lg:hidden sticky top-0 z-20 bg-[#0B2E59] text-white px-4 py-3 flex items-center justify-between shadow border-b-2 border-[#F37021]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
            >
              <Menu size={20} />
            </button>
            <span className="font-bold text-sm">SBB • VARS</span>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-2.5 py-1.5 rounded-lg bg-[#F37021] text-xs font-semibold flex items-center gap-1"
            >
              <Plus size={14} /> Yeni Panel
            </button>
          )}
        </header>

        <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 py-5">
          {children}
        </main>

        <footer className="bg-white border-t border-slate-200 py-3 px-6 text-xs text-slate-500">
          <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>
              © {new Date().getFullYear()} <strong>Samsun Büyükşehir Belediyesi</strong> — Bilgi İşlem Dairesi Başkanlığı
            </span>
            <span className="text-slate-400 flex items-center gap-1.5">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#F37021]" />
              VARS • Veri Analitiği ve Raporlama Sistemi
            </span>
          </div>
        </footer>
      </div>

      {/* YENİ DASHBOARD OLUŞTURMA MODALI */}
      {createModalOpen && canEdit && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex items-center justify-between border-b-2 border-[#F37021]">
              <div className="flex items-center gap-2">
                <LayoutGrid size={18} className="text-[#FFB380]" />
                <h3 className="font-bold text-base">Yeni Dashboard Oluştur</h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="text-white/80 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-6 space-y-4">
              {createError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#C8102E]">
                  {createError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Panel Adı *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Örn: Atakum Saha Takibi, Ulaşım Özeti, Mali Durum..."
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Birim Kapsamı (Erişim Yetkisi)
                </label>
                <div className="relative">
                  <Building2 size={15} className="absolute left-3 top-2.5 text-[#F37021] pointer-events-none" />
                  <select
                    value={selectedDeptId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedDeptId(val);
                      if (!newTitle.trim() && val !== '') {
                        const deptName = getDepartmentName(Number(val));
                        setNewTitle(`${deptName.replace(' Dairesi Başkanlığı', '')} Paneli`);
                      }
                    }}
                    className="w-full pl-9 pr-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                  >
                    <option value="">Kurumsal Genel (Tüm Birimler Erişebilir)</option>
                    {selectableDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code ? `[${d.code}] ` : ''}
                        {getDepartmentPath(d.id)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kısa Açıklama (Opsiyonel)
                </label>
                <input
                  type="text"
                  placeholder="Bu panelde hangi göstergeler takip edilecek?"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Yayın Durumu
                </label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                >
                  <option value="draft">Taslak (Sadece Analist ve Yöneticiler)</option>
                  <option value="published">Yayında (Kurumsal İzleyiciler de Görür)</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={creating || !newTitle.trim()}
                  className="px-5 py-2 bg-[#0B2E59] hover:bg-[#0066B2] disabled:opacity-50 text-white rounded-lg text-xs font-semibold shadow-sm transition"
                >
                  {creating ? 'Oluşturuluyor...' : 'Oluştur ve Widget Ekle'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
