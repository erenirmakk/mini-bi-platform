import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Database,
  Eye,
  Filter,
  Hash,
  LineChart,
  PieChart,
  Plus,
  Save,
  SlidersHorizontal,
  Table2,
  Target,
  Trash2,
} from 'lucide-react';
import api from '../api/client';
import ChartRenderer from '../components/ChartRenderer';

const CHART_TYPES = [
  { id: 'bar', label: 'Çubuk', icon: BarChart3 },
  { id: 'line', label: 'Çizgi', icon: LineChart },
  { id: 'pie', label: 'Pasta', icon: PieChart },
  { id: 'table', label: 'Tablo', icon: Table2 },
  { id: 'kpi', label: 'KPI Kartı', icon: Hash },
];

const TURKISH_WORD_MAP = {
  id: 'Kayıt No',
  no: 'No',
  donem: 'Dönem',
  tarih: 'Tarih',
  tarihi: 'Tarihi',
  basvuru: 'Başvuru',
  ilce: 'İlçe',
  mahalle: 'Mahalle',
  mudurluk: 'Müdürlük',
  daire: 'Daire',
  baskanlik: 'Başkanlık',
  baskanligi: 'Başkanlığı',
  tutar: 'Tutar',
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
  konusu: 'Konusu',
  talep: 'Talep',
  sikayet: 'Şikayet',
  cozum: 'Çözüm',
  hat: 'Hat',
  yolcu: 'Yolcu',
  gelir: 'Gelir',
  gider: 'Gider',
  butce: 'Bütçe',
  yil: 'Yıl',
  ay: 'Ay',
  gun: 'Gün',
  alo153: 'ALO 153',
};

const TYPE_LABELS_TR = {
  number: 'Sayı',
  date: 'Tarih',
  text: 'Metin',
  boolean: 'Evet/Hayır',
};

const isIdColumn = (name) => /(^id$|_id$|^no$|_no$)/i.test(name || '');

const isTimeLikeColumn = (col) =>
  col?.normalized_type === 'date' ||
  /(tarih|donem|ay|yil|date|month|year|period)/i.test(col?.name || '');

const formatIdentifier = (raw) => {
  if (!raw) return '';
  const clean = String(raw).includes('.') ? String(raw).split('.').pop() : String(raw);
  return clean
    .split('_')
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (TURKISH_WORD_MAP[lower]) return TURKISH_WORD_MAP[lower];
      return part.charAt(0).toLocaleUpperCase('tr-TR') + part.slice(1);
    })
    .join(' ');
};

export default function ReportBuilder() {
  const [datasources, setDatasources] = useState([]);
  const [dashboards, setDashboards] = useState([]);
  const [selectedDsId, setSelectedDsId] = useState('');
  const [tables, setTables] = useState([]);
  const [selectedTableKey, setSelectedTableKey] = useState('');

  // Sorgu ve görsel ayarları
  const [reportName, setReportName] = useState('');
  const [description, setDescription] = useState('');
  const [targetDashboardId, setTargetDashboardId] = useState('');
  const [chartType, setChartType] = useState('bar');
  const [metricCol, setMetricCol] = useState('');
  const [aggregation, setAggregation] = useState('COUNT');
  const [dimensionCol, setDimensionCol] = useState('');
  const [dateCol, setDateCol] = useState('');
  const [sortBy, setSortBy] = useState('metric');
  const [sortDir, setSortDir] = useState('DESC');
  const [filters, setFilters] = useState([]);

  // KPI hedef ve kıyaslama ayarları
  const [kpiTarget, setKpiTarget] = useState('');
  const [kpiUnit, setKpiUnit] = useState('');
  const [kpiDirection, setKpiDirection] = useState('higher_is_better');
  const [kpiComparePeriod, setKpiComparePeriod] = useState(false);

  // Canlı önizleme durumu
  const [previewData, setPreviewData] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [saveStatus, setSaveStatus] = useState({ type: '', text: '' });
  const [saving, setSaving] = useState(false);

  // Seçilen tabloya göre istatistiksel olarak anlamlı varsayılanları uygula
  const applySmartDefaults = (tbl) => {
    if (!tbl || !tbl.columns?.length) return;
    const cols = tbl.columns;

    // ID olmayan gerçek sayısal ölçü sütununu önceliklendir
    const meaningfulNumCol = cols.find(
      (c) => c.normalized_type === 'number' && !isIdColumn(c.name)
    );
    const fallbackCol = cols.find((c) => isIdColumn(c.name)) || cols[0];

    if (meaningfulNumCol) {
      setAggregation('SUM');
      setMetricCol(meaningfulNumCol.name);
    } else {
      setAggregation('COUNT');
      setMetricCol(fallbackCol.name);
    }

    // Boyut sütunu (dönem / metin) ve uygun sıralama yönü
    const dimCol =
      cols.find((c) => c.normalized_type === 'text' && !isIdColumn(c.name)) ||
      cols.find((c) => c.normalized_type === 'date') ||
      cols[0];
    setDimensionCol(dimCol?.name || '');

    if (isTimeLikeColumn(dimCol)) {
      setSortBy('dimension');
      setSortDir('ASC');
    } else {
      setSortBy('metric');
      setSortDir('DESC');
    }

    const dtCol = cols.find((c) => c.normalized_type === 'date');
    setDateCol(dtCol?.name || '');
    setFilters([]);
  };

  useEffect(() => {
    api.get('/api/datasources').then(({ data }) => {
      setDatasources(data);
      if (data.length > 0) setSelectedDsId(String(data[0].id));
    });
    api.get('/api/dashboards').then(({ data }) => {
      setDashboards(data);
    });
  }, []);

  useEffect(() => {
    if (!selectedDsId) return;
    api.get(`/api/datasources/${selectedDsId}/schema`).then(({ data }) => {
      setTables(data);
      if (data.length > 0) {
        const firstTbl = data[0];
        setSelectedTableKey(firstTbl.full_name);
        applySmartDefaults(firstTbl);
      } else {
        setSelectedTableKey('');
      }
    });
  }, [selectedDsId]);

  const currentTable = tables.find((t) => t.full_name === selectedTableKey);
  const columns = currentTable?.columns || [];

  const handleTableChange = (nextKey) => {
    setSelectedTableKey(nextKey);
    const nextTbl = tables.find((t) => t.full_name === nextKey);
    applySmartDefaults(nextTbl);
  };

  const handleDimensionChange = (nextDim) => {
    setDimensionCol(nextDim);
    const colObj = columns.find((c) => c.name === nextDim);
    if (isTimeLikeColumn(colObj)) {
      setSortBy('dimension');
      setSortDir('ASC');
    } else {
      setSortBy('metric');
      setSortDir('DESC');
    }
  };

  const handleAggregationChange = (nextAgg) => {
    setAggregation(nextAgg);
    // Sayısal işlem seçildiğinde seçili sütun sayısal değilse veya ID ise uygun sayısal sütuna geç
    if (nextAgg !== 'COUNT') {
      const currentCol = columns.find((c) => c.name === metricCol);
      if (!currentCol || currentCol.normalized_type !== 'number' || isIdColumn(currentCol.name)) {
        const betterNum =
          columns.find((c) => c.normalized_type === 'number' && !isIdColumn(c.name)) ||
          columns.find((c) => c.normalized_type === 'number');
        if (betterNum) setMetricCol(betterNum.name);
      }
    }
  };

  const buildQueryConfig = () => {
    const validFilters = filters.filter((f) => f.column && f.value !== '');
    const parsedTarget =
      chartType === 'kpi' && kpiTarget !== '' && !Number.isNaN(Number(kpiTarget))
        ? Number(kpiTarget)
        : null;

    return {
      schema_name: currentTable.schema_name,
      table_name: currentTable.table_name,
      metric_column: metricCol,
      aggregation,
      dimension_column: chartType === 'kpi' ? null : dimensionCol || null,
      date_column: dateCol || null,
      filters: validFilters,
      sort_by: sortBy,
      sort_dir: sortDir,
      limit: 100,
      kpi_target: parsedTarget,
      kpi_unit: chartType === 'kpi' && kpiUnit.trim() ? kpiUnit.trim() : null,
      kpi_direction: kpiDirection,
      kpi_compare_period: chartType === 'kpi' ? kpiComparePeriod : false,
    };
  };

  useEffect(() => {
    if (!selectedDsId || !currentTable || !metricCol) return;

    const timer = setTimeout(async () => {
      setPreviewError('');
      try {
        const { data } = await api.post('/api/reports/preview', {
          datasource_id: Number(selectedDsId),
          chart_type: chartType,
          query_config: buildQueryConfig(),
        });
        setPreviewData(data);
      } catch (err) {
        setPreviewError(err.response?.data?.detail || 'Önizleme oluşturulamadı.');
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [
    selectedDsId,
    selectedTableKey,
    chartType,
    metricCol,
    aggregation,
    dimensionCol,
    dateCol,
    sortBy,
    sortDir,
    filters,
    kpiTarget,
    kpiUnit,
    kpiDirection,
    kpiComparePeriod,
  ]);

  const addFilter = () => {
    if (columns.length === 0) return;
    setFilters([...filters, { column: columns[0].name, operator: 'eq', value: '', value_end: '' }]);
  };

  const updateFilter = (idx, field, val) => {
    const next = [...filters];
    next[idx] = { ...next[idx], [field]: val };
    setFilters(next);
  };

  const handleSaveReport = async () => {
    if (!reportName.trim()) {
      setSaveStatus({ type: 'error', text: 'Lütfen rapora kurumsal bir ad verin.' });
      return;
    }
    setSaving(true);
    setSaveStatus({ type: '', text: '' });
    try {
      const { data: createdReport } = await api.post('/api/reports', {
        name: reportName,
        description,
        datasource_id: Number(selectedDsId),
        chart_type: chartType,
        query_config: buildQueryConfig(),
      });

      if (targetDashboardId && createdReport?.id) {
        const defaultPosition =
          chartType === 'kpi'
            ? { x: 0, y: 99, w: 4, h: 2 }
            : { x: 0, y: 99, w: 6, h: 4 };

        await api.post(`/api/dashboards/${targetDashboardId}/widgets`, {
          report_id: createdReport.id,
          position: defaultPosition,
        });
        setSaveStatus({
          type: 'success',
          text: 'Rapor kaydedildi ve seçili Daire Başkanlığı paneline eklendi.',
        });
      } else {
        setSaveStatus({
          type: 'success',
          text: 'Rapor kaydedildi. Yönetim Paneli ekranından dilediğiniz panele ekleyebilirsiniz.',
        });
      }
    } catch (err) {
      setSaveStatus({ type: 'error', text: err.response?.data?.detail || 'Kayıt başarısız.' });
    } finally {
      setSaving(false);
    }
  };

  const showIdWarning = aggregation !== 'COUNT' && isIdColumn(metricCol);

  return (
    <div className="space-y-5">
      {/* Üst Kurumsal Başlık */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 border-l-4 border-l-[#0B2E59] shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-[#0B2E59] tracking-tight">
            Kurumsal Rapor ve Analiz Tasarımcısı
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Veri kaynağını ve görsel tipini seçin, ölçü ve kırılımları belirleyerek anlık rapor oluşturun.
          </p>
        </div>
        <div className="text-xs bg-sky-50 text-[#0B2E59] border border-sky-200 px-3 py-1.5 rounded-lg font-semibold">
          Canlı Önizleme Aktif
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sol Panel: 4 Adımlı Tasarımcı */}
        <div className="lg:col-span-5 space-y-4">
          {/* Adım 1: Veri Kaynağı ve Tablo (Geniş, kesilmeyen yerleşim) */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B2E59] border-b border-slate-100 pb-2.5">
              <Database size={15} className="text-[#0066B2]" />
              <span>1. Veri Kaynağı ve Tablo Seçimi</span>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Veri Kaynağı</label>
                <select
                  value={selectedDsId}
                  onChange={(e) => setSelectedDsId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
                >
                  {datasources.map((ds) => (
                    <option key={ds.id} value={ds.id}>{ds.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Veri Tablosu</label>
                <select
                  value={selectedTableKey}
                  onChange={(e) => handleTableChange(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
                >
                  {tables.map((t) => (
                    <option key={t.full_name} value={t.full_name}>
                      {formatIdentifier(t.table_name)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Adım 2: Görselleştirme Tipi (İlk bakışta görünür) */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3.5">
            <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2E59] border-b border-slate-100 pb-2.5">
              2. Görselleştirme Tipi
            </label>
            <div className="grid grid-cols-5 gap-2 text-xs">
              {CHART_TYPES.map((v) => {
                const IconComp = v.icon;
                const active = chartType === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setChartType(v.id)}
                    className={`py-2.5 px-1 rounded-xl font-semibold border flex flex-col items-center gap-1.5 transition ${
                      active
                        ? 'bg-[#0B2E59] text-white border-[#0B2E59] shadow-sm'
                        : 'bg-[#F8FAFC] text-slate-600 border-slate-200 hover:border-[#0066B2] hover:text-[#0B2E59]'
                    }`}
                  >
                    <IconComp size={16} />
                    <span className="text-[11px]">{v.label}</span>
                  </button>
                );
              })}
            </div>

            {/* KPI Hedef ve Dönem Kıyaslama Ayarları */}
            {chartType === 'kpi' && (
              <div className="mt-2 pt-3 space-y-3 bg-sky-50/60 p-3.5 rounded-xl border border-sky-100">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B2E59]">
                  <Target size={14} className="text-[#0066B2]" />
                  <span>KPI Hedef & Dönem Kıyaslama</span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Hedef Değer
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder="Örn: 10000"
                      value={kpiTarget}
                      onChange={(e) => setKpiTarget(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Birim
                    </label>
                    <input
                      type="text"
                      placeholder="Örn: ₺, %, Adet"
                      value={kpiUnit}
                      onChange={(e) => setKpiUnit(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Performans Yönü
                  </label>
                  <select
                    value={kpiDirection}
                    onChange={(e) => setKpiDirection(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-700"
                  >
                    <option value="higher_is_better">Artış Olumlu (Gelir, Yolcu, Çözülen Talep)</option>
                    <option value="lower_is_better">Azalış Olumlu (Şikayet, Maliyet, Bekleme Süresi)</option>
                  </select>
                </div>

                <label className="flex items-start gap-2 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={kpiComparePeriod}
                    onChange={(e) => setKpiComparePeriod(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#0B2E59] focus:ring-[#0066B2]"
                  />
                  <span className="text-xs text-slate-700 leading-snug">
                    <strong className="text-[#0B2E59]">Önceki dönemle kıyasla</strong>
                    <span className="block text-[11px] text-slate-500">
                      {dateCol
                        ? `"${formatIdentifier(dateCol)}" alanına göre eşit uzunluktaki önceki dönemle karşılaştırır.`
                        : 'Aktif çalışması için Adım 3’ten Tarih Alanı seçin.'}
                    </span>
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* Adım 3: Ölçü, Kırılım ve Sıralama */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B2E59] border-b border-slate-100 pb-2.5">
              <SlidersHorizontal size={15} className="text-[#0066B2]" />
              <span>3. Ölçü ve Kırılım Kurgusu</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Hesaplama Türü</label>
                <select
                  value={aggregation}
                  onChange={(e) => handleAggregationChange(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs font-semibold text-[#0B2E59]"
                >
                  <option value="COUNT">Kayıt Sayısı</option>
                  <option value="SUM">Toplam</option>
                  <option value="AVG">Ortalama</option>
                  <option value="MIN">En Düşük</option>
                  <option value="MAX">En Yüksek</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ölçü Alanı</label>
                <select
                  value={metricCol}
                  onChange={(e) => setMetricCol(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs font-medium text-slate-800"
                >
                  {columns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {formatIdentifier(c.name)}
                      {c.normalized_type === 'number' && !isIdColumn(c.name) ? ' (Sayı)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {showIdWarning && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-start gap-2">
                <AlertCircle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                <span>
                  Kimlik/numara alanı üzerinde <strong>{aggregation === 'SUM' ? 'Toplam' : 'Ortalama'}</strong> seçildi. Kayıt adedi için <strong>Kayıt Sayısı</strong> kullanmanız önerilir.
                </span>
              </div>
            )}

            {chartType !== 'kpi' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Gruplama (Kategori / Dönem)
                  </label>
                  <select
                    value={dimensionCol}
                    onChange={(e) => handleDimensionChange(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs font-medium text-slate-800"
                  >
                    {columns.map((c) => (
                      <option key={c.name} value={c.name}>
                        {formatIdentifier(c.name)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Sıralama kutuları tam genişlikte, metin kesilmez */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Sıralama Ölçütü</label>
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-slate-800"
                    >
                      <option value="metric">Değere Göre</option>
                      <option value="dimension">Kategori / Tarihe Göre</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Sıralama Yönü</label>
                    <select
                      value={sortDir}
                      onChange={(e) => setSortDir(e.target.value)}
                      className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-slate-800"
                    >
                      <option value="ASC">Artan (Eskiden Yeniye / A-Z)</option>
                      <option value="DESC">Azalan (Yüksekten Düşüğe)</option>
                    </select>
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Panel Tarih Filtresi Alanı (Opsiyonel)
              </label>
              <select
                value={dateCol}
                onChange={(e) => setDateCol(e.target.value)}
                className="w-full px-3 py-2 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs text-slate-700"
              >
                <option value="">Tarih alanı bağlanmadı</option>
                {columns.filter((c) => c.normalized_type === 'date').map((c) => (
                  <option key={c.name} value={c.name}>
                    {formatIdentifier(c.name)} ({TYPE_LABELS_TR[c.normalized_type]})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Adım 4: Dinamik Filtreler */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B2E59]">
                <Filter size={15} className="text-[#0066B2]" />
                <span>4. Veri Filtre Koşulları</span>
              </div>
              <button
                type="button"
                onClick={addFilter}
                className="text-xs font-semibold text-[#0066B2] hover:text-[#0B2E59] flex items-center gap-1"
              >
                <Plus size={14} /> Koşul Ekle
              </button>
            </div>

            {filters.length === 0 ? (
              <p className="text-xs text-slate-400">Filtre eklenmedi; tablodaki tüm kayıtlar analiz ediliyor.</p>
            ) : (
              <div className="space-y-2">
                {filters.map((f, idx) => (
                  <div key={idx} className="flex flex-wrap items-center gap-1.5 bg-[#F8FAFC] p-2.5 rounded-lg border border-slate-200">
                    <select
                      value={f.column}
                      onChange={(e) => updateFilter(idx, 'column', e.target.value)}
                      className="px-2 py-1.5 bg-white border border-slate-300 rounded text-xs"
                    >
                      {columns.map((c) => (
                        <option key={c.name} value={c.name}>{formatIdentifier(c.name)}</option>
                      ))}
                    </select>
                    <select
                      value={f.operator}
                      onChange={(e) => updateFilter(idx, 'operator', e.target.value)}
                      className="px-2 py-1.5 bg-white border border-slate-300 rounded text-xs font-mono"
                    >
                      <option value="eq">=</option>
                      <option value="neq">!=</option>
                      <option value="gt">&gt;</option>
                      <option value="lt">&lt;</option>
                      <option value="between">Aralık</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Değer"
                      value={f.value}
                      onChange={(e) => updateFilter(idx, 'value', e.target.value)}
                      className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded text-xs"
                    />
                    {f.operator === 'between' && (
                      <input
                        type="text"
                        placeholder="Bitiş"
                        value={f.value_end || ''}
                        onChange={(e) => updateFilter(idx, 'value_end', e.target.value)}
                        className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded text-xs"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setFilters(filters.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-[#C8102E] ml-auto p-1"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sağ Panel: Canlı Önizleme ve Kurumsal Kayıt */}
        <div className="lg:col-span-7 space-y-5 lg:sticky lg:top-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 border-t-2 border-t-[#0066B2] shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 mb-5">
              <div className="flex items-center gap-2">
                <Eye size={17} className="text-[#0066B2]" />
                <h3 className="font-bold text-[#0B2E59]">
                  {reportName.trim() || 'Canlı Rapor Önizlemesi'}
                </h3>
              </div>

              {previewData && (
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                    {previewData.rows?.length || 0} Kayıt
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                    {previewData.cached ? 'Hızlı Önbellek' : 'Güncel Veri'}
                  </span>
                </div>
              )}
            </div>

            {previewError ? (
              <div className="p-4 bg-red-50 text-[#C8102E] rounded-lg text-xs font-medium border border-red-200 flex items-center gap-2">
                <AlertCircle size={16} /> {previewError}
              </div>
            ) : (
              <ChartRenderer chartType={chartType} data={previewData} />
            )}
          </div>

          {/* Kaydet ve Panele Bağla Kartı (Hizalı ve kesilmeyen etiketler) */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <h4 className="font-bold text-[#0B2E59] text-sm border-b border-slate-100 pb-2.5">
              Raporu Kurumsal Kütüphaneye Kaydet
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Rapor Başlığı *
                </label>
                <input
                  type="text"
                  placeholder="Örn: Aylık ALO 153 Başvuru Sayısı"
                  value={reportName}
                  onChange={(e) => setReportName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Panele Ekle (Opsiyonel)
                </label>
                <select
                  value={targetDashboardId}
                  onChange={(e) => setTargetDashboardId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-700 focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
                >
                  <option value="">Yalnızca kütüphaneye kaydet</option>
                  {dashboards.map((d) => (
                    <option key={d.id} value={d.id}>{d.title}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Açıklama / Metodoloji Notu
              </label>
              <input
                type="text"
                placeholder="Raporun kapsamı ve veri güncelleme periyodu..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
              />
            </div>

            {saveStatus.text && (
              <div
                className={`p-3 rounded-lg text-xs font-medium flex items-center gap-2 border ${
                  saveStatus.type === 'error'
                    ? 'bg-red-50 text-[#C8102E] border-red-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}
              >
                {saveStatus.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
                <span>{saveStatus.text}</span>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveReport}
                className="px-6 py-2.5 bg-[#0B2E59] hover:bg-[#0066B2] text-white rounded-lg text-sm font-semibold flex items-center gap-2 shadow-sm transition disabled:opacity-50"
              >
                <Save size={16} />
                <span>{saving ? 'Kaydediliyor...' : 'Raporu Kaydet'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}