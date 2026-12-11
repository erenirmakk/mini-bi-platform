import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Database,
  Eye,
  EyeOff,
  HelpCircle,
  LayoutDashboard,
  Lock,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import VarsLogo from '../components/VarsLogo';

const SHOW_DEMO_ACCOUNTS =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true';

export default function Login() {
  const [email, setEmail] = useState(SHOW_DEMO_ACCOUNTS ? 'admin@minibi.local' : '');
  const [password, setPassword] = useState(SHOW_DEMO_ACCOUNTS ? '12345678' : '');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showForgotNote, setShowForgotNote] = useState(false);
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
      setError(
        err.response?.data?.detail ||
          'Giriş yapılamadı. Kullanıcı adı veya şifrenizi kontrol edin.'
      );
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (roleEmail, rolePass) => {
    setEmail(roleEmail);
    setPassword(rolePass);
    setError('');
  };

  const features = [
    { icon: Database, text: 'Farklı veri kaynakları ve dış servislerle bağlantı' },
    { icon: BarChart3, text: 'Kod yazmadan esnek rapor tasarımı' },
    { icon: LayoutDashboard, text: 'Etkileşimli gösterge panelleri' },
    { icon: ShieldCheck, text: 'Birim bazlı yetkilendirme ve dışa aktarım' },
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F8FAFC]">
      {/* SOL PANEL: Kurumsal Mavi Tanıtım Alanı */}
      <div className="lg:w-[36%] xl:w-[34%] bg-gradient-to-b from-[#0E3A6D] via-[#0B2E59] to-[#071F3D] text-white p-8 sm:p-10 flex flex-col justify-between relative overflow-hidden">
        {/* Arka Plan Büyük Gölgeli Renkli SBB Logosu */}
        <img
          src="/sbb-logo.png"
          onError={(e) => {
            if (!e.currentTarget.dataset.fallback) {
              e.currentTarget.dataset.fallback = 'true';
              e.currentTarget.src = '/sbb-logo-white.png';
            } else {
              e.currentTarget.style.display = 'none';
            }
          }}
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute -right-12 top-1/2 -translate-y-1/2 w-96 h-96 object-contain opacity-[0.14]"
        />

        {/* Üst & Orta İçerik */}
        <div className="relative z-10 my-auto py-6">
          {/* İçinde Beyaz SBB Logosu Bulunan Yeni VARS Logosu */}
          <div className="flex justify-center mb-6">
            <VarsLogo />
          </div>

          {/* Ana Başlık ve Alt Açıklama */}
          <div className="text-center mb-8">
            <h1 className="text-2xl sm:text-[26px] font-bold leading-snug tracking-tight text-white">
              Veri Analitiği ve Raporlama Sistemi
            </h1>
            <p className="text-xs sm:text-sm text-sky-100/80 mt-2.5">
              Kurumsal veri süreçlerinizi tek noktadan, güvenle yönetin.
            </p>
          </div>

          {/* 4 Özellik Kartı */}
          <div className="space-y-3 max-w-sm mx-auto">
            {features.map((item, idx) => {
              const IconComponent = item.icon;
              return (
                <div
                  key={idx}
                  className="flex items-center gap-3.5 px-4 py-3 rounded-xl bg-white/[0.07] border border-white/10 backdrop-blur-sm text-sm text-slate-100"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#0077B6]/35 flex items-center justify-center shrink-0 text-[#7DD3FC]">
                    <IconComponent size={16} />
                  </div>
                  <span className="font-medium text-xs sm:text-[13px]">{item.text}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Sol Panel Alt Kurumsal Beyaz Logo */}
        <div className="relative z-10 pt-6 flex items-center">
          <img
            src="/sbb-logo-white.png"
            onError={(e) => {
              if (!e.currentTarget.dataset.fallback) {
                e.currentTarget.dataset.fallback = 'true';
                e.currentTarget.src = '/sbb-logo.png';
              } else {
                e.currentTarget.style.display = 'none';
              }
            }}
            alt="Samsun Büyükşehir Belediyesi"
            className="h-12 w-auto object-contain"
          />
        </div>
      </div>

      {/* SAĞ PANEL: Şifre ile Giriş Formu */}
      <div className="flex-1 flex flex-col justify-between bg-[#F8FAFC] px-6 sm:px-12 py-8">
        <div className="hidden lg:block" />

        <div className="w-full max-w-md mx-auto my-auto py-6">
          <div className="mb-7">
            <h2 className="text-2xl font-bold text-[#0B2E59]">Şifre ile Giriş</h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Kurumsal giriş bilgileriniz ile devam edin.
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-xs font-medium border border-red-200">
              {error}
            </div>
          )}

          {showForgotNote && (
            <div className="mb-4 p-3 rounded-lg bg-sky-50 text-[#0B2E59] text-xs border border-sky-200">
              Şifre sıfırlama işlemleri için <strong>Bilgi İşlem Dairesi Başkanlığı</strong> veya{' '}
              <strong>153 Çözüm Merkezi</strong> ile iletişime geçin.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kullanıcı Adı
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-3 text-slate-400" size={17} />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Kullanıcı adınız"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Şifre
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 text-slate-400" size={17} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Şifreniz"
                  className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 p-0.5"
                  title={showPassword ? 'Şifreyi Gizle' : 'Şifreyi Göster'}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs pt-0.5">
              <label className="flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-[#0066B2] focus:ring-[#0066B2]"
                />
                <span>Beni hatırla</span>
              </label>

              <button
                type="button"
                onClick={() => setShowForgotNote(!showForgotNote)}
                className="flex items-center gap-1 text-slate-500 hover:text-[#0066B2] font-medium transition"
              >
                <HelpCircle size={14} />
                <span>Şifremi bilmiyorum</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 mt-2 bg-[#0B2E59] hover:bg-[#0066B2] text-white text-sm font-semibold rounded-lg shadow-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              <span>{loading ? 'Giriş Yapılıyor...' : 'Giriş Yap'}</span>
              {!loading && <ArrowRight size={16} />}
            </button>
          </form>

          {/* Hızlı Rol Seçimi (Yalnızca Geliştirme Ortamında) */}
          {SHOW_DEMO_ACCOUNTS && (
            <div className="mt-7 pt-5 border-t border-slate-200/80">
              <p className="text-[11px] text-slate-400 mb-2 font-medium">
                Hızlı Rol Seçimi (Test Hesapları):
              </p>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => quickFill('admin@minibi.local', '12345678')}
                  className="py-1.5 px-2 bg-white border border-slate-200 rounded-md hover:border-[#0066B2] hover:text-[#0066B2] text-slate-600 font-medium transition"
                >
                  Yönetici
                </button>
                <button
                  type="button"
                  onClick={() => quickFill('analist@minibi.local', 'Analist123!')}
                  className="py-1.5 px-2 bg-white border border-slate-200 rounded-md hover:border-[#0066B2] hover:text-[#0066B2] text-slate-600 font-medium transition"
                >
                  Analist
                </button>
                <button
                  type="button"
                  onClick={() => quickFill('izleyici@minibi.local', 'Izleyici123!')}
                  className="py-1.5 px-2 bg-white border border-slate-200 rounded-md hover:border-[#0066B2] hover:text-[#0066B2] text-slate-600 font-medium transition"
                >
                  İzleyici
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sağ Panel Alt Kurumsal Footer */}
        <div className="w-full max-w-2xl mx-auto pt-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <img
                src="/sbb-logo.png"
                onError={(e) => {
                  if (!e.currentTarget.dataset.fallback) {
                    e.currentTarget.dataset.fallback = 'true';
                    e.currentTarget.src = '/sbb-logo-white.png';
                    e.currentTarget.className = 'h-10 w-auto object-contain filter brightness-0 opacity-85 shrink-0';
                  } else {
                    e.currentTarget.style.display = 'none';
                  }
                }}
                alt="Samsun Büyükşehir Belediyesi"
                className="h-10 w-auto object-contain shrink-0"
              />
              <div className="leading-tight">
                <div className="text-[9px] tracking-[0.2em] uppercase text-slate-500 font-medium">
                  SAMSUN
                </div>
                <div className="text-xs font-extrabold tracking-wide text-[#0B2E59]">
                  BÜYÜKŞEHİR
                </div>
                <div className="text-[9px] tracking-[0.2em] uppercase text-slate-500 font-medium">
                  BELEDİYESİ
                </div>
              </div>
            </div>

            <div className="text-right">
              <div className="text-[10px] text-slate-400 font-medium">Çözüm Merkezi</div>
              <div className="flex items-center justify-end gap-1 text-lg font-extrabold text-[#0B2E59] leading-none mt-0.5">
                <Phone size={15} className="text-[#0066B2]" />
                <span>153</span>
              </div>
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-200/70 flex flex-col sm:flex-row items-center justify-between gap-1 text-[11px] text-slate-400">
            <span>
              © {new Date().getFullYear()} <strong className="text-slate-500 font-semibold">Samsun Büyükşehir Belediyesi</strong> • Bilgi İşlem Dairesi Başkanlığı
            </span>
            <span>VARS Kurumsal Raporlama Altyapısı</span>
          </div>
        </div>
      </div>
    </div>
  );
}