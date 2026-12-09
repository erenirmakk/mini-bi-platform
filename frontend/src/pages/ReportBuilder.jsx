import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Building2,
  CheckCircle2,
  Database,
  Edit3,
  Eye,
  Filter,
  FolderOpen,
  Hash,
  LineChart,
  MapPin,
  PieChart,
  Plus,
  Save,
  Search,
  SlidersHorizontal,
  Table2,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import ChartRenderer from '../components/ChartRenderer';
import DepartmentScopeSelect from '../components/DepartmentScopeSelect';

const CHART_TYPES = [
  { id: 'bar', label: 'Çubuk', icon: BarChart3 },
  { id: 'line', label: 'Çizgi', icon: LineChart },
  { id: 'pie', label: 'Pasta', icon: PieChart },
  { id: 'samsun_map', label: 'Harita', icon: MapPin },
  { id: 'table', label: 'Tablo', icon: Table2 },
  { id: 'kpi', label: 'KPI Kartı', icon: Hash },
];

const CHART_LABELS = {
  bar: 'Çubuk Grafik',
  line: 'Çizgi Grafik',
  pie: 'Pasta Grafik',
  samsun_map: 'Samsun İlçe Haritası',
  table: 'Veri Tablosu',
  kpi: 'KPI Kartı',
};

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
  const { user, getDepartmentName, getDepartmentPath } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const returnDashboardId = searchParams.get('returnDashboardId');
  const autoLoadedEditIdRef = useRef(null);

  const [datasources, setDatasources] = useState([]);
  const [dashboards, setDashboards] = useState([]);
  const [savedReports, setSavedReports] = useState([]);
  const [reportSearch, setReportSearch] = useState('');

  const [selectedDsId, setSelectedDsId] = useState('');
  const [tables, setTables] = useState([]);
  const [selectedTableKey, setSelectedTableKey] = useState('');

  // Düzenleme modu durumu
  const [editingReportId, setEditingReportId] = useState(null);
  const pendingEditConfigRef = useRef(null);

  // Sorgu ve görsel ayarları
  const [reportName, setReportName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState(user?.department_id ?? null);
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
  const [schemaWarning, setSchemaWarning] = useState('');
  const [saveStatus, setSaveStatus] = useState({ type: '', text: '' });
  const [saving, setSaving] = useState(false);

  const fetchSavedReports = async () => {
    try {
      const { data } = await api.get('/api/reports');
      setSavedReports(Array.isArray(data) ? data : []);
    } catch {
      setSavedReports([]);
    }
  };

  // Seçilen tabloya göre istatistiksel olarak anlamlı varsayılanları uygula
  const applySmartDefaults = (tbl) => {
    if (!tbl || !tbl.columns?.length) return;
    const cols = tbl.columns;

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

  // Kayıtlı raporun query_config ayarlarını forma yükle
  const hydrateFromQueryConfig = (cfg, loadedTables) => {
    if (!cfg || !loadedTables?.length) return;

    const exactTbl = loadedTables.find(
      (t) => t.schema_name === cfg.schema_name && t.table_name === cfg.table_name
    );
    const matchedTbl = exactTbl || loadedTables[0];
    const colNames = new Set((matchedTbl?.columns || []).map((c) => c.name));
    const warnings = [];

    if (!exactTbl && cfg.table_name) {
      warnings.push(
        `Kayıtlı "${cfg.table_name}" tablosu bu kaynakta bulunamadı; "${formatIdentifier(matchedTbl.table_name)}" tablosuna geçildi.`
      );
    }

    setSelectedTableKey(matchedTbl.full_name);

    if (cfg.metric_column && colNames.has(cfg.metric_column)) {
      setMetricCol(cfg.metric_column);
      setAggregation(cfg.aggregation || 'COUNT');
    } else {
      if (cfg.metric_column) {
        warnings.push(
          `Kayıtlı "${cfg.metric_column}" ölçü sütunu tabloda bulunmadığı için varsayılan alana geçildi.`
        );
      }
      applySmartDefaults(matchedTbl);
    }

    setDimensionCol(
      cfg.dimension_column && colNames.has(cfg.dimension_column) ? cfg.dimension_column : ''
    );
    setDateCol(cfg.date_column && colNames.has(cfg.date_column) ? cfg.date_column : '');
    setSortBy(cfg.sort_by || 'metric');
    setSortDir(cfg.sort_dir || 'DESC');
    setFilters(
      Array.isArray(cfg.filters)
        ? cfg.filters
            .filter((f) => colNames.has(f.column))
            .map((f) => ({
              column: f.column,
              operator: f.operator,
              value: f.value ?? '',
              value_end: f.value_end ?? '',
            }))
        : []
    );
    setKpiTarget(
      cfg.kpi_target !== null && cfg.kpi_target !== undefined ? String(cfg.kpi_target) : ''
    );
    setKpiUnit(cfg.kpi_unit || '');
    setKpiDirection(cfg.kpi_direction || 'higher_is_better');
    setKpiComparePeriod(Boolean(cfg.kpi_compare_period));
    setSchemaWarning(warnings.join(' '));
  };

  useEffect(() => {
    const editIdParam = searchParams.get('editReportId');

    Promise.all([
      api.get('/api/datasources'),
      api.get('/api/dashboards'),
      api.get('/api/reports'),
    ]).then(([dsRes, dashRes, repRes]) => {
      const dsList = dsRes.data || [];
      const repList = Array.isArray(repRes.data) ? repRes.data : [];
      setDatasources(dsList);
      setDashboards(dashRes.data || []);
      setSavedReports(repList);

      if (editIdParam && autoLoadedEditIdRef.current !== editIdParam) {
        const targetRep = repList.find((r) => String(r.id) === String(editIdParam));
        if (targetRep) {
          autoLoadedEditIdRef.current = editIdParam;
          setEditingReportId(targetRep.id);
          setReportName(targetRep.name || '');
          setDescription(targetRep.description || '');
          setDepartmentId(targetRep.department_id ?? null);
          setChartType(targetRep.chart_type || 'bar');
          pendingEditConfigRef.current = targetRep.query_config;
          setSelectedDsId(String(targetRep.datasource_id));
          return;
        }
      }

      if (dsList.length > 0) {
        setSelectedDsId(String(dsList[0].id));
      }
    });
  }, []);

  useEffect(() => {
    if (!selectedDsId) return;
    api.get(`/api/datasources/${selectedDsId}/schema`).then(({ data }) => {
      setTables(data);
      if (pendingEditConfigRef.current) {
        const cfg = pendingEditConfigRef.current;
        pendingEditConfigRef.current = null;
        hydrateFromQueryConfig(cfg, data);
        return;
      }
      setSchemaWarning('');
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
    setSchemaWarning('');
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

  const handleSelectChartType = (nextType) => {
    setChartType(nextType);
    if (nextType === 'samsun_map' && columns.length > 0) {
      const currentIsDistrict = /(ilce|district)/i.test(dimensionCol || '');
      if (!currentIsDistrict) {
        const districtCol = columns.find((c) => /(ilce|district)/i.test(c.name));
        if (districtCol) {
          setDimensionCol(districtCol.name);
          setSortBy('metric');
          setSortDir('DESC');
        }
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

  const resetBuilderToNew = () => {
    setEditingReportId(null);
    setReportName('');
    setDescription('');
    setDepartmentId(user?.department_id ?? null);
    setTargetDashboardId('');
    setChartType('bar');
    setKpiTarget('');
    setKpiUnit('');
    setKpiDirection('higher_is_better');
    setKpiComparePeriod(false);
    setSchemaWarning('');
    setSaveStatus({ type: '', text: '' });
    if (searchParams.get('editReportId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('editReportId');
      setSearchParams(next);
    }
    if (currentTable) {
      applySmartDefaults(currentTable);
    }
  };

  const handleEditReport = (rep) => {
    setSaveStatus({ type: '', text: '' });
    setEditingReportId(rep.id);
    setReportName(rep.name || '');
    setDescription(rep.description || '');
    setDepartmentId(rep.department_id ?? null);
    setTargetDashboardId('');
    setChartType(rep.chart_type || 'bar');

    const targetDsStr = String(rep.datasource_id);
    if (targetDsStr === String(selectedDsId) && tables.length > 0) {
      hydrateFromQueryConfig(rep.query_config, tables);
    } else {
      pendingEditConfigRef.current = rep.query_config;
      setSelectedDsId(targetDsStr);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteReport = async (rep) => {
    if (!window.confirm(`"${rep.name}" raporunu kalıcı olarak silmek istediğinize emin misiniz?`)) {
      return;
    }
    try {
      await api.delete(`/api/reports/${rep.id}`);
      if (editingReportId === rep.id) {
        resetBuilderToNew();
      }
      await fetchSavedReports();
      setSaveStatus({ type: 'success', text: `"${rep.name}" raporu silindi.` });
    } catch (err) {
      setSaveStatus({
        type: 'error',
        text: err.response?.data?.detail || 'Rapor silinemedi.',
      });
    }
  };

  const handleSaveReport = async (returnAfterSave = false) => {
    if (!reportName.trim()) {
      setSaveStatus({ type: 'error', text: 'Lütfen rapora kurumsal bir ad verin.' });
      return;
    }
    setSaving(true);
    setSaveStatus({ type: '', text: '' });
    try {
      const payload = {
        name: reportName.trim(),
        description: description.trim() || null,
        department_id: departmentId,
        datasource_id: Number(selectedDsId),
        chart_type: chartType,
        query_config: buildQueryConfig(),
      };

      let savedReport;
      if (editingReportId) {
        const { data } = await api.put(`/api/reports/${editingReportId}`, payload);
        savedReport = data;
      } else {
        const { data } = await api.post('/api/reports', payload);
        savedReport = data;
      }

      if (targetDashboardId && savedReport?.id) {
        const defaultPosition =
          chartType === 'kpi'
            ? { x: 0, y: 99, w: 4, h: 2 }
            : { x: 0, y: 99, w: 6, h: 4 };

        await api.post(`/api/dashboards/${targetDashboardId}/widgets`, {
          report_id: savedReport.id,
          position: defaultPosition,
        });
        setSaveStatus({
          type: 'success',
          text: editingReportId
            ? 'Rapor güncellendi ve seçili panele eklendi.'
            : 'Rapor kaydedildi ve seçili Daire Başkanlığı paneline eklendi.',
        });
      } else {
        setSaveStatus({
          type: 'success',
          text: editingReportId
            ? 'Rapor değişiklikleri başarıyla kaydedildi.'
            : 'Rapor kaydedildi. Yönetim Paneli ekranından dilediğiniz panele ekleyebilirsiniz.',
        });
      }

      setSchemaWarning('');
      await fetchSavedReports();

      if (returnAfterSave && returnDashboardId) {
        navigate(`/dashboards/${returnDashboardId}`);
      }
    } catch (err) {
      setSaveStatus({ type: 'error', text: err.response?.data?.detail || 'Kayıt başarısız.' });
    } finally {
      setSaving(false);
    }
  };

  const showIdWarning = aggregation !== 'COUNT' && isIdColumn(metricCol);

  const filteredReports = reportSearch.trim()
    ? savedReports.filter((r) =>
        `${r.name} ${r.description || ''} ${getDepartmentName(r.department_id)}`
          .toLocaleLowerCase('tr-TR')
          .includes(reportSearch.toLocaleLowerCase('tr-TR'))
      )
    : savedReports;

  return (
    <div className="space-y-6">
      {/* Üst Kurumsal Başlık */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 border-l-4 border-l-[#0B2E59] shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-extrabold text-[#0B2E59] tracking-tight">
              Kurumsal Rapor ve Analiz Tasarımcısı
            </h2>
            {editingReportId && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-50 text-[#C2410C] border border-orange-200">
                Düzenleme Modu (Rapor #{editingReportId})
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Veri kaynağını ve görsel tipini seçin, ölçü ve kırılımları belirleyerek birim kapsamlı rapor oluşturun veya mevcut raporları güncelleyin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {returnDashboardId && (
            <button
              type="button"
              onClick={() => navigate(`/dashboards/${returnDashboardId}`)}
              className="text-xs bg-[#0B2E59] hover:bg-[#0066B2] text-white px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition"
            >
              <ArrowLeft size={14} /> Panele Dön
            </button>
          )}
          {editingReportId && (
            <button
              type="button"
              onClick={resetBuilderToNew}
              className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition"
            >
              <X size={14} /> Yeni Rapor Moduna Dön
            </button>
          )}
          <div className="text-xs bg-sky-50 text-[#0B2E59] border border-sky-200 px-3 py-1.5 rounded-lg font-semibold flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#F37021] animate-pulse" />
            <span>Canlı Önizleme Aktif</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sol Panel: 4 Adımlı Tasarımcı */}
        <div className="lg:col-span-5 space-y-4">
          {/* Adım 1: Veri Kaynağı ve Tablo */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B2E59] border-b border-slate-100 pb-2.5">
              <Database size={15} className="text-[#0066B2]" />
              <span>
                <span className="text-[#F37021]">1.</span> Veri Kaynağı ve Tablo Seçimi
              </span>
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
                    <option key={ds.id} value={ds.id}>
                      {ds.name} ({getDepartmentName(ds.department_id)})
                    </option>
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

          {/* Adım 2: Görselleştirme Tipi */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3.5">
            <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2E59] border-b border-slate-100 pb-2.5">
              <span className="text-[#F37021]">2.</span> Görselleştirme Tipi
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs">
              {CHART_TYPES.map((v) => {
                const IconComp = v.icon;
                const active = chartType === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleSelectChartType(v.id)}
                    className={`py-2.5 px-1 rounded-xl font-semibold border flex flex-col items-center gap-1.5 transition ${
                      active
                        ? 'bg-[#0B2E59] text-white border-[#0B2E59] border-b-2 border-b-[#F37021] shadow-sm'
                        : 'bg-[#F8FAFC] text-slate-600 border-slate-200 hover:border-[#0066B2] hover:text-[#0B2E59]'
                    }`}
                  >
                    <IconComp size={16} className={active ? 'text-[#FFB380]' : ''} />
                    <span className="text-[11px]">{v.label}</span>
                  </button>
                );
              })}
            </div>

            {chartType === 'samsun_map' && (
              <div className="mt-2 pt-2.5 px-3 py-2 rounded-lg bg-sky-50/70 border border-sky-100 text-[11px] text-[#0B2E59] flex items-center gap-2">
                <MapPin size={14} className="text-[#F37021] shrink-0" />
                <span>
                  {/(ilce|district)/i.test(dimensionCol || '') ? (
                    <>
                      <strong>Samsun 17 İlçe Haritası:</strong> Veriler{' '}
                      <strong>{formatIdentifier(dimensionCol)}</strong> sütunu üzerinden 17 ilçe poligonuna eşleniyor.
                    </>
                  ) : (
                    <>
                      <strong>Samsun İlçeler Haritası:</strong> Harita dağılımı için aşağıdaki{' '}
                      <strong>Gruplama</strong> alanından ilçe bilgisini içeren sütunu seçin.
                    </>
                  )}
                </span>
              </div>
            )}

            {chartType === 'kpi' && (
              <div className="mt-2 pt-3 space-y-3 bg-sky-50/60 p-3.5 rounded-xl border border-sky-100">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B2E59]">
                  <Target size={14} className="text-[#F37021]" />
                  <span>KPI Hedef &amp; Dönem Kıyaslama</span>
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
              <span>
                <span className="text-[#F37021]">3.</span> Ölçü ve Kırılım Kurgusu
              </span>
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
                <span>
                  <span className="text-[#F37021]">4.</span> Veri Filtre Koşulları
                </span>
              </div>
              <button
                type="button"
                onClick={addFilter}
                className="text-xs font-semibold text-[#0066B2] hover:text-[#F37021] flex items-center gap-1 transition"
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

            {schemaWarning && (
              <div className="mb-4 p-3 bg-amber-50 text-amber-900 rounded-lg text-xs font-medium border border-amber-200 flex items-start gap-2">
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                <span>{schemaWarning} Lütfen doğru veri kaynağını ve ölçü alanını seçip kaydedin.</span>
              </div>
            )}

            {previewError ? (
              <div className="p-4 bg-red-50 text-[#C8102E] rounded-lg text-xs font-medium border border-red-200 flex items-center gap-2">
                <AlertCircle size={16} /> {previewError}
              </div>
            ) : (
              <ChartRenderer chartType={chartType} data={previewData} />
            )}
          </div>

          {/* Kaydet / Güncelle Kartı */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h4 className="font-bold text-[#0B2E59] text-sm flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#F37021]" />
                <span>
                  {editingReportId
                    ? 'Mevcut Raporu Güncelle'
                    : 'Raporu Kurumsal Kütüphaneye Kaydet'}
                </span>
              </h4>
              {editingReportId && (
                <button
                  type="button"
                  onClick={resetBuilderToNew}
                  className="text-xs font-semibold text-slate-500 hover:text-[#C8102E]"
                >
                  Düzenlemeyi İptal Et
                </button>
              )}
            </div>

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

              <DepartmentScopeSelect
                value={departmentId}
                onChange={setDepartmentId}
                label="Birim Kapsamı (Erişim Yetkisi)"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Panele Ekle (Opsiyonel)
                </label>
                <select
                  value={targetDashboardId}
                  onChange={(e) => setTargetDashboardId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-700 focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
                >
                  <option value="">
                    {editingReportId ? 'Panel yerleşimini değiştirme' : 'Yalnızca kütüphaneye kaydet'}
                  </option>
                  {dashboards.map((d) => (
                    <option key={d.id} value={d.id}>{d.title}</option>
                  ))}
                </select>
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

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              {editingReportId && (
                <button
                  type="button"
                  onClick={resetBuilderToNew}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-semibold transition"
                >
                  Vazgeç
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveReport(false)}
                className="px-5 py-2.5 bg-[#0B2E59] hover:bg-[#0066B2] text-white rounded-lg text-sm font-semibold flex items-center gap-2 shadow-sm transition disabled:opacity-50"
              >
                <Save size={16} />
                <span>
                  {saving
                    ? 'Kaydediliyor...'
                    : editingReportId
                    ? 'Değişiklikleri Kaydet'
                    : 'Raporu Kaydet'}
                </span>
              </button>
              {editingReportId && returnDashboardId && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveReport(true)}
                  className="px-5 py-2.5 bg-[#F37021] hover:bg-[#d95f16] text-white rounded-lg text-sm font-semibold flex items-center gap-2 shadow-sm transition disabled:opacity-50"
                >
                  <CheckCircle2 size={16} />
                  <span>Kaydet ve Panele Dön</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* KAYITLI RAPOR KÜTÜPHANESİ (LİSTELEME, DÜZENLEME, SİLME) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FolderOpen size={18} className="text-[#F37021]" />
            <div>
              <h3 className="font-bold text-[#0B2E59] text-base">
                Kayıtlı Rapor Kütüphanesi ({savedReports.length})
              </h3>
              <p className="text-xs text-slate-500">
                Mevcut raporların sorgu kurgusunu, görsel tipini ve birim erişim kapsamını yönetin.
              </p>
            </div>
          </div>

          <div className="relative w-full sm:w-72">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={reportSearch}
              onChange={(e) => setReportSearch(e.target.value)}
              placeholder="Rapor adı veya birim ara..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
              <tr>
                <th className="px-5 py-3 font-semibold">Rapor Adı</th>
                <th className="px-4 py-3 font-semibold">Görsel Tipi</th>
                <th className="px-4 py-3 font-semibold">Birim Kapsamı</th>
                <th className="px-4 py-3 font-semibold">Veri Kaynağı</th>
                <th className="px-5 py-3 text-right font-semibold">İşlemler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredReports.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-400">
                    Kayıtlı rapor bulunamadı. Yukarıdaki tasarımcıdan ilk raporunuzu oluşturun.
                  </td>
                </tr>
              ) : (
                filteredReports.map((rep) => {
                  const isScoped = rep.department_id !== null && rep.department_id !== undefined;
                  const canEditRow =
                    isAdmin || user?.role === 'analyst' || rep.created_by === user?.id;
                  const isBeingEdited = editingReportId === rep.id;

                  return (
                    <tr
                      key={rep.id}
                      className={`transition ${
                        isBeingEdited ? 'bg-orange-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-5 py-3">
                        <div className="font-bold text-[#0B2E59] text-sm">{rep.name}</div>
                        {rep.description && (
                          <div className="text-[11px] text-slate-500 truncate max-w-md">
                            {rep.description}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded bg-sky-50 text-[#0066B2] border border-sky-200 font-semibold">
                          {CHART_LABELS[rep.chart_type] || rep.chart_type}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          title={getDepartmentPath(rep.department_id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-semibold ${
                            isScoped
                              ? 'bg-orange-50 text-[#C2410C] border-orange-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          <Building2
                            size={11}
                            className={isScoped ? 'text-[#F37021]' : 'text-slate-500'}
                          />
                          {getDepartmentName(rep.department_id)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600 font-medium">
                        {rep.datasource_name || `Kaynak #${rep.datasource_id}`}
                      </td>
                      <td className="px-5 py-3 text-right space-x-2 whitespace-nowrap">
                        {canEditRow && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleEditReport(rep)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold transition"
                            >
                              <Edit3 size={12} /> Düzenle
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteReport(rep)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-[#C8102E] border border-red-200 font-semibold transition"
                            >
                              <Trash2 size={12} /> Sil
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}