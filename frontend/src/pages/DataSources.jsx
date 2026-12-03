import { useEffect, useState } from 'react';
import { Database, FileUp, Globe, Plus, RefreshCw, Trash2, CheckCircle2, Eye, Edit3 } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function DataSources() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [sources, setSources] = useState([]);
  const [schemaPreview, setSchemaPreview] = useState(null);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });
  const [editingId, setEditingId] = useState(null);

  // Form durumları
  const [sourceType, setSourceType] = useState('postgresql');
  const [name, setName] = useState('');
  const [host, setHost] = useState('db');
  const [port, setPort] = useState('5432');
  const [database, setDatabase] = useState('minibi_db');
  const [username, setUsername] = useState('bi_readonly');
  const [secret, setSecret] = useState('');
  const [apiUrl, setApiUrl] = useState('https://jsonplaceholder.typicode.com/posts');
  const [dataPath, setDataPath] = useState('');
  const [file, setFile] = useState(null);

  const fetchSources = async () => {
    const { data } = await api.get('/api/datasources');
    setSources(data);
  };

  useEffect(() => {
    fetchSources();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setSecret('');
    setFile(null);
  };

  const handleTestConnection = async () => {
    setStatusMsg({ type: 'info', text: 'Bağlantı test ediliyor...' });
    try {
      const payload =
        sourceType === 'postgresql'
          ? {
              source_type: 'postgresql',
              connection_meta: { host, port: Number(port), database, username },
              secret,
            }
          : {
              source_type: 'rest_api',
              connection_meta: { url: apiUrl, data_path: dataPath },
              secret,
            };
      const { data } = await api.post('/api/datasources/test', payload);
      setStatusMsg({ type: 'success', text: data.message });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.response?.data?.detail || 'Bağlantı başarısız.' });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatusMsg({ type: '', text: '' });
    try {
      if (editingId) {
        const meta =
          sourceType === 'postgresql'
            ? { host, port: Number(port), database, username }
            : sourceType === 'rest_api'
            ? { url: apiUrl, data_path: dataPath }
            : undefined;
        await api.put(`/api/datasources/${editingId}`, { name, connection_meta: meta, secret });
        setStatusMsg({ type: 'success', text: 'Veri kaynağı güncellendi.' });
      } else if (sourceType === 'file') {
        const fd = new FormData();
        fd.append('name', name);
        fd.append('file', file);
        await api.post('/api/datasources/upload', fd);
        setStatusMsg({ type: 'success', text: 'Dosya yüklendi ve tabloya dönüştürüldü.' });
      } else {
        const meta =
          sourceType === 'postgresql'
            ? { host, port: Number(port), database, username }
            : { url: apiUrl, data_path: dataPath };
        await api.post('/api/datasources', { name, source_type: sourceType, connection_meta: meta, secret });
        setStatusMsg({ type: 'success', text: 'Veri kaynağı başarıyla eklendi.' });
      }
      resetForm();
      fetchSources();
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.response?.data?.detail || 'İşlem başarısız.' });
    }
  };

  const handleEditClick = (ds) => {
    setEditingId(ds.id);
    setSourceType(ds.source_type);
    setName(ds.name);
    setSecret('');
    if (ds.source_type === 'postgresql') {
      setHost(ds.connection_meta.host || '');
      setPort(String(ds.connection_meta.port || 5432));
      setDatabase(ds.connection_meta.database || '');
      setUsername(ds.connection_meta.username || '');
    } else if (ds.source_type === 'rest_api') {
      setApiUrl(ds.connection_meta.url || '');
      setDataPath(ds.connection_meta.data_path || '');
    }
  };

  const handleInspectSchema = async (ds) => {
    try {
      const { data } = await api.get(`/api/datasources/${ds.id}/schema`);
      setSchemaPreview({ name: ds.name, tables: data });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.response?.data?.detail || 'Şema okunamadı.' });
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Bu veri kaynağını silmek istediğinize emin misiniz?')) return;
    await api.delete(`/api/datasources/${id}`);
    fetchSources();
  };

  const handleTestExisting = async (id) => {
    try {
      const { data } = await api.post(`/api/datasources/${id}/test`);
      setStatusMsg({ type: 'success', text: data.message });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.response?.data?.detail || 'Test başarısız.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Veri Kaynağı Yönetimi</h2>
          <p className="text-sm text-slate-500">PostgreSQL, CSV/Excel ve REST API kaynaklarını bağlayın ve şemalarını keşfedin.</p>
        </div>
      </div>

      {statusMsg.text && (
        <div
          className={`p-3 rounded-lg text-sm border ${
            statusMsg.type === 'error'
              ? 'bg-red-50 text-red-700 border-red-200'
              : statusMsg.type === 'success'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-blue-50 text-blue-700 border-blue-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {isAdmin && (
        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b pb-3">
            <h3 className="font-semibold text-slate-800 flex items-center gap-2">
              <Plus size={18} className="text-blue-600" />
              {editingId ? 'Veri Kaynağını Düzenle' : 'Yeni Veri Kaynağı Ekle'}
            </h3>
            {!editingId && (
              <div className="flex gap-2">
                {[
                  { id: 'postgresql', label: 'PostgreSQL', icon: Database },
                  { id: 'file', label: 'CSV / Excel', icon: FileUp },
                  { id: 'rest_api', label: 'REST API (JSON)', icon: Globe },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSourceType(t.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border ${
                      sourceType === t.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-700'
                    }`}
                  >
                    <t.icon size={14} /> {t.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Kaynak Adı</label>
              <input
                type="text"
                required
                placeholder="Örn: Satış Veritabanı veya 2026 Bütçe Excel"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>

            {sourceType === 'postgresql' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Host</label>
                  <input type="text" required value={host} onChange={(e) => setHost(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Port</label>
                  <input type="number" required value={port} onChange={(e) => setPort(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Veritabanı Adı</label>
                  <input type="text" required value={database} onChange={(e) => setDatabase(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Kullanıcı Adı</label>
                  <input type="text" required value={username} onChange={(e) => setUsername(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Parola {editingId && '(Değiştirmek istemiyorsanız boş bırakın)'}
                  </label>
                  <input
                    type="password"
                    placeholder="•••••••• (Fernet ile şifrelenir)"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg text-sm"
                  />
                </div>
              </>
            )}

            {sourceType === 'rest_api' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">JSON Endpoint URL</label>
                  <input type="url" required value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">JSON Veri Yolu (Opsiyonel, örn: data.items)</label>
                  <input type="text" value={dataPath} onChange={(e) => setDataPath(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Bearer Token (Opsiyonel)</label>
                  <input type="password" placeholder="••••••••" value={secret} onChange={(e) => setSecret(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
                </div>
              </>
            )}

            {sourceType === 'file' && !editingId && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">CSV veya Excel Dosyası (.csv, .xlsx)</label>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  required
                  onChange={(e) => setFile(e.target.files[0])}
                  className="w-full text-sm border rounded-lg p-1.5"
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 pt-2">
            {sourceType !== 'file' && (
              <button
                type="button"
                onClick={handleTestConnection}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-sm font-medium"
              >
                Bağlantıyı Test Et
              </button>
            )}
            <button type="submit" className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold">
              {editingId ? 'Değişiklikleri Kaydet' : 'Kaynağı Kaydet'}
            </button>
            {editingId && (
              <button type="button" onClick={resetForm} className="px-4 py-2 text-sm text-slate-500 hover:text-slate-700">
                İptal
              </button>
            )}
          </div>
        </form>
      )}

      {/* Kayıtlı Kaynaklar Listesi */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sources.map((ds) => (
          <div key={ds.id} className="bg-white p-5 rounded-xl border shadow-sm flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                  {ds.source_type}
                </span>
                {ds.has_secret && (
                  <span className="text-xs text-emerald-600 font-medium">🔒 Şifreli Kimlik Bilgisi</span>
                )}
              </div>
              <h4 className="text-lg font-bold text-slate-900 mt-2">{ds.name}</h4>
              <p className="text-xs text-slate-500 mt-1 font-mono truncate">
                {JSON.stringify(ds.connection_meta)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-3 border-t">
              {user?.role !== 'viewer' && (
                <button
                  onClick={() => handleInspectSchema(ds)}
                  className="px-3 py-1.5 text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg font-medium flex items-center gap-1"
                >
                  <Eye size={14} /> Şema Keşfet
                </button>
              )}
              {isAdmin && (
                <>
                  <button
                    onClick={() => handleTestExisting(ds.id)}
                    className="px-3 py-1.5 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium flex items-center gap-1"
                  >
                    <CheckCircle2 size={14} /> Test Et
                  </button>
                  {ds.source_type === 'rest_api' && (
                    <button
                      onClick={async () => {
                        await api.post(`/api/datasources/${ds.id}/sync`);
                        setStatusMsg({ type: 'success', text: 'API verisi senkronize edildi.' });
                        fetchSources();
                      }}
                      className="px-3 py-1.5 text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg font-medium flex items-center gap-1"
                    >
                      <RefreshCw size={14} /> Senkronize Et
                    </button>
                  )}
                  <button
                    onClick={() => handleEditClick(ds)}
                    className="px-3 py-1.5 text-xs bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-lg font-medium flex items-center gap-1"
                  >
                    <Edit3 size={14} /> Düzenle
                  </button>
                  <button
                    onClick={() => handleDelete(ds.id)}
                    className="px-3 py-1.5 text-xs bg-red-50 hover:bg-red-100 text-red-700 rounded-lg font-medium flex items-center gap-1 ml-auto"
                  >
                    <Trash2 size={14} /> Sil
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Otomatik Şema Keşfi Paneli */}
      {schemaPreview && (
        <div className="bg-white p-6 rounded-xl border border-indigo-200 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-indigo-900">
              Otomatik Keşfedilen Şema: {schemaPreview.name}
            </h3>
            <button onClick={() => setSchemaPreview(null)} className="text-xs text-slate-500 hover:text-slate-800">
              Kapat ✕
            </button>
          </div>
          <div className="space-y-4">
            {schemaPreview.tables.map((tbl) => (
              <div key={tbl.full_name} className="border rounded-lg p-4 bg-slate-50">
                <div className="font-mono text-sm font-bold text-slate-800 mb-2">{tbl.full_name}</div>
                <div className="flex flex-wrap gap-2">
                  {tbl.columns.map((col) => (
                    <span
                      key={col.name}
                      className="px-2.5 py-1 bg-white border rounded text-xs flex items-center gap-1.5"
                    >
                      <span className="font-semibold text-slate-800">{col.name}</span>
                      <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {col.normalized_type}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}