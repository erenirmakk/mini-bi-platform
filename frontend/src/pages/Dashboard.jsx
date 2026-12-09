import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Columns2,
  Hash,
  Info,
  LayoutDashboard,
  Layers,
  LineChart,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useDashboards } from '../context/DashboardContext';
import ChartRenderer, { ExportToolbar } from '../components/ChartRenderer';
import DateRangePicker from '../components/DateRangePicker';
import DepartmentScopeSelect from '../components/DepartmentScopeSelect';

const CHART_META = {
  bar: { label: 'Çubuk Grafik', icon: BarChart3, defaultW: 6 },
  line: { label: 'Çizgi Grafik', icon: LineChart, defaultW: 6 },
  pie: { label: 'Pasta Grafik', icon: PieChart, defaultW: 6 },
  kpi: { label: 'KPI Kartı', icon: Hash, defaultW: 4 },
  table: { label: 'Veri Tablosu', icon: Table2, defaultW: 12 },
};

const WIDTH_OPTIONS = [
  { w: 4, label: '1/3 Kart' },
  { w: 6, label: '1/2 Yarım' },
  { w: 12, label: 'Tam Genişlik' },
];

export default function Dashboard() {
  const { dashboardId } = useParams();
  const navigate = useNavigate();
  const { user, getDepartmentName, getDepartmentPath } = useAuth();
  const {
    dashboards,
    loadingDashboards,
    refreshDashboards,
    updateDashboard,
    deleteDashboard,
    setCreateModalOpen,
  } = useDashboards();

  const activeId = dashboardId ? Number(dashboardId) : dashboards[0]?.id ?? null;

  const [dashboardData, setDashboardData] = useState(null);
  const [allReports, setAllReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  // Düzenleme modu ve kart içi tablo görünümü
  const [editMode, setEditMode] = useState(false);
  const [tableViewWidgets, setTableViewWidgets] = useState({});

  // Tarih filtresi
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [activeQuickRange, setActiveQuickRange] = useState('all');

  // Modallar
  const [focusedWidget, setFocusedWidget] = useState(null);
  const [showWidgetPicker, setShowWidgetPicker] = useState(false);
  const [widgetSearch, setWidgetSearch] = useState('');
  const [selectedWidth, setSelectedWidth] = useState(6);
  const [addingReportId, setAddingReportId] = useState(null);

  const [showEditBoardModal, setShowEditBoardModal] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDeptId, setEditDeptId] = useState(null);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [toast, setToast] = useState('');

  const canManage =
    user?.role === 'admin' ||
    user?.role === 'analyst' ||
    (dashboardData && dashboardData.created_by === user?.id);

  const triggerToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  useEffect(() => {
    if (!dashboardId && dashboards.length > 0) {
      navigate(`/dashboards/${dashboards[0].id}`, { replace: true });
    }
  }, [dashboardId, dashboards, navigate]);

  const loadDashboard = async (id, forceRefresh = false) => {
    if (!id) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (dateFrom) params.append('global_date_from', dateFrom);
      if (dateTo) params.append('global_date_to', dateTo);
      if (forceRefresh) params.append('force_refresh', 'true');

      const { data } = await api.get(`/api/dashboards/${id}/load?${params.toString()}`);
      setDashboardData(data);
      setLastUpdated(new Date());
      if (forceRefresh) triggerToast('Tüm panel verileri canlı kaynaktan yenilendi.');
    } catch (err) {
      if (err.response?.status === 404) {
        setDashboardData(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setEditMode(false);
    setTableViewWidgets({});
    if (activeId) loadDashboard(activeId);
    else setDashboardData(null);
  }, [activeId, dateFrom, dateTo]);

  const toggleWidgetTable = (widgetId) => {
    setTableViewWidgets((prev) => ({ ...prev, [widgetId]: !prev[widgetId] }));
  };

  const openWidgetPicker = async () => {
    setWidgetSearch('');
    setShowWidgetPicker(true);
    try {
      const { data } = await api.get('/api/reports');
      setAllReports(data);
    } catch {
      setAllReports([]);
    }
  };

  const applyQuickRange = (type) => {
    const today = new Date();
    const fmtLocal = (d) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    setActiveQuickRange(type);

    if (type === 'all') {
      setDateFrom('');
      setDateTo('');
      return;
    }
    if (type === 'today') {
      const t = fmtLocal(today);
      setDateFrom(t);
      setDateTo(t);
    } else if (type === '7d') {
      const past = new Date(today);
      past.setDate(today.getDate() - 7);
      setDateFrom(fmtLocal(past));
      setDateTo(fmtLocal(today));
    } else if (type === 'month') {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      setDateFrom(fmtLocal(start));
      setDateTo(fmtLocal(today));
    } else if (type === 'year') {
      const start = new Date(today.getFullYear(), 0, 1);
      setDateFrom(fmtLocal(start));
      setDateTo(fmtLocal(today));
    }
  };

  const handleAddWidget = async (report) => {
    if (!activeId) return;
    setAddingReportId(report.id);
    try {
      const nextY = (dashboardData?.widgets?.length || 0) * 4;
      await api.post(`/api/dashboards/${activeId}/widgets`, {
        report_id: report.id,
        position: { x: 0, y: nextY, w: selectedWidth, h: 4 },
      });
      await Promise.all([loadDashboard(activeId), refreshDashboards()]);
      triggerToast(`"${report.name}" panele eklendi.`);
    } catch (err) {
      triggerToast(err.response?.data?.detail || 'Widget eklenemedi.');
    } finally {
      setAddingReportId(null);
    }
  };

  const handleRemoveWidget = async (widgetId) => {
    await api.delete(`/api/dashboards/${activeId}/widgets/${widgetId}`);
    await Promise.all([loadDashboard(activeId), refreshDashboards()]);
    triggerToast('Widget panelden kaldırıldı.');
  };

  const handleMoveWidget = async (index, direction) => {
    const widgets = [...dashboardData.widgets];
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= widgets.length) return;

    [widgets[index], widgets[targetIdx]] = [widgets[targetIdx], widgets[index]];
    const layoutPayload = widgets.map((w, idx) => ({
      widget_id: w.widget_id,
      position: { ...w.position, x: (idx % 2) * 6, y: idx * 4 },
    }));
    await api.put(`/api/dashboards/${activeId}/layout`, layoutPayload);
    await loadDashboard(activeId);
    triggerToast('Yerleşim sırası güncellendi.');
  };

  const handleCycleWidth = async (widget) => {
    const currentW = widget.position?.w || 6;
    const nextW = currentW === 4 ? 6 : currentW === 6 ? 12 : 4;
    const layoutPayload = dashboardData.widgets.map((w) => ({
      widget_id: w.widget_id,
      position: w.widget_id === widget.widget_id ? { ...w.position, w: nextW } : w.position,
    }));
    await api.put(`/api/dashboards/${activeId}/layout`, layoutPayload);
    await loadDashboard(activeId);
  };

  const openEditBoardModal = () => {
    setEditTitle(dashboardData?.title || '');
    setEditDesc(dashboardData?.description || '');
    setEditDeptId(dashboardData?.department_id ?? null);
    setShowEditBoardModal(true);
  };

  const handleUpdateBoard = async (e) => {
    e.preventDefault();
    if (!editTitle.trim() || !activeId) return;
    await updateDashboard(activeId, {
      title: editTitle.trim(),
      description: editDesc.trim(),
      department_id: editDeptId,
    });
    setShowEditBoardModal(false);
    await loadDashboard(activeId);
    triggerToast('Panel bilgileri güncellendi.');
  };

  const handleDeleteBoard = async () => {
    if (!activeId) return;
    const deletedTitle = dashboardData?.title;
    const remaining = await deleteDashboard(activeId);
    setShowDeleteConfirm(false);
    triggerToast(`"${deletedTitle}" paneli silindi.`);
    if (remaining.length > 0) {
      navigate(`/dashboards/${remaining[0].id}`, { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  };

  const openEditWidgetReport = (reportId) => {
    navigate(`/builder?editReportId=${reportId}&returnDashboardId=${activeId}`);
  };

  const getColSpanClass = (w) => {
    if (w === 12) return 'col-span-12';
    if (w === 4) return 'col-span-12 md:col-span-6 xl:col-span-4';
    return 'col-span-12 lg:col-span-6';
  };

  const filteredReports = widgetSearch.trim()
    ? allReports.filter((r) =>
        `${r.name} ${r.chart_type} ${getDepartmentName(r.department_id)}`
          .toLocaleLowerCase('tr-TR')
          .includes(widgetSearch.toLocaleLowerCase('tr-TR'))
      )
    : allReports;

  if (!loadingDashboards && dashboards.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center max-w-xl mx-auto mt-10 shadow-sm space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-center">
          <LayoutDashboard size={28} className="text-[#0066B2]" />
        </div>
        <h2 className="text-xl font-extrabold text-[#0B2E59]">Henüz Bir Dashboard Oluşturulmamış</h2>
        <p className="text-sm text-slate-500">
          Kendi analiz panelinizi oluşturun ve kayıtlı raporlarınızdan istediğiniz grafikleri widget olarak ekleyin.
        </p>
        <button
          type="button"
          onClick={() => setCreateModalOpen(true)}
          className="px-5 py-2.5 bg-[#0B2E59] hover:bg-[#0066B2] text-white rounded-xl text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition"
        >
          <Plus size={16} /> İlk Dashboard&apos;ını Oluştur
        </button>
      </div>
    );
  }

  const isScopedBoard =
    dashboardData?.department_id !== null && dashboardData?.department_id !== undefined;

  return (
    <div className="space-y-5">
      {/* Üst Kontrol Çubuğu */}
      <div className="bg-white p-5 rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-extrabold text-[#0B2E59] tracking-tight truncate">
                {dashboardData?.title || 'Panel Yükleniyor...'}
              </h1>

              {dashboardData && (
                <span
                  title={getDepartmentPath(dashboardData.department_id)}
                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                    isScopedBoard
                      ? 'bg-orange-50 text-[#C2410C] border-orange-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  <Building2 size={11} className={isScopedBoard ? 'text-[#F37021]' : 'text-slate-500'} />
                  {getDepartmentName(dashboardData.department_id)}
                </span>
              )}

              {editMode && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                  Yerleşim Düzenleme Modu
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {dashboardData?.description || 'Kişiselleştirilmiş kurumsal gösterge ve karar destek paneli'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {lastUpdated && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-400 mr-1">
                <Clock size={12} />
                Son güncelleme:{' '}
                {lastUpdated.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}

            {canManage && (
              <>
                <button
                  type="button"
                  onClick={openWidgetPicker}
                  className="px-3.5 py-2 bg-[#0066B2] hover:bg-[#0B2E59] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition"
                >
                  <Plus size={14} /> Widget Ekle
                </button>

                <button
                  type="button"
                  onClick={openEditBoardModal}
                  className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Pencil size={13} /> Panel Ayarları
                </button>

                <button
                  type="button"
                  onClick={() => setEditMode((prev) => !prev)}
                  className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition ${
                    editMode
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-sm'
                      : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {editMode ? <Check size={14} /> : <SlidersHorizontal size={14} />}
                  {editMode ? 'Düzenlemeyi Bitir' : 'Yerleşimi Düzenle'}
                </button>

                {editMode && (
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    title="Bu Paneli Sil"
                    className="p-2 rounded-lg bg-red-50 hover:bg-[#C8102E] text-[#C8102E] hover:text-white transition"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => loadDashboard(activeId, true)}
              className="px-3.5 py-2 bg-[#0B2E59] hover:bg-[#0066B2] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Yenile
            </button>
          </div>
        </div>

        {/* Hızlı Dönem Seçiciler ve Tarih Aralığı */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-500 font-semibold mr-1">Dönem:</span>
            {[
              { id: 'today', label: 'Bugün' },
              { id: '7d', label: 'Son 7 Gün' },
              { id: 'month', label: 'Bu Ay' },
              { id: 'year', label: 'Bu Yıl' },
              { id: 'all', label: 'Tüm Zamanlar' },
            ].map((p) => {
              const active = activeQuickRange === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyQuickRange(p.id)}
                  className={`px-2.5 py-1 rounded-md border font-medium transition ${
                    active
                      ? 'bg-[#0B2E59] text-white border-[#0B2E59] border-b-2 border-b-[#F37021] shadow-sm'
                      : 'bg-[#F8FAFC] hover:bg-[#0B2E59] text-slate-600 hover:text-white border-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <DateRangePicker
            dateFrom={dateFrom}
            dateTo={dateTo}
            onChange={(from, to) => {
              setDateFrom(from);
              setDateTo(to);
              setActiveQuickRange(from || to ? '' : 'all');
            }}
          />
        </div>
      </div>

      {/* Yükleme İskeleti, Boş Panel veya Widget Grid */}
      {loading && !dashboardData ? (
        <div className="grid grid-cols-12 gap-5">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="col-span-12 lg:col-span-6 bg-white p-6 rounded-xl border border-slate-200/80 space-y-4 animate-pulse"
            >
              <div className="h-5 w-1/3 bg-slate-200 rounded" />
              <div className="h-52 w-full bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      ) : dashboardData?.widgets?.length === 0 ? (
        <div className="bg-white rounded-2xl border-2 border-dashed border-slate-300 p-12 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center">
            <Layers size={24} className="text-[#0066B2]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-[#0B2E59]">
              Bu panelde henüz widget bulunmuyor
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Kayıtlı raporlarınızdan grafik, KPI kartı veya tablo seçip bu panele ekleyebilirsiniz.
            </p>
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={openWidgetPicker}
                className="px-4 py-2 bg-[#0066B2] hover:bg-[#0B2E59] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <Plus size={15} /> İlk Widget&apos;ı Ekle
              </button>
              {(user?.role === 'admin' || user?.role === 'analyst') && (
                <Link
                  to="/builder"
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition"
                >
                  Yeni Rapor Tasarla
                </Link>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-12 gap-5">
          {dashboardData?.widgets?.map((w, idx) => {
            const wVal = w.position?.w || 6;
            const widthLabel = wVal === 4 ? '1/3' : wVal === 12 ? 'Tam' : '1/2';
            const isTableView = Boolean(tableViewWidgets[w.widget_id]);
            const canToggleTable = w.report.chart_type !== 'table' && w.report.chart_type !== 'kpi';

            return (
              <div
                key={w.widget_id}
                className={`${getColSpanClass(wVal)} bg-white p-5 rounded-xl border ${
                  editMode
                    ? 'border-dashed border-[#0066B2] ring-2 ring-[#0066B2]/10'
                    : 'border-slate-200/90 hover:border-slate-300 shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:shadow-[0_4px_12px_rgba(15,23,42,0.06)]'
                } transition-all flex flex-col justify-between`}
              >
                <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="font-bold text-[#0B2E59] text-[15px] truncate">
                      {w.report.name}
                    </h3>

                    {w.report.datasource_name && (
                      <div className="relative group shrink-0">
                        <Info
                          size={14}
                          className="text-slate-300 group-hover:text-[#F37021] cursor-help transition"
                        />
                        <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-0 top-full mt-1.5 z-20 w-56 rounded-lg bg-[#0B2E59] text-white text-[11px] px-2.5 py-2 shadow-lg">
                          <div className="font-semibold text-sky-200">Veri Kaynağı</div>
                          <div className="truncate">{w.report.datasource_name}</div>
                          {w.report.description && (
                            <div className="text-slate-300 mt-1 line-clamp-2">{w.report.description}</div>
                          )}
                        </div>
                      </div>
                    )}

                    {isTableView && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-50 text-[#0066B2] shrink-0">
                        Tablo Görünümü
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!editMode && (
                      <>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openEditWidgetReport(w.report.id)}
                            title="Widget Raporunu ve Sorgusunu Düzenle"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[#0066B2] hover:bg-sky-50 transition"
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                        <ExportToolbar
                          reportId={w.report.id}
                          reportName={w.report.name}
                          data={w.data}
                          dateFrom={dateFrom}
                          dateTo={dateTo}
                          onExpand={() => setFocusedWidget(w)}
                          canToggleTable={canToggleTable}
                          isTableView={isTableView}
                          onToggleTable={() => toggleWidgetTable(w.widget_id)}
                        />
                      </>
                    )}

                    {canManage && editMode && (
                      <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg p-1">
                        <button
                          type="button"
                          onClick={() => handleMoveWidget(idx, -1)}
                          disabled={idx === 0}
                          title="Öne Taşı"
                          className="p-1 hover:bg-white rounded text-slate-600 hover:text-[#0B2E59] disabled:opacity-30"
                        >
                          <ArrowLeft size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveWidget(idx, 1)}
                          disabled={idx === dashboardData.widgets.length - 1}
                          title="Sona Taşı"
                          className="p-1 hover:bg-white rounded text-slate-600 hover:text-[#0B2E59] disabled:opacity-30"
                        >
                          <ArrowRight size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCycleWidth(w)}
                          title="Genişlik Değiştir (1/3 • 1/2 • Tam)"
                          className="px-1.5 py-1 hover:bg-white rounded text-[11px] font-bold text-[#0066B2] flex items-center gap-1"
                        >
                          <Columns2 size={13} /> {widthLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditWidgetReport(w.report.id)}
                          title="Widget Raporunu / Sorgusunu Düzenle"
                          className="p-1 hover:bg-amber-50 rounded text-amber-600 hover:text-amber-800"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveWidget(w.widget_id)}
                          title="Widget'ı Kaldır"
                          className="p-1 hover:bg-red-50 rounded text-slate-400 hover:text-[#C8102E]"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {w.error ? (
                  <div className="p-3 bg-red-50 text-[#C8102E] text-xs rounded-lg border border-red-200">
                    {w.error}
                  </div>
                ) : (
                  <ChartRenderer
                    chartType={w.report.chart_type}
                    data={w.data}
                    forceTable={isTableView}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* WIDGET KATALOG / EKLEME MODALI */}
      {showWidgetPicker && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex items-center justify-between border-b-2 border-[#F37021] shrink-0">
              <div>
                <h3 className="font-bold text-base">Panele Widget Ekle</h3>
                <p className="text-[11px] text-sky-200">
                  Hedef panel: <strong>{dashboardData?.title}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWidgetPicker(false)}
                className="text-white/80 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="relative flex-1 min-w-[200px]">
                <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  autoFocus
                  value={widgetSearch}
                  onChange={(e) => setWidgetSearch(e.target.value)}
                  placeholder="Rapor adı, birim veya grafik türü ara..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                />
              </div>

              <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-1 text-xs">
                <span className="text-slate-500 font-semibold px-1.5">Boyut:</span>
                {WIDTH_OPTIONS.map((opt) => (
                  <button
                    key={opt.w}
                    type="button"
                    onClick={() => setSelectedWidth(opt.w)}
                    className={`px-2.5 py-1 rounded-md font-semibold transition ${
                      selectedWidth === opt.w
                        ? 'bg-[#0B2E59] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {filteredReports.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-sm text-slate-500">Uygun kayıtlı rapor bulunamadı.</p>
                  {(user?.role === 'admin' || user?.role === 'analyst') && (
                    <Link
                      to="/builder"
                      onClick={() => setShowWidgetPicker(false)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0066B2] hover:underline"
                    >
                      Rapor Tasarımcısında yeni grafik oluştur
                    </Link>
                  )}
                </div>
              ) : (
                filteredReports.map((rep) => {
                  const meta = CHART_META[rep.chart_type] || CHART_META.bar;
                  const Icon = meta.icon;
                  const isAdding = addingReportId === rep.id;
                  const isScopedRep = rep.department_id !== null && rep.department_id !== undefined;
                  return (
                    <div
                      key={rep.id}
                      className="p-3.5 rounded-xl border border-slate-200 hover:border-[#0066B2] bg-white flex items-center justify-between gap-3 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-sky-50 border border-sky-100 flex items-center justify-center shrink-0">
                          <Icon size={18} className="text-[#0066B2]" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-[#0B2E59] truncate">{rep.name}</div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 mt-0.5">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                              {meta.label}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-semibold ${
                                isScopedRep
                                  ? 'bg-orange-50 text-[#C2410C]'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {getDepartmentName(rep.department_id)}
                            </span>
                            {rep.description && <span className="truncate">{rep.description}</span>}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isAdding}
                        onClick={() => handleAddWidget(rep)}
                        className="px-3.5 py-1.5 bg-[#0066B2] hover:bg-[#0B2E59] disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-1 shrink-0 transition"
                      >
                        <Plus size={14} /> {isAdding ? 'Ekleniyor...' : 'Ekle'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-6 py-3 border-t border-slate-100 bg-slate-50 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowWidgetPicker(false)}
                className="px-4 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PANEL BİLGİLERİNİ DÜZENLE MODALI */}
      {showEditBoardModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex items-center justify-between border-b-2 border-[#F37021]">
              <h3 className="font-bold text-base">Panel Bilgilerini Düzenle</h3>
              <button type="button" onClick={() => setShowEditBoardModal(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleUpdateBoard} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Panel Adı *</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                />
              </div>

              <DepartmentScopeSelect
                value={editDeptId}
                onChange={setEditDeptId}
                label="Birim Kapsamı (Erişim Yetkisi)"
              />

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Açıklama</label>
                <input
                  type="text"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowEditBoardModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#0B2E59] hover:bg-[#0066B2] text-white rounded-lg text-xs font-semibold"
                >
                  Kaydet
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PANEL SİLME ONAY MODALI */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="font-bold text-base text-[#0B2E59]">Paneli Silmek İstediğinize Emin misiniz?</h3>
            <p className="text-xs text-slate-600">
              <strong>&quot;{dashboardData?.title}&quot;</strong> paneli ve üzerindeki yerleşim kaldırılacak. Kayıtlı
              raporlarınız silinmez, başka panellerde kullanmaya devam edebilirsiniz.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={handleDeleteBoard}
                className="px-4 py-2 bg-[#C8102E] hover:bg-red-700 text-white rounded-lg text-xs font-semibold"
              >
                Evet, Paneli Sil
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAM EKRAN BRİFİNG MODALI */}
      {focusedWidget && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex items-center justify-between border-b-2 border-[#F37021]">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-[#FFB380] font-bold">
                  Samsun Büyükşehir Belediyesi • Brifing Görünümü
                </span>
                <h3 className="text-lg font-bold">{focusedWidget.report.name}</h3>
              </div>
              <div className="flex items-center gap-3">
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openEditWidgetReport(focusedWidget.report.id)}
                    className="px-3 py-1.5 bg-white/10 hover:bg-[#F37021] rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 transition"
                  >
                    <Pencil size={13} /> Raporu Düzenle
                  </button>
                )}
                <ExportToolbar
                  reportId={focusedWidget.report.id}
                  reportName={focusedWidget.report.name}
                  data={focusedWidget.data}
                  dateFrom={dateFrom}
                  dateTo={dateTo}
                  variant="modal"
                />
                <button
                  type="button"
                  onClick={() => setFocusedWidget(null)}
                  className="p-1.5 bg-white/10 hover:bg-[#C8102E] rounded-lg text-white transition"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="p-8 bg-white">
              <div className="min-h-[360px] flex flex-col justify-center">
                <ChartRenderer chartType={focusedWidget.report.chart_type} data={focusedWidget.data} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sağ Alt Toast Bildirimi */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#0B2E59] text-white px-4 py-3 rounded-xl shadow-xl border border-white/15 flex items-center gap-2.5 text-xs font-medium">
          <CheckCircle2 size={16} className="text-[#F37021]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}