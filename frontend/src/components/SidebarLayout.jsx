import { useState } from 'react';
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
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDashboards } from '../context/DashboardContext';
import VarsLogo from './VarsLogo';

const ROLE_LABELS = {
  admin: 'Sistem Yöneticisi',
  analyst: 'Veri Analisti',
  viewer: 'Kurumsal İzleyici',
};

const SBB_DIRECTORATES = [
  'Özel / Kişisel Panel (Birim Seçmeden)',
  'Genel Yönetim ve Üst Kurul',
  'Bilgi İşlem Dairesi Başkanlığı',
  'Mali Hizmetler Dairesi Başkanlığı',
  'Ulaşım Dairesi Başkanlığı',
  'Fen İşleri Dairesi Başkanlığı',
  'Yol Yapım Bakım ve Onarım Dairesi Başkanlığı',
  'Çevre Koruma ve Kontrol Dairesi Başkanlığı',
  'Park ve Bahçeler Dairesi Başkanlığı',
  'İmar ve Şehircilik Dairesi Başkanlığı',
  'İşletme ve İştirakler Dairesi Başkanlığı',
  'Strateji Geliştirme Dairesi Başkanlığı',
  'İnsan Kaynakları ve Eğitim Dairesi Başkanlığı',
  'Kültür ve Sosyal İşler Dairesi Başkanlığı',
  'Sosyal Hizmetler Dairesi Başkanlığı',
  'Tarımsal Hizmetler Dairesi Başkanlığı',
  'Zabıta Dairesi Başkanlığı',
  'İtfaiye Dairesi Başkanlığı',
];

export default function SidebarLayout({ children }) {
  const { user, logout } = useAuth();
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

  // Yeni Panel Oluşturma Modal State
  const [selectedDept, setSelectedDept] = useState(SBB_DIRECTORATES[0]);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  if (!user) return <Navigate to="/login" replace />;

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
    setSelectedDept(SBB_DIRECTORATES[0]);
    setNewTitle('');
    setNewDesc('');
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
      const descParts = [];
      if (selectedDept !== SBB_DIRECTORATES[0]) descParts.push(selectedDept);
      if (newDesc.trim()) descParts.push(newDesc.trim());

      const created = await createDashboard({
        title: newTitle.trim(),
        description: descParts.join(' • '),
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
    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
      collapsed ? 'justify-center px-2' : ''
    } ${
      isActive
        ? 'bg-[#0066B2] text-white shadow-sm ring-1 ring-white/15'
        : 'text-slate-300 hover:bg-white/10 hover:text-white'
    }`;

  const SidebarContent = (
    <div className="h-full flex flex-col bg-[#0B2E59] text-white select-none">
      {/* Üst kurumsal şerit */}
      <div className="h-1 w-full bg-gradient-to-r from-[#0066B2] via-[#38BDF8] to-[#C8102E] shrink-0" />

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
              <p className="text-[10px] text-sky-200/80 truncate">
                VARS • Veri Analitiği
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
            <button
              type="button"
              onClick={openCreateModal}
              title="Yeni Dashboard Oluştur"
              className={`flex items-center gap-1 rounded-md bg-white/10 hover:bg-[#0066B2] text-sky-100 hover:text-white transition ${
                collapsed ? 'p-2' : 'px-2 py-1 text-[11px] font-semibold'
              }`}
            >
              <Plus size={14} />
              {!collapsed && <span>Yeni</span>}
            </button>
          </div>

          {!collapsed && dashboards.length > 5 && (
            <div className="relative mb-2">
              <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                value={boardSearch}
                onChange={(e) => setBoardSearch(e.target.value)}
                placeholder="Panel ara..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#071F3D] border border-white/10 rounded-lg text-white placeholder-slate-400 focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
          )}

          <nav className="space-y-1">
            {filteredBoards.length === 0 ? (
              !collapsed && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="w-full px-3 py-3 rounded-lg border border-dashed border-white/20 text-xs text-sky-200 hover:bg-white/5 transition text-center"
                >
                  + İlk Panelini Oluştur
                </button>
              )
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
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-sm transition-all ${
                      collapsed ? 'justify-center px-2' : 'justify-between'
                    } ${
                      active
                        ? 'bg-[#0066B2] text-white font-semibold shadow-sm ring-1 ring-white/20'
                        : 'text-slate-200/90 hover:bg-white/10 hover:text-white font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <LayoutDashboard size={16} className="shrink-0" />
                      {!collapsed && <span className="truncate">{board.title}</span>}
                    </span>
                    {!collapsed && (
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 font-semibold ${
                          active ? 'bg-white/20 text-white' : 'bg-white/10 text-sky-200'
                        }`}
                      >
                        {board.widget_count ?? 0}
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
            {(user.role === 'admin' || user.role === 'analyst') && (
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
          </nav>
        </div>
      </div>

      {/* Alt Kullanıcı Kartı ve Çıkış */}
      <div className="p-3 border-t border-white/10 bg-[#071F3D]/80 shrink-0">
        {!collapsed ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#0066B2]/40 border border-sky-400/30 flex items-center justify-center shrink-0">
                <ShieldCheck size={16} className="text-[#48CAE4]" />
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
        ) : (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={logout}
              title={`${user.full_name} — Güvenli Çıkış`}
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
        {/* Mobil Üst Çubuk */}
        <header className="lg:hidden sticky top-0 z-20 bg-[#0B2E59] text-white px-4 py-3 flex items-center justify-between shadow">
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
          <button
            type="button"
            onClick={openCreateModal}
            className="px-2.5 py-1.5 rounded-lg bg-[#0066B2] text-xs font-semibold flex items-center gap-1"
          >
            <Plus size={14} /> Yeni Panel
          </button>
        </header>

        <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 py-5">
          {children}
        </main>

        <footer className="bg-white border-t border-slate-200 py-3 px-6 text-xs text-slate-500">
          <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>
              © {new Date().getFullYear()} <strong>Samsun Büyükşehir Belediyesi</strong> — Bilgi İşlem Dairesi Başkanlığı
            </span>
            <span className="text-slate-400">VARS • Veri Analitiği ve Raporlama Sistemi</span>
          </div>
        </footer>
      </div>

      {/* YENİ DASHBOARD OLUŞTURMA MODALI */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <LayoutGrid size={18} className="text-sky-300" />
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
                  İlgili Birim (Opsiyonel)
                </label>
                <div className="relative">
                  <Building2 size={15} className="absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
                  <select
                    value={selectedDept}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedDept(val);
                      if (!newTitle.trim() && val !== SBB_DIRECTORATES[0]) {
                        setNewTitle(`${val.replace(' Dairesi Başkanlığı', '')} Paneli`);
                      }
                    }}
                    className="w-full pl-9 pr-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                  >
                    {SBB_DIRECTORATES.map((d) => (
                      <option key={d} value={d}>
                        {d}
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