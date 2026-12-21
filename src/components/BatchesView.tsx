import React, { useMemo, useState } from 'react';
import { AlertTriangle, Download, GitMerge, MapPin, ScanLine, ShieldAlert, X } from 'lucide-react';
import type { AppDatabaseState, AppUser, BatchStatus } from '../types/domain';
import {
  DEFAULT_ROUTING,
  exportCsvWithBom,
  formatDateAr,
  formatNumber,
  getBatchRouting,
  getDaysUntil,
  getMovementLocation,
  getUniqueLocations,
  getUniqueRoutings,
  hasPermission,
} from '../services/dataService';
import { CameraScannerModal } from './CameraScannerModal';
import { RoutingTag } from './RoutingTag';
import {
  SmartFilterBar,
  matchesDateRange,
  matchesSmartSearch,
  type DatePresetId,
} from './SmartFilterBar';
import { parseScanCode } from '../utils/scanParser';

type ActionResult = { error?: string; message?: string };

interface BatchesViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  canGenealogy?: boolean;
  onOpenBatch: (batchId: string) => void;
  onOpenItem: (itemId: string) => void;
  onMergeBatches?: (batchIds: string[], newCode: string, routing: string, reason: string) => ActionResult | Promise<ActionResult>;
}

const STATUS_FILTERS: { id: 'all' | BatchStatus; label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'received', label: 'مستلم' },
  { id: 'manufacturing', label: 'مصنّع' },
  { id: 'packaging', label: 'قيد التعبئة' },
  { id: 'completed', label: 'مكتمل' },
  { id: 'on_hold', label: 'موقوف للجودة' },
];

const STATUS_LABEL: Record<BatchStatus, string> = {
  received: 'مستلم',
  manufacturing: 'مصنّع',
  packaging: 'قيد التعبئة',
  completed: 'مكتمل',
  on_hold: 'موقوف للجودة',
};

export const BatchesView: React.FC<BatchesViewProps> = ({
  state,
  currentUser,
  canGenealogy = false,
  onOpenBatch,
  onOpenItem,
  onMergeBatches,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BatchStatus>('all');
  const [routingFilter, setRoutingFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [itemFilter, setItemFilter] = useState<string>('all');
  const [supplierFilter, setSupplierFilter] = useState<string>('all');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'available' | 'empty' | 'low'>('all');
  const [expiryFilter, setExpiryFilter] = useState<'all' | 'expired' | 'exp_30' | 'exp_90'>('all');
  const [qualityFilter, setQualityFilter] = useState<
    'all' | 'on_hold' | 'stop_ship' | 'has_pesticides' | 'untested_pesticides' | 'missing_brix'
  >('all');
  const [sortBy, setSortBy] = useState<'newest' | 'fefo' | 'highest_remaining' | 'code'>('newest');
  const [datePreset, setDatePreset] = useState<DatePresetId>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedMergeIds, setSelectedMergeIds] = useState<string[]>([]);
  const [mergeCode, setMergeCode] = useState('');
  const [mergeRouting, setMergeRouting] = useState('');
  const [mergeReason, setMergeReason] = useState('');
  const [mergeFeedback, setMergeFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const canExport = hasPermission(currentUser, state.rolePermissions, 'export_data');
  const itemById = useMemo(() => new Map(state.items.map((i) => [i.id, i])), [state.items]);
  const uniqueRoutings = useMemo(() => getUniqueRoutings(state.batches), [state.batches]);
  const uniqueLocations = useMemo(
    () => getUniqueLocations(state.batches, state.movements),
    [state.batches, state.movements]
  );
  const uniqueSuppliers = useMemo(() => {
    const set = new Set<string>();
    for (const b of state.batches) {
      const sup = b.supplier?.trim();
      if (sup) set.add(sup);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.batches]);
  const routingSuggestions = useMemo(
    () => Array.from(new Set(['EU', 'FDA', 'DROP', DEFAULT_ROUTING, ...uniqueRoutings])),
    [uniqueRoutings]
  );

  const [merging, setMerging] = useState(false);

  const toggleMergeSelect = (id: string) => {
    setSelectedMergeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleConfirmMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onMergeBatches || merging) return;
    setMerging(true);
    try {
      const res = await onMergeBatches(selectedMergeIds, mergeCode, mergeRouting || DEFAULT_ROUTING, mergeReason);
      if (res.error) {
        setMergeFeedback({ type: 'err', text: res.error });
      } else {
        setMergeFeedback({ type: 'ok', text: res.message || 'تم دمج الباتشات بنجاح.' });
        setSelectedMergeIds([]);
        setMergeCode('');
        setMergeRouting('');
        setMergeReason('');
      }
    } finally {
      setMerging(false);
    }
  };

  const handleScanLookup = (decoded: string) => {
    const parsed = parseScanCode(decoded);
    const code = (parsed.batchCode || parsed.sku || parsed.raw).trim().toUpperCase();
    const matched = state.batches.find((b) => b.batchCode.toUpperCase() === code);
    if (matched) {
      onOpenBatch(matched.id);
    } else {
      setQuery(code);
    }
  };

  const locationMatchedBatchIds = useMemo(() => {
    if (locationFilter === 'all') return null;
    const ids = new Set<string>();
    const batchById = new Map(state.batches.map((b) => [b.id, b]));
    for (const b of state.batches) {
      if ((b.warehouseLocation?.trim() || 'غير محدد') === locationFilter) ids.add(b.id);
    }
    for (const mv of state.movements) {
      if (getMovementLocation(mv, batchById) === locationFilter) ids.add(mv.batchId);
    }
    return ids;
  }, [state.batches, state.movements, locationFilter]);

  const filtered = useMemo(() => {
    const matched = state.batches.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      const rt = getBatchRouting(b);
      if (routingFilter !== 'all' && rt !== routingFilter) return false;
      if (locationMatchedBatchIds && !locationMatchedBatchIds.has(b.id)) return false;
      if (itemFilter !== 'all' && b.itemId !== itemFilter) return false;
      if (supplierFilter !== 'all' && (b.supplier?.trim() || '') !== supplierFilter) return false;
      if (!matchesDateRange(b.createdAt, dateFrom, dateTo)) return false;

      const item = itemById.get(b.itemId);
      if (balanceFilter === 'available' && b.remainingQty <= 0) return false;
      if (balanceFilter === 'empty' && b.remainingQty > 0) return false;
      if (balanceFilter === 'low') {
        const isLow =
          b.remainingQty > 0 &&
          (item && item.minAlertQty > 0
            ? b.remainingQty <= item.minAlertQty
            : b.receivedQty > 0 && b.remainingQty / b.receivedQty <= 0.2);
        if (!isLow) return false;
      }

      if (expiryFilter !== 'all') {
        const days = getDaysUntil(b.expiryDate);
        if (expiryFilter === 'expired' && days > 0) return false;
        if (expiryFilter === 'exp_30' && (days < 0 || days > 30)) return false;
        if (expiryFilter === 'exp_90' && (days < 0 || days > 90)) return false;
      }

      if (qualityFilter !== 'all') {
        const pests = b.pesticides || [];
        const isTested = Boolean(b.pesticidesTested) || pests.length > 0;
        if (qualityFilter === 'on_hold' && b.status !== 'on_hold') return false;
        if (qualityFilter === 'stop_ship' && !b.stopShipActive) return false;
        if (qualityFilter === 'has_pesticides' && pests.length === 0) return false;
        if (qualityFilter === 'untested_pesticides' && isTested) return false;
        if (qualityFilter === 'missing_brix' && typeof b.brix === 'number') return false;
      }

      return matchesSmartSearch(query, [
        b.batchCode,
        rt,
        b.supplier,
        b.warehouseLocation,
        item?.name,
        item?.sku,
        ...(b.pesticides || []).map((p) => p.name),
      ]);
    });

    return [...matched].sort((a, b) => {
      if (sortBy === 'fefo') return getDaysUntil(a.expiryDate) - getDaysUntil(b.expiryDate);
      if (sortBy === 'highest_remaining') return b.remainingQty - a.remainingQty;
      if (sortBy === 'code') return a.batchCode.localeCompare(b.batchCode, 'en');
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [
    state.batches,
    itemById,
    query,
    statusFilter,
    routingFilter,
    locationMatchedBatchIds,
    itemFilter,
    supplierFilter,
    balanceFilter,
    expiryFilter,
    qualityFilter,
    dateFrom,
    dateTo,
    sortBy,
  ]);

  const advancedActiveCount =
    (itemFilter !== 'all' ? 1 : 0) +
    (supplierFilter !== 'all' ? 1 : 0) +
    (balanceFilter !== 'all' ? 1 : 0) +
    (expiryFilter !== 'all' ? 1 : 0) +
    (qualityFilter !== 'all' ? 1 : 0) +
    (sortBy !== 'newest' ? 1 : 0);

  const activeFilterCount =
    advancedActiveCount +
    (query.trim() ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (routingFilter !== 'all' ? 1 : 0) +
    (locationFilter !== 'all' ? 1 : 0) +
    (dateFrom || dateTo ? 1 : 0);

  const resetFilters = () => {
    setQuery('');
    setStatusFilter('all');
    setRoutingFilter('all');
    setLocationFilter('all');
    setItemFilter('all');
    setSupplierFilter('all');
    setBalanceFilter('all');
    setExpiryFilter('all');
    setQualityFilter('all');
    setSortBy('newest');
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
  };

  const handleExport = () => {
    exportCsvWithBom(
      'tracking-batches-report.csv',
      [
        'رقم الباتش',
        'التوجيه',
        'رمز الصنف',
        'اسم الصنف',
        'المورد',
        'الموقع',
        'المستلم',
        'الحد الأقصى للباتش',
        'المصنّع',
        'المنصرف',
        'المتبقي',
        'Brix %',
        'عدد المبيدات',
        'تفاصيل المبيدات',
        'الحالة',
        'تاريخ الانتهاء',
      ],
      filtered.map((b) => {
        const it = state.items.find((i) => i.id === b.itemId);
        const pests = b.pesticides || [];
        const isTested = Boolean(b.pesticidesTested) || pests.length > 0;
        return [
          b.batchCode,
          getBatchRouting(b),
          it?.sku || '',
          it?.name || '',
          b.supplier,
          b.warehouseLocation,
          b.receivedQty,
          b.maxCapacityQty ?? '',
          b.manufacturedQty,
          b.packagedQty,
          b.remainingQty,
          typeof b.brix === 'number' ? b.brix : '',
          isTested ? pests.length : 'غير مفحوص',
          pests.map((p) => `${p.name} (${p.concentration} ppm)`).join(' | '),
          STATUS_LABEL[b.status],
          b.expiryDate,
        ];
      })
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            سجل الباتشات والتتبع الكامل
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            اضغط على أي باتش لعرض شجرة الحركات الكاملة أو طباعة الباركود أو إدارة إيقاف الجودة.
          </p>
        </div>
        {canExport && (
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>تصدير جدول بيانات</span>
          </button>
        )}
      </div>

      {/* Smart Filter Toolbar */}
      <SmartFilterBar
        query={query}
        onQueryChange={setQuery}
        searchPlaceholder="بحث ذكي برقم الباتش أو الصنف أو المورد أو الموقع أو المبيد..."
        searchSlotAfter={
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap"
            aria-label="مسح باركود الباتش بالكاميرا"
          >
            <ScanLine className="h-4 w-4" />
            <span className="hidden sm:inline">مسح بالكاميرا</span>
          </button>
        }
        primaryControls={
          <>
            {uniqueLocations.length > 0 && (
              <div className="relative flex items-center">
                <MapPin className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                <select
                  aria-label="تصفية حسب الموقع"
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-slate-200 bg-white pr-8 pl-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="all">كل المواقع</option>
                  {uniqueLocations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <select
              aria-label="تصفية حسب التوجيه"
              value={routingFilter}
              onChange={(e) => setRoutingFilter(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">كل التوجيهات</option>
              {uniqueRoutings.map((rt) => (
                <option key={rt} value={rt}>
                  {rt}
                </option>
              ))}
            </select>
          </>
        }
        advancedControls={
          <>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">الصنف</label>
              <select
                value={itemFilter}
                onChange={(e) => setItemFilter(e.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل الأصناف ({state.items.length})</option>
                {state.items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.sku})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">المورد</label>
              <select
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل الموردين ({uniqueSuppliers.length})</option>
                {uniqueSuppliers.map((sup) => (
                  <option key={sup} value={sup}>
                    {sup}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">حالة الرصيد</label>
              <select
                value={balanceFilter}
                onChange={(e) => setBalanceFilter(e.target.value as 'all' | 'available' | 'empty' | 'low')}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل الأرصدة</option>
                <option value="available">متاح (أكبر من 0)</option>
                <option value="low">منخفض (≤20% أو حد التنبيه)</option>
                <option value="empty">منتهي الرصيد (0)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">الصلاحية</label>
              <select
                value={expiryFilter}
                onChange={(e) => setExpiryFilter(e.target.value as 'all' | 'expired' | 'exp_30' | 'exp_90')}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل الصلاحيات</option>
                <option value="expired">منتهي الصلاحية</option>
                <option value="exp_30">ينتهي خلال 30 يوماً</option>
                <option value="exp_90">ينتهي خلال 90 يوماً</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">الجودة والمواصفات</label>
              <select
                value={qualityFilter}
                onChange={(e) =>
                  setQualityFilter(
                    e.target.value as
                      | 'all'
                      | 'on_hold'
                      | 'stop_ship'
                      | 'has_pesticides'
                      | 'untested_pesticides'
                      | 'missing_brix'
                  )
                }
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">الكل</option>
                <option value="stop_ship">إيقاف شحن طارئ</option>
                <option value="on_hold">موقوف للجودة</option>
                <option value="has_pesticides">به متبقيات مبيدات</option>
                <option value="untested_pesticides">غير مفحوص للمبيدات</option>
                <option value="missing_brix">بدون قيمة Brix</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">الترتيب</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'newest' | 'fefo' | 'highest_remaining' | 'code')}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="newest">الأحدث تسجيلاً</option>
                <option value="fefo">الأقرب انتهاءً (FEFO)</option>
                <option value="highest_remaining">الأعلى رصيداً متبقياً</option>
                <option value="code">رقم الباتش (أبجدي)</option>
              </select>
            </div>
          </>
        }
        showDateRange
        dateLabel="تاريخ الاستلام"
        datePreset={datePreset}
        onDatePresetChange={setDatePreset}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        activeCount={activeFilterCount}
        advancedActiveCount={advancedActiveCount}
        onReset={resetFilters}
        totalCount={state.batches.length}
        filteredCount={filtered.length}
        countLabel="باتش"
      />

      {/* Status Segmented Tabs */}
      <div className="flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setStatusFilter(f.id)}
            className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              statusFilter === f.id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {mergeFeedback && (
        <div
          role={mergeFeedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium ${
            mergeFeedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200'
          }`}
        >
          <span>{mergeFeedback.text}</span>
          <button type="button" onClick={() => setMergeFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {canGenealogy && onMergeBatches && selectedMergeIds.length >= 2 && (
        <form
          onSubmit={handleConfirmMerge}
          className="rounded-xl border border-[#0F766E]/40 bg-[#0F766E]/5 p-4 space-y-3 dark:border-teal-700/60 dark:bg-teal-950/30"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#0F766E] dark:text-teal-300">
            <span className="inline-flex items-center gap-1.5">
              <GitMerge className="h-4 w-4" />
              دمج {selectedMergeIds.length} باتشات محددة في باتش موحّد
            </span>
            <button
              type="button"
              onClick={() => setSelectedMergeIds([])}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-white"
            >
              إلغاء التحديد
            </button>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <input
              required
              dir="ltr"
              value={mergeCode}
              onChange={(e) => setMergeCode(e.target.value)}
              placeholder="رمز الباتش المدمج الجديد"
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <input
              dir="auto"
              list="merge-routing-suggestions"
              value={mergeRouting}
              onChange={(e) => setMergeRouting(e.target.value)}
              placeholder={`التوجيه (افتراضي: ${DEFAULT_ROUTING})`}
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <datalist id="merge-routing-suggestions">
              {routingSuggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <input
              value={mergeReason}
              onChange={(e) => setMergeReason(e.target.value)}
              placeholder="سبب الدمج (اختياري)"
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <button
            type="submit"
            className="min-h-[38px] rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59]"
          >
            تنفيذ الدمج
          </button>
        </form>
      )}

      {/* Table / Cards */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            {state.batches.length === 0
              ? 'لا توجد باتشات مسجلة حتى الآن. ابدأ بتسجيل أول عملية استلام.'
              : 'لا توجد باتشات مطابقة للبحث الحالي.'}
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-right text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    {canGenealogy && onMergeBatches && (
                      <th className="w-10 px-3 py-3 text-center" aria-label="تحديد للدمج">دمج</th>
                    )}
                    <th className="px-5 py-3">رقم الباتش</th>
                    <th className="px-5 py-3">التوجيه</th>
                    <th className="px-5 py-3">الصنف</th>
                    <th className="px-5 py-3">الحالة</th>
                    <th className="px-5 py-3 text-left">المستلم</th>
                    <th className="px-5 py-3 text-left">المصنّع</th>
                    <th className="px-5 py-3 text-left">المنصرف</th>
                    <th className="px-5 py-3 text-left">المتبقي</th>
                    <th className="px-5 py-3 text-left">الصلاحية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((b) => {
                    const item = state.items.find((i) => i.id === b.itemId);
                    const days = getDaysUntil(b.expiryDate);
                    return (
                      <tr
                        key={b.id}
                        onClick={() => onOpenBatch(b.id)}
                        className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        {canGenealogy && onMergeBatches && (
                          <td
                            className="px-3 py-3.5 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              disabled={b.remainingQty <= 0}
                              checked={selectedMergeIds.includes(b.id)}
                              onChange={() => toggleMergeSelect(b.id)}
                              aria-label={`تحديد الباتش ${b.batchCode} للدمج`}
                              className="h-4 w-4 accent-[#0F766E] disabled:opacity-30"
                            />
                          </td>
                        )}
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          <span className="inline-flex items-center gap-1.5">
                            {b.stopShipActive && <ShieldAlert className="h-3.5 w-3.5 text-red-600" />}
                            <span>{b.batchCode}</span>
                            <span className="text-[10px] font-normal text-slate-400">V{b.docVersion ?? 1}</span>
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <RoutingTag routing={b.routing} />
                        </td>
                        <td className="px-5 py-3.5">
                          {item ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenItem(item.id);
                              }}
                              className="font-medium text-slate-900 hover:text-[#0F766E] hover:underline dark:text-slate-100 dark:hover:text-teal-400"
                            >
                              {item.name}
                            </button>
                          ) : (
                            '—'
                          )}
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {b.supplier} · {b.warehouseLocation}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              b.stopShipActive || b.status === 'on_hold'
                                ? 'text-red-700 dark:text-red-400'
                                : b.status === 'completed'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : b.status === 'manufacturing'
                                ? 'text-[#0F766E] dark:text-teal-400'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {(b.stopShipActive || b.status === 'on_hold') && <ShieldAlert className="h-3.5 w-3.5" />}
                            {b.stopShipActive ? 'إيقاف شحن' : STATUS_LABEL[b.status]}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                          <div>{formatNumber(b.receivedQty)}</div>
                          {typeof b.maxCapacityQty === 'number' && b.maxCapacityQty > 0 && (
                            <div className="text-[10px] text-[#0F766E] dark:text-teal-400">
                              حد: {formatNumber(b.maxCapacityQty)}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums text-[#0F766E] dark:text-teal-400">
                          {formatNumber(b.manufacturedQty)}
                        </td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                          {formatNumber(b.packagedQty)}
                        </td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatNumber(b.remainingQty)} {item?.unit}
                        </td>
                        <td className="px-5 py-3.5 text-left text-xs tabular-nums">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              days <= 30
                                ? 'font-medium text-amber-700 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {days <= 30 && <AlertTriangle className="h-3.5 w-3.5" />}
                            {formatDateAr(b.expiryDate)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {filtered.map((b) => {
                const item = state.items.find((i) => i.id === b.itemId);
                return (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => onOpenBatch(b.id)}
                      className="flex w-full flex-col gap-2 px-4 py-3.5 text-right hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                            {b.batchCode}
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <RoutingTag routing={b.routing} className="text-[11px]" />
                        </div>
                        <span
                          className={`text-xs font-medium ${
                            b.status === 'on_hold'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-[#0F766E] dark:text-teal-400'
                          }`}
                        >
                          {STATUS_LABEL[b.status]}
                        </span>
                      </div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {item?.name || '—'}
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>مستلم: <strong className="font-mono text-slate-900 dark:text-white">{formatNumber(b.receivedQty)}</strong></span>
                        <span>مصنع: <strong className="font-mono text-[#0F766E] dark:text-teal-400">{formatNumber(b.manufacturedQty)}</strong></span>
                        <span>متبقي: <strong className="font-mono text-slate-900 dark:text-white">{formatNumber(b.remainingQty)}</strong></span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <CameraScannerModal
        open={scannerOpen}
        title="البحث بالكاميرا"
        subtitle="وجّه الكاميرا نحو ملصق الباتش لفتح تفاصيله مباشرة أو تصفية الجدول."
        onScan={handleScanLookup}
        onClose={() => setScannerOpen(false)}
      />
    </div>
  );
};
