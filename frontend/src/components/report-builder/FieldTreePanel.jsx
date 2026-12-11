import { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Filter,
  GripVertical,
  Hash,
  HelpCircle,
  Layers,
  Link2,
  Plus,
  Search,
  Type,
  X,
} from 'lucide-react';
import {
  ROLE_LEGEND,
  TYPE_META,
  formatIdentifier,
  getTableDisplayName,
  isIdColumn,
} from './constants';

export default function FieldTreePanel({
  datasources,
  selectedDsId,
  onSelectDsId,
  getDepartmentName,
  tables,
  selectedTableKey,
  joinedTableAliasMap,
  expandedTables,
  onToggleTableExpand,
  onSwitchTable,
  fieldSearch,
  onFieldSearchChange,
  mode,
  chartType,
  supportsMultiSeries,
  getFieldRoles,
  onFieldDragStart,
  onFieldDragEnd,
  onAssignFieldToRole,
  onQuickAddField,
  collapsed = false,
  onToggleCollapse,
}) {
  const [openMenuKey, setOpenMenuKey] = useState(null);
  const [showLegend, setShowLegend] = useState(false);
  const panelRef = useRef(null);

  // Menü dışına tıklayınca veya Escape basınca kapat
  useEffect(() => {
    if (!openMenuKey) return undefined;

    const handleOutside = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        setOpenMenuKey(null);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpenMenuKey(null);
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuKey]);

  const buildMenuActions = (col) => {
    const isNumericMeasure =
      col.normalized_type === 'number' && !isIdColumn(col.name);
    const actions = [
      {
        role: 'metric',
        label: 'Ölçü (Y)',
        badge: 'Y',
        badgeCls: 'bg-emerald-100 text-emerald-800',
        icon: Hash,
        recommended: isNumericMeasure,
      },
      {
        role: 'dimension',
        label: 'Kategori (X)',
        badge: 'X',
        badgeCls: 'bg-sky-100 text-[#0066B2]',
        icon: Type,
        recommended: !isNumericMeasure && chartType !== 'kpi',
        disabled: chartType === 'kpi',
      },
      {
        role: 'filter',
        label: 'Filtre (F)',
        badge: 'F',
        badgeCls: 'bg-orange-100 text-[#C2410C]',
        icon: Filter,
        recommended: false,
      },
    ];

    if (mode === 'advanced') {
      if (supportsMultiSeries) {
        actions.push({
          role: 'extra_metric',
          label: 'Karşılaştırma Ölçüsü (Y+)',
          badge: 'Y+',
          badgeCls: 'bg-teal-100 text-teal-800',
          icon: Plus,
          recommended: false,
        });
        actions.push({
          role: 'series',
          label: 'Seri Kırılımı (S)',
          badge: 'S',
          badgeCls: 'bg-indigo-100 text-indigo-800',
          icon: Layers,
          recommended: false,
        });
      }
      if (col.normalized_type === 'date') {
        actions.push({
          role: 'date',
          label: 'Panel Tarih Ekseni (T)',
          badge: 'T',
          badgeCls: 'bg-purple-100 text-purple-800',
          icon: Calendar,
          recommended: false,
        });
      }
    }

    return actions;
  };

  const visibleLegendItems =
    mode === 'advanced'
      ? ROLE_LEGEND
      : ROLE_LEGEND.filter((item) => ['Y', 'X', 'F'].includes(item.code));

  // Daraltılmış ince dikey şerit
  if (collapsed) {
    return (
      <aside className="w-full lg:w-11 shrink-0 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex lg:flex-col items-center justify-between lg:justify-start gap-2 p-2 xl:sticky xl:top-24">
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Veri Alanları panelini genişlet"
          aria-label="Veri Alanları panelini genişlet"
          className="p-1.5 rounded-lg bg-sky-50 hover:bg-[#0B2E59] text-[#0066B2] hover:text-white border border-sky-200 transition"
        >
          <ChevronRight size={15} />
        </button>

        <div className="flex lg:flex-col items-center gap-2 py-1">
          <Database size={15} className="text-[#F37021]" />
          <span
            className="text-[11px] font-extrabold tracking-wider uppercase text-[#0B2E59] lg:[writing-mode:vertical-rl] lg:rotate-180 select-none"
          >
            Veri Alanları
          </span>
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-100 text-[#0B2E59]">
            {tables.length}
          </span>
        </div>
      </aside>
    );
  }

  return (
    <aside
      ref={panelRef}
      className="w-full lg:w-64 xl:w-72 shrink-0 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col xl:sticky xl:top-24 xl:max-h-[calc(100vh-7rem)]"
    >
      {/* Üst Kaynak Seçici ve Arama */}
      <div className="p-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B2E59] flex items-center gap-1.5">
            <Database size={14} className="text-[#F37021]" />
            <span>Veri Alanları</span>
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-100 text-[#0B2E59]">
              {tables.length} Tablo
            </span>
            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title="Paneli daralt (Grafik alanını büyüt)"
                aria-label="Veri Alanları panelini daralt"
                className="p-1 rounded-md text-slate-500 hover:text-[#0B2E59] hover:bg-slate-200/80 transition"
              >
                <ChevronLeft size={14} />
              </button>
            )}
          </div>
        </div>

        <select
          value={selectedDsId}
          onChange={(e) => onSelectDsId(e.target.value)}
          aria-label="Veri kaynağı seçin"
          className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-[#0B2E59] focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
        >
          {datasources.map((ds) => (
            <option key={ds.id} value={ds.id}>
              {ds.name} ({getDepartmentName(ds.department_id)})
            </option>
          ))}
        </select>

        <div className="relative">
          <Search
            size={13}
            className="absolute left-2.5 top-2.5 text-slate-400"
          />
          <input
            type="text"
            value={fieldSearch}
            onChange={(e) => onFieldSearchChange(e.target.value)}
            placeholder="Tablo veya sütun ara..."
            aria-label="Tablo veya sütun ara"
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
          />
          {fieldSearch && (
            <button
              type="button"
              onClick={() => onFieldSearchChange('')}
              aria-label="Aramayı temizle"
              className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Tablo ve Sütun Ağacı */}
      <div className="overflow-y-auto divide-y divide-slate-100 flex-1 max-h-[420px] xl:max-h-none">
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

            const isExpanded = q
              ? true
              : Boolean(expandedTables[tbl.full_name]);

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
                <button
                  type="button"
                  onClick={() => {
                    onToggleTableExpand(tbl.full_name);
                    if (!isSelectedTable && !joinAlias) {
                      onSwitchTable(tbl);
                    }
                  }}
                  className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 transition ${
                    isSelectedTable
                      ? 'bg-[#0B2E59]/5 border-l-3 border-l-[#F37021]'
                      : joinAlias
                      ? 'bg-violet-50/70 border-l-3 border-l-violet-500'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isExpanded ? (
                      <ChevronDown
                        size={14}
                        className="text-slate-400 shrink-0"
                      />
                    ) : (
                      <ChevronRight
                        size={14}
                        className="text-slate-400 shrink-0"
                      />
                    )}
                    {joinAlias ? (
                      <Link2 size={13} className="text-violet-600 shrink-0" />
                    ) : (
                      <Layers
                        size={13}
                        className={
                          isSelectedTable
                            ? 'text-[#F37021] shrink-0'
                            : 'text-[#0066B2] shrink-0'
                        }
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
                        Bağlı • #{joinAlias.replace(/^j/, '')}
                      </span>
                    )}
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-semibold">
                      {tbl.columns.length}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-2 pb-2.5 pt-1 space-y-1">
                    {(matchedCols.length > 0 ? matchedCols : tbl.columns).map(
                      (col) => {
                        const tMeta =
                          TYPE_META[col.normalized_type] || TYPE_META.text;
                        const TypeIcon = tMeta.icon;
                        const activeRoles = getFieldRoles(
                          tbl.full_name,
                          col.name
                        );
                        const itemKey = `${tbl.full_name}::${col.name}`;
                        const isMenuOpen = openMenuKey === itemKey;
                        const actions = buildMenuActions(col);

                        return (
                          <div key={col.name} className="relative">
                            <div
                              draggable
                              onDragStart={(e) =>
                                onFieldDragStart(e, tbl, col)
                              }
                              onDragEnd={onFieldDragEnd}
                              onDoubleClick={() => onQuickAddField(tbl, col)}
                              title={`${formatIdentifier(col.name)} — Ekle menüsünden rol seçin, çift tıklayın veya sağ panele sürükleyin`}
                              className={`group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-white border transition select-none ${
                                isMenuOpen
                                  ? 'border-[#0066B2] ring-2 ring-[#0066B2]/15'
                                  : 'border-slate-200/80 hover:border-[#0066B2]'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 cursor-grab active:cursor-grabbing">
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
                                <div className="min-w-0">
                                  <div className="text-[11px] font-semibold text-slate-700 truncate">
                                    {formatIdentifier(col.name)}
                                  </div>
                                </div>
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

                                {/* Her zaman görünür, klavye erişilebilir + Ekle butonu */}
                                <button
                                  type="button"
                                  aria-haspopup="menu"
                                  aria-expanded={isMenuOpen}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuKey((prev) =>
                                      prev === itemKey ? null : itemKey
                                    );
                                  }}
                                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-0.5 transition focus:outline-none focus:ring-2 focus:ring-[#0066B2]/40 ${
                                    isMenuOpen
                                      ? 'bg-[#0B2E59] text-white border-[#0B2E59]'
                                      : 'bg-sky-50 text-[#0066B2] border-sky-200 hover:bg-[#0B2E59] hover:text-white hover:border-[#0B2E59]'
                                  }`}
                                >
                                  <Plus size={10} />
                                  <span>Ekle</span>
                                </button>
                              </div>
                            </div>

                            {/* Rol Seçim Menüsü */}
                            {isMenuOpen && (
                              <div
                                role="menu"
                                className="mt-1 p-1.5 rounded-lg bg-white border border-slate-200 shadow-lg space-y-0.5 z-20 relative"
                              >
                                <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase flex items-center justify-between">
                                  <span>Görev Seçin ({tMeta.label})</span>
                                  <button
                                    type="button"
                                    onClick={() => setOpenMenuKey(null)}
                                    className="text-slate-400 hover:text-slate-600"
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                                {actions.map((act) => {
                                  const ActIcon = act.icon;
                                  return (
                                    <button
                                      key={act.role}
                                      type="button"
                                      role="menuitem"
                                      disabled={act.disabled}
                                      onClick={() => {
                                        onAssignFieldToRole(tbl, col, act.role);
                                        setOpenMenuKey(null);
                                      }}
                                      className="w-full px-2 py-1.5 rounded-md text-left text-[11px] font-semibold text-slate-700 hover:bg-sky-50 hover:text-[#0B2E59] flex items-center justify-between gap-2 disabled:opacity-40 disabled:cursor-not-allowed transition"
                                    >
                                      <span className="flex items-center gap-1.5 truncate">
                                        <ActIcon
                                          size={12}
                                          className="text-slate-400 shrink-0"
                                        />
                                        <span className="truncate">
                                          {act.label}
                                        </span>
                                      </span>
                                      <span className="flex items-center gap-1 shrink-0">
                                        {act.recommended && (
                                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            Önerilen
                                          </span>
                                        )}
                                        <span
                                          className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${act.badgeCls}`}
                                        >
                                          {act.badge}
                                        </span>
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      }
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Kısaltma Rehberi */}
      <div className="px-3 py-2 bg-slate-50 border-t border-slate-200">
        <button
          type="button"
          onClick={() => setShowLegend((prev) => !prev)}
          className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-600 hover:text-[#0B2E59]"
        >
          <span className="flex items-center gap-1.5">
            <HelpCircle size={12} className="text-[#0066B2]" />
            <span>
              Kısaltma Rehberi ({mode === 'advanced' ? 'Y, X, S, F, T' : 'Y, X, F'})
            </span>
          </span>
          {showLegend ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>

        {showLegend && (
          <div className="mt-2 pt-2 border-t border-slate-200/80 grid grid-cols-1 gap-1 text-[11px]">
            {visibleLegendItems.map((item) => (
              <div
                key={item.code}
                className="flex items-center gap-2 text-slate-600"
              >
                <span
                  className={`w-5 text-center font-extrabold text-[10px] py-0.5 rounded ${item.cls}`}
                >
                  {item.code}
                </span>
                <span>{item.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}