import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Edit3,
  Eye,
  FileUp,
  Globe,
  Newspaper,
  Plus,
  RefreshCw,
  Server,
  Shield,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

const TYPE_BADGES = {
  postgresql: { label: 'PostgreSQL', color: 'bg-[#0B2E59]/10 text-[#0B2E59] border-[#0B2E59]/20' },
  file: { label: 'Excel / CSV', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  rest_api: { label: 'REST API', color: 'bg-sky-50 text-[#0066B2] border-sky-200' },
  news_web: { label: 'Haber / Web İzleme', color: 'bg-purple-50 text-purple-700 border-purple-200' },
};

export default function DataSources() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [sources, setSources] = useState([]);
  const [schemaPreview, setSchemaPreview] = useState(null);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });
  const [editingId, setEditingId] = useState(null);
  const [syncingId, setSyncingId] = useState(null);

  // Form durumları
  const [sourceType, setSourceType] = useState('postgresql');
  const [name, setName] = useState('');
  const [host, setHost] = useState('db');
  const [port, setPort] = useState('5432');
  const [database, setDatabase] = useState('minibi_db');
  const [username, setUsername] = useState('bi_readonly');
  const [secret, setSecret] = useState('');
  const [apiUrl, setApiUrl] = useState('http://backend:8000/api/external-feed');
  const [dataPath, setDataPath] = useState('');
  const [file, setFile] = useState(null);

  // Haber / Web İzleme form durumları
  const [newsUrls, setNewsUrls] = useState('');
  const [keywords, setKeywords] = useState('');
  const [excludeKeywords, setExcludeKeywords] = useState('');
  const [matchMode, setMatchMode] = useState('any');
  const [searchScope, setSearchScope] = useState('title_and_summary');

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
    setNewsUrls('');
    setKeywords('');
    setExcludeKeywords('');
    setMatchMode('any');
    setSearchScope('title_and_summary');
  };

  const buildMeta = () => {
    if (sourceType === 'postgresql') {
      return { host, port: Number(port), database, username };
    }
    if (sourceType === 'rest_api') {
      return { url: apiUrl, data_path: dataPath };
    }
    if (sourceType === 'news_web') {
      return {
        urls: newsUrls,
        keywords,
        exclude_keywords: excludeKeywords,
        match_mode: matchMode,
        search_scope: searchScope,
      };
    }
    return undefined;
  };

  const handleTestConnection = async () => {
    setStatusMsg({ type: 'info', text: 'Bağlantı ve veri akışı doğrulanıyor...' });
    try {
      const payload = {
        source_type: sourceType,
        connection_meta: buildMeta(),
        secret: sourceType === 'news_web' ? null : secret,
      };
      const { data } = await api.post('/api/datasources/test', payload);
      setStatusMsg({ type: 'success', text: data.message });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.response?.data?.detail || 'Bağlantı başarısız.' });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatusMsg({ type: 'info', text: 'Kaynak kaydediliyor ve veriler işleniyor...' });
    try {
      if (editingId) {
        await api.put(`/api/datasources/${editingId}`, {
          name,
          connection_meta: buildMeta(),
          secret: sourceType === 'news_web' ? null : secret,
        });
        setStatusMsg({ type: 'success', text: 'Veri kaynağı bilgileri güncellendi.' });
      } else if (sourceType === 'file') {
        const fd = new FormData();
        fd.append('name', name);
        fd.append('file', file);
        await api.post('/api/datasources/upload', fd);
        setStatusMsg({ type: 'success', text: 'Dosya başarıyla yüklendi ve analiz tablosuna dönüştürüldü.' });
      } else {
        await api.post('/api/datasources', {
          name,
          source_type: sourceType,
          connection_meta: buildMeta(),
          secret: sourceType === 'news_web' ? null : secret,
        });
        setStatusMsg({ type: 'success', text: 'Yeni veri kaynağı sisteme eklendi ve analiz tablosu oluşturuldu.' });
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
    } else if (ds.source_type === 'news_web') {
      const u = ds.connection_meta.urls || ds.connection_meta.url || '';
      setNewsUrls(Array.isArray(u) ? u.join('\n') : u);
      setKeywords(ds.connection_meta.keywords || '');
      setExcludeKeywords(ds.connection_meta.exclude_keywords || '');
      setMatchMode(ds.connection_meta.match_mode || 'any');
      setSearchScope(ds.connection_meta.search_scope || 'title_and_summary');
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
    if (!window.confirm('Bu veri kaynağını kalıcı olarak silmek istediğinize emin misiniz?')) return;
    await api.delete(`/api/datasources/${id}`);
    fetchSources();
  };

  const handleTestExisting = async (id) => {
    setStatusMsg({ type: 'info', text: 'Kaynak test ediliyor...' });
    try {
      const { data } = await api.post(`/api/datasources/${id}/test`);
      setStatusMsg({ type: 'success', text: data.message });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.response?.data?.detail || 'Test başarısız.' });
    }
  };

  const handleSync = async (ds) => {
    setSyncingId(ds.id);
    setStatusMsg({ type: 'info', text: `"${ds.name}" güncelleniyor...` });
    try {
      const { data } = await api.post(`/api/datasources/${ds.id}/sync`);
      const count = data.connection_meta?.row_count ?? 0;
      setStatusMsg({ type: 'success', text: `"${ds.name}" senkronize edildi (${count} kayıt).` });
      fetchSources();
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.response?.data?.detail || 'Senkronizasyon başarısız.' });
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Üst Kurumsal Başlık */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 border-l-4 border-l-[#0B2E59] shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-[#0B2E59] tracking-tight">
            Kurumsal Veri Kaynağı Yönetimi
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            PostgreSQL veritabanlarını, Excel/CSV tablolarını, REST API servislerini ve haber/web takip kaynaklarını entegre edin.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 bg-[#F8FAFC] px-3 py-1.5 rounded-lg border border-slate-200">
          <Server size={14} className="text-[#0066B2]" />
          <span>Toplam {sources.length} Aktif Kaynak</span>
        </div>
      </div>

      {statusMsg.text && (
        <div
          className={`p-3.5 rounded-xl text-xs font-medium border flex items-center justify-between ${
            statusMsg.type === 'error'
              ? 'bg-red-50 text-[#C8102E] border-red-200'
              : statusMsg.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-sky-50 text-[#0B2E59] border-sky-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMsg.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{statusMsg.text}</span>
          </div>
          <button onClick={() => setStatusMsg({ type: '', text: '' })} className="opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {isAdmin && (
        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <h3 className="font-bold text-[#0B2E59] flex items-center gap-2 text-sm">
              <Plus size={17} className="text-[#0066B2]" />
              <span>{editingId ? 'Veri Kaynağı Bağlantısını Düzenle' : 'Yeni Veri Kaynağı Tanımla'}</span>
            </h3>

            {!editingId && (
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'postgresql', label: 'PostgreSQL', icon: Database },
                  { id: 'file', label: 'CSV / Excel Dosyası', icon: FileUp },
                  { id: 'rest_api', label: 'REST API (JSON)', icon: Globe },
                  { id: 'news_web', label: 'Haber / Web İzleme', icon: Newspaper },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSourceType(t.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition ${
                      sourceType === t.id
                        ? 'bg-[#0B2E59] text-white border-[#0B2E59] shadow-sm'
                        : 'bg-[#F8FAFC] text-slate-600 border-slate-200 hover:border-[#0066B2] hover:text-[#0B2E59]'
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kaynak Adı *</label>
              <input
                type="text"
                required
                placeholder={
                  sourceType === 'news_web'
                    ? 'Örn: Samsun Yerel Basın Gündem Takibi'
                    : 'Örn: Ulaşım Dairesi Hat Verisi veya 2026 Bütçe Tablosu'
                }
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
              />
            </div>

            {sourceType === 'postgresql' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Sunucu Adresi (Host)</label>
                  <input type="text" required value={host} onChange={(e) => setHost(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Port</label>
                  <input type="number" required value={port} onChange={(e) => setPort(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Veritabanı Adı</label>
                  <input type="text" required value={database} onChange={(e) => setDatabase(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Salt Okunur Kullanıcı</label>
                  <input type="text" required value={username} onChange={(e) => setUsername(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parola {editingId && '(Değiştirmek istemiyorsanız boş bırakın)'}
                  </label>
                  <input
                    type="password"
                    placeholder="•••••••• (Fernet AES ile şifrelenir)"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  />
                </div>
              </>
            )}

            {sourceType === 'rest_api' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">JSON Servis URL</label>
                  <input type="url" required value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">JSON Veri Kökü (Opsiyonel, örn: data.items)</label>
                  <input type="text" value={dataPath} onChange={(e) => setDataPath(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">API Anahtarı / Bearer Token (Opsiyonel)</label>
                  <input type="password" placeholder="••••••••" value={secret} onChange={(e) => setSecret(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg" />
                </div>
              </>
            )}

            {sourceType === 'news_web' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Filtrelenecek Anahtar Kelimeler (Virgülle ayırın)
                  </label>
                  <input
                    type="text"
                    placeholder="Örn: tramvay, Atakum, asfalt, su kesintisi (boşsa tüm haberler)"
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Haber Sitesi veya RSS Adresleri * (Birden fazla siteyi alt alta yazabilirsiniz)
                  </label>
                  <textarea
                    rows={3}
                    required
                    placeholder={'https://www.samsunhaber.com\nhttps://www.aa.com.tr/tr/rss/default?cat=guncel'}
                    value={newsUrls}
                    onChange={(e) => setNewsUrls(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#F8FAFC] border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#0066B2]/25 focus:border-[#0066B2] outline-none"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Düz haber sitesi adresi girdiğinizde sistem RSS akışını otomatik keşfeder; RSS yoksa sayfa başlıklarını tarar.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hariç Tutulacak Kelimeler (Opsiyonel)
                  </label>
                  <input
                    type="text"
                    placeholder="Örn: magazin, transfer, burç"
                    value={excludeKeywords}
                    onChange={(e) => setExcludeKeywords(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Eşleşme Kuralı</label>
                    <select
                      value={matchMode}
                      onChange={(e) => setMatchMode(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    >
                      <option value="any">Herhangi Biri (VEYA)</option>
                      <option value="all">Hepsi Geçmeli (VE)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Arama Alanı</label>
                    <select
                      value={searchScope}
                      onChange={(e) => setSearchScope(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg"
                    >
                      <option value="title_and_summary">Başlık + Özet</option>
                      <option value="title_only">Sadece Başlık</option>
                    </select>
                  </div>
                </div>
              </>
            )}

            {sourceType === 'file' && !editingId && (
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Veri Dosyası Seçin (.csv, .xlsx, .xls)
                </label>
                <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 hover:border-[#0066B2] bg-[#F8FAFC] hover:bg-sky-50/40 rounded-xl p-5 cursor-pointer transition">
                  <UploadCloud size={26} className="text-[#0066B2] mb-1.5" />
                  <span className="text-xs font-semibold text-slate-700">
                    {file ? `Seçilen Dosya: ${file.name} (${(file.size / 1024).toFixed(1)} KB)` : 'Dosya seçmek için tıklayın veya sürükleyip bırakın'}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-0.5">
                    Otomatik tip algılama ile PostgreSQL analiz tablosuna aktarılır
                  </span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    required
                    onChange={(e) => setFile(e.target.files[0])}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 pt-2 border-t border-slate-100">
            {sourceType !== 'file' && (
              <button
                type="button"
                onClick={handleTestConnection}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold transition"
              >
                {sourceType === 'news_web' ? 'Haberleri Test Et' : 'Bağlantıyı Doğrula'}
              </button>
            )}
            <button
              type="submit"
              className="px-5 py-2 bg-[#0B2E59] hover:bg-[#0066B2] text-white rounded-lg text-xs font-semibold shadow-sm transition"
            >
              {editingId ? 'Değişiklikleri Kaydet' : 'Kaynağı Kaydet'}
            </button>
            {editingId && (
              <button type="button" onClick={resetForm} className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800">
                Vazgeç
              </button>
            )}
          </div>
        </form>
      )}

      {/* Kayıtlı Veri Kaynakları Kartları */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sources.map((ds) => {
          const badge = TYPE_BADGES[ds.source_type] || {
            label: ds.source_type,
            color: 'bg-slate-100 text-slate-700 border-slate-200',
          };
          return (
            <div
              key={ds.id}
              className="bg-white p-5 rounded-xl border border-slate-200 border-t-2 border-t-[#0B2E59] shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full border ${badge.color}`}>
                    {badge.label}
                  </span>
                  <div className="flex items-center gap-2">
                    {ds.connection_meta?.row_count !== undefined && (
                      <span className="text-[11px] text-slate-500 font-semibold">
                        {ds.connection_meta.row_count} kayıt
                      </span>
                    )}
                    {ds.has_secret && (
                      <span className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
                        <Shield size={12} /> Şifreli
                      </span>
                    )}
                  </div>
                </div>
                <h4 className="text-base font-bold text-[#0B2E59] mt-2.5">{ds.name}</h4>

                {ds.source_type === 'news_web' ? (
                  <div className="mt-2 space-y-1.5 text-xs bg-[#F8FAFC] p-2.5 rounded-lg border border-slate-100">
                    <div className="text-slate-600 truncate">
                      <span className="font-semibold text-slate-700">Filtre:</span>{' '}
                      {ds.connection_meta?.keywords ? ds.connection_meta.keywords : 'Tüm haberler (filtresiz)'}
                    </div>
                    <div className="text-slate-500 font-mono text-[11px] truncate">
                      {String(ds.connection_meta?.urls || '').replace(/\n/g, ', ')}
                    </div>
                    {ds.connection_meta?.last_synced_at && (
                      <div className="text-[11px] text-slate-400">
                        Son güncelleme (UTC): {ds.connection_meta.last_synced_at}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 mt-1 font-mono bg-[#F8FAFC] px-2.5 py-1.5 rounded border border-slate-100 truncate">
                    {JSON.stringify(ds.connection_meta)}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                {user?.role !== 'viewer' && (
                  <button
                    onClick={() => handleInspectSchema(ds)}
                    className="px-3 py-1.5 text-xs bg-sky-50 hover:bg-sky-100 text-[#0066B2] border border-sky-200 rounded-lg font-semibold flex items-center gap-1 transition"
                  >
                    <Eye size={13} /> Şema Keşfet
                  </button>
                )}
                {isAdmin && (
                  <>
                    <button
                      onClick={() => handleTestExisting(ds.id)}
                      className="px-3 py-1.5 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold flex items-center gap-1 transition"
                    >
                      <CheckCircle2 size={13} /> Test
                    </button>
                    {(ds.source_type === 'rest_api' || ds.source_type === 'news_web') && (
                      <button
                        disabled={syncingId === ds.id}
                        onClick={() => handleSync(ds)}
                        className="px-3 py-1.5 text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg font-semibold flex items-center gap-1 transition disabled:opacity-50"
                      >
                        <RefreshCw size={13} className={syncingId === ds.id ? 'animate-spin' : ''} /> Senkronize Et
                      </button>
                    )}
                    <button
                      onClick={() => handleEditClick(ds)}
                      className="px-3 py-1.5 text-xs bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg font-semibold flex items-center gap-1 transition"
                    >
                      <Edit3 size={13} /> Düzenle
                    </button>
                    <button
                      onClick={() => handleDelete(ds.id)}
                      className="px-3 py-1.5 text-xs bg-red-50 hover:bg-red-100 text-[#C8102E] border border-red-200 rounded-lg font-semibold flex items-center gap-1 ml-auto transition"
                    >
                      <Trash2 size={13} /> Sil
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Otomatik Şema Keşfi Paneli */}
      {schemaPreview && (
        <div className="bg-white p-6 rounded-xl border border-[#0066B2]/30 shadow-md">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
            <h3 className="font-bold text-[#0B2E59]">
              Keşfedilen Tablo ve Sütun Şeması: <span className="text-[#0066B2]">{schemaPreview.name}</span>
            </h3>
            <button
              onClick={() => setSchemaPreview(null)}
              className="text-xs font-semibold text-slate-500 hover:text-[#C8102E] flex items-center gap-1"
            >
              Kapat <X size={14} />
            </button>
          </div>
          <div className="space-y-4">
            {schemaPreview.tables.map((tbl) => (
              <div key={tbl.full_name} className="border border-slate-200 rounded-xl p-4 bg-[#F8FAFC]">
                <div className="font-mono text-xs font-bold text-[#0B2E59] mb-2.5">{tbl.full_name}</div>
                <div className="flex flex-wrap gap-2">
                  {tbl.columns.map((col) => (
                    <span
                      key={col.name}
                      className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs flex items-center gap-1.5 shadow-2xs"
                    >
                      <span className="font-semibold text-slate-800">{col.name}</span>
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#0B2E59]/10 text-[#0B2E59]">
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
