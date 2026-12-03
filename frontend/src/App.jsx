import { BrowserRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { BarChart3, Database, LayoutDashboard, LogOut, PlusCircle } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import ReportBuilder from './pages/ReportBuilder';
import DataSources from './pages/DataSources';

function ProtectedLayout({ children }) {
  const { user, logout } = useAuth();
  if (!user) return <Navigate to="/login" replace />;

  const navClass = ({ isActive }) =>
    `flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition ${
      isActive ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
    }`;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2 font-bold text-lg">
              <BarChart3 className="text-blue-400" />
              <span>Mini-BI</span>
            </div>

            <nav className="flex items-center gap-2">
              <NavLink to="/" end className={navClass}>
                <LayoutDashboard size={16} /> Dashboard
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

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <div className="text-xs font-semibold">{user.full_name}</div>
              <div className="text-[11px] uppercase text-blue-400 font-bold">{user.role}</div>
            </div>
            <button
              onClick={logout}
              className="p-2 bg-slate-800 hover:bg-red-600 rounded-lg text-slate-300 hover:text-white transition"
              title="Çıkış Yap"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6">{children}</main>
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