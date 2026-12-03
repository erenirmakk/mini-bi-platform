import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Calendar, Layers, Plus, RefreshCw, Trash2, Maximize2 } from 'lucide-react';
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
      {/* Kurumsal Üst Kontrol Çubuğu ve Ortak Tarih Filtresi */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 border-l-4 border-l-[#0B2E59] shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-extrabold text-[#0B2E59] tracking-tight">
              {dashboardData?.title || 'Kurumsal Yönetim Paneli'}
            </h2>
            {dashboards.length > 1 && (
              <select
                value={activeId || ''}
                onChange={(e) => setActiveId(Number(e.target.value))}
                className="text-xs font-semibold bg-slate-100 border border-slate-300 text-[#0B2E59] rounded-lg px-2.5 py-1"
              >
                {dashboards.map((d) => (
                  <option key={d.id} value={d.id}>{d.title}</option>
                ))}
              </select>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {dashboardData?.description || 'Birim bazlı performans göstergeleri ve anlık veri izleme ekranı'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-[#F8FAFC] px-3 py-1.5 rounded-lg border border-slate-200 text-xs">
            <Calendar size={14} className="text-[#0077B6]" />
            <span className="font-semibold text-slate-700">Dönem:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="bg-white border border-slate-300 rounded px-2 py-1 text-slate-700"
            />
            <span className="text-slate-400">-</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="bg-white border border-slate-300 rounded px-2 py-1 text-slate-700"
            />
            {(dateFrom || dateTo) && (
              <button
                onClick={() => { setDateFrom(''); setDateTo(''); }}
                className="text-[#C8102E] font-semibold hover:underline ml-1"
              >
                Sıfırla
              </button>
            )}
          </div>

          <button
            onClick={() => loadDashboard(activeId, true)}
            className="px-3.5 py-2 bg-[#0B2E59] hover:bg-[#0077B6] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Verileri Yenile
          </button>
        </div>
      </div>

      {/* Widget Ekleme Çubuğu (Yönetici ve Veri Analisti) */}
      {canEdit && (
        <div className="bg-white border border-slate-200 p-3.5 rounded-xl shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0B2E59]">
            <Layers size={15} className="text-[#0077B6]" />
            <span>Panele Kayıtlı Rapor Bileşeni Ekle:</span>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={selectedReportToAdd}
              onChange={(e) => setSelectedReportToAdd(e.target.value)}
              className="px-3 py-1.5 bg-[#F8FAFC] border border-slate-300 rounded-lg text-xs font-medium text-slate-800"
            >
              {allReports.map((r) => (
                <option key={r.id} value={r.id}>{r.name} ({r.chart_type.toUpperCase()})</option>
              ))}
            </select>
            <button
              onClick={handleAddWidget}
              className="px-4 py-1.5 bg-[#0077B6] hover:bg-[#0B2E59] text-white rounded-lg text-xs font-semibold flex items-center gap-1 shadow-sm transition"
            >
              <Plus size={15} /> Bileşen Ekle
            </button>
          </div>
        </div>
      )}

      {/* Kurumsal Widget Grid */}
      <div className="grid grid-cols-12 gap-5">
        {dashboardData?.widgets?.map((w, idx) => {
          const colSpan = w.position?.w === 12 ? 'col-span-12' : 'col-span-12 lg:col-span-6';
          return (
            <div
              key={w.widget_id}
              className={`${colSpan} bg-white p-5 rounded-xl border border-slate-200 border-t-2 border-t-[#0077B6] shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3 mb-4">
                <div>
                  <h3 className="font-bold text-[#0B2E59] text-base">{w.report.name}</h3>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <span className="text-[11px] text-slate-500 font-medium">
                      Kaynak: <strong className="text-slate-700">{w.report.datasource_name}</strong>
                    </span>
                    {w.data && (
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                          w.data.cached
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-sky-50 text-[#0077B6] border border-sky-200'
                        }`}
                      >
                        {w.data.cached ? '⚡ Önbellek' : '● Canlı Sorgu'} ({w.data.execution_ms} ms)
                      </span>
                    )}
                  </div>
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
                    <div className="flex items-center gap-1 border-l border-slate-200 pl-1.5 ml-1">
                      <button
                        onClick={() => handleMoveWidget(idx, -1)}
                        title="Öne Taşı"
                        className="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-[#0B2E59]"
                      >
                        <ArrowLeft size={14} />
                      </button>
                      <button
                        onClick={() => handleMoveWidget(idx, 1)}
                        title="Sona Taşı"
                        className="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-[#0B2E59]"
                      >
                        <ArrowRight size={14} />
                      </button>
                      <button
                        onClick={() => handleToggleWidth(w)}
                        title="Genişlik Değiştir (Yarım / Tam)"
                        className="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-[#0B2E59]"
                      >
                        <Maximize2 size={14} />
                      </button>
                      <button
                        onClick={() => handleRemoveWidget(w.widget_id)}
                        title="Bileşeni Kaldır"
                        className="p-1 hover:bg-red-50 rounded text-slate-400 hover:text-[#C8102E]"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {w.error ? (
                <div className="p-3 bg-red-50 text-[#C8102E] text-xs rounded-lg border border-red-200">{w.error}</div>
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
