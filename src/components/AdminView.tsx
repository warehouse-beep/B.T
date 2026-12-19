import React, { useState } from 'react';
import { Check, Plus, ShieldAlert, UserCheck, UserX } from 'lucide-react';
import { PERMISSION_CATALOG, ROLE_META, ROLE_ORDER } from '../data/seed';
import type {
  AppDatabaseState,
  AppUser,
  PermissionKey,
  UserRole,
} from '../types/domain';
import { hasPermission } from '../services/dataService';

interface AdminViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  onAddUser: (input: { name: string; email: string; employeeCode: string; role: UserRole; department: string; password: string }) => void;
  onToggleUserActive: (userId: string) => void;
  onChangeUserRole: (userId: string, role: UserRole) => void;
  onTogglePermission: (role: UserRole, permission: PermissionKey) => void;
}

export const AdminView: React.FC<AdminViewProps> = ({
  state,
  currentUser,
  onAddUser,
  onToggleUserActive,
  onChangeUserRole,
  onTogglePermission,
}) => {
  const canManageUsers = hasPermission(currentUser, state.rolePermissions, 'manage_users');
  const canManagePerms = hasPermission(currentUser, state.rolePermissions, 'manage_permissions');

  const [tab, setTab] = useState<'users' | 'matrix'>('users');
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [empCode, setEmpCode] = useState(`${1001 + state.users.length}`);
  const [role, setRole] = useState<UserRole>('receiving_engineer');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState('');

  if (!canManageUsers && !canManagePerms) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
        <ShieldAlert className="mx-auto h-9 w-9 text-amber-600 dark:text-amber-400" />
        <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
          هذه الصفحة مخصصة لمدير النظام فقط
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          إدارة حسابات المهندسين ومصفوفة الصلاحيات محمية بصلاحيات مدير النظام.
        </p>
      </div>
    );
  }

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim() || !email.trim()) return;
    if (state.users.some((u) => u.email.toLowerCase() === email.trim().toLowerCase())) {
      setFormError('هذا البريد الإلكتروني مسجل مسبقاً.');
      return;
    }
    if (password.length < 6) {
      setFormError('يجب أن تتكون كلمة المرور من 6 أحرف أو أرقام على الأقل.');
      return;
    }
    onAddUser({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      employeeCode: empCode.trim().toUpperCase(),
      role,
      department: ROLE_META[role].department,
      password,
    });
    setName('');
    setEmail('');
    setPassword('');
    setEmpCode(`${1002 + state.users.length}`);
    setShowAdd(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            إدارة الحسابات ومصفوفة الصلاحيات
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            تحكم مركزي في حسابات المهندسين والأدوار الوظيفية والصلاحيات الدقيقة لكل مرحلة.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`min-h-[34px] rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'users'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              الحسابات ({state.users.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('matrix')}
              className={`min-h-[34px] rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'matrix'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              مصفوفة الصلاحيات
            </button>
          </div>

          {tab === 'users' && canManageUsers && (
            <button
              type="button"
              onClick={() => setShowAdd((s) => !s)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة مستخدم</span>
            </button>
          )}
        </div>
      </div>

      {tab === 'users' ? (
        <>
          {showAdd && canManageUsers && (
            <form
              onSubmit={handleAdd}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">إنشاء حساب جديد</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">الاسم الكامل</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="الاسم الكامل"
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">البريد الإلكتروني</label>
                  <input
                    required
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-left text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">الرقم الوظيفي</label>
                  <input
                    required
                    dir="ltr"
                    value={empCode}
                    onChange={(e) => setEmpCode(e.target.value)}
                    placeholder="1001"
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-left font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">الدور الوظيفي</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {ROLE_ORDER.map((rk) => (
                      <option key={rk} value={rk}>
                        {ROLE_META[rk].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">كلمة المرور</label>
                  <input
                    required
                    type="password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="6 أحرف على الأقل"
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-left text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>
              {formError && (
                <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
                  {formError}
                </p>
              )}
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="submit"
                  className="min-h-[40px] rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
                >
                  إنشاء الحساب
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3">المستخدم</th>
                    <th className="px-5 py-3">الرقم الوظيفي</th>
                    <th className="px-5 py-3">الدور والصلاحية</th>
                    <th className="px-5 py-3">الحالة</th>
                    <th className="px-5 py-3 text-left">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {state.users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-900 dark:text-white">{u.name}</div>
                        <div className="font-mono text-xs text-slate-500 dark:text-slate-400">{u.email}</div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {u.employeeCode}
                      </td>
                      <td className="px-5 py-3.5">
                        <select
                          aria-label={`دور ${u.name}`}
                          disabled={u.id === currentUser.id}
                          value={u.role}
                          onChange={(e) => onChangeUserRole(u.id, e.target.value as UserRole)}
                          className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        >
                          {ROLE_ORDER.map((rk) => (
                            <option key={rk} value={rk}>
                              {ROLE_META[rk].label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-medium">
                        {u.active ? (
                          <span className="text-emerald-700 dark:text-emerald-400">نشط</span>
                        ) : (
                          <span className="text-red-700 dark:text-red-400">معطّل</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-left">
                        {u.id !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() => onToggleUserActive(u.id)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            {u.active ? (
                              <>
                                <UserX className="h-3.5 w-3.5 text-red-600" />
                                <span>تعطيل</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                                <span>تفعيل</span>
                              </>
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
                <tr>
                  <th className="px-5 py-3.5 text-sm font-semibold">الصلاحية التشغيلية</th>
                  {ROLE_ORDER.map((rk) => (
                    <th key={rk} className="px-3 py-3.5 text-center font-semibold whitespace-nowrap">
                      {ROLE_META[rk].shortLabel}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {PERMISSION_CATALOG.map((perm) => (
                  <tr key={perm.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3.5">
                      <div className="text-sm font-medium text-slate-900 dark:text-white">{perm.label}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {perm.category} · {perm.description}
                      </div>
                    </td>
                    {ROLE_ORDER.map((rk) => {
                      const checked = rk === 'system_admin' || (state.rolePermissions[rk] || []).includes(perm.key);
                      const locked = rk === 'system_admin';
                      return (
                        <td key={rk} className="px-3 py-3.5 text-center">
                          <button
                            type="button"
                            disabled={locked || !canManagePerms}
                            onClick={() => onTogglePermission(rk, perm.key)}
                            aria-label={`${perm.label} — ${ROLE_META[rk].label}`}
                            className={`mx-auto flex h-8 w-8 items-center justify-center rounded-lg border transition-colors disabled:opacity-60 ${
                              checked
                                ? 'border-[#0F766E] bg-[#0F766E] text-white'
                                : 'border-slate-300 bg-white text-transparent hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950'
                            }`}
                          >
                            <Check className="h-4 w-4" />
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
            تنطبق التغييرات فوراً على جميع شاشات النظام وصلاحيات الإدخال والتقارير. يحتفظ مدير النظام بكافة الصلاحيات لضمان عدم فقدان السيطرة الإدارية.
          </div>
        </div>
      )}
    </div>
  );
};
