import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BarChart3,
  Calculator,
  Calendar,
  Filter,
  Hash,
  Layers,
  Link2,
  Palette,
  Plus,
  SlidersHorizontal,
  Star,
  Target,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import FilterEditor from './FilterEditor';
import {
  AGG_OPTIONS,
  CHART_TYPES,
  DATE_GRANULARITY_OPTIONS,
  LIMIT_OPTIONS,
  MAX_CALCULATED_METRICS,
  MAX_EXTRA_METRICS,
  MAX_JOINS,
  describeCalculatedMetric,
  formatColRefLabel,
  formatIdentifier,
  getTableDisplayName,
} from './constants';

export default function ConfigPanel({
  mode,
  onSwitchToAdvanced,
  activeTab,
  onTabChange,
  // Veri & Grafik
  chartType,
  onSelectChartType,
  allColumns,
  tables,
  currentTable,
  selectedDsId,
  metricCol,
  onSelectMetricCol,
  aggregation,
  onAggregationChange,
  showIdWarning,
  primaryCalcMetric,
  dimensionCol,
  onSelectDimensionCol,
  isDateDimension,
  dateGranularity,
  onChangeDateGranularity,
  // Çoklu ölçü & Seri & Tarih
  supportsMultiSeries,
  extraMetrics,
  onExtraMetricAggChange,
  onRemoveExtraMetric,
  onAddNextAvailableMetric,
  seriesCol,
  onSelectSeriesCol,
  stacked,
  onChangeStacked,
  hasMultiBarSeries,
  dateCol,
  onSelectDateCol,
  // Sıralama & Limit & KPI
  sortBy,
  sortDir,
  onChangeSort,
  rowLimit,
  onChangeRowLimit,
  kpiTarget,
  onChangeKpiTarget,
  kpiUnit,
  onChangeKpiUnit,
  kpiDirection,
  onChangeKpiDirection,
  kpiComparePeriod,
  onChangeKpiComparePeriod,
  // Filtreler
  filters,
  distinctCache,
  getColumnMetaByRef,
  ensureDistinctValues,
  onAddFilter,
  onUpdateFilter,
  onUpdateFilterPatch,
  onRemoveFilter,
  // JOIN & Hesaplanmış Metrikler
  joins,
  joinCandidateTables,
  onOpenJoinWizard,
  onRemoveJoin,
  calculatedMetrics,
  onOpenCalcModal,
  onToggleCalcPrimary,
  onRemoveCalcMetric,
  // Drag-Drop
  isDragging,
  draggingType,
  activeDropZone,
  setActiveDropZone,
  onDropOnZone,
}) {
  const tabs = [
    { id: 'data', label: 'Veri', icon: BarChart3 },
    {
      id: 'filters',
      label: 'Filtreler',
      icon: Filter,
      badge: filters.length || null,
    },
    { id: 'appearance', label: 'Görünüm', icon: Palette },
    ...(mode === 'advanced'
      ? [
          {
            id: 'advanced',
            label: 'Gelişmiş',
            icon: SlidersHorizontal,
            badge:
              joins.length + calculatedMetrics.length + extraMetrics.length ||
              null,
          },
        ]
      : []),
  ];

  const effectiveTab =
    mode === 'simple' && activeTab === 'advanced' ? 'data' : activeTab;

  const dateColumns = allColumns.filter((c) => c.normalized_type === 'date');

  return (
    <aside className="lg:col-span-4 xl:col-span-4 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col lg:sticky lg:top-[84px] lg:max-h-[calc(100vh-6.25rem)]">
      {/* Sekme Başlıkları */}
      <div
        role="tablist"
        aria-label="Rapor yapılandırma sekmeleri"
        className="grid border-b border-slate-200 bg-slate-50"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
      >
        {tabs.map((tab) => {
          const TabIcon = tab.icon;
          const active = effectiveTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(tab.id)}
              className={`px-2 py-2.5 text-[11px] font-bold flex items-center justify-center gap-1 border-b-2 transition ${
                active
                  ? 'bg-white text-[#0B2E59] border-b-[#F37021]'
                  : 'text-slate-500 border-b-transparent hover:text-[#0B2E59] hover:bg-slate-100/70'
              }`}
            >
              <TabIcon size={13} className={active ? 'text-[#F37021]' : ''} />
              <span className="truncate">{tab.label}</span>
              {tab.badge ? (
                <span className="px-1.5 py-0.2 rounded-full bg-[#0B2E59] text-white text-[9px]">
                  {tab.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Sekme İçeriği */}
      <div className="p-4 overflow-y-auto space-y-4 flex-1">
        {/* ================= 1. VERİ SEKMESİ ================= */}
        {effectiveTab === 'data' && (
          <div className="space-y-4">
            {/* Basit Modda Hızlı Grafik Türü Seçici */}
            {mode === 'simple' && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                  1. Grafik Türü
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {CHART_TYPES.map((v) => {
                    const IconComp = v.icon;
                    const active = chartType === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onSelectChartType(v.id)}
                        className={`px-2 py-2 rounded-lg text-[11px] font-semibold border flex items-center justify-center gap-1.5 transition ${
                          active
                            ? 'bg-[#0B2E59] text-white border-[#0B2E59] shadow-xs'
                            : 'bg-[#F8FAFC] text-slate-600 border-slate-200 hover:border-[#0066B2] hover:text-[#0B2E59]'
                        }`}
                      >
                        <IconComp
                          size={13}
                          className={active ? 'text-[#FFB380]' : ''}
                        />
                        <span>{v.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Değer / Ölçü (Y) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setActiveDropZone('metric');
              }}
              onDragLeave={() =>
                activeDropZone === 'metric' && setActiveDropZone(null)
              }
              onDrop={(e) => onDropOnZone(e, 'metric')}
              className={`p-3 rounded-xl border-2 transition space-y-2 ${
                activeDropZone === 'metric'
                  ? 'border-[#F37021] bg-orange-50/70'
                  : isDragging && draggingType === 'number'
                  ? 'border-dashed border-emerald-400 bg-emerald-50/40'
                  : 'border-slate-200 bg-[#F8FAFC]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-800 flex items-center gap-1">
                  <Hash size={12} />{' '}
                  {mode === 'simple' ? '2. Gösterilecek Değer (Y)' : 'Ana Ölçü (Y)'}
                </span>
                <span className="text-[10px] text-slate-400">Seç veya sürükle</span>
              </div>

              {primaryCalcMetric ? (
                <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#F37021] text-white text-xs font-bold">
                  <span className="flex items-center gap-1.5 truncate">
                    <Calculator size={13} className="shrink-0" />
                    <span className="truncate">{primaryCalcMetric.label}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = calculatedMetrics.findIndex(
                        (c) => c.use_as_primary
                      );
                      if (idx >= 0) onToggleCalcPrimary(idx);
                    }}
                    className="text-[10px] underline shrink-0"
                  >
                    Standart ölçüye dön
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <select
                    value={metricCol}
                    onChange={(e) => onSelectMetricCol(e.target.value)}
                    aria-label="Gösterilecek değer sütunu"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-[#0B2E59]"
                  >
                    <option value="">Alan seçiniz...</option>
                    {allColumns.map((c) => (
                      <option key={c.ref} value={c.ref}>
                        {c.displayLabel}
                      </option>
                    ))}
                  </select>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Hesaplama Yöntemi
                    </label>
                    <div className="grid grid-cols-3 gap-1">
                      {AGG_OPTIONS.map((a) => (
                        <button
                          key={a.value}
                          type="button"
                          onClick={() => onAggregationChange(a.value)}
                          className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition ${
                            aggregation === a.value
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-400'
                          }`}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {showIdWarning && (
                <p className="text-[11px] text-amber-700 font-medium">
                  Kimlik/No alanı için <strong>Kayıt Sayısı</strong> önerilir.
                </p>
              )}
            </div>

            {/* Kategori / Kırılım (X) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setActiveDropZone('dimension');
              }}
              onDragLeave={() =>
                activeDropZone === 'dimension' && setActiveDropZone(null)
              }
              onDrop={(e) => onDropOnZone(e, 'dimension')}
              className={`p-3 rounded-xl border-2 transition space-y-2 ${
                chartType === 'kpi'
                  ? 'border-slate-200 bg-slate-50 opacity-60'
                  : activeDropZone === 'dimension'
                  ? 'border-[#F37021] bg-orange-50/70'
                  : isDragging && draggingType !== 'number'
                  ? 'border-dashed border-[#0066B2] bg-sky-50/50'
                  : 'border-slate-200 bg-[#F8FAFC]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#0066B2] flex items-center gap-1">
                  <Type size={12} />{' '}
                  {mode === 'simple'
                    ? '3. Kategori / Kırılım (X)'
                    : 'Kategori / Kırılım (X)'}
                </span>
                {dimensionCol && chartType !== 'kpi' && (
                  <button
                    type="button"
                    onClick={() => onSelectDimensionCol('')}
                    className="text-[10px] font-semibold text-slate-400 hover:text-[#C8102E]"
                  >
                    Temizle
                  </button>
                )}
              </div>

              {chartType === 'kpi' ? (
                <p className="text-[11px] text-slate-500">
                  KPI kartı tek bir özet gösterge sunduğu için kategori kırılımı kullanmaz.
                </p>
              ) : (
                <>
                  <select
                    value={dimensionCol}
                    onChange={(e) => onSelectDimensionCol(e.target.value)}
                    aria-label="Kategori sütunu"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-[#0B2E59]"
                  >
                    <option value="">Kırılım yok (Tek özet)</option>
                    {allColumns.map((c) => (
                      <option key={c.ref} value={c.ref}>
                        {c.displayLabel}
                      </option>
                    ))}
                  </select>

                  {isDateDimension && (
                    <div className="space-y-1 pt-1">
                      <span className="text-[10px] font-semibold text-purple-800 flex items-center gap-1">
                        <Calendar size={10} /> Tarih Gruplama
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {DATE_GRANULARITY_OPTIONS.map((opt) => (
                          <button
                            key={opt.value || 'raw'}
                            type="button"
                            onClick={() => onChangeDateGranularity(opt.value)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border transition ${
                              dateGranularity === opt.value
                                ? 'bg-[#F37021] text-white border-[#F37021]'
                                : 'bg-white text-slate-600 border-slate-200 hover:border-[#0066B2]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Basit Moddan Gelişmiş Moda Geçiş İpucu */}
            {mode === 'simple' && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div className="text-[11px] text-slate-600">
                  Tablo birleştirme (JOIN), oran formülü veya çoklu seri mi gerekiyor?
                </div>
                <button
                  type="button"
                  onClick={onSwitchToAdvanced}
                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-[#0B2E59] text-[#0B2E59] hover:text-white border border-slate-300 text-[11px] font-bold shrink-0 transition"
                >
                  Gelişmiş Mod
                </button>
              </div>
            )}
          </div>
        )}

        {/* ================= 2. FİLTRELER SEKMESİ ================= */}
        {effectiveTab === 'filters' && (
          <FilterEditor
            filters={filters}
            allColumns={allColumns}
            currentTable={currentTable}
            selectedDsId={selectedDsId}
            distinctCache={distinctCache}
            getColumnMetaByRef={getColumnMetaByRef}
            ensureDistinctValues={ensureDistinctValues}
            onAddFilter={onAddFilter}
            onUpdateFilter={onUpdateFilter}
            onUpdateFilterPatch={onUpdateFilterPatch}
            onRemoveFilter={onRemoveFilter}
            isDragging={isDragging}
            activeDropZone={activeDropZone}
            onDragOver={(e) => {
              e.preventDefault();
              setActiveDropZone('filter');
            }}
            onDragLeave={() =>
              activeDropZone === 'filter' && setActiveDropZone(null)
            }
            onDrop={(e) => onDropOnZone(e, 'filter')}
          />
        )}

        {/* ================= 3. GÖRÜNÜM SEKMESİ ================= */}
        {effectiveTab === 'appearance' && (
          <div className="space-y-4">
            {/* Grafik Türü */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                Görselleştirme Türü
              </label>
              <div className="grid grid-cols-2 gap-2">
                {CHART_TYPES.map((v) => {
                  const IconComp = v.icon;
                  const active = chartType === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onSelectChartType(v.id)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-2 transition ${
                        active
                          ? 'bg-[#0B2E59] text-white border-[#0B2E59] border-b-2 border-b-[#F37021] shadow-xs'
                          : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:border-[#0066B2]'
                      }`}
                    >
                      <IconComp
                        size={14}
                        className={active ? 'text-[#FFB380]' : 'text-[#0066B2]'}
                      />
                      <span>{v.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Çubuk Grafik Yerleşimi */}
            {hasMultiBarSeries && (
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                  Çoklu Seri Yerleşimi
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeStacked(false)}
                    className={`py-2 rounded-lg text-xs font-semibold border transition ${
                      !stacked
                        ? 'bg-[#0B2E59] text-white border-[#0B2E59]'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    Yan Yana
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeStacked(true)}
                    className={`py-2 rounded-lg text-xs font-semibold border transition ${
                      stacked
                        ? 'bg-[#F37021] text-white border-[#F37021]'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    Yığılmış
                  </button>
                </div>
              </div>
            )}

            {/* Sıralama ve Kayıt Sınırı */}
            {chartType !== 'kpi' && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                    Sıralama
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => onChangeSort('metric', 'DESC')}
                      className={`py-1.5 px-2 rounded-lg border font-semibold flex items-center justify-center gap-1 transition ${
                        sortBy === 'metric' && sortDir === 'DESC'
                          ? 'bg-[#0B2E59] text-white border-[#0B2E59]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-[#0066B2]'
                      }`}
                    >
                      <ArrowDownWideNarrow size={12} /> Azalan
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeSort('metric', 'ASC')}
                      className={`py-1.5 px-2 rounded-lg border font-semibold flex items-center justify-center gap-1 transition ${
                        sortBy === 'metric' && sortDir === 'ASC'
                          ? 'bg-[#0B2E59] text-white border-[#0B2E59]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-[#0066B2]'
                      }`}
                    >
                      <ArrowUpNarrowWide size={12} /> Artan
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeSort('dimension', 'ASC')}
                      className={`py-1.5 px-2 rounded-lg border font-semibold transition ${
                        sortBy === 'dimension'
                          ? 'bg-[#0B2E59] text-white border-[#0B2E59]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-[#0066B2]'
                      }`}
                    >
                      A-Z / Tarih
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                    Gösterilecek Kayıt Sayısı (Top-N)
                  </label>
                  <select
                    value={rowLimit}
                    onChange={(e) => onChangeRowLimit(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                  >
                    {LIMIT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* KPI Hedef & Kıyaslama Ayarları */}
            {chartType === 'kpi' && (
              <div className="space-y-3 pt-2 border-t border-slate-100 bg-sky-50/60 p-3 rounded-xl border">
                <div className="text-xs font-bold text-[#0B2E59] flex items-center gap-1.5">
                  <Target size={14} className="text-[#F37021]" />
                  <span>KPI Hedef ve Performans Ayarları</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Hedef Değer
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder="Örn: 10000"
                      value={kpiTarget}
                      onChange={(e) => onChangeKpiTarget(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Birim
                    </label>
                    <input
                      type="text"
                      placeholder="₺, %, Adet"
                      value={kpiUnit}
                      onChange={(e) => onChangeKpiUnit(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Performans Yönü
                  </label>
                  <select
                    value={kpiDirection}
                    onChange={(e) => onChangeKpiDirection(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="higher_is_better">Artış Olumlu</option>
                    <option value="lower_is_better">Azalış Olumlu</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#0B2E59]">
                  <input
                    type="checkbox"
                    checked={kpiComparePeriod}
                    onChange={(e) => onChangeKpiComparePeriod(e.target.checked)}
                    className="rounded border-slate-300 text-[#0B2E59]"
                  />
                  <span>Önceki dönemle kıyasla</span>
                </label>
              </div>
            )}
          </div>
        )}

        {/* ================= 4. GELİŞMİŞ SEKMESİ ================= */}
        {effectiveTab === 'advanced' && mode === 'advanced' && (
          <div className="space-y-4">
            {/* A) Tablo Birleştirme (JOIN) */}
            <div className="p-3 rounded-xl bg-violet-50/50 border border-violet-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-violet-900 flex items-center gap-1.5">
                  <Link2 size={14} className="text-violet-600" />
                  Tablo Birleştirme ({joins.length}/{MAX_JOINS})
                </span>
                {joinCandidateTables.length > 0 && (
                  <button
                    type="button"
                    onClick={onOpenJoinWizard}
                    className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold flex items-center gap-1 transition"
                  >
                    <Plus size={11} /> Sihirbazı Aç
                  </button>
                )}
              </div>

              {joinCandidateTables.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Bu veri kaynağında birleştirilebilecek ikinci bir tablo bulunmuyor.
                </p>
              ) : joins.length === 0 ? (
                <p className="text-[11px] text-violet-900/80">
                  Farklı tablolardaki sütunları ortak anahtar üzerinden bu rapora
                  bağlamak için JOIN sihirbazını kullanın.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {joins.map((j, idx) => {
                    const rightTbl = tables.find(
                      (t) =>
                        t.schema_name === j.schema_name &&
                        t.table_name === j.table_name
                    );
                    return (
                      <div
                        key={`adv-join-${idx}`}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-violet-200 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#0B2E59] truncate">
                            j{idx + 1}:{' '}
                            {rightTbl ? getTableDisplayName(rightTbl) : j.table_name}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {j.join_type} • {formatColRefLabel(j.left_column)} ={' '}
                            {formatIdentifier(j.right_column)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveJoin(idx)}
                          className="text-slate-400 hover:text-[#C8102E] p-1"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* B) Hesaplanmış Metrikler */}
            <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                  <Calculator size={14} className="text-[#F37021]" />
                  Hesaplanmış Metrikler ({calculatedMetrics.length}/
                  {MAX_CALCULATED_METRICS})
                </span>
                {calculatedMetrics.length < MAX_CALCULATED_METRICS && (
                  <button
                    type="button"
                    onClick={onOpenCalcModal}
                    className="px-2.5 py-1 rounded-lg bg-[#F37021] hover:bg-[#d95f16] text-white text-[11px] font-bold flex items-center gap-1 transition"
                  >
                    <Plus size={11} /> Formül Ekle
                  </button>
                )}
              </div>

              {calculatedMetrics.length === 0 ? (
                <p className="text-[11px] text-amber-900/80">
                  Bütçe gerçekleşme oranı (%), birim maliyet veya fark gibi özel
                  formüller ekleyin.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {calculatedMetrics.map((cm, idx) => {
                    const desc = describeCalculatedMetric(cm);
                    return (
                      <div
                        key={`adv-calc-${idx}`}
                        className="p-2 rounded-lg bg-white border border-amber-200 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-bold text-[#0B2E59] truncate">
                            {cm.label}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onToggleCalcPrimary(idx)}
                              title={
                                cm.use_as_primary
                                  ? 'Ana ölçü olarak aktif'
                                  : 'Ana ölçü yap'
                              }
                              className={`p-1 rounded ${
                                cm.use_as_primary
                                  ? 'text-[#F37021] bg-amber-50'
                                  : 'text-slate-400 hover:text-[#F37021]'
                              }`}
                            >
                              <Star
                                size={12}
                                fill={cm.use_as_primary ? 'currentColor' : 'none'}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveCalcMetric(idx)}
                              className="p-1 text-slate-400 hover:text-[#C8102E]"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">
                          {desc.formula}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* C) Çoklu Karşılaştırma Ölçüleri (Y2+) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setActiveDropZone('extra_metric');
              }}
              onDragLeave={() =>
                activeDropZone === 'extra_metric' && setActiveDropZone(null)
              }
              onDrop={(e) => onDropOnZone(e, 'extra_metric')}
              className={`p-3 rounded-xl border-2 transition space-y-2 ${
                activeDropZone === 'extra_metric'
                  ? 'border-[#F37021] bg-orange-50/70'
                  : 'border-slate-200 bg-[#F8FAFC]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-teal-800">
                  Karşılaştırma Ölçüleri ({extraMetrics.length}/{MAX_EXTRA_METRICS})
                </span>
                {supportsMultiSeries &&
                  !seriesCol &&
                  extraMetrics.length < MAX_EXTRA_METRICS && (
                    <button
                      type="button"
                      onClick={onAddNextAvailableMetric}
                      className="text-[11px] font-bold text-teal-700 hover:text-[#F37021] flex items-center gap-0.5"
                    >
                      <Plus size={12} /> Ölçü Ekle
                    </button>
                  )}
              </div>

              {!supportsMultiSeries ? (
                <p className="text-[11px] text-slate-500">
                  Çoklu ölçü karşılaştırması Çubuk, Çizgi ve Tablo grafiklerinde
                  kullanılabilir.
                </p>
              ) : seriesCol ? (
                <p className="text-[11px] text-slate-500">
                  Aktif Seri (S) kırılımı olduğu için ek ölçü eklemek seri kırılımını
                  kaldırır.
                </p>
              ) : extraMetrics.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Aynı grafikte birden fazla sayısal alanı kıyaslamak için sütun
                  ekleyin (örn. Ayrılan vs Harcanan).
                </p>
              ) : (
                <div className="space-y-1.5">
                  {extraMetrics.map((em, idx) => (
                    <div
                      key={`${em.column}-${idx}`}
                      className="flex items-center gap-1.5 bg-teal-600 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                    >
                      <select
                        value={em.aggregation}
                        onChange={(e) =>
                          onExtraMetricAggChange(idx, e.target.value)
                        }
                        className="bg-teal-700 text-white text-[10px] font-bold rounded px-1.5 py-0.5 border border-teal-500 outline-none"
                      >
                        {AGG_OPTIONS.map((a) => (
                          <option
                            key={a.value}
                            value={a.value}
                            className="text-slate-900 bg-white"
                          >
                            {a.short}
                          </option>
                        ))}
                      </select>
                      <span className="truncate flex-1">
                        {formatColRefLabel(em.column)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveExtraMetric(idx)}
                        className="text-teal-100 hover:text-white"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* D) Seri / Renk Kırılımı (S) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setActiveDropZone('series');
              }}
              onDragLeave={() =>
                activeDropZone === 'series' && setActiveDropZone(null)
              }
              onDrop={(e) => onDropOnZone(e, 'series')}
              className={`p-3 rounded-xl border-2 transition space-y-2 ${
                !supportsMultiSeries
                  ? 'border-slate-200 bg-slate-50 opacity-60'
                  : activeDropZone === 'series'
                  ? 'border-[#F37021] bg-orange-50/70'
                  : 'border-slate-200 bg-[#F8FAFC]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-indigo-800 flex items-center gap-1">
                  <Layers size={12} /> Seri / Renk Kırılımı (S)
                </span>
                {seriesCol && (
                  <button
                    type="button"
                    onClick={() => onSelectSeriesCol('')}
                    className="text-[10px] font-semibold text-slate-400 hover:text-[#C8102E]"
                  >
                    Temizle
                  </button>
                )}
              </div>

              <select
                value={seriesCol}
                disabled={!supportsMultiSeries}
                onChange={(e) => onSelectSeriesCol(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-[#0B2E59] disabled:opacity-50"
              >
                <option value="">Seri kırılımı yok</option>
                {allColumns
                  .filter((c) => c.ref !== dimensionCol)
                  .map((c) => (
                    <option key={c.ref} value={c.ref}>
                      {c.displayLabel}
                    </option>
                  ))}
              </select>
            </div>

            {/* E) Panel Tarih Ekseni (T) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setActiveDropZone('date');
              }}
              onDragLeave={() =>
                activeDropZone === 'date' && setActiveDropZone(null)
              }
              onDrop={(e) => onDropOnZone(e, 'date')}
              className={`p-3 rounded-xl border-2 transition space-y-2 ${
                activeDropZone === 'date'
                  ? 'border-[#F37021] bg-orange-50/70'
                  : 'border-slate-200 bg-[#F8FAFC]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-purple-800 flex items-center gap-1">
                  <Calendar size={12} /> Panel Tarih Ekseni (T)
                </span>
                {dateCol && (
                  <button
                    type="button"
                    onClick={() => onSelectDateCol('')}
                    className="text-[10px] font-semibold text-slate-400 hover:text-[#C8102E]"
                  >
                    Temizle
                  </button>
                )}
              </div>

              <select
                value={dateCol}
                onChange={(e) => onSelectDateCol(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-[#0B2E59]"
              >
                <option value="">Tarih ekseni bağlı değil</option>
                {dateColumns.map((c) => (
                  <option key={c.ref} value={c.ref}>
                    {c.displayLabel}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-slate-500">
                Dashboard&apos;daki genel tarih aralığı filtresinin bu rapora uygulanmasını
                sağlar.
              </p>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}