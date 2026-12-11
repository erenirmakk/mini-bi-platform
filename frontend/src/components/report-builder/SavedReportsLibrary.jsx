import {
  Building2,
  CheckCircle2,
  Edit3,
  FolderOpen,
  Loader2,
  Search,
  Trash2,
} from 'lucide-react';
import { CHART_LABELS, PUBLISH_STATUS_META } from './constants';

export default function SavedReportsLibrary({
  savedReports,
  reportSearch,
  onReportSearchChange,
  editingReportId,
  statusChangingId,
  user,
  isAdmin,
  getDepartmentName,
  getDepartmentPath,
  onQuickStatusChange,
  onEditReport,
  onDeleteReport,
}) {
  const filteredReports = reportSearch.trim()
    ? savedReports.filter((r) =>
        `${r.name} ${r.description || ''} ${getDepartmentName(r.department_id)}`
          .toLocaleLowerCase('tr-TR')
          .includes(reportSearch.toLocaleLowerCase('tr-TR'))
      )
    : savedReports;

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FolderOpen size={18} className="text-[#F37021]" />
          <div>
            <h3 className="font-bold text-[#0B2E59] text-base">
              Kayıtlı Rapor Kütüphanesi ({savedReports.length})
            </h3>
            <p className="text-xs text-slate-500">
              Mevcut raporların sorgu kurgusunu, görsel tipini, yayın durumunu ve birim erişim kapsamını yönetin.
            </p>
          </div>
        </div>

        <div className="relative w-full sm:w-72">
          <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            value={reportSearch}
            onChange={(e) => onReportSearchChange(e.target.value)}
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
                const isScoped =
                  rep.department_id !== null && rep.department_id !== undefined;
                const canEditRow =
                  isAdmin ||
                  (user?.role === 'analyst' &&
                    (rep.department_id !== null || rep.created_by === user?.id));
                const isBeingEdited = editingReportId === rep.id;
                const statusKey = rep.status || 'published';
                const statusMeta =
                  PUBLISH_STATUS_META[statusKey] || PUBLISH_STATUS_META.draft;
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
                      <div className="font-bold text-[#0B2E59] text-sm">
                        {rep.name}
                      </div>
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
                          className={
                            isScoped ? 'text-[#F37021]' : 'text-slate-500'
                          }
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
                              onQuickStatusChange(
                                rep,
                                isPublished ? 'draft' : 'published'
                              )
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
                            onClick={() => onEditReport(rep)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold transition"
                          >
                            <Edit3 size={12} /> Düzenle
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteReport(rep)}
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
  );
}