import { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
} from 'lucide-react';

const MONTHS_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

const MONTHS_SHORT_TR = [
  'Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz',
  'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara',
];

const DAYS_TR = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];

function toIsoDate(year, month, day) {
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function getTodayIso() {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function formatDisplayTr(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  return `${String(d).padStart(2, '0')} ${MONTHS_SHORT_TR[m - 1]} ${y}`;
}

export default function DateRangePicker({ dateFrom, dateTo, onChange }) {
  const [open, setOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(dateFrom || '');
  const [draftTo, setDraftTo] = useState(dateTo || '');
  const [hoverDate, setHoverDate] = useState('');

  const initialDate = dateFrom ? dateFrom.split('-').map(Number) : null;
  const now = new Date();
  const [viewYear, setViewYear] = useState(initialDate ? initialDate[0] : now.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate ? initialDate[1] - 1 : now.getMonth());

  const wrapperRef = useRef(null);
  const todayIso = getTodayIso();

  useEffect(() => {
    setDraftFrom(dateFrom || '');
    setDraftTo(dateTo || '');
    if (dateFrom) {
      const [y, m] = dateFrom.split('-').map(Number);
      if (y && m) {
        setViewYear(y);
        setViewMonth(m - 1);
      }
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
        setDraftFrom(dateFrom || '');
        setDraftTo(dateTo || '');
        setHoverDate('');
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setDraftFrom(dateFrom || '');
        setDraftTo(dateTo || '');
        setHoverDate('');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [dateFrom, dateTo]);

  const changeMonth = (delta) => {
    let nextMonth = viewMonth + delta;
    let nextYear = viewYear;
    if (nextMonth < 0) {
      nextMonth = 11;
      nextYear -= 1;
    } else if (nextMonth > 11) {
      nextMonth = 0;
      nextYear += 1;
    }
    setViewMonth(nextMonth);
    setViewYear(nextYear);
  };

  const handleDayClick = (iso) => {
    if (!draftFrom || (draftFrom && draftTo)) {
      setDraftFrom(iso);
      setDraftTo('');
      setHoverDate('');
    } else {
      const start = iso < draftFrom ? iso : draftFrom;
      const end = iso < draftFrom ? draftFrom : iso;
      setDraftFrom(start);
      setDraftTo(end);
      setHoverDate('');
      onChange(start, end);
      setOpen(false);
    }
  };

  const handleApplySingleOrDraft = () => {
    if (!draftFrom) {
      onChange('', '');
    } else {
      onChange(draftFrom, draftTo || draftFrom);
    }
    setOpen(false);
  };

  const handleClear = (e) => {
    e?.stopPropagation();
    setDraftFrom('');
    setDraftTo('');
    setHoverDate('');
    onChange('', '');
    setOpen(false);
  };

  // Takvim gün hücrelerini oluştur (Pazartesi başlangıçlı)
  const firstJsDay = new Date(viewYear, viewMonth, 1).getDay();
  const startOffset = (firstJsDay + 6) % 7;
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < startOffset; i += 1) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(toIsoDate(viewYear, viewMonth, d));
  }

  // Aralıktaki önizleme sınırları
  const previewStart =
    draftFrom && !draftTo && hoverDate
      ? hoverDate < draftFrom
        ? hoverDate
        : draftFrom
      : draftFrom;
  const previewEnd =
    draftFrom && !draftTo && hoverDate
      ? hoverDate < draftFrom
        ? draftFrom
        : hoverDate
      : draftTo;

  const hasValue = Boolean(dateFrom || dateTo);
  const displayText = !hasValue
    ? 'Tarih Aralığı Seçin'
    : dateFrom && dateTo && dateFrom === dateTo
      ? formatDisplayTr(dateFrom)
      : `${formatDisplayTr(dateFrom) || 'Başlangıç'}  —  ${formatDisplayTr(dateTo) || 'Bitiş'}`;

  return (
    <div ref={wrapperRef} className="relative">
      <div
        onClick={() => setOpen((prev) => !prev)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
        className={`flex items-center gap-2.5 px-3.5 py-1.5 rounded-lg border text-xs cursor-pointer select-none transition ${
          open || hasValue
            ? 'bg-white border-[#0066B2] text-[#0B2E59] shadow-sm'
            : 'bg-[#F8FAFC] border-slate-200 hover:border-[#0066B2] text-slate-600'
        }`}
      >
        <Calendar size={14} className="text-[#0066B2] shrink-0" />
        <span className={hasValue ? 'font-semibold text-[#0B2E59]' : 'font-medium text-slate-500'}>
          {displayText}
        </span>
        {hasValue && (
          <button
            type="button"
            onClick={handleClear}
            title="Tarih filtresini temizle"
            className="ml-1 p-0.5 rounded-full text-slate-400 hover:text-[#C8102E] hover:bg-red-50 transition"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute right-0 mt-2 z-[75] w-[308px] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
          {/* Üst Bilgi Bandı */}
          <div className="bg-[#0B2E59] text-white px-4 py-3">
            <div className="text-[10px] uppercase tracking-wider text-sky-300 font-semibold">
              {draftFrom && !draftTo ? 'Bitiş Tarihini Seçiniz' : 'Dönem Aralığı Seçimi'}
            </div>
            <div className="mt-1 flex items-center justify-between text-xs font-bold">
              <span>{draftFrom ? formatDisplayTr(draftFrom) : 'Başlangıç'}</span>
              <span className="text-sky-300 font-normal">→</span>
              <span>{draftTo ? formatDisplayTr(draftTo) : 'Bitiş'}</span>
            </div>
          </div>

          {/* Ay ve Yıl Navigasyonu */}
          <div className="px-3 pt-3 pb-2 flex items-center justify-between border-b border-slate-100">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setViewYear((y) => y - 1)}
                title="Önceki Yıl"
                className="p-1 rounded-md text-slate-400 hover:text-[#0B2E59] hover:bg-slate-100 transition"
              >
                <ChevronsLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => changeMonth(-1)}
                title="Önceki Ay"
                className="p-1 rounded-md text-slate-500 hover:text-[#0B2E59] hover:bg-slate-100 transition"
              >
                <ChevronLeft size={15} />
              </button>
            </div>

            <span className="text-xs font-bold text-[#0B2E59]">
              {MONTHS_TR[viewMonth]} {viewYear}
            </span>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => changeMonth(1)}
                title="Sonraki Ay"
                className="p-1 rounded-md text-slate-500 hover:text-[#0B2E59] hover:bg-slate-100 transition"
              >
                <ChevronRight size={15} />
              </button>
              <button
                type="button"
                onClick={() => setViewYear((y) => y + 1)}
                title="Sonraki Yıl"
                className="p-1 rounded-md text-slate-400 hover:text-[#0B2E59] hover:bg-slate-100 transition"
              >
                <ChevronsRight size={15} />
              </button>
            </div>
          </div>

          {/* Haftanın Günleri */}
          <div className="px-3 pt-2.5">
            <div className="grid grid-cols-7 text-center mb-1">
              {DAYS_TR.map((day) => (
                <span key={day} className="text-[10px] font-bold text-slate-400 py-1">
                  {day}
                </span>
              ))}
            </div>

            {/* Gün Izgarası */}
            <div className="grid grid-cols-7 gap-y-1 text-center pb-3">
              {cells.map((iso, idx) => {
                if (!iso) return <div key={`empty-${idx}`} />;

                const dayNum = Number(iso.slice(8, 10));
                const isStart = previewStart === iso;
                const isEnd = previewEnd === iso;
                const isInRange =
                  previewStart && previewEnd && iso > previewStart && iso < previewEnd;
                const isToday = iso === todayIso;

                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => handleDayClick(iso)}
                    onMouseEnter={() => {
                      if (draftFrom && !draftTo) setHoverDate(iso);
                    }}
                    className={`h-8 w-full text-xs flex items-center justify-center transition ${
                      isStart || isEnd
                        ? 'bg-[#0B2E59] text-white font-bold rounded-lg shadow-sm'
                        : isInRange
                          ? 'bg-sky-100 text-[#0B2E59] font-semibold'
                          : isToday
                            ? 'text-[#0066B2] font-bold ring-1 ring-[#0066B2]/60 rounded-lg hover:bg-sky-50'
                            : 'text-slate-700 hover:bg-slate-100 rounded-lg'
                    }`}
                  >
                    {dayNum}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Alt Aksiyon Çubuğu */}
          <div className="px-3 py-2.5 bg-[#F8FAFC] border-t border-slate-100 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={handleClear}
              className="text-slate-500 hover:text-[#C8102E] font-semibold transition"
            >
              Temizle
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onChange(todayIso, todayIso);
                  setOpen(false);
                }}
                className="px-2.5 py-1 rounded-md text-[#0066B2] hover:bg-sky-50 font-semibold transition"
              >
                Bugün
              </button>
              {draftFrom && !draftTo && (
                <button
                  type="button"
                  onClick={handleApplySingleOrDraft}
                  className="px-3 py-1 rounded-md bg-[#0B2E59] hover:bg-[#0066B2] text-white font-semibold transition"
                >
                  Tek Gün Uygula
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
