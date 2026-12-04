import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line,
  PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, Legend
} from 'recharts';
import { Download, FileSpreadsheet, FileText, TrendingUp } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import api from '../api/client';

// SBB Kurumsal Grafik Renk Dizisi
const SBB_COLORS = ['#0B2E59', '#0066B2', '#00B4D8', '#C8102E', '#0284C7', '#475569', '#0D9488'];

const toPdfSafeText = (str) =>
  String(str || '')
    .replace(/Ğ/g, 'G').replace(/ğ/g, 'g')
    .replace(/Ü/g, 'U').replace(/ü/g, 'u')
    .replace(/Ş/g, 'S').replace(/ş/g, 's')
    .replace(/İ/g, 'I').replace(/ı/g, 'i')
    .replace(/Ö/g, 'O').replace(/ö/g, 'o')
    .replace(/Ç/g, 'C').replace(/ç/g, 'c');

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
    link.setAttribute('download', `SBB-VERI_${reportName || 'rapor'}.${format}`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handlePdfExport = () => {
    const doc = new jsPDF();
    // Kurumsal Üst Antet
    doc.setFillColor(11, 46, 89);
    doc.rect(0, 0, 210, 22, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(12);
    doc.text('SAMSUN BUYUKSEHIR BELEDIYESI | SBB-VERI', 14, 10);
    doc.setFontSize(9);
    doc.text('Kurumsal Veri Analitigi ve Raporlama Sistemi', 14, 16);

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(13);
    doc.text(toPdfSafeText(reportName || 'Kurumsal Rapor Ciktisi'), 14, 33);
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`Olusturma Tarihi: ${new Date().toLocaleString('tr-TR')}`, 14, 39);

    const rows = data?.rows || [];
    const dimLabel = toPdfSafeText(data?.dimension_label || 'Boyut');
    const metLabel = toPdfSafeText(data?.metric_label || 'Deger');

    const tableRows = rows.map((r) =>
      r.dimension_value !== undefined
        ? [toPdfSafeText(r.dimension_value), Number(r.metric_value).toLocaleString('tr-TR')]
        : [Number(r.metric_value).toLocaleString('tr-TR')]
    );
    const headers = rows[0]?.dimension_value !== undefined ? [[dimLabel, metLabel]] : [[metLabel]];

    autoTable(doc, {
      startY: 45,
      head: headers,
      body: tableRows,
      headStyles: { fillColor: [11, 46, 89] },
      alternateRowStyles: { fillColor: [244, 246, 249] },
    });
    doc.save(`SBB-VERI_${reportName || 'rapor'}.pdf`);
  };

  if (!reportId) return null;

  return (
    <div className="flex items-center gap-1">
      <button
        onClick={() => handleServerExport('csv')}
        title="CSV Olarak İndir"
        className="px-2 py-1 text-xs bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded flex items-center gap-1 text-slate-700 font-medium transition"
      >
        <Download size={12} /> CSV
      </button>
      <button
        onClick={() => handleServerExport('xlsx')}
        title="Excel Olarak İndir"
        className="px-2 py-1 text-xs bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded flex items-center gap-1 text-[#0066B2] font-medium transition"
      >
        <FileSpreadsheet size={12} /> Excel
      </button>
      <button
        onClick={handlePdfExport}
        title="Antetli PDF İndir"
        className="px-2 py-1 text-xs bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded flex items-center gap-1 text-[#C8102E] font-medium transition"
      >
        <FileText size={12} /> PDF
      </button>
    </div>
  );
}

export default function ChartRenderer({ chartType, data }) {
  if (!data || !data.rows) {
    return <div className="h-56 flex items-center justify-center text-slate-400 text-sm">Veri yükleniyor...</div>;
  }

  const rows = data.rows;
  if (rows.length === 0) {
    return <div className="h-56 flex items-center justify-center text-slate-400 text-sm">Seçili kriterlere uygun kayıt bulunamadı.</div>;
  }

  if (chartType === 'kpi') {
    const val = rows[0]?.metric_value ?? 0;
    return (
      <div className="h-48 flex flex-col items-center justify-center bg-gradient-to-br from-[#F8FAFC] via-white to-[#EFF6FF] rounded-xl border border-slate-200 border-l-4 border-l-[#0B2E59] p-6 relative overflow-hidden">
        <div className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-[#0066B2] font-bold mb-2">
          <TrendingUp size={15} />
          <span>{data.metric_label}</span>
        </div>
        <span className="text-4xl sm:text-5xl font-extrabold text-[#0B2E59] tracking-tight">
          {typeof val === 'number' ? val.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) : val}
        </span>
        <span className="mt-2 text-[11px] text-slate-400 font-medium">Kurumsal Performans Göstergesi</span>
      </div>
    );
  }

  if (chartType === 'table') {
    const hasDim = rows[0]?.dimension_value !== undefined;
    return (
      <div className="max-h-64 overflow-auto border border-slate-200 rounded-lg">
        <table className="w-full text-sm text-left">
          <thead className="bg-[#0B2E59] text-white sticky top-0 text-xs uppercase tracking-wider">
            <tr>
              {hasDim && <th className="px-3.5 py-2.5 font-semibold">{data.dimension_label}</th>}
              <th className="px-3.5 py-2.5 text-right font-semibold">{data.metric_label}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((r, i) => (
              <tr key={i} className="odd:bg-white even:bg-slate-50/70 hover:bg-sky-50/60 transition">
                {hasDim && <td className="px-3.5 py-2 font-medium text-slate-800">{String(r.dimension_value)}</td>}
                <td className="px-3.5 py-2 text-right font-mono font-semibold text-[#0B2E59]">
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
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis dataKey="dimension_value" tick={{ fontSize: 12, fill: '#475569' }} />
            <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
            <Tooltip
              contentStyle={{ borderRadius: '8px', borderColor: '#CBD5E1' }}
              formatter={(v) => Number(v).toLocaleString('tr-TR')}
            />
            <Bar dataKey="metric_value" name={data.metric_label} fill="#0B2E59" radius={[4, 4, 0, 0]} />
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
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis dataKey="dimension_value" tick={{ fontSize: 12, fill: '#475569' }} />
            <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
            <Tooltip
              contentStyle={{ borderRadius: '8px', borderColor: '#CBD5E1' }}
              formatter={(v) => Number(v).toLocaleString('tr-TR')}
            />
            <Line
              type="monotone"
              dataKey="metric_value"
              name={data.metric_label}
              stroke="#0066B2"
              strokeWidth={3}
              dot={{ r: 4, fill: '#0B2E59', strokeWidth: 2, stroke: '#fff' }}
              activeDot={{ r: 6, fill: '#C8102E' }}
            />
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
              outerRadius={82}
              label={({ dimension_value, percent }) => `${dimension_value} (${(percent * 100).toFixed(0)}%)`}
            >
              {rows.map((_, index) => (
                <Cell key={`cell-${index}`} fill={SBB_COLORS[index % SBB_COLORS.length]} />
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
