import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Droplets,
  FlaskConical,
  Lock,
  MapPin,
  Moon,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import type { BatchStatus, PublicAuditReportData } from '../types/domain';
import {
  formatDateAr,
  formatDateTimeAr,
  formatNumber,
  formatRemainingAuditDurationAr,
  parseAuditRoomExpiryMs,
} from '../services/dataService';
import { RoutingTag } from './RoutingTag';
import { BatchQrCode } from './BatchQrCode';

interface PublicAuditReportViewProps {
  accessCode: string;
  loading: boolean;
  error?: string;
  report: PublicAuditReportData | null;
  darkMode: boolean;
  onToggleDark: () => void;
  onRetry: () => void;
  onExpired: () => void;
  onExitToApp: () => void;
}

const STATUS_LABEL: Record<BatchStatus, string> = {
  received: 'مستلم',
  manufacturing: 'مصنّع',
  packaging: 'قيد التعبئة',
  completed: 'مكتمل',
  on_hold: 'موقوف للجودة',
};

export const PublicAuditReportView: React.FC<PublicAuditReportViewProps> = ({
  accessCode,
  loading,
  error,
  report,
  darkMode,
  onToggleDark,
  onRetry,
  onExpired,
  onExitToApp,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const expiryNotifiedRef = React.useRef(false);

  const expiresAt = report?.valid && report.room ? report.room.expiresAt : '';
  const expiryMs = expiresAt ? parseAuditRoomExpiryMs(expiresAt) : NaN;
  const liveExpired = Boolean(report?.valid && report.room && (!Number.isFinite(expiryMs) || expiryMs <= nowMs));

  useEffect(() => {
    expiryNotifiedRef.current = false;
  }, [accessCode, expiresAt]);

  useEffect(() => {
    if (!report?.valid || !report.room) return;
    const timer = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      if (Number.isFinite(expiryMs) && expiryMs <= t && !expiryNotifiedRef.current) {
        expiryNotifiedRef.current = true;
        onExpired();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [report, expiryMs, onExpired]);

  const isUnavailable = !loading && !error && (!report || !report.valid || !report.room || liveExpired);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F1F5F9]">
      {/* Top Bar */}
      <header className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-0.5 ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700">
              <img
                src="/assets/aistudio/favicon_79d004f4.png"
                alt="Tracking System Logo"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                بوابة تقرير المراجعة المؤقت
              </div>
              <div className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {accessCode}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {report?.valid && report.room && !liveExpired && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0F766E] px-3.5 text-xs font-semibold text-white hover:bg-[#115E59]"
              >
                <Printer className="h-4 w-4" />
                <span className="hidden sm:inline">طباعة / حفظ PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={onExitToApp}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowRight className="h-4 w-4" />
              <span>دخول النظام</span>
            </button>
            <button
              type="button"
              onClick={onToggleDark}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label={darkMode ? 'الوضع الفاتح' : 'الوضع الداكن'}
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
        {loading && (
          <div className="rounded-2xl border border-slate-200 bg-white p-14 text-center dark:border-slate-800 dark:bg-slate-900">
            <RefreshCw className="mx-auto h-7 w-7 animate-spin text-[#0F766E] dark:text-teal-400" />
            <h1 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
              جاري التحقق من صلاحية رابط التقرير...
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              يتم التأكد من أن المدة المحددة ما زالت سارية قبل تحميل البيانات.
            </p>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-red-200 bg-white p-10 text-center dark:border-red-900/60 dark:bg-slate-900">
            <AlertTriangle className="mx-auto h-8 w-8 text-red-600 dark:text-red-400" />
            <h1 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
              تعذر فتح رابط المراجعة
            </h1>
            <p className="mx-auto mt-2 max-w-lg text-xs leading-6 text-red-700 dark:text-red-300">
              {error}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59]"
              >
                <RefreshCw className="h-4 w-4" />
                <span>إعادة المحاولة</span>
              </button>
              <button
                type="button"
                onClick={onExitToApp}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                <span>العودة لتسجيل الدخول</span>
              </button>
            </div>
          </div>
        )}

        {isUnavailable && (
          <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <Lock className="h-7 w-7" />
            </div>
            <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
              انتهت مدة التقرير أو الرابط غير صالح
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
              لقد انتهت المدة المحددة لعرض هذا التقرير أو تم إيقافه، وقد تم محو رمز الدخول نهائياً من قاعدة البيانات لضمان سرية البيانات.
            </p>
            <div className="mt-4 inline-block rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
              {accessCode}
            </div>
            <div className="mt-6">
              <button
                type="button"
                onClick={onExitToApp}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-5 text-xs font-semibold text-white hover:bg-[#115E59]"
              >
                <span>الانتقال لصفحة تسجيل الدخول</span>
              </button>
            </div>
          </div>
        )}

        {!loading && !error && report?.valid && report.room && !liveExpired && (
          <div className="space-y-6">
            {/* Header Summary */}
            <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#0F766E] dark:text-teal-400">
                    <ShieldCheck className="h-4 w-4" />
                    <span>تقرير مراجعة مؤقت (للقراءة فقط)</span>
                  </div>
                  <h1 className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">
                    {report.room.title}
                  </h1>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    الجهة / المفتش:{' '}
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {report.room.inspectorName}
                    </span>
                    <span className="mx-2">·</span>
                    الكود:{' '}
                    <span className="font-mono font-semibold text-[#0F766E] dark:text-teal-400">
                      {report.room.accessCode}
                    </span>
                  </p>
                </div>

                <div className="space-y-1.5 text-left text-xs text-slate-500 dark:text-slate-400">
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <Clock className="h-3.5 w-3.5" />
                    <span className="tabular-nums">{formatRemainingAuditDurationAr(report.room.expiresAt, nowMs)}</span>
                  </div>
                  <div>
                    ينتهي ويُحذف الكود في:{' '}
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatDateTimeAr(report.room.expiresAt)}
                    </span>
                  </div>
                  <div>
                    النطاق:{' '}
                    <span className="font-mono text-slate-900 dark:text-white">
                      {report.room.routingFilter || 'كل التوجيهات'}
                      {report.room.batchCodes.length > 0 ? ` · ${report.room.batchCodes.length} باتش محدد` : ''}
                    </span>
                  </div>
                </div>
              </div>

              <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
                يعرض هذا الرابط الباتشات وحركات التشغيل ضمن النطاق المعتمد فقط، مع إخفاء الأسرار التجارية وأسعار التكلفة والموردين الآخرين تلقائياً. عند انتهاء المدة يتوقف الرابط ويُحذف الكود نهائياً من قاعدة البيانات.
              </p>
            </section>

            {/* Scoped Batches */}
            <section className="space-y-4">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                الباتشات المشمولة بالتقرير ({report.batches.length})
              </div>
              {report.batches.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  لا توجد باتشات مطابقة لنطاق هذا التقرير حالياً.
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {report.batches.map((b) => {
                    const mvCount = report.movements.filter((m) => m.batchId === b.id).length;
                    const qrValue = JSON.stringify({
                      v: 1,
                      b: b.batchCode,
                      s: b.itemSku || undefined,
                      exp: b.expiryDate || undefined,
                      prd: b.productionDate || undefined,
                    });
                    return (
                      <div
                        key={b.id}
                        className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {b.batchCode}
                              </span>
                              <span className="text-slate-300 dark:text-slate-600">·</span>
                              <RoutingTag routing={b.routing} />
                              <span className="text-slate-300 dark:text-slate-600">·</span>
                              <span className="font-mono text-slate-500">V{b.docVersion ?? 1}</span>
                            </div>
                            <div className="mt-1.5 text-base font-semibold text-slate-900 dark:text-white">
                              {b.itemName}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                              <span>{STATUS_LABEL[b.status]}</span>
                              <span>·</span>
                              <span>صلاحية حتى {formatDateAr(b.expiryDate)}</span>
                              {b.warehouseLocation && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3 w-3" />
                                    {b.warehouseLocation}
                                  </span>
                                </>
                              )}
                            </div>

                            {(b.brix !== undefined || b.pesticidesTested) && (
                              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                                {b.brix !== undefined && (
                                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-700 dark:text-amber-300">
                                    <Droplets className="h-3 w-3" />
                                    Brix: {b.brix}%
                                  </span>
                                )}
                                {b.pesticidesTested && (
                                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                    <FlaskConical className="h-3 w-3" />
                                    {(b.pesticides || []).length === 0
                                      ? 'خالٍ من المبيدات'
                                      : `مرصود ${(b.pesticides || []).length} مبيد`}
                                  </span>
                                )}
                              </div>
                            )}

                            {b.pesticides && b.pesticides.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {b.pesticides.map((p, idx) => (
                                  <span
                                    key={`${p.name}-${idx}`}
                                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                  >
                                    {p.name}: {p.concentration} ppm
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          <BatchQrCode
                            value={qrValue}
                            size={68}
                            label={`تحقق ${b.batchCode}`}
                          />
                        </div>

                        <dl className="grid grid-cols-4 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                          <div>
                            <dt className="text-slate-500">المستلم</dt>
                            <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {formatNumber(b.receivedQty)} {b.itemUnit}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">المصنّع</dt>
                            <dd className="font-mono font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                              {formatNumber(b.manufacturedQty)} {b.itemUnit}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">المعبّأ</dt>
                            <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {formatNumber(b.packagedQty)} {b.itemUnit}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">الحركات</dt>
                            <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {mvCount}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Scoped Movements */}
            {report.movements.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
                  سجل الحركات المرتبطة ({report.movements.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3">الوقت</th>
                        <th className="px-4 py-3">الباتش</th>
                        <th className="px-4 py-3">المرحلة</th>
                        <th className="px-4 py-3">الموقع</th>
                        <th className="px-4 py-3">المسؤول</th>
                        <th className="px-4 py-3">أمر الشغل / الخط</th>
                        <th className="px-4 py-3 text-left">الكمية</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {report.movements.map((m) => (
                        <tr key={m.id}>
                          <td className="px-4 py-3 tabular-nums text-slate-500">
                            {formatDateTimeAr(m.createdAt)}
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                            {m.batchCode}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {m.stage === 'receiving' ? 'استلام' : m.stage === 'manufacturing' ? 'تصنيع' : 'تعبئة'}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {m.location || '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {m.performedByName}
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-500">
                            {m.workOrderCode || m.lineName || '—'}
                          </td>
                          <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatNumber(m.quantity)} {m.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
