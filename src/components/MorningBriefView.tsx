import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  Clock,
  Printer,
  ShieldAlert,
  TrendingDown,
} from 'lucide-react';
import type { AppDatabaseState, AppUser, NavSection } from '../types/domain';
import {
  DEFAULT_ROUTING,
  formatCurrency,
  formatDateAr,
  formatNumber,
  getBatchRouting,
  getBatchValue,
  getBatchWaitingDays,
  getDaysUntil,
  getSupplierScorecards,
  getValueRecoverySuggestions,
  hasPermission,
} from '../services/dataService';
import { RoutingTag } from './RoutingTag';

interface MorningBriefViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  onNavigate: (section: NavSection) => void;
  onOpenBatch: (batchId: string) => void;
  onOpenTraceability: (batchId: string) => void;
}

export const MorningBriefView: React.FC<MorningBriefViewProps> = ({
  state,
  currentUser,
  onNavigate,
  onOpenBatch,
  onOpenTraceability,
}) => {
  const canViewFinance = hasPermission(currentUser, state.rolePermissions, 'view_financial_impact');

  const waitingBatches = useMemo(
    () => state.batches.filter((b) => b.remainingQty > 0 && getBatchRouting(b) === DEFAULT_ROUTING),
    [state.batches]
  );
  const dropBatches = useMemo(
    () => state.batches.filter((b) => b.remainingQty > 0 && getBatchRouting(b) === 'DROP'),
    [state.batches]
  );
  const activeStopShips = useMemo(
    () => (state.stopShipOrders || []).filter((s) => s.status === 'active'),
    [state.stopShipOrders]
  );

  const waitingValue = useMemo(
    () => waitingBatches.reduce((s, b) => s + getBatchValue(state, b, 'remaining'), 0),
    [waitingBatches, state]
  );
  const dropValue = useMemo(
    () => dropBatches.reduce((s, b) => s + getBatchValue(state, b, 'remaining'), 0),
    [dropBatches, state]
  );

  const topRiskBatches = useMemo(() => {
    return [...state.batches]
      .filter((b) => b.remainingQty > 0)
      .sort((a, b) => {
        const scoreA = (a.stopShipActive ? -1000 : 0) + (a.status === 'on_hold' ? -500 : 0) + getDaysUntil(a.expiryDate);
        const scoreB = (b.stopShipActive ? -1000 : 0) + (b.status === 'on_hold' ? -500 : 0) + getDaysUntil(b.expiryDate);
        return scoreA - scoreB;
      })
      .slice(0, 3);
  }, [state.batches]);

  const supplierCards = useMemo(() => getSupplierScorecards(state), [state]);
  const driftAlerts = useMemo(() => supplierCards.filter((s) => s.driftAlert), [supplierCards]);
  const worstSupplier = supplierCards[0] || null;
  const recoveryList = useMemo(() => getValueRecoverySuggestions(state).slice(0, 5), [state]);
  const atRiskOrders = useMemo(
    () =>
      state.workOrders
        .filter((w) => w.status !== 'completed')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 4),
    [state.workOrders]
  );

  const todayLabel = new Intl.DateTimeFormat('ar-EG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date());

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#0F766E] dark:text-teal-400">{todayLabel}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            ملخص الصباح التنفيذي
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            قراءة سريعة خلال 10 ثوانٍ لحالة المخزون المعلّق، الباتشات الحرجة، أداء المورّدين، وأوامر الشغل.
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="no-print inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          <Printer className="h-4 w-4" />
          <span>طباعة الملخص التنفيذي</span>
        </button>
      </div>

      {/* Top Executive KPI Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
        <div className="bg-white p-5 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">معلّق في WAITING</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
            {waitingBatches.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {canViewFinance
              ? `القيمة التقديرية: ${formatCurrency(waitingValue)}`
              : 'بانتظار اعتماد التوجيه'}
          </div>
        </div>

        <div className="bg-white p-5 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">محوّل إلى DROP</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-red-700 dark:text-red-400">
            {dropBatches.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {canViewFinance
              ? `قيمة معرّضة للخسارة: ${formatCurrency(dropValue)}`
              : 'يحتاج مراجعة قرار'}
          </div>
        </div>

        <div className="bg-white p-5 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">إيقاف شحن طارئ نشط</div>
          <div
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              activeStopShips.length > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-white'
            }`}
          >
            {activeStopShips.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {driftAlerts.length} إنذار انحراف مبكر للمورّدين
          </div>
        </div>

        <div className="bg-white p-5 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">أقل مورّد تقييماً</div>
          <div className="mt-2 truncate text-base font-bold text-slate-900 dark:text-white">
            {worstSupplier ? worstSupplier.supplier : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {worstSupplier ? `التقييم: ${worstSupplier.score}/100` : 'لا توجد بيانات بعد'}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Top 3 Critical Batches */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                أخطر 3 باتشات تحتاج قراراً اليوم
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('batches')}
              className="no-print text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400"
            >
              كل الباتشات
            </button>
          </div>

          {topRiskBatches.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد باتشات ذات مخاطر حالياً.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {topRiskBatches.map((b) => {
                const item = state.items.find((i) => i.id === b.itemId);
                const days = getDaysUntil(b.expiryDate);
                const waitingDays = getBatchWaitingDays(b);
                return (
                  <li key={b.id} className="flex items-center justify-between gap-3 py-3.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenBatch(b.id)}
                          className="font-mono text-sm font-bold text-[#0F766E] hover:underline dark:text-teal-400"
                        >
                          {b.batchCode}
                        </button>
                        <RoutingTag routing={b.routing} />
                        {b.stopShipActive && (
                          <span className="text-[11px] font-semibold text-red-700 dark:text-red-400">
                            · إيقاف شحن
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-300">
                        {item?.name || '—'} · متبقي {formatNumber(b.remainingQty)} {item?.unit || ''}
                      </p>
                      <p className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                        <Clock className="h-3 w-3" />
                        <span>
                          {days <= 0 ? 'منتهي الصلاحية' : `متبقي على الصلاحية: ${days} يوم`}
                          {waitingDays > 0 ? ` · معلّق ${waitingDays} يوم` : ''}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenTraceability(b.id)}
                      className="no-print shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:text-slate-200"
                    >
                      فحص الأثر
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Early Drift Alerts */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-red-600 dark:text-red-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                إنذارات الانحراف المبكر للمورّدين
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('suppliers')}
              className="no-print inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400"
            >
              <span>تقييم المورّدين</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
            </button>
          </div>

          {driftAlerts.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              لا توجد انحرافات متتالية مرصودة حالياً في أداء المورّدين.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {driftAlerts.map((s) => (
                <li key={s.supplier} className="py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 dark:text-white">{s.supplier}</span>
                    <span className="font-mono text-xs font-semibold text-red-700 dark:text-red-400">
                      تقييم {s.score}/100
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{s.driftAlert}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Value Recovery + At-Risk Work Orders */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              فرص إنقاذ القيمة وإعادة التوجيه
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('suppliers')}
              className="no-print text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400"
            >
              عرض جميع التوصيات
            </button>
          </div>
          {recoveryList.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد باتشات تحتاج خطة إنقاذ حالياً.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {recoveryList.map((rec) => (
                <li key={rec.batch.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenBatch(rec.batch.id)}
                        className="font-mono text-xs font-bold text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        {rec.batch.batchCode}
                      </button>
                      <RoutingTag routing={rec.routing} className="text-[11px]" />
                      <span className="text-xs text-slate-500">{rec.itemName}</span>
                    </div>
                    {canViewFinance && rec.fullLossValue > 0 && (
                      <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        إنقاذ متوقع: {formatCurrency(rec.estimatedRescueValue)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{rec.suggestion}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                أوامر الشغل الأقرب للاستحقاق
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('work_orders')}
              className="no-print text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400"
            >
              الأوامر
            </button>
          </div>
          {atRiskOrders.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد أوامر شغل مفتوحة حالياً.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {atRiskOrders.map((wo) => {
                const pct = Math.min(100, Math.round((wo.fulfilledQty / Math.max(1, wo.targetQty)) * 100));
                return (
                  <li key={wo.id} className="py-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{wo.orderCode}</span>
                      <span className="tabular-nums text-slate-500">تسليم: {formatDateAr(wo.dueDate)}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                      <span className="truncate">{wo.customerOrLine}</span>
                      <span className="font-mono font-semibold">{pct}%</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
