import React, { useMemo, useState } from 'react';
import { Award, TrendingDown } from 'lucide-react';
import type { AppDatabaseState, AppUser } from '../types/domain';
import {
  formatCurrency,
  formatNumber,
  getSupplierScorecards,
  getValueRecoverySuggestions,
  hasPermission,
} from '../services/dataService';
import { RoutingTag } from './RoutingTag';

interface SuppliersAndRecoveryViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  onOpenBatch: (batchId: string) => void;
}

export const SuppliersAndRecoveryView: React.FC<SuppliersAndRecoveryViewProps> = ({
  state,
  currentUser,
  onOpenBatch,
}) => {
  const canViewFinance = hasPermission(currentUser, state.rolePermissions, 'view_financial_impact');
  const [tab, setTab] = useState<'suppliers' | 'recovery'>('suppliers');

  const suppliers = useMemo(() => getSupplierScorecards(state), [state]);
  const recovery = useMemo(() => getValueRecoverySuggestions(state), [state]);

  const totalLossExposure = useMemo(
    () => recovery.reduce((s, r) => s + r.fullLossValue, 0),
    [recovery]
  );
  const totalEstimatedRescue = useMemo(
    () => recovery.reduce((s, r) => s + r.estimatedRescueValue, 0),
    [recovery]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            تقييم أداء المورّدين وإنقاذ القيمة
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            تحليل جودة المورّدين، رصد الانحرافات المبكرة، واقتراح خطط إنقاذ للباتشات المعلّقة أو القريبة من الانتهاء.
          </p>
        </div>

        <div className="flex w-fit items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setTab('suppliers')}
            className={`min-h-[34px] rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              tab === 'suppliers'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            تقييم المورّدين ({suppliers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('recovery')}
            className={`min-h-[34px] rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              tab === 'recovery'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            إنقاذ القيمة ({recovery.length})
          </button>
        </div>
      </div>

      {tab === 'suppliers' ? (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {suppliers.length === 0 ? (
            <p className="p-12 text-center text-sm text-slate-500">
              لا توجد باتشات مسجلة بعد لحساب تقييمات المورّدين.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3">المورّد</th>
                    <th className="px-5 py-3 text-left">الباتشات</th>
                    <th className="px-5 py-3 text-left">متوسط الإنتاجية</th>
                    <th className="px-5 py-3 text-left">DROP</th>
                    <th className="px-5 py-3 text-left">WAITING</th>
                    <th className="px-5 py-3 text-left">بلاغات نشطة</th>
                    {canViewFinance && <th className="px-5 py-3 text-left">قيمة المخاطر</th>}
                    <th className="px-5 py-3 text-left">التقييم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {suppliers.map((s) => (
                    <tr key={s.supplier}>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                          <Award
                            className={`h-4 w-4 shrink-0 ${
                              s.score >= 85
                                ? 'text-emerald-600'
                                : s.score >= 65
                                ? 'text-amber-600'
                                : 'text-red-600'
                            }`}
                          />
                          <span>{s.supplier}</span>
                        </div>
                        {s.driftAlert && (
                          <div className="mt-1 flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-400">
                            <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                            <span>{s.driftAlert}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-left font-mono text-xs tabular-nums">{s.batchCount}</td>
                      <td className="px-5 py-4 text-left font-mono text-xs tabular-nums">
                        {s.avgYieldPct === null ? '—' : `${s.avgYieldPct}%`}
                      </td>
                      <td className="px-5 py-4 text-left font-mono text-xs tabular-nums text-red-700 dark:text-red-400">
                        {s.dropCount} ({s.dropRatePct}%)
                      </td>
                      <td className="px-5 py-4 text-left font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400">
                        {s.waitingCount}
                      </td>
                      <td className="px-5 py-4 text-left font-mono text-xs tabular-nums">{s.openIssuesCount}</td>
                      {canViewFinance && (
                        <td className="px-5 py-4 text-left font-mono text-xs font-semibold tabular-nums">
                          {formatCurrency(s.valueAtRisk)}
                        </td>
                      )}
                      <td className="px-5 py-4 text-left font-mono text-sm font-bold tabular-nums">
                        <span
                          className={
                            s.score >= 85
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : s.score >= 65
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                          }
                        >
                          {s.score}/100
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {canViewFinance && recovery.length > 0 && (
            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-800">
              <div className="bg-white p-5 dark:bg-slate-900">
                <div className="text-xs text-slate-500">إجمالي القيمة المعرّضة للخسارة الكاملة</div>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-red-700 dark:text-red-400">
                  {formatCurrency(totalLossExposure)}
                </div>
              </div>
              <div className="bg-white p-5 dark:bg-slate-900">
                <div className="text-xs text-slate-500">القيمة المتوقّع إنقاذها بإعادة التوجيه / التقسيم</div>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(totalEstimatedRescue)}
                </div>
              </div>
            </div>
          )}

          <section className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {recovery.length === 0 ? (
              <p className="p-12 text-center text-sm text-slate-500">
                لا توجد باتشات معلّقة أو قريبة الانتهاء تحتاج إعادة توجيه حالياً.
              </p>
            ) : (
              recovery.map((r) => (
                <div key={r.batch.id} className="p-5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenBatch(r.batch.id)}
                          className="font-mono text-sm font-bold text-[#0F766E] hover:underline dark:text-teal-400"
                        >
                          {r.batch.batchCode}
                        </button>
                        <RoutingTag routing={r.routing} />
                        <span className="text-xs text-slate-500">· {r.itemName}</span>
                      </div>
                      <p className="mt-1 text-xs leading-6 text-slate-600 dark:text-slate-300">
                        {r.suggestion}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                        الرصيد المتبقي: {formatNumber(r.batch.remainingQty)} {r.unit} · متبقي للصلاحية: {r.daysUntilExpiry} يوم
                        {r.waitingDays > 0 ? ` · عمر الانتظار: ${r.waitingDays} يوم` : ''}
                      </p>
                    </div>

                    {canViewFinance && r.fullLossValue > 0 && (
                      <div className="shrink-0 text-left tabular-nums">
                        <div className="text-[11px] text-slate-500">خسارة الإعدام / الإنقاذ المتوقع</div>
                        <div className="mt-0.5 font-mono text-xs">
                          <span className="text-red-700 dark:text-red-400">{formatCurrency(r.fullLossValue)}</span>
                          <span className="mx-1.5 text-slate-400">←</span>
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            {formatCurrency(r.estimatedRescueValue)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
};
