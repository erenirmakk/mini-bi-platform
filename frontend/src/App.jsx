import { BrowserRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { Database, LayoutDashboard, LogOut, PlusCircle, ShieldCheck } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import ReportBuilder from './pages/ReportBuilder';
import DataSources from './pages/DataSources';

const ROLE_LABELS = {
  admin: 'Sistem Yöneticisi',
  analyst: 'Veri Analisti',
  viewer: 'Kurumsal İzleyici',
};

function ProtectedLayout({ children }) {
  const { user, logout } = useAuth();
  if (!user) return <Navigate to="/login" replace />;

  const navClass = ({ isActive }) =>
    `flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-all ${
      isActive
        ? 'bg-[#0077B6] text-white shadow-sm ring-1 ring-white/20'
        : 'text-slate-200 hover:bg-white/10 hover:text-white'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9]">
      {/* Kurumsal Üst Vurgu Şeridi */}
      <div className="h-1.5 w-full bg-gradient-to-r from-[#0B2E59] via-[#0077B6] to-[#C8102E]" />

      {/* Ana Kurumsal Başlık */}
      <header className="bg-[#0B2E59] text-white shadow-md border-b border-[#071F3D]">
        <div className="max-w-7xl mx-auto px-4 h-18 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            {/* Kurum Logosu ve Sistem Adı */}
            <div className="flex items-center gap-3">
              <img
                src="/sbb-logo.png"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = '/sbb-logo.svg';
                }}
                alt="SBB Logo"
                className="w-11 h-11 object-contain bg-white rounded-full p-0.5 shadow-sm"
              />
              <div className="border-l border-white/20 pl-3">
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-lg tracking-wide text-white">SBB-VERİ</span>
                  <span className="hidden md:inline-block text-[10px] uppercase tracking-wider bg-[#0077B6] text-white px-2 py-0.5 rounded font-semibold">
                    Kurumsal Portal
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-tight">
                  Samsun Büyükşehir Belediyesi • Veri Analitiği ve Raporlama Sistemi
                </p>
              </div>
            </div>

            {/* Navigasyon Menüsü */}
            <nav className="hidden lg:flex items-center gap-1.5 ml-2">
              <NavLink to="/" end className={navClass}>
                <LayoutDashboard size={16} /> Yönetim Paneli
              </NavLink>
              {(user.role === 'admin' || user.role === 'analyst') && (
                <NavLink to="/builder" className={navClass}>
                  <PlusCircle size={16} /> Rapor Tasarımcısı
                </NavLink>
              )}
              <NavLink to="/datasources" className={navClass}>
                <Database size={16} /> Veri Kaynakları
              </NavLink>
            </nav>
          </div>

          {/* Personel Bilgisi ve Çıkış */}
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2.5 bg-white/10 border border-white/15 px-3 py-1.5 rounded-lg">
              <ShieldCheck size={16} className="text-[#48CAE4]" />
              <div className="text-right">
                <div className="text-xs font-semibold text-white leading-tight">{user.full_name}</div>
                <div className="text-[10px] text-[#90E0EF] font-medium">
                  {ROLE_LABELS[user.role] || user.role}
                </div>
              </div>
            </div>

            <button
              onClick={logout}
              className="flex items-center gap-1.5 px-3 py-2 bg-white/10 hover:bg-[#C8102E] rounded-lg text-slate-200 hover:text-white text-xs font-medium transition"
              title="Güvenli Çıkış"
            >
              <LogOut size={15} />
              <span className="hidden md:inline">Çıkış</span>
            </button>
          </div>
        </div>

        {/* Mobil / Küçük Ekran Alt Menü */}
        <div className="flex lg:hidden items-center gap-1 px-4 py-2 bg-[#071F3D] border-t border-white/10 overflow-x-auto">
          <NavLink to="/" end className={navClass}>
            <LayoutDashboard size={15} /> Yönetim Paneli
          </NavLink>
          {(user.role === 'admin' || user.role === 'analyst') && (
            <NavLink to="/builder" className={navClass}>
              <PlusCircle size={15} /> Rapor Tasarımcısı
            </NavLink>
          )}
          <NavLink to="/datasources" className={navClass}>
            <Database size={15} /> Veri Kaynakları
          </NavLink>
        </div>
      </header>

      {/* İçerik Alanı */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6">{children}</main>

      {/* Kurumsal Alt Bilgi (Footer) */}
      <footer className="bg-white border-t border-slate-200 py-3.5 px-4 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            © {new Date().getFullYear()} <strong>Samsun Büyükşehir Belediyesi</strong> — Bilgi İşlem Dairesi Başkanlığı
          </span>
          <span className="text-slate-400">SBB-VERİ Karar Destek ve İş Zekâsı Altyapısı</span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<ProtectedLayout><Dashboard /></ProtectedLayout>} />
          <Route path="/builder" element={<ProtectedLayout><ReportBuilder /></ProtectedLayout>} />
          <Route path="/datasources" element={<ProtectedLayout><DataSources /></ProtectedLayout>} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
