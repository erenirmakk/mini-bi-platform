import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Database,
  Edit3,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FileUp,
  Globe,
  History,
  Layers,
  Loader2,
  Newspaper,
  Play,
  Plus,
  RefreshCw,
  Save,
  Server,
  Shield,
  SlidersHorizontal,
  Table2,
  Trash2,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import DepartmentScopeSelect from '../components/DepartmentScopeSelect';

const TYPE_BADGES = {
  postgresql: {
    label: 'PostgreSQL',
    color: 'bg-[#0B2E59]/10 text-[#0B2E59] border-[#0B2E59]/20',
  },
  file: {
    label: 'Excel / CSV',
    color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  rest_api: {
    label: 'REST API',
    color: 'bg-sky-50 text-[#0066B2] border-sky-200',
  },
  news_web: {
    label: 'Haber / Web İzleme',
    color: 'bg-purple-50 text-purple-700 border-purple-200',
  },
};

const TYPE_LABELS_TR = {
  number: 'Sayı',
  date: 'Tarih',
  text: 'Metin',
  boolean: 'Evet/Hayır',
};

const SYNC_INTERVAL_OPTIONS = [
  { value: 0, label: 'Manuel (Yalnızca elle eşitlendiğinde)' },
  { value: 60, label: 'Otomatik: Her 1 Saatte Bir' },
  { value: 360, label: 'Otomatik: Her 6 Saatte Bir' },
  { value: 1440, label: 'Otomatik: Günde 1 Kez (24 Saat)' },
];

const SYNC_INTERVAL_BADGES = {
  60: 'Oto: Saatlik',
  360: 'Oto: 6 Saatte Bir',
  1440: 'Oto: Günlük',
};

const TRANSFORM_STEP_CATALOG = [
  {
    type: 'trim_whitespace',
    label: 'Boşlukları Temizle',
    desc: 'Başındaki, sonundaki ve aradaki fazla boşlukları temizler.',
  },
  {
    type: 'change_case',
    label: 'Büyük / Küçük Harf Dönüştür',
    desc: 'Türkçe İ/ı uyumlu büyük, küçük veya baş harf dönüşümü yapar.',
  },
  {
    type: 'replace_text',
    label: 'Metin Bul ve Değiştir',
    desc: 'Belirli metin veya desenleri yeni değerle değiştirir.',
  },
  {
    type: 'cast_type',
    label: 'Veri Tipi Dönüştür',
    desc: 'Metin halindeki para/sayı, tarih veya mantıksal alanları dönüştürür.',
  },
  {
    type: 'fill_null',
    label: 'Boş (NULL) Değerleri Doldur',
    desc: 'Eksik hücreleri sabit değer, sıfır, ortalama veya medyan ile doldurur.',
  },
  {
    type: 'filter_rows',
    label: 'Satırları Filtrele',
    desc: 'Belirtilen koşula uymayan satırları analiz tablosundan çıkarır.',
  },
  {
    type: 'deduplicate',
    label: 'Tekrarlayan Satırları Kaldır',
    desc: 'Seçili sütunlara veya tüm satıra göre mükerrer kayıtları temizler.',
  },
  {
    type: 'rename_column',
    label: 'Sütun Adını Değiştir',
    desc: 'Sütunu güvenli veritabanı tanımlayıcısıyla yeniden adlandırır.',
  },
  {
    type: 'drop_columns',
    label: 'Sütunları Kaldır',
    desc: 'Analizde kullanılmayacak gereksiz sütunları tablodan çıkarır.',
  },
  {
    type: 'calculated_column',
    label: 'Hesaplanmış Sütun Ekle',
    desc: 'Aritmetik işlem, metin birleştirme veya tarihten yıl/ay üretir.',
  },
];

const STEP_LABEL_MAP = Object.fromEntries(
  TRANSFORM_STEP_CATALOG.map((item) => [item.type, item.label])
);

const FILTER_OPERATOR_LABELS = {
  not_empty: 'Boş Değil',
  is_empty: 'Boş (NULL)',
  equals: 'Eşittir (=)',
  not_equals: 'Eşit Değildir (!=)',
  contains: 'İçerir',
  not_contains: 'İçermez',
  gt: 'Büyüktür (>)',
  gte: 'Büyük veya Eşittir (>=)',
  lt: 'Küçüktür (<)',
  lte: 'Küçük veya Eşittir (<=)',
};

const TRIGGER_TYPE_META = {
  upload: {
    label: 'İlk Dosya Yükleme',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  reupload_append: {
    label: 'Yeni Dönem Ekleme',
    badge: 'bg-sky-50 text-[#0066B2] border-sky-200',
  },
  reupload_replace: {
    label: 'Üzerine Yazma',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  sync: {
    label: 'API / Web Eşitleme',
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  transform: {
    label: 'Veri Hazırlama Kuralı',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
};

const isSupportedSpreadsheet = (f) =>
  Boolean(f && /\.(csv|xlsx|xls)$/i.test(f.name || ''));

const createDefaultDraftParams = (type, defaultCol = '') => {
  switch (type) {
    case 'trim_whitespace':
      return { columns: [] };
    case 'change_case':
      return { column: defaultCol, case_type: 'title' };
    case 'replace_text':
      return { column: defaultCol, find: '', replace: '', match_case: false, use_regex: false };
    case 'cast_type':
      return { column: defaultCol, target_type: 'number', date_format: '' };
    case 'fill_null':
      return { column: defaultCol, strategy: 'value', fill_value: '' };
    case 'filter_rows':
      return { column: defaultCol, operator: 'not_empty', value: '' };
    case 'deduplicate':
      return { columns: [], keep: 'first' };
    case 'rename_column':
      return { column: defaultCol, new_name: '' };
    case 'drop_columns':
      return { columns: defaultCol ? [defaultCol] : [] };
    case 'calculated_column':
      return {
        new_column: '',
        mode: 'arithmetic',
        left_column: defaultCol,
        operator: 'add',
        right_type: 'column',
        right_column: defaultCol,
        right_value: '0',
        columns: [],
        separator: ' ',
        source_column: defaultCol,
      };
    default:
      return {};
  }
};

const summarizeStep = (step) => {
  const p = step.params || {};
  switch (step.type) {
    case 'trim_whitespace':
      return p.columns?.length ? `Sütunlar: ${p.columns.join(', ')}` : 'Tüm metin sütunları';
    case 'change_case': {
      const map = { upper: 'BÜYÜK HARF', lower: 'küçük harf', title: 'Baş Harfler Büyük' };
      return `${p.column || '-'} → ${map[p.case_type] || p.case_type}`;
    }
    case 'replace_text':
      return `${p.column || '-'}: "${p.find || ''}" → "${p.replace || ''}"${p.use_regex ? ' (Regex)' : ''}`;
    case 'cast_type': {
      const tMap = {
        number: 'Ondalık Sayı',
        integer: 'Tam Sayı',
        date: 'Tarih',
        text: 'Metin',
        boolean: 'Evet/Hayır',
      };
      return `${p.column || '-'} → ${tMap[p.target_type] || p.target_type}${p.date_format ? ` (${p.date_format})` : ''}`;
    }
    case 'fill_null': {
      const sMap = {
        value: `Sabit: "${p.fill_value ?? ''}"`,
        zero: 'Sıfır (0)',
        mean: 'Ortalama',
        median: 'Medyan',
      };
      return `${p.column || '-'} → ${sMap[p.strategy] || p.strategy}`;
    }
    case 'filter_rows': {
      const opLabel = FILTER_OPERATOR_LABELS[p.operator] || p.operator;
      const needsVal = !['not_empty', 'is_empty'].includes(p.operator);
      return `${p.column || '-'} ${opLabel}${needsVal ? ` "${p.value ?? ''}"` : ''}`;
    }
    case 'deduplicate':
      return `${p.columns?.length ? p.columns.join(', ') : 'Tüm sütunlar'} (${p.keep === 'last' ? 'Son kaydı tut' : 'İlk kaydı tut'})`;
    case 'rename_column':
      return `${p.column || '-'} → ${p.new_name || '-'}`;
    case 'drop_columns':
      return `Kaldırılacak: ${(p.columns || []).join(', ') || '-'}`;
    case 'calculated_column': {
      if (p.mode === 'concat') {
        return `${p.new_column || 'yeni_sutun'} = Birleştir(${(p.columns || []).join(', ')})`;
      }
      if (p.mode === 'extract_year') {
        return `${p.new_column || 'yil'} = Yıl(${p.source_column || '-'})`;
      }
      if (p.mode === 'extract_month') {
        return `${p.new_column || 'ay'} = Ay(${p.source_column || '-'})`;
      }
      const opSym = { add: '+', sub: '-', mul: '×', div: '÷' }[p.operator] || '+';
      const rhs = p.right_type === 'constant' ? p.right_value : p.right_column;
      return `${p.new_column || 'hesap'} = ${p.left_column || '-'} ${opSym} ${rhs || '-'}`;
    }
    default:
      return '';
  }
};

const formatDateTimeTr = (isoStr) => {
  if (!isoStr) return '-';
  const dt = new Date(isoStr.endsWith('Z') ? isoStr : `${isoStr}Z`);
  if (Number.isNaN(dt.getTime())) return isoStr;
  return dt.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

export default function DataSources() {
  const { user, getDepartmentName, getDepartmentPath } = useAuth();
  const canManage = user?.role === 'admin' || user?.role === 'analyst';

  const [sources, setSources] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [schemaPreview, setSchemaPreview] = useState(null);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });
  const [editingId, setEditingId] = useState(null);
  const [syncingId, setSyncingId] = useState(null);

  // Excel/CSV Yeni Veri Ekleme / Güncelleme Modalı
  const [reuploadDs, setReuploadDs] = useState(null);
  const [reuploadFile, setReuploadFile] = useState(null);
  const [reuploadMode, setReuploadMode] = useState('append');
  const [reuploadTargetTable, setReuploadTargetTable] = useState('');
  const [reuploading, setReuploading] = useState(false);
  const [isDraggingReupload, setIsDraggingReupload] = useState(false);
  const [inspectingReupload, setInspectingReupload] = useState(false);
  const [reuploadSheets, setReuploadSheets] = useState([]);
  const [reuploadSheet, setReuploadSheet] = useState('');

  // Excel/CSV Satır Editörü Modalı
  const [rowEditorDs, setRowEditorDs] = useState(null);
  const [rowEditorTable, setRowEditorTable] = useState('');
  const [tableColumns, setTableColumns] = useState([]);
  const [tableRows, setTableRows] = useState([]);
  const [tableTotalCount, setTableTotalCount] = useState(0);
  const [loadingRows, setLoadingRows] = useState(false);
  const [editingRowId, setEditingRowId] = useState(null);
  const [editingRowValues, setEditingRowValues] = useState({});
  const [newRowValues, setNewRowValues] = useState(null);
  const [rowSaving, setRowSaving] = useState(false);

  // Paket 3A-2: Power Query Veri Hazırlama Stüdyosu Modalı
  const [prepDs, setPrepDs] = useState(null);
  const [prepAvailableTables, setPrepAvailableTables] = useState([]);
  const [prepSelectedTable, setPrepSelectedTable] = useState('');
  const [prepSteps, setPrepSteps] = useState([]);
  const [prepLoading, setPrepLoading] = useState(false);
  const [prepPreviewing, setPrepPreviewing] = useState(false);
  const [prepApplying, setPrepApplying] = useState(false);
  const [prepPreviewData, setPrepPreviewData] = useState(null);
  const [prepRawColumns, setPrepRawColumns] = useState([]);
  const [prepError, setPrepError] = useState('');

  // Dönüşüm Adımı Oluşturucu / Düzenleyici Formu
  const [editingStepIdx, setEditingStepIdx] = useState(null);
  const [draftStepType, setDraftStepType] = useState('trim_whitespace');
  const [draftStepParams, setDraftStepParams] = useState(() => createDefaultDraftParams('trim_whitespace'));

  // Paket 3A-2: Aktarım Geçmişi (Ingestion Runs) Modalı
  const [historyDs, setHistoryDs] = useState(null);
  const [historyRuns, setHistoryRuns] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [expandedRunId, setExpandedRunId] = useState(null);

  // Ortak form durumları
  const [sourceType, setSourceType] = useState('postgresql');
  const [name, setName] = useState('');
  const [autoNamed, setAutoNamed] = useState(false);
  const [departmentId, setDepartmentId] = useState(user?.department_id ?? null);
  const [secret, setSecret] = useState('');
  const [syncIntervalMinutes, setSyncIntervalMinutes] = useState(0);

  // PostgreSQL form durumları
  const [host, setHost] = useState('db');
  const [port, setPort] = useState('5432');
  const [database, setDatabase] = useState('minibi_db');
  const [username, setUsername] = useState('bi_readonly');

  // REST API form durumları
  const [apiUrl, setApiUrl] = useState('http://backend:8000/api/external-feed');
  const [dataPath, setDataPath] = useState('');

  // Dosya yükleme ve çoklu sayfa (sheet) seçimi
  const [file, setFile] = useState(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [inspectingFile, setInspectingFile] = useState(false);
  const [fileSheets, setFileSheets] = useState([]);
  const [selectedSheets, setSelectedSheets] = useState([]);

  // Haber / Web İzleme form durumları
  const [newsUrls, setNewsUrls] = useState('');
  const [keywords, setKeywords] = useState('');
  const [excludeKeywords, setExcludeKeywords] = useState('');
  const [matchMode, setMatchMode] = useState('any');
  const [searchScope, setSearchScope] = useState('title_and_summary');

  const fetchSources = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/api/datasources');
      setSources(Array.isArray(data) ? data : []);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Veri kaynakları yüklenemedi.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSources();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setAutoNamed(false);
    setDepartmentId(user?.department_id ?? null);
    setSecret('');
    setSyncIntervalMinutes(0);
    setFile(null);
    setFileSheets([]);
    setSelectedSheets([]);
    setHost('db');
    setPort('5432');
    setDatabase('minibi_db');
    setUsername('bi_readonly');
    setApiUrl('http://backend:8000/api/external-feed');
    setDataPath('');
    setNewsUrls('');
    setKeywords('');
    setExcludeKeywords('');
    setMatchMode('any');
    setSearchScope('title_and_summary');
  };

  // --- Dosya Seçme / Sürükle-Bırak ve Sayfa (Sheet) İnceleme ---
  const handleSelectUploadFile = async (pickedFile) => {
    if (!pickedFile) return;
    if (!isSupportedSpreadsheet(pickedFile)) {
      setStatusMsg({
        type: 'error',
        text: 'Yalnızca .xlsx, .xls veya .csv uzantılı dosyalar yüklenebilir.',
      });
      return;
    }

    setStatusMsg({ type: '', text: '' });
    setFile(pickedFile);
    setFileSheets([]);
    setSelectedSheets([]);
    setInspectingFile(true);

    try {
      const fd = new FormData();
      fd.append('file', pickedFile);
      const { data } = await api.post('/api/datasources/inspect-file', fd);
      const sheets = Array.isArray(data.sheets) ? data.sheets : [];
      setFileSheets(sheets);

      if (data.is_excel) {
        const nonEmpty = sheets.filter((s) => s.row_count > 0).map((s) => s.name);
        setSelectedSheets(nonEmpty);
      }

      if (!name.trim() || autoNamed) {
        setName(pickedFile.name.replace(/\.[^.]+$/, ''));
        setAutoNamed(true);
      }
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Dosya sayfaları okunamadı.',
      });
    } finally {
      setInspectingFile(false);
    }
  };

  const toggleSheetSelection = (sheetName) => {
    setSelectedSheets((prev) =>
      prev.includes(sheetName)
        ? prev.filter((s) => s !== sheetName)
        : [...prev, sheetName]
    );
  };

  const handleSelectReuploadFile = async (pickedFile) => {
    if (!pickedFile) return;
    if (!isSupportedSpreadsheet(pickedFile)) {
      setStatusMsg({
        type: 'error',
        text: 'Yalnızca .xlsx, .xls veya .csv uzantılı dosyalar yüklenebilir.',
      });
      return;
    }

    setReuploadFile(pickedFile);
    setReuploadSheets([]);
    setReuploadSheet('');
    setInspectingReupload(true);

    try {
      const fd = new FormData();
      fd.append('file', pickedFile);
      const { data } = await api.post('/api/datasources/inspect-file', fd);
      const sheets = Array.isArray(data.sheets) ? data.sheets : [];
      setReuploadSheets(sheets);

      if (data.is_excel && sheets.length > 0) {
        const targetEntries = reuploadDs?.connection_meta?.target_tables || [];
        const activeEntry = targetEntries.find((t) => t.table_name === reuploadTargetTable);
        const prevSheet = activeEntry?.sheet_name || reuploadDs?.connection_meta?.sheet_name;
        const matchedPrev = sheets.find((s) => s.name === prevSheet)?.name;
        const fallback = sheets.find((s) => s.row_count > 0)?.name || sheets[0].name;
        setReuploadSheet(matchedPrev || fallback);
      }
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Dosya sayfaları okunamadı.',
      });
    } finally {
      setInspectingReupload(false);
    }
  };

  const buildMeta = () => {
    if (sourceType === 'postgresql') {
      return {
        host: host.trim(),
        port: Number(port) || 5432,
        database: database.trim(),
        username: username.trim(),
      };
    }
    if (sourceType === 'rest_api') {
      return {
        url: apiUrl.trim(),
        data_path: dataPath.trim(),
        sync_interval_minutes: Number(syncIntervalMinutes) || 0,
      };
    }
    if (sourceType === 'news_web') {
      return {
        urls: newsUrls.trim(),
        keywords: keywords.trim(),
        exclude_keywords: excludeKeywords.trim(),
        match_mode: matchMode,
        search_scope: searchScope,
        sync_interval_minutes: Number(syncIntervalMinutes) || 0,
      };
    }
    return undefined;
  };

  const handleTestConnection = async () => {
    setStatusMsg({ type: 'info', text: 'Bağlantı ve veri akışı doğrulanıyor...' });
    try {
      const payload = {
        source_type: sourceType,
        connection_meta: buildMeta(),
        secret: sourceType === 'news_web' ? null : secret || null,
      };
      const { data } = await api.post('/api/datasources/test', payload);
      setStatusMsg({ type: 'success', text: data.message || 'Bağlantı başarılı.' });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Bağlantı doğrulanamadı.',
      });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setStatusMsg({ type: 'error', text: 'Lütfen veri kaynağına bir ad verin.' });
      return;
    }

    setSubmitting(true);
    setStatusMsg({ type: 'info', text: 'Kaynak kaydediliyor ve veriler işleniyor...' });
    try {
      if (editingId) {
        await api.put(`/api/datasources/${editingId}`, {
          name: name.trim(),
          department_id: departmentId,
          connection_meta: buildMeta(),
          secret: sourceType === 'news_web' ? null : secret || null,
        });
        setStatusMsg({ type: 'success', text: 'Veri kaynağı bilgileri güncellendi.' });
      } else if (sourceType === 'file') {
        if (!file) {
          setStatusMsg({ type: 'error', text: 'Lütfen yüklenecek Excel veya CSV dosyasını seçin.' });
          setSubmitting(false);
          return;
        }
        if (fileSheets.length > 1 && selectedSheets.length === 0) {
          setStatusMsg({ type: 'error', text: 'Lütfen içeri aktarılacak en az bir Excel sayfası seçin.' });
          setSubmitting(false);
          return;
        }
        const fd = new FormData();
        fd.append('name', name.trim());
        if (departmentId !== null && departmentId !== undefined && departmentId !== '') {
          fd.append('department_id', String(departmentId));
        }
        if (selectedSheets.length > 0) {
          fd.append('sheet_names', JSON.stringify(selectedSheets));
        }
        fd.append('file', file);
        await api.post('/api/datasources/upload', fd);
        setStatusMsg({
          type: 'success',
          text:
            selectedSheets.length > 1
              ? `${selectedSheets.length} Excel sayfası tek veri kaynağı altında başarıyla aktarıldı.`
              : 'Dosya başarıyla yüklendi ve analiz tablosuna dönüştürüldü.',
        });
      } else {
        await api.post('/api/datasources', {
          name: name.trim(),
          source_type: sourceType,
          department_id: departmentId,
          connection_meta: buildMeta(),
          secret: sourceType === 'news_web' ? null : secret || null,
        });
        setStatusMsg({ type: 'success', text: 'Yeni veri kaynağı başarıyla oluşturuldu.' });
      }
      resetForm();
      await fetchSources();
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Veri kaynağı kaydedilemedi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditClick = (ds) => {
    setStatusMsg({ type: '', text: '' });
    setEditingId(ds.id);
    setSourceType(ds.source_type);
    setName(ds.name);
    setAutoNamed(false);
    setDepartmentId(ds.department_id ?? null);
    setSecret('');
    setSyncIntervalMinutes(Number(ds.connection_meta?.sync_interval_minutes) || 0);

    if (ds.source_type === 'postgresql') {
      setHost(ds.connection_meta?.host || '');
      setPort(String(ds.connection_meta?.port || 5432));
      setDatabase(ds.connection_meta?.database || '');
      setUsername(ds.connection_meta?.username || '');
    } else if (ds.source_type === 'rest_api') {
      setApiUrl(ds.connection_meta?.url || '');
      setDataPath(ds.connection_meta?.data_path || '');
    } else if (ds.source_type === 'news_web') {
      const u = ds.connection_meta?.urls || ds.connection_meta?.url || '';
      setNewsUrls(Array.isArray(u) ? u.join('\n') : u);
      setKeywords(ds.connection_meta?.keywords || '');
      setExcludeKeywords(ds.connection_meta?.exclude_keywords || '');
      setMatchMode(ds.connection_meta?.match_mode || 'any');
      setSearchScope(ds.connection_meta?.search_scope || 'title_and_summary');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleInspectSchema = async (ds) => {
    try {
      const { data } = await api.get(`/api/datasources/${ds.id}/schema`);
      setSchemaPreview({ name: ds.name, tables: data });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Tablo ve sütun şeması okunamadı.',
      });
    }
  };

  const handleDelete = async (ds) => {
    if (
      !window.confirm(
        `"${ds.name}" veri kaynağını kalıcı olarak silmek istediğinize emin misiniz?`
      )
    ) {
      return;
    }
    try {
      await api.delete(`/api/datasources/${ds.id}`);
      if (editingId === ds.id) resetForm();
      setStatusMsg({ type: 'success', text: `"${ds.name}" veri kaynağı silindi.` });
      await fetchSources();
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Veri kaynağı silinemedi.',
      });
    }
  };

  const handleTestExisting = async (ds) => {
    setStatusMsg({ type: 'info', text: `"${ds.name}" bağlantısı test ediliyor...` });
    try {
      const { data } = await api.post(`/api/datasources/${ds.id}/test`);
      setStatusMsg({ type: 'success', text: data.message || 'Bağlantı sağlıklı.' });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Bağlantı testi başarısız.',
      });
    }
  };

  const handleSync = async (ds) => {
    setSyncingId(ds.id);
    setStatusMsg({ type: 'info', text: `"${ds.name}" kaynağından güncel veriler çekiliyor...` });
    try {
      const { data } = await api.post(`/api/datasources/${ds.id}/sync`);
      const count = data.connection_meta?.row_count ?? 0;
      setStatusMsg({
        type: 'success',
        text: `"${ds.name}" senkronize edildi (${count} kayıt aktarıldı).`,
      });
      await fetchSources();
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Senkronizasyon başarısız.',
      });
      await fetchSources();
    } finally {
      setSyncingId(null);
    }
  };

  // --- Excel / CSV Yeni Veri Ekleme / Üzerine Yazma ---
  const openReuploadModal = (ds) => {
    setReuploadDs(ds);
    setReuploadFile(null);
    setReuploadSheets([]);
    setReuploadSheet('');
    setReuploadMode('append');
    const entries = ds.connection_meta?.target_tables || [];
    setReuploadTargetTable(entries[0]?.table_name || ds.connection_meta?.target_table || '');
  };

  const handleReuploadSubmit = async (e) => {
    e.preventDefault();
    if (!reuploadDs || !reuploadFile) return;

    setReuploading(true);
    try {
      const fd = new FormData();
      fd.append('mode', reuploadMode);
      if (reuploadTargetTable) {
        fd.append('target_table', reuploadTargetTable);
      }
      if (reuploadSheet) {
        fd.append('sheet_name', reuploadSheet);
      }
      fd.append('file', reuploadFile);
      const { data } = await api.post(`/api/datasources/${reuploadDs.id}/reupload`, fd);
      const total = data.connection_meta?.row_count ?? 0;
      setStatusMsg({
        type: 'success',
        text:
          reuploadMode === 'append'
            ? `"${reuploadDs.name}" tablosuna yeni kayıtlar eklendi (Toplam: ${total} satır).`
            : `"${reuploadDs.name}" tablosu yeni dosyayla güncellendi (Toplam: ${total} satır).`,
      });
      setReuploadDs(null);
      setReuploadFile(null);
      setReuploadSheets([]);
      await fetchSources();
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Dosya güncellenemedi.',
      });
    } finally {
      setReuploading(false);
    }
  };

  // --- Excel / CSV Satır Editörü ---
  const loadRowsForEditor = async (ds, tableName = '') => {
    setLoadingRows(true);
    try {
      const query = tableName ? `?table_name=${encodeURIComponent(tableName)}&limit=200` : '?limit=200';
      const { data } = await api.get(`/api/datasources/${ds.id}/rows${query}`);
      setTableColumns(data.columns || []);
      setTableRows(data.rows || []);
      setTableTotalCount(data.total_count ?? 0);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Tablo satırları yüklenemedi.',
      });
    } finally {
      setLoadingRows(false);
    }
  };

  const openRowEditor = async (ds) => {
    const entries = ds.connection_meta?.target_tables || [];
    const initialTbl = entries[0]?.table_name || ds.connection_meta?.target_table || '';
    setRowEditorDs(ds);
    setRowEditorTable(initialTbl);
    setEditingRowId(null);
    setEditingRowValues({});
    setNewRowValues(null);
    await loadRowsForEditor(ds, initialTbl);
  };

  const handleStartAddRow = () => {
    const emptyObj = {};
    tableColumns.forEach((c) => {
      emptyObj[c.name] = '';
    });
    setNewRowValues(emptyObj);
    setEditingRowId(null);
  };

  const handleSaveNewRow = async () => {
    if (!rowEditorDs || !newRowValues) return;
    setRowSaving(true);
    try {
      const q = rowEditorTable ? `?table_name=${encodeURIComponent(rowEditorTable)}` : '';
      await api.post(`/api/datasources/${rowEditorDs.id}/rows${q}`, { values: newRowValues });
      setNewRowValues(null);
      await loadRowsForEditor(rowEditorDs, rowEditorTable);
      await fetchSources();
    } catch (err) {
      alert(err.response?.data?.detail || 'Yeni satır eklenemedi.');
    } finally {
      setRowSaving(false);
    }
  };

  const handleStartEditRow = (row) => {
    setNewRowValues(null);
    setEditingRowId(row._row_id);
    const copy = {};
    tableColumns.forEach((c) => {
      copy[c.name] = row[c.name] ?? '';
    });
    setEditingRowValues(copy);
  };

  const handleSaveEditRow = async () => {
    if (!rowEditorDs || !editingRowId) return;
    setRowSaving(true);
    try {
      const q = rowEditorTable ? `?table_name=${encodeURIComponent(rowEditorTable)}` : '';
      await api.put(
        `/api/datasources/${rowEditorDs.id}/rows/${encodeURIComponent(editingRowId)}${q}`,
        { values: editingRowValues }
      );
      setEditingRowId(null);
      setEditingRowValues({});
      await loadRowsForEditor(rowEditorDs, rowEditorTable);
    } catch (err) {
      alert(err.response?.data?.detail || 'Satır güncellenemedi.');
    } finally {
      setRowSaving(false);
    }
  };

  const handleDeleteRow = async (rowId) => {
    if (!rowEditorDs) return;
    if (!window.confirm('Bu satırı tablodan silmek istediğinize emin misiniz?')) return;
    setRowSaving(true);
    try {
      const q = rowEditorTable ? `?table_name=${encodeURIComponent(rowEditorTable)}` : '';
      await api.delete(
        `/api/datasources/${rowEditorDs.id}/rows/${encodeURIComponent(rowId)}${q}`
      );
      await loadRowsForEditor(rowEditorDs, rowEditorTable);
      await fetchSources();
    } catch (err) {
      alert(err.response?.data?.detail || 'Satır silinemedi.');
    } finally {
      setRowSaving(false);
    }
  };

  // --- PAKET 3A-2: POWER QUERY VERİ HAZIRLAMA STÜDYOSU ---
  const runTransformPreview = async (dsId, tableName, stepsList) => {
    setPrepPreviewing(true);
    setPrepError('');
    try {
      const { data } = await api.post(`/api/datasources/${dsId}/transforms/preview`, {
        table_name: tableName,
        steps: stepsList,
        limit: 100,
      });
      setPrepPreviewData(data);
      if ((!stepsList || stepsList.length === 0) && Array.isArray(data.columns)) {
        setPrepRawColumns(data.columns);
      }
      return data;
    } catch (err) {
      setPrepError(err.response?.data?.detail || 'Dönüşüm önizlemesi çalıştırılamadı.');
      return null;
    } finally {
      setPrepPreviewing(false);
    }
  };

  const loadTransformTableState = async (ds, requestedTable = '') => {
    setPrepLoading(true);
    setPrepError('');
    setEditingStepIdx(null);
    try {
      const q = requestedTable ? `?table_name=${encodeURIComponent(requestedTable)}` : '';
      const { data } = await api.get(`/api/datasources/${ds.id}/transforms${q}`);
      const activeTbl = data.table_name;
      const loadedSteps = Array.isArray(data.steps) ? data.steps : [];

      setPrepAvailableTables(Array.isArray(data.available_tables) ? data.available_tables : [activeTbl]);
      setPrepSelectedTable(activeTbl);
      setPrepSteps(loadedSteps);

      // Ham sütun listesini almak için boş adımlarla ilk şemayı çek, ardından kayıtlı adımları önizle
      const basePreview = await api.post(`/api/datasources/${ds.id}/transforms/preview`, {
        table_name: activeTbl,
        steps: [],
        limit: 25,
      });
      const rawCols = basePreview.data?.columns || [];
      setPrepRawColumns(rawCols);
      const firstCol = rawCols[0]?.name || '';
      setDraftStepType('trim_whitespace');
      setDraftStepParams(createDefaultDraftParams('trim_whitespace', firstCol));

      if (loadedSteps.length > 0) {
        await runTransformPreview(ds.id, activeTbl, loadedSteps);
      } else {
        setPrepPreviewData(basePreview.data);
      }
    } catch (err) {
      setPrepError(err.response?.data?.detail || 'Veri hazırlama ayarları yüklenemedi.');
    } finally {
      setPrepLoading(false);
    }
  };

  const openDataPrepStudio = async (ds) => {
    setPrepDs(ds);
    setPrepPreviewData(null);
    setPrepRawColumns([]);
    setPrepSteps([]);
    await loadTransformTableState(ds, '');
  };

  const prepColumnOptions = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const c of prepPreviewData?.columns || []) {
      if (c?.name && !seen.has(c.name)) {
        seen.add(c.name);
        list.push(c);
      }
    }
    for (const c of prepRawColumns) {
      if (c?.name && !seen.has(c.name)) {
        seen.add(c.name);
        list.push(c);
      }
    }
    return list;
  }, [prepPreviewData, prepRawColumns]);

  const handleDraftTypeChange = (newType) => {
    const defaultCol = prepColumnOptions[0]?.name || '';
    setDraftStepType(newType);
    setDraftStepParams(createDefaultDraftParams(newType, defaultCol));
    setPrepError('');
  };

  const toggleDraftColumnInList = (fieldKey, colName) => {
    const current = Array.isArray(draftStepParams[fieldKey]) ? draftStepParams[fieldKey] : [];
    const next = current.includes(colName)
      ? current.filter((c) => c !== colName)
      : [...current, colName];
    setDraftStepParams({ ...draftStepParams, [fieldKey]: next });
  };

  const handleSaveDraftStep = async () => {
    if (!prepDs) return;
    setPrepError('');

    const normalizedParams = { ...draftStepParams };
    if (
      draftStepType === 'calculated_column' &&
      normalizedParams.mode === 'arithmetic' &&
      normalizedParams.right_type === 'constant'
    ) {
      normalizedParams.right_value = Number(normalizedParams.right_value);
    }

    const stepObj = {
      id:
        editingStepIdx !== null && prepSteps[editingStepIdx]?.id
          ? prepSteps[editingStepIdx].id
          : `step_${Date.now().toString(36)}`,
      type: draftStepType,
      enabled: editingStepIdx !== null ? Boolean(prepSteps[editingStepIdx]?.enabled ?? true) : true,
      params: normalizedParams,
    };

    const nextSteps =
      editingStepIdx !== null
        ? prepSteps.map((s, idx) => (idx === editingStepIdx ? stepObj : s))
        : [...prepSteps, stepObj];

    const previewRes = await runTransformPreview(prepDs.id, prepSelectedTable, nextSteps);
    if (!previewRes) return;

    setPrepSteps(nextSteps);
    setEditingStepIdx(null);
    const defaultCol = previewRes.columns?.[0]?.name || prepColumnOptions[0]?.name || '';
    setDraftStepParams(createDefaultDraftParams(draftStepType, defaultCol));
  };

  const handleEditExistingStep = (idx) => {
    const target = prepSteps[idx];
    if (!target) return;
    const defaultCol = prepColumnOptions[0]?.name || '';
    setEditingStepIdx(idx);
    setDraftStepType(target.type);
    setDraftStepParams({
      ...createDefaultDraftParams(target.type, defaultCol),
      ...(target.params || {}),
    });
    setPrepError('');
  };

  const handleToggleStepEnabled = async (idx) => {
    if (!prepDs) return;
    const nextSteps = prepSteps.map((s, i) =>
      i === idx ? { ...s, enabled: !s.enabled } : s
    );
    setPrepSteps(nextSteps);
    await runTransformPreview(prepDs.id, prepSelectedTable, nextSteps);
  };

  const handleMoveStep = async (idx, direction) => {
    if (!prepDs) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= prepSteps.length) return;
    const nextSteps = [...prepSteps];
    const [moved] = nextSteps.splice(idx, 1);
    nextSteps.splice(targetIdx, 0, moved);
    setPrepSteps(nextSteps);
    if (editingStepIdx === idx) setEditingStepIdx(targetIdx);
    await runTransformPreview(prepDs.id, prepSelectedTable, nextSteps);
  };

  const handleRemoveStep = async (idx) => {
    if (!prepDs) return;
    const nextSteps = prepSteps.filter((_, i) => i !== idx);
    setPrepSteps(nextSteps);
    if (editingStepIdx === idx) {
      setEditingStepIdx(null);
    }
    await runTransformPreview(prepDs.id, prepSelectedTable, nextSteps);
  };

  const handleApplyAndSaveTransforms = async () => {
    if (!prepDs) return;
    setPrepApplying(true);
    setPrepError('');
    try {
      const { data } = await api.put(`/api/datasources/${prepDs.id}/transforms`, {
        table_name: prepSelectedTable,
        steps: prepSteps,
      });
      setStatusMsg({
        type: 'success',
        text: `"${prepDs.name}" için veri hazırlama kuralları uygulandı (${data.raw_row_count} ham → ${data.loaded_row_count} temiz satır).`,
      });
      setPrepDs(null);
      await fetchSources();
    } catch (err) {
      setPrepError(err.response?.data?.detail || 'Dönüşüm kuralları kaydedilemedi.');
    } finally {
      setPrepApplying(false);
    }
  };

  // --- PAKET 3A-2: AKTARIM GEÇMİŞİ (INGESTION RUNS) ---
  const openHistoryModal = async (ds) => {
    setHistoryDs(ds);
    setHistoryRuns([]);
    setExpandedRunId(null);
    setLoadingHistory(true);
    try {
      const { data } = await api.get(`/api/datasources/${ds.id}/ingestion-runs?limit=50`);
      setHistoryRuns(Array.isArray(data.runs) ? data.runs : []);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err.response?.data?.detail || 'Aktarım geçmişi yüklenemedi.',
      });
    } finally {
      setLoadingHistory(false);
    }
  };

  const getTableDisplayLabel = (ds, tblName) => {
    const entries = ds?.connection_meta?.target_tables || [];
    const found = entries.find((e) => e.table_name === tblName);
    if (found?.sheet_name) {
      return `${found.sheet_name} (${tblName})`;
    }
    return tblName;
  };

  const SOURCE_TABS = [
    { id: 'postgresql', label: 'PostgreSQL', icon: Server },
    { id: 'file', label: 'Excel / CSV', icon: FileUp },
    { id: 'rest_api', label: 'REST API', icon: Globe },
    { id: 'news_web', label: 'Haber / Web', icon: Newspaper },
  ];

  const stepResultsMap = useMemo(() => {
    const map = {};
    for (const r of prepPreviewData?.step_results || []) {
      if (r?.id) map[r.id] = r;
    }
    return map;
  }, [prepPreviewData]);

  return (
    <div className="space-y-6">
      {/* Üst Kurumsal Başlık */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 border-l-4 border-l-[#0B2E59] shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-[#0B2E59] tracking-tight">
            Kurumsal Veri Kaynağı Yönetimi
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            PostgreSQL veritabanlarını, Excel/CSV tablolarını, REST API servislerini ve haber/web takip kaynaklarını entegre edin; Power Query adımlarıyla temizleyin.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs bg-sky-50 text-[#0B2E59] border border-sky-200 px-3 py-1.5 rounded-lg font-semibold">
          <Shield size={14} className="text-[#0066B2]" />
          <span>Salt-Okunur (Read-Only) Güvenli Sorgu Katmanı</span>
        </div>
      </div>

      {/* Durum Bildirim Bandı */}
      {statusMsg.text && (
        <div
          className={`p-3.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 border ${
            statusMsg.type === 'error'
              ? 'bg-red-50 text-[#C8102E] border-red-200'
              : statusMsg.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-sky-50 text-[#0B2E59] border-sky-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMsg.type === 'error' ? (
              <AlertCircle size={16} />
            ) : (
              <CheckCircle2 size={16} />
            )}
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* SOL PANEL: Yeni Kaynak / Düzenleme Formu (Admin & Analyst) */}
        {canManage && (
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Plus size={16} className="text-[#F37021]" />
                <h3 className="font-bold text-[#0B2E59] text-sm">
                  {editingId ? `Veri Kaynağını Düzenle (#${editingId})` : 'Yeni Veri Kaynağı Ekle'}
                </h3>
              </div>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-semibold text-slate-500 hover:text-[#C8102E] flex items-center gap-1"
                >
                  <X size={14} /> İptal
                </button>
              )}
            </div>

            {/* Kaynak Tipi Seçimi */}
            {!editingId && (
              <div className="grid grid-cols-4 gap-1.5">
                {SOURCE_TABS.map((t) => {
                  const IconComp = t.icon;
                  const active = sourceType === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSourceType(t.id);
                        setStatusMsg({ type: '', text: '' });
                      }}
                      className={`py-2 px-1.5 rounded-lg border text-[11px] font-semibold flex flex-col items-center gap-1 transition ${
                        active
                          ? 'bg-[#0B2E59] text-white border-[#0B2E59] border-b-2 border-b-[#F37021]'
                          : 'bg-[#F8FAFC] text-slate-600 border-slate-200 hover:border-[#0066B2]'
                      }`}
                    >
                      <IconComp size={15} className={active ? 'text-[#FFB380]' : ''} />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Kaynak Adı */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Veri Kaynağı Adı *
              </label>
              <input
                type="text"
                required
                placeholder="Örn: Ulaşım Dairesi 2026 Yolcu Verileri"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setAutoNamed(false);
                }}
                className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
              />
            </div>

            {/* Birim Kapsamı */}
            <DepartmentScopeSelect
              value={departmentId}
              onChange={setDepartmentId}
              label="Birim Kapsamı (Erişim Yetkisi)"
            />

            {/* POSTGRESQL ALANLARI */}
            {sourceType === 'postgresql' && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Sunucu (Host) *
                    </label>
                    <input
                      type="text"
                      required
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Port *
                    </label>
                    <input
                      type="number"
                      required
                      value={port}
                      onChange={(e) => setPort(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Veritabanı Adı *
                    </label>
                    <input
                      type="text"
                      required
                      value={database}
                      onChange={(e) => setDatabase(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Kullanıcı Adı *
                    </label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {editingId ? 'Yeni Parola (Boş bırakılırsa mevcut korunur)' : 'Veritabanı Parolası'}
                  </label>
                  <input
                    type="password"
                    placeholder="••••••••"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            )}

            {/* EXCEL / CSV SÜRÜKLE-BIRAK & ÇOKLU SAYFA SEÇİCİ */}
            {sourceType === 'file' && !editingId && (
              <div className="space-y-3 pt-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Excel (.xlsx, .xls) veya CSV Dosyası *
                </label>

                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingFile(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingFile(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingFile(false);
                    const dropped = e.dataTransfer?.files?.[0];
                    if (dropped) handleSelectUploadFile(dropped);
                  }}
                  className={`flex flex-col items-center justify-center p-5 border-2 border-dashed rounded-xl cursor-pointer transition ${
                    isDraggingFile
                      ? 'border-[#F37021] bg-orange-50/70 scale-[1.01]'
                      : file
                      ? 'border-emerald-400 bg-emerald-50/40'
                      : 'border-slate-300 bg-[#F8FAFC] hover:border-[#0066B2]'
                  }`}
                >
                  {inspectingFile ? (
                    <Loader2 size={26} className="text-[#0066B2] animate-spin mb-1.5" />
                  ) : file ? (
                    <FileSpreadsheet size={26} className="text-emerald-600 mb-1.5" />
                  ) : (
                    <UploadCloud
                      size={26}
                      className={`mb-1.5 ${isDraggingFile ? 'text-[#F37021]' : 'text-[#0066B2]'}`}
                    />
                  )}
                  <span className="text-xs font-semibold text-slate-700 text-center">
                    {inspectingFile
                      ? 'Dosya sayfaları analiz ediliyor...'
                      : file
                      ? file.name
                      : isDraggingFile
                      ? 'Dosyayı buraya bırakın'
                      : 'Dosyayı buraya sürükleyip bırakın veya tıklayın'}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-0.5">
                    {file
                      ? `${(file.size / 1024).toFixed(1)} KB • Değiştirmek için tıklayın`
                      : 'Çok sayfalı Excel (.xlsx, .xls) ve .csv dosyaları desteklenir'}
                  </span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      if (picked) handleSelectUploadFile(picked);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>

                {/* Excel Çoklu Sayfa (Sheet) Seçici */}
                {fileSheets.length > 0 && file?.name?.match(/\.xlsx?$/i) && (
                  <div className="p-3.5 rounded-xl bg-sky-50/60 border border-sky-200/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0B2E59] flex items-center gap-1.5">
                        <Layers size={14} className="text-[#F37021]" />
                        <span>
                          Tek Kaynak Altında Aktarılacak Sayfalar ({selectedSheets.length}/{fileSheets.length})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const nonEmpty = fileSheets.filter((s) => s.row_count > 0).map((s) => s.name);
                          setSelectedSheets(selectedSheets.length === nonEmpty.length ? [] : nonEmpty);
                        }}
                        className="text-[11px] font-semibold text-[#0066B2] hover:text-[#F37021]"
                      >
                        {selectedSheets.length === fileSheets.filter((s) => s.row_count > 0).length
                          ? 'Seçimi Kaldır'
                          : 'Tümünü Seç'}
                      </button>
                    </div>

                    <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                      {fileSheets.map((sh) => {
                        const checked = selectedSheets.includes(sh.name);
                        const isEmpty = sh.row_count === 0;
                        return (
                          <label
                            key={sh.name}
                            className={`flex items-start gap-2.5 p-2.5 rounded-lg border transition ${
                              isEmpty
                                ? 'bg-slate-100 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed'
                                : checked
                                ? 'bg-white border-[#0B2E59] border-l-4 border-l-[#F37021] shadow-sm cursor-pointer'
                                : 'bg-white/70 border-slate-200 hover:border-[#0066B2] cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={isEmpty}
                              checked={checked}
                              onChange={() => toggleSheetSelection(sh.name)}
                              className="mt-0.5 rounded border-slate-300 text-[#0B2E59] focus:ring-[#0066B2]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#0B2E59]">
                                <span className="truncate">{sh.name}</span>
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold shrink-0">
                                  {sh.row_count} Satır
                                </span>
                              </div>
                              {sh.columns?.length > 0 && (
                                <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                                  Sütunlar: {sh.columns.join(', ')}
                                </div>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* REST API ALANLARI */}
            {sourceType === 'rest_api' && (
              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    API Uç Noktası (JSON URL) *
                  </label>
                  <input
                    type="url"
                    required
                    placeholder="https://api.kurum.gov.tr/v1/veriler"
                    value={apiUrl}
                    onChange={(e) => setApiUrl(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Veri Dizisi Yolu (Opsiyonel, örn: data.items)
                  </label>
                  <input
                    type="text"
                    placeholder="Boş bırakılırsa kök JSON dizisi okunur"
                    value={dataPath}
                    onChange={(e) => setDataPath(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bearer Token / API Anahtarı (Opsiyonel)
                  </label>
                  <input
                    type="password"
                    placeholder="Varsa yetkilendirme anahtarı"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Otomatik Eşitleme Periyodu
                  </label>
                  <select
                    value={syncIntervalMinutes}
                    onChange={(e) => setSyncIntervalMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-medium text-slate-700"
                  >
                    {SYNC_INTERVAL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* HABER / WEB İZLEME ALANLARI */}
            {sourceType === 'news_web' && (
              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    RSS / Haber Kaynağı URL Adresleri (Her satıra bir URL) *
                  </label>
                  <textarea
                    rows={3}
                    required
                    placeholder="https://www.samsun.bel.tr/rss"
                    value={newsUrls}
                    onChange={(e) => setNewsUrls(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Anahtar Kelimeler
                    </label>
                    <input
                      type="text"
                      placeholder="Samsun, tramvay, altyapı"
                      value={keywords}
                      onChange={(e) => setKeywords(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Hariç Tutulacaklar
                    </label>
                    <input
                      type="text"
                      placeholder="spor, magazin"
                      value={excludeKeywords}
                      onChange={(e) => setExcludeKeywords(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Eşleşme Kuralı
                    </label>
                    <select
                      value={matchMode}
                      onChange={(e) => setMatchMode(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    >
                      <option value="any">Herhangi Biri (VEYA)</option>
                      <option value="all">Tümü Geçmeli (VE)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tarama Kapsamı
                    </label>
                    <select
                      value={searchScope}
                      onChange={(e) => setSearchScope(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    >
                      <option value="title_and_summary">Başlık ve Özet</option>
                      <option value="title_only">Yalnızca Başlık</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Otomatik Tarama ve Eşitleme Periyodu
                  </label>
                  <select
                    value={syncIntervalMinutes}
                    onChange={(e) => setSyncIntervalMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-medium text-slate-700"
                  >
                    {SYNC_INTERVAL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Form Butonları */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
              {sourceType !== 'file' && (
                <button
                  type="button"
                  onClick={handleTestConnection}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
                >
                  Bağlantıyı Test Et
                </button>
              )}
              <button
                type="submit"
                disabled={submitting || inspectingFile}
                className="px-5 py-2 rounded-lg bg-[#0B2E59] hover:bg-[#0066B2] text-white text-xs font-semibold shadow-sm transition disabled:opacity-50"
              >
                {submitting
                  ? 'İşleniyor...'
                  : editingId
                  ? 'Değişiklikleri Kaydet'
                  : 'Kaynağı Oluştur'}
              </button>
            </div>
          </form>
        )}

        {/* SAĞ PANEL: Kayıtlı Veri Kaynakları Listesi */}
        <div className={`${canManage ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database size={17} className="text-[#0066B2]" />
                <h3 className="font-bold text-[#0B2E59] text-sm">
                  Kayıtlı Veri Kaynakları ({sources.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={fetchSources}
                className="text-xs font-semibold text-slate-500 hover:text-[#0B2E59] flex items-center gap-1"
              >
                <RefreshCw size={13} /> Yenile
              </button>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Veri kaynakları yükleniyor...
              </div>
            ) : sources.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Henüz tanımlı veri kaynağı bulunmuyor.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {sources.map((ds) => {
                  const badge = TYPE_BADGES[ds.source_type] || {
                    label: ds.source_type,
                    color: 'bg-slate-100 text-slate-700 border-slate-200',
                  };
                  const isScoped = ds.department_id !== null && ds.department_id !== undefined;
                  const isStaging = ['file', 'rest_api', 'news_web'].includes(ds.source_type);
                  const rowCount = ds.connection_meta?.row_count;
                  const rawRowCount = ds.connection_meta?.raw_row_count;
                  const lastSynced = ds.connection_meta?.last_synced_at;
                  const targetTable = ds.connection_meta?.target_table;
                  const sheetName = ds.connection_meta?.sheet_name;
                  const sheetCount = Number(ds.connection_meta?.sheet_count) || 0;
                  const intervalMin = Number(ds.connection_meta?.sync_interval_minutes) || 0;
                  const syncError =
                    ds.connection_meta?.last_sync_status === 'error'
                      ? ds.connection_meta?.last_sync_error
                      : null;

                  const rulesMap = ds.connection_meta?.transform_rules || {};
                  const activeRulesCount = Object.values(rulesMap).reduce(
                    (acc, arr) =>
                      acc + (Array.isArray(arr) ? arr.filter((s) => s.enabled !== false).length : 0),
                    0
                  );

                  return (
                    <div
                      key={ds.id}
                      className={`p-4 sm:p-5 transition ${
                        editingId === ds.id ? 'bg-orange-50/50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm text-[#0B2E59]">{ds.name}</span>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${badge.color}`}
                            >
                              {badge.label}
                            </span>
                            {sheetCount > 1 ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                                <Layers size={10} /> {sheetCount} Sayfa
                              </span>
                            ) : (
                              sheetName && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                                  <Layers size={10} /> Sayfa: {sheetName}
                                </span>
                              )
                            )}
                            {activeRulesCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200">
                                <Wand2 size={10} /> {activeRulesCount} Dönüşüm Adımı
                              </span>
                            )}
                            <span
                              title={getDepartmentPath(ds.department_id)}
                              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                                isScoped
                                  ? 'bg-orange-50 text-[#C2410C] border-orange-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              <Building2
                                size={11}
                                className={isScoped ? 'text-[#F37021]' : 'text-slate-500'}
                              />
                              {getDepartmentName(ds.department_id)}
                            </span>
                            {intervalMin > 0 && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                <Clock size={11} />
                                {SYNC_INTERVAL_BADGES[intervalMin] || `Oto: ${intervalMin} dk`}
                              </span>
                            )}
                            {syncError && (
                              <span
                                title={syncError}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-50 text-[#C8102E] border border-red-200"
                              >
                                <AlertCircle size={11} /> Eşitleme Hatası
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                            {ds.source_type === 'postgresql' && (
                              <span>
                                {ds.connection_meta?.use_internal_sample
                                  ? 'SBB Yerel Veri Ambarı (imported_data)'
                                  : `${ds.connection_meta?.host}:${ds.connection_meta?.port}/${ds.connection_meta?.database}`}
                              </span>
                            )}
                            {ds.connection_meta?.filename && (
                              <span>Dosya: {ds.connection_meta.filename}</span>
                            )}
                            {targetTable && <span>Tablo: {targetTable}</span>}
                            {rowCount !== undefined && (
                              <span>
                                {rawRowCount !== undefined && rawRowCount !== rowCount
                                  ? `${rowCount} Temiz Kayıt (Ham: ${rawRowCount})`
                                  : `${rowCount} Kayıt`}
                              </span>
                            )}
                            {lastSynced && <span>Son Güncelleme: {lastSynced}</span>}
                          </div>
                        </div>

                        {/* İşlem Butonları */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => handleInspectSchema(ds)}
                              title="Tablo ve Sütun Şemasını İncele"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-[#0066B2] border border-sky-200 text-xs font-semibold transition"
                            >
                              <Eye size={13} /> Şema
                            </button>
                          )}

                          {canManage && isStaging && (
                            <button
                              type="button"
                              onClick={() => openDataPrepStudio(ds)}
                              title="Power Query benzeri veri temizleme ve dönüşüm kuralları tanımla"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-xs font-semibold transition"
                            >
                              <Wand2 size={13} /> Veri Hazırla
                            </button>
                          )}

                          {isStaging && (
                            <button
                              type="button"
                              onClick={() => openHistoryModal(ds)}
                              title="Dosya yükleme, eşitleme ve dönüşüm çalışma geçmişi"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold transition"
                            >
                              <History size={13} /> Geçmiş
                            </button>
                          )}

                          {canManage && ds.source_type === 'file' && (
                            <>
                              <button
                                type="button"
                                onClick={() => openReuploadModal(ds)}
                                title="Mevcut tabloya yeni dosya ekle veya üzerine yaz"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold transition"
                              >
                                <FilePlus2 size={13} /> Veri Ekle
                              </button>
                              <button
                                type="button"
                                onClick={() => openRowEditor(ds)}
                                title="Tablo satırlarını görüntüle ve düzenle"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold transition"
                              >
                                <Table2 size={13} /> Satırlar
                              </button>
                            </>
                          )}

                          {canManage && ds.source_type !== 'file' && (
                            <button
                              type="button"
                              onClick={() => handleTestExisting(ds)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
                            >
                              Test
                            </button>
                          )}

                          {canManage &&
                            (ds.source_type === 'rest_api' || ds.source_type === 'news_web') && (
                              <button
                                type="button"
                                disabled={syncingId === ds.id}
                                onClick={() => handleSync(ds)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold transition disabled:opacity-50"
                              >
                                <RefreshCw
                                  size={12}
                                  className={syncingId === ds.id ? 'animate-spin' : ''}
                                />
                                <span>{syncingId === ds.id ? 'Çekiliyor...' : 'Eşitle'}</span>
                              </button>
                            )}

                          {canManage && !ds.connection_meta?.use_internal_sample && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleEditClick(ds)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold transition"
                              >
                                <Edit3 size={12} /> Düzenle
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(ds)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-[#C8102E] border border-red-200 text-xs font-semibold transition"
                              >
                                <Trash2 size={12} /> Sil
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* PAKET 3A-2: POWER QUERY VERİ HAZIRLAMA STÜDYOSU MODALI */}
      {prepDs && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white w-full max-w-7xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
            {/* Modal Üst Başlık */}
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#F37021]">
              <div>
                <div className="flex items-center gap-2">
                  <Wand2 size={18} className="text-[#FFB380]" />
                  <h3 className="font-bold text-base">
                    {prepDs.name} — Veri Hazırlama Stüdyosu (Power Query)
                  </h3>
                </div>
                <p className="text-[11px] text-sky-200 mt-0.5">
                  Ham veriniz (__raw) korunur. Tanımladığınız temizleme ve hesaplama adımları hem mevcut veriye hem sonraki yüklemelere otomatik uygulanır.
                </p>
              </div>

              <div className="flex items-center gap-3">
                {prepAvailableTables.length > 1 && (
                  <div className="flex items-center gap-1.5 bg-white/10 px-2.5 py-1 rounded-lg">
                    <span className="text-[11px] text-sky-200 font-semibold">Hedef Tablo:</span>
                    <select
                      value={prepSelectedTable}
                      onChange={(e) => loadTransformTableState(prepDs, e.target.value)}
                      className="bg-[#0B2E59] text-white text-xs font-semibold border border-white/25 rounded px-2 py-1 focus:outline-none"
                    >
                      {prepAvailableTables.map((tbl) => (
                        <option key={tbl} value={tbl}>
                          {getTableDisplayLabel(prepDs, tbl)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setPrepDs(null)}
                  className="text-white/80 hover:text-white p-1"
                >
                  <X size={19} />
                </button>
              </div>
            </div>

            {prepError && (
              <div className="mx-5 mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C8102E] text-xs font-medium flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{prepError}</span>
                </div>
                <button type="button" onClick={() => setPrepError('')}>
                  <X size={14} />
                </button>
              </div>
            )}

            {/* Ana Gövde: Sol Dönüşüm Adımları + Sağ Canlı Önizleme */}
            {prepLoading ? (
              <div className="p-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                <Loader2 size={24} className="animate-spin text-[#0066B2]" />
                <span>Veri hazırlama ortamı ve ham tablo örneği yükleniyor...</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 overflow-hidden">
                {/* SOL KOLON: Adım Ekleme Formu & Uygulanan Adımlar Listesi */}
                <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50/60">
                  {/* Yeni Adım / Adım Düzenleme Kartı */}
                  <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0B2E59] flex items-center gap-1.5">
                        <SlidersHorizontal size={14} className="text-[#F37021]" />
                        <span>
                          {editingStepIdx !== null
                            ? `${editingStepIdx + 1}. Adımı Düzenle`
                            : 'Yeni Dönüşüm Adımı Ekle'}
                        </span>
                      </span>
                      {editingStepIdx !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStepIdx(null);
                            handleDraftTypeChange('trim_whitespace');
                          }}
                          className="text-[11px] font-semibold text-slate-500 hover:text-[#C8102E]"
                        >
                          Vazgeç
                        </button>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        İşlem Türü
                      </label>
                      <select
                        value={draftStepType}
                        onChange={(e) => handleDraftTypeChange(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-semibold text-[#0B2E59]"
                      >
                        {TRANSFORM_STEP_CATALOG.map((item) => (
                          <option key={item.type} value={item.type}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {TRANSFORM_STEP_CATALOG.find((c) => c.type === draftStepType)?.desc}
                      </p>
                    </div>

                    {/* 1. Boşlukları Temizle */}
                    {draftStepType === 'trim_whitespace' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Hedef Sütunlar (Seçilmezse tüm metin sütunları temizlenir)
                        </label>
                        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                          {prepColumnOptions.map((col) => {
                            const selected = (draftStepParams.columns || []).includes(col.name);
                            return (
                              <button
                                key={col.name}
                                type="button"
                                onClick={() => toggleDraftColumnInList('columns', col.name)}
                                className={`px-2 py-0.5 rounded text-[11px] font-mono border transition ${
                                  selected
                                    ? 'bg-[#0B2E59] text-white border-[#0B2E59]'
                                    : 'bg-white text-slate-600 border-slate-200 hover:border-[#0066B2]'
                                }`}
                              >
                                {col.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* 2. Büyük / Küçük Harf Dönüştür */}
                    {draftStepType === 'change_case' && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Sütun
                          </label>
                          <select
                            value={draftStepParams.column || ''}
                            onChange={(e) =>
                              setDraftStepParams({ ...draftStepParams, column: e.target.value })
                            }
                            className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                          >
                            {prepColumnOptions.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Biçim
                          </label>
                          <select
                            value={draftStepParams.case_type || 'title'}
                            onChange={(e) =>
                              setDraftStepParams({ ...draftStepParams, case_type: e.target.value })
                            }
                            className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                          >
                            <option value="title">Baş Harfler Büyük (Title)</option>
                            <option value="upper">TÜMÜ BÜYÜK (UPPER)</option>
                            <option value="lower">tümü küçük (lower)</option>
                          </select>
                        </div>
                      </div>
                    )}

                    {/* 3. Metin Bul ve Değiştir */}
                    {draftStepType === 'replace_text' && (
                      <div className="space-y-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Sütun
                          </label>
                          <select
                            value={draftStepParams.column || ''}
                            onChange={(e) =>
                              setDraftStepParams({ ...draftStepParams, column: e.target.value })
                            }
                            className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                          >
                            {prepColumnOptions.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Aranan Değer
                            </label>
                            <input
                              type="text"
                              value={draftStepParams.find || ''}
                              onChange={(e) =>
                                setDraftStepParams({ ...draftStepParams, find: e.target.value })
                              }
                              placeholder="Örn: TL"
                              className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Yeni Değer
                            </label>
                            <input
                              type="text"
                              value={draftStepParams.replace || ''}
                              onChange={(e) =>
                                setDraftStepParams({ ...draftStepParams, replace: e.target.value })
                              }
                              placeholder="Boş bırakılabilir"
                              className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-4 text-[11px] text-slate-600">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(draftStepParams.match_case)}
                              onChange={(e) =>
                                setDraftStepParams({
                                  ...draftStepParams,
                                  match_case: e.target.checked,
                                })
                              }
                            />
                            <span>Büyük/küçük harf duyarlı</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(draftStepParams.use_regex)}
                              onChange={(e) =>
                                setDraftStepParams({
                                  ...draftStepParams,
                                  use_regex: e.target.checked,
                                })
                              }
                            />
                            <span>Regex kullan</span>
                          </label>
                        </div>
                      </div>
                    )}

                    {/* 4. Veri Tipi Dönüştür */}
                    {draftStepType === 'cast_type' && (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Sütun
                            </label>
                            <select
                              value={draftStepParams.column || ''}
                              onChange={(e) =>
                                setDraftStepParams({ ...draftStepParams, column: e.target.value })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                            >
                              {prepColumnOptions.map((c) => (
                                <option key={c.name} value={c.name}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Hedef Veri Tipi
                            </label>
                            <select
                              value={draftStepParams.target_type || 'number'}
                              onChange={(e) =>
                                setDraftStepParams({
                                  ...draftStepParams,
                                  target_type: e.target.value,
                                })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                            >
                              <option value="number">Ondalık Sayı / Para (₺, .)</option>
                              <option value="integer">Tam Sayı (Integer)</option>
                              <option value="date">Tarih (GG.AA.YYYY / ISO)</option>
                              <option value="text">Metin (Text)</option>
                              <option value="boolean">Evet / Hayır (Boolean)</option>
                            </select>
                          </div>
                        </div>
                        {draftStepParams.target_type === 'date' && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Özel Tarih Formatı (Opsiyonel)
                            </label>
                            <input
                              type="text"
                              value={draftStepParams.date_format || ''}
                              onChange={(e) =>
                                setDraftStepParams({
                                  ...draftStepParams,
                                  date_format: e.target.value,
                                })
                              }
                              placeholder="Otomatik algılama için boş bırakın (örn: %d.%m.%Y)"
                              className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* 5. Boş (NULL) Değerleri Doldur */}
                    {draftStepType === 'fill_null' && (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Sütun
                            </label>
                            <select
                              value={draftStepParams.column || ''}
                              onChange={(e) =>
                                setDraftStepParams({ ...draftStepParams, column: e.target.value })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                            >
                              {prepColumnOptions.map((c) => (
                                <option key={c.name} value={c.name}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Doldurma Yöntemi
                            </label>
                            <select
                              value={draftStepParams.strategy || 'value'}
                              onChange={(e) =>
                                setDraftStepParams({ ...draftStepParams, strategy: e.target.value })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                            >
                              <option value="value">Sabit Değer Yaz</option>
                              <option value="zero">Sıfır (0) Yaz</option>
                              <option value="mean">Sütun Ortalaması</option>
                              <option value="median">Sütun Medyanı</option>
                            </select>
                          </div>
                        </div>
                        {draftStepParams.strategy === 'value' && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Yazılacak Değer
                            </label>
                            <input
                              type="text"
                              value={draftStepParams.fill_value ?? ''}
                              onChange={(e) =>
                                setDraftStepParams({
                                  ...draftStepParams,
                                  fill_value: e.target.value,
                                })
                              }
                              placeholder="Örn: Belirtilmemiş"
                              className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* 6. Satırları Filtrele */}
                    {draftStepType === 'filter_rows' && (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Sütun
                            </label>
                            <select
                              value={draftStepParams.column || ''}
                              onChange={(e) =>
                                setDraftStepParams({ ...draftStepParams, column: e.target.value })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                            >
                              {prepColumnOptions.map((c) => (
                                <option key={c.name} value={c.name}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Koşul
                            </label>
                            <select
                              value={draftStepParams.operator || 'not_empty'}
                              onChange={(e) =>
                                setDraftStepParams({ ...draftStepParams, operator: e.target.value })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                            >
                              {Object.entries(FILTER_OPERATOR_LABELS).map(([opKey, opText]) => (
                                <option key={opKey} value={opKey}>
                                  {opText}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        {!['not_empty', 'is_empty'].includes(draftStepParams.operator) && (
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Karşılaştırma Değeri
                            </label>
                            <input
                              type="text"
                              value={draftStepParams.value ?? ''}
                              onChange={(e) =>
                                setDraftStepParams({ ...draftStepParams, value: e.target.value })
                              }
                              placeholder="Değer girin"
                              className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* 7. Tekrarlayan Satırları Kaldır */}
                    {draftStepType === 'deduplicate' && (
                      <div className="space-y-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Kontrol Sütunları (Boş bırakılırsa tüm satır birebir karşılaştırılır)
                          </label>
                          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                            {prepColumnOptions.map((col) => {
                              const selected = (draftStepParams.columns || []).includes(col.name);
                              return (
                                <button
                                  key={col.name}
                                  type="button"
                                  onClick={() => toggleDraftColumnInList('columns', col.name)}
                                  className={`px-2 py-0.5 rounded text-[11px] font-mono border transition ${
                                    selected
                                      ? 'bg-[#0B2E59] text-white border-[#0B2E59]'
                                      : 'bg-white text-slate-600 border-slate-200 hover:border-[#0066B2]'
                                  }`}
                                >
                                  {col.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Tutulacak Kayıt
                          </label>
                          <select
                            value={draftStepParams.keep || 'first'}
                            onChange={(e) =>
                              setDraftStepParams({ ...draftStepParams, keep: e.target.value })
                            }
                            className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                          >
                            <option value="first">İlk Görülen Kaydı Tut</option>
                            <option value="last">Son Görülen Kaydı Tut</option>
                          </select>
                        </div>
                      </div>
                    )}

                    {/* 8. Sütun Adını Değiştir */}
                    {draftStepType === 'rename_column' && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Mevcut Sütun
                          </label>
                          <select
                            value={draftStepParams.column || ''}
                            onChange={(e) =>
                              setDraftStepParams({ ...draftStepParams, column: e.target.value })
                            }
                            className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                          >
                            {prepColumnOptions.map((c) => (
                              <option key={c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Yeni Sütun Adı
                          </label>
                          <input
                            type="text"
                            value={draftStepParams.new_name || ''}
                            onChange={(e) =>
                              setDraftStepParams({ ...draftStepParams, new_name: e.target.value })
                            }
                            placeholder="Örn: net_tutar"
                            className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                          />
                        </div>
                      </div>
                    )}

                    {/* 9. Sütunları Kaldır */}
                    {draftStepType === 'drop_columns' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Kaldırılacak Sütunlar *
                        </label>
                        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                          {prepColumnOptions.map((col) => {
                            const selected = (draftStepParams.columns || []).includes(col.name);
                            return (
                              <button
                                key={col.name}
                                type="button"
                                onClick={() => toggleDraftColumnInList('columns', col.name)}
                                className={`px-2 py-0.5 rounded text-[11px] font-mono border transition ${
                                  selected
                                    ? 'bg-[#C8102E] text-white border-[#C8102E]'
                                    : 'bg-white text-slate-600 border-slate-200 hover:border-[#C8102E]'
                                }`}
                              >
                                {col.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* 10. Hesaplanmış Sütun Ekle */}
                    {draftStepType === 'calculated_column' && (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Yeni Sütun Adı *
                            </label>
                            <input
                              type="text"
                              value={draftStepParams.new_column || ''}
                              onChange={(e) =>
                                setDraftStepParams({
                                  ...draftStepParams,
                                  new_column: e.target.value,
                                })
                              }
                              placeholder="Örn: kdv_dahil_tutar"
                              className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Hesaplama Türü
                            </label>
                            <select
                              value={draftStepParams.mode || 'arithmetic'}
                              onChange={(e) =>
                                setDraftStepParams({ ...draftStepParams, mode: e.target.value })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                            >
                              <option value="arithmetic">Aritmetik (+, -, ×, ÷)</option>
                              <option value="concat">Metin Birleştir (Concat)</option>
                              <option value="extract_year">Tarihten Yıl Çıkar</option>
                              <option value="extract_month">Tarihten Ay Çıkar</option>
                            </select>
                          </div>
                        </div>

                        {draftStepParams.mode === 'arithmetic' && (
                          <div className="space-y-2">
                            <div className="grid grid-cols-3 gap-2">
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                  Sol Sütun
                                </label>
                                <select
                                  value={draftStepParams.left_column || ''}
                                  onChange={(e) =>
                                    setDraftStepParams({
                                      ...draftStepParams,
                                      left_column: e.target.value,
                                    })
                                  }
                                  className="w-full px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                                >
                                  {prepColumnOptions.map((c) => (
                                    <option key={c.name} value={c.name}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                  İşlem
                                </label>
                                <select
                                  value={draftStepParams.operator || 'add'}
                                  onChange={(e) =>
                                    setDraftStepParams({
                                      ...draftStepParams,
                                      operator: e.target.value,
                                    })
                                  }
                                  className="w-full px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                                >
                                  <option value="add">Topla (+)</option>
                                  <option value="sub">Çıkar (-)</option>
                                  <option value="mul">Çarp (×)</option>
                                  <option value="div">Böl (÷)</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                  Sağ Taraf
                                </label>
                                <select
                                  value={draftStepParams.right_type || 'column'}
                                  onChange={(e) =>
                                    setDraftStepParams({
                                      ...draftStepParams,
                                      right_type: e.target.value,
                                    })
                                  }
                                  className="w-full px-2 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                                >
                                  <option value="column">Sütun</option>
                                  <option value="constant">Sabit Sayı</option>
                                </select>
                              </div>
                            </div>

                            {draftStepParams.right_type === 'constant' ? (
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                  Sabit Sayı Değeri
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  value={draftStepParams.right_value ?? ''}
                                  onChange={(e) =>
                                    setDraftStepParams({
                                      ...draftStepParams,
                                      right_value: e.target.value,
                                    })
                                  }
                                  placeholder="Örn: 1.20"
                                  className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                                />
                              </div>
                            ) : (
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                  Sağ Sütun
                                </label>
                                <select
                                  value={draftStepParams.right_column || ''}
                                  onChange={(e) =>
                                    setDraftStepParams({
                                      ...draftStepParams,
                                      right_column: e.target.value,
                                    })
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                                >
                                  {prepColumnOptions.map((c) => (
                                    <option key={c.name} value={c.name}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        )}

                        {draftStepParams.mode === 'concat' && (
                          <div className="space-y-2">
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                Birleştirilecek Sütunlar (En az 2)
                              </label>
                              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                                {prepColumnOptions.map((col) => {
                                  const selected = (draftStepParams.columns || []).includes(col.name);
                                  return (
                                    <button
                                      key={col.name}
                                      type="button"
                                      onClick={() => toggleDraftColumnInList('columns', col.name)}
                                      className={`px-2 py-0.5 rounded text-[11px] font-mono border transition ${
                                        selected
                                          ? 'bg-[#0B2E59] text-white border-[#0B2E59]'
                                          : 'bg-white text-slate-600 border-slate-200 hover:border-[#0066B2]'
                                      }`}
                                    >
                                      {col.name}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                Ayırıcı Karakter
                              </label>
                              <input
                                type="text"
                                value={draftStepParams.separator ?? ' '}
                                onChange={(e) =>
                                  setDraftStepParams({
                                    ...draftStepParams,
                                    separator: e.target.value,
                                  })
                                }
                                placeholder="Varsayılan: boşluk"
                                className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                              />
                            </div>
                          </div>
                        )}

                        {(draftStepParams.mode === 'extract_year' ||
                          draftStepParams.mode === 'extract_month') && (
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              Kaynak Tarih Sütunu
                            </label>
                            <select
                              value={draftStepParams.source_column || ''}
                              onChange={(e) =>
                                setDraftStepParams({
                                  ...draftStepParams,
                                  source_column: e.target.value,
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-mono"
                            >
                              {prepColumnOptions.map((c) => (
                                <option key={c.name} value={c.name}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={prepPreviewing}
                      onClick={handleSaveDraftStep}
                      className="w-full py-2 px-3 rounded-lg bg-[#0066B2] hover:bg-[#0B2E59] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                    >
                      <Plus size={14} />
                      <span>
                        {editingStepIdx !== null
                          ? 'Adımı Güncelle ve Önizle'
                          : 'Adımı Ekle ve Önizle'}
                      </span>
                    </button>
                  </div>

                  {/* Uygulanan Adımlar Listesi (Pipeline) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0B2E59]">
                        Uygulanan Adımlar ({prepSteps.length}/30)
                      </span>
                      {prepSteps.length > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            setPrepSteps([]);
                            setEditingStepIdx(null);
                            await runTransformPreview(prepDs.id, prepSelectedTable, []);
                          }}
                          className="text-[11px] font-semibold text-[#C8102E] hover:underline"
                        >
                          Tüm Adımları Temizle
                        </button>
                      )}
                    </div>

                    {prepSteps.length === 0 ? (
                      <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-white text-center text-[11px] text-slate-400">
                        Henüz dönüşüm adımı eklenmedi. Yukarıdan işlem seçerek veri temizleme hattınızı oluşturabilirsiniz.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {prepSteps.map((step, idx) => {
                          const sRes = stepResultsMap[step.id];
                          return (
                            <div
                              key={step.id || idx}
                              className={`p-3 rounded-xl border transition ${
                                editingStepIdx === idx
                                  ? 'bg-orange-50/70 border-[#F37021]'
                                  : step.enabled === false
                                  ? 'bg-slate-100/80 border-slate-200 opacity-65'
                                  : 'bg-white border-slate-200 shadow-sm'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={step.enabled !== false}
                                    onChange={() => handleToggleStepEnabled(idx)}
                                    title="Adımı etkinleştir / devre dışı bırak"
                                    className="mt-1 rounded border-slate-300 text-[#0B2E59]"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                        #{idx + 1}
                                      </span>
                                      <span className="text-xs font-bold text-[#0B2E59]">
                                        {STEP_LABEL_MAP[step.type] || step.type}
                                      </span>
                                      {sRes && sRes.status === 'ok' && (
                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                                          {sRes.rows_before} → {sRes.rows_after} satır
                                        </span>
                                      )}
                                      {sRes && sRes.status === 'warning' && (
                                        <span
                                          title={sRes.warning || 'Uyarı'}
                                          className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold"
                                        >
                                          Uyarı: {sRes.warning}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5 break-all">
                                      {summarizeStep(step)}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => handleMoveStep(idx, -1)}
                                    title="Yukarı taşı"
                                    className="p-1 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-30"
                                  >
                                    <ArrowUp size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === prepSteps.length - 1}
                                    onClick={() => handleMoveStep(idx, 1)}
                                    title="Aşağı taşı"
                                    className="p-1 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-30"
                                  >
                                    <ArrowDown size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleEditExistingStep(idx)}
                                    title="Düzenle"
                                    className="p-1 rounded hover:bg-amber-50 text-amber-700"
                                  >
                                    <Edit3 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveStep(idx)}
                                    title="Sil"
                                    className="p-1 rounded hover:bg-red-50 text-[#C8102E]"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* SAĞ KOLON: Canlı Önizleme Tablosu */}
                <div className="lg:col-span-7 flex flex-col overflow-hidden bg-white">
                  <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-[#0B2E59]">Canlı Önizleme</span>
                      {prepPreviewData && (
                        <>
                          <span className="px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-700 font-semibold text-[11px]">
                            Ham Toplam: {prepPreviewData.raw_total_count} satır
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-sky-100 text-[#0B2E59] font-semibold text-[11px]">
                            Örnek: {prepPreviewData.preview_in_count} → {prepPreviewData.preview_out_count} satır
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold text-[11px]">
                            {prepPreviewData.columns?.length || 0} Sütun
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={prepPreviewing}
                      onClick={() => runTransformPreview(prepDs.id, prepSelectedTable, prepSteps)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-[#0B2E59] border border-slate-300 text-xs font-semibold transition disabled:opacity-50"
                    >
                      <Play size={12} className={prepPreviewing ? 'animate-pulse text-[#F37021]' : ''} />
                      <span>{prepPreviewing ? 'Hesaplanıyor...' : 'Önizlemeyi Yenile'}</span>
                    </button>
                  </div>

                  <div className="flex-1 overflow-auto">
                    {!prepPreviewData?.columns?.length ? (
                      <div className="p-10 text-center text-xs text-slate-400">
                        Önizleme verisi bulunamadı.
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0 z-10">
                          <tr>
                            <th className="px-3 py-2.5 font-semibold w-10 text-slate-400">#</th>
                            {prepPreviewData.columns.map((col) => (
                              <th
                                key={col.name}
                                className="px-3 py-2.5 font-mono font-bold whitespace-nowrap"
                              >
                                <div className="text-[#0B2E59]">{col.name}</div>
                                <div className="text-[10px] font-sans font-normal text-slate-400">
                                  {TYPE_LABELS_TR[col.normalized_type] || col.normalized_type}
                                </div>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(prepPreviewData.rows || []).map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-slate-50/80">
                              <td className="px-3 py-2 text-slate-400 font-mono">{rIdx + 1}</td>
                              {prepPreviewData.columns.map((col) => {
                                const val = row[col.name];
                                return (
                                  <td
                                    key={col.name}
                                    className="px-3 py-2 whitespace-nowrap max-w-xs truncate"
                                  >
                                    {val === null || val === undefined ? (
                                      <span className="text-slate-300 italic">boş</span>
                                    ) : typeof val === 'boolean' ? (
                                      val ? 'Evet' : 'Hayır'
                                    ) : (
                                      String(val)
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Modal Alt Butonları */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                Not: "Kuralları Kaydet ve Uygula" tıklandığında tüm ham satırlar işlenerek canlı analiz tablosu güncellenir.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPrepDs(null)}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  disabled={prepApplying || prepLoading}
                  onClick={handleApplyAndSaveTransforms}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#0B2E59] hover:bg-[#0066B2] text-white text-xs font-semibold shadow-sm transition disabled:opacity-50"
                >
                  <Save size={14} />
                  <span>
                    {prepApplying ? 'Uygulanıyor...' : 'Kuralları Kaydet ve Tabloya Uygula'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PAKET 3A-2: AKTARIM VE İŞLEM GEÇMİŞİ (INGESTION RUNS) MODALI */}
      {historyDs && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[86vh] flex flex-col">
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex items-center justify-between border-b-2 border-[#F37021]">
              <div className="flex items-center gap-2.5">
                <History size={18} className="text-[#FFB380]" />
                <div>
                  <h3 className="font-bold text-base">{historyDs.name} — Aktarım ve Dönüşüm Geçmişi</h3>
                  <p className="text-[11px] text-sky-200">
                    Dosya yükleme, dönem ekleme, API/Web eşitleme ve veri hazırlama çalışma kayıtları
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryDs(null)}
                className="text-white/80 hover:text-white p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-5">
              {loadingHistory ? (
                <div className="py-10 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                  <Loader2 size={22} className="animate-spin text-[#0066B2]" />
                  <span>Aktarım geçmişi yükleniyor...</span>
                </div>
              ) : historyRuns.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Bu veri kaynağı için henüz kaydedilmiş bir aktarım geçmişi bulunmuyor.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {historyRuns.map((run) => {
                    const tMeta = TRIGGER_TYPE_META[run.trigger_type] || {
                      label: run.trigger_type,
                      badge: 'bg-slate-100 text-slate-700 border-slate-200',
                    };
                    const isSuccess = run.status === 'success';
                    const stepResults = run.details?.step_results || [];
                    const isExpanded = expandedRunId === run.id;

                    return (
                      <div
                        key={run.id}
                        className={`p-3.5 rounded-xl border transition ${
                          isSuccess
                            ? 'bg-white border-slate-200 hover:border-slate-300'
                            : 'bg-red-50/40 border-red-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                                isSuccess
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-red-100 text-[#C8102E] border-red-300'
                              }`}
                            >
                              {isSuccess ? 'Başarılı' : 'Hatalı'}
                            </span>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${tMeta.badge}`}
                            >
                              {tMeta.label}
                            </span>
                            {run.sheet_name && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                                Sayfa: {run.sheet_name}
                              </span>
                            )}
                            {run.applied_steps_count > 0 && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200">
                                {run.applied_steps_count} Dönüşüm Adımı
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3 text-[11px] text-slate-500">
                            {run.duration_ms !== null && run.duration_ms !== undefined && (
                              <span>{run.duration_ms} ms</span>
                            )}
                            <span className="font-medium text-slate-600">
                              {formatDateTimeTr(run.started_at)}
                            </span>
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            {run.source_filename && (
                              <span>
                                Dosya: <strong className="font-semibold">{run.source_filename}</strong>
                              </span>
                            )}
                            {run.target_table && (
                              <span className="font-mono text-slate-500">
                                Tablo: {run.target_table}
                              </span>
                            )}
                            {(run.raw_row_count !== null || run.loaded_row_count !== null) && (
                              <span>
                                Satır Akışı:{' '}
                                <strong className="text-[#0B2E59]">
                                  {run.raw_row_count ?? '-'} ham → {run.loaded_row_count ?? '-'} yüklendi
                                </strong>
                              </span>
                            )}
                            <span>İşlemi Yapan: {run.triggered_by_name}</span>
                          </div>

                          {stepResults.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedRunId(isExpanded ? null : run.id)}
                              className="text-[11px] font-semibold text-[#0066B2] hover:underline"
                            >
                              {isExpanded ? 'Adım Detayını Gizle' : `Adım Detayı (${stepResults.length})`}
                            </button>
                          )}
                        </div>

                        {run.error_message && (
                          <div className="mt-2 p-2 rounded-lg bg-red-50 border border-red-200 text-[11px] text-[#C8102E]">
                            Hata: {run.error_message}
                          </div>
                        )}

                        {isExpanded && stepResults.length > 0 && (
                          <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-1">
                            {stepResults.map((sr, i) => (
                              <div
                                key={sr.id || i}
                                className="flex items-center justify-between text-[11px] px-2.5 py-1 rounded bg-slate-50"
                              >
                                <span className="font-semibold text-slate-700">
                                  #{i + 1} {sr.label}
                                </span>
                                <span className="text-slate-500">
                                  {sr.status === 'skipped'
                                    ? 'Pasif (Atlandı)'
                                    : `${sr.rows_before} → ${sr.rows_after} satır${sr.warning ? ` (${sr.warning})` : ''}`}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* EXCEL / CSV YENİ VERİ EKLEME / GÜNCELLEME MODALI (SÜRÜKLE-BIRAK + SHEET SEÇİCİ) */}
      {reuploadDs && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleReuploadSubmit}
            className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex items-center justify-between border-b-2 border-[#F37021]">
              <div>
                <h3 className="font-bold text-base">{reuploadDs.name} — Veri Güncelle</h3>
                <p className="text-[11px] text-sky-200">
                  Mevcut tabloya yeni dönem kayıtları ekleyin veya tabloyu baştan yenileyin
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReuploadDs(null)}
                className="text-white/80 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {(reuploadDs.connection_meta?.target_tables || []).length > 1 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Güncellenecek Hedef Tablo / Sayfa
                  </label>
                  <select
                    value={reuploadTargetTable}
                    onChange={(e) => setReuploadTargetTable(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-semibold text-[#0B2E59]"
                  >
                    {reuploadDs.connection_meta.target_tables.map((t) => (
                      <option key={t.table_name} value={t.table_name}>
                        {t.sheet_name} ({t.row_count} satır)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">Aktarım Yöntemi</label>
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] cursor-pointer hover:border-[#0066B2]">
                  <input
                    type="radio"
                    name="reuploadMode"
                    value="append"
                    checked={reuploadMode === 'append'}
                    onChange={() => setReuploadMode('append')}
                    className="mt-0.5 text-[#0B2E59]"
                  />
                  <div>
                    <div className="text-xs font-bold text-[#0B2E59]">
                      Mevcut Tablonun Altına Ekle (Yeni Dönem Verisi)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Eski kayıtlar korunur; yeni dosyadaki satırlar aynı sütun yapısıyla tablonun sonuna eklenir ve tanımlı dönüşüm kuralları otomatik çalıştırılır.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] cursor-pointer hover:border-[#0066B2]">
                  <input
                    type="radio"
                    name="reuploadMode"
                    value="replace"
                    checked={reuploadMode === 'replace'}
                    onChange={() => setReuploadMode('replace')}
                    className="mt-0.5 text-[#0B2E59]"
                  />
                  <div>
                    <div className="text-xs font-bold text-[#0B2E59]">
                      Mevcut Verilerin Üzerine Yaz
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Tablodaki eski veriler temizlenir ve yalnızca yeni dosyadaki kayıtlar tutulur.
                    </div>
                  </div>
                </label>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Excel (.xlsx, .xls) veya CSV Dosyası *
                </label>
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingReupload(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingReupload(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingReupload(false);
                    const dropped = e.dataTransfer?.files?.[0];
                    if (dropped) handleSelectReuploadFile(dropped);
                  }}
                  className={`flex flex-col items-center justify-center p-5 border-2 border-dashed rounded-xl cursor-pointer transition ${
                    isDraggingReupload
                      ? 'border-[#F37021] bg-orange-50/70'
                      : 'border-slate-300 bg-[#F8FAFC] hover:border-[#0066B2]'
                  }`}
                >
                  {inspectingReupload ? (
                    <Loader2 size={26} className="text-[#0066B2] animate-spin mb-1.5" />
                  ) : (
                    <UploadCloud size={26} className="text-[#0066B2] mb-1.5" />
                  )}
                  <span className="text-xs font-semibold text-slate-700 text-center">
                    {inspectingReupload
                      ? 'Sayfalar okunuyor...'
                      : reuploadFile
                      ? reuploadFile.name
                      : 'Dosyayı buraya sürükleyip bırakın veya tıklayın'}
                  </span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      if (picked) handleSelectReuploadFile(picked);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {reuploadSheets.length > 0 && reuploadSheet && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kaynak Excel Sayfası (Sheet)
                  </label>
                  <select
                    value={reuploadSheet}
                    onChange={(e) => setReuploadSheet(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-semibold text-[#0B2E59]"
                  >
                    {reuploadSheets.map((sh) => (
                      <option key={sh.name} value={sh.name}>
                        {sh.name} ({sh.row_count} satır)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReuploadDs(null)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={reuploading || inspectingReupload || !reuploadFile}
                  className="px-5 py-2 rounded-lg bg-[#0B2E59] hover:bg-[#0066B2] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {reuploading ? 'Aktarılıyor...' : 'Verileri Aktar'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* EXCEL / CSV SATIR EDİTÖRÜ MODALI */}
      {rowEditorDs && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-6xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[88vh] flex flex-col">
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#F37021]">
              <div>
                <h3 className="font-bold text-base">{rowEditorDs.name} — Tablo Veri Editörü</h3>
                <p className="text-[11px] text-sky-200">
                  Toplam {tableTotalCount} kayıt (İlk {tableRows.length} satır görüntüleniyor). Yapılan değişiklikler rapor ve panellere anında yansır.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(rowEditorDs.connection_meta?.target_tables || []).length > 1 && (
                  <select
                    value={rowEditorTable}
                    onChange={async (e) => {
                      const nextTbl = e.target.value;
                      setRowEditorTable(nextTbl);
                      setEditingRowId(null);
                      setNewRowValues(null);
                      await loadRowsForEditor(rowEditorDs, nextTbl);
                    }}
                    className="bg-[#0B2E59] text-white text-xs font-semibold border border-white/25 rounded-lg px-2.5 py-1.5"
                  >
                    {rowEditorDs.connection_meta.target_tables.map((t) => (
                      <option key={t.table_name} value={t.table_name}>
                        {t.sheet_name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={handleStartAddRow}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F37021] hover:bg-[#d95f16] text-white text-xs font-semibold transition"
                >
                  <Plus size={14} /> Yeni Satır Ekle
                </button>
                <button
                  type="button"
                  onClick={() => setRowEditorDs(null)}
                  className="text-white/80 hover:text-white p-1"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="overflow-auto flex-1">
              {loadingRows ? (
                <div className="p-10 text-center text-xs text-slate-400">
                  Tablo verileri yükleniyor...
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0 z-10">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold w-12">#</th>
                      {tableColumns.map((col) => (
                        <th key={col.name} className="px-3 py-2.5 font-mono font-bold whitespace-nowrap">
                          <div>{col.name}</div>
                          <div className="text-[10px] font-sans font-normal text-slate-400">
                            {TYPE_LABELS_TR[col.normalized_type] || col.normalized_type}
                          </div>
                        </th>
                      ))}
                      <th className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">İşlem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {newRowValues && (
                      <tr className="bg-emerald-50/70">
                        <td className="px-3 py-2 font-bold text-emerald-700">Yeni</td>
                        {tableColumns.map((col) => (
                          <td key={col.name} className="px-2 py-2">
                            <input
                              type="text"
                              value={newRowValues[col.name] ?? ''}
                              onChange={(e) =>
                                setNewRowValues({ ...newRowValues, [col.name]: e.target.value })
                              }
                              placeholder={col.normalized_type === 'date' ? 'YYYY-AA-GG' : ''}
                              className="w-full min-w-[110px] px-2 py-1 bg-white border border-emerald-300 rounded text-xs"
                            />
                          </td>
                        ))}
                        <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            disabled={rowSaving}
                            onClick={handleSaveNewRow}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                          >
                            <Check size={12} /> Ekle
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewRowValues(null)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-200 text-slate-700 font-semibold"
                          >
                            İptal
                          </button>
                        </td>
                      </tr>
                    )}

                    {tableRows.length === 0 && !newRowValues ? (
                      <tr>
                        <td colSpan={tableColumns.length + 2} className="px-5 py-8 text-center text-slate-400">
                          Tabloda kayıt bulunmuyor. Sağ üstten yeni satır ekleyebilirsiniz.
                        </td>
                      </tr>
                    ) : (
                      tableRows.map((row, idx) => {
                        const isEditingThis = editingRowId === row._row_id;
                        return (
                          <tr
                            key={row._row_id}
                            className={isEditingThis ? 'bg-amber-50/80' : 'hover:bg-slate-50'}
                          >
                            <td className="px-3 py-2 text-slate-400 font-mono">{idx + 1}</td>
                            {tableColumns.map((col) => (
                              <td key={col.name} className="px-3 py-2 whitespace-nowrap max-w-xs truncate">
                                {isEditingThis ? (
                                  <input
                                    type="text"
                                    value={editingRowValues[col.name] ?? ''}
                                    onChange={(e) =>
                                      setEditingRowValues({
                                        ...editingRowValues,
                                        [col.name]: e.target.value,
                                      })
                                    }
                                    className="w-full min-w-[110px] px-2 py-1 bg-white border border-amber-300 rounded text-xs"
                                  />
                                ) : row[col.name] === null || row[col.name] === undefined ? (
                                  <span className="text-slate-300 italic">boş</span>
                                ) : (
                                  String(row[col.name])
                                )}
                              </td>
                            ))}
                            <td className="px-3 py-2 text-right whitespace-nowrap space-x-1.5">
                              {isEditingThis ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={rowSaving}
                                    onClick={handleSaveEditRow}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                                  >
                                    <Check size={12} /> Kaydet
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingRowId(null)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-200 text-slate-700 font-semibold"
                                  >
                                    İptal
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditRow(row)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold"
                                  >
                                    <Edit3 size={11} /> Düzenle
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteRow(row._row_id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-[#C8102E] border border-red-200 font-semibold"
                                  >
                                    <Trash2 size={11} /> Sil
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
              )}
            </div>
          </div>
        </div>
      )}

      {/* ŞEMA ÖNİZLEME MODALI */}
      {schemaPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[85vh] flex flex-col">
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex items-center justify-between border-b-2 border-[#F37021]">
              <div>
                <h3 className="font-bold text-base">{schemaPreview.name} — Veri Şeması</h3>
                <p className="text-[11px] text-sky-200">
                  Sorgulanabilir tablolar ve otomatik algılanan sütun veri tipleri
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSchemaPreview(null)}
                className="text-white/80 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {schemaPreview.tables.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Bu kaynakta sorgulanabilir tablo bulunamadı.
                </p>
              ) : (
                schemaPreview.tables.map((tbl) => (
                  <div
                    key={tbl.full_name}
                    className="border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                      <span className="font-mono font-bold text-xs text-[#0B2E59]">
                        {tbl.full_name}
                      </span>
                      <span className="text-[11px] text-slate-500 font-semibold">
                        {tbl.columns.length} Sütun
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {tbl.columns.map((col) => (
                        <div
                          key={col.name}
                          className="px-4 py-2 flex items-center justify-between text-xs"
                        >
                          <span className="font-mono text-slate-800">{col.name}</span>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-slate-400">{col.raw_type}</span>
                            <span className="px-2 py-0.5 rounded bg-sky-50 text-[#0066B2] border border-sky-200 text-[11px] font-semibold">
                              {TYPE_LABELS_TR[col.normalized_type] || col.normalized_type}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}