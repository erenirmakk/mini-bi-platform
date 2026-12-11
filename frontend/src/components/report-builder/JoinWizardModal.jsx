import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Link2,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import api from '../../api/client';
import {
  JOIN_TYPE_OPTIONS,
  MAX_JOINS,
  TYPE_META,
  formatColRefLabel,
  formatIdentifier,
  getTableDisplayName,
} from './constants';

export default function JoinWizardModal({
  open,
  onClose,
  datasourceId,
  currentTable,
  tables,
  joins,
  allColumns,
  joinCandidateTables,
  draftJoinTableKey,
  draftJoinType,
  draftJoinLeftCol,
  draftJoinRightCol,
  selectedDraftJoinTable,
  onSelectJoinTable,
  onChangeJoinType,
  onChangeLeftCol,
  onChangeRightCol,
  onAddJoin,
  onRemoveJoin,
}) {
  const [analysis, setAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [riskConfirmed, setRiskConfirmed] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  const effectiveDatasourceId =
    datasourceId ?? currentTable?.datasource_id ?? null;

  // Seçim değiştiğinde yüksek risk onayını sıfırla
  useEffect(() => {
    setRiskConfirmed(false);
  }, [
    open,
    draftJoinTableKey,
    draftJoinType,
    draftJoinLeftCol,
    draftJoinRightCol,
  ]);

  useEffect(() => {
    if (
      !open ||
      !effectiveDatasourceId ||
      !currentTable?.schema_name ||
      !currentTable?.table_name ||
      !selectedDraftJoinTable?.schema_name ||
      !selectedDraftJoinTable?.table_name ||
      !draftJoinLeftCol ||
      !draftJoinRightCol
    ) {
      setAnalysis(null);
      setAnalysisError('');
      setAnalyzing(false);
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setAnalyzing(true);
      setAnalysisError('');
      try {
        const res = await api.post(
          '/api/reports/analyze-join',
          {
            datasource_id: Number(effectiveDatasourceId),
            schema_name: currentTable.schema_name,
            table_name: currentTable.table_name,
            existing_joins: joins,
            candidate_join: {
              schema_name: selectedDraftJoinTable.schema_name,
              table_name: selectedDraftJoinTable.table_name,
              join_type: draftJoinType || 'LEFT',
              left_column: draftJoinLeftCol,
              right_column: draftJoinRightCol,
            },
          },
          { signal: controller.signal }
        );
        setAnalysis(res.data);
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
          return;
        }
        setAnalysis(null);
        setAnalysisError(
          err?.response?.data?.detail || 'Tablo ilişki analizi hesaplanamadı.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setAnalyzing(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    open,
    effectiveDatasourceId,
    currentTable?.schema_name,
    currentTable?.table_name,
    selectedDraftJoinTable?.schema_name,
    selectedDraftJoinTable?.table_name,
    draftJoinType,
    draftJoinLeftCol,
    draftJoinRightCol,
    joins,
  ]);

  if (!open) return null;

  const leftColMeta = allColumns.find((c) => c.ref === draftJoinLeftCol);
  const rightColMeta = (selectedDraftJoinTable?.columns || []).find(
    (c) => c.name === draftJoinRightCol
  );
  const exactNameMatch =
    leftColMeta && rightColMeta && leftColMeta.name === rightColMeta.name;
  const typeMismatch =
    leftColMeta &&
    rightColMeta &&
    leftColMeta.normalized_type !== rightColMeta.normalized_type;

  const leftTypeLabel =
    TYPE_META[leftColMeta?.normalized_type]?.label ||
    leftColMeta?.normalized_type;
  const rightTypeLabel =
    TYPE_META[rightColMeta?.normalized_type]?.label ||
    rightColMeta?.normalized_type;

  const isHighRiskJoin = analysis?.risk_level === 'danger';
  const canConfirmJoin =
    Boolean(selectedDraftJoinTable && draftJoinLeftCol && draftJoinRightCol) &&
    !analyzing &&
    (!isHighRiskJoin || riskConfirmed);

  const riskBadgeStyles = {
    safe: {
      box: 'bg-emerald-50/90 border-emerald-200 text-emerald-950',
      badge: 'bg-emerald-600 text-white',
      icon: (
        <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
      ),
    },
    warning: {
      box: 'bg-amber-50/90 border-amber-200 text-amber-950',
      badge: 'bg-[#F37021] text-white',
      icon: (
        <AlertTriangle size={16} className="text-[#F37021] shrink-0 mt-0.5" />
      ),
    },
    danger: {
      box: 'bg-red-50/90 border-red-200 text-red-950',
      badge: 'bg-[#C8102E] text-white',
      icon: <ShieldAlert size={16} className="text-[#C8102E] shrink-0 mt-0.5" />,
    },
  };

  const activeRiskStyle =
    riskBadgeStyles[analysis?.risk_level] || riskBadgeStyles.warning;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tablo Birleştirme Sihirbazı"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Başlık */}
        <div className="px-5 py-4 bg-[#0B2E59] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-white/10">
              <Link2 size={18} className="text-[#FFB380]" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold tracking-tight">
                Tablo Birleştirme Sihirbazı
              </h3>
              <p className="text-[11px] text-sky-200">
                Ortak bir anahtar sütun üzerinden iki tabloyu bağlayın; en fazla{' '}
                {MAX_JOINS} tablo eklenebilir.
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
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Mevcut Bağlantılar */}
          {joins.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-[#0B2E59]">
                Aktif Tablo Bağlantıları ({joins.length}/{MAX_JOINS})
              </div>
              <div className="space-y-1.5">
                {joins.map((j, idx) => {
                  const rightTbl = tables.find(
                    (t) =>
                      t.schema_name === j.schema_name &&
                      t.table_name === j.table_name
                  );
                  const joinTypeLabel =
                    JOIN_TYPE_OPTIONS.find((o) => o.value === j.join_type)
                      ?.shortLabel || j.join_type;
                  return (
                    <div
                      key={`${j.table_name}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-violet-50/70 border border-violet-200 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white font-bold text-[10px]">
                          #{idx + 1}
                        </span>
                        <span className="font-bold text-[#0B2E59]">
                          {rightTbl ? getTableDisplayName(rightTbl) : j.table_name}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white text-violet-800 border border-violet-200 font-semibold text-[10px]">
                          {joinTypeLabel}
                        </span>
                        <span className="text-slate-600 text-[11px]">
                          {formatColRefLabel(j.left_column)} ={' '}
                          {formatIdentifier(j.right_column)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveJoin(idx)}
                        className="p-1 rounded text-slate-400 hover:text-[#C8102E] hover:bg-red-50 transition"
                        title="Bağlantıyı kaldır"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Yeni Bağlantı Kurulumu */}
          {joins.length < MAX_JOINS && joinCandidateTables.length === 0 && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 text-center">
              Bu veri kaynağında henüz bağlanmamış başka bir tablo kalmadı.
            </div>
          )}

          {joins.length < MAX_JOINS && joinCandidateTables.length > 0 && (
            <div className="space-y-4">
              {/* Adım 1: Görsel Tablo ve Anahtar Eşleştirme */}
              <div className="grid grid-cols-1 sm:grid-cols-11 gap-3 items-center">
                {/* Sol Kart: Ana Tablo */}
                <div className="sm:col-span-5 p-3.5 rounded-xl bg-sky-50/60 border border-sky-200 space-y-2">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#0066B2]">
                    1. Ana Tablo
                  </div>
                  <div className="text-xs font-bold text-[#0B2E59] truncate">
                    {getTableDisplayName(currentTable)}
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Eşleşme Sütunu (Sol Anahtar)
                    </label>
                    <select
                      value={draftJoinLeftCol}
                      onChange={(e) => onChangeLeftCol(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium"
                    >
                      {allColumns.map((c) => (
                        <option key={c.ref} value={c.ref}>
                          {c.displayLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Orta Ok */}
                <div className="sm:col-span-1 flex justify-center">
                  <div className="w-8 h-8 rounded-full bg-violet-100 text-violet-700 flex items-center justify-center">
                    <ArrowRight size={15} />
                  </div>
                </div>

                {/* Sağ Kart: Bağlanacak Tablo */}
                <div className="sm:col-span-5 p-3.5 rounded-xl bg-violet-50/60 border border-violet-200 space-y-2">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-violet-700">
                    2. Bağlanacak Tablo
                  </div>
                  <select
                    value={draftJoinTableKey}
                    onChange={(e) => onSelectJoinTable(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-bold text-[#0B2E59]"
                  >
                    <option value="">Tablo seçin...</option>
                    {joinCandidateTables.map((t) => (
                      <option key={t.full_name} value={t.full_name}>
                        {getTableDisplayName(t)}
                      </option>
                    ))}
                  </select>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Karşılık Gelen Sütun (Sağ Anahtar)
                    </label>
                    <select
                      value={draftJoinRightCol}
                      onChange={(e) => onChangeRightCol(e.target.value)}
                      disabled={!selectedDraftJoinTable}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-medium disabled:opacity-50"
                    >
                      {(selectedDraftJoinTable?.columns || []).map((c) => (
                        <option key={c.name} value={c.name}>
                          {formatIdentifier(c.name)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Eşleşme Geri Bildirimi */}
              {exactNameMatch && !typeMismatch && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                  <Sparkles size={14} className="text-emerald-600 shrink-0" />
                  <span>
                    Önerilen eşleşme: Her iki tabloda da{' '}
                    <strong>{formatIdentifier(rightColMeta.name)}</strong> sütunu
                    aynı ad ve veri tipinde bulundu.
                  </span>
                </div>
              )}

              {typeMismatch && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <AlertTriangle
                    size={14}
                    className="text-amber-600 shrink-0 mt-0.5"
                  />
                  <span>
                    <strong>Veri tipi farkı:</strong> Sol anahtar ({leftTypeLabel})
                    ile sağ anahtar ({rightTypeLabel}) farklı tiplerde. Sistem
                    eşleştirmeyi metin karşılaştırmasıyla yapar; biçim farkları
                    (örn. başında sıfır olan kodlar) eşleşmeyi etkileyebilir.
                  </span>
                </div>
              )}

              {/* Adım 2: Birleştirme Yöntemi Kartları */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-[#0B2E59]">
                  3. Eşleşmeyen Kayıtlar Nasıl İşlensin?
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {JOIN_TYPE_OPTIONS.map((opt) => {
                    const active = draftJoinType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onChangeJoinType(opt.value)}
                        className={`text-left p-3 rounded-xl border transition flex items-start gap-2.5 ${
                          active
                            ? 'bg-violet-50 border-violet-400 ring-2 ring-violet-200'
                            : 'bg-white border-slate-200 hover:border-violet-300'
                        }`}
                      >
                        <CheckCircle2
                          size={15}
                          className={`mt-0.5 shrink-0 ${
                            active ? 'text-violet-600' : 'text-slate-300'
                          }`}
                        />
                        <div>
                          <div className="text-xs font-bold text-[#0B2E59]">
                            {opt.label}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            {opt.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Canlı Tablo İlişkisi ve Satır Çoğalması Analizi */}
              {analyzing && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-600">
                  <Loader2 size={14} className="animate-spin text-violet-600" />
                  <span>
                    Tablo ilişkisi ve eşleşme oranları hesaplanıyor...
                  </span>
                </div>
              )}

              {!analyzing && analysisError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  {analysisError}
                </div>
              )}

              {!analyzing && analysis && (
                <div
                  className={`p-3.5 rounded-xl border space-y-2.5 text-xs ${activeRiskStyle.box}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-start gap-2">
                      {activeRiskStyle.icon}
                      <div>
                        <div className="font-extrabold">
                          {analysis.risk_title}
                        </div>
                        <p className="text-[11px] opacity-90 mt-0.5">
                          {analysis.risk_message}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md font-extrabold text-[10px] tracking-wide ${activeRiskStyle.badge}`}
                    >
                      {analysis.cardinality}
                    </span>
                  </div>

                  {/* Sayısal İstatistik Özeti */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    <div className="px-2.5 py-1.5 rounded-lg bg-white/80 border border-black/5">
                      <div className="text-[10px] text-slate-500 font-semibold">
                        Ana Tablo Eşleşme
                      </div>
                      <div className="font-extrabold text-[#0B2E59]">
                        %{analysis.left_match_rate_pct}
                        <span className="text-[10px] font-normal text-slate-500 ml-1">
                          ({analysis.matched_left_rows.toLocaleString('tr-TR')}/
                          {analysis.left_total_rows.toLocaleString('tr-TR')})
                        </span>
                      </div>
                    </div>

                    <div className="px-2.5 py-1.5 rounded-lg bg-white/80 border border-black/5">
                      <div className="text-[10px] text-slate-500 font-semibold">
                        Sağ Tablo Anahtarı
                      </div>
                      <div className="font-extrabold text-[#0B2E59]">
                        {analysis.right_is_unique
                          ? 'Benzersiz (1)'
                          : `Tekrarlı (en fazla ${analysis.max_right_fanout}×)`}
                      </div>
                    </div>

                    <div className="px-2.5 py-1.5 rounded-lg bg-white/80 border border-black/5">
                      <div className="text-[10px] text-slate-500 font-semibold">
                        Tahmini Sonuç Satırı
                      </div>
                      <div className="font-extrabold text-[#0B2E59]">
                        {analysis.estimated_output_rows.toLocaleString('tr-TR')}
                      </div>
                    </div>

                    <div className="px-2.5 py-1.5 rounded-lg bg-white/80 border border-black/5">
                      <div className="text-[10px] text-slate-500 font-semibold">
                        Çoğalma Çarpanı
                      </div>
                      <div className="font-extrabold text-[#0B2E59]">
                        {analysis.expansion_ratio}×
                      </div>
                    </div>
                  </div>

                  {/* Eşleşmeyen Örnek Değerler */}
                  {Array.isArray(analysis.sample_unmatched_keys) &&
                    analysis.sample_unmatched_keys.length > 0 && (
                      <div className="pt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-semibold opacity-80">
                          Eşleşmeyen örnek anahtarlar:
                        </span>
                        {analysis.sample_unmatched_keys.map((val, i) => (
                          <code
                            key={`${val}-${i}`}
                            className="px-1.5 py-0.5 rounded bg-white/90 border border-black/10 font-mono text-[10px]"
                          >
                            {val}
                          </code>
                        ))}
                      </div>
                    )}

                  {/* Yüksek Riskli Birleştirme İçin Açık Onay Kutusu */}
                  {isHighRiskJoin && (
                    <label className="mt-2 pt-2.5 border-t border-red-200 flex items-start gap-2 cursor-pointer text-[11px] font-bold text-[#991B1B]">
                      <input
                        type="checkbox"
                        checked={riskConfirmed}
                        onChange={(e) => setRiskConfirmed(e.target.checked)}
                        className="mt-0.5 rounded border-red-300 text-[#C8102E] focus:ring-[#C8102E]"
                      />
                      <span>
                        Çoktan çoğa (N:N) veya yüksek satır çoğalması riskini
                        anladım; Toplam ve Kayıt Sayısı sonuçlarının artabileceğini
                        bilerek bu tabloyu bağlamak istiyorum.
                      </span>
                    </label>
                  )}
                </div>
              )}

              {/* Canlı analiz yoksa statik hatırlatma */}
              {!analyzing && !analysis && !analysisError && (
                <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 flex items-start gap-2.5 text-[11px] text-amber-950">
                  <AlertTriangle
                    size={15}
                    className="text-[#F37021] shrink-0 mt-0.5"
                  />
                  <div>
                    <div className="font-bold">
                      Toplam ve Sayım Doğruluğu Hatırlatması
                    </div>
                    <p className="mt-0.5 text-amber-900/90">
                      Bağlanan tabloda aynı anahtar birden fazla satırda geçiyorsa
                      (bire çok veya çoktan çoğa ilişki), <strong>Toplam</strong>{' '}
                      ve <strong>Kayıt Sayısı</strong> değerleri satır çoğalması
                      nedeniyle olduğundan yüksek çıkabilir.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Alt Aksiyon Çubuğu */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200 transition"
          >
            Kapat
          </button>
          {joins.length < MAX_JOINS && joinCandidateTables.length > 0 && (
            <button
              type="button"
              onClick={onAddJoin}
              disabled={!canConfirmJoin}
              className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus size={14} /> Tabloyu Bağla
            </button>
          )}
        </div>
      </div>
    </div>
  );
}