import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Calendar, Plus, RefreshCw, Trash2, Maximize2 } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import ChartRenderer, { ExportToolbar } from '../components/ChartRenderer';

export default function Dashboard() {
  const { user } = useAuth();
  const canEdit = user?.role === 'admin' || user?.role === 'analyst';

  const [dashboards, setDashboards] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [dashboardData, setDashboardData] = useState(null);
  const [allReports, setAllReports] = useState([]);
  const [selectedReportToAdd, setSelectedReportToAdd] = useState('');

  // Sayfa geneli ortak tarih filtresi
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(false);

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
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api.get('/api/dashboards').then(({ data }) => {
      setDashboards(data);
      if (data.length > 0) setActiveId(data[0].id);
    });
    if (canEdit) {
      api.get('/api/reports').then(({ data }) => {
        setAllReports(data);
        if (data.length > 0) setSelectedReportToAdd(String(data[0].id));
      });
    }
  }, [canEdit]);

  useEffect(() => {
    if (activeId) loadDashboard(activeId);
  }, [activeId, dateFrom, dateTo]);

  const handleAddWidget = async () => {
    if (!selectedReportToAdd || !activeId) return;
    await api.post(`/api/dashboards/${activeId}/widgets`, {
      report_id: Number(selectedReportToAdd),
      position: { x: 0, y: 99, w: 6, h: 4 },
    });
    loadDashboard(activeId);
  };

  const handleRemoveWidget = async (widgetId) => {
    await api.delete(`/api/dashboards/${activeId}/widgets/${widgetId}`);
    loadDashboard(activeId);
  };

  const handleMoveWidget = async (index, direction) => {
    const widgets = [...dashboardData.widgets];
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= widgets.length) return;

    [widgets[index], widgets[targetIdx]] = [widgets[targetIdx], widgets[index]];
    const layoutPayload = widgets.map((w, idx) => ({
      widget_id: w.widget_id,
      position: { ...w.position, x: (idx % 2) * 6, y: Math.floor(idx / 2) * 4 },
    }));
    await api.put(`/api/dashboards/${activeId}/layout`, layoutPayload);
    loadDashboard(activeId);
  };

  const handleToggleWidth = async (widget) => {
    const newW = widget.position.w === 12 ? 6 : 12;
    const layoutPayload = dashboardData.widgets.map((w) => ({
      widget_id: w.widget_id,
      position: w.widget_id === widget.widget_id ? { ...w.position, w: newW } : w.position,
    }));
    await api.put(`/api/dashboards/${activeId}/layout`, layoutPayload);
    loadDashboard(activeId);
  };

  return (
    <div className="space-y-6">
      {/* Üst Kontrol Çubuğu ve Ortak Tarih Filtresi */}
      <div className="bg-white p-4 rounded-xl border shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {dashboardData?.title || 'Dashboard'}
          </h2>
          <p className="text-xs text-slate-500">{dashboardData?.description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Sayfa Geneli Tarih Filtresi */}
          <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border text-xs">
            <Calendar size={14} className="text-blue-600" />
            <span className="font-semibold text-slate-600">Tarih Aralığı:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="bg-white border rounded px-2 py-1"
            />
            <span>-</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="bg-white border rounded px-2 py-1"
            />
            {(dateFrom || dateTo) && (
              <button
                onClick={() => { setDateFrom(''); setDateTo(''); }}
                className="text-red-500 hover:underline ml-1"
              >
                Temizle
              </button>
            )}
          </div>

          <button
            onClick={() => loadDashboard(activeId, true)}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 text-slate-700"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Yenile
          </button>
        </div>
      </div>

      {/* Widget Ekleme Çubuğu (Sadece Admin ve Analist) */}
      {canEdit && (
        <div className="bg-blue-50/70 border border-blue-100 p-3 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-blue-900">Dashboard'a Kayıtlı Rapor Ekle:</span>
          <div className="flex items-center gap-2">
            <select
              value={selectedReportToAdd}
              onChange={(e) => setSelectedReportToAdd(e.target.value)}
              className="px-3 py-1.5 bg-white border rounded-lg text-sm"
            >
              {allReports.map((r) => (
                <option key={r.id} value={r.id}>{r.name} ({r.chart_type})</option>
              ))}
            </select>
            <button
              onClick={handleAddWidget}
              className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold flex items-center gap-1"
            >
              <Plus size={16} /> Widget Ekle
            </button>
          </div>
        </div>
      )}

      {/* Widget Grid */}
      <div className="grid grid-cols-12 gap-5">
        {dashboardData?.widgets?.map((w, idx) => {
          const colSpan = w.position?.w === 12 ? 'col-span-12' : 'col-span-12 lg:col-span-6';
          return (
            <div key={w.widget_id} className={`${colSpan} bg-white p-5 rounded-xl border shadow-sm flex flex-col justify-between`}>
              <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-3 mb-4">
                <div>
                  <h3 className="font-bold text-slate-900">{w.report.name}</h3>
                  <span className="text-[11px] text-slate-400">
                    Kaynak: {w.report.datasource_name}
                    {w.data && ` • ${w.data.cached ? '⚡ Cache' : 'Canlı'} (${w.data.execution_ms} ms)`}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <ExportToolbar
                    reportId={w.report.id}
                    reportName={w.report.name}
                    data={w.data}
                    dateFrom={dateFrom}
                    dateTo={dateTo}
                  />

                  {canEdit && (
                    <div className="flex items-center gap-1 border-l pl-1.5 ml-1">
                      <button
                        onClick={() => handleMoveWidget(idx, -1)}
                        title="Öne Taşı"
                        className="p-1 hover:bg-slate-100 rounded text-slate-500"
                      >
                        <ArrowLeft size={14} />
                      </button>
                      <button
                        onClick={() => handleMoveWidget(idx, 1)}
                        title="Sona Taşı"
                        className="p-1 hover:bg-slate-100 rounded text-slate-500"
                      >
                        <ArrowRight size={14} />
                      </button>
                      <button
                        onClick={() => handleToggleWidth(w)}
                        title="Genişlik Değiştir (Yarım / Tam)"
                        className="p-1 hover:bg-slate-100 rounded text-slate-500"
                      >
                        <Maximize2 size={14} />
                      </button>
                      <button
                        onClick={() => handleRemoveWidget(w.widget_id)}
                        title="Widget'ı Çıkar"
                        className="p-1 hover:bg-red-50 rounded text-red-500"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {w.error ? (
                <div className="p-3 bg-red-50 text-red-700 text-xs rounded-lg">{w.error}</div>
              ) : (
                <ChartRenderer chartType={w.report.chart_type} data={w.data} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}