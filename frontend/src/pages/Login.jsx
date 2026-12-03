import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const [email, setEmail] = useState('admin@minibi.local');
  const [password, setPassword] = useState('Admin123!');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.response?.data?.detail || 'Giriş başarısız. Bilgilerinizi kontrol ediniz.');
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (roleEmail, rolePass) => {
    setEmail(roleEmail);
    setPassword(rolePass);
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-gradient-to-br from-[#071F3D] via-[#0B2E59] to-[#005082]">
      {/* Kurumsal Üst Vurgu Şeridi */}
      <div className="h-1.5 w-full bg-gradient-to-r from-[#0B2E59] via-[#00B4D8] to-[#C8102E]" />

      <div className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
          {/* Kart Üst Kurumsal Başlık */}
          <div className="bg-[#F8FAFC] px-8 pt-8 pb-6 border-b border-slate-200 text-center">
            <div className="mx-auto w-20 h-20 rounded-full bg-white shadow-md border border-slate-200 p-1.5 flex items-center justify-center mb-4">
              <img
                src="/sbb-logo.png"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = '/sbb-logo.svg';
                }}
                alt="Samsun Büyükşehir Belediyesi"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0B2E59]/10 text-[#0B2E59] text-[11px] font-bold tracking-wide uppercase mb-2">
              <ShieldCheck size={13} className="text-[#0077B6]" /> Kurumsal Karar Destek Sistemi
            </div>
            <h1 className="text-2xl font-extrabold text-[#0B2E59] tracking-tight">SBB-VERİ</h1>
            <p className="text-xs text-slate-600 mt-1 font-medium">
              Samsun Büyükşehir Belediyesi
            </p>
            <p className="text-[11px] text-slate-500">
              Veri Analitiği ve Kurumsal Raporlama Portalı
            </p>
          </div>

          {/* Giriş Formu */}
          <div className="p-8">
            {error && (
              <div className="mb-4 p-3 rounded-lg bg-red-50 text-[#C8102E] text-xs font-medium border border-red-200">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                  Kurumsal E-posta
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 text-slate-400" size={18} />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ad.soyad@samsun.bel.tr"
                    className="w-full pl-10 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#0077B6] focus:border-[#0077B6] outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                  Parola
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 text-slate-400" size={18} />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-10 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#0077B6] focus:border-[#0077B6] outline-none transition"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 bg-[#0B2E59] hover:bg-[#0077B6] text-white text-sm font-semibold rounded-lg shadow-sm transition-colors disabled:opacity-50"
              >
                {loading ? 'Oturum Açılıyor...' : 'Sisteme Giriş Yap'}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-200">
              <p className="text-[11px] text-slate-500 mb-2.5 font-semibold uppercase tracking-wider">
                Yetki Profili Hızlı Giriş:
              </p>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => quickFill('admin@minibi.local', 'Admin123!')}
                  className="py-2 px-2 border border-slate-200 rounded-lg hover:bg-[#0B2E59] hover:text-white hover:border-[#0B2E59] text-center font-semibold text-[#0B2E59] transition"
                >
                  Yönetici
                </button>
                <button
                  type="button"
                  onClick={() => quickFill('analist@minibi.local', 'Analist123!')}
                  className="py-2 px-2 border border-slate-200 rounded-lg hover:bg-[#0077B6] hover:text-white hover:border-[#0077B6] text-center font-semibold text-[#0077B6] transition"
                >
                  Veri Analisti
                </button>
                <button
                  type="button"
                  onClick={() => quickFill('izleyici@minibi.local', 'Izleyici123!')}
                  className="py-2 px-2 border border-slate-200 rounded-lg hover:bg-slate-700 hover:text-white hover:border-slate-700 text-center font-semibold text-slate-600 transition"
                >
                  İzleyici
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Alt Bilgi */}
      <div className="text-center py-4 text-xs text-slate-300/80">
        Samsun Büyükşehir Belediyesi • Bilgi İşlem Dairesi Başkanlığı
      </div>
    </div>
  );
}
