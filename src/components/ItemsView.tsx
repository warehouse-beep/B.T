import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Layers, Pencil, Plus, X } from 'lucide-react';
import type { AppDatabaseState, AppUser, BatchStatus, ItemCatalog } from '../types/domain';
import {
  formatCurrency,
  formatDateAr,
  formatNumber,
  generateNextItemSku,
  getBatchRouting,
  getItemNatureAnalytics,
  hasPermission,
} from '../services/dataService';
import { RoutingTag } from './RoutingTag';
import { SmartFilterBar, matchesSmartSearch } from './SmartFilterBar';

type ActionResult = { error?: string; message?: string };

interface ItemsViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  selectedItemId: string | null;
  canViewFinance?: boolean;
  canEditItemName?: boolean;
  onSelectItem: (itemId: string | null) => void;
  onCreateItem: (item: Omit<ItemCatalog, 'id' | 'createdAt'>) => ActionResult | Promise<ActionResult>;
  onOpenBatch: (batchId: string) => void;
  onUpdateUnitCost?: (itemId: string, unitCost: number) => ActionResult | Promise<ActionResult>;
  onUpdateItemName?: (itemId: string, newName: string) => ActionResult | Promise<ActionResult>;
}

const STATUS_LABEL: Record<BatchStatus, string> = {
  received: 'مستلم',
  manufacturing: 'مصنّع',
  packaging: 'قيد التعبئة',
  completed: 'مكتمل',
  on_hold: 'موقوف للجودة',
};

export const ItemsView: React.FC<ItemsViewProps> = ({
  state,
  currentUser,
  selectedItemId,
  canViewFinance = false,
  canEditItemName = false,
  onSelectItem,
  onCreateItem,
  onOpenBatch,
  onUpdateUnitCost,
  onUpdateItemName,
}) => {
  const canCreate = hasPermission(currentUser, state.rolePermissions, 'create_item');
  const allowRename = canEditItemName || hasPermission(currentUser, state.rolePermissions, 'edit_item_name');

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'available' | 'low_alert' | 'empty'>('all');
  const [naturePresenceFilter, setNaturePresenceFilter] = useState<'all' | 'has_nature' | 'no_nature'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'remaining_desc' | 'batches_desc' | 'sku'>('name');
  const [showAdd, setShowAdd] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add item form
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState<ItemCatalog['unit']>('كجم');
  const [shelfLifeDays, setShelfLifeDays] = useState('365');
  const [minAlertQty, setMinAlertQty] = useState('0');
  const [unitCost, setUnitCost] = useState('');

  // Inline unit cost edit
  const [editingCostItemId, setEditingCostItemId] = useState<string | null>(null);
  const [costDraft, setCostDraft] = useState('');

  // Inline item name edit
  const [editingNameItemId, setEditingNameItemId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);

  const itemStats = useMemo(() => {
    return state.items.map((item) => {
      const batches = state.batches.filter((b) => b.itemId === item.id);
      const received = batches.reduce((s, b) => s + b.receivedQty, 0);
      const manufactured = batches.reduce((s, b) => s + b.manufacturedQty, 0);
      const packaged = batches.reduce((s, b) => s + b.packagedQty, 0);
      const remaining = batches.reduce((s, b) => s + b.remainingQty, 0);

      const byRoutingMap = new Map<string, { routing: string; count: number; remaining: number; received: number }>();
      for (const b of batches) {
        const r = getBatchRouting(b);
        const cur = byRoutingMap.get(r) || { routing: r, count: 0, remaining: 0, received: 0 };
        cur.count += 1;
        cur.remaining = Number((cur.remaining + b.remainingQty).toFixed(2));
        cur.received = Number((cur.received + b.receivedQty).toFixed(2));
        byRoutingMap.set(r, cur);
      }
      const byRouting = Array.from(byRoutingMap.values()).sort((a, b) =>
        a.routing === 'WAITING' ? -1 : b.routing === 'WAITING' ? 1 : a.routing.localeCompare(b.routing, 'ar')
      );

      const natureGradeBreakdown = getItemNatureAnalytics(state, {
        itemId: item.id,
        splitByGrade: true,
      });

      return { item, batches, received, manufactured, packaged, remaining, byRouting, natureGradeBreakdown };
    });
  }, [state]);

  const uniqueCategories = useMemo(() => {
    const set = new Set<string>();
    for (const it of state.items) {
      if (it.category?.trim()) set.add(it.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.items]);

  const uniqueUnits = useMemo(() => {
    const set = new Set<string>();
    for (const it of state.items) {
      if (it.unit?.trim()) set.add(it.unit.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.items]);

  const filteredStats = useMemo(() => {
    const matched = itemStats.filter((s) => {
      if (categoryFilter !== 'all' && (s.item.category?.trim() || '') !== categoryFilter) return false;
      if (unitFilter !== 'all' && s.item.unit !== unitFilter) return false;
      if (stockFilter === 'available' && s.remaining <= 0) return false;
      if (stockFilter === 'empty' && s.remaining > 0) return false;
      if (stockFilter === 'low_alert') {
        const isLow = s.item.minAlertQty > 0 && s.remaining <= s.item.minAlertQty;
        if (!isLow) return false;
      }
      if (naturePresenceFilter === 'has_nature' && s.natureGradeBreakdown.length === 0) return false;
      if (naturePresenceFilter === 'no_nature' && s.natureGradeBreakdown.length > 0) return false;

      return matchesSmartSearch(query, [
        s.item.name,
        s.item.sku,
        s.item.category,
        s.item.unit,
        ...s.natureGradeBreakdown.flatMap((ng) => [ng.itemNature, ng.grade]),
        ...s.batches.flatMap((b) => [b.batchCode, getBatchRouting(b)]),
      ]);
    });

    return [...matched].sort((a, b) => {
      if (sortBy === 'remaining_desc') return b.remaining - a.remaining;
      if (sortBy === 'batches_desc') return b.batches.length - a.batches.length;
      if (sortBy === 'sku') return a.item.sku.localeCompare(b.item.sku, 'en');
      return a.item.name.localeCompare(b.item.name, 'ar');
    });
  }, [itemStats, query, categoryFilter, unitFilter, stockFilter, naturePresenceFilter, sortBy]);

  const advancedActiveCount =
    (unitFilter !== 'all' ? 1 : 0) +
    (naturePresenceFilter !== 'all' ? 1 : 0) +
    (sortBy !== 'name' ? 1 : 0);

  const activeFilterCount =
    advancedActiveCount +
    (query.trim() ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (stockFilter !== 'all' ? 1 : 0);

  const resetFilters = () => {
    setQuery('');
    setCategoryFilter('all');
    setUnitFilter('all');
    setStockFilter('all');
    setNaturePresenceFilter('all');
    setSortBy('name');
  };

  const activeStat =
    filteredStats.find((s) => s.item.id === selectedItemId) ||
    filteredStats[0] ||
    null;

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedSku = sku.trim().toUpperCase() || generateNextItemSku(state.items);
    const res = await onCreateItem({
      sku: resolvedSku,
      name,
      category: category.trim() || 'عام',
      unit,
      shelfLifeDays: Number(shelfLifeDays) || 365,
      minAlertQty: Number(minAlertQty) || 0,
      unitCost: canViewFinance && unitCost.trim() ? Math.max(0, Number(unitCost) || 0) : undefined,
    });
    if (res.error) {
      setFeedback({ type: 'err', text: res.error });
    } else {
      setFeedback({ type: 'ok', text: res.message || `تم إضافة الصنف بكود ${resolvedSku}.` });
      setSku('');
      setName('');
      setCategory('');
      setUnitCost('');
      setShowAdd(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#0F766E] dark:text-teal-400">
            <Layers className="h-4 w-4" />
            <span>التتبع المزدوج للأصناف والباتشات</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            الأصناف
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            تتبّع كل صنف لمعرفة عدد الباتشات التابعة له وإجمالي كمياته وتوزيعها حسب التوجيه.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setShowAdd((s) => {
                const next = !s;
                if (next) setSku(generateNextItemSku(state.items));
                return next;
              });
            }}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة صنف جديد</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span className="flex-1">{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-0.5 opacity-70 hover:opacity-100"
            aria-label="إغلاق الرسالة"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showAdd && canCreate && (
        <form
          onSubmit={handleAddItem}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            إضافة صنف جديد
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  رمز الصنف (تلقائي)
                </label>
                <button
                  type="button"
                  onClick={() => setSku(generateNextItemSku(state.items))}
                  className="text-[11px] font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                >
                  توليد جديد
                </button>
              </div>
              <input
                dir="ltr"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder={generateNextItemSku(state.items)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-left font-mono text-sm text-slate-900 focus:border-[#0F766E] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">اسم الصنف</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="أدخل اسم الصنف"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">الفئة</label>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="مثال: مواد خام"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">وحدة القياس</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as ItemCatalog['unit'])}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="كجم">كجم</option>
                <option value="لتر">لتر</option>
                <option value="وحدة">وحدة</option>
                <option value="كرتونة">كرتونة</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">مدة الصلاحية (يوم)</label>
              <input
                type="number"
                min="1"
                value={shelfLifeDays}
                onChange={(e) => setShelfLifeDays(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">حد التنبيه الأدنى</label>
              <input
                type="number"
                min="0"
                value={minAlertQty}
                onChange={(e) => setMinAlertQty(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            {canViewFinance && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  التكلفة التقديرية للوحدة (اختياري)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                  placeholder="0.00"
                  className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            )}
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
            >
              حفظ الصنف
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

      {/* Smart Filter Bar */}
      <SmartFilterBar
        query={query}
        onQueryChange={setQuery}
        searchPlaceholder="بحث ذكي باسم الصنف أو رمزه أو الطبيعة أو الدرجة أو رقم باتش..."
        primaryControls={
          <>
            {uniqueCategories.length > 0 && (
              <select
                aria-label="تصفية حسب الفئة"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="all">كل الفئات ({uniqueCategories.length})</option>
                {uniqueCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="تصفية حسب حالة الرصيد"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as 'all' | 'available' | 'low_alert' | 'empty')}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">كل حالات الرصيد</option>
              <option value="available">متاح بالمخزن</option>
              <option value="low_alert">تحت حد التنبيه</option>
              <option value="empty">بدون رصيد (0)</option>
            </select>
          </>
        }
        advancedControls={
          <>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">وحدة القياس</label>
              <select
                value={unitFilter}
                onChange={(e) => setUnitFilter(e.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل الوحدات</option>
                {uniqueUnits.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">تفريع الطبيعة والدرجة</label>
              <select
                value={naturePresenceFilter}
                onChange={(e) => setNaturePresenceFilter(e.target.value as 'all' | 'has_nature' | 'no_nature')}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">الكل</option>
                <option value="has_nature">له تفريع (طبيعة + درجة)</option>
                <option value="no_nature">بدون تفريع حتى الآن</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">ترتيب القائمة</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'name' | 'remaining_desc' | 'batches_desc' | 'sku')}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="name">اسم الصنف (أبجدي)</option>
                <option value="remaining_desc">الأعلى رصيداً متبقياً</option>
                <option value="batches_desc">الأكثر باتشات</option>
                <option value="sku">رمز الصنف (SKU)</option>
              </select>
            </div>
          </>
        }
        activeCount={activeFilterCount}
        advancedActiveCount={advancedActiveCount}
        onReset={resetFilters}
        totalCount={state.items.length}
        filteredCount={filteredStats.length}
        countLabel="صنف"
      />

      {filteredStats.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          {state.items.length === 0
            ? 'لا توجد أصناف مسجلة بعد. ابدأ بإضافة أول صنف لمتابعة باتشاته وكمياته.'
            : 'لا توجد أصناف مطابقة للبحث الحالي.'}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* Items List */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
              قائمة الأصناف ({filteredStats.length})
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredStats.map((st) => {
                const selected = activeStat?.item.id === st.item.id;
                return (
                  <li key={st.item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectItem(st.item.id)}
                      className={`flex w-full flex-col gap-2 px-4 py-3.5 text-right transition-colors ${
                        selected
                          ? 'bg-[#0F766E]/8 dark:bg-teal-500/10'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className={`truncate text-sm font-semibold ${selected ? 'text-[#0F766E] dark:text-teal-300' : 'text-slate-900 dark:text-white'}`}>
                            {st.item.name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono">{st.item.sku}</span>
                            <span className="mx-1.5">·</span>
                            <span>{st.item.category}</span>
                          </div>
                        </div>
                        <div className="shrink-0 text-left">
                          <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatNumber(st.remaining)} {st.item.unit}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {st.batches.length} باتش
                          </div>
                        </div>
                      </div>

                      {st.byRouting.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                          {st.byRouting.map((gr) => (
                            <span key={gr.routing} className="inline-flex items-center gap-1">
                              <RoutingTag routing={gr.routing} className="text-[11px]" />
                              <span className="font-mono text-slate-500 tabular-nums">({gr.count})</span>
                            </span>
                          ))}
                        </div>
                      )}
                      {st.natureGradeBreakdown.length > 0 && (
                        <div className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                          {st.natureGradeBreakdown.length} تفريع (طبيعة × درجة)
                        </div>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Active Item Details & Linked Batches */}
          {activeStat && (
            <section className="space-y-5 lg:col-span-7">
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{activeStat.item.sku}</span>
                      <span className="mx-1.5">·</span>
                      <span>{activeStat.item.category}</span>
                      <span className="mx-1.5">·</span>
                      <span>الوحدة: {activeStat.item.unit}</span>
                    </div>
                    {editingNameItemId === activeStat.item.id && onUpdateItemName ? (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (savingName) return;
                          const trimmed = nameDraft.trim();
                          if (!trimmed) {
                            setFeedback({ type: 'err', text: 'يرجى إدخال اسم صالح للصنف.' });
                            return;
                          }
                          setSavingName(true);
                          try {
                            const res = await onUpdateItemName(activeStat.item.id, trimmed);
                            if (res.error) setFeedback({ type: 'err', text: res.error });
                            else setFeedback({ type: 'ok', text: res.message || 'تم تحديث اسم الصنف.' });
                            if (!res.error) setEditingNameItemId(null);
                          } finally {
                            setSavingName(false);
                          }
                        }}
                        className="mt-1.5 flex flex-wrap items-center gap-2"
                      >
                        <input
                          type="text"
                          autoFocus
                          required
                          value={nameDraft}
                          onChange={(e) => setNameDraft(e.target.value)}
                          placeholder="اسم الصنف الجديد"
                          className="min-h-[38px] min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={savingName}
                          className="min-h-[38px] rounded-lg bg-[#0F766E] px-3 text-xs font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
                        >
                          {savingName ? 'حفظ...' : 'حفظ الاسم'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingNameItemId(null)}
                          className="min-h-[38px] rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                        >
                          إلغاء
                        </button>
                      </form>
                    ) : (
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                          {activeStat.item.name}
                        </h2>
                        {allowRename && onUpdateItemName && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNameItemId(activeStat.item.id);
                              setNameDraft(activeStat.item.name);
                            }}
                            title="تعديل اسم الصنف"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>تعديل الاسم</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="text-left text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                    <div>حد التنبيه: <span className="font-mono font-medium text-slate-900 dark:text-white">{formatNumber(activeStat.item.minAlertQty)}</span></div>
                    <div>الصلاحية: <span className="font-mono font-medium text-slate-900 dark:text-white">{activeStat.item.shelfLifeDays}</span> يوم</div>
                    {canViewFinance && (
                      <div className="pt-1">
                        {editingCostItemId === activeStat.item.id && onUpdateUnitCost ? (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const res = await onUpdateUnitCost(activeStat.item.id, Math.max(0, Number(costDraft) || 0));
                              if (res.error) setFeedback({ type: 'err', text: res.error });
                              else setFeedback({ type: 'ok', text: res.message || 'تم تحديث تكلفة الوحدة.' });
                              setEditingCostItemId(null);
                            }}
                            className="inline-flex items-center gap-1.5"
                          >
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              autoFocus
                              value={costDraft}
                              onChange={(e) => setCostDraft(e.target.value)}
                              className="h-7 w-24 rounded border border-slate-300 bg-white px-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                            />
                            <button type="submit" className="rounded bg-[#0F766E] px-2 py-1 text-[11px] font-semibold text-white">حفظ</button>
                            <button type="button" onClick={() => setEditingCostItemId(null)} className="text-[11px] text-slate-400">إلغاء</button>
                          </form>
                        ) : (
                          <div className="flex items-center justify-end gap-2">
                            <span>
                              تكلفة الوحدة:{' '}
                              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                                {formatCurrency(activeStat.item.unitCost ?? 0)}
                              </span>
                            </span>
                            {onUpdateUnitCost && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCostItemId(activeStat.item.id);
                                  setCostDraft(String(activeStat.item.unitCost ?? 0));
                                }}
                                className="text-[11px] font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                              >
                                تعديل
                              </button>
                            )}
                          </div>
                        )}
                        {(activeStat.item.unitCost ?? 0) > 0 && (
                          <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                            قيمة المتبقي:{' '}
                            <span className="font-mono font-bold text-[#0F766E] dark:text-teal-400">
                              {formatCurrency(activeStat.remaining * (activeStat.item.unitCost ?? 0))}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Totals Grid */}
                <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-800">
                  <div className="bg-white p-3 dark:bg-slate-900">
                    <div className="text-[11px] text-slate-500">عدد الباتشات</div>
                    <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                      {activeStat.batches.length}
                    </div>
                  </div>
                  <div className="bg-white p-3 dark:bg-slate-900">
                    <div className="text-[11px] text-slate-500">إجمالي المستلم</div>
                    <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatNumber(activeStat.received)}
                    </div>
                  </div>
                  <div className="bg-white p-3 dark:bg-slate-900">
                    <div className="text-[11px] text-slate-500">إجمالي المصنّع</div>
                    <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                      {formatNumber(activeStat.manufactured)}
                    </div>
                  </div>
                  <div className="bg-white p-3 dark:bg-slate-900">
                    <div className="text-[11px] text-slate-500">المنصرف</div>
                    <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatNumber(activeStat.packaged)}
                    </div>
                  </div>
                  <div className="col-span-2 bg-white p-3 sm:col-span-1 dark:bg-slate-900">
                    <div className="text-[11px] text-slate-500">المتبقي</div>
                    <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatNumber(activeStat.remaining)}
                    </div>
                  </div>
                </div>

                {/* Nature + Grade Balance Breakdown */}
                {activeStat.natureGradeBreakdown.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        تفريع رصيد الصنف بدمج (الطبيعة + الدرجة) ({activeStat.natureGradeBreakdown.length})
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        إجمالي الحركات المصنّعة والمعبأة لكل توليفة
                      </span>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                      <table className="w-full text-right text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                          <tr>
                            <th className="px-3 py-2">طبيعة الصنف</th>
                            <th className="px-3 py-2">الدرجة</th>
                            <th className="px-3 py-2 text-left">الباتشات</th>
                            <th className="px-3 py-2 text-left">المُصنّع</th>
                            <th className="px-3 py-2 text-left">المُعبّأ</th>
                            <th className="px-3 py-2 text-left">المتبقي</th>
                            <th className="px-3 py-2 text-left">نسبة الصرف</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {activeStat.natureGradeBreakdown.map((ng) => (
                            <tr key={ng.key} className="bg-white dark:bg-slate-900">
                              <td className="px-3 py-2">
                                <span className="inline-block rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                  {ng.itemNature}
                                </span>
                              </td>
                              <td className="px-3 py-2">
                                <span className="inline-block rounded bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300">
                                  {ng.grade || 'بدون درجة'}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-left font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                {ng.batchCount}
                              </td>
                              <td className="px-3 py-2 text-left font-mono font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                                {formatNumber(ng.manufacturedQty)}
                              </td>
                              <td className="px-3 py-2 text-left font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                {formatNumber(ng.packagedQty)}
                              </td>
                              <td className="px-3 py-2 text-left font-mono font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                                {formatNumber(ng.remainingQty)}
                              </td>
                              <td className="px-3 py-2 text-left">
                                <div className="inline-flex items-center gap-1.5">
                                  <div className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                                    <div
                                      className="h-full rounded-full bg-[#0F766E]"
                                      style={{ width: `${ng.fulfillmentPct}%` }}
                                    />
                                  </div>
                                  <span className="font-mono text-[10px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                                    {ng.fulfillmentPct}%
                                  </span>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Routing Breakdown */}
                {activeStat.byRouting.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      توزيع باتشات هذا الصنف حسب التوجيه
                    </h3>
                    <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {activeStat.byRouting.map((gr) => (
                        <div
                          key={gr.routing}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/40"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <RoutingTag routing={gr.routing} />
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {gr.count} باتش
                            </span>
                          </div>
                          <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatNumber(gr.remaining)} {activeStat.item.unit} متبقي
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Linked Batches List */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
                  الباتشات التابعة لصنف «{activeStat.item.name}» ({activeStat.batches.length})
                </div>

                {activeStat.batches.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-500">
                    لم يتم تسجيل أي باتشات لهذا الصنف بعد.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">رقم الباتش</th>
                          <th className="px-4 py-3">التوجيه</th>
                          <th className="px-4 py-3">الحالة</th>
                          <th className="px-4 py-3 text-left">المستلم</th>
                          <th className="px-4 py-3 text-left">المصنّع</th>
                          <th className="px-4 py-3 text-left">المنصرف</th>
                          <th className="px-4 py-3 text-left">المتبقي</th>
                          <th className="px-4 py-3 text-left">الصلاحية</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {activeStat.batches.map((b) => (
                          <tr
                            key={b.id}
                            onClick={() => onOpenBatch(b.id)}
                            className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          >
                            <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                              {b.batchCode}
                            </td>
                            <td className="px-4 py-3">
                              <RoutingTag routing={b.routing} />
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                              {STATUS_LABEL[b.status]}
                            </td>
                            <td className="px-4 py-3 text-left font-mono text-xs tabular-nums">
                              {formatNumber(b.receivedQty)}
                            </td>
                            <td className="px-4 py-3 text-left font-mono text-xs tabular-nums text-[#0F766E] dark:text-teal-400">
                              {formatNumber(b.manufacturedQty)}
                            </td>
                            <td className="px-4 py-3 text-left font-mono text-xs tabular-nums">
                              {formatNumber(b.packagedQty)}
                            </td>
                            <td className="px-4 py-3 text-left font-mono text-xs font-semibold tabular-nums">
                              {formatNumber(b.remainingQty)}
                            </td>
                            <td className="px-4 py-3 text-left text-xs text-slate-500 tabular-nums">
                              {formatDateAr(b.expiryDate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
