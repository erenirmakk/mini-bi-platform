import { useMemo, useState } from 'react';
import { MapPin, MousePointerClick, Trophy } from 'lucide-react';

// Samsun 17 İlçe Poligonları (860x430 Vektör Koordinat Sistemi — Kesintisiz Ortak Sınırlar)
const SAMSUN_DISTRICTS = [
  {
    id: 'yakakent',
    name: 'Yakakent',
    shortName: 'Yakakent',
    path: 'M 30 88 L 68 82 L 82 154 L 26 152 Z',
    labelX: 52,
    labelY: 120,
    compact: true,
  },
  {
    id: 'alacam',
    name: 'Alaçam',
    shortName: 'Alaçam',
    path: 'M 26 152 L 82 154 L 68 82 L 138 72 L 148 188 L 22 224 Z',
    labelX: 96,
    labelY: 158,
    compact: false,
  },
  {
    id: 'bafra',
    name: 'Bafra',
    shortName: 'Bafra',
    path: 'M 138 72 L 248 36 L 305 86 L 316 162 L 286 214 L 218 226 L 148 188 Z',
    labelX: 228,
    labelY: 134,
    compact: false,
  },
  {
    id: 'ondokuzmayis',
    name: '19 Mayıs',
    shortName: '19 Mayıs',
    path: 'M 305 86 L 356 108 L 358 174 L 316 162 Z',
    labelX: 334,
    labelY: 134,
    compact: true,
  },
  {
    id: 'atakum',
    name: 'Atakum',
    shortName: 'Atakum',
    path: 'M 356 108 L 438 128 L 426 186 L 358 174 Z',
    labelX: 396,
    labelY: 150,
    compact: false,
  },
  {
    id: 'ilkadim',
    name: 'İlkadım',
    shortName: 'İlkadım',
    path: 'M 438 128 L 476 134 L 464 188 L 426 186 Z',
    labelX: 451,
    labelY: 160,
    compact: true,
  },
  {
    id: 'canik',
    name: 'Canik',
    shortName: 'Canik',
    path: 'M 476 134 L 514 136 L 514 216 L 468 228 L 464 188 Z',
    labelX: 490,
    labelY: 182,
    compact: true,
  },
  {
    id: 'tekkekoy',
    name: 'Tekkeköy',
    shortName: 'Tekkeköy',
    path: 'M 514 136 L 562 132 L 566 218 L 514 216 Z',
    labelX: 540,
    labelY: 176,
    compact: true,
  },
  {
    id: 'carsamba',
    name: 'Çarşamba',
    shortName: 'Çarşamba',
    path: 'M 562 132 L 662 74 L 724 114 L 720 224 L 656 238 L 582 244 L 566 218 Z',
    labelX: 644,
    labelY: 168,
    compact: false,
  },
  {
    id: 'terme',
    name: 'Terme',
    shortName: 'Terme',
    path: 'M 724 114 L 830 148 L 814 268 L 720 224 Z',
    labelX: 774,
    labelY: 186,
    compact: false,
  },
  {
    id: 'vezirkopru',
    name: 'Vezirköprü',
    shortName: 'Vezirköprü',
    path: 'M 22 224 L 148 188 L 218 226 L 208 378 L 118 392 L 18 338 Z',
    labelX: 122,
    labelY: 294,
    compact: false,
  },
  {
    id: 'havza',
    name: 'Havza',
    shortName: 'Havza',
    path: 'M 218 226 L 286 214 L 316 294 L 312 390 L 208 378 Z',
    labelX: 266,
    labelY: 304,
    compact: false,
  },
  {
    id: 'kavak',
    name: 'Kavak',
    shortName: 'Kavak',
    path: 'M 286 214 L 316 162 L 358 174 L 426 186 L 464 188 L 468 228 L 416 298 L 316 294 Z',
    labelX: 382,
    labelY: 238,
    compact: false,
  },
  {
    id: 'ladik',
    name: 'Ladik',
    shortName: 'Ladik',
    path: 'M 316 294 L 416 298 L 488 376 L 418 394 L 312 390 Z',
    labelX: 396,
    labelY: 348,
    compact: false,
  },
  {
    id: 'asarcik',
    name: 'Asarcık',
    shortName: 'Asarcık',
    path: 'M 468 228 L 514 216 L 566 218 L 582 244 L 556 366 L 488 376 L 416 298 Z',
    labelX: 502,
    labelY: 296,
    compact: false,
  },
  {
    id: 'ayvacik',
    name: 'Ayvacık',
    shortName: 'Ayvacık',
    path: 'M 582 244 L 656 238 L 648 378 L 556 366 Z',
    labelX: 612,
    labelY: 308,
    compact: false,
  },
  {
    id: 'salipazari',
    name: 'Salıpazarı',
    shortName: 'Salıpazarı',
    path: 'M 656 238 L 720 224 L 814 268 L 744 356 L 648 378 Z',
    labelX: 726,
    labelY: 302,
    compact: false,
  },
];

// 5 Kademeli Kurumsal SBB Yoğunluk Renk Skalası (Açık Gök Mavisi -> SBB Koyu Lacivert)
const CHOROPLETH_SCALE = [
  { fill: '#DBEAFE', text: '#0F172A' },
  { fill: '#93C5FD', text: '#0F172A' },
  { fill: '#38BDF8', text: '#0F172A' },
  { fill: '#0066B2', text: '#FFFFFF' },
  { fill: '#0B2E59', text: '#FFFFFF' },
];

const DISTRICT_ALIASES = {
  '19mayis': 'ondokuzmayis',
  '19mayisilcesi': 'ondokuzmayis',
  'ondokuzmayisilcesi': 'ondokuzmayis',
  'ondokuzmayis': 'ondokuzmayis',
  'salipazari': 'salipazari',
  'salipazariilcesi': 'salipazari',
  'tekkekoy': 'tekkekoy',
  'tekkekoyilcesi': 'tekkekoy',
  'vezirkopru': 'vezirkopru',
  'vezirkopruilcesi': 'vezirkopru',
  'asarcik': 'asarcik',
  'asarcikilcesi': 'asarcik',
  'ayvacik': 'ayvacik',
  'ayvacikilcesi': 'ayvacik',
  'alacam': 'alacam',
  'alacamilcesi': 'alacam',
  'ilkadim': 'ilkadim',
  'ilkadimilcesi': 'ilkadim',
  'carsamba': 'carsamba',
  'carsambailcesi': 'carsamba',
};

const DIRECT_DISTRICT_BY_NORM = Object.fromEntries(
  SAMSUN_DISTRICTS.map((d) => [
    d.name
      .toLocaleLowerCase('tr-TR')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]/g, ''),
    d.id,
  ])
);

function normalizeDistrictKey(raw) {
  if (raw === null || raw === undefined) return '';
  const cleaned = String(raw)
    .toLocaleLowerCase('tr-TR')
    .replace(/\b(ilçesi|ilcesi|belediyesi|merkez)\b/g, '')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]/g, '');

  if (DISTRICT_ALIASES[cleaned]) return DISTRICT_ALIASES[cleaned];
  if (DIRECT_DISTRICT_BY_NORM[cleaned]) return DIRECT_DISTRICT_BY_NORM[cleaned];
  return cleaned;
}

const CANONICAL_BY_KEY = Object.fromEntries(
  SAMSUN_DISTRICTS.map((d) => [normalizeDistrictKey(d.name), d.id])
);

function formatTrValue(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return Number(val).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
}

export default function SamsunDistrictMap({
  rows = [],
  metricTitle = 'Değer',
  rawMetricLabel = '',
  isInteractive = false,
  onDistrictClick = null,
  activeDistrict = null,
  interactionHint = '',
}) {
  const [hoveredId, setHoveredId] = useState(null);

  const isAdditiveMetric = !/^(AVG|MIN|MAX)\(/i.test(rawMetricLabel || '');

  const {
    districtDataMap,
    minVal,
    maxVal,
    totalVal,
    avgVal,
    matchedCount,
    unmatchedRows,
    rankedDistricts,
  } = useMemo(() => {
    const map = {};
    const unmatched = [];
    let sum = 0;
    const values = [];

    for (const r of rows) {
      const rawDim = r.dimension_value;
      const numVal = Number(r.metric_value);
      if (Number.isNaN(numVal)) continue;

      const key = normalizeDistrictKey(rawDim);
      const canonicalId = CANONICAL_BY_KEY[key];

      if (canonicalId) {
        if (!map[canonicalId]) {
          map[canonicalId] = {
            value: numVal,
            rawDimension: rawDim,
          };
        } else {
          // Aynı ilçeye ait birden fazla varyant satırı varsa topla
          map[canonicalId].value += numVal;
        }
      } else if (rawDim !== null && rawDim !== undefined && String(rawDim).trim() !== '') {
        unmatched.push({ label: String(rawDim), value: numVal });
      }
    }

    for (const d of SAMSUN_DISTRICTS) {
      if (map[d.id]) {
        const v = map[d.id].value;
        values.push(v);
        sum += v;
      }
    }

    const min = values.length > 0 ? Math.min(...values) : 0;
    const max = values.length > 0 ? Math.max(...values) : 0;
    const avg = values.length > 0 ? sum / values.length : 0;

    const ranked = SAMSUN_DISTRICTS.filter((d) => map[d.id] !== undefined)
      .map((d) => ({
        ...d,
        value: map[d.id].value,
        rawDimension: map[d.id].rawDimension,
        sharePct: sum > 0 ? (map[d.id].value / sum) * 100 : 0,
      }))
      .sort((a, b) => b.value - a.value);

    return {
      districtDataMap: map,
      minVal: min,
      maxVal: max,
      totalVal: sum,
      avgVal: avg,
      matchedCount: Object.keys(map).length,
      unmatchedRows: unmatched,
      rankedDistricts: ranked,
    };
  }, [rows]);

  const getColorStyle = (districtId) => {
    const entry = districtDataMap[districtId];
    if (!entry) {
      return { fill: '#F1F5F9', text: '#64748B', hasData: false };
    }
    if (maxVal === minVal) {
      return { ...CHOROPLETH_SCALE[3], hasData: true };
    }
    const ratio = (entry.value - minVal) / (maxVal - minVal);
    const idx = Math.min(4, Math.max(0, Math.floor(ratio * 4.999)));
    return { ...CHOROPLETH_SCALE[idx], hasData: true };
  };

  const selectedDistrictId = useMemo(() => {
    if (!activeDistrict) return null;
    const key = normalizeDistrictKey(activeDistrict);
    return CANONICAL_BY_KEY[key] || null;
  }, [activeDistrict]);

  const highlightedId = hoveredId || selectedDistrictId;
  const highlightedDistrict = highlightedId
    ? SAMSUN_DISTRICTS.find((d) => d.id === highlightedId)
    : rankedDistricts[0] || null;
  const activeEntry = highlightedDistrict ? districtDataMap[highlightedDistrict.id] : null;

  return (
    <div className="space-y-3">
      {/* Üst Bilgi ve Aktif İlçe İpucu Şeridi */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#0B2E59] text-white flex items-center justify-center shrink-0">
            <MapPin size={14} className="text-[#FFB380]" />
          </div>
          {highlightedDistrict ? (
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-extrabold text-sm text-[#0B2E59]">
                  {highlightedDistrict.name}
                </span>
                {selectedDistrictId && (!hoveredId || hoveredId === selectedDistrictId) ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-[#C2410C] border border-orange-300">
                    Seçili Filtre
                  </span>
                ) : (
                  !hoveredId &&
                  !selectedDistrictId &&
                  rankedDistricts.length > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-[#C2410C] border border-orange-200">
                      En Yüksek İlçe
                    </span>
                  )
                )}
              </div>
              <div className="text-xs text-slate-600">
                {activeEntry ? (
                  <>
                    <span>{metricTitle}: </span>
                    <strong className="text-[#0B2E59] font-mono">
                      {formatTrValue(activeEntry.value)}
                    </strong>
                    {isAdditiveMetric && totalVal > 0 && (
                      <span className="text-slate-400 ml-1.5">
                        (İl Payı: %{((activeEntry.value / totalVal) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })})
                      </span>
                    )}
                    {!isAdditiveMetric && avgVal > 0 && (
                      <span className="text-slate-400 ml-1.5">
                        (İl Ortalaması: {formatTrValue(avgVal)})
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-slate-400">Bu ilçe için veri kaydı bulunmuyor</span>
                )}
              </div>
            </div>
          ) : (
            <span className="text-xs text-slate-500">
              İlçe detayını görmek için harita üzerinde gezinin
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 font-semibold">
            {matchedCount} / 17 İlçe Eşleşti
          </span>
        </div>
      </div>

      {/* Ana Harita ve Sıralama Özeti */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
        {/* SVG Samsun Haritası */}
        <div className="xl:col-span-8 relative rounded-xl border border-slate-200 bg-gradient-to-b from-sky-50/70 via-white to-slate-50/60 p-2.5 flex flex-col justify-between">
          <div className="flex items-center justify-between px-2 pt-0.5 text-[10px] font-semibold text-sky-700/80 uppercase tracking-wider">
            <span>Karadeniz</span>
            <span>Samsun İli (17 İlçe)</span>
          </div>

          <svg
            viewBox="0 0 860 415"
            className="w-full h-auto max-h-[340px] select-none"
            role="img"
            aria-label="Samsun 17 İlçe Dağılım Haritası"
          >
            <defs>
              <filter id="sbbDistrictShadow" x="-10%" y="-10%" width="120%" height="120%">
                <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#0B2E59" floodOpacity="0.28" />
              </filter>
            </defs>

            {/* İlçe Poligonları */}
            {SAMSUN_DISTRICTS.map((district) => {
              const style = getColorStyle(district.id);
              const isHovered = hoveredId === district.id;
              const isSelected = selectedDistrictId === district.id;
              const isEmphasized = isHovered || isSelected;
              const entry = districtDataMap[district.id];
              const clickable = Boolean(isInteractive && entry && onDistrictClick);

              return (
                <g
                  key={district.id}
                  onMouseEnter={() => setHoveredId(district.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => {
                    if (clickable) {
                      onDistrictClick(entry.rawDimension);
                    }
                  }}
                  className={clickable ? 'cursor-pointer' : 'cursor-default'}
                >
                  <path
                    d={district.path}
                    fill={isEmphasized ? '#F37021' : style.fill}
                    stroke={isEmphasized ? '#0B2E59' : '#FFFFFF'}
                    strokeWidth={isEmphasized ? 2.4 : 1.6}
                    strokeLinejoin="round"
                    filter={isEmphasized ? 'url(#sbbDistrictShadow)' : undefined}
                    className="transition-colors duration-150"
                  />
                  <text
                    x={district.labelX}
                    y={district.labelY}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill={isEmphasized ? '#FFFFFF' : style.text}
                    fontSize={district.compact ? '9.5' : '11.5'}
                    fontWeight="700"
                    className="pointer-events-none"
                  >
                    {district.shortName}
                  </text>
                  {entry && !district.compact && (
                    <text
                      x={district.labelX}
                      y={district.labelY + 13}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill={isEmphasized ? '#FFF7ED' : style.text}
                      fillOpacity={0.9}
                      fontSize="9.5"
                      fontWeight="600"
                      className="pointer-events-none"
                    >
                      {formatTrValue(entry.value)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Renk Yoğunluk Lejantı */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1.5 border-t border-slate-100 text-[10px] text-slate-500">
            <div className="flex items-center gap-1.5">
              <span>Düşük ({formatTrValue(minVal)})</span>
              <div className="flex items-center rounded overflow-hidden border border-slate-200">
                {CHOROPLETH_SCALE.map((c, idx) => (
                  <span
                    key={idx}
                    className="w-5 h-2.5 inline-block"
                    style={{ backgroundColor: c.fill }}
                  />
                ))}
              </div>
              <span>Yüksek ({formatTrValue(maxVal)})</span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="w-3 h-2.5 inline-block rounded-sm bg-[#F1F5F9] border border-slate-300" />
              <span>Veri Yok</span>
            </div>
          </div>
        </div>

        {/* Sağ Sıralama Özeti (İlk 6 İlçe) */}
        <div className="xl:col-span-4 rounded-xl border border-slate-200 bg-white p-3 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
              <span className="text-xs font-bold text-[#0B2E59] flex items-center gap-1.5">
                <Trophy size={13} className="text-[#F37021]" />
                <span>İlçe Sıralaması</span>
              </span>
              <span className="text-[10px] text-slate-400 font-medium">İlk 6 İlçe</span>
            </div>

            {rankedDistricts.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Gruplama alanı olarak <strong>ilçe</strong> sütununu seçin.
              </div>
            ) : (
              <div className="space-y-2">
                {rankedDistricts.slice(0, 6).map((item, idx) => {
                  const pctBar = maxVal > 0 ? Math.max(6, (item.value / maxVal) * 100) : 0;
                  const isActive = hoveredId === item.id || selectedDistrictId === item.id;
                  return (
                    <div
                      key={item.id}
                      onMouseEnter={() => setHoveredId(item.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() => {
                        if (isInteractive && onDistrictClick) {
                          onDistrictClick(item.rawDimension);
                        }
                      }}
                      className={`p-1.5 rounded-lg transition ${
                        isActive ? 'bg-orange-50/80' : 'hover:bg-slate-50'
                      } ${isInteractive ? 'cursor-pointer' : ''}`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-800 truncate">
                          <span className="text-slate-400 mr-1">{idx + 1}.</span>
                          {item.name}
                        </span>
                        <span className="font-mono font-bold text-[#0B2E59] shrink-0">
                          {formatTrValue(item.value)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isActive ? 'bg-[#F37021]' : 'bg-[#0066B2]'
                          }`}
                          style={{ width: `${pctBar}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {unmatchedRows.length > 0 && (
            <div className="mt-2 pt-2 border-t border-slate-100 text-[10px] text-slate-400">
              İlçe ile eşleşmeyen kayıtlar ({unmatchedRows.length}):{' '}
              {unmatchedRows
                .slice(0, 2)
                .map((u) => `${u.label} (${formatTrValue(u.value)})`)
                .join(', ')}
            </div>
          )}
        </div>
      </div>

      {isInteractive && (
        <div className="flex items-center justify-end gap-1 text-[10px] text-slate-400">
          <MousePointerClick size={11} className="text-[#F37021]" />
          <span>{interactionHint || 'İlçeye ait alt kayıtları incelemek için harita üzerinde ilçeye tıklayın'}</span>
        </div>
      )}
    </div>
  );
}