import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import useReportPreview from '../hooks/useReportPreview';
import BuilderTopBar from '../components/report-builder/BuilderTopBar';
import FieldTreePanel from '../components/report-builder/FieldTreePanel';
import PreviewStage from '../components/report-builder/PreviewStage';
import ConfigPanel from '../components/report-builder/ConfigPanel';
import JoinWizardModal from '../components/report-builder/JoinWizardModal';
import CalculatedMetricModal from '../components/report-builder/CalculatedMetricModal';
import SavedReportsLibrary from '../components/report-builder/SavedReportsLibrary';
import {
  AGG_OPTIONS,
  DATE_GRANULARITY_OPTIONS,
  MAX_CALCULATED_METRICS,
  MAX_EXTRA_METRICS,
  MAX_JOINS,
  PUBLISH_STATUS_META,
  formatColRefLabel,
  formatIdentifier,
  getTableDisplayName,
  isDistrictColumn,
  isIdColumn,
  isTimeLikeColumn,
} from '../components/report-builder/constants';

function extractJoinAliasIndex(colRef) {
  if (typeof colRef !== 'string') return null;
  const match = colRef.match(/^j(\d+)\.(.+)$/);
  return match ? { idx: Number(match[1]) - 1, col: match[2] } : null;
}

function computeJoinRemoval(currentJoins, idxToRemove) {
  const removedIndices = new Set([idxToRemove]);
  let expanded = true;

  // Silinen JOIN'e bağımlı sonraki JOIN'leri de zincirleme olarak tespit et
  while (expanded) {
    expanded = false;
    currentJoins.forEach((j, idx) => {
      if (removedIndices.has(idx)) return;
      const refInfo = extractJoinAliasIndex(j.left_column);
      if (refInfo && removedIndices.has(refInfo.idx)) {
        removedIndices.add(idx);
        expanded = true;
      }
    });
  }

  // Kalan JOIN'ler için eski alias -> yeni alias haritası oluştur
  const indexToNewAlias = new Map();
  let nextNum = 1;
  currentJoins.forEach((_, idx) => {
    if (!removedIndices.has(idx)) {
      indexToNewAlias.set(idx, `j${nextNum}`);
      nextNum += 1;
    }
  });

  const remapRef = (ref) => {
    if (!ref) return ref;
    const refInfo = extractJoinAliasIndex(ref);
    if (!refInfo) return ref;
    const newAlias = indexToNewAlias.get(refInfo.idx);
    return newAlias ? `${newAlias}.${refInfo.col}` : null;
  };

  const keptJoins = currentJoins
    .filter((_, idx) => !removedIndices.has(idx))
    .map((j) => ({
      ...j,
      left_column: remapRef(j.left_column) || j.left_column,
    }));

  return {
    keptJoins,
    remapRef,
    dependentRemovedCount: removedIndices.size - 1,
  };
}

export default function ReportBuilder() {
  const { user, getDepartmentName, getDepartmentPath } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const returnDashboardId = searchParams.get('returnDashboardId');
  const autoLoadedEditIdRef = useRef(null);
  const toastTimerRef = useRef(null);

  // Çalışma alanı modu, sekme ve daraltılabilir yan paneller
  const [mode, setMode] = useState('simple'); // 'simple' | 'advanced'
  const [activeTab, setActiveTab] = useState('data'); // 'data' | 'filters' | 'appearance' | 'advanced'
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false);
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState(false);

  // Temel listeler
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

  // Ham veri önizlemesi
  const [rawPreview, setRawPreview] = useState(null);
  const [rawPreviewLoading, setRawPreviewLoading] = useState(false);
  const [rawPreviewError, setRawPreviewError] = useState('');

  // Sürükle-bırak & toast
  const [draggingField, setDraggingField] = useState(null);
  const [activeDropZone, setActiveDropZone] = useState(null);
  const [uxToast, setUxToast] = useState('');

  // Filtre benzersiz değer önerileri cache
  const [distinctCache, setDistinctCache] = useState({});

  // Düzenleme modu
  const [editingReportId, setEditingReportId] = useState(null);
  const pendingEditConfigRef = useRef(null);

  // JOIN sihirbazı state'leri
  const [joins, setJoins] = useState([]);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [draftJoinTableKey, setDraftJoinTableKey] = useState('');
  const [draftJoinType, setDraftJoinType] = useState('LEFT');
  const [draftJoinLeftCol, setDraftJoinLeftCol] = useState('');
  const [draftJoinRightCol, setDraftJoinRightCol] = useState('');

  // Hesaplanmış metrik sihirbazı state'leri
  const [calculatedMetrics, setCalculatedMetrics] = useState([]);
  const [showCalcModal, setShowCalcModal] = useState(false);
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

  // Rapor meta ve sorgu ayarları
  const [reportName, setReportName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState(user?.department_id ?? null);
  const [reportStatus, setReportStatus] = useState('draft');
  const [statusChangingId, setStatusChangingId] = useState(null);
  const [targetDashboardId, setTargetDashboardId] = useState('');
  const [chartType, setChartType] = useState('bar');
  const [metricCol, setMetricCol] = useState('');
  const [aggregation, setAggregation] = useState('COUNT');
  const [extraMetrics, setExtraMetrics] = useState([]);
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

  // Uyarı ve kayıt durumu
  const [schemaWarning, setSchemaWarning] = useState('');
  const [saveStatus, setSaveStatus] = useState({ type: '', text: '' });
  const [saving, setSaving] = useState(false);

  // Kaydedilmemiş değişiklik takibi
  const [lastSavedSnapshot, setLastSavedSnapshot] = useState('');
  const markCleanOnNextSnapshotRef = useRef(true);

  const supportsMultiSeries =
    chartType === 'bar' || chartType === 'line' || chartType === 'table';

  const notifyUx = (msg) => {
    setUxToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setUxToast(''), 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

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

  // JOIN ile bağlı tabloların alias eşleşmesi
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

  // Ana tablo + tüm bağlı tabloların birleşik sütun listesi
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
            displayLabel: `${formatIdentifier(c.name)} (${getTableDisplayName(tbl)})`,
          });
        });
      }
    });
    return list;
  }, [currentTable, joins, tables]);

  const getColumnMetaByRef = (ref) =>
    allColumns.find((c) => c.ref === ref) || null;

  const isDateDimension = useMemo(() => {
    if (!dimensionCol) return false;
    return getColumnMetaByRef(dimensionCol)?.normalized_type === 'date';
  }, [allColumns, dimensionCol]);

  const primaryCalcMetric = useMemo(
    () => calculatedMetrics.find((c) => c.use_as_primary) || null,
    [calculatedMetrics]
  );

  // Ana tablo ve zaten bağlı tabloları aday listesinden çıkar
  const joinCandidateTables = useMemo(() => {
    const alreadyJoinedKeys = new Set(
      joins.map((j) => `${j.schema_name}.${j.table_name}`)
    );
    return tables.filter(
      (t) =>
        t.full_name !== selectedTableKey &&
        !alreadyJoinedKeys.has(`${t.schema_name}.${t.table_name}`)
    );
  }, [tables, selectedTableKey, joins]);

  const selectedDraftJoinTable = useMemo(
    () => joinCandidateTables.find((t) => t.full_name === draftJoinTableKey) || null,
    [joinCandidateTables, draftJoinTableKey]
  );

  const hasAdvancedFeatures = Boolean(
    joins.length > 0 ||
      calculatedMetrics.length > 0 ||
      extraMetrics.length > 0 ||
      seriesCol ||
      dateCol
  );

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
          (t) =>
            t.schema_name === jSpec.schema_name &&
            t.table_name === jSpec.table_name
        );
      }
    }
    if (!targetTbl) return;

    const cacheKey = `${selectedDsId}::${targetTbl.full_name}::${rawColName}`;
    if (distinctCache[cacheKey]) return;
    try {
      const { data } = await api.get(
        `/api/datasources/${selectedDsId}/distinct-values`,
        {
          params: {
            schema_name: targetTbl.schema_name,
            table_name: targetTbl.table_name,
            column_name: rawColName,
            limit: 50,
          },
        }
      );
      setDistinctCache((prev) => ({
        ...prev,
        [cacheKey]: Array.isArray(data.values) ? data.values : [],
      }));
    } catch {
      // sessiz geç
    }
  };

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
        `Kayıtlı "${cfg.table_name}" tablosu bu veri kaynağında bulunamadı; "${getTableDisplayName(matchedTbl)}" tablosuna geçildi.`
      );
    }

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
          (t) =>
            t.schema_name === j.schema_name && t.table_name === j.table_name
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
      cfg.dimension_column && validColRefs.has(cfg.dimension_column)
        ? cfg.dimension_column
        : '';
    setDimensionCol(resolvedDim);
    setDateGranularity(
      colTypeByRef[resolvedDim] === 'date' && cfg.date_granularity
        ? cfg.date_granularity
        : ''
    );

    const resolvedSeries =
      cfg.series_column && validColRefs.has(cfg.series_column)
        ? cfg.series_column
        : '';
    setSeriesCol(resolvedSeries);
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

    setDateCol(
      cfg.date_column && validColRefs.has(cfg.date_column)
        ? cfg.date_column
        : ''
    );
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
      cfg.kpi_target !== null && cfg.kpi_target !== undefined
        ? String(cfg.kpi_target)
        : ''
    );
    setKpiUnit(cfg.kpi_unit || '');
    setKpiDirection(cfg.kpi_direction || 'higher_is_better');
    setKpiComparePeriod(Boolean(cfg.kpi_compare_period));
    setSchemaWarning(warnings.join(' '));

    // Gelişmiş özellik kullanan rapor açıldığında Gelişmiş Mod'a geç
    if (
      validJoins.length > 0 ||
      loadedCalcs.length > 0 ||
      loadedExtras.length > 0 ||
      Boolean(resolvedSeries)
    ) {
      setMode('advanced');
    }

    markCleanOnNextSnapshotRef.current = true;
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
        const targetRep = repList.find(
          (r) => String(r.id) === String(editIdParam)
        );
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

  // Veri kaynağı değişince tabloları keşfet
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
        markCleanOnNextSnapshotRef.current = true;
      } else {
        setSelectedTableKey('');
      }
    });
  }, [selectedDsId]);

  // Seçili tablo değiştiğinde ham veri önizlemesini çek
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
          setRawPreviewError(
            err.response?.data?.detail || 'Veri önizlemesi yüklenemedi.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setRawPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDsId, currentTable?.full_name]);

  // Tablo birleştirme sihirbazı yardımcıları
  const prepareJoinDefaults = (targetFullName) => {
    setDraftJoinTableKey(targetFullName);
    const rightTbl = tables.find((t) => t.full_name === targetFullName);
    if (!rightTbl || !allColumns.length) {
      setDraftJoinLeftCol('');
      setDraftJoinRightCol('');
      return;
    }
    const rightColNames = new Set(rightTbl.columns.map((c) => c.name));
    const commonMatch = allColumns.find((lc) => rightColNames.has(lc.name));
    if (commonMatch) {
      setDraftJoinLeftCol(commonMatch.ref);
      setDraftJoinRightCol(commonMatch.name);
    } else {
      setDraftJoinLeftCol(allColumns[0]?.ref || '');
      setDraftJoinRightCol(rightTbl.columns[0]?.name || '');
    }
  };

  const handleOpenJoinWizard = () => {
    const isDraftStillCandidate = joinCandidateTables.some(
      (t) => t.full_name === draftJoinTableKey
    );
    if (!isDraftStillCandidate) {
      if (joinCandidateTables.length > 0) {
        prepareJoinDefaults(joinCandidateTables[0].full_name);
      } else {
        setDraftJoinTableKey('');
        setDraftJoinLeftCol('');
        setDraftJoinRightCol('');
      }
    }
    setShowJoinModal(true);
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
    setJoins((prev) => [...prev, nextJoin]);
    setExpandedTables((prev) => ({
      ...prev,
      [selectedDraftJoinTable.full_name]: true,
    }));
    setDraftJoinTableKey('');
    setDraftJoinLeftCol('');
    setDraftJoinRightCol('');
    setShowJoinModal(false);
    notifyUx(`"${getTableDisplayName(selectedDraftJoinTable)}" rapora bağlandı.`);
  };

  // Bağımlı JOIN kontrolü + kalan alias referanslarını güvenli yeniden eşleme
  const handleRemoveJoin = (idxToRemove) => {
    const { keptJoins, remapRef, dependentRemovedCount } = computeJoinRemoval(
      joins,
      idxToRemove
    );

    setJoins(keptJoins);

    const nextMetric = remapRef(metricCol);
    if (nextMetric === null) {
      setMetricCol(currentTable?.columns?.[0]?.name || '');
    } else if (nextMetric !== metricCol) {
      setMetricCol(nextMetric);
    }

    const nextDim = remapRef(dimensionCol);
    setDimensionCol(nextDim || '');

    const nextSeries = remapRef(seriesCol);
    setSeriesCol(nextSeries || '');

    const nextDate = remapRef(dateCol);
    setDateCol(nextDate || '');

    setExtraMetrics((prev) =>
      prev
        .map((em) => ({ ...em, column: remapRef(em.column) }))
        .filter((em) => Boolean(em.column))
    );

    setFilters((prev) =>
      prev
        .map((f) => ({ ...f, column: remapRef(f.column) }))
        .filter((f) => Boolean(f.column))
    );

    setCalculatedMetrics((prev) =>
      prev
        .map((cm) => ({
          ...cm,
          left_column: remapRef(cm.left_column),
          right_column:
            cm.right_type === 'column'
              ? remapRef(cm.right_column)
              : cm.right_column,
        }))
        .filter(
          (cm) =>
            Boolean(cm.left_column) &&
            (cm.right_type === 'constant' || Boolean(cm.right_column))
        )
    );

    if (draftJoinLeftCol) {
      const remappedDraftLeft = remapRef(draftJoinLeftCol);
      setDraftJoinLeftCol(
        remappedDraftLeft || currentTable?.columns?.[0]?.name || ''
      );
    }

    notifyUx(
      dependentRemovedCount > 0
        ? `Tablo bağlantısı ve ona bağlı ${dependentRemovedCount} alt bağlantı kaldırıldı.`
        : 'Tablo bağlantısı kaldırıldı.'
    );
  };

  // Hesaplanmış metrik sihirbazı yardımcıları
  const handleOpenCalcModal = () => {
    if (!draftCalc.left_column && allColumns.length > 0) {
      const nums = allColumns.filter(
        (c) => c.normalized_type === 'number' && !isIdColumn(c.name)
      );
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
    setShowCalcModal(true);
  };

  const handleAddCalculatedMetric = () => {
    if (calculatedMetrics.length >= MAX_CALCULATED_METRICS) {
      notifyUx(
        `En fazla ${MAX_CALCULATED_METRICS} hesaplanmış metrik eklenebilir.`
      );
      return;
    }
    const trimmedLabel = draftCalc.label.trim();
    if (!trimmedLabel) {
      notifyUx(
        'Lütfen hesaplanmış metrik için bir ad yazın (örn. Gerçekleşme Oranı %).'
      );
      return;
    }
    if (!draftCalc.left_column) {
      notifyUx('Lütfen 1. ölçü sütununu seçin.');
      return;
    }
    if (draftCalc.right_type === 'column' && !draftCalc.right_column) {
      notifyUx('Lütfen 2. ölçü sütununu seçin.');
      return;
    }
    if (
      draftCalc.right_type === 'constant' &&
      (draftCalc.right_constant === '' ||
        Number.isNaN(Number(draftCalc.right_constant)))
    ) {
      notifyUx('Lütfen geçerli bir sabit sayı girin.');
      return;
    }

    const newItem = {
      label: trimmedLabel,
      left_column: draftCalc.left_column,
      left_agg: draftCalc.left_agg,
      operator: draftCalc.operator,
      right_type: draftCalc.right_type,
      right_column:
        draftCalc.right_type === 'column' ? draftCalc.right_column : null,
      right_agg: draftCalc.right_agg,
      right_constant:
        draftCalc.right_type === 'constant'
          ? Number(draftCalc.right_constant)
          : null,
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
    setShowCalcModal(false);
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

    if (
      (preserveRole === 'metric' || preserveRole === 'extra_metric') &&
      droppedCol
    ) {
      setMetricCol(droppedCol.name);
      const isNum =
        droppedCol.normalized_type === 'number' && !isIdColumn(droppedCol.name);
      setAggregation(isNum ? 'SUM' : 'COUNT');
      const dimCol =
        cols.find(
          (c) =>
            c.name !== droppedCol.name &&
            c.normalized_type === 'text' &&
            !isIdColumn(c.name)
        ) ||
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
        (c) =>
          c.name !== droppedCol.name &&
          c.normalized_type === 'number' &&
          !isIdColumn(c.name)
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
      setFilters([
        { column: droppedCol.name, operator: 'eq', value: '', value_end: '' },
      ]);
      ensureDistinctValues(tbl, droppedCol.name);
      setActiveTab('filters');
    } else {
      applySmartDefaults(tbl);
    }

    notifyUx(`"${getTableDisplayName(tbl)}" tablosuna geçildi.`);
  };

  // Sürükle-Bırak ve Rol Atama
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
    if (!supportsMultiSeries) setChartType('bar');
    if (extraMetrics.length >= MAX_EXTRA_METRICS) {
      notifyUx(
        `En fazla ${MAX_EXTRA_METRICS + 1} ölçü aynı anda karşılaştırılabilir.`
      );
      return;
    }
    const isNum = colObj?.normalized_type === 'number' && !isIdColumn(colRef);
    const defaultAgg = isNum ? 'SUM' : 'COUNT';
    if (
      (metricCol === colRef && aggregation === defaultAgg) ||
      extraMetrics.some(
        (em) => em.column === colRef && em.aggregation === defaultAgg
      )
    ) {
      notifyUx(`"${formatColRefLabel(colRef)}" zaten ölçüler arasında.`);
      return;
    }
    if (seriesCol) setSeriesCol('');
    setExtraMetrics((prev) => [
      ...prev,
      { column: colRef, aggregation: defaultAgg },
    ]);
    notifyUx(
      `"${formatColRefLabel(colRef)}" karşılaştırma ölçüsü olarak eklendi.`
    );
  };

  const assignFieldToRole = (tbl, col, role) => {
    if (!tbl || !col) return;

    const joinAlias = joinedTableAliasMap[tbl.full_name];
    const isBaseOrJoined =
      tbl.full_name === selectedTableKey || Boolean(joinAlias);

    if (!isBaseOrJoined) {
      if (role === 'canvas') {
        const smartRole =
          col.normalized_type === 'number' && !isIdColumn(col.name)
            ? 'metric'
            : 'dimension';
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
        col.normalized_type === 'number' && !isIdColumn(col.name)
          ? 'metric'
          : 'dimension';
    }

    if (resolvedRole === 'metric') {
      setMetricCol(colRef);
      if (col.normalized_type === 'number' && !isIdColumn(col.name)) {
        setAggregation((prev) => (prev === 'COUNT' ? 'SUM' : prev));
      } else {
        setAggregation('COUNT');
      }
      notifyUx(
        `"${formatColRefLabel(colRef)}" Değer / Ölçü (Y) alanına eklendi.`
      );
    } else if (resolvedRole === 'extra_metric') {
      appendExtraMetric(colRef, col);
      if (mode === 'advanced') setActiveTab('advanced');
    } else if (resolvedRole === 'dimension') {
      if (chartType === 'kpi') setChartType('bar');
      if (seriesCol === colRef) setSeriesCol('');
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
      notifyUx(
        `"${formatColRefLabel(colRef)}" Kategori / Kırılım (X) alanına eklendi.`
      );
    } else if (resolvedRole === 'series') {
      if (colRef === dimensionCol) {
        notifyUx('Seri (S) alanı kategori (X) ekseni ile aynı sütun olamaz.');
        return;
      }
      if (!supportsMultiSeries) setChartType('bar');
      if (extraMetrics.length > 0) setExtraMetrics([]);
      setSeriesCol(colRef);
      if (mode === 'advanced') setActiveTab('advanced');
      notifyUx(
        `"${formatColRefLabel(colRef)}" Seri / Renk kırılımı olarak eklendi.`
      );
    } else if (resolvedRole === 'filter') {
      setFilters((prev) => [
        ...prev,
        { column: colRef, operator: 'eq', value: '', value_end: '' },
      ]);
      ensureDistinctValues(tbl, colRef);
      setActiveTab('filters');
      setRightPanelCollapsed(false);
      notifyUx(`"${formatColRefLabel(colRef)}" Filtreler sekmesine eklendi.`);
    } else if (resolvedRole === 'date') {
      if (col.normalized_type !== 'date') {
        notifyUx(
          'Panel tarih filtresi için yalnızca Tarih tipindeki sütunlar bağlanabilir.'
        );
        return;
      }
      setDateCol(colRef);
      if (mode === 'advanced') setActiveTab('advanced');
      notifyUx(`"${formatColRefLabel(colRef)}" Panel Tarih Eksenine bağlandı.`);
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
      col.normalized_type === 'number' && !isIdColumn(col.name)
        ? 'metric'
        : 'dimension';
    assignFieldToRole(tbl, col, smartRole);
  };

  // Sağ panel seçicileri
  const handleSelectMetricCol = (colRef) => {
    setMetricCol(colRef);
    const meta = getColumnMetaByRef(colRef);
    if (!meta) return;
    if (meta.normalized_type === 'number' && !isIdColumn(meta.name)) {
      setAggregation((prev) => (prev === 'COUNT' ? 'SUM' : prev));
    } else {
      setAggregation('COUNT');
    }
  };

  const handleSelectDimensionCol = (colRef) => {
    setDimensionCol(colRef);
    if (!colRef) {
      setDateGranularity('');
      return;
    }
    if (seriesCol === colRef) setSeriesCol('');
    const meta = getColumnMetaByRef(colRef);
    if (meta?.normalized_type === 'date') {
      setDateGranularity((prev) => prev || 'month');
    } else {
      setDateGranularity('');
    }
    if (isTimeLikeColumn(meta)) {
      setSortBy('dimension');
      setSortDir('ASC');
    } else {
      setSortBy('metric');
      setSortDir('DESC');
    }
  };

  const handleSelectSeriesCol = (colRef) => {
    if (colRef && extraMetrics.length > 0) {
      setExtraMetrics([]);
    }
    setSeriesCol(colRef);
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
      if (
        !currentCol ||
        currentCol.normalized_type !== 'number' ||
        isIdColumn(currentCol.ref)
      ) {
        const betterNum =
          allColumns.find(
            (c) => c.normalized_type === 'number' && !isIdColumn(c.name)
          ) || allColumns.find((c) => c.normalized_type === 'number');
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
          notifyUx(
            `"${formatColRefLabel(item.column)}" sayısal bir alan olmadığından yalnızca Kayıt Sayısı hesaplanabilir.`
          );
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
      allColumns.find(
        (c) =>
          c.normalized_type === 'number' &&
          !isIdColumn(c.name) &&
          !used.has(c.ref)
      ) || allColumns.find((c) => !used.has(c.ref));
    if (!nextNum) {
      notifyUx('Karşılaştırılabilecek başka sütun kalmadı.');
      return;
    }
    appendExtraMetric(nextNum.ref, nextNum);
  };

  // Başlık önerisi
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
        ? DATE_GRANULARITY_OPTIONS.find((g) => g.value === dateGranularity)
            ?.titleLabel || ''
        : '';
    const prefix = granLabel
      ? `${granLabel} `
      : `${formatIdentifier(dimensionCol)} Bazlı `;

    if (supportsMultiSeries && seriesCol) {
      return `${prefix}${formatIdentifier(seriesCol)} Kırılımlı ${metricTitle}`;
    }
    if (supportsMultiSeries && extraMetrics.length > 0 && !primaryCalcMetric) {
      const secondLabel = formatIdentifier(extraMetrics[0].column);
      return `${prefix}${formatIdentifier(metricCol)} ve ${secondLabel} Karşılaştırması`;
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

  // Görselleştirme önerisi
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
        text: 'Zaman/dönem verisi algılandı — Çizgi Grafik olarak görüntüle',
      };
    }
    return null;
  }, [
    dimensionCol,
    allColumns,
    chartType,
    seriesCol,
    extraMetrics,
    calculatedMetrics,
  ]);

  // Memoize edilmiş QueryConfig
  const queryConfig = useMemo(() => {
    if (!currentTable || !metricCol) return null;

    const validFilters = filters.filter((f) => {
      if (
        !f.column ||
        f.value === '' ||
        f.value === null ||
        f.value === undefined
      ) {
        return false;
      }
      if (f.operator === 'between') {
        return (
          f.value_end !== '' &&
          f.value_end !== null &&
          f.value_end !== undefined
        );
      }
      return true;
    });

    const parsedTarget =
      chartType === 'kpi' && kpiTarget !== '' && !Number.isNaN(Number(kpiTarget))
        ? Number(kpiTarget)
        : null;

    const effectiveSeries =
      supportsMultiSeries && seriesCol && seriesCol !== dimensionCol
        ? seriesCol
        : null;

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
      chartType !== 'kpi' && isDateDimension && dateGranularity
        ? dateGranularity
        : null;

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
  }, [
    currentTable,
    joins,
    metricCol,
    aggregation,
    extraMetrics,
    calculatedMetrics,
    chartType,
    dimensionCol,
    isDateDimension,
    dateGranularity,
    supportsMultiSeries,
    seriesCol,
    stacked,
    dateCol,
    filters,
    sortBy,
    sortDir,
    rowLimit,
    kpiTarget,
    kpiUnit,
    kpiDirection,
    kpiComparePeriod,
  ]);

  // Yarış durumu korumalı canlı önizleme hook'u
  const {
    previewData,
    previewLoading,
    previewError,
    lastUpdatedAt,
    isStale,
    refresh: refreshPreview,
  } = useReportPreview({
    enabled: Boolean(selectedDsId && queryConfig),
    datasourceId: selectedDsId,
    chartType,
    queryConfig,
  });

  // Kaydedilmemiş değişiklik snapshot kontrolü
  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        reportName,
        description,
        departmentId,
        reportStatus,
        selectedDsId,
        chartType,
        queryConfig,
      }),
    [
      reportName,
      description,
      departmentId,
      reportStatus,
      selectedDsId,
      chartType,
      queryConfig,
    ]
  );

  useEffect(() => {
    if (queryConfig && markCleanOnNextSnapshotRef.current) {
      markCleanOnNextSnapshotRef.current = false;
      setLastSavedSnapshot(currentSnapshot);
    }
  }, [currentSnapshot, queryConfig]);

  const hasUnsavedChanges = Boolean(
    lastSavedSnapshot && currentSnapshot !== lastSavedSnapshot
  );

  // Filtre aksiyonları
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

  const updateFilterPatch = (idx, patch) => {
    setFilters((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], ...patch };
      return next;
    });
  };

  // Yeni rapor / düzenleme / silme / kaydetme
  const resetBuilderToNew = () => {
    setEditingReportId(null);
    setReportName('');
    setDescription('');
    setDepartmentId(user?.department_id ?? null);
    setReportStatus('draft');
    setTargetDashboardId('');
    setChartType('bar');
    setJoins([]);
    setShowJoinModal(false);
    setCalculatedMetrics([]);
    setShowCalcModal(false);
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
    markCleanOnNextSnapshotRef.current = true;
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
      const { data } = await api.patch(`/api/reports/${rep.id}/status`, {
        status: nextStatus,
      });
      setSavedReports((prev) =>
        prev.map((item) => (item.id === rep.id ? { ...item, ...data } : item))
      );
      if (editingReportId === rep.id) {
        setReportStatus(data?.status || nextStatus);
        markCleanOnNextSnapshotRef.current = true;
      }
      const nextLabel = (
        PUBLISH_STATUS_META[nextStatus] || PUBLISH_STATUS_META.draft
      ).label;
      setSaveStatus({
        type: 'success',
        text: `"${rep.name}" raporunun yayın durumu "${nextLabel}" olarak güncellendi.`,
      });
    } catch (err) {
      setSaveStatus({
        type: 'error',
        text:
          err.response?.data?.detail || 'Rapor yayın durumu güncellenemedi.',
      });
    } finally {
      setStatusChangingId(null);
    }
  };

  const handleDeleteReport = async (rep) => {
    if (
      !window.confirm(
        `"${rep.name}" raporunu kalıcı olarak silmek istediğinize emin misiniz?`
      )
    ) {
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

  const handleSaveReport = async (
    returnAfterSave = false,
    statusOverride = null
  ) => {
    if (!queryConfig) {
      setSaveStatus({
        type: 'error',
        text: 'Kaydetmek için önce veri kaynağı, tablo ve bir ölçü alanı seçin.',
      });
      return;
    }

    const finalName = reportName.trim() || suggestedTitle;
    if (!finalName) {
      setSaveStatus({
        type: 'error',
        text: 'Lütfen rapora bir ad verin.',
      });
      return;
    }
    if (!reportName.trim()) {
      setReportName(finalName);
    }

    const effectiveStatus = statusOverride || reportStatus;
    if (statusOverride && statusOverride !== reportStatus) {
      setReportStatus(statusOverride);
    }

    setSaving(true);
    setSaveStatus({ type: '', text: '' });

    let savedReport = null;
    try {
      const payload = {
        name: finalName,
        description: description.trim() || null,
        department_id: departmentId,
        status: effectiveStatus,
        datasource_id: Number(selectedDsId),
        chart_type: chartType,
        query_config: queryConfig,
      };

      if (editingReportId) {
        const { data } = await api.put(`/api/reports/${editingReportId}`, payload);
        savedReport = data;
      } else {
        const { data } = await api.post('/api/reports', payload);
        savedReport = data;
        if (savedReport?.id) {
          setEditingReportId(savedReport.id);
        }
      }

      setSchemaWarning('');
      markCleanOnNextSnapshotRef.current = true;
      await fetchSavedReports();
    } catch (err) {
      setSaveStatus({
        type: 'error',
        text: err.response?.data?.detail || 'Rapor kaydedilemedi.',
      });
      setSaving(false);
      return;
    }

    // Kısmi kayıt koruması: Rapor kaydedildikten sonra panele ekleme ayrı ele alınır
    if (targetDashboardId && savedReport?.id) {
      try {
        const defaultPosition =
          chartType === 'kpi'
            ? { x: 0, y: 99, w: 4, h: 2 }
            : { x: 0, y: 99, w: 6, h: 4 };

        await api.post(`/api/dashboards/${targetDashboardId}/widgets`, {
          report_id: savedReport.id,
          position: defaultPosition,
        });
        setTargetDashboardId('');
        setSaveStatus({
          type: 'success',
          text:
            effectiveStatus === 'published'
              ? 'Rapor yayınlandı ve seçili panele eklendi.'
              : 'Rapor taslak olarak kaydedildi ve seçili panele eklendi.',
        });
      } catch (widgetErr) {
        const reason =
          widgetErr.response?.data?.detail || 'Seçili panele eklenemedi.';
        setSaveStatus({
          type: 'error',
          text: `Rapor kaydedildi ancak seçili panele eklenemedi: ${reason} Panel seçimini kontrol edip tekrar deneyebilirsiniz.`,
        });
        setSaving(false);
        return;
      }
    } else {
      setSaveStatus({
        type: 'success',
        text:
          effectiveStatus === 'published'
            ? 'Rapor yayına alındı.'
            : 'Rapor taslak olarak kaydedildi.',
      });
    }

    setSaving(false);
    if (returnAfterSave && returnDashboardId) {
      navigate(`/dashboards/${returnDashboardId}`);
    }
  };

  const showIdWarning =
    !primaryCalcMetric && aggregation !== 'COUNT' && isIdColumn(metricCol);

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
    if (mode === 'advanced' && supportsMultiSeries) {
      extraMetrics.forEach((em, idx) => {
        if (em.column === colRef) {
          roles.push({
            label: `Y${idx + 2}`,
            cls: 'bg-teal-100 text-teal-800',
          });
        }
      });
    }
    if (chartType !== 'kpi' && dimensionCol === colRef) {
      roles.push({ label: 'X', cls: 'bg-sky-100 text-[#0066B2]' });
    }
    if (mode === 'advanced' && supportsMultiSeries && seriesCol === colRef) {
      roles.push({ label: 'S', cls: 'bg-indigo-100 text-indigo-800' });
    }
    if (filters.some((f) => f.column === colRef)) {
      roles.push({ label: 'F', cls: 'bg-orange-100 text-[#C2410C]' });
    }
    // T (Panel Tarih Ekseni) rozeti yalnızca Gelişmiş Mod'da gösterilir
    if (mode === 'advanced' && dateCol === colRef) {
      roles.push({ label: 'T', cls: 'bg-purple-100 text-purple-800' });
    }
    return roles;
  };

  return (
    <div className="space-y-5">
      {/* SABİT ÜST İŞLEM ÇUBUĞU */}
      <BuilderTopBar
        reportName={reportName}
        onReportNameChange={setReportName}
        suggestedTitle={suggestedTitle}
        description={description}
        onDescriptionChange={setDescription}
        departmentId={departmentId}
        onDepartmentIdChange={setDepartmentId}
        reportStatus={reportStatus}
        onReportStatusChange={setReportStatus}
        targetDashboardId={targetDashboardId}
        onTargetDashboardIdChange={setTargetDashboardId}
        dashboards={dashboards}
        editingReportId={editingReportId}
        returnDashboardId={returnDashboardId}
        onReturnToDashboard={() => navigate(`/dashboards/${returnDashboardId}`)}
        onResetToNew={resetBuilderToNew}
        mode={mode}
        onModeChange={(nextMode) => {
          setMode(nextMode);
          if (nextMode === 'simple' && activeTab === 'advanced') {
            setActiveTab('data');
          }
        }}
        hasAdvancedFeatures={hasAdvancedFeatures}
        hasUnsavedChanges={hasUnsavedChanges}
        saving={saving}
        saveStatus={saveStatus}
        onClearSaveStatus={() => setSaveStatus({ type: '', text: '' })}
        onSaveReport={handleSaveReport}
      />

      {/* ANLIK BİLDİRİM TOAST */}
      {uxToast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#0B2E59] text-white px-4 py-2.5 rounded-xl shadow-xl border-l-4 border-l-[#F37021] text-xs font-semibold flex items-center gap-2">
          <Sparkles size={14} className="text-[#FFB380]" />
          <span>{uxToast}</span>
        </div>
      )}

      {/* 3 BÖLGELİ ESNEK TASARIM ALANI */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        {/* SOL BÖLGE */}
        <FieldTreePanel
          datasources={datasources}
          selectedDsId={selectedDsId}
          onSelectDsId={setSelectedDsId}
          getDepartmentName={getDepartmentName}
          tables={tables}
          selectedTableKey={selectedTableKey}
          joinedTableAliasMap={joinedTableAliasMap}
          expandedTables={expandedTables}
          onToggleTableExpand={(fullName) =>
            setExpandedTables((prev) => ({
              ...prev,
              [fullName]: !prev[fullName],
            }))
          }
          onSwitchTable={(tbl) => switchToTable(tbl)}
          fieldSearch={fieldSearch}
          onFieldSearchChange={setFieldSearch}
          mode={mode}
          chartType={chartType}
          supportsMultiSeries={supportsMultiSeries}
          getFieldRoles={getFieldRoles}
          onFieldDragStart={handleFieldDragStart}
          onFieldDragEnd={handleFieldDragEnd}
          onAssignFieldToRole={assignFieldToRole}
          onQuickAddField={handleQuickAddField}
          collapsed={leftPanelCollapsed}
          onToggleCollapse={() => setLeftPanelCollapsed((prev) => !prev)}
        />

        {/* ORTA BÖLGE */}
        <PreviewStage
          reportName={reportName}
          suggestedTitle={suggestedTitle}
          currentTable={currentTable}
          chartType={chartType}
          joinsCount={joins.length}
          filters={filters}
          getColumnMetaByRef={getColumnMetaByRef}
          onRemoveFilter={(idx) =>
            setFilters((prev) => prev.filter((_, i) => i !== idx))
          }
          smartChartHint={smartChartHint}
          onSelectChartType={handleSelectChartType}
          schemaWarning={schemaWarning}
          previewData={previewData}
          previewLoading={previewLoading}
          previewError={previewError}
          lastUpdatedAt={lastUpdatedAt}
          isStale={isStale}
          onRefreshPreview={refreshPreview}
          rawPreview={rawPreview}
          rawPreviewLoading={rawPreviewLoading}
          rawPreviewError={rawPreviewError}
          getFieldRoles={getFieldRoles}
          onFieldDragStart={handleFieldDragStart}
          onFieldDragEnd={handleFieldDragEnd}
          onQuickAddField={handleQuickAddField}
          activeDropZone={activeDropZone}
          onCanvasDragOver={(e) => {
            e.preventDefault();
            setActiveDropZone('canvas');
          }}
          onCanvasDragLeave={() =>
            activeDropZone === 'canvas' && setActiveDropZone(null)
          }
          onCanvasDrop={(e) => handleDropOnZone(e, 'canvas')}
        />

        {/* SAĞ BÖLGE */}
        <ConfigPanel
          mode={mode}
          onSwitchToAdvanced={() => {
            setMode('advanced');
            setActiveTab('advanced');
            setRightPanelCollapsed(false);
          }}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          collapsed={rightPanelCollapsed}
          onToggleCollapse={() => setRightPanelCollapsed((prev) => !prev)}
          chartType={chartType}
          onSelectChartType={handleSelectChartType}
          allColumns={allColumns}
          tables={tables}
          currentTable={currentTable}
          selectedDsId={selectedDsId}
          metricCol={metricCol}
          onSelectMetricCol={handleSelectMetricCol}
          aggregation={aggregation}
          onAggregationChange={handleAggregationChange}
          showIdWarning={showIdWarning}
          primaryCalcMetric={primaryCalcMetric}
          dimensionCol={dimensionCol}
          onSelectDimensionCol={handleSelectDimensionCol}
          isDateDimension={isDateDimension}
          dateGranularity={dateGranularity}
          onChangeDateGranularity={(val) => {
            setDateGranularity(val);
            setSortBy('dimension');
            setSortDir('ASC');
          }}
          supportsMultiSeries={supportsMultiSeries}
          extraMetrics={extraMetrics}
          onExtraMetricAggChange={handleExtraMetricAggChange}
          onRemoveExtraMetric={(idx) =>
            setExtraMetrics((prev) => prev.filter((_, i) => i !== idx))
          }
          onAddNextAvailableMetric={handleAddNextAvailableMetric}
          seriesCol={seriesCol}
          onSelectSeriesCol={handleSelectSeriesCol}
          stacked={stacked}
          onChangeStacked={setStacked}
          hasMultiBarSeries={hasMultiBarSeries}
          dateCol={dateCol}
          onSelectDateCol={setDateCol}
          sortBy={sortBy}
          sortDir={sortDir}
          onChangeSort={(by, dir) => {
            setSortBy(by);
            setSortDir(dir);
          }}
          rowLimit={rowLimit}
          onChangeRowLimit={setRowLimit}
          kpiTarget={kpiTarget}
          onChangeKpiTarget={setKpiTarget}
          kpiUnit={kpiUnit}
          onChangeKpiUnit={setKpiUnit}
          kpiDirection={kpiDirection}
          onChangeKpiDirection={setKpiDirection}
          kpiComparePeriod={kpiComparePeriod}
          onChangeKpiComparePeriod={setKpiComparePeriod}
          filters={filters}
          distinctCache={distinctCache}
          getColumnMetaByRef={getColumnMetaByRef}
          ensureDistinctValues={ensureDistinctValues}
          onAddFilter={addEmptyFilter}
          onUpdateFilter={updateFilter}
          onUpdateFilterPatch={updateFilterPatch}
          onRemoveFilter={(idx) =>
            setFilters((prev) => prev.filter((_, i) => i !== idx))
          }
          joins={joins}
          joinCandidateTables={joinCandidateTables}
          onOpenJoinWizard={handleOpenJoinWizard}
          onRemoveJoin={handleRemoveJoin}
          calculatedMetrics={calculatedMetrics}
          onOpenCalcModal={handleOpenCalcModal}
          onToggleCalcPrimary={handleToggleCalcPrimary}
          onRemoveCalcMetric={(idx) =>
            setCalculatedMetrics((prev) => prev.filter((_, i) => i !== idx))
          }
          isDragging={isDragging}
          draggingType={draggingType}
          activeDropZone={activeDropZone}
          setActiveDropZone={setActiveDropZone}
          onDropOnZone={handleDropOnZone}
        />
      </div>

      {/* TABLO BİRLEŞTİRME MODALI */}
      <JoinWizardModal
        open={showJoinModal}
        onClose={() => setShowJoinModal(false)}
        currentTable={currentTable}
        tables={tables}
        joins={joins}
        allColumns={allColumns}
        joinCandidateTables={joinCandidateTables}
        draftJoinTableKey={draftJoinTableKey}
        draftJoinType={draftJoinType}
        draftJoinLeftCol={draftJoinLeftCol}
        draftJoinRightCol={draftJoinRightCol}
        selectedDraftJoinTable={selectedDraftJoinTable}
        onSelectJoinTable={prepareJoinDefaults}
        onChangeJoinType={setDraftJoinType}
        onChangeLeftCol={setDraftJoinLeftCol}
        onChangeRightCol={setDraftJoinRightCol}
        onAddJoin={handleAddJoin}
        onRemoveJoin={handleRemoveJoin}
        datasourceId={selectedDsId}
      />

      {/* HESAPLANMIŞ METRİK MODALI */}
      <CalculatedMetricModal
        open={showCalcModal}
        onClose={() => setShowCalcModal(false)}
        draftCalc={draftCalc}
        onChangeDraftCalc={setDraftCalc}
        allColumns={allColumns}
        onAddCalculatedMetric={handleAddCalculatedMetric}
      />

      {/* KAYITLI RAPORLAR */}
      <SavedReportsLibrary
        savedReports={savedReports}
        reportSearch={reportSearch}
        onReportSearchChange={setReportSearch}
        editingReportId={editingReportId}
        statusChangingId={statusChangingId}
        user={user}
        isAdmin={isAdmin}
        getDepartmentName={getDepartmentName}
        getDepartmentPath={getDepartmentPath}
        onQuickStatusChange={handleQuickStatusChange}
        onEditReport={handleEditReport}
        onDeleteReport={handleDeleteReport}
      />
    </div>
  );
}