import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line,
  PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, Legend
} from 'recharts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Expand,
  FileSpreadsheet,
  FileText,
  Loader2,
  Minus,
  MoreVertical,
  MousePointerClick,
  Table2,
  Target,
  TrendingUp
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import api from '../api/client';
import SamsunDistrictMap from './SamsunDistrictMap';

// SBB Kurumsal Grafik Renk Dizisi (Lacivert, Mavi, Turuncu, Turkuaz, Kırmızı, Zümrüt, İndigo, Amber)
const SBB_COLORS = ['#0B2E59', '#0066B2', '#F37021', '#00B4D8', '#C8102E', '#0D9488', '#6366F1', '#D97706'];

const MONTHS_SHORT_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const MONTHS_FULL_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

const GRANULARITY_LABELS_TR = {
  day: 'Günlük',
  week: 'Haftalık',
  month: 'Aylık',
  quarter: 'Çeyreklik',
  year: 'Yıllık',
};

const TURKISH_WORD_MAP = {
  id: 'Kayıt No',
  donem: 'Dönem',
  tarih: 'Tarih',
  tarihi: 'Tarihi',
  basvuru: 'Başvuru',
  ilce: 'İlçe',
  mahalle: 'Mahalle',
  mudurluk: 'Müdürlük',
  daire: 'Daire',
  baskanligi: 'Başkanlığı',
  tutar: 'Tutar',
  tutari: 'Tutarı',
  miktar: 'Miktar',
  adet: 'Adet',
  sayi: 'Sayı',
  sayisi: 'Sayısı',
  sure: 'Süre',
  suresi: 'Süresi',
  durum: 'Durum',
  durumu: 'Durumu',
  tur: 'Tür',
  turu: 'Türü',
  kategori: 'Kategori',
  konu: 'Konu',
  talep: 'Talep',
  sikayet: 'Şikayet',
  cozum: 'Çözüm',
  hat: 'Hat',
  yolcu: 'Yolcu',
  gelir: 'Gelir',
  gider: 'Gider',
  butce: 'Bütçe',
  harcanan: 'Harcanan',
  ayrilan: 'Ayrılan',
  alo153: 'ALO 153',
  baslik: 'Başlık',
  ozet: 'Özet',
  kaynak: 'Kaynak',
  site: 'Site',
  yayin: 'Yayın',
  eslesen: 'Eşleşen',
  kelime: 'Kelime',
  haber: 'Haber',
  linki: 'Bağlantısı',
};

const AGG_LABELS_TR = {
  SUM: 'Toplam',
  COUNT: 'Sayısı',
  AVG: 'Ortalama',
  MIN: 'En Düşük',
  MAX: 'En Yüksek',
};

export const formatFieldLabel = (raw) => {
  if (!raw) return '';
  let cleaned = String(raw).trim();
  if (cleaned.includes('.')) {
    const parts = cleaned.split('.');
    const tail = parts.slice(1).join('.').trim();
    if (tail) cleaned = tail;
  }
  const dunderMatch = cleaned.match(/^(?:base|j\d+)__(.+)$/i);
  if (dunderMatch && dunderMatch[1]?.trim()) {
    cleaned = dunderMatch[1].trim();
  }
  return cleaned
    .split('_')
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (TURKISH_WORD_MAP[lower]) return TURKISH_WORD_MAP[lower];
      return part.charAt(0).toLocaleUpperCase('tr-TR') + part.slice(1);
    })
    .join(' ');
};

export const formatMetricLabel = (raw) => {
  if (!raw) return 'Değer';
  const match = String(raw).match(/^(SUM|COUNT|AVG|MIN|MAX)\((.+)\)$/i);
  if (!match) return formatFieldLabel(raw);

  const agg = match[1].toUpperCase();
  const col = match[2].trim();
  if (agg === 'COUNT' && /(^id$|_id$|^no$|_no$)/i.test(col)) {
    return 'Kayıt Sayısı';
  }
  const colLabel = formatFieldLabel(col);
  if (agg === 'COUNT') return `${colLabel} Sayısı`;
  return `${AGG_LABELS_TR[agg] || agg} ${colLabel}`;
};

export const formatDimensionValue = (val, fullMonth = false) => {
  if (val === null || val === undefined) return '';
  const text = String(val).trim();

  // Günlük / ISO tarih (YYYY-MM-DD veya YYYY-MM-DDTHH:mm...)
  const ymdMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (ymdMatch) {
    const year = ymdMatch[1];
    const mIdx = Number(ymdMatch[2]) - 1;
    const day = Number(ymdMatch[3]);
    if (mIdx >= 0 && mIdx < 12) {
      return `${day} ${fullMonth ? MONTHS_FULL_TR[mIdx] : MONTHS_SHORT_TR[mIdx]} ${year}`;
    }
  }

  // Aylık (YYYY-MM)
  const ymMatch = text.match(/^(\d{4})-(\d{2})$/);
  if (ymMatch) {
    const year = ymMatch[1];
    const mIdx = Number(ymMatch[2]) - 1;
    if (mIdx >= 0 && mIdx < 12) {
      return `${fullMonth ? MONTHS_FULL_TR[mIdx] : MONTHS_SHORT_TR[mIdx]} ${year}`;
    }
  }

  // Haftalık (YYYY-W##)
  const ywMatch = text.match(/^(\d{4})-W(\d{2})$/i);
  if (ywMatch) {
    const year = ywMatch[1];
    const week = Number(ywMatch[2]);
    return fullMonth ? `${year} - ${week}. Hafta` : `${year} H${week}`;
  }

  // Çeyreklik (YYYY-Q#)
  const yqMatch = text.match(/^(\d{4})-Q([1-4])$/i);
  if (yqMatch) {
    const year = yqMatch[1];
    const quarter = yqMatch[2];
    return fullMonth ? `${year} ${quarter}. Çeyrek` : `${year} Ç${quarter}`;
  }

  return text;
};

const formatSeriesLabel = (s) => {
  if (!s) return '';
  if (s.is_dimension_series) return formatDimensionValue(s.label, true);
  return formatMetricLabel(s.label);
};

const formatXAxisTick = (val) => {
  const formatted = formatDimensionValue(val, false);
  return formatted.length > 16 ? `${formatted.slice(0, 15)}…` : formatted;
};

const formatYAxisTick = (val) => {
  if (typeof val !== 'number') return val;
  if (Math.abs(val) >= 1_000_000) {
    return `${(val / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn`;
  }
  if (Math.abs(val) >= 10_000) {
    return `${(val / 1_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} B`;
  }
  return val.toLocaleString('tr-TR');
};

const formatCompactNumber = (val) => {
  if (typeof val !== 'number' || Number.isNaN(val)) return '0';
  if (Math.abs(val) >= 1_000_000_000) {
    return `${(val / 1_000_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mr`;
  }
  if (Math.abs(val) >= 1_000_000) {
    return `${(val / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn`;
  }
  if (Math.abs(val) >= 100_000) {
    return `${(val / 1_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} B`;
  }
  return val.toLocaleString('tr-TR', { maximumFractionDigits: 1 });
};

const toPdfSafeText = (str) =>
  String(str ?? '')
    .replace(/Ğ/g, 'G').replace(/ğ/g, 'g')
    .replace(/Ü/g, 'U').replace(/ü/g, 'u')
    .replace(/Ş/g, 'S').replace(/ş/g, 's')
    .replace(/İ/g, 'I').replace(/ı/g, 'i')
    .replace(/Ö/g, 'O').replace(/ö/g, 'o')
    .replace(/Ç/g, 'C').replace(/ç/g, 'c');

const getSafeFileName = (name) =>
  (name || 'rapor')
    .replace(/[^\w\s-ğüşıöçĞÜŞİÖÇ]/gi, '')
    .trim() || 'rapor';

const formatTrNumber = (val) =>
  typeof val === 'number'
    ? val.toLocaleString('tr-TR', { maximumFractionDigits: 2 })
    : val ?? '0';

const isValueSelected = (val, activeFilterValue) =>
  activeFilterValue !== null &&
  activeFilterValue !== undefined &&
  val !== null &&
  val !== undefined &&
  String(val) === String(activeFilterValue);

const renderDonutPercentLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent }) => {
  if (!percent || percent < 0.06) return null;
  const RADIAN = Math.PI / 180;
  const radius = innerRadius + (outerRadius - innerRadius) * 0.54;
  const x = cx + radius * Math.cos(-midAngle * RADIAN);
  const y = cy + radius * Math.sin(-midAngle * RADIAN);

  return (
    <text
      x={x}
      y={y}
      fill="#ffffff"
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={11}
      fontWeight={700}
      className="pointer-events-none select-none"
    >
      {`%${Math.round(percent * 100)}`}
    </text>
  );
};

function SBBPieChart({
  rows,
  metricTitle,
  isInteractive,
  onDataPointClick,
  activeFilterValue = null,
  interactionHint = null,
}) {
  const [showAll, setShowAll] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const hasActiveFilter = activeFilterValue !== null && activeFilterValue !== undefined;

  const { items, total, canCollapse, rawCount } = useMemo(() => {
    const normalized = rows
      .map((r) => ({
        rawDimension: r.dimension_value,
        label: formatDimensionValue(r.dimension_value, true) || 'Belirtilmemiş',
        value: Number(r.metric_value ?? 0),
        isOther: false,
      }))
      .filter((d) => Number.isFinite(d.value) && d.value > 0)
      .sort((a, b) => b.value - a.value);

    const sum = normalized.reduce((acc, item) => acc + item.value, 0);
    const MAX_SLICES = 7;
    const hasMany = normalized.length > MAX_SLICES + 1;

    if (!hasMany || showAll) {
      return {
        items: normalized,
        total: sum,
        canCollapse: hasMany,
        rawCount: normalized.length,
      };
    }

    const top = normalized.slice(0, MAX_SLICES);
    const rest = normalized.slice(MAX_SLICES);
    const restSum = rest.reduce((acc, item) => acc + item.value, 0);

    return {
      items: [
        ...top,
        {
          rawDimension: null,
          label: `Diğer (${rest.length} kalem)`,
          value: restSum,
          isOther: true,
        },
      ],
      total: sum,
      canCollapse: true,
      rawCount: normalized.length,
    };
  }, [rows, showAll]);

  if (items.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-slate-400 text-sm">
        Pasta grafik için sıfırdan büyük değer bulunamadı.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 md:grid-cols-[minmax(220px,1fr)_minmax(210px,260px)] items-center gap-4">
        <div className="relative h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={items}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius="54%"
                outerRadius="86%"
                paddingAngle={items.length > 1 ? 2 : 0}
                stroke="#ffffff"
                strokeWidth={2}
                labelLine={false}
                label={renderDonutPercentLabel}
                onMouseEnter={(_, idx) => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={(entry) => {
                  if (!isInteractive || !entry || entry.isOther) return;
                  if (entry.rawDimension !== undefined && entry.rawDimension !== null) {
                    onDataPointClick(entry.rawDimension);
                  }
                }}
              >
                {items.map((entry, idx) => {
                  const selected = !entry.isOther && isValueSelected(entry.rawDimension, activeFilterValue);
                  const fill = selected
                    ? '#F37021'
                    : entry.isOther
                    ? '#94A3B8'
                    : SBB_COLORS[idx % SBB_COLORS.length];
                  const dimmed =
                    (hasActiveFilter && !selected) ||
                    (hoveredIdx !== null && hoveredIdx !== idx && !selected);
                  return (
                    <Cell
                      key={`slice-${idx}-${entry.label}`}
                      fill={fill}
                      fillOpacity={dimmed ? 0.3 : 1}
                      className={isInteractive && !entry.isOther ? 'cursor-pointer transition-opacity' : 'transition-opacity'}
                    />
                  );
                })}
              </Pie>
              <Tooltip
                contentStyle={{
                  borderRadius: '10px',
                  borderColor: '#E2E8F0',
                  boxShadow: '0 6px 18px rgba(15, 23, 42, 0.08)',
                  fontSize: '12px',
                }}
                formatter={(val, name) => {
                  const num = Number(val);
                  const pct = total > 0 ? ((num / total) * 100).toFixed(1) : '0.0';
                  return [`${formatTrNumber(num)} (%${pct})`, name];
                }}
              />
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Toplam
            </span>
            <span
              className="text-lg font-extrabold text-[#0B2E59] tabular-nums leading-tight mt-0.5"
              title={formatTrNumber(total)}
            >
              {formatCompactNumber(total)}
            </span>
            <span className="text-[10px] text-slate-400 truncate max-w-[110px] mt-0.5">
              {metricTitle}
            </span>
          </div>
        </div>

        <div className="flex flex-col max-h-72 border border-slate-100 rounded-xl bg-slate-50/50 overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-100 bg-white flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-slate-500">
              Dağılım ({rawCount})
            </span>
            {canCollapse && (
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="font-semibold text-[#0066B2] hover:text-[#F37021] transition"
              >
                {showAll ? 'Özetle (İlk 7)' : `Tümünü Göster (${rawCount})`}
              </button>
            )}
          </div>

          <div className="overflow-y-auto divide-y divide-slate-100/80 p-1.5 space-y-0.5">
            {items.map((item, idx) => {
              const pct = total > 0 ? (item.value / total) * 100 : 0;
              const selected = !item.isOther && isValueSelected(item.rawDimension, activeFilterValue);
              const color = selected
                ? '#F37021'
                : item.isOther
                ? '#94A3B8'
                : SBB_COLORS[idx % SBB_COLORS.length];
              const clickable = isInteractive && !item.isOther;
              const isHighlighted = hoveredIdx === idx;

              return (
                <div
                  key={`legend-${idx}-${item.label}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => {
                    if (clickable) onDataPointClick(item.rawDimension);
                  }}
                  className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs transition ${
                    selected
                      ? 'bg-orange-50 ring-1 ring-[#F37021]/50 shadow-sm'
                      : isHighlighted
                      ? 'bg-white shadow-sm'
                      : 'hover:bg-white/80'
                  } ${clickable ? 'cursor-pointer' : ''}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span
                      className={`truncate ${
                        selected
                          ? 'text-[#C2410C] font-bold'
                          : item.isOther
                          ? 'text-slate-500 italic'
                          : 'text-slate-700 font-medium'
                      }`}
                      title={item.label}
                    >
                      {item.label}
                    </span>
                  </div>

                  <div className="text-right shrink-0 tabular-nums leading-tight">
                    <span className="font-bold text-[#0B2E59]">%{pct.toFixed(1)}</span>
                    <span className="block text-[10px] text-slate-400">
                      {formatTrNumber(item.value)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {isInteractive && (
        <div className="flex items-center justify-end gap-1 text-[10px] text-slate-400">
          <MousePointerClick size={11} className="text-[#F37021]" />
          <span>{interactionHint || 'Alt kayıtları incelemek için dilime veya satıra tıklayın'}</span>
        </div>
      )}
    </div>
  );
}

export function ExportToolbar({
  reportId,
  reportName,
  data,
  dateFrom,
  dateTo,
  crossFilters = [],
  onExpand,
  canToggleTable = false,
  isTableView = false,
  onToggleTable,
  variant = 'menu',
}) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const rows = data?.rows || [];
  const hasData = rows.length > 0;

  const cleanCrossFilters = useMemo(() => {
    const sourceList = Array.isArray(crossFilters) ? crossFilters : [];
    return sourceList
      .filter((cf) => cf && cf.column && cf.value !== undefined && cf.value !== null && String(cf.value).trim() !== '')
      .map((cf) => ({ column: cf.column, value: cf.value }));
  }, [crossFilters]);

  const handleExportExcel = async () => {
    if (!reportId || !hasData || exporting) return;
    setExporting('xlsx');
    try {
      const params = new URLSearchParams({ format: 'xlsx' });
      if (dateFrom) params.append('global_date_from', dateFrom);
      if (dateTo) params.append('global_date_to', dateTo);
      if (cleanCrossFilters.length > 0) {
        params.append('cross_filters', JSON.stringify(cleanCrossFilters));
      }

      const res = await api.get(`/api/reports/${reportId}/export?${params.toString()}`, {
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${getSafeFileName(reportName)}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setOpen(false);
    } catch (err) {
      console.error('Excel dışa aktarma hatası:', err);
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = () => {
    if (!hasData || exporting) return;
    setExporting('pdf');
    try {
      const seriesList =
        Array.isArray(data?.series) && data.series.length > 0 ? data.series : null;
      const isWide = Boolean(seriesList && seriesList.length > 3);
      const doc = new jsPDF({ orientation: isWide ? 'landscape' : 'portrait' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const nowStr = new Date().toLocaleString('tr-TR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      const title = toPdfSafeText(reportName || 'Kurumsal Rapor');
      const hasDim = rows[0]?.dimension_value !== undefined;

      // Kurumsal Üst Bant
      doc.setFillColor(11, 46, 89);
      doc.rect(0, 0, pageWidth, 22, 'F');
      doc.setFillColor(243, 112, 33);
      doc.rect(0, 22, pageWidth, 1.2, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFontSize(13);
      doc.text(title, 14, 14);

      // Meta Satırları (Tarih, Dönem, Aktif Çapraz Filtreler)
      doc.setTextColor(71, 85, 105);
      doc.setFontSize(9);

      const metaParts = [];
      if (dateFrom || dateTo) {
        metaParts.push(`Tarih Araligi: ${dateFrom || '...'} - ${dateTo || '...'}`);
      } else {
        metaParts.push(`Rapor Tarihi: ${nowStr}`);
      }
      if (data?.date_granularity && GRANULARITY_LABELS_TR[data.date_granularity]) {
        metaParts.push(`Donem: ${GRANULARITY_LABELS_TR[data.date_granularity]}`);
      }
      doc.text(toPdfSafeText(metaParts.join('  |  ')), 14, 30);

      let tableStartY = 36;
      const appliedFilters =
        Array.isArray(data?.applied_cross_filters) && data.applied_cross_filters.length > 0
          ? data.applied_cross_filters
          : cleanCrossFilters;

      if (appliedFilters.length > 0) {
        const filterSummary = appliedFilters
          .map((cf) => `${formatFieldLabel(cf.column)}: ${formatDimensionValue(cf.value, true)}`)
          .join(' | ');
        doc.setFontSize(8.5);
        doc.setTextColor(194, 65, 12);
        const filterLines = doc.splitTextToSize(
          toPdfSafeText(`Uygulanan Filtreler: ${filterSummary}`),
          pageWidth - 28
        );
        doc.text(filterLines, 14, 36);
        tableStartY = 36 + filterLines.length * 4.5 + 3;
      }

      const dimTitle = formatFieldLabel(data.dimension_label) || 'Kategori';
      const metricTitle = formatMetricLabel(data.metric_label);

      let head;
      let body;

      if (seriesList) {
        const seriesHeaders = seriesList.map((s) => toPdfSafeText(formatSeriesLabel(s)));
        head = hasDim ? [[toPdfSafeText(dimTitle), ...seriesHeaders]] : [seriesHeaders];
        body = rows.map((r) => {
          const vals = seriesList.map((s) => {
            const v = r[s.key];
            return typeof v === 'number'
              ? v.toLocaleString('tr-TR', { maximumFractionDigits: 2 })
              : toPdfSafeText(v ?? '0');
          });
          return hasDim
            ? [toPdfSafeText(formatDimensionValue(r.dimension_value, true)), ...vals]
            : vals;
        });
      } else {
        head = hasDim
          ? [[toPdfSafeText(dimTitle), toPdfSafeText(metricTitle)]]
          : [[toPdfSafeText(metricTitle)]];

        body = rows.map((r) => {
          const formattedVal =
            typeof r.metric_value === 'number'
              ? r.metric_value.toLocaleString('tr-TR', { maximumFractionDigits: 2 })
              : toPdfSafeText(r.metric_value);
          return hasDim
            ? [toPdfSafeText(formatDimensionValue(r.dimension_value, true)), formattedVal]
            : [formattedVal];
        });
      }

      autoTable(doc, {
        startY: tableStartY,
        margin: { bottom: 18 },
        head,
        body,
        theme: 'grid',
        headStyles: { fillColor: [11, 46, 89], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        styles: { fontSize: isWide ? 8 : 9, cellPadding: 3 },
      });

      // Kurumsal Altbilgi ve Sayfa Numaraları
      const totalPages = doc.internal.getNumberOfPages();
      for (let i = 1; i <= totalPages; i += 1) {
        doc.setPage(i);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.3);
        doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13);

        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          toPdfSafeText(`Samsun Buyuksehir Belediyesi - Kurumsal BI  |  ${nowStr}`),
          14,
          pageHeight - 8
        );
        doc.text(`Sayfa ${i} / ${totalPages}`, pageWidth - 14, pageHeight - 8, {
          align: 'right',
        });
      }

      doc.save(`${getSafeFileName(reportName)}.pdf`);
      setOpen(false);
    } catch (err) {
      console.error('PDF oluşturma hatası:', err);
    } finally {
      setExporting(null);
    }
  };

  if (variant === 'modal') {
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!hasData || Boolean(exporting)}
          onClick={handleExportExcel}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition"
        >
          {exporting === 'xlsx' ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <FileSpreadsheet size={14} className="text-emerald-300" />
          )}
          Excel
        </button>
        <button
          type="button"
          disabled={!hasData || Boolean(exporting)}
          onClick={handleExportPdf}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition"
        >
          {exporting === 'pdf' ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <FileText size={14} className="text-[#FFB380]" />
          )}
          PDF
        </button>
      </div>
    );
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="Seçenekler"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`p-1.5 rounded-lg transition ${
          open
            ? 'bg-[#0B2E59] text-white'
            : 'text-slate-400 hover:bg-slate-100 hover:text-[#0B2E59]'
        }`}
      >
        <MoreVertical size={16} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-52 bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-30"
        >
          {onExpand && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onExpand();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0B2E59] flex items-center gap-2.5 transition"
            >
              <Expand size={14} className="text-[#F37021]" />
              <span>Tam Ekran Görüntüle</span>
            </button>
          )}

          {canToggleTable && onToggleTable && (
            <button
              type="button"
              role="menuitem"
              disabled={!hasData}
              onClick={() => {
                setOpen(false);
                onToggleTable();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0B2E59] disabled:opacity-40 flex items-center gap-2.5 transition"
            >
              {isTableView ? (
                <>
                  <BarChart3 size={14} className="text-[#0066B2]" />
                  <span>Grafik Görünümüne Dön</span>
                </>
              ) : (
                <>
                  <Table2 size={14} className="text-[#0066B2]" />
                  <span>Veriyi Tablo Olarak Göster</span>
                </>
              )}
            </button>
          )}

          {(onExpand || (canToggleTable && onToggleTable)) && (
            <div className="my-1 border-t border-slate-100" />
          )}

          <button
            type="button"
            role="menuitem"
            disabled={!hasData || Boolean(exporting)}
            onClick={handleExportExcel}
            className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0B2E59] disabled:opacity-40 flex items-center gap-2.5 transition"
          >
            {exporting === 'xlsx' ? (
              <Loader2 size={14} className="animate-spin text-emerald-600" />
            ) : (
              <FileSpreadsheet size={14} className="text-emerald-600" />
            )}
            <span>Excel İndir (.xlsx)</span>
          </button>

          <button
            type="button"
            role="menuitem"
            disabled={!hasData || Boolean(exporting)}
            onClick={handleExportPdf}
            className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0B2E59] disabled:opacity-40 flex items-center gap-2.5 transition"
          >
            {exporting === 'pdf' ? (
              <Loader2 size={14} className="animate-spin text-[#C8102E]" />
            ) : (
              <FileText size={14} className="text-[#C8102E]" />
            )}
            <span>PDF İndir (.pdf)</span>
          </button>
        </div>
      )}
    </div>
  );
}

export default function ChartRenderer({
  chartType,
  data,
  forceTable = false,
  onDataPointClick = null,
  activeFilterValue = null,
  interactionHint = null,
}) {
  if (!data || !data.rows) {
    return (
      <div className="h-56 flex items-center justify-center text-slate-400 text-sm">
        Veri yükleniyor...
      </div>
    );
  }

  const rows = data.rows;
  if (rows.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-slate-400 text-sm">
        Seçili kriterlere uygun kayıt bulunamadı.
      </div>
    );
  }

  const effectiveType = forceTable ? 'table' : chartType;
  const metricTitle = formatMetricLabel(data.metric_label);
  const dimensionTitle = formatFieldLabel(data.dimension_label) || 'Kategori';
  const isInteractive = Boolean(onDataPointClick && data.dimension_label);
  const hasActiveFilter = activeFilterValue !== null && activeFilterValue !== undefined;

  const seriesList = Array.isArray(data.series) && data.series.length > 0 ? data.series : null;
  const isMultiSeries = Boolean(seriesList);
  const isStacked = Boolean(data.stacked);

  if (effectiveType === 'kpi') {
    const val = rows[0]?.metric_value ?? 0;
    const kpi = data.kpi_meta || {};
    const lowerIsBetter = kpi.direction === 'lower_is_better';

    const hasDelta = kpi.compare_period && kpi.delta_value !== null && kpi.delta_value !== undefined;
    const deltaVal = kpi.delta_value ?? 0;
    const isNeutral = deltaVal === 0;
    const isPositiveOutcome = lowerIsBetter ? deltaVal < 0 : deltaVal > 0;

    const deltaBadgeClass = isNeutral
      ? 'bg-slate-100 text-slate-600 border-slate-200'
      : isPositiveOutcome
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-red-50 text-[#C8102E] border-red-200';

    const hasTarget = kpi.target !== null && kpi.target !== undefined;
    const progressPct = kpi.target_progress_pct;
    const barWidth =
      progressPct !== null && progressPct !== undefined
        ? Math.min(Math.max(progressPct, 0), 100)
        : 0;

    let progressBarColor = 'bg-[#0066B2]';
    let progressTextColor = 'text-[#0B2E59]';
    if (hasTarget) {
      if (kpi.target_met) {
        progressBarColor = 'bg-emerald-600';
        progressTextColor = 'text-emerald-700';
      } else if (lowerIsBetter) {
        progressBarColor = 'bg-[#C8102E]';
        progressTextColor = 'text-[#C8102E]';
      } else if (progressPct !== null && progressPct < 50) {
        progressBarColor = 'bg-[#F37021]';
        progressTextColor = 'text-[#C2410C]';
      }
    }

    return (
      <div className="min-h-[12rem] flex flex-col items-center justify-center bg-gradient-to-b from-slate-50/80 to-white rounded-xl border border-slate-200/80 border-t-2 border-t-[#F37021] px-6 py-5">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 text-xs text-[#0066B2] font-semibold mb-2.5">
          <TrendingUp size={13} className="text-[#F37021]" />
          <span>{metricTitle}</span>
        </div>

        <div className="flex items-baseline justify-center gap-1.5 flex-wrap">
          <span className="text-4xl sm:text-5xl font-extrabold text-[#0B2E59] tracking-tight tabular-nums">
            {formatTrNumber(val)}
          </span>
          {kpi.unit && (
            <span className="text-lg sm:text-xl font-bold text-slate-500">{kpi.unit}</span>
          )}
        </div>

        {hasDelta && (
          <div className="mt-3 flex flex-col items-center gap-1">
            <div
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-semibold ${deltaBadgeClass}`}
            >
              {isNeutral ? (
                <Minus size={13} />
              ) : deltaVal > 0 ? (
                <ArrowUpRight size={14} />
              ) : (
                <ArrowDownRight size={14} />
              )}
              <span>
                {kpi.delta_pct !== null && kpi.delta_pct !== undefined
                  ? `${kpi.delta_pct > 0 ? '+' : ''}${kpi.delta_pct.toLocaleString('tr-TR')}%`
                  : `${deltaVal > 0 ? '+' : ''}${formatTrNumber(deltaVal)}`}
              </span>
              <span className="font-normal opacity-80">önceki döneme göre</span>
            </div>
            <span className="text-[11px] text-slate-500">
              Önceki:{' '}
              <strong className="text-slate-700">
                {formatTrNumber(kpi.previous_value)}
                {kpi.unit ? ` ${kpi.unit}` : ''}
              </strong>
              {kpi.prev_period_label ? ` (${kpi.prev_period_label})` : ''}
            </span>
          </div>
        )}

        {kpi.compare_period && !hasDelta && kpi.comparison_note && (
          <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-[11px] text-slate-500">
            <Calendar size={12} className="text-[#0066B2] shrink-0" />
            <span>{kpi.comparison_note}</span>
          </div>
        )}

        {hasTarget && (
          <div className="w-full max-w-xs mt-4 pt-3 border-t border-slate-100 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                <Target size={12} className="text-[#F37021]" />
                Hedef:{' '}
                <strong className="text-slate-700">
                  {formatTrNumber(kpi.target)}
                  {kpi.unit ? ` ${kpi.unit}` : ''}
                </strong>
              </span>
              {progressPct !== null && progressPct !== undefined && (
                <span className={`font-bold tabular-nums ${progressTextColor}`}>
                  %{progressPct.toLocaleString('tr-TR')}
                </span>
              )}
            </div>
            <div className="h-2 w-full bg-slate-200/80 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${progressBarColor}`}
                style={{ width: `${barWidth}%` }}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (effectiveType === 'table') {
    const hasDim = rows[0]?.dimension_value !== undefined;
    return (
      <div className="max-h-72 overflow-auto border border-slate-200/80 rounded-lg">
        <table className="w-full text-sm text-left">
          <thead className="bg-[#0B2E59] text-white border-b-2 border-b-[#F37021] sticky top-0 text-xs uppercase tracking-wider">
            <tr>
              {hasDim && <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">{dimensionTitle}</th>}
              {isMultiSeries ? (
                seriesList.map((s) => (
                  <th key={s.key} className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap">
                    {formatSeriesLabel(s)}
                  </th>
                ))
              ) : (
                <th className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap">{metricTitle}</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, i) => {
              const selected = hasDim && isValueSelected(r.dimension_value, activeFilterValue);
              return (
                <tr
                  key={i}
                  onClick={
                    isInteractive && hasDim
                      ? () => onDataPointClick(r.dimension_value)
                      : undefined
                  }
                  className={`transition ${
                    selected
                      ? 'bg-orange-50 ring-1 ring-inset ring-[#F37021]/50'
                      : 'odd:bg-white even:bg-slate-50/60 hover:bg-sky-50/80'
                  } ${isInteractive && hasDim ? 'cursor-pointer' : ''}`}
                >
                  {hasDim && (
                    <td
                      className={`px-3.5 py-2 whitespace-nowrap ${
                        selected ? 'font-bold text-[#C2410C]' : 'font-medium text-slate-800'
                      }`}
                    >
                      {formatDimensionValue(r.dimension_value, true)}
                    </td>
                  )}
                  {isMultiSeries ? (
                    seriesList.map((s) => (
                      <td
                        key={s.key}
                        className="px-3.5 py-2 text-right font-mono font-semibold text-[#0B2E59] whitespace-nowrap"
                      >
                        {formatTrNumber(r[s.key] ?? 0)}
                      </td>
                    ))
                  ) : (
                    <td className="px-3.5 py-2 text-right font-mono font-semibold text-[#0B2E59] whitespace-nowrap">
                      {formatTrNumber(r.metric_value)}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const needsAngledLabels = rows.length > 7;
  const xAxisInterval = rows.length <= 15 ? 0 : 'preserveStartEnd';

  const handleCartesianClick = (state) => {
    if (!isInteractive || !state) return;
    const activeItem = state.activePayload?.[0]?.payload;
    if (activeItem && activeItem.dimension_value !== undefined) {
      onDataPointClick(activeItem.dimension_value);
    }
  };

  if (effectiveType === 'bar') {
    return (
      <div className="space-y-1">
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rows}
              onClick={handleCartesianClick}
              margin={{ top: 8, right: 12, left: 4, bottom: needsAngledLabels ? 20 : 6 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="dimension_value"
                interval={xAxisInterval}
                tickFormatter={formatXAxisTick}
                angle={needsAngledLabels ? -30 : 0}
                textAnchor={needsAngledLabels ? 'end' : 'middle'}
                height={needsAngledLabels ? 54 : 30}
                tick={{ fontSize: 11, fill: '#475569' }}
              />
              <YAxis tickFormatter={formatYAxisTick} tick={{ fontSize: 11, fill: '#475569' }} />
              <Tooltip
                contentStyle={{ borderRadius: '8px', borderColor: '#CBD5E1', fontSize: '12px' }}
                labelFormatter={(label) => formatDimensionValue(label, true)}
                formatter={(v, name) => [
                  Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 2 }),
                  isMultiSeries ? name : metricTitle,
                ]}
              />
              {isMultiSeries && (
                <Legend
                  wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }}
                  iconType="circle"
                />
              )}

              {isMultiSeries ? (
                seriesList.map((s, sIdx) => {
                  const color = SBB_COLORS[sIdx % SBB_COLORS.length];
                  const barRadius = isStacked
                    ? sIdx === seriesList.length - 1
                      ? [4, 4, 0, 0]
                      : [0, 0, 0, 0]
                    : [4, 4, 0, 0];

                  return (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={formatSeriesLabel(s)}
                      fill={color}
                      stackId={isStacked ? 'sbb_stack' : undefined}
                      cursor={isInteractive ? 'pointer' : 'default'}
                      radius={barRadius}
                      maxBarSize={44}
                    >
                      {hasActiveFilter &&
                        rows.map((entry, rIdx) => {
                          const selected = isValueSelected(entry.dimension_value, activeFilterValue);
                          return (
                            <Cell
                              key={`bar-${s.key}-${rIdx}`}
                              fill={color}
                              fillOpacity={selected ? 1 : 0.25}
                            />
                          );
                        })}
                    </Bar>
                  );
                })
              ) : (
                <Bar
                  dataKey="metric_value"
                  name={metricTitle}
                  fill="#0B2E59"
                  cursor={isInteractive ? 'pointer' : 'default'}
                  activeBar={{ fill: '#F37021' }}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={48}
                >
                  {rows.map((entry, idx) => {
                    const selected = isValueSelected(entry.dimension_value, activeFilterValue);
                    return (
                      <Cell
                        key={`bar-${idx}`}
                        fill={selected ? '#F37021' : '#0B2E59'}
                        fillOpacity={hasActiveFilter && !selected ? 0.3 : 1}
                      />
                    );
                  })}
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
        {isInteractive && (
          <div className="flex items-center justify-end gap-1 text-[10px] text-slate-400">
            <MousePointerClick size={11} className="text-[#F37021]" />
            <span>{interactionHint || 'Alt kayıtları incelemek için çubuğa tıklayın'}</span>
          </div>
        )}
      </div>
    );
  }

  if (effectiveType === 'line') {
    const renderLineDot = (dotProps) => {
      const { cx, cy, payload, index } = dotProps;
      if (cx === undefined || cy === undefined) return null;
      const selected = isValueSelected(payload?.dimension_value, activeFilterValue);
      return (
        <circle
          key={`dot-${index}`}
          cx={cx}
          cy={cy}
          r={selected ? 6 : 4}
          fill={selected ? '#F37021' : '#0B2E59'}
          stroke="#ffffff"
          strokeWidth={2}
        />
      );
    };

    return (
      <div className="space-y-1">
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={rows}
              onClick={handleCartesianClick}
              margin={{ top: 8, right: 12, left: 4, bottom: needsAngledLabels ? 20 : 6 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="dimension_value"
                interval={xAxisInterval}
                tickFormatter={formatXAxisTick}
                angle={needsAngledLabels ? -30 : 0}
                textAnchor={needsAngledLabels ? 'end' : 'middle'}
                height={needsAngledLabels ? 54 : 30}
                tick={{ fontSize: 11, fill: '#475569' }}
              />
              <YAxis tickFormatter={formatYAxisTick} tick={{ fontSize: 11, fill: '#475569' }} />
              <Tooltip
                contentStyle={{ borderRadius: '8px', borderColor: '#CBD5E1', fontSize: '12px' }}
                labelFormatter={(label) => formatDimensionValue(label, true)}
                formatter={(v, name) => [
                  Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 2 }),
                  isMultiSeries ? name : metricTitle,
                ]}
              />
              {isMultiSeries && (
                <Legend
                  wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }}
                  iconType="circle"
                />
              )}

              {isMultiSeries ? (
                seriesList.map((s, sIdx) => {
                  const color = SBB_COLORS[sIdx % SBB_COLORS.length];
                  const renderMultiSeriesDot = (dotProps) => {
                    const { cx, cy, payload, index } = dotProps;
                    if (cx === undefined || cy === undefined) return null;
                    const selected = isValueSelected(payload?.dimension_value, activeFilterValue);
                    if (!selected) {
                      return (
                        <circle
                          key={`dot-${s.key}-${index}`}
                          cx={cx}
                          cy={cy}
                          r={3.5}
                          fill={color}
                          stroke="#ffffff"
                          strokeWidth={1.5}
                        />
                      );
                    }
                    return (
                      <circle
                        key={`dot-${s.key}-${index}`}
                        cx={cx}
                        cy={cy}
                        r={6}
                        fill="#F37021"
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                    );
                  };
                  return (
                    <Line
                      key={s.key}
                      type="monotone"
                      dataKey={s.key}
                      name={formatSeriesLabel(s)}
                      stroke={color}
                      strokeWidth={2.5}
                      dot={renderMultiSeriesDot}
                      activeDot={{
                        r: 5.5,
                        fill: '#F37021',
                        stroke: '#ffffff',
                        strokeWidth: 2,
                        cursor: isInteractive ? 'pointer' : 'default',
                      }}
                    />
                  );
                })
              ) : (
                <Line
                  type="monotone"
                  dataKey="metric_value"
                  name={metricTitle}
                  stroke="#0066B2"
                  strokeWidth={3}
                  dot={renderLineDot}
                  activeDot={{
                    r: 6,
                    fill: '#F37021',
                    stroke: '#fff',
                    strokeWidth: 2,
                    cursor: isInteractive ? 'pointer' : 'default',
                  }}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
        {isInteractive && (
          <div className="flex items-center justify-end gap-1 text-[10px] text-slate-400">
            <MousePointerClick size={11} className="text-[#F37021]" />
            <span>{interactionHint || 'Alt kayıtları incelemek için noktaya tıklayın'}</span>
          </div>
        )}
      </div>
    );
  }

  if (effectiveType === 'pie') {
    return (
      <SBBPieChart
        rows={rows}
        metricTitle={metricTitle}
        isInteractive={isInteractive}
        onDataPointClick={onDataPointClick}
        activeFilterValue={activeFilterValue}
        interactionHint={interactionHint}
      />
    );
  }

  if (effectiveType === 'samsun_map') {
    return (
      <SamsunDistrictMap
        rows={rows}
        metricTitle={metricTitle}
        rawMetricLabel={data.metric_label}
        isInteractive={isInteractive}
        onDistrictClick={onDataPointClick}
        activeDistrict={activeFilterValue}
        interactionHint={interactionHint}
      />
    );
  }

  return null;
}