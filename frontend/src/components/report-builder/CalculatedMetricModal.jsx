import { useEffect } from 'react';
import { Calculator, Info, Plus, Sparkles, X } from 'lucide-react';
import {
  AGG_OPTIONS,
  CALC_OPERATOR_OPTIONS,
  describeCalculatedMetric,
} from './constants';

const QUICK_TEMPLATES = [
  {
    name: 'Gerçekleşme Oranı (%)',
    operator: 'ratio_pct',
    left_agg: 'SUM',
    right_type: 'column',
    right_agg: 'SUM',
    use_as_primary: true,
  },
  {
    name: 'Kayıt Başına Tutar',
    operator: 'div',
    left_agg: 'SUM',
    right_type: 'column',
    right_agg: 'COUNT',
    use_as_primary: false,
  },
  {
    name: 'Bütçe Farkı (A − B)',
    operator: 'sub',
    left_agg: 'SUM',
    right_type: 'column',
    right_agg: 'SUM',
    use_as_primary: false,
  },
];

export default function CalculatedMetricModal({
  open,
  onClose,
  draftCalc,
  onChangeDraftCalc,
  allColumns,
  onAddCalculatedMetric,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!open) return null;

  const preview = describeCalculatedMetric(draftCalc);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Yeni Hesaplanmış Metrik"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Başlık */}
        <div className="px-5 py-4 bg-[#0B2E59] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-white/10">
              <Calculator size={18} className="text-[#FFB380]" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold tracking-tight">
                Yeni Hesaplanmış Metrik
              </h3>
              <p className="text-[11px] text-sky-200">
                Oran (%), birim maliyet veya fark gibi özel göstergeleri görsel olarak tanımlayın.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="p-1.5 rounded-lg text-sky-200 hover:text-white hover:bg-white/10 transition"
          >
            <X size={16} />
          </button>
        </div>

        {/* Gövde */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Hızlı Şablonlar */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1 mr-1">
              <Sparkles size={12} className="text-[#F37021]" /> Hızlı şablon:
            </span>
            {QUICK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                onClick={() =>
                  onChangeDraftCalc({
                    ...draftCalc,
                    label: draftCalc.label || tpl.name,
                    operator: tpl.operator,
                    left_agg: tpl.left_agg,
                    right_type: tpl.right_type,
                    right_agg: tpl.right_agg,
                    use_as_primary: tpl.use_as_primary,
                  })
                }
                className="px-2.5 py-1 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-semibold transition"
              >
                {tpl.name}
              </button>
            ))}
          </div>

          {/* Metrik Adı */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Metrik Adı *
            </label>
            <input
              type="text"
              placeholder="Örn: Bütçe Gerçekleşme Oranı (%)"
              value={draftCalc.label}
              onChange={(e) =>
                onChangeDraftCalc({ ...draftCalc, label: e.target.value })
              }
              className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2] focus:bg-white"
            />
          </div>

          {/* Sol Ölçü (A) ve İşlem */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                1. Ölçü (A)
              </label>
              <div className="flex gap-1.5">
                <select
                  value={draftCalc.left_agg}
                  onChange={(e) =>
                    onChangeDraftCalc({ ...draftCalc, left_agg: e.target.value })
                  }
                  className="w-24 px-2 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-bold"
                >
                  {AGG_OPTIONS.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.short}
                    </option>
                  ))}
                </select>
                <select
                  value={draftCalc.left_column}
                  onChange={(e) =>
                    onChangeDraftCalc({
                      ...draftCalc,
                      left_column: e.target.value,
                    })
                  }
                  className="flex-1 min-w-0 px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                >
                  {allColumns.map((c) => (
                    <option key={c.ref} value={c.ref}>
                      {c.displayLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Matematiksel İşlem
              </label>
              <select
                value={draftCalc.operator}
                onChange={(e) =>
                  onChangeDraftCalc({ ...draftCalc, operator: e.target.value })
                }
                className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-semibold text-[#0B2E59]"
              >
                {CALC_OPERATOR_OPTIONS.map((op) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Sağ Ölçü (B) */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                2. Taraf (B) Tipi
              </label>
              <select
                value={draftCalc.right_type}
                onChange={(e) =>
                  onChangeDraftCalc({ ...draftCalc, right_type: e.target.value })
                }
                className="w-full px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
              >
                <option value="column">Başka Bir Sütun</option>
                <option value="constant">Sabit Sayı</option>
              </select>
            </div>

            <div className="sm:col-span-8">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {draftCalc.right_type === 'constant'
                  ? 'Sabit Sayı Değeri'
                  : '2. Ölçü (B)'}
              </label>
              {draftCalc.right_type === 'constant' ? (
                <input
                  type="number"
                  step="any"
                  value={draftCalc.right_constant}
                  onChange={(e) =>
                    onChangeDraftCalc({
                      ...draftCalc,
                      right_constant: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
                />
              ) : (
                <div className="flex gap-1.5">
                  <select
                    value={draftCalc.right_agg}
                    onChange={(e) =>
                      onChangeDraftCalc({
                        ...draftCalc,
                        right_agg: e.target.value,
                      })
                    }
                    className="w-24 px-2 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg font-bold"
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
                      onChangeDraftCalc({
                        ...draftCalc,
                        right_column: e.target.value,
                      })
                    }
                    className="flex-1 min-w-0 px-2.5 py-2 text-xs bg-[#F8FAFC] border border-slate-300 rounded-lg"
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
          </div>

          {/* Canlı Formül & Doğal Dil Önizleme Kartı */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-sky-50 to-amber-50/50 border border-sky-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0066B2]">
                Canlı Formül Önizlemesi
              </span>
              {draftCalc.label.trim() && (
                <span className="text-[11px] font-bold text-[#0B2E59]">
                  {draftCalc.label.trim()}
                </span>
              )}
            </div>

            <div className="px-3 py-2 rounded-lg bg-white border border-slate-200 font-mono text-xs font-bold text-[#0B2E59]">
              {preview.formula}
            </div>

            <p className="text-xs text-slate-700 leading-relaxed">
              {preview.natural}
            </p>

            {preview.hasDivision && (
              <div className="flex items-start gap-1.5 pt-1 text-[11px] text-slate-600">
                <Info size={13} className="text-[#0066B2] shrink-0 mt-0.5" />
                <span>
                  <strong>Sıfıra bölme koruması:</strong> Payda (B) değeri{' '}
                  <code>0</code> veya boş olduğunda hata üretilmez; sonuç güvenli şekilde
                  boş / 0 olarak işlenir.
                </span>
              </div>
            )}
          </div>

          {/* Ana Ölçü Seçeneği */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/60 border border-amber-200 cursor-pointer">
            <input
              type="checkbox"
              checked={draftCalc.use_as_primary}
              onChange={(e) =>
                onChangeDraftCalc({
                  ...draftCalc,
                  use_as_primary: e.target.checked,
                })
              }
              className="mt-0.5 rounded border-slate-300 text-[#F37021]"
            />
            <div>
              <div className="text-xs font-bold text-amber-950">
                Ana Ölçü (Y) olarak kullan
              </div>
              <div className="text-[11px] text-amber-900/80">
                KPI kartı, Pasta grafik veya Samsun İlçe Haritasında doğrudan bu formülün
                sonucunu göstermek için işaretleyin.
              </div>
            </div>
          </label>
        </div>

        {/* Alt Aksiyonlar */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200 transition"
          >
            Vazgeç
          </button>
          <button
            type="button"
            onClick={onAddCalculatedMetric}
            className="px-4 py-2 rounded-lg bg-[#F37021] hover:bg-[#d95f16] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition"
          >
            <Plus size={14} /> Formülü Rapora Ekle
          </button>
        </div>
      </div>
    </div>
  );
}