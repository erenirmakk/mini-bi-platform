import {
  BarChart3,
  Calendar,
  Hash,
  LineChart,
  MapPin,
  PieChart,
  Table2,
  ToggleLeft,
  Type,
} from 'lucide-react';

export const CHART_TYPES = [
  { id: 'bar', label: 'Çubuk', icon: BarChart3 },
  { id: 'line', label: 'Çizgi', icon: LineChart },
  { id: 'pie', label: 'Pasta', icon: PieChart },
  { id: 'samsun_map', label: 'Harita', icon: MapPin },
  { id: 'table', label: 'Tablo', icon: Table2 },
  { id: 'kpi', label: 'Gösterge', icon: Hash },
];

export const CHART_LABELS = {
  bar: 'Çubuk Grafik',
  line: 'Çizgi Grafik',
  pie: 'Pasta Grafik',
  samsun_map: 'Samsun İlçe Haritası',
  table: 'Veri Tablosu',
  kpi: 'Gösterge Kartı',
};

export const AGG_OPTIONS = [
  { value: 'SUM', label: 'Toplam', short: 'TOPLAM', natural: 'toplam' },
  { value: 'COUNT', label: 'Kayıt Sayısı', short: 'SAYIM', natural: 'kayıt sayısı' },
  { value: 'AVG', label: 'Ortalama', short: 'ORT', natural: 'ortalama' },
  { value: 'MIN', label: 'En Düşük', short: 'MİN', natural: 'en düşük' },
  { value: 'MAX', label: 'En Yüksek', short: 'MAKS', natural: 'en yüksek' },
];

export const JOIN_TYPE_OPTIONS = [
  {
    value: 'LEFT',
    label: 'Ana tablodaki tüm kayıtları koru',
    shortLabel: 'Ana Tabloyu Koru',
    description:
      'Ana tablodaki tüm kayıtlar korunur; bağlanan tabloda karşılığı olmayan kayıtlar boş kalır. Çoğu rapor için önerilir.',
  },
  {
    value: 'INNER',
    label: 'Yalnızca eşleşen kayıtları getir',
    shortLabel: 'Sadece Eşleşenler',
    description:
      'Yalnızca her iki tabloda da ortak değeri bulunan kayıtlar rapora dahil edilir; eşleşmeyenler dışlanır.',
  },
  {
    value: 'RIGHT',
    label: 'Bağlanan tablodaki tüm kayıtları koru',
    shortLabel: 'Bağlanan Tabloyu Koru',
    description:
      'Bağlanan tablodaki tüm kayıtlar korunur; ana tabloda karşılığı olmayanlar boş görünür.',
  },
];

export const CALC_OPERATOR_OPTIONS = [
  { value: 'ratio_pct', label: 'Oran (%) — (A / B) × 100', symbol: '% /' },
  { value: 'div', label: 'Bölüm (A / B)', symbol: '÷' },
  { value: 'sub', label: 'Fark (A - B)', symbol: '−' },
  { value: 'add', label: 'Toplam (A + B)', symbol: '+' },
  { value: 'mul', label: 'Çarpım (A × B)', symbol: '×' },
];

export const LIMIT_OPTIONS = [
  { value: 10, label: 'İlk 10' },
  { value: 20, label: 'İlk 20' },
  { value: 50, label: 'İlk 50' },
  { value: 100, label: 'İlk 100' },
];

export const DATE_GRANULARITY_OPTIONS = [
  { value: '', label: 'Gruplama Yok', titleLabel: '' },
  { value: 'day', label: 'Gün', titleLabel: 'Günlük' },
  { value: 'week', label: 'Hafta', titleLabel: 'Haftalık' },
  { value: 'month', label: 'Ay', titleLabel: 'Aylık' },
  { value: 'quarter', label: 'Çeyrek', titleLabel: 'Çeyreklik' },
  { value: 'year', label: 'Yıl', titleLabel: 'Yıllık' },
];

export const FILTER_OPERATOR_OPTIONS = [
  { value: 'eq', label: 'Eşittir (=)', symbol: '=', types: ['text', 'number', 'date', 'boolean'] },
  { value: 'neq', label: 'Eşit değildir (≠)', symbol: '≠', types: ['text', 'number', 'date', 'boolean'] },
  { value: 'gt', label: 'Büyüktür (>)', symbol: '>', types: ['number', 'date'] },
  { value: 'gte', label: 'Büyük veya eşit (≥)', symbol: '≥', types: ['number', 'date'] },
  { value: 'lt', label: 'Küçüktür (<)', symbol: '<', types: ['number', 'date'] },
  { value: 'lte', label: 'Küçük veya eşit (≤)', symbol: '≤', types: ['number', 'date'] },
  { value: 'between', label: 'Aralık (Başlangıç – Bitiş)', symbol: '↔', types: ['number', 'date'] },
];

export const ROLE_LEGEND = [
  { code: 'Y', name: 'Ölçü', cls: 'bg-emerald-100 text-emerald-800' },
  { code: 'X', name: 'Kategori', cls: 'bg-sky-100 text-[#0066B2]' },
  { code: 'S', name: 'Seri', cls: 'bg-indigo-100 text-indigo-800' },
  { code: 'F', name: 'Filtre', cls: 'bg-orange-100 text-[#C2410C]' },
  { code: 'T', name: 'Tarih Ekseni', cls: 'bg-purple-100 text-purple-800' },
];

export const MAX_EXTRA_METRICS = 4;
export const MAX_JOINS = 3;
export const MAX_CALCULATED_METRICS = 4;

export const PUBLISH_STATUS_META = {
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

export const TURKISH_WORD_MAP = {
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

export const TYPE_META = {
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

export const isIdColumn = (name) => {
  const clean = String(name || '').includes('.')
    ? String(name).split('.').pop()
    : String(name || '');
  return /(^id$|_id$|^no$|_no$)/i.test(clean);
};

export const isDistrictColumn = (name) => /(ilce|district)/i.test(name || '');

export const isTimeLikeColumn = (col) =>
  col?.normalized_type === 'date' ||
  /(tarih|donem|ay|yil|date|month|year|period)/i.test(col?.name || '');

export const formatIdentifier = (raw) => {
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

export const formatColRefLabel = (ref) => {
  if (!ref) return '';
  if (String(ref).includes('.')) {
    const [alias, col] = String(ref).split('.');
    const aliasLabel = alias.replace(/^j(\d+)$/, '#$1');
    return `${formatIdentifier(col)} (${aliasLabel})`;
  }
  return formatIdentifier(ref);
};

export const getTableDisplayName = (tbl) => {
  if (!tbl) return '';
  if (tbl.display_name && tbl.display_name !== tbl.table_name) {
    return tbl.display_name;
  }
  return formatIdentifier(tbl.table_name);
};

const formatDateShortTr = (val) => {
  if (!val || typeof val !== 'string') return String(val ?? '');
  const match = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return val;
  return `${match[3]}.${match[2]}.${match[1]}`;
};

const formatFilterValue = (val, colType) => {
  if (val === '' || val === null || val === undefined) return '…';
  if (colType === 'boolean') {
    const lower = String(val).toLowerCase();
    if (lower === 'true' || lower === '1') return 'Evet';
    if (lower === 'false' || lower === '0') return 'Hayır';
  }
  if (colType === 'date') {
    return formatDateShortTr(String(val));
  }
  if (colType === 'number' && !Number.isNaN(Number(val))) {
    return Number(val).toLocaleString('tr-TR');
  }
  return String(val);
};

export const formatFilterSummary = (filter, colType = 'text') => {
  const colLabel = formatColRefLabel(filter.column);
  const opMeta = FILTER_OPERATOR_OPTIONS.find((o) => o.value === filter.operator);
  const startText = formatFilterValue(filter.value, colType);

  if (filter.operator === 'between') {
    const endText = formatFilterValue(filter.value_end, colType);
    return `${colLabel}: ${startText} – ${endText}`;
  }
  const symbol = opMeta?.symbol || '=';
  return `${colLabel} ${symbol} ${startText}`;
};

export const describeCalculatedMetric = (spec) => {
  const leftAggMeta = AGG_OPTIONS.find((a) => a.value === spec.left_agg) || AGG_OPTIONS[0];
  const rightAggMeta = AGG_OPTIONS.find((a) => a.value === spec.right_agg) || AGG_OPTIONS[0];
  const leftName = spec.left_column ? formatColRefLabel(spec.left_column) : '1. Alan';
  const rightIsConst = spec.right_type === 'constant';
  const rightName = rightIsConst
    ? spec.right_constant !== '' && spec.right_constant !== null && spec.right_constant !== undefined
      ? String(spec.right_constant)
      : 'Sabit'
    : spec.right_column
    ? formatColRefLabel(spec.right_column)
    : '2. Alan';

  const leftExpr = `${leftAggMeta.short}(${leftName})`;
  const rightExpr = rightIsConst ? rightName : `${rightAggMeta.short}(${rightName})`;
  const leftNatural = `${leftName} (${leftAggMeta.natural})`;
  const rightNatural = rightIsConst ? rightName : `${rightName} (${rightAggMeta.natural})`;

  switch (spec.operator) {
    case 'ratio_pct':
      return {
        formula: `(${leftExpr} ÷ ${rightExpr}) × 100`,
        natural: `${leftNatural} değerinin ${rightNatural} değerine yüzde (%) oranını hesaplar.`,
        hasDivision: true,
      };
    case 'div':
      return {
        formula: `${leftExpr} ÷ ${rightExpr}`,
        natural: `${leftNatural} değerini ${rightNatural} değerine böler.`,
        hasDivision: true,
      };
    case 'sub':
      return {
        formula: `${leftExpr} − ${rightExpr}`,
        natural: `${leftNatural} ile ${rightNatural} arasındaki farkı hesaplar.`,
        hasDivision: false,
      };
    case 'add':
      return {
        formula: `${leftExpr} + ${rightExpr}`,
        natural: `${leftNatural} ile ${rightNatural} değerlerini toplar.`,
        hasDivision: false,
      };
    case 'mul':
      return {
        formula: `${leftExpr} × ${rightExpr}`,
        natural: `${leftNatural} ile ${rightNatural} değerlerini çarpar.`,
        hasDivision: false,
      };
    default:
      return {
        formula: `${leftExpr} / ${rightExpr}`,
        natural: `${leftNatural} ve ${rightNatural} üzerinde özel hesaplama yapar.`,
        hasDivision: false,
      };
  }
};