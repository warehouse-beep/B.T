import React, { useMemo, useState } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import type { AppDatabaseState, AppUser, WorkOrder, WorkOrderStatus } from '../types/domain';
import { formatDateAr, formatNumber, getDaysUntil, hasPermission } from '../services/dataService';
import { RoutingTag } from './RoutingTag';
import { SearchableItemSelect } from './SearchableItemSelect';
import { SmartFilterBar, matchesSmartSearch } from './SmartFilterBar';

interface WorkOrdersViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  onCreateWorkOrder: (wo: Omit<WorkOrder, 'id' | 'fulfilledQty' | 'status' | 'createdAt'>) => void;
  onOpenBatch: (batchId: string) => void;
}

const WO_STATUS_LABEL: Record<WorkOrderStatus, string> = {
  open: 'مفتوح',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتمل',
  paused: 'موقوف مؤقتاً',
};

export const WorkOrdersView: React.FC<WorkOrdersViewProps> = ({
  state,
  currentUser,
  onCreateWorkOrder,
  onOpenBatch,
}) => {
  const canManage = hasPermission(currentUser, state.rolePermissions, 'manage_work_orders');
  const [showForm, setShowForm] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | WorkOrderStatus>('all');
  const [itemFilter, setItemFilter] = useState<string>('all');
  const [dueFilter, setDueFilter] = useState<'all' | 'overdue' | 'due_7' | 'on_track'>('all');
  const [orderCode, setOrderCode] = useState('');
  const [itemId, setItemId] = useState(state.items[0]?.id || '');
  const [targetQty, setTargetQty] = useState('');
  const [customerOrLine, setCustomerOrLine] = useState('');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 10);
    return d.toISOString().slice(0, 10);
  });

  const effectiveItemId = state.items.some((i) => i.id === itemId) ? itemId : state.items[0]?.id || '';

  const filteredWorkOrders = useMemo(() => {
    return state.workOrders.filter((wo) => {
      if (statusFilter !== 'all' && wo.status !== statusFilter) return false;
      if (itemFilter !== 'all' && wo.itemId !== itemFilter) return false;

      if (dueFilter !== 'all') {
        const days = getDaysUntil(wo.dueDate);
        if (dueFilter === 'overdue' && (wo.status === 'completed' || days >= 0)) return false;
        if (dueFilter === 'due_7' && (wo.status === 'completed' || days < 0 || days > 7)) return false;
        if (dueFilter === 'on_track' && (wo.status !== 'completed' && days <= 7)) return false;
      }

      const item = state.items.find((i) => i.id === wo.itemId);
      const linkedBatchCodes = state.movements
        .filter((m) => m.stage === 'packaging' && m.workOrderCode?.toUpperCase() === wo.orderCode.toUpperCase())
        .map((m) => m.batchCode);

      return matchesSmartSearch(query, [
        wo.orderCode,
        wo.customerOrLine,
        item?.name,
        item?.sku,
        ...linkedBatchCodes,
      ]);
    });
  }, [state.workOrders, state.items, state.movements, query, statusFilter, itemFilter, dueFilter]);

  const activeFilterCount =
    (query.trim() ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (itemFilter !== 'all' ? 1 : 0) +
    (dueFilter !== 'all' ? 1 : 0);

  const resetFilters = () => {
    setQuery('');
    setStatusFilter('all');
    setItemFilter('all');
    setDueFilter('all');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderCode.trim() || !effectiveItemId || Number(targetQty) <= 0) return;
    onCreateWorkOrder({
      orderCode: orderCode.trim().toUpperCase(),
      itemId: effectiveItemId,
      targetQty: Number(targetQty),
      customerOrLine: customerOrLine.trim() || 'خط التعبئة الرئيسي',
      dueDate,
    });
    setCustomerOrLine('');
    setOrderCode('');
    setTargetQty('');
    setShowForm(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            أوامر الشغل والربط بالباتشات
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            متابعة نسب إنجاز أوامر الشغل واستعراض الباتشات المنصرفة لكل طلبية.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>أمر شغل جديد</span>
          </button>
        )}
      </div>

      {showForm && canManage && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">إنشاء أمر شغل جديد</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">رقم أمر الشغل</label>
              <input
                required
                dir="ltr"
                value={orderCode}
                onChange={(e) => setOrderCode(e.target.value)}
                placeholder="WO-001"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-left font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="wo-item-search" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                الصنف المطلوب (اكتب الاسم أو الكود للبحث)
              </label>
              <SearchableItemSelect
                id="wo-item-search"
                required
                items={state.items}
                value={effectiveItemId}
                onChange={setItemId}
                placeholder="ابحث باسم الصنف أو الكود..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">الكمية المستهدفة</label>
              <input
                required
                type="number"
                min="1"
                value={targetQty}
                onChange={(e) => setTargetQty(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">العميل / وصف التعبئة</label>
              <input
                required
                value={customerOrLine}
                onChange={(e) => setCustomerOrLine(e.target.value)}
                placeholder="مثال: عقد توزيع المنطقة الشرقية — عبوة 500 مل"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">تاريخ التسليم</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
            >
              حفظ أمر الشغل
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      <SmartFilterBar
        query={query}
        onQueryChange={setQuery}
        searchPlaceholder="بحث ذكي برقم أمر الشغل أو الصنف أو العميل أو باتش مرتبط..."
        primaryControls={
          <>
            <select
              aria-label="تصفية حسب الحالة"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | WorkOrderStatus)}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">كل الحالات</option>
              <option value="open">مفتوح</option>
              <option value="in_progress">قيد التنفيذ</option>
              <option value="paused">موقوف مؤقتاً</option>
              <option value="completed">مكتمل</option>
            </select>
            <select
              aria-label="تصفية حسب الصنف"
              value={itemFilter}
              onChange={(e) => setItemFilter(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">كل الأصناف</option>
              {state.items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name}
                </option>
              ))}
            </select>
            <select
              aria-label="تصفية حسب حالة التسليم"
              value={dueFilter}
              onChange={(e) => setDueFilter(e.target.value as 'all' | 'overdue' | 'due_7' | 'on_track')}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">كل مواعيد التسليم</option>
              <option value="overdue">متأخر عن الموعد</option>
              <option value="due_7">مستحق خلال 7 أيام</option>
              <option value="on_track">في المسار السليم / مكتمل</option>
            </select>
          </>
        }
        activeCount={activeFilterCount}
        onReset={resetFilters}
        totalCount={state.workOrders.length}
        filteredCount={filteredWorkOrders.length}
        countLabel="أمر شغل"
      />

      <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        {filteredWorkOrders.length === 0 ? (
          <p className="p-12 text-center text-sm text-slate-500">
            {state.workOrders.length === 0
              ? 'لا توجد أوامر شغل مسجلة حتى الآن.'
              : 'لا توجد أوامر شغل مطابقة للفلاتر الحالية.'}
          </p>
        ) : filteredWorkOrders.map((wo) => {
          const item = state.items.find((i) => i.id === wo.itemId);
          const pct = Math.min(100, Math.round((wo.fulfilledQty / Math.max(1, wo.targetQty)) * 100));
          const linkedMovements = state.movements.filter(
            (m) => m.stage === 'packaging' && m.workOrderCode?.toUpperCase() === wo.orderCode.toUpperCase()
          );

          return (
            <div key={wo.id} className="p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <ClipboardList className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">{wo.orderCode}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-medium ${
                        wo.status === 'completed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : wo.status === 'paused'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-[#0F766E] dark:text-teal-400'
                      }`}
                    >
                      {WO_STATUS_LABEL[wo.status]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">التسليم: {formatDateAr(wo.dueDate)}</span>
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">
                    {item?.name || '—'}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{wo.customerOrLine}</p>
                </div>

                <div className="shrink-0 sm:text-left">
                  <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatNumber(wo.fulfilledQty)} / {formatNumber(wo.targetQty)} {item?.unit}
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">{pct}% منجز</div>
                </div>
              </div>

              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    wo.status === 'paused'
                      ? 'bg-red-500'
                      : wo.status === 'completed'
                      ? 'bg-emerald-600'
                      : 'bg-[#0F766E]'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              {linkedMovements.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                  <span className="text-slate-400">الباتشات المرتبطة:</span>
                  {linkedMovements.map((mv) => {
                    const batch = state.batches.find((b) => b.id === mv.batchId);
                    return (
                      <button
                        key={mv.id}
                        type="button"
                        onClick={() => onOpenBatch(mv.batchId)}
                        className="inline-flex items-center gap-1.5 font-mono font-medium text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        <span>{mv.batchCode} ({formatNumber(mv.quantity)} {mv.unit})</span>
                        <RoutingTag routing={batch?.routing} className="text-[11px]" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
