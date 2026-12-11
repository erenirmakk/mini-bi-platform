import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Save,
  Send,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import DepartmentScopeSelect from '../DepartmentScopeSelect';
import { PUBLISH_STATUS_META } from './constants';

export default function BuilderTopBar({
  reportName,
  onReportNameChange,
  suggestedTitle,
  description,
  onDescriptionChange,
  departmentId,
  onDepartmentIdChange,
  reportStatus,
  onReportStatusChange,
  targetDashboardId,
  onTargetDashboardIdChange,
  dashboards,
  editingReportId,
  returnDashboardId,
  onReturnToDashboard,
  onResetToNew,
  mode,
  onModeChange,
  hasAdvancedFeatures,
  hasUnsavedChanges,
  saving,
  saveStatus,
  onClearSaveStatus,
  onSaveReport,
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const statusMeta = PUBLISH_STATUS_META[reportStatus] || PUBLISH_STATUS_META.draft;

  return (
    <div className="sticky top-0 z-30 bg-white/95 backdrop-blur rounded-xl border border-slate-200 border-l-4 border-l-[#0B2E59] shadow-sm">
      {/* Ana İşlem Satırı */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        {/* Sol: Geri + Rapor Adı + Durum Rozetleri */}
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          {returnDashboardId && (
            <button
              type="button"
              onClick={onReturnToDashboard}
              title="Panele geri dön"
              className="p-2 rounded-lg bg-slate-100 hover:bg-[#0B2E59] text-slate-700 hover:text-white transition shrink-0"
            >
              <ArrowLeft size={15} />
            </button>
          )}

          <div className="flex-1 min-w-[200px] max-w-md">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={reportName}
                onChange={(e) => onReportNameChange(e.target.value)}
                placeholder={suggestedTitle || 'Rapor başlığı girin...'}
                aria-label="Rapor başlığı"
                className="w-full px-2.5 py-1.5 text-sm font-bold text-[#0B2E59] bg-[#F8FAFC] hover:bg-white focus:bg-white border border-slate-200 focus:border-[#0066B2] focus:ring-2 focus:ring-[#0066B2]/20 rounded-lg outline-none transition"
              />
              {suggestedTitle && reportName !== suggestedTitle && (
                <button
                  type="button"
                  onClick={() => onReportNameChange(suggestedTitle)}
                  title={`Önerilen başlığı uygula: "${suggestedTitle}"`}
                  className="p-1.5 rounded-lg bg-sky-50 hover:bg-[#0066B2] text-[#0066B2] hover:text-white border border-sky-200 transition shrink-0"
                >
                  <Wand2 size={14} />
                </button>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span
                className={`inline-flex items-center px-2 py-0.2 rounded-full border font-semibold ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>

              {editingReportId && (
                <span className="px-2 py-0.2 rounded-full bg-orange-50 text-[#C2410C] border border-orange-200 font-semibold">
                  Düzenleniyor #{editingReportId}
                </span>
              )}

              {hasUnsavedChanges ? (
                <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#F37021]" />
                  Kaydedilmemiş değişiklikler
                </span>
              ) : (
                <span className="text-slate-400">Tüm değişiklikler güncel</span>
              )}
            </div>
          </div>
        </div>

        {/* Orta: Basit / Gelişmiş Mod Anahtarı */}
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Rapor tasarım modu"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold"
          >
            <button
              type="button"
              onClick={() => onModeChange('simple')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition ${
                mode === 'simple'
                  ? 'bg-[#0B2E59] text-white shadow-xs'
                  : 'text-slate-600 hover:text-[#0B2E59]'
              }`}
            >
              <Sparkles size={13} className={mode === 'simple' ? 'text-[#FFB380]' : ''} />
              <span>Basit Mod</span>
            </button>
            <button
              type="button"
              onClick={() => onModeChange('advanced')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition ${
                mode === 'advanced'
                  ? 'bg-[#0B2E59] text-white shadow-xs'
                  : 'text-slate-600 hover:text-[#0B2E59]'
              }`}
            >
              <SlidersHorizontal
                size={13}
                className={mode === 'advanced' ? 'text-[#FFB380]' : ''}
              />
              <span>Gelişmiş Mod</span>
              {mode === 'simple' && hasAdvancedFeatures && (
                <span
                  title="Bu raporda aktif gelişmiş ayarlar (Tablo Birleştirme, Formül veya Seri) bulunuyor"
                  className="w-2 h-2 rounded-full bg-[#F37021]"
                />
              )}
            </button>
          </div>
        </div>

        {/* Sağ: Kayıt Ayarları ve Kaydet / Yayınla Butonları */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDetailsOpen((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition ${
              detailsOpen
                ? 'bg-sky-50 text-[#0B2E59] border-[#0066B2]'
                : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:border-[#0066B2]'
            }`}
          >
            <Settings2 size={13} />
            <span>Kayıt Ayarları</span>
            {detailsOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>

          {editingReportId && (
            <button
              type="button"
              onClick={onResetToNew}
              title="Düzenlemeden çık ve yeni rapor başlat"
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center gap-1 transition"
            >
              <RotateCcw size={13} />
              <span>Yeni</span>
            </button>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => onSaveReport(false, 'draft')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-[#0B2E59] border border-[#0B2E59]/30 flex items-center gap-1.5 transition disabled:opacity-50"
          >
            <Save size={13} />
            <span>{saving ? 'Kaydediliyor...' : 'Taslak Kaydet'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => onSaveReport(false, 'published')}
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0B2E59] hover:bg-[#0066B2] text-white flex items-center gap-1.5 shadow-xs transition disabled:opacity-50"
          >
            <Send size={13} />
            <span>{editingReportId ? 'Güncelle ve Yayınla' : 'Yayınla'}</span>
          </button>

          {editingReportId && returnDashboardId && (
            <button
              type="button"
              disabled={saving}
              onClick={() => onSaveReport(true, reportStatus)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F37021] hover:bg-[#d95f16] text-white flex items-center gap-1.5 shadow-xs transition disabled:opacity-50"
            >
              <CheckCircle2 size={13} />
              <span>Kaydet ve Dön</span>
            </button>
          )}
        </div>
      </div>

      {/* Açılır Kayıt Detayları Paneli (Birim Kapsamı, Açıklama, Panel, Durum) */}
      {detailsOpen && (
        <div className="px-4 py-3.5 bg-slate-50 border-t border-slate-200 rounded-b-xl grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          <DepartmentScopeSelect
            value={departmentId}
            onChange={onDepartmentIdChange}
            label="Birim Kapsamı (Erişim Yetkisi)"
          />

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Panele Ekle (İsteğe Bağlı)
            </label>
            <select
              value={targetDashboardId}
              onChange={(e) => onTargetDashboardIdChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-[#0066B2] focus:outline-none"
            >
              <option value="">
                {editingReportId
                  ? 'Panel yerleşimini değiştirme'
                  : 'Panele eklemeden kaydet'}
              </option>
              {dashboards.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Yayın Durumu
            </label>
            <select
              value={reportStatus}
              onChange={(e) => onReportStatusChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-[#0066B2] focus:outline-none"
            >
              <option value="draft">Taslak (Sadece Analist ve Yöneticiler)</option>
              <option value="published">Yayında (İzleyiciler de Görür)</option>
              <option value="archived">Arşiv (Gizli / Arşivlenmiş)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Açıklama
            </label>
            <input
              type="text"
              placeholder="Raporun kapsamı ve güncelleme sıklığı..."
              value={description}
              onChange={(e) => onDescriptionChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-[#0066B2] focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Kayıt Başarı / Hata Bildirim Bandı */}
      {saveStatus?.text && (
        <div
          className={`px-4 py-2 text-xs font-medium flex items-center justify-between gap-2 border-t ${
            saveStatus.type === 'error'
              ? 'bg-red-50 text-[#C8102E] border-red-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {saveStatus.type === 'error' ? (
              <AlertCircle size={14} className="shrink-0" />
            ) : (
              <CheckCircle2 size={14} className="shrink-0" />
            )}
            <span>{saveStatus.text}</span>
          </div>
          <button
            type="button"
            onClick={onClearSaveStatus}
            className="opacity-70 hover:opacity-100 p-0.5"
            aria-label="Bildirimi kapat"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}