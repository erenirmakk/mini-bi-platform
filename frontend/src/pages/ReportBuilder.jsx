import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowUpNarrowWide,
  BarChart3,
  Building2,
  Calculator,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Columns,
  Database,
  Edit3,
  Eye,
  FileSpreadsheet,
  Filter,
  FolderOpen,
  GripVertical,
  Hash,
  Layers,
  LineChart,
  Link2,
  Loader2,
  MapPin,
  PieChart,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Star,
  Table2,
  Target,
  ToggleLeft,
  Trash2,
  Type,
  Wand2,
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
  { id: 'kpi', label: 'KPI', icon: Hash },
];

const CHART_LABELS = {
  bar: 'Çubuk Grafik',
  line: 'Çizgi Grafik',
  pie: 'Pasta Grafik',
  samsun_map: 'Samsun İlçe Haritası',
  table: 'Veri Tablosu',
  kpi: 'KPI Kartı',
};

const AGG_OPTIONS = [
  { value: 'SUM', label: 'Toplam', short: 'TOPLAM' },
  { value: 'COUNT', label: 'Kayıt Sayısı', short: 'SAYIM' },
  { value: 'AVG', label: 'Ortalama', short: 'ORT' },
  { value: 'MIN', label: 'En Düşük', short: 'MİN' },
  { value: 'MAX', label: 'En Yüksek', short: 'MAKS' },
];

const JOIN_TYPE_OPTIONS = [
  { value: 'LEFT', label: 'LEFT JOIN (Ana tablo korunur)' },
  { value: 'INNER', label: 'INNER JOIN (Yalnızca eşleşenler)' },
  { value: 'RIGHT', label: 'RIGHT JOIN (Sağ tablo korunur)' },
];

const CALC_OPERATOR_OPTIONS = [
  { value: 'ratio_pct', label: 'Oran (%) — (A / B) × 100', symbol: '% /' },
  { value: 'div', label: 'Bölüm (A / B)', symbol: '÷' },
  { value: 'sub', label: 'Fark (A - B)', symbol: '-' },
  { value: 'add', label: 'Toplam (A + B)', symbol: '+' },
  { value: 'mul', label: 'Çarpım (A × B)', symbol: '×' },
];

const LIMIT_OPTIONS = [
  { value: 10, label: 'İlk 10' },
  { value: 20, label: 'İlk 20' },
  { value: 50, label: 'İlk 50' },
  { value: 100, label: 'Tümü (100)' },
];

const DATE_GRANULARITY_OPTIONS = [
  { value: '', label: 'Ham', titleLabel: '' },
  { value: 'day', label: 'Gün', titleLabel: 'Günlük' },
  { value: 'week', label: 'Hafta', titleLabel: 'Haftalık' },
  { value: 'month', label: 'Ay', titleLabel: 'Aylık' },
  { value: 'quarter', label: 'Çeyrek', titleLabel: 'Çeyreklik' },
  { value: 'year', label: 'Yıl', titleLabel: 'Yıllık' },
];

const MAX_EXTRA_METRICS = 4;
const MAX_JOINS = 3;
const MAX_CALCULATED_METRICS = 4;

const PUBLISH_STATUS_META = {
  draft: {
    label: 'Taslak',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  published: {
    label: 'Yayında',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  archived: {
    label: 'Arşiv',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-300',
  },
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
  konusu: 'Konusu',
  talep: 'Talep',
  sikayet: 'Şikayet',
  cozum: 'Çözüm',
  hat: 'Hat',
  yolcu: 'Yolcu',
  gelir: 'Gelir',
  gider: 'Gider',
  butce: 'Bütçe',
  yatirim: 'Yatırım',
  proje: 'Proje',
  yil: 'Yıl',
  ay: 'Ay',
  gun: 'Gün',
  alo153: 'ALO 153',
  harcanan: 'Harcanan',
  ayrilan: 'Ayrılan',
  tamamlanma: 'Tamamlanma',
  orani: 'Oranı',
  memnuniyet: 'Memnuniyet',
  puani: 'Puanı',
  sefer: 'Sefer',
  arac: 'Araç',
};

const TYPE_META = {
  number: {
    label: 'Sayı',
    icon: Hash,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  date: {
    label: 'Tarih',
    icon: Calendar,
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  boolean: {
    label: 'Evet/Hayır',
    icon: ToggleLeft,
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  text: {
    label: 'Metin',
    icon: Type,
    badgeClass: 'bg-sky-50 text-[#0066B2] border-sky-200',
  },
};

const isIdColumn = (name) => {
  const clean = String(name || '').includes('.') ? String(name).split('.').pop() : String(name || '');
  return /(^id$|_id$|^no$|_no$)/i.test(clean);
};
const isDistrictColumn = (name) => /(ilce|district)/i.test(name || '');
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

const formatColRefLabel = (ref) => {
  if (!ref) return '';
  if (String(ref).includes('.')) {
    const [alias, col] = String(ref).split('.');
    return `${formatIdentifier(col)} (${alias})`;
  }
  return formatIdentifier(ref);
};

const getTableDisplayName = (tbl) => {
  if (!tbl) return '';
  if (tbl.display_name && tbl.display_name !== tbl.table_name) {
    return tbl.display_name;
  }
  return formatIdentifier(tbl.table_name);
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

  // Veri kaynağı ve tablo/sayfa ağacı
  const [selectedDsId, setSelectedDsId] = useState('');
  const [tables, setTables] = useState([]);
  const [selectedTableKey, setSelectedTableKey] = useState('');
  const [expandedTables, setExpandedTables] = useState({});
  const [fieldSearch, setFieldSearch] = useState('');

  // Canlı Excel/Tablo önizleme (ham veriler)
  const [workspaceView, setWorkspaceView] = useState('split'); // 'chart' | 'split' | 'data'
  const [rawPreview, setRawPreview] = useState(null);
  const [rawPreviewLoading, setRawPreviewLoading] = useState(false);
  const [rawPreviewError, setRawPreviewError] = useState('');

  // Sürükle-bırak durumları
  const [draggingField, setDraggingField] = useState(null); // { tableKey, column }
  const [activeDropZone, setActiveDropZone] = useState(null);
  const [uxToast, setUxToast] = useState('');

  // Filtre benzersiz değer önerileri cache
  const [distinctCache, setDistinctCache] = useState({});

  // Düzenleme modu
  const [editingReportId, setEditingReportId] = useState(null);
  const pendingEditConfigRef = useRef(null);

  // Paket 3B: Tablo Birleştirme (Visual JOIN) & Hesaplanmış Metrikler
  const [joins, setJoins] = useState([]); // [{ schema_name, table_name, join_type, left_column, right_column }]
  const [showJoinPanel, setShowJoinPanel] = useState(false);
  const [draftJoinTableKey, setDraftJoinTableKey] = useState('');
  const [draftJoinType, setDraftJoinType] = useState('LEFT');
  const [draftJoinLeftCol, setDraftJoinLeftCol] = useState('');
  const [draftJoinRightCol, setDraftJoinRightCol] = useState('');

  const [calculatedMetrics, setCalculatedMetrics] = useState([]);
  const [showCalcPanel, setShowCalcPanel] = useState(false);
  const [draftCalc, setDraftCalc] = useState({
    label: '',
    left_column: '',
    left_agg: 'SUM',
    operator: 'ratio_pct',
    right_type: 'column',
    right_column: '',
    right_agg: 'SUM',
    right_constant: '100',
    use_as_primary: false,
  });

  // Sorgu ve görsel ayarları
  const [reportName, setReportName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState(user?.department_id ?? null);
  const [reportStatus, setReportStatus] = useState('draft');
  const [statusChangingId, setStatusChangingId] = useState(null);
  const [targetDashboardId, setTargetDashboardId] = useState('');
  const [chartType, setChartType] = useState('bar');
  const [metricCol, setMetricCol] = useState('');
  const [aggregation, setAggregation] = useState('COUNT');
  const [extraMetrics, setExtraMetrics] = useState([]); // [{ column, aggregation }]
  const [dimensionCol, setDimensionCol] = useState('');
  const [dateGranularity, setDateGranularity] = useState('');
  const [seriesCol, setSeriesCol] = useState('');
  const [stacked, setStacked] = useState(false);
  const [dateCol, setDateCol] = useState('');
  const [sortBy, setSortBy] = useState('metric');
  const [sortDir, setSortDir] = useState('DESC');
  const [rowLimit, setRowLimit] = useState(20);
  const [filters, setFilters] = useState([]);

  // KPI hedef ve kıyaslama
  const [kpiTarget, setKpiTarget] = useState('');
  const [kpiUnit, setKpiUnit] = useState('');
  const [kpiDirection, setKpiDirection] = useState('higher_is_better');
  const [kpiComparePeriod, setKpiComparePeriod] = useState(false);

  // Canlı grafik önizleme
  const [previewData, setPreviewData] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [schemaWarning, setSchemaWarning] = useState('');
  const [saveStatus, setSaveStatus] = useState({ type: '', text: '' });
  const [saving, setSaving] = useState(false);

  const supportsMultiSeries = chartType === 'bar' || chartType === 'line' || chartType === 'table';

  const notifyUx = (msg) => {
    setUxToast(msg);
    setTimeout(() => setUxToast(''), 3200);
  };

  const fetchSavedReports = async () => {
    try {
      const { data } = await api.get('/api/reports');
      setSavedReports(Array.isArray(data) ? data : []);
    } catch {
      setSavedReports([]);
    }
  };

  const currentTable = useMemo(
    () => tables.find((t) => t.full_name === selectedTableKey) || null,
    [tables, selectedTableKey]
  );

  // JOIN ile bağlı tabloların alias eşleşmesi (full_name -> "j1", "j2", ...)
  const joinedTableAliasMap = useMemo(() => {
    const map = {};
    joins.forEach((j, idx) => {
      const key = `${j.schema_name}.${j.table_name}`;
      if (!map[key]) {
        map[key] = `j${idx + 1}`;
      }
    });
    return map;
  }, [joins]);

  // Ana tablo + tüm bağlı (JOIN) tabloların birleşik sütun listesi
  const allColumns = useMemo(() => {
    const list = [];
    if (currentTable?.columns) {
      currentTable.columns.forEach((c) => {
        list.push({
          ...c,
          ref: c.name,
          tableRef: currentTable,
          joinAlias: null,
          displayLabel: formatIdentifier(c.name),
        });
      });
    }
    joins.forEach((j, idx) => {
      const alias = `j${idx + 1}`;
      const tbl = tables.find(
        (t) => t.schema_name === j.schema_name && t.table_name === j.table_name
      );
      if (tbl?.columns) {
        tbl.columns.forEach((c) => {
          list.push({
            ...c,
            ref: `${alias}.${c.name}`,
            tableRef: tbl,
            joinAlias: alias,
            displayLabel: `${formatIdentifier(c.name)} (${alias}: ${getTableDisplayName(tbl)})`,
          });
        });
      }
    });
    return list;
  }, [currentTable, joins, tables]);

  const columns = currentTable?.columns || [];

  const getColumnMetaByRef = (ref) => allColumns.find((c) => c.ref === ref) || null;

  const isDateDimension = useMemo(() => {
    if (!dimensionCol) return false;
    return getColumnMetaByRef(dimensionCol)?.normalized_type === 'date';
  }, [allColumns, dimensionCol]);

  const primaryCalcMetric = useMemo(
    () => calculatedMetrics.find((c) => c.use_as_primary) || null,
    [calculatedMetrics]
  );

  // JOIN oluşturma formu için mevcut tablo dışındaki aday tablolar
  const joinCandidateTables = useMemo(
    () => tables.filter((t) => t.full_name !== selectedTableKey),
    [tables, selectedTableKey]
  );

  const selectedDraftJoinTable = useMemo(
    () => tables.find((t) => t.full_name === draftJoinTableKey) || null,
    [tables, draftJoinTableKey]
  );

  // Sütunun benzersiz değerlerini filtre autocomplete için yükle (JOIN tabloları dahil)
  const ensureDistinctValues = async (tblOrNull, colRef) => {
    if (!selectedDsId || !colRef) return;
    let targetTbl = tblOrNull;
    let rawColName = colRef;

    if (String(colRef).includes('.')) {
      const [alias, colName] = String(colRef).split('.');
      rawColName = colName;
      const idx = Number(alias.replace(/^j/, '')) - 1;
      const jSpec = joins[idx];
      if (jSpec) {
        targetTbl = tables.find(
          (t) => t.schema_name === jSpec.schema_name && t.table_name === jSpec.table_name
        );
      }
    }
    if (!targetTbl) return;

    const cacheKey = `${selectedDsId}::${targetTbl.full_name}::${rawColName}`;
    if (distinctCache[cacheKey]) return;
    try {
      const { data } = await api.get(`/api/datasources/${selectedDsId}/distinct-values`, {
        params: {
          schema_name: targetTbl.schema_name,
          table_name: targetTbl.table_name,
          column_name: rawColName,
          limit: 50,
        },
      });
      setDistinctCache((prev) => ({
        ...prev,
        [cacheKey]: Array.isArray(data.values) ? data.values : [],
      }));
    } catch {
      // sessiz geç
    }
  };

  // Seçilen tabloya göre akıllı varsayılanları uygula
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
    setDateGranularity(dimCol?.normalized_type === 'date' ? 'month' : '');

    if (isTimeLikeColumn(dimCol)) {
      setSortBy('dimension');
      setSortDir('ASC');
    } else {
      setSortBy('metric');
      setSortDir('DESC');
    }

    const dtCol = cols.find((c) => c.normalized_type === 'date');
    setDateCol(dtCol?.name || '');
    setJoins([]);
    setCalculatedMetrics([]);
    setExtraMetrics([]);
    setSeriesCol('');
    setStacked(false);
    setFilters([]);
  };

  const hydrateFromQueryConfig = (cfg, loadedTables) => {
    if (!cfg || !loadedTables?.length) return;

    const exactTbl = loadedTables.find(
      (t) => t.schema_name === cfg.schema_name && t.table_name === cfg.table_name
    );
    const matchedTbl = exactTbl || loadedTables[0];
    const warnings = [];

    if (!exactTbl && cfg.table_name) {
      warnings.push(
        `Kayıtlı "${cfg.table_name}" tablosu bu kaynakta bulunamadı; "${getTableDisplayName(matchedTbl)}" tablosuna geçildi.`
      );
    }

    // JOIN kayıtlarını doğrula ve yükle
    const validJoins = [];
    const expandedInit = { [matchedTbl.full_name]: true };
    const validColRefs = new Set((matchedTbl?.columns || []).map((c) => c.name));
    const colTypeByRef = {};
    (matchedTbl?.columns || []).forEach((c) => {
      colTypeByRef[c.name] = c.normalized_type;
    });

    if (Array.isArray(cfg.joins)) {
      cfg.joins.slice(0, MAX_JOINS).forEach((j) => {
        const rightTbl = loadedTables.find(
          (t) => t.schema_name === j.schema_name && t.table_name === j.table_name
        );
        if (rightTbl) {
          const alias = `j${validJoins.length + 1}`;
          validJoins.push({
            schema_name: j.schema_name,
            table_name: j.table_name,
            join_type: j.join_type || 'LEFT',
            left_column: j.left_column,
            right_column: j.right_column,
          });
          expandedInit[rightTbl.full_name] = true;
          rightTbl.columns.forEach((c) => {
            const ref = `${alias}.${c.name}`;
            validColRefs.add(ref);
            colTypeByRef[ref] = c.normalized_type;
          });
        }
      });
    }

    setSelectedTableKey(matchedTbl.full_name);
    setExpandedTables(expandedInit);
    setJoins(validJoins);
    setShowJoinPanel(validJoins.length > 0);

    if (cfg.metric_column && validColRefs.has(cfg.metric_column)) {
      setMetricCol(cfg.metric_column);
      setAggregation(cfg.aggregation || 'COUNT');
    } else {
      if (cfg.metric_column) {
        warnings.push(
          `Kayıtlı "${cfg.metric_column}" ölçü sütunu bulunamadığı için varsayılan alana geçildi.`
        );
      }
      applySmartDefaults(matchedTbl);
    }

    const resolvedDim =
      cfg.dimension_column && validColRefs.has(cfg.dimension_column) ? cfg.dimension_column : '';
    setDimensionCol(resolvedDim);
    setDateGranularity(
      colTypeByRef[resolvedDim] === 'date' && cfg.date_granularity ? cfg.date_granularity : ''
    );

    setSeriesCol(
      cfg.series_column && validColRefs.has(cfg.series_column) ? cfg.series_column : ''
    );
    setStacked(Boolean(cfg.stacked));

    const loadedExtras = Array.isArray(cfg.extra_metrics)
      ? cfg.extra_metrics
          .filter((em) => em?.column && validColRefs.has(em.column))
          .slice(0, MAX_EXTRA_METRICS)
          .map((em) => ({
            column: em.column,
            aggregation: em.aggregation || 'SUM',
          }))
      : [];
    setExtraMetrics(loadedExtras);

    const loadedCalcs = Array.isArray(cfg.calculated_metrics)
      ? cfg.calculated_metrics
          .filter(
            (cm) =>
              cm?.label &&
              validColRefs.has(cm.left_column) &&
              (cm.right_type === 'constant' || validColRefs.has(cm.right_column))
          )
          .slice(0, MAX_CALCULATED_METRICS)
      : [];
    setCalculatedMetrics(loadedCalcs);

    setDateCol(cfg.date_column && validColRefs.has(cfg.date_column) ? cfg.date_column : '');
    setSortBy(cfg.sort_by || 'metric');
    setSortDir(cfg.sort_dir || 'DESC');
    setRowLimit(Number(cfg.limit) || 20);

    const loadedFilters = Array.isArray(cfg.filters)
      ? cfg.filters
          .filter((f) => validColRefs.has(f.column))
          .map((f) => ({
            column: f.column,
            operator: f.operator,
            value: f.value ?? '',
            value_end: f.value_end ?? '',
          }))
      : [];
    setFilters(loadedFilters);
    loadedFilters.forEach((f) => ensureDistinctValues(matchedTbl, f.column));

    setKpiTarget(
      cfg.kpi_target !== null && cfg.kpi_target !== undefined ? String(cfg.kpi_target) : ''
    );
    setKpiUnit(cfg.kpi_unit || '');
    setKpiDirection(cfg.kpi_direction || 'higher_is_better');
    setKpiComparePeriod(Boolean(cfg.kpi_compare_period));
    setSchemaWarning(warnings.join(' '));
  };

  // İlk yükleme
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
          setReportStatus(targetRep.status || 'draft');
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

  // Veri kaynağı değişince tüm sayfaları/tabloları keşfet
  useEffect(() => {
    if (!selectedDsId) return;
    setRawPreview(null);
    api.get(`/api/datasources/${selectedDsId}/schema`).then(({ data }) => {
      const list = Array.isArray(data) ? data : [];
      setTables(list);
      if (pendingEditConfigRef.current) {
        const cfg = pendingEditConfigRef.current;
        pendingEditConfigRef.current = null;
        hydrateFromQueryConfig(cfg, list);
        return;
      }
      setSchemaWarning('');
      if (list.length > 0) {
        const firstTbl = list[0];
        setSelectedTableKey(firstTbl.full_name);
        setExpandedTables({ [firstTbl.full_name]: true });
        applySmartDefaults(firstTbl);
      } else {
        setSelectedTableKey('');
      }
    });
  }, [selectedDsId]);

  // Seçili sayfa/tablo değiştiğinde canlı ham veri önizlemesini çek
  useEffect(() => {
    if (!selectedDsId || !currentTable) {
      setRawPreview(null);
      setRawPreviewError('');
      return;
    }
    let cancelled = false;
    setRawPreviewLoading(true);
    setRawPreviewError('');
    api
      .get(`/api/datasources/${selectedDsId}/table-preview`, {
        params: {
          schema_name: currentTable.schema_name,
          table_name: currentTable.table_name,
          limit: 20,
        },
      })
      .then(({ data }) => {
        if (!cancelled) setRawPreview(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setRawPreview(null);
          setRawPreviewError(err.response?.data?.detail || 'Veri önizlemesi yüklenemedi.');
        }
      })
      .finally(() => {
        if (!cancelled) setRawPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDsId, currentTable?.full_name]);

  // JOIN oluşturma paneli açıldığında veya hedef tablo değiştiğinde ortak anahtar sütununu otomatik tahmin et
  const prepareJoinDefaults = (targetFullName) => {
    setDraftJoinTableKey(targetFullName);
    const rightTbl = tables.find((t) => t.full_name === targetFullName);
    if (!rightTbl || !allColumns.length) {
      setDraftJoinLeftCol('');
      setDraftJoinRightCol('');
      return;
    }
    const rightColNames = new Set(rightTbl.columns.map((c) => c.name));
    // Önce birebir aynı sütun adını ara (örn. ilce, birim_kodu, mudurluk)
    const commonMatch = allColumns.find((lc) => rightColNames.has(lc.name));
    if (commonMatch) {
      setDraftJoinLeftCol(commonMatch.ref);
      setDraftJoinRightCol(commonMatch.name);
    } else {
      setDraftJoinLeftCol(allColumns[0]?.ref || '');
      setDraftJoinRightCol(rightTbl.columns[0]?.name || '');
    }
  };

  const handleOpenJoinPanel = () => {
    const nextOpen = !showJoinPanel;
    setShowJoinPanel(nextOpen);
    if (nextOpen && joinCandidateTables.length > 0 && !draftJoinTableKey) {
      prepareJoinDefaults(joinCandidateTables[0].full_name);
    }
  };

  const handleAddJoin = () => {
    if (!selectedDraftJoinTable || !draftJoinLeftCol || !draftJoinRightCol) {
      notifyUx('Lütfen birleştirilecek tablo ve eşleşme sütunlarını seçin.');
      return;
    }
    if (joins.length >= MAX_JOINS) {
      notifyUx(`En fazla ${MAX_JOINS} tablo birleştirilebilir.`);
      return;
    }
    const nextJoin = {
      schema_name: selectedDraftJoinTable.schema_name,
      table_name: selectedDraftJoinTable.table_name,
      join_type: draftJoinType,
      left_column: draftJoinLeftCol,
      right_column: draftJoinRightCol,
    };
    const nextAlias = `j${joins.length + 1}`;
    setJoins((prev) => [...prev, nextJoin]);
    setExpandedTables((prev) => ({ ...prev, [selectedDraftJoinTable.full_name]: true }));
    notifyUx(`"${getTableDisplayName(selectedDraftJoinTable)}" (${nextAlias}) tabloya bağlandı.`);
  };

  const handleRemoveJoin = (idxToRemove) => {
    // j{k} aliasları kayacağından bağlı referansları güvenli şekilde temizle
    const isJoinedRef = (ref) => typeof ref === 'string' && /^j\d+\./.test(ref);
    setJoins((prev) => prev.filter((_, i) => i !== idxToRemove));
    if (isJoinedRef(metricCol) && currentTable?.columns?.[0]) {
      setMetricCol(currentTable.columns[0].name);
    }
    if (isJoinedRef(dimensionCol)) setDimensionCol('');
    if (isJoinedRef(seriesCol)) setSeriesCol('');
    if (isJoinedRef(dateCol)) setDateCol('');
    setExtraMetrics((prev) => prev.filter((em) => !isJoinedRef(em.column)));
    setFilters((prev) => prev.filter((f) => !isJoinedRef(f.column)));
    setCalculatedMetrics((prev) =>
      prev.filter(
        (cm) => !isJoinedRef(cm.left_column) && (cm.right_type === 'constant' || !isJoinedRef(cm.right_column))
      )
    );
    notifyUx('Tablo bağlantısı kaldırıldı.');
  };

  // Hesaplanmış Metrik Paneli
  const handleOpenCalcPanel = () => {
    const nextOpen = !showCalcPanel;
    setShowCalcPanel(nextOpen);
    if (nextOpen && !draftCalc.left_column && allColumns.length > 0) {
      const nums = allColumns.filter((c) => c.normalized_type === 'number' && !isIdColumn(c.name));
      const firstNum = nums[0]?.ref || allColumns[0].ref;
      const secondNum = nums[1]?.ref || firstNum;
      setDraftCalc((prev) => ({
        ...prev,
        left_column: firstNum,
        right_column: secondNum,
        left_agg: nums[0] ? 'SUM' : 'COUNT',
        right_agg: nums[1] || nums[0] ? 'SUM' : 'COUNT',
      }));
    }
  };

  const handleAddCalculatedMetric = () => {
    if (calculatedMetrics.length >= MAX_CALCULATED_METRICS) {
      notifyUx(`En fazla ${MAX_CALCULATED_METRICS} hesaplanmış metrik eklenebilir.`);
      return;
    }
    const trimmedLabel = draftCalc.label.trim();
    if (!trimmedLabel) {
      notifyUx('Lütfen hesaplanmış metrik için bir ad yazın (örn: Gerçekleşme Oranı %).');
      return;
    }
    if (!draftCalc.left_column) {
      notifyUx('Lütfen sol ölçü sütununu seçin.');
      return;
    }
    if (draftCalc.right_type === 'column' && !draftCalc.right_column) {
      notifyUx('Lütfen sağ ölçü sütununu seçin.');
      return;
    }
    if (draftCalc.right_type === 'constant' && (draftCalc.right_constant === '' || Number.isNaN(Number(draftCalc.right_constant)))) {
      notifyUx('Lütfen geçerli bir sabit sayı girin.');
      return;
    }

    const newItem = {
      label: trimmedLabel,
      left_column: draftCalc.left_column,
      left_agg: draftCalc.left_agg,
      operator: draftCalc.operator,
      right_type: draftCalc.right_type,
      right_column: draftCalc.right_type === 'column' ? draftCalc.right_column : null,
      right_agg: draftCalc.right_agg,
      right_constant:
        draftCalc.right_type === 'constant' ? Number(draftCalc.right_constant) : null,
      use_as_primary: Boolean(draftCalc.use_as_primary),
    };

    setCalculatedMetrics((prev) => {
      const normalizedPrev = newItem.use_as_primary
        ? prev.map((c) => ({ ...c, use_as_primary: false }))
        : prev;
      return [...normalizedPrev, newItem];
    });
    if (!newItem.use_as_primary && seriesCol) {
      setSeriesCol('');
    }
    setDraftCalc((prev) => ({ ...prev, label: '', use_as_primary: false }));
    setShowCalcPanel(false);
    notifyUx(`"${trimmedLabel}" hesaplanmış metriği eklendi.`);
  };

  const handleToggleCalcPrimary = (idx) => {
    setCalculatedMetrics((prev) =>
      prev.map((c, i) => ({
        ...c,
        use_as_primary: i === idx ? !c.use_as_primary : false,
      }))
    );
  };

  // Tablo değiştirme
  const switchToTable = (tbl, preserveRole, droppedCol) => {
    if (!tbl) return;
    setSchemaWarning('');
    setSelectedTableKey(tbl.full_name);
    setExpandedTables((prev) => ({ ...prev, [tbl.full_name]: true }));

    const cols = tbl.columns || [];
    const dtCol = cols.find((c) => c.normalized_type === 'date');
    setDateCol(preserveRole === 'date' ? droppedCol.name : dtCol?.name || '');
    setJoins([]);
    setCalculatedMetrics([]);
    setExtraMetrics([]);
    setSeriesCol('');
    setStacked(false);
    setFilters([]);

    if ((preserveRole === 'metric' || preserveRole === 'extra_metric') && droppedCol) {
      setMetricCol(droppedCol.name);
      const isNum = droppedCol.normalized_type === 'number' && !isIdColumn(droppedCol.name);
      setAggregation(isNum ? 'SUM' : 'COUNT');
      const dimCol =
        cols.find((c) => c.name !== droppedCol.name && c.normalized_type === 'text' && !isIdColumn(c.name)) ||
        cols.find((c) => c.name !== droppedCol.name) ||
        droppedCol;
      setDimensionCol(dimCol?.name || '');
      setDateGranularity(dimCol?.normalized_type === 'date' ? 'month' : '');
      setSortBy(isTimeLikeColumn(dimCol) ? 'dimension' : 'metric');
      setSortDir(isTimeLikeColumn(dimCol) ? 'ASC' : 'DESC');
    } else if (preserveRole === 'dimension' && droppedCol) {
      setDimensionCol(droppedCol.name);
      setDateGranularity(droppedCol.normalized_type === 'date' ? 'month' : '');
      setSortBy(isTimeLikeColumn(droppedCol) ? 'dimension' : 'metric');
      setSortDir(isTimeLikeColumn(droppedCol) ? 'ASC' : 'DESC');
      const numCol = cols.find(
        (c) => c.name !== droppedCol.name && c.normalized_type === 'number' && !isIdColumn(c.name)
      );
      if (numCol) {
        setMetricCol(numCol.name);
        setAggregation('SUM');
      } else {
        setMetricCol(droppedCol.name);
        setAggregation('COUNT');
      }
    } else if (preserveRole === 'series' && droppedCol) {
      applySmartDefaults(tbl);
      setSeriesCol(droppedCol.name);
      if (!supportsMultiSeries) setChartType('bar');
    } else if (preserveRole === 'filter' && droppedCol) {
      applySmartDefaults(tbl);
      setFilters([{ column: droppedCol.name, operator: 'eq', value: '', value_end: '' }]);
      ensureDistinctValues(tbl, droppedCol.name);
    } else {
      applySmartDefaults(tbl);
    }

    notifyUx(`"${getTableDisplayName(tbl)}" sayfasına geçildi.`);
  };

  // --- Sürükle & Bırak Mantığı ---
  const handleFieldDragStart = (e, tbl, col) => {
    const payload = { tableKey: tbl.full_name, column: col };
    setDraggingField(payload);
    try {
      e.dataTransfer.setData('application/json', JSON.stringify(payload));
      e.dataTransfer.effectAllowed = 'copy';
    } catch {
      // ignore
    }
  };

  const handleFieldDragEnd = () => {
    setDraggingField(null);
    setActiveDropZone(null);
  };

  const appendExtraMetric = (colRef, colObj) => {
    if (!colRef) return;
    if (!supportsMultiSeries) {
      setChartType('bar');
    }
    if (extraMetrics.length >= MAX_EXTRA_METRICS) {
      notifyUx(`En fazla ${MAX_EXTRA_METRICS + 1} ölçü aynı anda karşılaştırılabilir.`);
      return;
    }
    const isNum = colObj?.normalized_type === 'number' && !isIdColumn(colRef);
    const defaultAgg = isNum ? 'SUM' : 'COUNT';
    if (
      (metricCol === colRef && aggregation === defaultAgg) ||
      extraMetrics.some((em) => em.column === colRef && em.aggregation === defaultAgg)
    ) {
      notifyUx(`"${formatColRefLabel(colRef)}" zaten ölçüler arasında.`);
      return;
    }
    if (seriesCol) {
      setSeriesCol('');
    }
    setExtraMetrics((prev) => [...prev, { column: colRef, aggregation: defaultAgg }]);
    notifyUx(`"${formatColRefLabel(colRef)}" karşılaştırma ölçüsü olarak eklendi.`);
  };

  const assignFieldToRole = (tbl, col, role) => {
    if (!tbl || !col) return;

    const joinAlias = joinedTableAliasMap[tbl.full_name];
    const isBaseOrJoined = tbl.full_name === selectedTableKey || Boolean(joinAlias);

    if (!isBaseOrJoined) {
      if (role === 'canvas') {
        const smartRole =
          col.normalized_type === 'number' && !isIdColumn(col.name) ? 'metric' : 'dimension';
        switchToTable(tbl, smartRole, col);
      } else {
        switchToTable(tbl, role, col);
      }
      return;
    }

    const colRef = joinAlias ? `${joinAlias}.${col.name}` : col.name;

    let resolvedRole = role;
    if (role === 'canvas') {
      resolvedRole =
        col.normalized_type === 'number' && !isIdColumn(col.name) ? 'metric' : 'dimension';
    }

    if (resolvedRole === 'metric') {
      setMetricCol(colRef);
      if (col.normalized_type === 'number' && !isIdColumn(col.name)) {
        setAggregation((prev) => (prev === 'COUNT' ? 'SUM' : prev));
      } else {
        setAggregation('COUNT');
      }
      notifyUx(`"${formatColRefLabel(colRef)}" Ana Ölçü (Y) alanına eklendi.`);
    } else if (resolvedRole === 'extra_metric') {
      appendExtraMetric(colRef, col);
    } else if (resolvedRole === 'dimension') {
      if (chartType === 'kpi') {
        setChartType('bar');
      }
      if (seriesCol === colRef) {
        setSeriesCol('');
      }
      setDimensionCol(colRef);
      if (col.normalized_type === 'date') {
        setDateGranularity((prev) => prev || 'month');
      } else {
        setDateGranularity('');
      }
      if (isTimeLikeColumn(col)) {
        setSortBy('dimension');
        setSortDir('ASC');
      } else {
        setSortBy('metric');
        setSortDir('DESC');
      }
      notifyUx(`"${formatColRefLabel(colRef)}" Kategori / Kırılım (X) alanına eklendi.`);
    } else if (resolvedRole === 'series') {
      if (colRef === dimensionCol) {
        notifyUx('Seri (Legend) alanı X ekseni ile aynı sütun olamaz.');
        return;
      }
      if (!supportsMultiSeries) {
        setChartType('bar');
      }
      if (extraMetrics.length > 0) {
        setExtraMetrics([]);
      }
      setSeriesCol(colRef);
      notifyUx(`"${formatColRefLabel(colRef)}" Seri / Renk Kırılımı (Legend) olarak eklendi.`);
    } else if (resolvedRole === 'filter') {
      setFilters((prev) => [
        ...prev,
        { column: colRef, operator: 'eq', value: '', value_end: '' },
      ]);
      ensureDistinctValues(tbl, colRef);
      notifyUx(`"${formatColRefLabel(colRef)}" Filtre alanına eklendi.`);
    } else if (resolvedRole === 'date') {
      if (col.normalized_type !== 'date') {
        notifyUx('Panel tarih filtresi için yalnızca Tarih tipindeki sütunlar bağlanabilir.');
        return;
      }
      setDateCol(colRef);
      notifyUx(`"${formatColRefLabel(colRef)}" Tarih eksenine bağlandı.`);
    }
  };

  const handleDropOnZone = (e, zone) => {
    e.preventDefault();
    e.stopPropagation();
    setActiveDropZone(null);

    let payload = draggingField;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData('application/json');
        if (raw) payload = JSON.parse(raw);
      } catch {
        // ignore
      }
    }
    setDraggingField(null);
    if (!payload) return;

    const targetTbl = tables.find((t) => t.full_name === payload.tableKey);
    assignFieldToRole(targetTbl, payload.column, zone);
  };

  const handleQuickAddField = (tbl, col) => {
    const smartRole =
      col.normalized_type === 'number' && !isIdColumn(col.name) ? 'metric' : 'dimension';
    assignFieldToRole(tbl, col, smartRole);
  };

  const handleSelectChartType = (nextType) => {
    setChartType(nextType);
    if (nextType === 'samsun_map' && allColumns.length > 0) {
      if (!isDistrictColumn(dimensionCol)) {
        const districtCol = allColumns.find((c) => isDistrictColumn(c.name));
        if (districtCol) {
          setDimensionCol(districtCol.ref);
          setDateGranularity('');
          setSortBy('metric');
          setSortDir('DESC');
        }
      }
    }
  };

  const handleAggregationChange = (nextAgg) => {
    setAggregation(nextAgg);
    if (nextAgg !== 'COUNT') {
      const currentCol = getColumnMetaByRef(metricCol);
      if (!currentCol || currentCol.normalized_type !== 'number' || isIdColumn(currentCol.ref)) {
        const betterNum =
          allColumns.find((c) => c.normalized_type === 'number' && !isIdColumn(c.name)) ||
          allColumns.find((c) => c.normalized_type === 'number');
        if (betterNum) setMetricCol(betterNum.ref);
      }
    }
  };

  const handleExtraMetricAggChange = (idx, nextAgg) => {
    setExtraMetrics((prev) => {
      const next = [...prev];
      const item = next[idx];
      if (!item) return prev;
      if (nextAgg !== 'COUNT') {
        const colObj = getColumnMetaByRef(item.column);
        if (!colObj || colObj.normalized_type !== 'number') {
          notifyUx(`"${formatColRefLabel(item.column)}" metin sütunu olduğundan yalnızca SAYIM yapılabilir.`);
          return prev;
        }
      }
      next[idx] = { ...item, aggregation: nextAgg };
      return next;
    });
  };

  const handleAddNextAvailableMetric = () => {
    const used = new Set([metricCol, ...extraMetrics.map((em) => em.column)]);
    const nextNum =
      allColumns.find((c) => c.normalized_type === 'number' && !isIdColumn(c.name) && !used.has(c.ref)) ||
      allColumns.find((c) => !used.has(c.ref));
    if (!nextNum) {
      notifyUx('Karşılaştırılabilecek başka sütun kalmadı.');
      return;
    }
    appendExtraMetric(nextNum.ref, nextNum);
  };

  // Akıllı kurumsal başlık önerisi
  const suggestedTitle = useMemo(() => {
    const metricTitle = primaryCalcMetric
      ? primaryCalcMetric.label
      : metricCol
      ? `${AGG_OPTIONS.find((a) => a.value === aggregation)?.label || aggregation} ${formatIdentifier(metricCol)}`
      : '';
    if (!metricTitle) return '';
    if (chartType === 'kpi' || !dimensionCol) {
      return metricTitle;
    }
    const granLabel =
      isDateDimension && dateGranularity
        ? DATE_GRANULARITY_OPTIONS.find((g) => g.value === dateGranularity)?.titleLabel || ''
        : '';
    const prefix = granLabel ? `${granLabel} ` : `${formatIdentifier(dimensionCol)} Bazlı `;

    if (supportsMultiSeries && seriesCol) {
      return `${prefix}${formatIdentifier(seriesCol)} Kırılımlı ${metricTitle}`;
    }
    if (supportsMultiSeries && extraMetrics.length > 0 && !primaryCalcMetric) {
      const secondLabel = formatIdentifier(extraMetrics[0].column);
      return `${prefix}${formatIdentifier(metricCol)} vs ${secondLabel}`;
    }
    return `${prefix}${metricTitle}`;
  }, [
    primaryCalcMetric,
    metricCol,
    aggregation,
    dimensionCol,
    chartType,
    isDateDimension,
    dateGranularity,
    supportsMultiSeries,
    seriesCol,
    extraMetrics,
  ]);

  // Akıllı görselleştirme önerisi
  const smartChartHint = useMemo(() => {
    if (!dimensionCol || chartType === 'kpi') return null;
    const dimObj = getColumnMetaByRef(dimensionCol);
    if (
      isDistrictColumn(dimensionCol) &&
      chartType !== 'samsun_map' &&
      !seriesCol &&
      extraMetrics.length === 0 &&
      calculatedMetrics.filter((c) => !c.use_as_primary).length === 0
    ) {
      return {
        targetType: 'samsun_map',
        text: 'İlçe verisi algılandı — Samsun İlçe Haritası olarak görüntüle',
      };
    }
    if (isTimeLikeColumn(dimObj) && chartType !== 'line') {
      return {
        targetType: 'line',
        text: 'Zaman/dönem verisi algılandı — Trend için Çizgi Grafiğe geç',
      };
    }
    return null;
  }, [dimensionCol, allColumns, chartType, seriesCol, extraMetrics, calculatedMetrics]);

  const buildQueryConfig = () => {
    const validFilters = filters.filter((f) => f.column && f.value !== '');
    const parsedTarget =
      chartType === 'kpi' && kpiTarget !== '' && !Number.isNaN(Number(kpiTarget))
        ? Number(kpiTarget)
        : null;

    const effectiveSeries =
      supportsMultiSeries && seriesCol && seriesCol !== dimensionCol ? seriesCol : null;

    const effectiveExtras =
      supportsMultiSeries && !effectiveSeries
        ? extraMetrics.map((em) => ({
            column: em.column,
            aggregation: em.aggregation,
          }))
        : [];

    const effectiveCalcs = calculatedMetrics.filter((cm) =>
      effectiveSeries ? cm.use_as_primary : true
    );

    const hasMulti = Boolean(
      effectiveSeries ||
        effectiveExtras.length > 0 ||
        effectiveCalcs.some((c) => !c.use_as_primary)
    );
    const effectiveGranularity =
      chartType !== 'kpi' && isDateDimension && dateGranularity ? dateGranularity : null;

    return {
      schema_name: currentTable.schema_name,
      table_name: currentTable.table_name,
      joins: joins.slice(0, MAX_JOINS),
      metric_column: metricCol,
      aggregation,
      extra_metrics: effectiveExtras,
      calculated_metrics: effectiveCalcs,
      dimension_column: chartType === 'kpi' ? null : dimensionCol || null,
      date_granularity: effectiveGranularity,
      series_column: effectiveSeries,
      stacked: chartType === 'bar' && hasMulti ? stacked : false,
      date_column: dateCol || null,
      filters: validFilters,
      sort_by: sortBy,
      sort_dir: sortDir,
      limit: Number(rowLimit) || 20,
      kpi_target: parsedTarget,
      kpi_unit: chartType === 'kpi' && kpiUnit.trim() ? kpiUnit.trim() : null,
      kpi_direction: kpiDirection,
      kpi_compare_period: chartType === 'kpi' ? kpiComparePeriod : false,
    };
  };

  // Canlı grafik sorgusu
  useEffect(() => {
    if (!selectedDsId || !currentTable || !metricCol) return;

    const timer = setTimeout(async () => {
      setPreviewError('');
      setPreviewLoading(true);
      try {
        const { data } = await api.post('/api/reports/preview', {
          datasource_id: Number(selectedDsId),
          chart_type: chartType,
          query_config: buildQueryConfig(),
        });
        setPreviewData(data);
      } catch (err) {
        setPreviewError(err.response?.data?.detail || 'Önizleme oluşturulamadı.');
      } finally {
        setPreviewLoading(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [
    selectedDsId,
    selectedTableKey,
    joins,
    calculatedMetrics,
    chartType,
    metricCol,
    aggregation,
    extraMetrics,
    dimensionCol,
    dateGranularity,
    seriesCol,
    stacked,
    dateCol,
    sortBy,
    sortDir,
    rowLimit,
    filters,
    kpiTarget,
    kpiUnit,
    kpiDirection,
    kpiComparePeriod,
  ]);

  const addEmptyFilter = () => {
    if (allColumns.length === 0) return;
    const firstCol = allColumns[0];
    setFilters((prev) => [
      ...prev,
      { column: firstCol.ref, operator: 'eq', value: '', value_end: '' },
    ]);
    ensureDistinctValues(firstCol.tableRef, firstCol.ref);
  };

  const updateFilter = (idx, field, val) => {
    setFilters((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: val };
      return next;
    });
    if (field === 'column') {
      const meta = getColumnMetaByRef(val);
      ensureDistinctValues(meta?.tableRef || currentTable, val);
    }
  };

  const resetBuilderToNew = () => {
    setEditingReportId(null);
    setReportName('');
    setDescription('');
    setDepartmentId(user?.department_id ?? null);
    setReportStatus('draft');
    setTargetDashboardId('');
    setChartType('bar');
    setJoins([]);
    setShowJoinPanel(false);
    setCalculatedMetrics([]);
    setShowCalcPanel(false);
    setExtraMetrics([]);
    setDateGranularity('');
    setSeriesCol('');
    setStacked(false);
    setRowLimit(20);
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
    setReportStatus(rep.status || 'draft');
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

  const handleQuickStatusChange = async (rep, nextStatus) => {
    if (!rep?.id || statusChangingId === rep.id) return;
    setStatusChangingId(rep.id);
    setSaveStatus({ type: '', text: '' });
    try {
      const { data } = await api.patch(`/api/reports/${rep.id}/status`, { status: nextStatus });
      setSavedReports((prev) =>
        prev.map((item) => (item.id === rep.id ? { ...item, ...data } : item))
      );
      if (editingReportId === rep.id) {
        setReportStatus(data?.status || nextStatus);
      }
      const nextLabel = (PUBLISH_STATUS_META[nextStatus] || PUBLISH_STATUS_META.draft).label;
      setSaveStatus({
        type: 'success',
        text: `"${rep.name}" raporunun yayın durumu "${nextLabel}" olarak güncellendi.`,
      });
    } catch (err) {
      setSaveStatus({
        type: 'error',
        text: err.response?.data?.detail || 'Rapor yayın durumu güncellenemedi.',
      });
    } finally {
      setStatusChangingId(null);
    }
  };

  const handleDeleteReport = async (rep) => {
    if (!window.confirm(`"${rep.name}" raporunu kalıcı olarak silmek istediğinize emin misiniz?`)) {
      return;
    }
    try {
      await api.delete(`/api/reports/${rep.id}`);
      if (editingReportId === rep.id) resetBuilderToNew();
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
    const finalName = reportName.trim() || suggestedTitle;
    if (!finalName) {
      setSaveStatus({ type: 'error', text: 'Lütfen rapora kurumsal bir ad verin.' });
      return;
    }
    if (!reportName.trim()) {
      setReportName(finalName);
    }

    setSaving(true);
    setSaveStatus({ type: '', text: '' });
    try {
      const payload = {
        name: finalName,
        description: description.trim() || null,
        department_id: departmentId,
        status: reportStatus,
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
            : 'Rapor kurumsal kütüphaneye kaydedildi.',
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

  const showIdWarning = !primaryCalcMetric && aggregation !== 'COUNT' && isIdColumn(metricCol);

  const filteredReports = reportSearch.trim()
    ? savedReports.filter((r) =>
        `${r.name} ${r.description || ''} ${getDepartmentName(r.department_id)}`
          .toLocaleLowerCase('tr-TR')
          .includes(reportSearch.toLocaleLowerCase('tr-TR'))
      )
    : savedReports;

  const isDragging = Boolean(draggingField);
  const draggingType = draggingField?.column?.normalized_type;
  const hasMultiBarSeries =
    chartType === 'bar' &&
    Boolean(
      seriesCol ||
        extraMetrics.length > 0 ||
        calculatedMetrics.some((c) => !c.use_as_primary)
    );

  const getFieldRoles = (tblFullName, colName) => {
    const joinAlias = joinedTableAliasMap[tblFullName];
    if (tblFullName !== selectedTableKey && !joinAlias) return [];
    const colRef = joinAlias ? `${joinAlias}.${colName}` : colName;

    const roles = [];
    if (metricCol === colRef && !primaryCalcMetric) {
      roles.push({ label: 'Y', cls: 'bg-emerald-100 text-emerald-800' });
    }
    if (supportsMultiSeries) {
      extraMetrics.forEach((em, idx) => {
        if (em.column === colRef) {
          roles.push({ label: `Y${idx + 2}`, cls: 'bg-teal-100 text-teal-800' });
        }
      });
    }
    if (chartType !== 'kpi' && dimensionCol === colRef) {
      roles.push({ label: 'X', cls: 'bg-sky-100 text-[#0066B2]' });
    }
    if (supportsMultiSeries && seriesCol === colRef) {
      roles.push({ label: 'S', cls: 'bg-indigo-100 text-indigo-800' });
    }
    if (filters.some((f) => f.column === colRef)) {
      roles.push({ label: 'F', cls: 'bg-orange-100 text-[#C2410C]' });
    }
    if (dateCol === colRef) {
      roles.push({ label: 'T', cls: 'bg-purple-100 text-purple-800' });
    }
    return roles;
  };

  return (
    <div className="space-y-5">
      {/* Üst Kurumsal Başlık */}
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 border-l-4 border-l-[#0B2E59] shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg sm:text-xl font-extrabold text-[#0B2E59] tracking-tight">
              Kurumsal Rapor Stüdyosu
            </h2>
            {editingReportId && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-50 text-[#C2410C] border border-orange-200">
                Düzenleme Modu (#{editingReportId})
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Tabloları görsel olarak birleştirin (JOIN), oran/yüzde formülleri oluşturun ve sütunları raflara sürükleyip bırakarak canlı raporlar tasarlayın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setWorkspaceView('chart')}
              className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition ${
                workspaceView === 'chart'
                  ? 'bg-[#0B2E59] text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#0B2E59]'
              }`}
            >
              <BarChart3 size={12} /> Grafik
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceView('split')}
              className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition ${
                workspaceView === 'split'
                  ? 'bg-[#0B2E59] text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#0B2E59]'
              }`}
            >
              <Columns size={12} /> Grafik + Veri
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceView('data')}
              className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition ${
                workspaceView === 'data'
                  ? 'bg-[#0B2E59] text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#0B2E59]'
              }`}
            >
              <FileSpreadsheet size={12} /> Ham Tablo
            </button>
          </div>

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
              <X size={14} /> Yeni Rapor
            </button>
          )}
        </div>
      </div>

      {/* Anlık Sürükle-Bırak Bildirim Çubuğu */}
      {uxToast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#0B2E59] text-white px-4 py-2.5 rounded-xl shadow-xl border-l-4 border-l-[#F37021] text-xs font-semibold flex items-center gap-2">
          <Sparkles size={14} className="text-[#FFB380]" />
          <span>{uxToast}</span>
        </div>
      )}

      {/* ANA BI ÇALIŞMA ALANI */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* SOL PANEL: Veri Kaynağı & Alanlar Ağacı */}
        <aside className="lg:col-span-3 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)]">
          <div className="p-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B2E59] flex items-center gap-1.5">
                <Database size={14} className="text-[#F37021]" />
                <span>Veri Alanları</span>
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-100 text-[#0B2E59]">
                {tables.length} Sayfa / Tablo
              </span>
            </div>

            <select
              value={selectedDsId}
              onChange={(e) => setSelectedDsId(e.target.value)}
              className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-[#0B2E59] focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
            >
              {datasources.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {ds.name} ({getDepartmentName(ds.department_id)})
                </option>
              ))}
            </select>

            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                value={fieldSearch}
                onChange={(e) => setFieldSearch(e.target.value)}
                placeholder="Sayfa veya sütun ara..."
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
              />
              {fieldSearch && (
                <button
                  type="button"
                  onClick={() => setFieldSearch('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
            {tables.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Bu veri kaynağında tablo bulunamadı.
              </div>
            ) : (
              tables.map((tbl) => {
                const isSelectedTable = tbl.full_name === selectedTableKey;
                const joinAlias = joinedTableAliasMap[tbl.full_name];
                const q = fieldSearch.trim().toLocaleLowerCase('tr-TR');
                const matchedCols = q
                  ? tbl.columns.filter((c) =>
                      `${c.name} ${formatIdentifier(c.name)}`
                        .toLocaleLowerCase('tr-TR')
                        .includes(q)
                    )
                  : tbl.columns;

                if (
                  q &&
                  matchedCols.length === 0 &&
                  !getTableDisplayName(tbl).toLocaleLowerCase('tr-TR').includes(q)
                ) {
                  return null;
                }

                const isExpanded = q ? true : Boolean(expandedTables[tbl.full_name]);

                return (
                  <div
                    key={tbl.full_name}
                    className={
                      isSelectedTable
                        ? 'bg-sky-50/30'
                        : joinAlias
                        ? 'bg-violet-50/30'
                        : ''
                    }
                  >
                    <div
                      className={`px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition ${
                        isSelectedTable
                          ? 'bg-[#0B2E59]/5 border-l-3 border-l-[#F37021]'
                          : joinAlias
                          ? 'bg-violet-50/70 border-l-3 border-l-violet-500'
                          : 'hover:bg-slate-50'
                      }`}
                      onClick={() => {
                        setExpandedTables((prev) => ({
                          ...prev,
                          [tbl.full_name]: !prev[tbl.full_name],
                        }));
                        // Bağlı (JOIN) tabloya tıklayınca ana tabloyu sıfırlama, yalnızca alanlarını aç/kapa
                        if (!isSelectedTable && !joinAlias) {
                          switchToTable(tbl);
                        }
                      }}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isExpanded ? (
                          <ChevronDown size={14} className="text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight size={14} className="text-slate-400 shrink-0" />
                        )}
                        {joinAlias ? (
                          <Link2 size={13} className="text-violet-600 shrink-0" />
                        ) : (
                          <Layers
                            size={13}
                            className={isSelectedTable ? 'text-[#F37021] shrink-0' : 'text-[#0066B2] shrink-0'}
                          />
                        )}
                        <span
                          title={getTableDisplayName(tbl)}
                          className={`text-xs font-bold truncate ${
                            isSelectedTable
                              ? 'text-[#0B2E59]'
                              : joinAlias
                              ? 'text-violet-800'
                              : 'text-slate-700'
                          }`}
                        >
                          {getTableDisplayName(tbl)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {joinAlias && (
                          <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 border border-violet-200 uppercase">
                            Bağlı • {joinAlias}
                          </span>
                        )}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-semibold">
                          {tbl.columns.length}
                        </span>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-2 pb-2.5 pt-1 space-y-1">
                        {(matchedCols.length > 0 ? matchedCols : tbl.columns).map((col) => {
                          const tMeta = TYPE_META[col.normalized_type] || TYPE_META.text;
                          const TypeIcon = tMeta.icon;
                          const activeRoles = getFieldRoles(tbl.full_name, col.name);

                          return (
                            <div
                              key={col.name}
                              draggable
                              onDragStart={(e) => handleFieldDragStart(e, tbl, col)}
                              onDragEnd={handleFieldDragEnd}
                              onDoubleClick={() => handleQuickAddField(tbl, col)}
                              title="Sürükleyip sağdaki raflara bırakın veya çift tıklayarak hızlı ekleyin"
                              className="group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-white border border-slate-200/80 hover:border-[#0066B2] hover:shadow-xs cursor-grab active:cursor-grabbing transition select-none"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <GripVertical
                                  size={12}
                                  className="text-slate-300 group-hover:text-[#0066B2] shrink-0"
                                />
                                <span
                                  className={`p-1 rounded border shrink-0 ${tMeta.badgeClass}`}
                                  title={tMeta.label}
                                >
                                  <TypeIcon size={10} />
                                </span>
                                <span className="text-[11px] font-semibold text-slate-700 truncate">
                                  {formatIdentifier(col.name)}
                                </span>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {activeRoles.map((r) => (
                                  <span
                                    key={r.label}
                                    className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${r.cls}`}
                                  >
                                    {r.label}
                                  </span>
                                ))}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleQuickAddField(tbl, col);
                                  }}
                                  title="Rapora hızlı ekle"
                                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded bg-sky-50 hover:bg-[#0B2E59] text-[#0066B2] hover:text-white transition"
                                >
                                  <Plus size={11} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[10px] text-slate-500">
            İpucu: Tabloları birleştirdikten sonra bağlı tabloların sütunlarını da raflara sürükleyebilirsiniz.
          </div>
        </aside>

        {/* SAĞ ÇALIŞMA ALANI */}
        <div className="lg:col-span-9 space-y-4">
          {/* 1. Görselleştirme Tipi, Veri Modelleme (JOIN + Formül) & Sürükle-Bırak Rafları */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {CHART_TYPES.map((v) => {
                  const IconComp = v.icon;
                  const active = chartType === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handleSelectChartType(v.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition ${
                        active
                          ? 'bg-[#0B2E59] text-white border-[#0B2E59] border-b-2 border-b-[#F37021] shadow-sm'
                          : 'bg-[#F8FAFC] text-slate-600 border-slate-200 hover:border-[#0066B2] hover:text-[#0B2E59]'
                      }`}
                    >
                      <IconComp size={14} className={active ? 'text-[#FFB380]' : ''} />
                      <span>{v.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Paket 3B Hızlı Aksiyonlar: Tablo Birleştir & Hesaplanmış Metrik */}
              <div className="flex flex-wrap items-center gap-1.5">
                {joinCandidateTables.length > 0 && (
                  <button
                    type="button"
                    onClick={handleOpenJoinPanel}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 transition ${
                      showJoinPanel || joins.length > 0
                        ? 'bg-violet-50 text-violet-800 border-violet-300'
                        : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:border-violet-400 hover:text-violet-700'
                    }`}
                  >
                    <Link2 size={13} />
                    <span>Tablo Birleştir (JOIN)</span>
                    {joins.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-violet-600 text-white text-[10px]">
                        {joins.length}
                      </span>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleOpenCalcPanel}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 transition ${
                    showCalcPanel || calculatedMetrics.length > 0
                      ? 'bg-amber-50 text-amber-900 border-amber-300'
                      : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:border-amber-400 hover:text-amber-800'
                  }`}
                >
                  <Calculator size={13} />
                  <span>Oran / Formül Ekle</span>
                  {calculatedMetrics.length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-[#F37021] text-white text-[10px]">
                      {calculatedMetrics.length}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Sıralama, Yığılmış/Yan Yana ve Top-N Limit Kontrolleri */}
            {chartType !== 'kpi' && (
              <div className="flex flex-wrap items-center justify-end gap-1.5 text-[11px] pt-1 border-t border-slate-100">
                {hasMultiBarSeries && (
                  <div
                    className="inline-flex rounded-lg border border-indigo-200 bg-indigo-50/70 p-0.5"
                    title="Çoklu serilerin çubuk grafikte yerleşim biçimi"
                  >
                    <button
                      type="button"
                      onClick={() => setStacked(false)}
                      className={`px-2 py-1 rounded font-semibold transition ${
                        !stacked
                          ? 'bg-[#0B2E59] text-white shadow-xs'
                          : 'text-indigo-700 hover:text-[#0B2E59]'
                      }`}
                    >
                      Yan Yana
                    </button>
                    <button
                      type="button"
                      onClick={() => setStacked(true)}
                      className={`px-2 py-1 rounded font-semibold transition ${
                        stacked
                          ? 'bg-[#F37021] text-white shadow-xs'
                          : 'text-indigo-700 hover:text-[#0B2E59]'
                      }`}
                    >
                      Yığılmış
                    </button>
                  </div>
                )}

                <div className="inline-flex rounded-lg border border-slate-200 bg-[#F8FAFC] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('metric');
                      setSortDir('DESC');
                    }}
                    title="Değere göre yüksekten düşüğe sırala"
                    className={`px-2 py-1 rounded font-semibold flex items-center gap-1 ${
                      sortBy === 'metric' && sortDir === 'DESC'
                        ? 'bg-white text-[#0B2E59] shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <ArrowDownWideNarrow size={12} /> Azalan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('metric');
                      setSortDir('ASC');
                    }}
                    title="Değere göre düşükten yükseğe sırala"
                    className={`px-2 py-1 rounded font-semibold flex items-center gap-1 ${
                      sortBy === 'metric' && sortDir === 'ASC'
                        ? 'bg-white text-[#0B2E59] shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <ArrowUpNarrowWide size={12} /> Artan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('dimension');
                      setSortDir('ASC');
                    }}
                    title="Kategori veya tarihe göre sırala"
                    className={`px-2 py-1 rounded font-semibold ${
                      sortBy === 'dimension'
                        ? 'bg-white text-[#0B2E59] shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    A-Z / Tarih
                  </button>
                </div>

                <select
                  value={rowLimit}
                  onChange={(e) => setRowLimit(Number(e.target.value))}
                  title="Gösterilecek en fazla kayıt sayısı (Top-N)"
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-[#F8FAFC] font-semibold text-slate-700"
                >
                  {LIMIT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* PAKET 3B: GÖRSEL TABLO BİRLEŞTİRME (JOIN) PANELİ */}
            {showJoinPanel && joinCandidateTables.length > 0 && (
              <div className="p-3.5 rounded-xl bg-violet-50/60 border border-violet-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-violet-900">
                    <Link2 size={14} className="text-violet-600" />
                    <span>Tablo Birleştirme (Visual JOIN) — Ana Tablo: {getTableDisplayName(currentTable)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowJoinPanel(false)}
                    className="text-violet-400 hover:text-violet-700"
                  >
                    <X size={15} />
                  </button>
                </div>

                {/* Mevcut Bağlantılar */}
                {joins.length > 0 && (
                  <div className="space-y-1.5">
                    {joins.map((j, idx) => {
                      const rightTbl = tables.find(
                        (t) => t.schema_name === j.schema_name && t.table_name === j.table_name
                      );
                      return (
                        <div
                          key={`${j.table_name}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-violet-200 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white font-bold text-[10px]">
                              j{idx + 1}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-800 font-bold text-[10px]">
                              {j.join_type} JOIN
                            </span>
                            <span className="font-bold text-[#0B2E59]">
                              {rightTbl ? getTableDisplayName(rightTbl) : j.table_name}
                            </span>
                            <span className="text-slate-500 font-mono text-[11px]">
                              ({formatColRefLabel(j.left_column)} = {formatIdentifier(j.right_column)})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveJoin(idx)}
                            className="text-slate-400 hover:text-[#C8102E] p-0.5"
                            title="Bağlantıyı kaldır"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Yeni JOIN Ekleme Formu */}
                {joins.length < MAX_JOINS && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-white p-2.5 rounded-lg border border-violet-200/70">
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">
                        Birleştirme Türü
                      </label>
                      <select
                        value={draftJoinType}
                        onChange={(e) => setDraftJoinType(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-semibold"
                      >
                        {JOIN_TYPE_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">
                        Bağlanacak Tablo / Sayfa
                      </label>
                      <select
                        value={draftJoinTableKey}
                        onChange={(e) => prepareJoinDefaults(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-semibold text-[#0B2E59]"
                      >
                        <option value="">Seçiniz...</option>
                        {joinCandidateTables.map((t) => (
                          <option key={t.full_name} value={t.full_name}>
                            {getTableDisplayName(t)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">
                        Sol Anahtar (Mevcut)
                      </label>
                      <select
                        value={draftJoinLeftCol}
                        onChange={(e) => setDraftJoinLeftCol(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                      >
                        {allColumns.map((c) => (
                          <option key={c.ref} value={c.ref}>
                            {c.displayLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-600 mb-1">
                        Sağ Anahtar (Hedef)
                      </label>
                      <select
                        value={draftJoinRightCol}
                        onChange={(e) => setDraftJoinRightCol(e.target.value)}
                        disabled={!selectedDraftJoinTable}
                        className="w-full px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg disabled:opacity-50"
                      >
                        {(selectedDraftJoinTable?.columns || []).map((c) => (
                          <option key={c.name} value={c.name}>
                            {formatIdentifier(c.name)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleAddJoin}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold flex items-center justify-center gap-1 transition"
                      >
                        <Plus size={13} /> Bağla
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* PAKET 3B: HESAPLANMIŞ METRİK (ORAN / % / FARK) PANELİ */}
            {showCalcPanel && (
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                    <Calculator size={14} className="text-[#F37021]" />
                    <span>Hesaplanmış Metrik Oluştur (Oran %, Birim Maliyet, Fark)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCalcPanel(false)}
                    className="text-amber-600 hover:text-amber-900"
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-white p-3 rounded-lg border border-amber-200/80">
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      Metrik Başlığı *
                    </label>
                    <input
                      type="text"
                      placeholder="Örn: Bütçe Gerçekleşme (%)"
                      value={draftCalc.label}
                      onChange={(e) => setDraftCalc({ ...draftCalc, label: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      Sol Ölçü (A)
                    </label>
                    <div className="flex gap-1">
                      <select
                        value={draftCalc.left_agg}
                        onChange={(e) => setDraftCalc({ ...draftCalc, left_agg: e.target.value })}
                        className="w-24 px-1.5 py-1.5 text-[11px] bg-[#F8FAFC] border border-slate-300 rounded-lg font-bold"
                      >
                        {AGG_OPTIONS.map((a) => (
                          <option key={a.value} value={a.value}>
                            {a.short}
                          </option>
                        ))}
                      </select>
                      <select
                        value={draftCalc.left_column}
                        onChange={(e) => setDraftCalc({ ...draftCalc, left_column: e.target.value })}
                        className="flex-1 min-w-0 px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                      >
                        {allColumns.map((c) => (
                          <option key={c.ref} value={c.ref}>
                            {c.displayLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      İşlem
                    </label>
                    <select
                      value={draftCalc.operator}
                      onChange={(e) => setDraftCalc({ ...draftCalc, operator: e.target.value })}
                      className="w-full px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-semibold text-[#0B2E59]"
                    >
                      {CALC_OPERATOR_OPTIONS.map((op) => (
                        <option key={op.value} value={op.value}>
                          {op.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      Sağ Taraf (B) Tipi
                    </label>
                    <select
                      value={draftCalc.right_type}
                      onChange={(e) => setDraftCalc({ ...draftCalc, right_type: e.target.value })}
                      className="w-full px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    >
                      <option value="column">Sütun Ölçüsü</option>
                      <option value="constant">Sabit Sayı</option>
                    </select>
                  </div>

                  <div className="sm:col-span-5">
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      {draftCalc.right_type === 'constant' ? 'Sabit Sayı Değeri' : 'Sağ Ölçü (B)'}
                    </label>
                    {draftCalc.right_type === 'constant' ? (
                      <input
                        type="number"
                        step="any"
                        value={draftCalc.right_constant}
                        onChange={(e) =>
                          setDraftCalc({ ...draftCalc, right_constant: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                      />
                    ) : (
                      <div className="flex gap-1">
                        <select
                          value={draftCalc.right_agg}
                          onChange={(e) =>
                            setDraftCalc({ ...draftCalc, right_agg: e.target.value })
                          }
                          className="w-24 px-1.5 py-1.5 text-[11px] bg-[#F8FAFC] border border-slate-300 rounded-lg font-bold"
                        >
                          {AGG_OPTIONS.map((a) => (
                            <option key={a.value} value={a.value}>
                              {a.short}
                            </option>
                          ))}
                        </select>
                        <select
                          value={draftCalc.right_column}
                          onChange={(e) =>
                            setDraftCalc({ ...draftCalc, right_column: e.target.value })
                          }
                          className="flex-1 min-w-0 px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                        >
                          {allColumns.map((c) => (
                            <option key={c.ref} value={c.ref}>
                              {c.displayLabel}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-4 flex flex-col justify-end gap-1.5">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draftCalc.use_as_primary}
                        onChange={(e) =>
                          setDraftCalc({ ...draftCalc, use_as_primary: e.target.checked })
                        }
                        className="rounded border-slate-300 text-[#F37021]"
                      />
                      <span>Ana Ölçü yap (KPI/Harita/Pasta)</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleAddCalculatedMetric}
                      className="w-full py-1.5 px-3 rounded-lg bg-[#F37021] hover:bg-[#d95f16] text-white text-xs font-bold flex items-center justify-center gap-1 transition"
                    >
                      <Plus size={13} /> Formülü Ekle
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Akıllı Grafik Önerisi Çubuğu */}
            {smartChartHint && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-gradient-to-r from-sky-50 to-orange-50/70 border border-sky-200/80 text-xs">
                <div className="flex items-center gap-2 text-[#0B2E59] font-medium">
                  <Sparkles size={14} className="text-[#F37021] shrink-0" />
                  <span>{smartChartHint.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectChartType(smartChartHint.targetType)}
                  className="px-2.5 py-1 rounded-md bg-[#0B2E59] hover:bg-[#0066B2] text-white text-[11px] font-semibold transition"
                >
                  Uygula
                </button>
              </div>
            )}

            {/* SÜRÜKLE-BIRAK RAFLARI (Üst 3 Eksen Rafı + Alt 2 Kapsam Rafı) */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3 pt-1">
              {/* RAF 1: Değer / Ölçü (Y Ekseni — Çoklu Ölçü & Hesaplanmış Metrik Destekli) */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setActiveDropZone('metric');
                }}
                onDragLeave={() => activeDropZone === 'metric' && setActiveDropZone(null)}
                onDrop={(e) => handleDropOnZone(e, 'metric')}
                className={`xl:col-span-2 p-3 rounded-xl border-2 transition space-y-1.5 ${
                  activeDropZone === 'metric'
                    ? 'border-[#F37021] bg-orange-50/70 scale-[1.01]'
                    : isDragging && draggingType === 'number'
                    ? 'border-dashed border-emerald-400 bg-emerald-50/40'
                    : 'border-dashed border-slate-200 bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-800 flex items-center gap-1">
                    <Hash size={12} /> Değer / Ölçü (Y)
                  </span>
                  {supportsMultiSeries && !seriesCol && extraMetrics.length < MAX_EXTRA_METRICS ? (
                    <button
                      type="button"
                      onClick={handleAddNextAvailableMetric}
                      title="İkinci bir karşılaştırma ölçüsü ekle"
                      className="text-[10px] font-bold text-emerald-700 hover:text-[#F37021] flex items-center gap-0.5"
                    >
                      <Plus size={11} /> Ölçü Ekle
                    </button>
                  ) : (
                    <span className="text-[10px] text-slate-400">Sürükle bırak</span>
                  )}
                </div>

                {metricCol ? (
                  <div className="space-y-1.5">
                    {/* Standart Ana Ölçü (Eğer bir formül Ana Ölçü seçilmediyse) */}
                    {!primaryCalcMetric && (
                      <div className="flex items-center gap-1.5 bg-emerald-600 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs">
                        <select
                          value={aggregation}
                          onChange={(e) => handleAggregationChange(e.target.value)}
                          className="bg-emerald-700/90 text-white text-[10px] font-bold rounded px-1.5 py-0.5 border border-emerald-500 outline-none cursor-pointer"
                        >
                          {AGG_OPTIONS.map((a) => (
                            <option key={a.value} value={a.value} className="text-slate-900 bg-white">
                              {a.short}
                            </option>
                          ))}
                        </select>
                        <span className="truncate flex-1" title={formatColRefLabel(metricCol)}>
                          {formatColRefLabel(metricCol)}
                        </span>
                      </div>
                    )}

                    {/* Hesaplanmış Metrikler */}
                    {calculatedMetrics.map((cm, idx) => (
                      <div
                        key={`${cm.label}-${idx}`}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs ${
                          cm.use_as_primary
                            ? 'bg-[#F37021] text-white'
                            : 'bg-amber-600 text-white'
                        }`}
                      >
                        <Calculator size={12} className="shrink-0" />
                        <span className="truncate flex-1" title={cm.label}>
                          {cm.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleCalcPrimary(idx)}
                          title={
                            cm.use_as_primary
                              ? 'Ana ölçü olarak aktif (kaldırmak için tıkla)'
                              : 'Ana ölçü yap'
                          }
                          className={`p-0.5 rounded ${
                            cm.use_as_primary ? 'text-yellow-200' : 'text-amber-100 hover:text-white'
                          }`}
                        >
                          <Star size={12} fill={cm.use_as_primary ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCalculatedMetrics((prev) => prev.filter((_, i) => i !== idx))
                          }
                          title="Formülü kaldır"
                          className="text-white/80 hover:text-white"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}

                    {/* Ek Karşılaştırma Ölçüleri */}
                    {supportsMultiSeries &&
                      !seriesCol &&
                      extraMetrics.map((em, idx) => (
                        <div
                          key={`${em.column}-${idx}`}
                          className="flex items-center gap-1.5 bg-teal-600 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs"
                        >
                          <select
                            value={em.aggregation}
                            onChange={(e) => handleExtraMetricAggChange(idx, e.target.value)}
                            className="bg-teal-700/90 text-white text-[10px] font-bold rounded px-1.5 py-0.5 border border-teal-500 outline-none cursor-pointer"
                          >
                            {AGG_OPTIONS.map((a) => (
                              <option key={a.value} value={a.value} className="text-slate-900 bg-white">
                                {a.short}
                              </option>
                            ))}
                          </select>
                          <span className="truncate flex-1" title={formatColRefLabel(em.column)}>
                            {formatColRefLabel(em.column)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExtraMetrics((prev) => prev.filter((_, i) => i !== idx))
                            }
                            title="Bu ölçüyü kaldır"
                            className="text-teal-100 hover:text-white"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}

                    {/* İkinci Ölçü Sürükle-Bırak Alt Alanı */}
                    {supportsMultiSeries && !seriesCol && extraMetrics.length < MAX_EXTRA_METRICS && (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setActiveDropZone('extra_metric');
                        }}
                        onDragLeave={(e) => {
                          e.stopPropagation();
                          if (activeDropZone === 'extra_metric') setActiveDropZone(null);
                        }}
                        onDrop={(e) => handleDropOnZone(e, 'extra_metric')}
                        className={`px-2 py-1 rounded-md border border-dashed text-[10px] text-center transition ${
                          activeDropZone === 'extra_metric'
                            ? 'border-[#F37021] bg-orange-100 text-[#C2410C] font-bold'
                            : 'border-emerald-300/80 text-emerald-700/80 bg-white/70'
                        }`}
                      >
                        + Karşılaştırma ölçüsü bırak (Y{extraMetrics.length + 2})
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 py-1.5 text-center">
                    Sayısal sütunu buraya bırakın
                  </div>
                )}

                {showIdWarning && (
                  <div className="text-[10px] text-amber-700 font-medium">
                    Kimlik alanı için SAYIM önerilir.
                  </div>
                )}
              </div>

              {/* RAF 2: Kategori / Kırılım (X Ekseni + Zaman Granülaritesi) */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setActiveDropZone('dimension');
                }}
                onDragLeave={() => activeDropZone === 'dimension' && setActiveDropZone(null)}
                onDrop={(e) => handleDropOnZone(e, 'dimension')}
                className={`xl:col-span-2 p-3 rounded-xl border-2 transition ${
                  chartType === 'kpi'
                    ? 'border-slate-200 bg-slate-50/70 opacity-60'
                    : activeDropZone === 'dimension'
                    ? 'border-[#F37021] bg-orange-50/70 scale-[1.01]'
                    : isDragging && draggingType !== 'number'
                    ? 'border-dashed border-[#0066B2] bg-sky-50/50'
                    : 'border-dashed border-slate-200 bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#0066B2] flex items-center gap-1">
                    <Type size={12} /> Kategori / Kırılım (X)
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {chartType === 'kpi' ? 'KPI tek değer' : 'Sürükle bırak'}
                  </span>
                </div>

                {chartType === 'kpi' ? (
                  <div className="text-[11px] text-slate-400 py-1.5 text-center">
                    KPI kartında tek özet değer gösterilir
                  </div>
                ) : dimensionCol ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5 bg-[#0B2E59] text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs">
                      <span className="truncate" title={formatColRefLabel(dimensionCol)}>
                        {formatColRefLabel(dimensionCol)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDimensionCol('');
                          setDateGranularity('');
                        }}
                        title="Kırılımı temizle"
                        className="text-sky-200 hover:text-white"
                      >
                        <X size={13} />
                      </button>
                    </div>

                    {isDateDimension && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-purple-800 flex items-center gap-1">
                          <Calendar size={10} /> Zaman Gruplama
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {DATE_GRANULARITY_OPTIONS.map((opt) => {
                            const active = dateGranularity === opt.value;
                            return (
                              <button
                                key={opt.value || 'raw'}
                                type="button"
                                onClick={() => {
                                  setDateGranularity(opt.value);
                                  setSortBy('dimension');
                                  setSortDir('ASC');
                                }}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold border transition ${
                                  active
                                    ? 'bg-[#F37021] text-white border-[#F37021] shadow-xs'
                                    : 'bg-white text-slate-600 border-slate-200 hover:border-[#0066B2] hover:text-[#0B2E59]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 py-1.5 text-center">
                    İlçe, müdürlük veya tarih bırakın
                  </div>
                )}
              </div>

              {/* RAF 3: Seri / Renk Kırılımı (Legend) */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setActiveDropZone('series');
                }}
                onDragLeave={() => activeDropZone === 'series' && setActiveDropZone(null)}
                onDrop={(e) => handleDropOnZone(e, 'series')}
                className={`xl:col-span-2 p-3 rounded-xl border-2 transition ${
                  !supportsMultiSeries
                    ? 'border-slate-200 bg-slate-50/70 opacity-60'
                    : activeDropZone === 'series'
                    ? 'border-[#F37021] bg-orange-50/70 scale-[1.01]'
                    : isDragging && draggingType !== 'number'
                    ? 'border-dashed border-indigo-400 bg-indigo-50/40'
                    : 'border-dashed border-slate-200 bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-indigo-800 flex items-center gap-1">
                    <Layers size={12} /> Seri / Renk (Legend)
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {supportsMultiSeries ? 'Opsiyonel' : 'Çubuk/Çizgi/Tablo'}
                  </span>
                </div>

                {!supportsMultiSeries ? (
                  <div className="text-[11px] text-slate-400 py-1.5 text-center">
                    Çubuk, Çizgi veya Tablo seçildiğinde aktif olur
                  </div>
                ) : seriesCol ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1.5 bg-indigo-600 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs">
                      <span className="truncate" title={formatColRefLabel(seriesCol)}>
                        {formatColRefLabel(seriesCol)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSeriesCol('')}
                        title="Seri kırılımını temizle"
                        className="text-indigo-200 hover:text-white"
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <div className="text-[10px] text-indigo-700/80">
                      Grafik bu alana göre renklendirilir (En yüksek 8 seri).
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 py-1.5 text-center">
                    Alt kırılım için sütun bırakın (örn: Durum, Birim)
                  </div>
                )}
              </div>

              {/* RAF 4: Filtreler */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setActiveDropZone('filter');
                }}
                onDragLeave={() => activeDropZone === 'filter' && setActiveDropZone(null)}
                onDrop={(e) => handleDropOnZone(e, 'filter')}
                className={`xl:col-span-3 p-3 rounded-xl border-2 transition ${
                  activeDropZone === 'filter'
                    ? 'border-[#F37021] bg-orange-50/70 scale-[1.01]'
                    : isDragging
                    ? 'border-dashed border-orange-300 bg-orange-50/30'
                    : 'border-dashed border-slate-200 bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#C2410C] flex items-center gap-1">
                    <Filter size={12} /> Filtreler ({filters.length})
                  </span>
                  <button
                    type="button"
                    onClick={addEmptyFilter}
                    className="text-[10px] font-bold text-[#0066B2] hover:text-[#F37021] flex items-center gap-0.5"
                  >
                    <Plus size={11} /> Ekle
                  </button>
                </div>

                {filters.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {filters.map((f, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-100 text-[#C2410C] text-[10px] font-bold"
                      >
                        {formatColRefLabel(f.column)}
                        {f.value !== '' ? `: ${f.value}` : ''}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 py-1 text-center">
                    Filtrelemek için sütun bırakın
                  </div>
                )}
              </div>

              {/* RAF 5: Panel Tarih Ekseni */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setActiveDropZone('date');
                }}
                onDragLeave={() => activeDropZone === 'date' && setActiveDropZone(null)}
                onDrop={(e) => handleDropOnZone(e, 'date')}
                className={`xl:col-span-3 p-3 rounded-xl border-2 transition ${
                  activeDropZone === 'date'
                    ? 'border-[#F37021] bg-orange-50/70 scale-[1.01]'
                    : isDragging && draggingType === 'date'
                    ? 'border-dashed border-purple-400 bg-purple-50/40'
                    : 'border-dashed border-slate-200 bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-purple-800 flex items-center gap-1">
                    <Calendar size={12} /> Panel Tarih Ekseni
                  </span>
                  <span className="text-[10px] text-slate-400">Opsiyonel</span>
                </div>

                {dateCol ? (
                  <div className="flex items-center justify-between gap-1.5 bg-purple-700 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs">
                    <span className="truncate">{formatColRefLabel(dateCol)}</span>
                    <button
                      type="button"
                      onClick={() => setDateCol('')}
                      title="Tarih bağlantısını kaldır"
                      className="text-purple-200 hover:text-white"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 py-1 text-center">
                    Tarih sütunu sürükleyin
                  </div>
                )}
              </div>
            </div>

            {/* Aktif Filtre Satırları */}
            {filters.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                {filters.map((f, idx) => {
                  const colMeta = getColumnMetaByRef(f.column);
                  const targetTblFull = colMeta?.tableRef?.full_name || currentTable?.full_name;
                  const rawCol = colMeta?.name || f.column;
                  const listId = `filter-vals-${idx}-${rawCol}`;
                  const cacheKey = `${selectedDsId}::${targetTblFull}::${rawCol}`;
                  const suggestions = distinctCache[cacheKey] || [];

                  return (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center gap-2 bg-orange-50/50 p-2 rounded-lg border border-orange-200/70 text-xs"
                    >
                      <span className="text-[10px] font-bold uppercase text-[#C2410C] px-1">
                        Filtre {idx + 1}
                      </span>
                      <select
                        value={f.column}
                        onChange={(e) => updateFilter(idx, 'column', e.target.value)}
                        className="px-2 py-1 bg-white border border-slate-300 rounded text-xs font-semibold text-[#0B2E59]"
                      >
                        {allColumns.map((c) => (
                          <option key={c.ref} value={c.ref}>
                            {c.displayLabel}
                          </option>
                        ))}
                      </select>

                      <select
                        value={f.operator}
                        onChange={(e) => updateFilter(idx, 'operator', e.target.value)}
                        className="px-2 py-1 bg-white border border-slate-300 rounded text-xs font-mono"
                      >
                        <option value="eq">=</option>
                        <option value="neq">!=</option>
                        <option value="gt">&gt;</option>
                        <option value="gte">&gt;=</option>
                        <option value="lt">&lt;</option>
                        <option value="lte">&lt;=</option>
                        <option value="between">Aralık</option>
                      </select>

                      <input
                        type="text"
                        list={listId}
                        placeholder={
                          suggestions.length > 0
                            ? `Değer seçin veya yazın (${suggestions.length} öneri)...`
                            : 'Değer girin...'
                        }
                        value={f.value}
                        onFocus={() => ensureDistinctValues(colMeta?.tableRef || currentTable, f.column)}
                        onChange={(e) => updateFilter(idx, 'value', e.target.value)}
                        className="min-w-[170px] flex-1 max-w-xs px-2.5 py-1 bg-white border border-slate-300 rounded text-xs"
                      />
                      <datalist id={listId}>
                        {suggestions.map((val, vIdx) => (
                          <option key={vIdx} value={String(val)} />
                        ))}
                      </datalist>

                      {f.operator === 'between' && (
                        <input
                          type="text"
                          list={listId}
                          placeholder="Bitiş değeri"
                          value={f.value_end || ''}
                          onChange={(e) => updateFilter(idx, 'value_end', e.target.value)}
                          className="w-36 px-2.5 py-1 bg-white border border-slate-300 rounded text-xs"
                        />
                      )}

                      <button
                        type="button"
                        onClick={() => setFilters(filters.filter((_, i) => i !== idx))}
                        className="ml-auto p-1 text-slate-400 hover:text-[#C8102E]"
                        title="Filtreyi kaldır"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* KPI Hedef & Kıyaslama Ayarları */}
            {chartType === 'kpi' && (
              <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-sky-50/50 p-3 rounded-xl">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1 flex items-center gap-1">
                    <Target size={12} className="text-[#F37021]" /> Hedef Değer
                  </label>
                  <input
                    type="number"
                    step="any"
                    placeholder="Örn: 10000"
                    value={kpiTarget}
                    onChange={(e) => setKpiTarget(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Birim</label>
                  <input
                    type="text"
                    placeholder="₺, %, Adet"
                    value={kpiUnit}
                    onChange={(e) => setKpiUnit(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Performans Yönü
                  </label>
                  <select
                    value={kpiDirection}
                    onChange={(e) => setKpiDirection(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="higher_is_better">Artış Olumlu</option>
                    <option value="lower_is_better">Azalış Olumlu</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-4 cursor-pointer text-xs font-semibold text-[#0B2E59]">
                  <input
                    type="checkbox"
                    checked={kpiComparePeriod}
                    onChange={(e) => setKpiComparePeriod(e.target.checked)}
                    className="rounded border-slate-300 text-[#0B2E59]"
                  />
                  <span>Önceki dönemle kıyasla</span>
                </label>
              </div>
            )}
          </div>

          {/* 2. CANLI GRAFİK TUVALİ */}
          {workspaceView !== 'data' && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setActiveDropZone('canvas');
              }}
              onDragLeave={() => activeDropZone === 'canvas' && setActiveDropZone(null)}
              onDrop={(e) => handleDropOnZone(e, 'canvas')}
              className={`bg-white p-5 rounded-xl border-2 transition shadow-sm relative ${
                activeDropZone === 'canvas'
                  ? 'border-[#F37021] bg-orange-50/20 ring-4 ring-[#F37021]/15'
                  : 'border-slate-200 border-t-2 border-t-[#0066B2]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 mb-4">
                <div className="flex items-center gap-2 min-w-0">
                  <Eye size={16} className="text-[#0066B2] shrink-0" />
                  <h3 className="font-bold text-[#0B2E59] truncate">
                    {reportName.trim() || suggestedTitle || 'Canlı Rapor Önizlemesi'}
                  </h3>
                  {currentTable && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                      Sayfa: {getTableDisplayName(currentTable)}
                    </span>
                  )}
                  {joins.length > 0 && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200 shrink-0">
                      +{joins.length} JOIN
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 text-[11px]">
                  {previewLoading && (
                    <span className="flex items-center gap-1 text-[#0066B2] font-semibold">
                      <Loader2 size={12} className="animate-spin" /> Hesaplanıyor...
                    </span>
                  )}
                  {previewData && (
                    <>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                        {previewData.rows?.length || 0} Kayıt
                      </span>
                      {previewData.series?.length > 1 && (
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold">
                          {previewData.series.length} Seri
                        </span>
                      )}
                      {previewData.date_granularity && (
                        <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 font-semibold">
                          {DATE_GRANULARITY_OPTIONS.find((g) => g.value === previewData.date_granularity)?.titleLabel}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                        {previewData.cached ? 'Önbellek' : 'Canlı'}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {activeDropZone === 'canvas' && (
                <div className="mb-3 p-3 rounded-lg bg-orange-50 border border-dashed border-[#F37021] text-center text-xs font-bold text-[#C2410C]">
                  Bırakın: Sayısal sütunlar Ölçü (Y), metin/tarih sütunları Kategori (X) olarak eklenir
                </div>
              )}

              {schemaWarning && (
                <div className="mb-4 p-3 bg-amber-50 text-amber-900 rounded-lg text-xs font-medium border border-amber-200 flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                  <span>{schemaWarning}</span>
                </div>
              )}

              {previewError ? (
                <div className="p-4 bg-red-50 text-[#C8102E] rounded-lg text-xs font-medium border border-red-200 flex items-center gap-2">
                  <AlertCircle size={15} /> {previewError}
                </div>
              ) : (
                <ChartRenderer chartType={chartType} data={previewData} />
              )}
            </div>
          )}

          {/* 3. CANLI EXCEL / HAM VERİ TABLOSU */}
          {workspaceView !== 'chart' && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet size={15} className="text-emerald-600" />
                  <span className="text-xs font-bold text-[#0B2E59]">
                    Kaynak Veri Önizleme: {getTableDisplayName(currentTable)}
                  </span>
                  {rawPreview && (
                    <span className="text-[11px] text-slate-500">
                      (İlk {rawPreview.rows?.length || 0} / Toplam {rawPreview.total_count} satır)
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-semibold text-[#0066B2] bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-full">
                  Sütun başlıklarını tutup yukarıdaki grafik/raflara sürükleyebilirsiniz
                </span>
              </div>

              {rawPreviewLoading ? (
                <div className="p-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 size={14} className="animate-spin" /> Veri sayfası yükleniyor...
                </div>
              ) : rawPreviewError ? (
                <div className="p-4 m-3 bg-red-50 text-[#C8102E] rounded-lg text-xs font-medium border border-red-200 flex items-center gap-2">
                  <AlertCircle size={15} /> {rawPreviewError}
                </div>
              ) : !rawPreview || !rawPreview.rows?.length ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  Önizlenecek veri bulunamadı.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead className="bg-slate-100/90 text-slate-700 sticky top-0 z-10 border-b border-slate-200">
                      <tr>
                        <th className="px-2.5 py-2 font-mono text-slate-400 w-9">#</th>
                        {rawPreview.columns.map((col) => {
                          const tMeta = TYPE_META[col.normalized_type] || TYPE_META.text;
                          const TypeIcon = tMeta.icon;
                          const roles = getFieldRoles(currentTable?.full_name, col.name);
                          return (
                            <th
                              key={col.name}
                              draggable
                              onDragStart={(e) => handleFieldDragStart(e, currentTable, col)}
                              onDragEnd={handleFieldDragEnd}
                              onDoubleClick={() => handleQuickAddField(currentTable, col)}
                              title="Rapora eklemek için sürükleyin veya çift tıklayın"
                              className="px-3 py-2 font-bold whitespace-nowrap cursor-grab active:cursor-grabbing hover:bg-sky-100/70 transition border-r border-slate-200/70 select-none"
                            >
                              <div className="flex items-center gap-1.5">
                                <GripVertical size={11} className="text-slate-400 shrink-0" />
                                <TypeIcon size={11} className="text-[#0066B2] shrink-0" />
                                <span className="text-[#0B2E59]">{formatIdentifier(col.name)}</span>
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
                          <td className="px-2.5 py-1.5 font-mono text-slate-400">{rIdx + 1}</td>
                          {rawPreview.columns.map((col) => (
                            <td
                              key={col.name}
                              className="px-3 py-1.5 whitespace-nowrap max-w-[220px] truncate text-slate-700 border-r border-slate-100"
                            >
                              {row[col.name] === null || row[col.name] === undefined ? (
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

          {/* 4. RAPORU KAYDET / GÜNCELLE KARTI */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <h4 className="font-bold text-[#0B2E59] text-sm flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#F37021]" />
                <span>
                  {editingReportId
                    ? 'Mevcut Raporu Güncelle'
                    : 'Raporu Kurumsal Kütüphaneye Kaydet'}
                </span>
              </h4>
              <div className="flex items-center gap-2">
                {suggestedTitle && reportName !== suggestedTitle && (
                  <button
                    type="button"
                    onClick={() => setReportName(suggestedTitle)}
                    className="text-[11px] font-semibold text-[#0066B2] hover:text-[#F37021] flex items-center gap-1"
                  >
                    <Wand2 size={12} /> Başlık Öner: &ldquo;{suggestedTitle}&rdquo;
                  </button>
                )}
                {editingReportId && (
                  <button
                    type="button"
                    onClick={resetBuilderToNew}
                    className="text-xs font-semibold text-slate-500 hover:text-[#C8102E] flex items-center gap-1"
                  >
                    <RotateCcw size={12} /> İptal
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Rapor Başlığı *
                </label>
                <input
                  type="text"
                  placeholder={suggestedTitle || 'Örn: İlçe Bazlı Toplam Yatırım Tutarı'}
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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Panele Ekle (Opsiyonel)
                </label>
                <select
                  value={targetDashboardId}
                  onChange={(e) => setTargetDashboardId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-700"
                >
                  <option value="">
                    {editingReportId ? 'Panel yerleşimini değiştirme' : 'Yalnızca kütüphaneye kaydet'}
                  </option>
                  {dashboards.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Açıklama / Metodoloji Notu
                </label>
                <input
                  type="text"
                  placeholder="Raporun kapsamı ve veri güncelleme periyodu..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Yayın Durumu
              </label>
              <select
                value={reportStatus}
                onChange={(e) => setReportStatus(e.target.value)}
                className="w-full md:w-1/2 px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg text-slate-700"
              >
                <option value="draft">Taslak (Sadece Analist ve Yöneticiler)</option>
                <option value="published">Yayında (Kurumsal İzleyiciler de Görür)</option>
                <option value="archived">Arşiv (Gizli / Arşivlenmiş)</option>
              </select>
            </div>

            {saveStatus.text && (
              <div
                className={`p-3 rounded-lg text-xs font-medium flex items-center gap-2 border ${
                  saveStatus.type === 'error'
                    ? 'bg-red-50 text-[#C8102E] border-red-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}
              >
                {saveStatus.type === 'error' ? (
                  <AlertCircle size={15} />
                ) : (
                  <CheckCircle2 size={15} />
                )}
                <span>{saveStatus.text}</span>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveReport(false)}
                className="px-5 py-2.5 bg-[#0B2E59] hover:bg-[#0066B2] text-white rounded-lg text-sm font-semibold flex items-center gap-2 shadow-sm transition disabled:opacity-50"
              >
                <Save size={15} />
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
                  <CheckCircle2 size={15} />
                  <span>Kaydet ve Panele Dön</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* KAYITLI RAPOR KÜTÜPHANESİ */}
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
                <th className="px-4 py-3 font-semibold">Yayın Durumu</th>
                <th className="px-4 py-3 font-semibold">Görsel Tipi</th>
                <th className="px-4 py-3 font-semibold">Birim Kapsamı</th>
                <th className="px-4 py-3 font-semibold">Veri Kaynağı</th>
                <th className="px-5 py-3 text-right font-semibold">İşlemler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredReports.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                    Kayıtlı rapor bulunamadı. Yukarıdaki stüdyodan ilk raporunuzu oluşturun.
                  </td>
                </tr>
              ) : (
                filteredReports.map((rep) => {
                  const isScoped = rep.department_id !== null && rep.department_id !== undefined;
                  const canEditRow =
                    isAdmin ||
                    (user?.role === 'analyst' &&
                      (rep.department_id !== null || rep.created_by === user?.id));
                  const isBeingEdited = editingReportId === rep.id;
                  const statusKey = rep.status || 'published';
                  const statusMeta = PUBLISH_STATUS_META[statusKey] || PUBLISH_STATUS_META.draft;
                  const isPublished = statusKey === 'published';
                  const isStatusBusy = statusChangingId === rep.id;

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
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full border font-semibold text-[11px] ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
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
                              disabled={isStatusBusy}
                              onClick={() =>
                                handleQuickStatusChange(rep, isPublished ? 'draft' : 'published')
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold transition disabled:opacity-50 ${
                                isPublished
                                  ? 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {isStatusBusy ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <CheckCircle2 size={12} />
                              )}
                              {isPublished ? 'Taslağa Çek' : 'Yayına Al'}
                            </button>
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