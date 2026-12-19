import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpLeft,
  Factory,
  Package,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AppDatabaseState,
  AppUser,
  NavSection,
  PermissionKey,
} from '../types/domain';
import {
  formatDateTimeAr,
  formatNumber,
  getBatchRouting,
  getDaysUntil,
  getUniqueRoutings,
  hasPermission,
} from '../services/dataService';
import { ROLE_META } from '../data/seed';
import { RoutingTag } from './RoutingTag';

interface DashboardViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  onNavigate: (section: NavSection) => void;
  onOpenBatch: (batchId: string) => void;
}

const CUSTOM_ROUTING_COLORS = ['#4F46E5', '#7C3AED', '#0D9488', '#475569', '#DB2777'];

function getRoutingChartColor(routing: string, customIndex = 0): string {
  const normalized = routing.trim().toUpperCase();
  if (!normalized || normalized === 'WAITING') return '#D97706';
  if (normalized === 'EU') return '#0F766E';
  if (normalized === 'FDA') return '#0284C7';
  if (normalized === 'DROP') return '#DC2626';
  return CUSTOM_ROUTING_COLORS[customIndex % CUSTOM_ROUTING_COLORS.length];
}

function getYieldColor(yieldPct: number): string {
  if (yieldPct >= 95) return '#0F766E';
  if (yieldPct >= 85) return '#0284C7';
  return '#D97706';
}

interface RoutingChartDatum {
  name: string;
  count: number;
  share: number;
  receivedQty: number;
  remainingQty: number;
  color: string;
}

interface YieldChartDatum {
  batchId: string;
  batchCode: string;
  itemName: string;
  routing: string;
  unit: string;
  receivedQty: number;
  manufacturedQty: number;
  lossQty: number;
  yieldPct: number;
  fill: string;
}

interface ActiveItemChartDatum {
  itemId: string;
  name: string;
  fullName: string;
  sku: string;
  unit: string;
  batchCount: number;
  remainingQty: number;
  packagedQty: number;
  receivedQty: number;
  routings: string;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  currentUser,
  onNavigate,
  onOpenBatch,
}) => {
  const can = (p: PermissionKey) => hasPermission(currentUser, state.rolePermissions, p);

  const [selectedRoutingFilter, setSelectedRoutingFilter] = useState<string | null>(null);
  const [activeItemsMetric, setActiveItemsMetric] = useState<'batches' | 'qty'>('batches');

  const filteredBatches = useMemo(() => {
    if (!selectedRoutingFilter) return state.batches;
    return state.batches.filter((b) => getBatchRouting(b) === selectedRoutingFilter);
  }, [state.batches, selectedRoutingFilter]);

  const totalReceived = state.batches.reduce((acc, b) => acc + b.receivedQty, 0);
  const totalManufactured = state.batches.reduce((acc, b) => acc + b.manufacturedQty, 0);
  const totalPackaged = state.batches.reduce((acc, b) => acc + b.packagedQty, 0);
  const openIssues = state.issues.filter((i) => i.status !== 'resolved');
  const heldBatches = state.batches.filter((b) => b.status === 'on_hold');
  const expiringSoon = state.batches.filter(
    (b) => b.remainingQty > 0 && getDaysUntil(b.expiryDate) <= 30
  );

  // Per-item flow chart data (responds to interactive routing filter)
  const chartData = useMemo(
    () =>
      state.items
        .map((item) => {
          const itemBatches = filteredBatches.filter((b) => b.itemId === item.id);
          return {
            name: item.name.split(' ').slice(0, 2).join(' '),
            مستلم: itemBatches.reduce((s, b) => s + b.receivedQty, 0),
            مصنّع: itemBatches.reduce((s, b) => s + b.manufacturedQty, 0),
            منصرف: itemBatches.reduce((s, b) => s + b.packagedQty, 0),
          };
        })
        .filter((d) => !selectedRoutingFilter || d.مستلم > 0 || d.مصنّع > 0 || d.منصرف > 0),
    [state.items, filteredBatches, selectedRoutingFilter]
  );

  const yieldRate =
    totalReceived > 0 && totalManufactured > 0
      ? ((totalManufactured / Math.max(1, state.batches.filter((b) => b.manufacturedQty > 0).reduce((s, b) => s + b.receivedQty, 0))) * 100).toFixed(1)
      : '0.0';

  const recentMovements = state.movements.slice(0, 6);

  // Routing status donut data (always reflects all batches so user can switch filter freely)
  const routingChartData = useMemo<RoutingChartDatum[]>(() => {
    const labels = getUniqueRoutings(state.batches);
    // Keep EU, FDA, DROP, WAITING in clear order first, then any custom routings
    const priority = ['EU', 'FDA', 'DROP', 'WAITING'];
    const ordered = [...labels].sort((a, b) => {
      const ia = priority.indexOf(a.toUpperCase());
      const ib = priority.indexOf(b.toUpperCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });

    const totalBatches = Math.max(1, state.batches.length);
    let customIdx = 0;
    return ordered.map((label) => {
      const matched = state.batches.filter((b) => getBatchRouting(b) === label);
      const isStandard = priority.includes(label.toUpperCase());
      const color = getRoutingChartColor(label, isStandard ? 0 : customIdx++);
      return {
        name: label,
        count: matched.length,
        share: Math.round((matched.length / totalBatches) * 100),
        receivedQty: matched.reduce((s, b) => s + b.receivedQty, 0),
        remainingQty: matched.reduce((s, b) => s + b.remainingQty, 0),
        color,
      };
    });
  }, [state.batches]);

  // Batch yield percentage chart data
  const batchYieldData = useMemo<YieldChartDatum[]>(() => {
    return filteredBatches
      .filter((b) => b.receivedQty > 0 && b.manufacturedQty > 0)
      .map((b) => {
        const item = state.items.find((i) => i.id === b.itemId);
        const pct = Number(((b.manufacturedQty / b.receivedQty) * 100).toFixed(1));
        const lossQty = Math.max(0, Number((b.receivedQty - b.manufacturedQty).toFixed(2)));
        return {
          batchId: b.id,
          batchCode: b.batchCode,
          itemName: item?.name || '—',
          routing: getBatchRouting(b),
          unit: item?.unit || '',
          receivedQty: b.receivedQty,
          manufacturedQty: b.manufacturedQty,
          lossQty,
          yieldPct: pct,
          fill: getYieldColor(pct),
        };
      })
      .sort((a, b) => a.yieldPct - b.yieldPct)
      .slice(0, 12);
  }, [filteredBatches, state.items]);

  const avgFilteredYield = useMemo(() => {
    if (batchYieldData.length === 0) return null;
    const sum = batchYieldData.reduce((acc, b) => acc + b.yieldPct, 0);
    return (sum / batchYieldData.length).toFixed(1);
  }, [batchYieldData]);

  // Active items horizontal bar chart data
  const activeItemsData = useMemo<ActiveItemChartDatum[]>(() => {
    return state.items
      .map((item) => {
        const itemBatches = filteredBatches.filter((b) => b.itemId === item.id);
        const routingSet = Array.from(new Set(itemBatches.map((b) => getBatchRouting(b))));
        return {
          itemId: item.id,
          name: item.name.length > 18 ? `${item.name.slice(0, 18)}…` : item.name,
          fullName: item.name,
          sku: item.sku,
          unit: item.unit,
          batchCount: itemBatches.length,
          remainingQty: itemBatches.reduce((s, b) => s + b.remainingQty, 0),
          packagedQty: itemBatches.reduce((s, b) => s + b.packagedQty, 0),
          receivedQty: itemBatches.reduce((s, b) => s + b.receivedQty, 0),
          routings: routingSet.join('، ') || '—',
        };
      })
      .filter((d) => d.batchCount > 0)
      .sort((a, b) =>
        activeItemsMetric === 'batches'
          ? b.batchCount - a.batchCount
          : b.remainingQty + b.packagedQty - (a.remainingQty + a.packagedQty)
      )
      .slice(0, 8);
  }, [state.items, filteredBatches, activeItemsMetric]);

  const toggleRoutingFilter = (routing: string) => {
    setSelectedRoutingFilter((prev) => (prev === routing ? null : routing));
  };

  return (
    <div className="space-y-6">
      {/* Header & Role Quick Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#0F766E] dark:text-teal-400">
            {ROLE_META[currentUser.role].label} · {currentUser.department}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            ملخص عمليات الإنتاج والباتشات
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {can('create_receiving') && (
            <button
              type="button"
              onClick={() => onNavigate('receiving')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#115E59] whitespace-nowrap shrink-0"
            >
              <ArrowDownLeft className="h-4 w-4" />
              <span>تسجيل استلام</span>
            </button>
          )}
          {can('create_manufacturing') && (
            <button
              type="button"
              onClick={() => onNavigate('manufacturing')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              <Factory className="h-4 w-4" />
              <span>تسجيل تصنيع</span>
            </button>
          )}
          {can('create_packaging') && (
            <button
              type="button"
              onClick={() => onNavigate('packaging')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              <Package className="h-4 w-4" />
              <span>صرف وتعبئة</span>
            </button>
          )}
        </div>
      </div>

      {/* Unified Single-Elevation KPI Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
        <div className="bg-white p-5 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">إجمالي المستلم</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
            {formatNumber(totalReceived)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            عبر <span className="font-mono">{state.batches.length}</span> باتش مسجل
          </div>
        </div>

        <div className="bg-white p-5 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">إجمالي المصنّع</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#0F766E] tabular-nums dark:text-teal-400">
            {formatNumber(totalManufactured)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            نسبة التحويل <span className="font-mono tabular-nums">{yieldRate}%</span>
          </div>
        </div>

        <div className="bg-white p-5 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">المنصرف للتعبئة</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
            {formatNumber(totalPackaged)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            مربوط بـ <span className="font-mono">{state.workOrders.length}</span> أوامر شغل
          </div>
        </div>

        <div className="bg-white p-5 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">بلاغات وإيقافات نشطة</div>
          <div className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${openIssues.length > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>
            {openIssues.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {heldBatches.length} باتش موقوف · {expiringSoon.length} قريب الانتهاء
          </div>
        </div>
      </div>

      {/* Active Cross-Filter Banner */}
      {selectedRoutingFilter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0F766E]/30 bg-teal-50/70 px-4 py-2.5 text-xs dark:border-teal-500/30 dark:bg-teal-950/30">
          <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100">
            <span>تتم تصفية الرسوم البيانية حسب التوجيه:</span>
            <RoutingTag routing={selectedRoutingFilter} />
            <span className="text-slate-500 dark:text-slate-400">
              ({formatNumber(filteredBatches.length)} باتش)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedRoutingFilter(null)}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-md px-2 py-1 font-semibold text-[#0F766E] hover:bg-teal-100/70 dark:text-teal-300 dark:hover:bg-teal-900/40"
          >
            <X className="h-3.5 w-3.5" />
            <span>إظهار كل التوجيهات</span>
          </button>
        </div>
      )}

      {/* Main Split: Flow Chart + Alerts Queue */}
      <div className="grid gap-6 lg:grid-cols-12 items-stretch">
        {/* Stage Balance Chart */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                توازن الكميات حسب الصنف والمرحلة
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                مقارنة فورية بين الكميات المستلمة والمصنّعة والمنصرفة لأوامر الشغل
                {selectedRoutingFilter ? ` · (${selectedRoutingFilter})` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400"
            >
              <span>التقارير التفصيلية</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 h-[280px] w-full min-w-0" dir="ltr">
            {chartData.length === 0 ? (
              <div dir="rtl" className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-6 text-center dark:border-slate-800">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  لا توجد أصناف أو كميات مسجلة بعد
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  ابدأ بإضافة أول صنف وتسجيل استلام باتش لتظهر المقارنة تلقائياً.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: 'none',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                      direction: 'rtl',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar dataKey="مستلم" fill="#94A3B8" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="مصنّع" fill="#0F766E" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="منصرف" fill="#0284C7" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Active Issues & Quality Alerts */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              تنبيهات الجودة وسير العمل
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('issues')}
              className="text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400"
            >
              عرض الكل
            </button>
          </div>

          {openIssues.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              لا توجد بلاغات أو تنبيهات معلقة حالياً.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {openIssues.slice(0, 4).map((issue) => (
                <li key={issue.id} className="py-3.5">
                  <button
                    type="button"
                    onClick={() => (issue.batchId ? onOpenBatch(issue.batchId) : onNavigate('issues'))}
                    className="w-full text-right group"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      {issue.severity === 'critical' ? (
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      )}
                      <span
                        className={
                          issue.severity === 'critical'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {issue.severity === 'critical' ? 'حرج' : issue.severity === 'high' ? 'أولوية عالية' : 'متوسط'}
                      </span>
                      {issue.batchCode && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="font-mono text-slate-500 dark:text-slate-400">{issue.batchCode}</span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-900 group-hover:text-[#0F766E] dark:text-slate-100 dark:group-hover:text-teal-400">
                      {issue.title}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      {issue.description}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Interactive Analytics Row: Routing Status Donut + Batch Yield % */}
      <div className="grid gap-6 lg:grid-cols-12 items-stretch">
        {/* Routing Status Donut Chart (EU / FDA / DROP / WAITING) */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                حالة التوجيه (EU / FDA / DROP)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                اضغط على أي وجهة لتصفية الرسوم البيانية حسبها
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('batch_routing')}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400 whitespace-nowrap"
            >
              <span>إدارة</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
            </button>
          </div>

          {routingChartData.length === 0 ? (
            <div className="mt-4 flex flex-1 min-h-[240px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-6 text-center dark:border-slate-800">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                لا توجد باتشات لتوزيع التوجيه بعد
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                ستظهر نسب <span dir="ltr" className="font-mono">EU · FDA · DROP · WAITING</span> تلقائياً عند تسجيل الباتشات.
              </p>
            </div>
          ) : (
            <div className="mt-4 flex flex-1 flex-col gap-4">
              <div className="relative h-[220px] w-full min-w-0" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={routingChartData}
                      dataKey="count"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={90}
                      paddingAngle={2}
                      strokeWidth={0}
                      onClick={(_data, index) => {
                        const entry = routingChartData[index];
                        if (entry?.name) toggleRoutingFilter(entry.name);
                      }}
                      className="cursor-pointer outline-none"
                    >
                      {routingChartData.map((entry) => {
                        const isDimmed =
                          selectedRoutingFilter !== null && selectedRoutingFilter !== entry.name;
                        return (
                          <Cell
                            key={entry.name}
                            fill={entry.color}
                            fillOpacity={isDimmed ? 0.25 : 1}
                          />
                        );
                      })}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0]?.payload as RoutingChartDatum | undefined;
                        if (!d) return null;
                        return (
                          <div
                            dir="rtl"
                            className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-50 shadow-lg"
                          >
                            <div className="flex items-center gap-2 font-semibold">
                              <span
                                className="h-2.5 w-2.5 rounded-sm shrink-0"
                                style={{ backgroundColor: d.color }}
                              />
                              <span dir="ltr" className="font-mono">{d.name}</span>
                              <span className="text-slate-400">({d.share}%)</span>
                            </div>
                            <div className="mt-1 space-y-0.5 text-slate-300 tabular-nums">
                              <div>عدد الباتشات: <span className="font-mono text-white">{formatNumber(d.count)}</span></div>
                              <div>إجمالي المستلم: <span className="font-mono text-white">{formatNumber(d.receivedQty)}</span></div>
                              <div>الرصيد المتبقي: <span className="font-mono text-white">{formatNumber(d.remainingQty)}</span></div>
                            </div>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatNumber(selectedRoutingFilter ? filteredBatches.length : state.batches.length)}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {selectedRoutingFilter || 'إجمالي الباتشات'}
                  </span>
                </div>
              </div>

              <div className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                {routingChartData.map((r) => {
                  const isActive = selectedRoutingFilter === r.name;
                  return (
                    <button
                      key={r.name}
                      type="button"
                      onClick={() => toggleRoutingFilter(r.name)}
                      className={`flex min-h-[38px] w-full items-center justify-between gap-2 px-2 py-1.5 text-right text-xs transition-colors rounded-md ${
                        isActive
                          ? 'bg-teal-50/80 dark:bg-teal-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: r.color }}
                        />
                        <span dir="ltr" className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                          {r.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="text-slate-500 dark:text-slate-400">
                          متبقي <span className="font-mono text-slate-700 dark:text-slate-200">{formatNumber(r.remainingQty)}</span>
                        </span>
                        <span className="w-12 text-left font-mono font-semibold text-slate-900 dark:text-white">
                          {r.count} ({r.share}%)
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Batch Yield Percentage Chart */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                نسبة إنتاجية الباتشات (%)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                نسبة الكمية المصنّعة إلى المستلمة لكل باتش — اضغط على أي عمود لفتح تفاصيل الباتش
              </p>
            </div>
            {avgFilteredYield !== null && (
              <div className="text-left">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">المتوسط</div>
                <div className="font-mono text-base font-bold tabular-nums text-[#0F766E] dark:text-teal-400">
                  {avgFilteredYield}%
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-1 flex-col">
            {batchYieldData.length === 0 ? (
              <div className="flex flex-1 min-h-[260px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-6 text-center dark:border-slate-800">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  لا توجد عمليات تصنيع مكتملة لحساب الإنتاجية
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  سجّل كمية التصنيع لأي باتش مستلم لتظهر نسب الإنتاجية ومقارنة الفاقد فوراً.
                </p>
              </div>
            ) : (
              <>
                <div className="h-[260px] w-full min-w-0" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={batchYieldData}
                      margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="batchCode"
                        tick={{ fontSize: 10, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, (max: number) => Math.max(105, Math.ceil(max / 10) * 10)]}
                        unit="%"
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ReferenceLine
                        y={100}
                        stroke="#0F766E"
                        strokeDasharray="4 4"
                        strokeOpacity={0.65}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const d = payload[0]?.payload as YieldChartDatum | undefined;
                          if (!d) return null;
                          return (
                            <div
                              dir="rtl"
                              className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-50 shadow-lg"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span dir="ltr" className="font-mono font-bold text-white">
                                  {d.batchCode}
                                </span>
                                <span dir="ltr" className="font-mono text-[11px] text-teal-300">
                                  {d.routing}
                                </span>
                              </div>
                              <div className="mt-0.5 text-slate-300">{d.itemName}</div>
                              <div className="mt-1.5 space-y-0.5 border-t border-slate-700 pt-1.5 tabular-nums">
                                <div>
                                  نسبة الإنتاجية:{' '}
                                  <span className="font-mono font-bold text-white">{d.yieldPct}%</span>
                                </div>
                                <div>
                                  المستلم: <span className="font-mono text-white">{formatNumber(d.receivedQty)} {d.unit}</span>
                                </div>
                                <div>
                                  المصنّع: <span className="font-mono text-white">{formatNumber(d.manufacturedQty)} {d.unit}</span>
                                </div>
                                <div>
                                  الفاقد: <span className="font-mono text-amber-300">{formatNumber(d.lossQty)} {d.unit}</span>
                                </div>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar
                        dataKey="yieldPct"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={32}
                        className="cursor-pointer"
                        onClick={(_data, index) => {
                          const entry = batchYieldData[index];
                          if (entry?.batchId) onOpenBatch(entry.batchId);
                        }}
                      >
                        {batchYieldData.map((entry) => (
                          <Cell key={entry.batchId} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#0F766E]" />
                      95% فأعلى (ممتاز)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#0284C7]" />
                      85% – 94% (مقبول)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#D97706]" />
                      أقل من 85% (متابعة فاقد)
                    </span>
                  </div>
                  <span className="text-slate-400">الخط المتقطع = 100%</span>
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      {/* Active Items Interactive Chart */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 pb-4 border-b border-slate-100 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              الأصناف النشطة
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              ترتيب الأصناف الأكثر حركة حسب عدد الباتشات أو الرصيد المتاح والمنصرف
              {selectedRoutingFilter ? ` · (${selectedRoutingFilter})` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/70 p-0.5 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setActiveItemsMetric('batches')}
                className={`min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeItemsMetric === 'batches'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                عدد الباتشات
              </button>
              <button
                type="button"
                onClick={() => setActiveItemsMetric('qty')}
                className={`min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeItemsMetric === 'qty'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                المتبقي والمنصرف
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('items')}
              className="inline-flex min-h-[34px] items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400 whitespace-nowrap"
            >
              <span>سجل الأصناف</span>
              <ArrowUpLeft className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {activeItemsData.length === 0 ? (
          <div className="mt-4 flex min-h-[200px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-6 text-center dark:border-slate-800">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              لا توجد أصناف نشطة في هذا العرض
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              أضف صنفاً واربطه بباتش لتظهر مقارنة نشاط الأصناف مباشرة هنا.
            </p>
          </div>
        ) : (
          <div
            className="mt-4 w-full min-w-0"
            style={{ height: `${Math.max(220, activeItemsData.length * 46)}px` }}
            dir="ltr"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={activeItemsData}
                layout="vertical"
                margin={{ top: 4, right: 24, left: 12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={activeItemsMetric === 'qty'}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={130}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0]?.payload as ActiveItemChartDatum | undefined;
                    if (!d) return null;
                    return (
                      <div
                        dir="rtl"
                        className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-50 shadow-lg"
                      >
                        <div className="font-semibold text-white">{d.fullName}</div>
                        <div className="font-mono text-[11px] text-slate-400">{d.sku}</div>
                        <div className="mt-1.5 space-y-0.5 border-t border-slate-700 pt-1.5 tabular-nums">
                          <div>
                            عدد الباتشات: <span className="font-mono text-white">{formatNumber(d.batchCount)}</span>
                          </div>
                          <div>
                            إجمالي المستلم: <span className="font-mono text-white">{formatNumber(d.receivedQty)} {d.unit}</span>
                          </div>
                          <div>
                            المنصرف للتعبئة: <span className="font-mono text-sky-300">{formatNumber(d.packagedQty)} {d.unit}</span>
                          </div>
                          <div>
                            الرصيد المتبقي: <span className="font-mono text-teal-300">{formatNumber(d.remainingQty)} {d.unit}</span>
                          </div>
                          <div>
                            التوجيهات: <span dir="ltr" className="font-mono text-amber-300">{d.routings}</span>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                {activeItemsMetric === 'batches' ? (
                  <Bar
                    dataKey="batchCount"
                    name="عدد الباتشات"
                    fill="#0F766E"
                    radius={[0, 4, 4, 0]}
                    barSize={22}
                    className="cursor-pointer"
                    onClick={() => onNavigate('items')}
                  />
                ) : (
                  <>
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                    <Bar
                      dataKey="remainingQty"
                      name="الرصيد المتبقي"
                      stackId="qty"
                      fill="#0F766E"
                      barSize={22}
                      className="cursor-pointer"
                      onClick={() => onNavigate('items')}
                    />
                    <Bar
                      dataKey="packagedQty"
                      name="المنصرف للتعبئة"
                      stackId="qty"
                      fill="#0284C7"
                      radius={[0, 4, 4, 0]}
                      barSize={22}
                      className="cursor-pointer"
                      onClick={() => onNavigate('items')}
                    />
                  </>
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Recent Stage Movements */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            أحدث حركات الباتشات عبر المراحل
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('batches')}
            className="text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400"
          >
            سجل الباتشات الكامل
          </button>
        </div>

        {recentMovements.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            لا توجد حركات مسجلة حتى الآن.
          </p>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-right text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3">الباتش</th>
                    <th className="px-5 py-3">التوجيه</th>
                    <th className="px-5 py-3">الصنف</th>
                    <th className="px-5 py-3">المرحلة</th>
                    <th className="px-5 py-3">أمر الشغل / المرجع</th>
                    <th className="px-5 py-3">المنفّذ</th>
                    <th className="px-5 py-3 text-left">الكمية</th>
                    <th className="px-5 py-3 text-left">الوقت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentMovements.map((mv) => {
                    const item = state.items.find((i) => i.id === mv.itemId);
                    const batch = state.batches.find((b) => b.id === mv.batchId);
                    const stageText =
                      mv.stage === 'receiving' ? 'الاستلام' : mv.stage === 'manufacturing' ? 'التصنيع' : 'التعبئة';
                    return (
                      <tr
                        key={mv.id}
                        onClick={() => onOpenBatch(mv.batchId)}
                        className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          {mv.batchCode}
                        </td>
                        <td className="px-5 py-3">
                          <RoutingTag routing={batch?.routing} className="text-[11px]" />
                        </td>
                        <td className="px-5 py-3 text-slate-800 dark:text-slate-200">{item?.name || '—'}</td>
                        <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">{stageText}</td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {mv.workOrderCode || mv.referenceNo || mv.lineName || '—'}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">{mv.performedByName}</td>
                        <td className="px-5 py-3 text-left font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-white">
                          {formatNumber(mv.quantity)} {mv.unit}
                        </td>
                        <td className="px-5 py-3 text-left text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          {formatDateTimeAr(mv.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {recentMovements.map((mv) => {
                const item = state.items.find((i) => i.id === mv.itemId);
                const batch = state.batches.find((b) => b.id === mv.batchId);
                const stageText =
                  mv.stage === 'receiving' ? 'الاستلام' : mv.stage === 'manufacturing' ? 'التصنيع' : 'التعبئة';
                return (
                  <li key={mv.id}>
                    <button
                      type="button"
                      onClick={() => onOpenBatch(mv.batchId)}
                      className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium text-slate-900 dark:text-white">
                            {item?.name || '—'}
                          </span>
                          <RoutingTag routing={batch?.routing} className="text-[10px]" />
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{mv.batchCode}</span>
                          <span className="mx-1.5">·</span>
                          <span>{stageText}</span>
                          {mv.workOrderCode && (
                            <>
                              <span className="mx-1.5">·</span>
                              <span className="font-mono text-[#0F766E] dark:text-teal-400">{mv.workOrderCode}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 text-left">
                        <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-white">
                          {formatNumber(mv.quantity)} {mv.unit}
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums">{formatDateTimeAr(mv.createdAt)}</div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
    </div>
  );
};
