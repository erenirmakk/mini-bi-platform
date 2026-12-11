import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  FileSpreadsheet,
  GripVertical,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import ChartRenderer from '../ChartRenderer';
import {
  DATE_GRANULARITY_OPTIONS,
  TYPE_META,
  formatFilterSummary,
  formatIdentifier,
  getTableDisplayName,
} from './constants';

export default function PreviewStage({
  reportName,
  suggestedTitle,
  currentTable,
  chartType,
  joinsCount,
  filters,
  getColumnMetaByRef,
  onRemoveFilter,
  smartChartHint,
  onSelectChartType,
  schemaWarning,
  previewData,
  previewLoading,
  previewError,
  lastUpdatedAt,
  isStale,
  onRefreshPreview,
  rawPreview,
  rawPreviewLoading,
  rawPreviewError,
  getFieldRoles,
  onFieldDragStart,
  onFieldDragEnd,
  onQuickAddField,
  activeDropZone,
  onCanvasDragOver,
  onCanvasDragLeave,
  onCanvasDrop,
}) {
  const [showRawData, setShowRawData] = useState(false);

  const rowCount = previewData?.rows?.length || 0;
  const dataPointLabel =
    chartType === 'kpi'
      ? 'Özet Gösterge'
      : previewData?.date_granularity
      ? `${rowCount} Dönem`
      : `${rowCount} Veri Noktası`;

  const isErrorStale = Boolean(isStale && previewError);
  const isUpdatingStale = Boolean(isStale && previewLoading && !previewError);

  return (
    <section className="flex-1 min-w-0 w-full space-y-4">
      {/* Sürekli Görünür Grafik Sahnesi */}
      <div
        onDragOver={onCanvasDragOver}
        onDragLeave={onCanvasDragLeave}
        onDrop={onCanvasDrop}
        className={`bg-white p-4 sm:p-5 rounded-xl border-2 transition shadow-sm ${
          activeDropZone === 'canvas'
            ? 'border-[#F37021] bg-orange-50/20 ring-4 ring-[#F37021]/15'
            : 'border-slate-200 border-t-2 border-t-[#0066B2]'
        }`}
      >
        {/* Başlık ve Durum Çubuğu */}
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3 mb-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Eye size={15} className="text-[#0066B2] shrink-0" />
              <h3 className="font-bold text-sm sm:text-base text-[#0B2E59] truncate">
                {reportName.trim() || suggestedTitle || 'Canlı Rapor Önizlemesi'}
              </h3>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              {currentTable && (
                <span className="font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                  Tablo: {getTableDisplayName(currentTable)}
                </span>
              )}
              {joinsCount > 0 && (
                <span className="font-bold px-2 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200">
                  +{joinsCount} Bağlı Tablo
                </span>
              )}
              {previewData?.date_granularity && (
                <span className="font-semibold px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                  {
                    DATE_GRANULARITY_OPTIONS.find(
                      (g) => g.value === previewData.date_granularity
                    )?.titleLabel
                  }
                </span>
              )}
              {previewData?.series?.length > 1 && (
                <span className="font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {previewData.series.length} Seri
                </span>
              )}
              {previewData && (
                <span
                  title="Grafikte çizilen gruplanmış veri noktası sayısı"
                  className="font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600"
                >
                  {dataPointLabel}
                </span>
              )}
            </div>
          </div>

          {/* Canlı Durum + Son Güncelleme + Yenile */}
          <div className="flex items-center gap-1.5 text-[11px] shrink-0">
            {previewLoading ? (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-50 text-[#0066B2] border border-sky-200 font-semibold">
                <Loader2 size={12} className="animate-spin" />
                {isUpdatingStale ? 'Güncelleniyor' : 'Hesaplanıyor'}
              </span>
            ) : previewData && !isStale ? (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                {previewData.cached ? 'Önbellek' : 'Canlı'}
              </span>
            ) : isErrorStale ? (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                <AlertTriangle size={11} /> Güncel Değil
              </span>
            ) : null}

            {lastUpdatedAt && (
              <span
                title="Önizlemenin son güncellenme saati"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-50 text-slate-500 border border-slate-200 font-medium"
              >
                <Clock size={11} />
                {lastUpdatedAt}
              </span>
            )}

            <button
              type="button"
              onClick={() => onRefreshPreview(true)}
              disabled={previewLoading}
              title="Önizlemeyi önbelleği atlayarak yeniden çalıştır"
              className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-[#0B2E59] transition disabled:opacity-40"
            >
              <RefreshCw
                size={12}
                className={previewLoading ? 'animate-spin' : ''}
              />
            </button>
          </div>
        </div>

        {/* Aktif Filtre Özeti */}
        {filters.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {filters.map((f, idx) => {
              const colType =
                getColumnMetaByRef(f.column)?.normalized_type || 'text';
              return (
                <span
                  key={`stage-filter-${idx}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 text-[#C2410C] border border-orange-200 text-[11px] font-semibold"
                >
                  <span>{formatFilterSummary(f, colType)}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveFilter(idx)}
                    aria-label="Filtreyi kaldır"
                    className="hover:text-[#0B2E59]"
                  >
                    <X size={11} />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {/* Akıllı Grafik Önerisi */}
        {smartChartHint && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-gradient-to-r from-sky-50 to-orange-50/70 border border-sky-200/80 text-xs">
            <div className="flex items-center gap-2 text-[#0B2E59] font-medium">
              <Sparkles size={14} className="text-[#F37021] shrink-0" />
              <span>{smartChartHint.text}</span>
            </div>
            <button
              type="button"
              onClick={() => onSelectChartType(smartChartHint.targetType)}
              className="px-2.5 py-1 rounded-md bg-[#0B2E59] hover:bg-[#0066B2] text-white text-[11px] font-semibold transition"
            >
              Uygula
            </button>
          </div>
        )}

        {/* Sürükle-Bırak İpucu */}
        {activeDropZone === 'canvas' && (
          <div className="mb-3 p-2.5 rounded-lg bg-orange-50 border border-dashed border-[#F37021] text-center text-xs font-bold text-[#C2410C]">
            Bırakın: Sayısal sütunlar Ölçü (Y), metin veya tarih sütunları Kategori (X) olur
          </div>
        )}

        {/* Şema Uyarısı */}
        {schemaWarning && (
          <div className="mb-3 p-3 bg-amber-50 text-amber-900 rounded-lg text-xs font-medium border border-amber-200 flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-600" />
            <span>{schemaWarning}</span>
          </div>
        )}

        {/* Sorgu Hatası ve Eski Veri Ayrımı */}
        {previewError && (
          <div className="mb-3 p-3 bg-red-50 text-[#C8102E] rounded-lg text-xs font-medium border border-red-200 space-y-1">
            <div className="flex items-center gap-2 font-bold">
              <AlertCircle size={15} className="shrink-0" />
              <span>Son sorgu çalıştırılamadı</span>
            </div>
            <p className="text-[11px]">{previewError}</p>
            {isErrorStale && (
              <div className="flex items-center gap-1.5 pt-1 text-[11px] text-amber-900 font-semibold">
                <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                <span>
                  Aşağıdaki grafik önceki başarılı sorguya aittir ve güncel değildir.
                </span>
              </div>
            )}
          </div>
        )}

        {/* Grafik Alanı */}
        <div className="relative min-h-[320px]">
          {isUpdatingStale && previewData && (
            <div className="absolute top-2 right-2 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0B2E59]/90 text-white text-[11px] font-semibold shadow-sm pointer-events-none">
              <Loader2 size={11} className="animate-spin text-[#FFB380]" />
              <span>Yeni ayarlar hesaplanıyor...</span>
            </div>
          )}

          <div
            className={`transition-opacity ${
              isErrorStale
                ? 'opacity-45 grayscale-[30%]'
                : isUpdatingStale
                ? 'opacity-60'
                : 'opacity-100'
            }`}
          >
            {previewData ? (
              <ChartRenderer chartType={chartType} data={previewData} />
            ) : !previewError ? (
              <div className="h-[320px] flex flex-col items-center justify-center text-center text-xs text-slate-400 gap-2">
                {previewLoading ? (
                  <>
                    <Loader2 size={20} className="animate-spin text-[#0066B2]" />
                    <span>Rapor önizlemesi hazırlanıyor...</span>
                  </>
                ) : (
                  <span>
                    Soldaki alanlardan bir <strong>Ölçü (Y)</strong> ve{' '}
                    <strong>Kategori (X)</strong> seçerek önizlemeyi başlatın.
                  </span>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Açılıp Kapanabilir Ham Veri Çekmecesi */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setShowRawData((prev) => !prev)}
          className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100/80 transition flex items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2 min-w-0">
            <FileSpreadsheet size={15} className="text-emerald-600 shrink-0" />
            <span className="text-xs font-bold text-[#0B2E59] truncate">
              Ham Veri Tablosu
              {currentTable ? `: ${getTableDisplayName(currentTable)}` : ''}
            </span>
            {rawPreview && (
              <span className="text-[11px] text-slate-500 shrink-0">
                ({rawPreview.rows?.length || 0} / {rawPreview.total_count} satır)
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0066B2] shrink-0">
            {showRawData ? (
              <>
                Gizle <ChevronUp size={14} />
              </>
            ) : (
              <>
                Göster <ChevronDown size={14} />
              </>
            )}
          </span>
        </button>

        {showRawData && (
          <div className="border-t border-slate-200">
            {rawPreviewLoading ? (
              <div className="p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                <Loader2 size={14} className="animate-spin" /> Önizleme verileri yükleniyor...
              </div>
            ) : rawPreviewError ? (
              <div className="p-3 m-3 bg-red-50 text-[#C8102E] rounded-lg text-xs font-medium border border-red-200 flex items-center gap-2">
                <AlertCircle size={15} /> {rawPreviewError}
              </div>
            ) : !rawPreview || !rawPreview.rows?.length ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Önizlenecek veri bulunamadı.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-64">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-slate-100/90 text-slate-700 sticky top-0 z-10 border-b border-slate-200">
                    <tr>
                      <th className="px-2.5 py-2 font-mono text-slate-400 w-9">#</th>
                      {rawPreview.columns.map((col) => {
                        const tMeta =
                          TYPE_META[col.normalized_type] || TYPE_META.text;
                        const TypeIcon = tMeta.icon;
                        const roles = getFieldRoles(
                          currentTable?.full_name,
                          col.name
                        );
                        return (
                          <th
                            key={col.name}
                            draggable
                            onDragStart={(e) =>
                              onFieldDragStart(e, currentTable, col)
                            }
                            onDragEnd={onFieldDragEnd}
                            onDoubleClick={() =>
                              onQuickAddField(currentTable, col)
                            }
                            title="Rapora eklemek için sürükleyin veya çift tıklayın"
                            className="px-3 py-2 font-bold whitespace-nowrap cursor-grab active:cursor-grabbing hover:bg-sky-100/70 transition border-r border-slate-200/70 select-none"
                          >
                            <div className="flex items-center gap-1.5">
                              <GripVertical
                                size={11}
                                className="text-slate-400 shrink-0"
                              />
                              <TypeIcon
                                size={11}
                                className="text-[#0066B2] shrink-0"
                              />
                              <span className="text-[#0B2E59]">
                                {formatIdentifier(col.name)}
                              </span>
                              {roles.map((r) => (
                                <span
                                  key={r.label}
                                  className={`text-[9px] font-extrabold px-1 rounded ${r.cls}`}
                                >
                                  {r.label}
                                </span>
                              ))}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rawPreview.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-sky-50/40">
                        <td className="px-2.5 py-1.5 font-mono text-slate-400">
                          {rIdx + 1}
                        </td>
                        {rawPreview.columns.map((col) => (
                          <td
                            key={col.name}
                            className="px-3 py-1.5 whitespace-nowrap max-w-[200px] truncate text-slate-700 border-r border-slate-100"
                          >
                            {row[col.name] === null ||
                            row[col.name] === undefined ? (
                              <span className="text-slate-300 italic">—</span>
                            ) : (
                              String(row[col.name])
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}