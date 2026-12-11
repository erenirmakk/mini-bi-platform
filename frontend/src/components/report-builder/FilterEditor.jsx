import { useState } from 'react';
import { Filter, Info, Plus, Search, Trash2 } from 'lucide-react';
import DateRangePicker from '../DateRangePicker';
import {
  FILTER_OPERATOR_OPTIONS,
  TYPE_META,
  formatFilterSummary,
} from './constants';

function TextSuggestionInput({
  value,
  suggestions,
  onChange,
  onFocus,
  placeholder,
}) {
  const [open, setOpen] = useState(false);

  const filtered = suggestions.filter((item) =>
    String(item)
      .toLocaleLowerCase('tr-TR')
      .includes(String(value || '').toLocaleLowerCase('tr-TR'))
  );

  return (
    <div className="relative">
      <div className="relative">
        <Search
          size={12}
          className="absolute left-2.5 top-2.5 text-slate-400 pointer-events-none"
        />
        <input
          type="text"
          value={value ?? ''}
          placeholder={
            suggestions.length > 0
              ? `Ara veya seç (${suggestions.length} değer)...`
              : placeholder || 'Metin değeri girin...'
          }
          onFocus={() => {
            onFocus?.();
            setOpen(true);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          className="w-full pl-7 pr-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-[#0066B2]"
        />
      </div>

      {open && filtered.length > 0 && (
        <div className="absolute left-0 right-0 mt-1 z-30 max-h-44 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg py-1">
          {filtered.slice(0, 30).map((val, idx) => {
            const strVal = String(val);
            const active = strVal === String(value);
            return (
              <button
                key={`${strVal}-${idx}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(strVal);
                  setOpen(false);
                }}
                className={`w-full text-left px-2.5 py-1.5 text-xs truncate transition ${
                  active
                    ? 'bg-sky-50 text-[#0B2E59] font-bold'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {strVal}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function FilterEditor({
  filters,
  allColumns,
  currentTable,
  selectedDsId,
  distinctCache,
  getColumnMetaByRef,
  ensureDistinctValues,
  onAddFilter,
  onUpdateFilter,
  onUpdateFilterPatch,
  onRemoveFilter,
  isDragging,
  activeDropZone,
  onDragOver,
  onDragLeave,
  onDrop,
}) {
  const handleColumnChange = (idx, nextColRef) => {
    const nextMeta = getColumnMetaByRef(nextColRef);
    const nextType = nextMeta?.normalized_type || 'text';
    const allowedOps = FILTER_OPERATOR_OPTIONS.filter((o) =>
      o.types.includes(nextType)
    );
    const currentOp = filters[idx]?.operator || 'eq';
    const resolvedOp = allowedOps.some((o) => o.value === currentOp)
      ? currentOp
      : allowedOps[0]?.value || 'eq';

    onUpdateFilterPatch(idx, {
      column: nextColRef,
      operator: resolvedOp,
      value: '',
      value_end: '',
    });
    ensureDistinctValues(nextMeta?.tableRef || currentTable, nextColRef);
  };

  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`space-y-3 rounded-xl transition ${
        activeDropZone === 'filter'
          ? 'ring-2 ring-[#F37021] bg-orange-50/40 p-2 -m-2'
          : isDragging
          ? 'ring-1 ring-dashed ring-orange-300 p-2 -m-2'
          : ''
      }`}
    >
      {/* Üst Başlık ve Ekle Butonu */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Filter size={13} className="text-[#F37021]" />
          <span className="text-xs font-bold text-[#0B2E59]">
            Aktif Filtreler ({filters.length})
          </span>
        </div>
        <button
          type="button"
          onClick={onAddFilter}
          disabled={allColumns.length === 0}
          className="px-2.5 py-1 rounded-lg bg-[#0B2E59] hover:bg-[#0066B2] text-white text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-40"
        >
          <Plus size={12} /> Filtre Ekle
        </button>
      </div>

      {/* Çoklu Filtre VE (AND) Mantığı Açıklaması */}
      {filters.length > 1 && (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-lg bg-sky-50/80 border border-sky-200 text-[11px] text-[#0B2E59]">
          <Info size={13} className="text-[#0066B2] shrink-0 mt-0.5" />
          <span>
            Birden fazla filtre <strong>VE (AND)</strong> kuralıyla uygulanır; yalnızca
            tüm koşulları aynı anda sağlayan kayıtlar rapora girer.
          </span>
        </div>
      )}

      {/* Filtre Özet Rozetleri */}
      {filters.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {filters.map((f, idx) => {
            const colMeta = getColumnMetaByRef(f.column);
            const colType = colMeta?.normalized_type || 'text';
            return (
              <span
                key={`summary-${idx}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50 text-[#C2410C] border border-orange-200 text-[11px] font-semibold"
              >
                <span>{formatFilterSummary(f, colType)}</span>
              </span>
            );
          })}
        </div>
      )}

      {/* Boş Durum */}
      {filters.length === 0 ? (
        <div className="p-5 rounded-xl border-2 border-dashed border-slate-200 bg-[#F8FAFC] text-center space-y-2">
          <p className="text-xs font-semibold text-slate-600">
            Henüz filtre eklenmedi
          </p>
          <p className="text-[11px] text-slate-400">
            Yukarıdaki &ldquo;Filtre Ekle&rdquo; butonunu kullanın veya soldaki bir sütunun
            yanındaki <strong>+ Ekle → Filtre</strong> seçeneğine tıklayın.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filters.map((f, idx) => {
            const colMeta = getColumnMetaByRef(f.column);
            const colType = colMeta?.normalized_type || 'text';
            const typeInfo = TYPE_META[colType] || TYPE_META.text;
            const allowedOps = FILTER_OPERATOR_OPTIONS.filter((o) =>
              o.types.includes(colType)
            );
            const targetTblFull =
              colMeta?.tableRef?.full_name || currentTable?.full_name;
            const rawCol = colMeta?.name || f.column;
            const cacheKey = `${selectedDsId}::${targetTblFull}::${rawCol}`;
            const suggestions = distinctCache[cacheKey] || [];

            return (
              <div
                key={idx}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-orange-100 text-[#C2410C]">
                      {idx > 0 ? `VE • Filtre ${idx + 1}` : `Filtre ${idx + 1}`}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${typeInfo.badgeClass}`}
                    >
                      {typeInfo.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveFilter(idx)}
                    title="Filtreyi kaldır"
                    className="p-1 rounded text-slate-400 hover:text-[#C8102E] hover:bg-red-50 transition"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                {/* Sütun Seçimi */}
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    Alan
                  </label>
                  <select
                    value={f.column}
                    onChange={(e) => handleColumnChange(idx, e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-[#0B2E59]"
                  >
                    {allColumns.map((c) => (
                      <option key={c.ref} value={c.ref}>
                        {c.displayLabel}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Operatör Seçimi */}
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    Koşul
                  </label>
                  <select
                    value={f.operator}
                    onChange={(e) => {
                      const nextOp = e.target.value;
                      onUpdateFilterPatch(idx, {
                        operator: nextOp,
                        value_end: nextOp === 'between' ? f.value_end || '' : '',
                      });
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
                  >
                    {allowedOps.map((op) => (
                      <option key={op.value} value={op.value}>
                        {op.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Veri Tipine Duyarlı Değer Girişi */}
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    {f.operator === 'between' ? 'Değer Aralığı' : 'Değer'}
                  </label>

                  {colType === 'boolean' ? (
                    <select
                      value={String(f.value ?? '')}
                      onChange={(e) => onUpdateFilter(idx, 'value', e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
                    >
                      <option value="">Seçiniz...</option>
                      <option value="true">Evet (Doğru)</option>
                      <option value="false">Hayır (Yanlış)</option>
                    </select>
                  ) : colType === 'date' ? (
                    f.operator === 'between' ? (
                      <DateRangePicker
                        dateFrom={f.value || ''}
                        dateTo={f.value_end || ''}
                        onChange={(start, end) =>
                          onUpdateFilterPatch(idx, {
                            value: start,
                            value_end: end,
                          })
                        }
                      />
                    ) : (
                      <input
                        type="date"
                        value={f.value || ''}
                        onChange={(e) => onUpdateFilter(idx, 'value', e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    )
                  ) : colType === 'number' ? (
                    f.operator === 'between' ? (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          step="any"
                          placeholder="En az"
                          value={f.value ?? ''}
                          onChange={(e) => onUpdateFilter(idx, 'value', e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                        />
                        <input
                          type="number"
                          step="any"
                          placeholder="En fazla"
                          value={f.value_end ?? ''}
                          onChange={(e) => onUpdateFilter(idx, 'value_end', e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                        />
                      </div>
                    ) : (
                      <input
                        type="number"
                        step="any"
                        placeholder="Sayısal değer girin..."
                        value={f.value ?? ''}
                        onChange={(e) => onUpdateFilter(idx, 'value', e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    )
                  ) : (
                    <TextSuggestionInput
                      value={f.value}
                      suggestions={suggestions}
                      onFocus={() =>
                        ensureDistinctValues(
                          colMeta?.tableRef || currentTable,
                          f.column
                        )
                      }
                      onChange={(val) => onUpdateFilter(idx, 'value', val)}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}