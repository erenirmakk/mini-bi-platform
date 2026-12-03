import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line,
  PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, Legend
} from 'recharts';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import api from '../api/client';

const COLORS = ['#2563eb', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899'];

export function ExportToolbar({ reportId, reportName, data, dateFrom, dateTo }) {
  const handleServerExport = async (format) => {
    const params = new URLSearchParams({ format });
    if (dateFrom) params.append('global_date_from', dateFrom);
    if (dateTo) params.append('global_date_to', dateTo);

    const res = await api.get(`/api/reports/${reportId}/export?${params.toString()}`, {
      responseType: 'blob',
    });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${reportName || 'rapor'}.${format}`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handlePdfExport = () => {
    const doc = new jsPDF();
    doc.setFontSize(14);
    doc.text(reportName || 'Rapor Ciktisi', 14, 18);
    doc.setFontSize(10);
    doc.text(`Olusturma: ${new Date().toLocaleString('tr-TR')}`, 14, 25);

    const rows = data?.rows || [];
    const dimLabel = data?.dimension_label || 'Boyut';
    const metLabel = data?.metric_label || 'Deger';

    const tableRows = rows.map((r) =>
      r.dimension_value !== undefined
        ? [String(r.dimension_value), Number(r.metric_value).toLocaleString('tr-TR')]
        : [Number(r.metric_value).toLocaleString('tr-TR')]
    );
    const headers = rows[0]?.dimension_value !== undefined ? [[dimLabel, metLabel]] : [[metLabel]];

    autoTable(doc, {
      startY: 32,
      head: headers,
      body: tableRows,
    });
    doc.save(`${reportName || 'rapor'}.pdf`);
  };

  if (!reportId) return null;

  return (
    <div className="flex items-center gap-1">
      <button
        onClick={() => handleServerExport('csv')}
        title="CSV İndir"
        className="px-2 py-1 text-xs bg-slate-100 hover:bg-slate-200 rounded flex items-center gap-1 text-slate-700"
      >
        <Download size={13} /> CSV
      </button>
      <button
        onClick={() => handleServerExport('xlsx')}
        title="Excel İndir"
        className="px-2 py-1 text-xs bg-emerald-50 hover:bg-emerald-100 rounded flex items-center gap-1 text-emerald-700"
      >
        <FileSpreadsheet size={13} /> Excel
      </button>
      <button
        onClick={handlePdfExport}
        title="PDF İndir"
        className="px-2 py-1 text-xs bg-rose-50 hover:bg-rose-100 rounded flex items-center gap-1 text-rose-700"
      >
        <FileText size={13} /> PDF
      </button>
    </div>
  );
}

export default function ChartRenderer({ chartType, data }) {
  if (!data || !data.rows) {
    return <div className="h-56 flex items-center justify-center text-slate-400 text-sm">Veri bekleniyor...</div>;
  }

  const rows = data.rows;
  if (rows.length === 0) {
    return <div className="h-56 flex items-center justify-center text-slate-400 text-sm">Seçili filtrelere uygun kayıt bulunamadı.</div>;
  }

  if (chartType === 'kpi') {
    const val = rows[0]?.metric_value ?? 0;
    return (
      <div className="h-48 flex flex-col items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-50 rounded-xl border border-blue-100 p-4">
        <span className="text-xs uppercase tracking-wider text-blue-600 font-semibold mb-2">
          {data.metric_label}
        </span>
        <span className="text-4xl font-extrabold text-slate-900">
          {typeof val === 'number' ? val.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) : val}
        </span>
      </div>
    );
  }

  if (chartType === 'table') {
    const hasDim = rows[0]?.dimension_value !== undefined;
    return (
      <div className="max-h-64 overflow-auto border rounded-lg">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-100 text-slate-700 sticky top-0">
            <tr>
              {hasDim && <th className="px-3 py-2">{data.dimension_label}</th>}
              <th className="px-3 py-2 text-right">{data.metric_label}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r, i) => (
              <tr key={i} className="hover:bg-slate-50">
                {hasDim && <td className="px-3 py-2 font-medium">{String(r.dimension_value)}</td>}
                <td className="px-3 py-2 text-right font-mono">
                  {typeof r.metric_value === 'number'
                    ? r.metric_value.toLocaleString('tr-TR', { maximumFractionDigits: 2 })
                    : r.metric_value}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (chartType === 'bar') {
    return (
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="dimension_value" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip formatter={(v) => Number(v).toLocaleString('tr-TR')} />
            <Bar dataKey="metric_value" name={data.metric_label} fill="#2563eb" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'line') {
    return (
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="dimension_value" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip formatter={(v) => Number(v).toLocaleString('tr-TR')} />
            <Line type="monotone" dataKey="metric_value" name={data.metric_label} stroke="#10b981" strokeWidth={2.5} dot={{ r: 4 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'pie') {
    return (
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={rows}
              dataKey="metric_value"
              nameKey="dimension_value"
              cx="50%"
              cy="50%"
              outerRadius={85}
              label={({ dimension_value, percent }) => `${dimension_value} (${(percent * 100).toFixed(0)}%)`}
            >
              {rows.map((_, index) => (
                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip formatter={(v) => Number(v).toLocaleString('tr-TR')} />
            <Legend />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return null;
}