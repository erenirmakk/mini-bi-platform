import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Columns2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Filter,
  GripVertical,
  Hash,
  Info,
  LayoutDashboard,
  Layers,
  LineChart,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Pencil,
  PieChart,
  Play,
  Plus,
  Radio,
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
import ChartRenderer, {
  ExportToolbar,
  formatDimensionValue,
  formatFieldLabel,
} from '../components/ChartRenderer';
import DateRangePicker from '../components/DateRangePicker';
import DepartmentScopeSelect from '../components/DepartmentScopeSelect';

const CHART_META = {
  bar: { label: 'Çubuk Grafik', icon: BarChart3, defaultW: 6 },
  line: { label: 'Çizgi Grafik', icon: LineChart, defaultW: 6 },
  pie: { label: 'Pasta Grafik', icon: PieChart, defaultW: 6 },
  samsun_map: { label: 'Samsun İlçe Haritası', icon: MapPin, defaultW: 6 },
  kpi: { label: 'KPI Kartı', icon: Hash, defaultW: 4 },
  table: { label: 'Veri Tablosu', icon: Table2, defaultW: 12 },
};

const WIDTH_OPTIONS = [
  { w: 4, label: '1/3 Kart' },
  { w: 6, label: '1/2 Yarım' },
  { w: 12, label: 'Tam Genişlik' },
];

const AUTO_REFRESH_OPTIONS = [
  { value: 0, label: 'Oto Yenileme: Kapalı' },
  { value: 30, label: 'Canlı: Her 30 Sn' },
  { value: 60, label: 'Canlı: Her 1 Dk' },
  { value: 300, label: 'Canlı: Her 5 Dk' },
];

const KIOSK_ROTATE_OPTIONS = [
  { value: 0, label: 'Sabit Pano' },
  { value: 30, label: '30 Sn Slayt' },
  { value: 60, label: '60 Sn Slayt' },
];

const PUBLISH_STATUS_META = {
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
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export default function Dashboard() {
  const { dashboardId } = useParams();
  const navigate = useNavigate();
  const { user, getDepartmentName, getDepartmentPath } = useAuth();
  const {
    dashboards,
    loadingDashboards,
    refreshDashboards,
    updateDashboard,
    updateDashboardStatus,
    deleteDashboard,
    setCreateModalOpen,
  } = useDashboards();

  const activeId = dashboardId ? Number(dashboardId) : dashboards[0]?.id ?? null;

  const [dashboardData, setDashboardData] = useState(null);
  const [allReports, setAllReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  // Canlı İzleme ve Kiosk Modu
  const [autoRefreshSec, setAutoRefreshSec] = useState(0);
  const [kioskMode, setKioskMode] = useState(false);
  const [kioskRotateSec, setKioskRotateSec] = useState(0);

  // Çapraz Filtreleme (Cross-Filter) ve Tıklama Modu
  const [interactionMode, setInteractionMode] = useState('cross_filter');
  const [crossFilters, setCrossFilters] = useState([]);

  // Düzenleme modu ve kart içi tablo görünümü
  const [editMode, setEditMode] = useState(false);
  const [tableViewWidgets, setTableViewWidgets] = useState({});
  const [draggedWidgetIdx, setDraggedWidgetIdx] = useState(null);
  const [dragOverWidgetIdx, setDragOverWidgetIdx] = useState(null);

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

  // Drill-Down (Detaya İnme) Modalı
  const [drillDownTarget, setDrillDownTarget] = useState(null);
  const [drillDownData, setDrillDownData] = useState(null);
  const [drillDownLoading, setDrillDownLoading] = useState(false);
  const [drillDownError, setDrillDownError] = useState('');
  const [drillDownSearch, setDrillDownSearch] = useState('');
  const [drillDownExporting, setDrillDownExporting] = useState(null);

  const [showEditBoardModal, setShowEditBoardModal] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDeptId, setEditDeptId] = useState(null);
  const [editStatus, setEditStatus] = useState('draft');
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [publishingReportId, setPublishingReportId] = useState(null);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [toast, setToast] = useState('');

  // Backend yetki politikasıyla birebir uyumlu rol/kapsam kontrolü
  const isEditorRole = user?.role === 'admin' || user?.role === 'analyst';
  const canManage =
    user?.role === 'admin' ||
    (user?.role === 'analyst' &&
      dashboardData != null &&
      (dashboardData.department_id !== null || dashboardData.created_by === user?.id));

  const triggerToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  useEffect(() => {
    if (!dashboardId && dashboards.length > 0) {
      navigate(`/dashboards/${dashboards[0].id}`, { replace: true });
    }
  }, [dashboardId, dashboards, navigate]);

  // Panel değiştiğinde düzenleme ve çapraz filtre durumunu sıfırla
  useEffect(() => {
    setEditMode(false);
    setTableViewWidgets({});
    setCrossFilters([]);
  }, [activeId]);

  const loadDashboard = useCallback(
    async (id, forceRefresh = false, silent = false) => {
      if (!id) return;
      if (!silent) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (dateFrom) params.append('global_date_from', dateFrom);
        if (dateTo) params.append('global_date_to', dateTo);
        if (forceRefresh) params.append('force_refresh', 'true');
        if (crossFilters.length > 0) {
          params.append(
            'cross_filters',
            JSON.stringify(
              crossFilters.map(({ column, value, source_widget_id }) => ({
                column,
                value,
                source_widget_id,
              }))
            )
          );
        }

        const { data } = await api.get(`/api/dashboards/${id}/load?${params.toString()}`);
        setDashboardData(data);
        setLastUpdated(new Date());
        if (forceRefresh && !silent) {
          triggerToast('Tüm panel verileri canlı kaynaktan yenilendi.');
        }
      } catch (err) {
        if (err.response?.status === 404 && !silent) {
          setDashboardData(null);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [dateFrom, dateTo, crossFilters]
  );

  useEffect(() => {
    if (activeId) loadDashboard(activeId);
    else setDashboardData(null);
  }, [activeId, loadDashboard]);

  // Canlı Otomatik Yenileme Zamanlayıcısı
  useEffect(() => {
    if (!activeId || autoRefreshSec <= 0 || editMode) return;
    const timer = setInterval(() => {
      loadDashboard(activeId, true, true);
    }, autoRefreshSec * 1000);
    return () => clearInterval(timer);
  }, [activeId, autoRefreshSec, editMode, loadDashboard]);

  // Kiosk Modu Slayt Geçişi
  useEffect(() => {
    if (!kioskMode || kioskRotateSec <= 0 || dashboards.length <= 1) return;
    const timer = setInterval(() => {
      const currIdx = dashboards.findIndex((d) => d.id === activeId);
      const nextIdx = currIdx >= 0 ? (currIdx + 1) % dashboards.length : 0;
      navigate(`/dashboards/${dashboards[nextIdx].id}`);
    }, kioskRotateSec * 1000);
    return () => clearInterval(timer);
  }, [kioskMode, kioskRotateSec, dashboards, activeId, navigate]);

  const enterKioskMode = () => {
    setEditMode(false);
    setKioskMode(true);
    if (autoRefreshSec === 0) setAutoRefreshSec(60);
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  };

  const exitKioskMode = useCallback(() => {
    setKioskMode(false);
    setKioskRotateSec(0);
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  // ESC tuşu hiyerarşisi: Önce Detay Modalı -> Sonra Tam Ekran Brifing -> En son Kiosk Modu
  useEffect(() => {
    if (!drillDownTarget && !focusedWidget && !kioskMode) return;
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (drillDownTarget) {
        setDrillDownTarget(null);
      } else if (focusedWidget) {
        setFocusedWidget(null);
      } else if (kioskMode) {
        exitKioskMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drillDownTarget, focusedWidget, kioskMode, exitKioskMode]);

  // --- Çapraz Filtre (Cross-Filter) Yönetimi ---
  const toggleCrossFilter = (widget, dimVal) => {
    if (dimVal === null || dimVal === undefined || String(dimVal).trim() === '') return;
    const column =
      widget.data?.dimension_label ||
      widget.report?.dimension_column ||
      widget.report?.query_config?.dimension_column;
    if (!column) return;

    setCrossFilters((prev) => {
      const existingIdx = prev.findIndex((cf) => cf.column === column);
      if (existingIdx >= 0) {
        const current = prev[existingIdx];
        if (String(current.value) === String(dimVal)) {
          return prev.filter((_, idx) => idx !== existingIdx);
        }
        const next = [...prev];
        next[existingIdx] = {
          column,
          value: dimVal,
          source_widget_id: widget.widget_id,
          source_report_name: widget.report.name,
        };
        return next;
      }
      return [
        ...prev,
        {
          column,
          value: dimVal,
          source_widget_id: widget.widget_id,
          source_report_name: widget.report.name,
        },
      ];
    });
  };

  const removeCrossFilter = (column) => {
    setCrossFilters((prev) => prev.filter((cf) => cf.column !== column));
  };

  const clearCrossFilters = () => {
    setCrossFilters([]);
  };

  // --- Grafik Üzerinden Detaya İnme (Drill-Down) ---
  const handleDrillDown = async (report, dimensionValue, widgetId = null) => {
    if (editMode) return;
    setDrillDownTarget({ report, dimensionValue, widgetId });
    setDrillDownData(null);
    setDrillDownError('');
    setDrillDownSearch('');
    setDrillDownLoading(true);

    try {
      const { data } = await api.post(`/api/reports/${report.id}/drilldown`, {
        dimension_value: dimensionValue,
        global_date_from: dateFrom || null,
        global_date_to: dateTo || null,
        limit: 250,
        cross_filters: crossFilters
          .filter((cf) => !widgetId || cf.source_widget_id !== widgetId)
          .map(({ column, value, source_widget_id }) => ({
            column,
            value,
            source_widget_id,
          })),
      });
      setDrillDownData(data);
    } catch (err) {
      setDrillDownError(err.response?.data?.detail || 'Detay kayıtları yüklenemedi.');
    } finally {
      setDrillDownLoading(false);
    }
  };

  const handleWidgetDataPointClick = (widget, dimVal) => {
    if (editMode) return;
    if (interactionMode === 'cross_filter') {
      toggleCrossFilter(widget, dimVal);
    } else {
      handleDrillDown(widget.report, dimVal, widget.widget_id);
    }
  };

  const handleExportDrillDown = async (format) => {
    if (!drillDownTarget || drillDownExporting) return;
    setDrillDownExporting(format);
    try {
      const res = await api.post(
        `/api/reports/${drillDownTarget.report.id}/drilldown/export?format=${format}`,
        {
          dimension_value: drillDownTarget.dimensionValue,
          global_date_from: dateFrom || null,
          global_date_to: dateTo || null,
          cross_filters: crossFilters
            .filter((cf) => cf.source_widget_id !== drillDownTarget?.widgetId)
            .map(({ column, value, source_widget_id }) => ({
              column,
              value,
              source_widget_id,
            })),
        },
        { responseType: 'blob' }
      );
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      const safeName = (drillDownTarget.report.name || 'detay')
        .replace(/[^\w\s-ğüşıöçĞÜŞİÖÇ]/gi, '')
        .trim();
      link.setAttribute('download', `${safeName}_detay.${format}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      triggerToast('Detay dışa aktarma sırasında hata oluştu.');
    } finally {
      setDrillDownExporting(null);
    }
  };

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

  const handleDropWidget = async (fromIdx, toIdx) => {
    setDraggedWidgetIdx(null);
    setDragOverWidgetIdx(null);
    if (fromIdx === null || toIdx === null || fromIdx === toIdx) return;

    const widgets = [...dashboardData.widgets];
    const [moved] = widgets.splice(fromIdx, 1);
    widgets.splice(toIdx, 0, moved);

    const layoutPayload = widgets.map((w, idx) => ({
      widget_id: w.widget_id,
      position: { ...w.position, x: (idx % 2) * 6, y: idx * 4 },
    }));

    setDashboardData((prev) => ({ ...prev, widgets }));
    await api.put(`/api/dashboards/${activeId}/layout`, layoutPayload);
    await loadDashboard(activeId);
    triggerToast('Widget sırası sürükle-bırak ile güncellendi.');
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
    setEditStatus(dashboardData?.status || 'draft');
    setShowEditBoardModal(true);
  };

  const handleUpdateBoard = async (e) => {
    e.preventDefault();
    if (!editTitle.trim() || !activeId) return;
    await updateDashboard(activeId, {
      title: editTitle.trim(),
      description: editDesc.trim(),
      department_id: editDeptId,
      status: editStatus,
    });
    setShowEditBoardModal(false);
    await loadDashboard(activeId);
    triggerToast('Panel bilgileri ve yayın durumu güncellendi.');
  };

  const handleQuickStatusChange = async (nextStatus) => {
    if (!activeId || statusUpdating || dashboardData?.status === nextStatus) return;
    setStatusUpdating(true);
    try {
      await updateDashboardStatus(activeId, nextStatus);
      await loadDashboard(activeId);
      const label = PUBLISH_STATUS_META[nextStatus]?.label || nextStatus;
      triggerToast(`Panel durumu "${label}" olarak güncellendi.`);
    } catch (err) {
      triggerToast(err.response?.data?.detail || 'Panel durumu güncellenemedi.');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handlePublishReport = async (reportId, reportName) => {
    if (!reportId || publishingReportId) return;
    setPublishingReportId(reportId);
    try {
      await api.patch(`/api/reports/${reportId}/status`, { status: 'published' });
      await loadDashboard(activeId);
      triggerToast(`"${reportName}" raporu yayına alındı.`);
    } catch (err) {
      triggerToast(err.response?.data?.detail || 'Rapor yayınlanamadı.');
    } finally {
      setPublishingReportId(null);
    }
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

  const filteredDrillDownRows =
    drillDownData?.rows && drillDownSearch.trim()
      ? drillDownData.rows.filter((row) =>
          Object.values(row).some((val) =>
            String(val ?? '')
              .toLocaleLowerCase('tr-TR')
              .includes(drillDownSearch.toLocaleLowerCase('tr-TR'))
          )
        )
      : drillDownData?.rows || [];

  if (!loadingDashboards && dashboards.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center max-w-xl mx-auto mt-10 shadow-sm space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-center">
          <LayoutDashboard size={28} className="text-[#0066B2]" />
        </div>
        <h2 className="text-xl font-extrabold text-[#0B2E59]">Henüz Bir Dashboard Oluşturulmamış</h2>
        <p className="text-sm text-slate-500">
          {isEditorRole
            ? 'Kendi analiz panelinizi oluşturun ve kayıtlı raporlarınızdan istediğiniz grafikleri widget olarak ekleyin.'
            : 'Birim kapsamınızda görüntülenebilecek bir gösterge paneli henüz tanımlanmamış.'}
        </p>
        {isEditorRole && (
          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="px-5 py-2.5 bg-[#0B2E59] hover:bg-[#0066B2] text-white rounded-xl text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition"
          >
            <Plus size={16} /> İlk Dashboard&apos;ını Oluştur
          </button>
        )}
      </div>
    );
  }

  const isScopedBoard =
    dashboardData?.department_id !== null && dashboardData?.department_id !== undefined;

  const wrapperClass = kioskMode
    ? 'fixed inset-0 z-40 bg-[#F1F5F9] overflow-y-auto p-5 sm:p-7 space-y-5'
    : 'space-y-5';

  const chartHint =
    interactionMode === 'cross_filter'
      ? 'Paneli çapraz filtrelemek için tıklayın'
      : 'Alt kayıtları incelemek için tıklayın';

  const unpublishedWidgets =
    canManage && dashboardData?.status === 'published'
      ? (dashboardData?.widgets || []).filter(
          (w) => w.report?.status && w.report.status !== 'published'
        )
      : [];

  return (
    <div className={wrapperClass}>
      {/* KİOSK / MAKAM EKRANI ÜST ÇUBUĞU */}
      {kioskMode ? (
        <div className="bg-[#0B2E59] text-white px-6 py-4 rounded-2xl shadow-lg border-b-4 border-b-[#F37021] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 flex items-center gap-2 shrink-0">
              <MonitorPlay size={18} className="text-[#F37021]" />
              <span className="text-xs font-extrabold tracking-wider uppercase text-sky-100">
                SBB Komuta Merkezi
              </span>
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                {dashboardData?.title || 'Panel Yükleniyor...'}
              </h1>
              <p className="text-xs text-sky-200 truncate">
                {dashboardData?.description || 'Samsun Büyükşehir Belediyesi Canlı Veri İzleme Ekranı'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {dashboards.length > 1 && (
              <div className="hidden xl:flex items-center gap-1 bg-white/10 p-1 rounded-xl">
                {dashboards.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => navigate(`/dashboards/${d.id}`)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                      d.id === activeId
                        ? 'bg-[#F37021] text-white shadow'
                        : 'text-sky-100 hover:bg-white/10'
                    }`}
                  >
                    {d.title}
                  </button>
                ))}
              </div>
            )}

            {dashboards.length > 1 && (
              <div className="flex items-center gap-1.5 bg-white/10 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs">
                <Play size={13} className="text-[#FFB380]" />
                <select
                  value={kioskRotateSec}
                  onChange={(e) => setKioskRotateSec(Number(e.target.value))}
                  className="bg-transparent text-white font-semibold focus:outline-none cursor-pointer"
                >
                  {KIOSK_ROTATE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} className="text-slate-900">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-1.5 bg-white/10 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs">
              <Radio
                size={13}
                className={autoRefreshSec > 0 ? 'text-emerald-400 animate-pulse' : 'text-slate-300'}
              />
              <select
                value={autoRefreshSec}
                onChange={(e) => setAutoRefreshSec(Number(e.target.value))}
                className="bg-transparent text-white font-semibold focus:outline-none cursor-pointer"
              >
                {AUTO_REFRESH_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} className="text-slate-900">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {lastUpdated && (
              <span className="text-xs text-sky-200 font-mono px-2">
                {lastUpdated.toLocaleTimeString('tr-TR', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
            )}

            <button
              type="button"
              onClick={exitKioskMode}
              className="px-3.5 py-2 rounded-xl bg-[#C8102E] hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 shadow transition"
            >
              <Minimize2 size={14} /> Kiosk Modundan Çık
            </button>
          </div>
        </div>
      ) : (
        /* STANDART ÜST KONTROL ÇUBUĞU */
        <div className="bg-white p-5 rounded-xl border border-slate-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-extrabold text-[#0B2E59] tracking-tight truncate">
                  {dashboardData?.title || 'Panel Yükleniyor...'}
                </h1>

                {dashboardData && (
                  <>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                        (PUBLISH_STATUS_META[dashboardData.status] || PUBLISH_STATUS_META.published).badgeClass
                      }`}
                    >
                      {(PUBLISH_STATUS_META[dashboardData.status] || PUBLISH_STATUS_META.published).label}
                    </span>

                    <span
                      title={getDepartmentPath(dashboardData.department_id)}
                      className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                        isScopedBoard
                          ? 'bg-orange-50 text-[#C2410C] border-orange-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      <Building2
                        size={11}
                        className={isScopedBoard ? 'text-[#F37021]' : 'text-slate-500'}
                      />
                      {getDepartmentName(dashboardData.department_id)}
                    </span>
                  </>
                )}

                {autoRefreshSec > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                    Canlı Akış ({autoRefreshSec < 60 ? `${autoRefreshSec} sn` : `${autoRefreshSec / 60} dk`})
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
                  {lastUpdated.toLocaleTimeString('tr-TR', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              )}

              <div
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition ${
                  autoRefreshSec > 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <Radio
                  size={13}
                  className={autoRefreshSec > 0 ? 'text-emerald-600 animate-pulse' : 'text-slate-400'}
                />
                <select
                  value={autoRefreshSec}
                  onChange={(e) => setAutoRefreshSec(Number(e.target.value))}
                  aria-label="Otomatik Yenileme Periyodu"
                  className="bg-transparent focus:outline-none cursor-pointer"
                >
                  {AUTO_REFRESH_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={enterKioskMode}
                title="Makam ve Çağrı Merkezi Ekranı (Tam Ekran Kiosk Modu)"
                className="px-3 py-2 bg-white hover:bg-slate-50 text-[#0B2E59] border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <Maximize2 size={13} className="text-[#F37021]" />
                <span className="hidden md:inline">Kiosk Modu</span>
              </button>

              {canManage && dashboardData && (
                <button
                  type="button"
                  disabled={statusUpdating}
                  onClick={() =>
                    handleQuickStatusChange(
                      dashboardData.status === 'published' ? 'draft' : 'published'
                    )
                  }
                  title={
                    dashboardData.status === 'published'
                      ? 'Paneli Taslağa Al (İzleyicilerden gizle)'
                      : 'Paneli Yayına Al (İzleyicilere aç)'
                  }
                  className={`px-3 py-2 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition disabled:opacity-50 ${
                    dashboardData.status === 'published'
                      ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {dashboardData.status === 'published' ? 'Taslağa Al' : 'Yayınla'}
                </button>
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
                    <Pencil size={13} /> Ayarlar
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
                    {editMode ? 'Bitir' : 'Yerleşim'}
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

          {/* Hızlı Dönem Seçiciler, Tıklama Modu ve Tarih Aralığı */}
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

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Grafik Tıklama Davranışı: Çapraz Filtre vs Detaya İn */}
              <div
                className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]"
                title="Grafik dilimine veya çubuğuna tıkladığınızda uygulanacak davranış"
              >
                <button
                  type="button"
                  onClick={() => setInteractionMode('cross_filter')}
                  className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition ${
                    interactionMode === 'cross_filter'
                      ? 'bg-[#F37021] text-white shadow-sm'
                      : 'text-slate-600 hover:text-[#0B2E59]'
                  }`}
                >
                  <Filter size={12} />
                  <span>Çapraz Filtre</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInteractionMode('drill_down')}
                  className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition ${
                    interactionMode === 'drill_down'
                      ? 'bg-[#0B2E59] text-white shadow-sm'
                      : 'text-slate-600 hover:text-[#0B2E59]'
                  }`}
                >
                  <Search size={12} />
                  <span>Detaya İn</span>
                </button>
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
        </div>
      )}

      {/* YAYINDAKİ PANELDE TASLAK/ARŞİV RAPOR UYARISI */}
      {!kioskMode && unpublishedWidgets.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-950 font-bold text-[10px]">
              Dikkat
            </span>
            <span>
              Bu panel <strong>Yayında</strong> ancak içindeki{' '}
              <strong>{unpublishedWidgets.length}</strong> rapor henüz yayınlanmamış (
              {unpublishedWidgets
                .map(
                  (uw) =>
                    `${uw.report.name} (${
                      (PUBLISH_STATUS_META[uw.report.status] || PUBLISH_STATUS_META.draft).label
                    })`
                )
                .join(', ')}
              ). Kurumsal izleyiciler bu kartları göremez.
            </span>
          </div>
          <button
            type="button"
            disabled={Boolean(publishingReportId)}
            onClick={async () => {
              for (const uw of unpublishedWidgets) {
                if (uw.report?.id) {
                  await api.patch(`/api/reports/${uw.report.id}/status`, { status: 'published' });
                }
              }
              await loadDashboard(activeId);
              triggerToast('Taslak raporlar yayına alındı.');
            }}
            className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold transition disabled:opacity-50"
          >
            Tümünü Yayınla
          </button>
        </div>
      )}

      {/* AKTİF ÇAPRAZ FİLTRE ÇUBUĞU */}
      {crossFilters.length > 0 && (
        <div className="bg-orange-50/90 border border-orange-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-[#C2410C]">
              <Filter size={14} className="text-[#F37021]" />
              Aktif Çapraz Filtreler:
            </span>
            {crossFilters.map((cf) => (
              <span
                key={cf.column}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-orange-300 text-[#0B2E59] font-semibold shadow-xs"
              >
                <span className="text-slate-500 font-medium">{formatFieldLabel(cf.column)}:</span>
                <span className="text-[#C2410C] font-bold">
                  {formatDimensionValue(cf.value, true)}
                </span>
                <button
                  type="button"
                  onClick={() => removeCrossFilter(cf.column)}
                  title="Bu filtreyi kaldır"
                  className="ml-0.5 p-0.5 rounded-full text-slate-400 hover:bg-orange-100 hover:text-[#C8102E] transition"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            {loading && <Loader2 size={14} className="animate-spin text-[#F37021]" />}
          </div>

          <button
            type="button"
            onClick={clearCrossFilters}
            className="px-3 py-1 rounded-lg bg-white hover:bg-[#C8102E] text-slate-700 hover:text-white border border-orange-200 text-xs font-semibold transition"
          >
            Tüm Filtreleri Temizle
          </button>
        </div>
      )}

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
          {canManage && !kioskMode && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={openWidgetPicker}
                className="px-4 py-2 bg-[#0066B2] hover:bg-[#0B2E59] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <Plus size={15} /> İlk Widget&apos;ı Ekle
              </button>
              {isEditorRole && (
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

            const sourceFilter = crossFilters.find((cf) => cf.source_widget_id === w.widget_id);
            const appliedCrossFilters = w.data?.applied_cross_filters || [];

            return (
              <div
                key={w.widget_id}
                draggable={Boolean(canManage && editMode)}
                onDragStart={() => setDraggedWidgetIdx(idx)}
                onDragOver={(e) => {
                  if (!canManage || !editMode) return;
                  e.preventDefault();
                  if (dragOverWidgetIdx !== idx) setDragOverWidgetIdx(idx);
                }}
                onDragLeave={() => {
                  if (dragOverWidgetIdx === idx) setDragOverWidgetIdx(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropWidget(draggedWidgetIdx, idx);
                }}
                onDragEnd={() => {
                  setDraggedWidgetIdx(null);
                  setDragOverWidgetIdx(null);
                }}
                className={`${getColSpanClass(wVal)} bg-white p-5 rounded-xl border ${
                  editMode
                    ? dragOverWidgetIdx === idx
                      ? 'border-dashed border-[#F37021] ring-2 ring-[#F37021]/30 bg-orange-50/20'
                      : 'border-dashed border-[#0066B2] ring-2 ring-[#0066B2]/10 cursor-grab active:cursor-grabbing'
                    : sourceFilter
                    ? 'border-[#F37021]/60 ring-2 ring-[#F37021]/15 shadow-sm'
                    : 'border-slate-200/90 hover:border-slate-300 shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:shadow-[0_4px_12px_rgba(15,23,42,0.06)]'
                } ${draggedWidgetIdx === idx ? 'opacity-50' : ''} transition-all flex flex-col justify-between`}
              >
                <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    {canManage && editMode && (
                      <span
                        title="Sıralamak için sürükleyip başka bir kartın üzerine bırakın"
                        className="p-1 rounded bg-sky-50 text-[#0066B2] border border-sky-200 shrink-0"
                      >
                        <GripVertical size={14} />
                      </span>
                    )}
                    <h3 className="font-bold text-[#0B2E59] text-[15px] truncate">
                      {w.report.name}
                    </h3>

                    {canManage && w.report?.status && w.report.status !== 'published' && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                        <span>
                          {(PUBLISH_STATUS_META[w.report.status] || PUBLISH_STATUS_META.draft).label}
                        </span>
                        {w.report.id && (
                          <button
                            type="button"
                            disabled={publishingReportId === w.report.id}
                            onClick={() => handlePublishReport(w.report.id, w.report.name)}
                            className="underline hover:text-emerald-700 font-semibold ml-0.5 disabled:opacity-50"
                          >
                            {publishingReportId === w.report.id ? '...' : 'Yayınla'}
                          </button>
                        )}
                      </span>
                    )}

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
                            <div className="text-slate-300 mt-1 line-clamp-2">
                              {w.report.description}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {sourceFilter && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F37021] text-white shrink-0">
                        <span>Seçili: {formatDimensionValue(sourceFilter.value, true)}</span>
                        <button
                          type="button"
                          onClick={() => removeCrossFilter(sourceFilter.column)}
                          className="hover:bg-white/20 rounded-full p-0.5"
                          title="Seçimi temizle"
                        >
                          <X size={10} />
                        </button>
                      </span>
                    )}

                    {appliedCrossFilters.length > 0 && (
                      <span
                        title={appliedCrossFilters
                          .map((f) => `${formatFieldLabel(f.column)}: ${formatDimensionValue(f.value, true)}`)
                          .join(' • ')}
                        className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-50 text-[#C2410C] border border-orange-200 shrink-0"
                      >
                        <Filter size={10} />
                        Filtrelendi
                      </span>
                    )}

                    {isTableView && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-50 text-[#0066B2] shrink-0">
                        Tablo Görünümü
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!editMode && (
                      <>
                        <button
                          type="button"
                          onClick={() => setFocusedWidget(w)}
                          title="Tam Ekran Brifing Görünümü"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#0B2E59] hover:bg-slate-100 transition"
                        >
                          <Maximize2 size={14} />
                        </button>
                        {canManage && !kioskMode && (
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
                          crossFilters={crossFilters.filter(
                            (cf) => cf.source_widget_id !== w.widget_id
                          )}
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
                    activeFilterValue={sourceFilter?.value ?? null}
                    interactionHint={chartHint}
                    onDataPointClick={
                      !editMode ? (dimVal) => handleWidgetDataPointClick(w, dimVal) : null
                    }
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
                  {isEditorRole && (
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
                            {rep.status && rep.status !== 'published' && (
                              <span
                                className={`px-1.5 py-0.5 rounded border font-semibold ${
                                  (PUBLISH_STATUS_META[rep.status] || PUBLISH_STATUS_META.draft).badgeClass
                                }`}
                              >
                                {(PUBLISH_STATUS_META[rep.status] || PUBLISH_STATUS_META.draft).label}
                              </span>
                            )}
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

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Yayın Durumu
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                >
                  <option value="draft">Taslak (Sadece Analist ve Yöneticiler)</option>
                  <option value="published">Yayında (Kurumsal İzleyiciler de Görür)</option>
                  <option value="archived">Arşiv (Gizli / Arşivlenmiş)</option>
                </select>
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
            <h3 className="font-bold text-base text-[#0B2E59]">
              Paneli Silmek İstediğinize Emin misiniz?
            </h3>
            <p className="text-xs text-slate-600">
              <strong>&quot;{dashboardData?.title}&quot;</strong> paneli ve üzerindeki yerleşim
              kaldırılacak. Kayıtlı raporlarınız silinmez, başka panellerde kullanmaya devam
              edebilirsiniz.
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
                  crossFilters={crossFilters.filter(
                    (cf) => cf.source_widget_id !== focusedWidget.widget_id
                  )}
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
                <ChartRenderer
                  chartType={focusedWidget.report.chart_type}
                  data={focusedWidget.data}
                  interactionHint="Alt kayıtları incelemek için tıklayın"
                  onDataPointClick={(dimVal) => handleDrillDown(focusedWidget.report, dimVal, focusedWidget.widget_id)}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DETAYA İNME (DRILL-DOWN) MODALI (Tam Ekran Brifing Modalının Üstünde: z-[60]) */}
      {drillDownTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-900/70 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-6xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[88vh] flex flex-col">
            <div className="bg-[#0B2E59] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#F37021] shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] uppercase tracking-widest text-[#FFB380] font-bold">
                    Detay Kayıt İncelemesi (Drill-Down)
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#F37021] text-white text-xs font-bold">
                    {formatDimensionValue(drillDownTarget.dimensionValue, true) || 'Boş Değer'}
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-bold truncate mt-0.5">
                  {drillDownTarget.report.name}
                </h3>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={!drillDownData?.rows?.length || Boolean(drillDownExporting)}
                  onClick={() => handleExportDrillDown('xlsx')}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  {drillDownExporting === 'xlsx' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <FileSpreadsheet size={14} className="text-emerald-300" />
                  )}
                  Excel
                </button>
                <button
                  type="button"
                  disabled={!drillDownData?.rows?.length || Boolean(drillDownExporting)}
                  onClick={() => handleExportDrillDown('csv')}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  {drillDownExporting === 'csv' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <FileText size={14} className="text-[#FFB380]" />
                  )}
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => setDrillDownTarget(null)}
                  className="p-1.5 bg-white/10 hover:bg-[#C8102E] rounded-lg text-white transition"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {drillDownData && (
              <div className="px-6 py-3 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={drillDownSearch}
                    onChange={(e) => setDrillDownSearch(e.target.value)}
                    placeholder="Detay kayıtları içinde ara..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0066B2]"
                  />
                </div>
                <div className="text-xs text-slate-600 font-medium">
                  Toplam <strong className="text-[#0B2E59]">{drillDownData.total_count}</strong> eşleşen kayıttan{' '}
                  <strong className="text-[#0066B2]">{filteredDrillDownRows.length}</strong> satır gösteriliyor
                </div>
              </div>
            )}

            <div className="overflow-auto flex-1">
              {drillDownLoading ? (
                <div className="p-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 size={24} className="animate-spin text-[#0066B2]" />
                  <span>Seçilen kategoriye ait alt kayıtlar getiriliyor...</span>
                </div>
              ) : drillDownError ? (
                <div className="p-6">
                  <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-[#C8102E]">
                    {drillDownError}
                  </div>
                </div>
              ) : filteredDrillDownRows.length === 0 ? (
                <div className="p-12 text-center text-xs text-slate-400">
                  Gösterilecek detay kaydı bulunamadı.
                </div>
              ) : (
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-700 border-b border-slate-200 sticky top-0 z-10">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold text-slate-400 w-10">#</th>
                      {drillDownData.columns.map((col) => (
                        <th
                          key={col.name}
                          className="px-3.5 py-2.5 font-bold text-[#0B2E59] whitespace-nowrap"
                        >
                          {formatFieldLabel(col.name)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDrillDownRows.map((row, rIdx) => (
                      <tr key={rIdx} className="odd:bg-white even:bg-slate-50/50 hover:bg-sky-50/60">
                        <td className="px-3.5 py-2 font-mono text-slate-400">{rIdx + 1}</td>
                        {drillDownData.columns.map((col) => {
                          const cellVal = row[col.name];
                          const strVal = cellVal === null || cellVal === undefined ? '' : String(cellVal);
                          const isUrl = /^https?:\/\//i.test(strVal);
                          return (
                            <td
                              key={col.name}
                              className={`px-3.5 py-2 ${
                                col.normalized_type === 'number'
                                  ? 'font-mono font-semibold text-[#0B2E59] whitespace-nowrap'
                                  : 'text-slate-700 max-w-xs truncate'
                              }`}
                              title={strVal}
                            >
                              {cellVal === null || cellVal === undefined || strVal === '' ? (
                                <span className="text-slate-300 italic">—</span>
                              ) : isUrl ? (
                                <a
                                  href={strVal}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[#0066B2] hover:text-[#F37021] font-semibold underline"
                                >
                                  Kaynağa Git <ExternalLink size={11} />
                                </a>
                              ) : col.normalized_type === 'number' && typeof cellVal === 'number' ? (
                                cellVal.toLocaleString('tr-TR', { maximumFractionDigits: 2 })
                              ) : (
                                strVal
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

      {/* Sağ Alt Toast Bildirimi */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-[70] bg-[#0B2E59] text-white px-4 py-3 rounded-xl shadow-xl border border-white/15 flex items-center gap-2.5 text-xs font-medium">
          <CheckCircle2 size={16} className="text-[#F37021]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}