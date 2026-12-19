import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Hash,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import type { AppUser } from '../types/domain';
import { PWAInstallButton } from './PWAInstallButton';

interface SetupAdminInput {
  name: string;
  email: string;
  employeeCode: string;
  password: string;
}

interface LoginScreenProps {
  users: AppUser[];
  darkMode: boolean;
  onToggleDark: () => void;
  onLogin: (user: AppUser) => void;
  onSetupAdmin: (input: SetupAdminInput) => void;
  cloudMode?: boolean;
  allowAdminSetup?: boolean;
  authLoading?: boolean;
  initialError?: string;
  onCloudLogin?: (email: string, password: string) => Promise<{ error?: string }>;
  onCloudSetupAdmin?: (input: SetupAdminInput) => Promise<{ error?: string }>;
  onOpenAuditCode?: (code: string) => void;
}

const REMEMBER_EMAIL_KEY = 'tracking_system_remember_email';

export const LoginScreen: React.FC<LoginScreenProps> = ({
  users,
  darkMode,
  onToggleDark,
  onLogin,
  onSetupAdmin,
  cloudMode = false,
  allowAdminSetup = true,
  authLoading = false,
  initialError = '',
  onCloudLogin,
  onCloudSetupAdmin,
  onOpenAuditCode,
}) => {
  const [cloudSetupMode, setCloudSetupMode] = useState(false);
  const [auditCodeMode, setAuditCodeMode] = useState(false);
  const [auditCodeInput, setAuditCodeInput] = useState('');
  const isFirstSetup = cloudMode ? (allowAdminSetup && cloudSetupMode) : users.length === 0;

  // Login state
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(true);
  const [error, setError] = useState(initialError);
  const [submitting, setSubmitting] = useState(false);
  const [heroBroken, setHeroBroken] = useState(false);

  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  useEffect(() => {
    if (!allowAdminSetup && cloudSetupMode) {
      setCloudSetupMode(false);
    }
  }, [allowAdminSetup, cloudSetupMode]);

  // First-time Admin setup state
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminCode, setAdminCode] = useState('1001');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanEmail = email.trim().toLowerCase();

    if (cloudMode && onCloudLogin) {
      setSubmitting(true);
      const res = await onCloudLogin(cleanEmail, password);
      setSubmitting(false);
      if (res.error) {
        setError(res.error);
        return;
      }
      try {
        if (rememberEmail) localStorage.setItem(REMEMBER_EMAIL_KEY, cleanEmail);
        else localStorage.removeItem(REMEMBER_EMAIL_KEY);
      } catch {
        // ignore storage errors
      }
      return;
    }

    const matched = users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!matched) {
      setError('البريد الإلكتروني غير مسجل.');
      return;
    }
    if (!matched.active) {
      setError('تم تعطيل هذا الحساب من قبل مدير النظام.');
      return;
    }
    if (matched.passwordHash !== password) {
      setError('كلمة المرور غير صحيحة.');
      return;
    }
    try {
      if (rememberEmail) localStorage.setItem(REMEMBER_EMAIL_KEY, cleanEmail);
      else localStorage.removeItem(REMEMBER_EMAIL_KEY);
    } catch {
      // ignore storage errors
    }
    onLogin(matched);
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!adminName.trim() || !adminEmail.trim() || !adminCode.trim()) {
      setError('يرجى تعبئة جميع الحقول المطلوبة.');
      return;
    }
    if (adminPassword.length < 6) {
      setError('يجب أن تتكون كلمة المرور من 6 أحرف أو أرقام على الأقل.');
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }
    const payload = {
      name: adminName.trim(),
      email: adminEmail.trim().toLowerCase(),
      employeeCode: adminCode.trim().toUpperCase(),
      password: adminPassword,
    };
    try {
      localStorage.setItem(REMEMBER_EMAIL_KEY, payload.email);
    } catch {
      // ignore
    }
    if (cloudMode && onCloudSetupAdmin) {
      setSubmitting(true);
      const res = await onCloudSetupAdmin(payload);
      setSubmitting(false);
      if (res.error) setError(res.error);
      return;
    }
    onSetupAdmin(payload);
  };

  return (
    <div className="min-h-screen bg-[#F4F7FA] text-[#0F172A] dark:bg-[#090F1D] dark:text-[#F1F5F9]">
      <div className="grid min-h-screen lg:grid-cols-12 items-stretch">
        {/* Form Panel */}
        <div className="relative flex flex-col justify-between px-5 py-6 sm:px-10 lg:col-span-6 lg:px-12 xl:px-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-[#1D4ED8] via-[#0EA5A4] to-[#4ADE80]"
          />

          {/* Compact Header */}
          <div className="flex items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 ring-1 ring-slate-200/90 shadow-sm dark:bg-slate-900 dark:ring-slate-800">
                <img
                  src="/assets/aistudio/favicon_79d004f4.png"
                  alt="Tracking System Logo"
                  className="h-full w-full object-contain"
                />
              </div>
              <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-white" dir="ltr">
                Tracking System
              </span>
            </div>

            <div className="flex items-center gap-2">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={onToggleDark}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white"
                aria-label={darkMode ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الداكن'}
              >
                {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Card */}
          <div className="mx-auto my-8 w-full max-w-[440px]">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-slate-50 p-2 ring-1 ring-slate-200/80 dark:bg-slate-800/70 dark:ring-slate-700/70">
                  <img
                    src="/assets/aistudio/favicon_79d004f4.png"
                    alt="شعار Tracking System"
                    className="h-full w-full object-contain"
                  />
                </div>
                <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
                  {isFirstSetup ? 'إعداد حساب مدير النظام' : 'تسجيل الدخول'}
                </h1>
                <p className="mt-1.5 text-sm leading-6 text-slate-500 dark:text-slate-400">
                  {isFirstSetup
                    ? 'أنشئ الحساب الرئيسي للبدء في إضافة فريق العمل والأصناف والباتشات'
                    : 'أدخل بيانات حسابك لمتابعة الأصناف والباتشات وأوامر الشغل'}
                </p>
              </div>

              {isFirstSetup ? (
                <form onSubmit={handleSetupSubmit} className="mt-6 space-y-4">
                  <div>
                    <label htmlFor="setup-name" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      الاسم الكامل
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="setup-name"
                        type="text"
                        required
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        placeholder="أدخل اسم مدير النظام"
                        className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-3.5 text-sm text-slate-900 transition-colors focus:border-[#0E7490] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-white dark:focus:border-teal-400 dark:focus:bg-slate-950"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="setup-email" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        البريد الإلكتروني
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          id="setup-email"
                          type="email"
                          autoComplete="email"
                          required
                          dir="ltr"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          placeholder="name@company.com"
                          className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-3.5 text-left text-sm text-slate-900 transition-colors focus:border-[#0E7490] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-white dark:focus:border-teal-400 dark:focus:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="setup-code" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        الرقم الوظيفي
                      </label>
                      <div className="relative">
                        <Hash className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          id="setup-code"
                          type="text"
                          required
                          dir="ltr"
                          value={adminCode}
                          onChange={(e) => setAdminCode(e.target.value)}
                          placeholder="1001"
                          className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-9 pl-3 text-left text-sm text-slate-900 transition-colors focus:border-[#0E7490] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-white dark:focus:border-teal-400 dark:focus:bg-slate-950"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="setup-password" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      كلمة المرور
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="setup-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        dir="ltr"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="6 أحرف أو أرقام على الأقل"
                        className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-11 text-left text-sm text-slate-900 transition-colors focus:border-[#0E7490] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-white dark:focus:border-teal-400 dark:focus:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute left-1 top-1/2 flex min-h-[38px] min-w-[38px] -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200"
                        aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="setup-confirm" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      تأكيد كلمة المرور
                    </label>
                    <div className="relative">
                      <ShieldCheck className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="setup-confirm"
                        type={showPassword ? 'text' : 'password'}
                        required
                        dir="ltr"
                        value={adminConfirmPassword}
                        onChange={(e) => setAdminConfirmPassword(e.target.value)}
                        placeholder="أعد إدخال كلمة المرور"
                        className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-3.5 text-left text-sm text-slate-900 transition-colors focus:border-[#0E7490] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-white dark:focus:border-teal-400 dark:focus:bg-slate-950"
                      />
                    </div>
                  </div>

                  {error && (
                    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium leading-5 text-red-800 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-200">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || authLoading}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#0F766E] via-[#0E7490] to-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95 active:scale-[0.99] disabled:opacity-60"
                  >
                    <span>{submitting ? 'جاري إنشاء الحساب...' : 'إنشاء الحساب والبدء'}</span>
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  {cloudMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setCloudSetupMode(false);
                      }}
                      className="w-full py-1 text-center text-xs font-medium text-slate-500 hover:text-[#0F766E] dark:text-slate-400 dark:hover:text-teal-400"
                    >
                      لديك حساب بالفعل؟ العودة لتسجيل الدخول
                    </button>
                  )}
                </form>
              ) : (
                <form onSubmit={handleLoginSubmit} className="mt-7 space-y-4">
                  <div>
                    <label htmlFor="login-email" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      البريد الإلكتروني الوظيفي
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        required
                        dir="ltr"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@company.com"
                        className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-3.5 text-left text-sm text-slate-900 transition-colors focus:border-[#0E7490] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-white dark:focus:border-teal-400 dark:focus:bg-slate-950"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="login-password" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      كلمة المرور
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        dir="ltr"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="أدخل كلمة المرور"
                        className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-11 text-left text-sm text-slate-900 transition-colors focus:border-[#0E7490] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-white dark:focus:border-teal-400 dark:focus:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute left-1 top-1/2 flex min-h-[38px] min-w-[38px] -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200"
                        aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-0.5 text-xs">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={rememberEmail}
                        onChange={(e) => setRememberEmail(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E] dark:border-slate-600 dark:bg-slate-800"
                      />
                      <span>تذكر البريد الإلكتروني</span>
                    </label>
                    <span className="text-slate-400">دخول محمي بالصلاحيات</span>
                  </div>

                  {error && (
                    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium leading-5 text-red-800 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-200">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || authLoading}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#0F766E] via-[#0E7490] to-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95 active:scale-[0.99] disabled:opacity-60"
                  >
                    <span>{submitting || authLoading ? 'جاري التحقق...' : 'تسجيل الدخول'}</span>
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  {cloudMode && allowAdminSetup && (
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setCloudSetupMode(true);
                      }}
                      className="w-full py-1 text-center text-xs font-medium text-slate-500 hover:text-[#0F766E] dark:text-slate-400 dark:hover:text-teal-400"
                    >
                      أول تشغيل للنظام؟ إعداد حساب مدير النظام
                    </button>
                  )}
                </form>
              )}

              {onOpenAuditCode && !isFirstSetup && (
                <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                  {!auditCodeMode ? (
                    <button
                      type="button"
                      onClick={() => setAuditCodeMode(true)}
                      className="flex w-full items-center justify-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0F766E] dark:text-slate-400 dark:hover:text-teal-400"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>فتح تقرير مراجعة خارجي برمز الدخول</span>
                    </button>
                  ) : (
                    <div className="space-y-2.5">
                      <label htmlFor="login-audit-code" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        أدخل رمز أو رابط المراجعة المؤقت
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="login-audit-code"
                          type="text"
                          dir="ltr"
                          value={auditCodeInput}
                          onChange={(e) => setAuditCodeInput(e.target.value)}
                          placeholder="AUD-XXXX-XXXX-XXXX"
                          className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50/60 px-3 text-left font-mono text-xs text-slate-900 focus:border-[#0F766E] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950/60 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const raw = auditCodeInput.trim();
                            if (!raw) return;
                            let code = raw;
                            try {
                              if (raw.includes('audit=')) {
                                const parsedUrl = new URL(raw, window.location.origin);
                                code = parsedUrl.searchParams.get('audit') || raw;
                              }
                            } catch {
                              // keep raw text
                            }
                            onOpenAuditCode(code);
                          }}
                          className="min-h-[40px] shrink-0 rounded-xl bg-[#0F766E] px-3.5 text-xs font-semibold text-white hover:bg-[#115E59]"
                        >
                          عرض التقرير
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAuditCodeMode(false)}
                        className="text-[11px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Quiet Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>جميع العمليات موثقة في سجل المراجعة</span>
            <span>تحديث تلقائي في الخلفية</span>
          </div>
        </div>

        {/* Architectural Showcase Column */}
        <div className="relative hidden overflow-hidden bg-[#0B1726] lg:col-span-6 lg:flex lg:flex-col lg:justify-between">
          {!heroBroken ? (
            <img
              src="/src/assets/images/login_facility_hero_1797671221029.jpg"
              alt="منشأة حديثة للتصنيع والتعبئة وتتبع الباتشات"
              referrerPolicy="no-referrer"
              onError={() => setHeroBroken(true)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 h-full w-full bg-gradient-to-br from-[#1D4ED8] via-[#0F766E] to-[#0B1120]" />
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-[#07111F]/95 via-[#0A2533]/65 to-[#07111F]/40" />

          <div className="relative z-10 flex items-center justify-end p-10">
            <div className="flex items-center gap-2.5 text-white/90">
              <span className="text-xs font-medium">منظومة تتبع الباتشات والأصناف</span>
              <span aria-hidden="true" className="text-white/40">·</span>
              <span className="text-xs text-teal-300">مسح مباشر بالكاميرا</span>
            </div>
          </div>

          <div className="relative z-10 p-10 xl:p-14 text-white">
            <p className="text-xs font-medium text-teal-300">
              سلسلة تتبع مترابطة من الخام حتى المنتج النهائي
            </p>
            <h2 className="mt-2.5 max-w-lg text-3xl font-bold leading-snug [text-wrap:balance]">
              دقة كاملة وسرعة في تتبع كل باتش عبر مراحل التشغيل
            </h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-slate-200/85">
              دعم المسح المباشر بالكاميرا لتقليل الأخطاء اليدوية، مع منع الصرف الزائد أو استخدام الباتشات الموقوفة للجودة.
            </p>

            <div className="mt-8 grid grid-cols-3 gap-6 border-t border-white/15 pt-6">
              <div>
                <div className="font-mono text-xs text-teal-300">01</div>
                <div className="mt-1 text-sm font-semibold">الاستلام</div>
                <div className="mt-0.5 text-xs text-slate-300/80">قراءة الباتش وإدخال الكمية والموقع</div>
              </div>
              <div>
                <div className="font-mono text-xs text-teal-300">02</div>
                <div className="mt-1 text-sm font-semibold">التصنيع</div>
                <div className="mt-0.5 text-xs text-slate-300/80">تحديث الإنتاج ورصد الفاقد آلياً</div>
              </div>
              <div>
                <div className="font-mono text-xs text-teal-300">03</div>
                <div className="mt-1 text-sm font-semibold">التعبئة</div>
                <div className="mt-0.5 text-xs text-slate-300/80">ربط الصرف الفوري بأوامر الشغل</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
