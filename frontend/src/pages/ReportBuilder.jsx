import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import api from '../api/client';
import ChartRenderer from '../components/ChartRenderer';

export default function ReportBuilder() {
  const [datasources, setDatasources] = useState([]);
  const [selectedDsId, setSelectedDsId] = useState('');
  const [tables, setTables] = useState([]);
  const [selectedTableKey, setSelectedTableKey] = useState('');

  // Sorgu ve görsel ayarları
  const [reportName, setReportName] = useState('');
  const [description, setDescription] = useState('');
  const [chartType, setChartType] = useState('bar');
  const [metricCol, setMetricCol] = useState('');
  const [aggregation, setAggregation] = useState('SUM');
  const [dimensionCol, setDimensionCol] = useState('');
  const [dateCol, setDateCol] = useState('');
  const [sortBy, setSortBy] = useState('metric');
  const [sortDir, setSortDir] = useState('DESC');
  const [filters, setFilters] = useState([]);

  // Canlı önizleme durumu
  const [previewData, setPreviewData] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [saveMsg, setSaveMsg] = useState('');

  useEffect(() => {
    api.get('/api/datasources').then(({ data }) => {
      setDatasources(data);
      if (data.length > 0) setSelectedDsId(String(data[0].id));
    });
  }, []);

  useEffect(() => {
    if (!selectedDsId) return;
    api.get(`/api/datasources/${selectedDsId}/schema`).then(({ data }) => {
      setTables(data);
      if (data.length > 0) {
        const firstTbl = data[0];
        setSelectedTableKey(firstTbl.full_name);
        const numCol = firstTbl.columns.find((c) => c.normalized_type === 'number') || firstTbl.columns[0];
        const dimCol = firstTbl.columns.find((c) => c.normalized_type === 'text') || firstTbl.columns[0];
        const dtCol = firstTbl.columns.find((c) => c.normalized_type === 'date');
        setMetricCol(numCol?.name || '');
        setDimensionCol(dimCol?.name || '');
        setDateCol(dtCol?.name || '');
      }
    });
  }, [selectedDsId]);

  const currentTable = tables.find((t) => t.full_name === selectedTableKey);
  const columns = currentTable?.columns || [];

  // Ayarlar değiştiğinde önizlemeyi anında güncelle (300ms debounce)
  useEffect(() => {
    if (!selectedDsId || !currentTable || !metricCol) return;

    const timer = setTimeout(async () => {
      setPreviewError('');
      try {
        const validFilters = filters.filter((f) => f.column && f.value !== '');
        const { data } = await api.post('/api/reports/preview', {
          datasource_id: Number(selectedDsId),
          chart_type: chartType,
          query_config: {
            schema_name: currentTable.schema_name,
            table_name: currentTable.table_name,
            metric_column: metricCol,
            aggregation,
            dimension_column: chartType === 'kpi' ? null : dimensionCol || null,
            date_column: dateCol || null,
            filters: validFilters,
            sort_by: sortBy,
            sort_dir: sortDir,
            limit: 100,
          },
        });
        setPreviewData(data);
      } catch (err) {
        setPreviewError(err.response?.data?.detail || 'Önizleme oluşturulamadı.');
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [selectedDsId, selectedTableKey, chartType, metricCol, aggregation, dimensionCol, dateCol, sortBy, sortDir, filters]);

  const addFilter = () => {
    if (columns.length === 0) return;
    setFilters([...filters, { column: columns[0].name, operator: 'eq', value: '', value_end: '' }]);
  };

  const updateFilter = (idx, field, val) => {
    const next = [...filters];
    next[idx] = { ...next[idx], [field]: val };
    setFilters(next);
  };

  const handleSaveReport = async () => {
    if (!reportName.trim()) {
      setSaveMsg('Lütfen rapora bir ad verin.');
      return;
    }
    try {
      const validFilters = filters.filter((f) => f.column && f.value !== '');
      await api.post('/api/reports', {
        name: reportName,
        description,
        datasource_id: Number(selectedDsId),
        chart_type: chartType,
        query_config: {
          schema_name: currentTable.schema_name,
          table_name: currentTable.table_name,
          metric_column: metricCol,
          aggregation,
          dimension_column: chartType === 'kpi' ? null : dimensionCol || null,
          date_column: dateCol || null,
          filters: validFilters,
          sort_by: sortBy,
          sort_dir: sortDir,
          limit: 100,
        },
      });
      setSaveMsg('Rapor başarıyla kaydedildi! Dashboard ekranından widget olarak ekleyebilirsiniz.');
    } catch (err) {
      setSaveMsg(err.response?.data?.detail || 'Kayıt başarısız.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Sol Panel: Sorgu ve Görsel Tasarımcı */}
      <div className="lg:col-span-5 bg-white p-5 rounded-xl border shadow-sm space-y-4">
        <h2 className="text-lg font-bold text-slate-900 border-b pb-2">Rapor Tasarımcısı</h2>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Veri Kaynağı</label>
            <select
              value={selectedDsId}
              onChange={(e) => setSelectedDsId(e.target.value)}
              className="w-full px-2.5 py-2 border rounded-lg text-sm"
            >
              {datasources.map((ds) => (
                <option key={ds.id} value={ds.id}>{ds.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Tablo</label>
            <select
              value={selectedTableKey}
              onChange={(e) => setSelectedTableKey(e.target.value)}
              className="w-full px-2.5 py-2 border rounded-lg text-sm"
            >
              {tables.map((t) => (
                <option key={t.full_name} value={t.full_name}>{t.full_name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Ölçü Fonksiyonu</label>
            <select
              value={aggregation}
              onChange={(e) => setAggregation(e.target.value)}
              className="w-full px-2.5 py-2 border rounded-lg text-sm"
            >
              {['SUM', 'COUNT', 'AVG', 'MIN', 'MAX'].map((fn) => (
                <option key={fn} value={fn}>{fn}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Ölçü Alanı</label>
            <select
              value={metricCol}
              onChange={(e) => setMetricCol(e.target.value)}
              className="w-full px-2.5 py-2 border rounded-lg text-sm"
            >
              {columns.map((c) => (
                <option key={c.name} value={c.name}>{c.name} ({c.normalized_type})</option>
              ))}
            </select>
          </div>
        </div>

        {chartType !== 'kpi' && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Boyut (Gruplama Alanı)</label>
              <select
                value={dimensionCol}
                onChange={(e) => setDimensionCol(e.target.value)}
                className="w-full px-2.5 py-2 border rounded-lg text-sm"
              >
                {columns.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Sıralama</label>
              <div className="flex gap-1">
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="w-2/3 px-2 py-2 border rounded-lg text-xs">
                  <option value="metric">Ölçüye Göre</option>
                  <option value="dimension">Boyuta Göre</option>
                </select>
                <select value={sortDir} onChange={(e) => setSortDir(e.target.value)} className="w-1/3 px-2 py-2 border rounded-lg text-xs">
                  <option value="DESC">Azalan</option>
                  <option value="ASC">Artan</option>
                </select>
              </div>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Dashboard Ortak Tarih Filtresi Sütunu (Opsiyonel)
          </label>
          <select
            value={dateCol}
            onChange={(e) => setDateCol(e.target.value)}
            className="w-full px-2.5 py-2 border rounded-lg text-sm"
          >
            <option value="">-- Tarih sütunu seçilmedi --</option>
            {columns.filter((c) => c.normalized_type === 'date').map((c) => (
              <option key={c.name} value={c.name}>{c.name}</option>
            ))}
          </select>
        </div>

        {/* Dinamik Filtreler */}
        <div className="border-t pt-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-600">Filtre Koşulları</span>
            <button type="button" onClick={addFilter} className="text-xs text-blue-600 hover:underline flex items-center gap-1">
              <Plus size={13} /> Filtre Ekle
            </button>
          </div>
          <div className="space-y-2">
            {filters.map((f, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-1.5 bg-slate-50 p-2 rounded-lg border">
                <select
                  value={f.column}
                  onChange={(e) => updateFilter(idx, 'column', e.target.value)}
                  className="px-2 py-1 border rounded text-xs"
                >
                  {columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select>
                <select
                  value={f.operator}
                  onChange={(e) => updateFilter(idx, 'operator', e.target.value)}
                  className="px-2 py-1 border rounded text-xs"
                >
                  <option value="eq">=</option>
                  <option value="neq">!=</option>
                  <option value="gt">&gt;</option>
                  <option value="lt">&lt;</option>
                  <option value="between">Aralık</option>
                </select>
                <input
                  type="text"
                  placeholder="Değer"
                  value={f.value}
                  onChange={(e) => updateFilter(idx, 'value', e.target.value)}
                  className="w-24 px-2 py-1 border rounded text-xs"
                />
                {f.operator === 'between' && (
                  <input
                    type="text"
                    placeholder="Bitiş"
                    value={f.value_end || ''}
                    onChange={(e) => updateFilter(idx, 'value_end', e.target.value)}
                    className="w-24 px-2 py-1 border rounded text-xs"
                  />
                )}
                <button
                  type="button"
                  onClick={() => setFilters(filters.filter((_, i) => i !== idx))}
                  className="text-red-500 ml-auto p-1"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Görsel Tipi Seçimi */}
        <div className="border-t pt-3">
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">Görselleştirme Tipi</label>
          <div className="grid grid-cols-5 gap-1.5 text-xs">
            {[
              { id: 'bar', label: 'Çubuk' },
              { id: 'line', label: 'Çizgi' },
              { id: 'pie', label: 'Pasta' },
              { id: 'table', label: 'Tablo' },
              { id: 'kpi', label: 'KPI Kartı' },
            ].map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setChartType(v.id)}
                className={`py-2 rounded-lg font-medium border ${
                  chartType === v.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-700'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Sağ Panel: Canlı Önizleme & Kaydet */}
      <div className="lg:col-span-7 space-y-4">
        <div className="bg-white p-6 rounded-xl border shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-slate-800">Canlı Önizleme</h3>
            {previewData && (
              <span className="text-xs text-slate-400">
                {previewData.cached ? '⚡ Önbellekten' : '🔄 Canlı Sorgu'} ({previewData.execution_ms} ms)
              </span>
            )}
          </div>

          {previewError ? (
            <div className="p-4 bg-red-50 text-red-700 rounded-lg text-sm border border-red-200">{previewError}</div>
          ) : (
            <ChartRenderer chartType={chartType} data={previewData} />
          )}
        </div>

        <div className="bg-white p-5 rounded-xl border shadow-sm space-y-3">
          <h4 className="font-semibold text-slate-800 text-sm">Raporu Adlandır ve Kaydet</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Rapor Adı (Zorunlu)"
              value={reportName}
              onChange={(e) => setReportName(e.target.value)}
              className="px-3 py-2 border rounded-lg text-sm"
            />
            <input
              type="text"
              placeholder="Açıklama (Opsiyonel)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="px-3 py-2 border rounded-lg text-sm"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-emerald-700 font-medium">{saveMsg}</span>
            <button
              type="button"
              onClick={handleSaveReport}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold flex items-center gap-1.5"
            >
              <Save size={16} /> Raporu Kaydet
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}