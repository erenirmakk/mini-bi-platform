import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  BellRing,
  Building2,
  CheckCheck,
  CheckCircle2,
  Clock,
  Info,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import DepartmentScopeSelect from '../components/DepartmentScopeSelect';

const CONDITION_OPTIONS = [
  { value: 'gt', label: 'Büyüktür (>)', symbol: '>' },
  { value: 'gte', label: 'Büyük veya Eşittir (≥)', symbol: '≥' },
  { value: 'lt', label: 'Küçüktür (<)', symbol: '<' },
  { value: 'lte', label: 'Küçük veya Eşittir (≤)', symbol: '≤' },
];

const SEVERITY_META = {
  critical: {
    label: 'Kritik',
    badge: 'bg-red-50 text-[#C8102E] border-red-200',
    icon: ShieldAlert,
    iconColor: 'text-[#C8102E]',
  },
  warning: {
    label: 'Uyarı',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: AlertTriangle,
    iconColor: 'text-[#F37021]',
  },
  info: {
    label: 'Bilgi',
    badge: 'bg-sky-50 text-[#0066B2] border-sky-200',
    icon: Info,
    iconColor: 'text-[#0066B2]',
  },
};

const COOLDOWN_OPTIONS = [
  { value: 0, label: 'Bekleme Yok (Her denetimde bildir)' },
  { value: 15, label: '15 Dakika' },
  { value: 60, label: '1 Saat' },
  { value: 360, label: '6 Saat' },
  { value: 1440, label: '24 Saat (Günde 1 Kez)' },
];

function formatNumberTR(val) {
  if (val === null || val === undefined) return '—';
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(val);
}

export default function Alerts() {
  const { user, getDepartmentName, getDepartmentPath } = useAuth();
  const navigate = useNavigate();
  const canManage = user?.role === 'admin' || user?.role === 'analyst';

  const [activeTab, setActiveTab] = useState('notifications');
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [onlyUnread, setOnlyUnread] = useState(false);

  const [rules, setRules] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });
  const [evaluatingId, setEvaluatingId] = useState(null);

  // Yeni Kural Formu
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [reportId, setReportId] = useState('');
  const [condition, setCondition] = useState('gt');
  const [threshold, setThreshold] = useState('');
  const [severity, setSeverity] = useState('warning');
  const [cooldownMinutes, setCooldownMinutes] = useState(60);
  const [departmentId, setDepartmentId] = useState(user?.department_id ?? null);
  const [savingRule, setSavingRule] = useState(false);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [notifRes, rulesRes, repRes] = await Promise.all([
        api.get('/api/alerts/notifications'),
        api.get('/api/alerts/rules'),
        api.get('/api/reports'),
      ]);
      setNotifications(notifRes.data?.items || []);
      setUnreadCount(notifRes.data?.unread_count ?? 0);
      setRules(Array.isArray(rulesRes.data) ? rulesRes.data : []);
      setReports(Array.isArray(repRes.data) ? repRes.data : []);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Alarm verileri yüklenemedi.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await api.post(`/api/alerts/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'Bildirim güncellenemedi.' });
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.post('/api/alerts/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
      setStatusMsg({ type: 'success', text: 'Tüm uyarılar incelendi olarak işaretlendi.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'İşlem tamamlanamadı.' });
    }
  };

  const handleCreateRule = async (e) => {
    e.preventDefault();
    if (!name.trim() || !reportId || threshold === '') return;

    setSavingRule(true);
    setStatusMsg({ type: '', text: '' });
    try {
      await api.post('/api/alerts/rules', {
        name: name.trim(),
        description: description.trim() || null,
        report_id: Number(reportId),
        condition,
        threshold: Number(threshold),
        severity,
        cooldown_minutes: Number(cooldownMinutes),
        is_active: true,
        department_id: departmentId,
      });
      setName('');
      setDescription('');
      setReportId('');
      setThreshold('');
      setStatusMsg({
        type: 'success',
        text: 'Alarm kuralı oluşturuldu ve ilk eşik denetimi tamamlandı.',
      });
      await fetchAll();
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Alarm kuralı oluşturulamadı.',
      });
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleActive = async (rule) => {
    try {
      await api.put(`/api/alerts/rules/${rule.id}`, { is_active: !rule.is_active });
      await fetchAll();
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'Kural durumu değiştirilemedi.' });
    }
  };

  const handleEvaluateNow = async (rule) => {
    setEvaluatingId(rule.id);
    try {
      const { data } = await api.post(`/api/alerts/rules/${rule.id}/evaluate`);
      setStatusMsg({
        type: data.triggered ? 'error' : 'success',
        text: `${rule.name}: ${data.message}`,
      });
      await fetchAll();
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Denetim çalıştırılamadı.',
      });
    } finally {
      setEvaluatingId(null);
    }
  };

  const handleDeleteRule = async (rule) => {
    if (!window.confirm(`"${rule.name}" alarm kuralını silmek istediğinize emin misiniz?`)) return;
    try {
      await api.delete(`/api/alerts/rules/${rule.id}`);
      setStatusMsg({ type: 'success', text: `"${rule.name}" alarm kuralı silindi.` });
      await fetchAll();
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'Alarm kuralı silinemedi.' });
    }
  };

  const visibleNotifications = onlyUnread
    ? notifications.filter((n) => !n.is_read)
    : notifications;

  const activeRulesCount = rules.filter((r) => r.is_active).length;
  const criticalUnreadCount = notifications.filter(
    (n) => !n.is_read && n.severity === 'critical'
  ).length;

  return (
    <div className="space-y-6">
      {/* Üst Başlık */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 border-l-4 border-l-[#F37021] shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-[#0B2E59] tracking-tight">
            Eşik Aşımı Alarm ve Uyarı Merkezi
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kritik KPI ve belediye hizmet göstergeleri için otomatik eşik kuralları tanımlayın ve birim uyarılarını takip edin.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchAll}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-xs font-semibold text-[#0B2E59] transition"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Yenile
        </button>
      </div>

      {/* Durum Mesajı */}
      {statusMsg.text && (
        <div
          className={`p-3.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 border ${
            statusMsg.type === 'error'
              ? 'bg-red-50 text-[#C8102E] border-red-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMsg.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{statusMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMsg({ type: '', text: '' })}
            className="text-slate-400 hover:text-slate-700"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Özet Kartları */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-slate-500">Okunmamış Uyarı</div>
            <div className="text-2xl font-extrabold text-[#0B2E59] mt-1">{unreadCount}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#F37021] flex items-center justify-center">
            <BellRing size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-slate-500">Açık Kritik Alarm</div>
            <div className="text-2xl font-extrabold text-[#C8102E] mt-1">{criticalUnreadCount}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-red-50 text-[#C8102E] flex items-center justify-center">
            <ShieldAlert size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-slate-500">Aktif İzleme Kuralı</div>
            <div className="text-2xl font-extrabold text-emerald-700 mt-1">
              {activeRulesCount} <span className="text-xs font-normal text-slate-400">/ {rules.length}</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <Bell size={20} />
          </div>
        </div>
      </div>

      {/* Sekme Geçişi */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('notifications')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${
              activeTab === 'notifications'
                ? 'bg-[#0B2E59] text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:border-[#0066B2]'
            }`}
          >
            <BellRing size={14} />
            <span>Gelen Uyarılar</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#F37021] text-white text-[10px]">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('rules')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${
              activeTab === 'rules'
                ? 'bg-[#0B2E59] text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:border-[#0066B2]'
            }`}
          >
            <AlertTriangle size={14} />
            <span>Alarm Kuralları ({rules.length})</span>
          </button>
        </div>

        {activeTab === 'notifications' && (
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer bg-white px-3 py-1.5 rounded-lg border border-slate-200">
              <input
                type="checkbox"
                checked={onlyUnread}
                onChange={(e) => setOnlyUnread(e.target.checked)}
                className="rounded text-[#0B2E59]"
              />
              Yalnızca Okunmamışlar
            </label>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold transition"
              >
                <CheckCheck size={14} /> Tümünü İncelendi İşaretle
              </button>
            )}
          </div>
        )}
      </div>

      {/* SEKME 1: GELEN UYARILAR */}
      {activeTab === 'notifications' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
          {visibleNotifications.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              {onlyUnread
                ? 'Okunmamış yeni alarm bildirimi bulunmuyor.'
                : 'Henüz tetiklenmiş alarm kaydı bulunmuyor.'}
            </div>
          ) : (
            visibleNotifications.map((n) => {
              const sev = SEVERITY_META[n.severity] || SEVERITY_META.warning;
              const SevIcon = sev.icon;
              return (
                <div
                  key={n.id}
                  className={`p-4 sm:p-5 flex flex-wrap items-start justify-between gap-4 transition ${
                    n.is_read ? 'bg-white opacity-75' : 'bg-orange-50/35'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className={`mt-0.5 p-2 rounded-lg border ${sev.badge} shrink-0`}>
                      <SevIcon size={17} className={sev.iconColor} />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-[#0B2E59]">{n.title}</span>
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${sev.badge}`}>
                          {sev.label}
                        </span>
                        {!n.is_read && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F37021] text-white">
                            YENİ
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          <Building2 size={11} className="text-[#F37021]" />
                          {getDepartmentName(n.department_id)}
                        </span>
                      </div>

                      <p className="text-xs text-slate-700 leading-relaxed">{n.message}</p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400 pt-0.5">
                        <span>
                          Ölçülen Değer: <strong className="text-slate-700">{formatNumberTR(n.metric_value)}</strong>
                        </span>
                        <span>
                          Eşik: <strong className="text-slate-700">{formatNumberTR(n.threshold)}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} />
                          {new Date(n.created_at).toLocaleString('tr-TR')}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => navigate('/')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2E59] transition"
                    >
                      Panele Git
                    </button>
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(n.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                      >
                        <CheckCircle2 size={13} /> İncelendi
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SEKME 2: ALARM KURALLARI */}
      {activeTab === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {canManage && (
            <form
              onSubmit={handleCreateRule}
              className="lg:col-span-5 bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Plus size={16} className="text-[#F37021]" />
                <h3 className="font-bold text-[#0B2E59] text-sm">Yeni Eşik Kuralı Tanımla</h3>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kural Adı *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Örn: ALO 153 Ortalama Çözüm Süresi SLA Aşımı"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  İzlenecek Rapor / KPI *
                </label>
                <select
                  required
                  value={reportId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setReportId(val);
                    const rep = reports.find((r) => r.id === Number(val));
                    if (rep) {
                      setDepartmentId(rep.department_id ?? user?.department_id ?? null);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-medium text-slate-700"
                >
                  <option value="">Rapor seçiniz...</option>
                  {reports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.chart_type.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Eşik Koşulu *
                  </label>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  >
                    {CONDITION_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Eşik Değeri *
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="Örn: 24"
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Önem Derecesi
                  </label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  >
                    <option value="info">Bilgi</option>
                    <option value="warning">Uyarı</option>
                    <option value="critical">Kritik</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tekrar Bekleme Süresi
                  </label>
                  <select
                    value={cooldownMinutes}
                    onChange={(e) => setCooldownMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  >
                    {COOLDOWN_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <DepartmentScopeSelect
                value={departmentId}
                onChange={setDepartmentId}
                label="Bildirim Alacak Birim Kapsamı"
              />

              <div className="flex justify-end pt-3 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-5 py-2 rounded-lg bg-[#0B2E59] hover:bg-[#0066B2] text-white text-xs font-semibold shadow-sm transition disabled:opacity-50"
                >
                  {savingRule ? 'Kaydediliyor...' : 'Kuralı Kaydet ve Denetle'}
                </button>
              </div>
            </form>
          )}

          <div className={`${canManage ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden`}>
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-[#0B2E59] text-sm">
                Tanımlı Alarm Kuralları ({rules.length})
              </h3>
            </div>

            {rules.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Henüz tanımlı alarm kuralı bulunmuyor.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {rules.map((r) => {
                  const sev = SEVERITY_META[r.severity] || SEVERITY_META.warning;
                  const condSym =
                    CONDITION_OPTIONS.find((c) => c.value === r.condition)?.symbol || r.condition;

                  return (
                    <div key={r.id} className="p-4 sm:p-5 flex flex-wrap items-start justify-between gap-3 hover:bg-slate-50/70">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-[#0B2E59]">{r.name}</span>
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${sev.badge}`}>
                            {sev.label}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                              r.is_active
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200'
                            }`}
                          >
                            {r.is_active ? 'Aktif' : 'Duraklatıldı'}
                          </span>
                          <span
                            title={getDepartmentPath(r.department_id)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600"
                          >
                            <Building2 size={11} className="text-[#F37021]" />
                            {getDepartmentName(r.department_id)}
                          </span>
                        </div>

                        <div className="text-xs text-slate-600">
                          Rapor: <strong>{r.report_name}</strong> • Koşul:{' '}
                          <span className="font-mono font-bold text-[#C8102E]">
                            {condSym} {formatNumberTR(r.threshold)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                          <span>
                            Son Ölçülen Değer:{' '}
                            <strong className="text-slate-700">{formatNumberTR(r.last_value)}</strong>
                          </span>
                          {r.last_evaluated_at && (
                            <span>
                              Son Denetim: {new Date(r.last_evaluated_at).toLocaleString('tr-TR')}
                            </span>
                          )}
                        </div>
                      </div>

                      {canManage && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={evaluatingId === r.id}
                            onClick={() => handleEvaluateNow(r)}
                            title="Şimdi Eşik Denetimi Yap"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-[#0066B2] border border-sky-200 text-xs font-semibold transition disabled:opacity-50"
                          >
                            <Play size={12} />
                            <span>{evaluatingId === r.id ? 'Denetleniyor...' : 'Denetle'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleRuleActive(r)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
                          >
                            {r.is_active ? 'Duraklat' : 'Aktifleştir'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteRule(r)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-[#C8102E] border border-red-200 text-xs font-semibold transition"
                          >
                            <Trash2 size={12} /> Sil
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}