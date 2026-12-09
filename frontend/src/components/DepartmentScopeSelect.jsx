import { useAuth } from '../context/AuthContext';

export default function DepartmentScopeSelect({
  value,
  onChange,
  label = 'Birim Kapsamı (Erişim Yetkisi)',
  disabled = false,
  className = '',
}) {
  const { user, departments, getDepartmentPath } = useAuth();
  const isAdmin = user?.role === 'admin';

  // Admin tüm birimleri seçebilir; analist yalnızca kendi birimini veya Kurumsal Genel'i görür
  const visibleDepartments = isAdmin
    ? departments
    : departments.filter((d) => d.id === user?.department_id);

  return (
    <div className={className}>
      {label && (
        <label className="block text-xs font-semibold text-slate-600 mb-1">
          {label}
        </label>
      )}
      <select
        disabled={disabled}
        value={value ?? ''}
        onChange={(e) => {
          const raw = e.target.value;
          onChange(raw === '' ? null : Number(raw));
        }}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
      >
        <option value="">Kurumsal Genel (Tüm Birimler Erişebilir)</option>
        {visibleDepartments.map((dept) => (
          <option key={dept.id} value={dept.id}>
            {dept.code ? `[${dept.code}] ` : ''}
            {getDepartmentPath(dept.id)}
          </option>
        ))}
      </select>
    </div>
  );
}