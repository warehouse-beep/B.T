import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Edit3, Route, Search, ShieldAlert, X } from 'lucide-react';
import type { AppDatabaseState, AppUser, BatchRecord } from '../types/domain';
import {
  DEFAULT_ROUTING,
  formatDateTimeAr,
  formatNumber,
  getBatchRouting,
  getUniqueRoutings,
  hasPermission,
} from '../services/dataService';
import { RoutingTag } from './RoutingTag';

type ActionResult = { error?: string; message?: string };

interface BatchRoutingViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  onUpdateRouting: (batchIds: string[], routing: string, note?: string) => ActionResult | Promise<ActionResult>;
  onOpenBatch: (batchId: string) => void;
  onOpenItem: (itemId: string) => void;
}

const PRESET_SUGGESTIONS = ['EU', 'FDA', 'DROP', DEFAULT_ROUTING];

export const BatchRoutingView: React.FC<BatchRoutingViewProps> = ({
  state,
  currentUser,
  onUpdateRouting,
  onOpenBatch,
  onOpenItem,
}) => {
  const canRoute = hasPermission(currentUser, state.rolePermissions, 'manage_batch_routing');

  const [query, setQuery] = useState('');
  const [routingFilter, setRoutingFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkRouting, setBulkRouting] = useState('');
  const [bulkNote, setBulkNote] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRouting, setEditRouting] = useState('');
  const [editNote, setEditNote] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const uniqueRoutings = useMemo(() => getUniqueRoutings(state.batches), [state.batches]);
  const suggestionList = useMemo(() => {
    const merged = new Set<string>([...PRESET_SUGGESTIONS, ...uniqueRoutings]);
    return Array.from(merged);
  }, [uniqueRoutings]);

  const waitingCount = useMemo(
    () => state.batches.filter((b) => getBatchRouting(b) === DEFAULT_ROUTING).length,
    [state.batches]
  );
  const routedCount = state.batches.length - waitingCount;
  const customRoutingCount = uniqueRoutings.filter((r) => r !== DEFAULT_ROUTING).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.batches.filter((b) => {
      const r = getBatchRouting(b);
      if (routingFilter !== 'all' && r.toLowerCase() !== routingFilter.toLowerCase()) return false;
      if (!q) return true;
      const item = state.items.find((i) => i.id === b.itemId);
      return (
        b.batchCode.toLowerCase().includes(q) ||
        r.toLowerCase().includes(q) ||
        (b.routingNote?.toLowerCase().includes(q) ?? false) ||
        b.supplier.toLowerCase().includes(q) ||
        (item?.name.toLowerCase().includes(q) ?? false) ||
        (item?.sku.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.batches, state.items, query, routingFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    const visibleIds = filtered.map((b) => b.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...visibleIds])));
    }
  };

  const startEdit = (batch: BatchRecord) => {
    setEditingId(batch.id);
    const current = getBatchRouting(batch);
    setEditRouting(current === DEFAULT_ROUTING ? '' : current);
    setEditNote(batch.routingNote || '');
    setFeedback(null);
  };

  const handleSaveSingle = async (e: React.FormEvent, batchId: string) => {
    e.preventDefault();
    const res = await onUpdateRouting([batchId], editRouting, editNote);
    if (res.error) {
      setFeedback({ type: 'err', text: res.error });
    } else {
      setFeedback({ type: 'ok', text: res.message || 'تم تحديث التوجيه.' });
      setEditingId(null);
    }
  };

  const handleApplyBulk = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onUpdateRouting(selectedIds, bulkRouting, bulkNote);
    if (res.error) {
      setFeedback({ type: 'err', text: res.error });
    } else {
      setFeedback({ type: 'ok', text: res.message || 'تم تحديث التوجيه.' });
      setSelectedIds([]);
      setBulkRouting('');
      setBulkNote('');
    }
  };

  const handleResetSelectedToWaiting = async () => {
    const res = await onUpdateRouting(selectedIds, DEFAULT_ROUTING, bulkNote || undefined);
    if (res.error) {
      setFeedback({ type: 'err', text: res.error });
    } else {
      setFeedback({ type: 'ok', text: res.message || 'تمت إعادة الباتشات إلى حالة الانتظار.' });
      setSelectedIds([]);
      setBulkRouting('');
      setBulkNote('');
    }
  };

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((b) => selectedIds.includes(b.id));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#0F766E] dark:text-teal-400">
            <Route className="h-4 w-4" />
            <span>التصنيف والوجهة</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            توجيه الباتشات
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            اكتب توجيه كل باتش بحرية (مثل EU أو FDA أو DROP أو أي توجيه آخر)، وتظهر الباتشات التي لم تُوجّه بعد بحالة{' '}
            <span dir="ltr" className="font-mono font-semibold text-amber-700 dark:text-amber-400">
              {DEFAULT_ROUTING}
            </span>
            .
          </p>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
        <div className="bg-white p-4 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">إجمالي الباتشات</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
            {state.batches.length}
          </div>
        </div>
        <div className="bg-white p-4 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            بدون توجيه (<span dir="ltr" className="font-mono">{DEFAULT_ROUTING}</span>)
          </div>
          <div className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${waitingCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>
            {waitingCount}
          </div>
        </div>
        <div className="bg-white p-4 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">باتشات موجّهة</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#0F766E] tabular-nums dark:text-teal-400">
            {routedCount}
          </div>
        </div>
        <div className="bg-white p-4 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">التوجيهات المستخدمة</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
            {customRoutingCount}
          </div>
        </div>
      </div>

      {!canRoute && (
        <div className="flex items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>عرض فقط: تعديل توجيه الباتشات يتطلب صلاحية «توجيه الباتشات وتعديل وجهتها» من مدير النظام.</span>
        </div>
      )}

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

      {/* Bulk Routing Bar */}
      {canRoute && selectedIds.length > 0 && (
        <form
          onSubmit={handleApplyBulk}
          className="rounded-xl border border-[#0F766E]/40 bg-teal-50/60 p-4 dark:border-teal-500/40 dark:bg-teal-950/30"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <div className="shrink-0 text-sm font-semibold text-slate-900 dark:text-white">
              توجيه جماعي ({selectedIds.length} محدد)
            </div>
            <div className="grid flex-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                list="routing-suggestions"
                dir="auto"
                value={bulkRouting}
                onChange={(e) => setBulkRouting(e.target.value)}
                placeholder="اكتب التوجيه (مثال: EU، FDA، DROP)"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={bulkNote}
                onChange={(e) => setBulkNote(e.target.value)}
                placeholder="ملاحظة التوجيه (اختياري)"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="submit"
                className="min-h-[42px] rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap"
              >
                حفظ التوجيه
              </button>
              <button
                type="button"
                onClick={handleResetSelectedToWaiting}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
              >
                إرجاع إلى {DEFAULT_ROUTING}
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="min-h-[42px] rounded-lg px-2.5 text-xs text-slate-600 hover:text-slate-900 dark:text-slate-400"
              >
                إلغاء التحديد
              </button>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">اقتراحات سريعة:</span>
            {suggestionList.map((sug) => (
              <button
                key={sug}
                type="button"
                dir="ltr"
                onClick={() => setBulkRouting(sug === DEFAULT_ROUTING ? '' : sug)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                {sug}
              </button>
            ))}
          </div>
        </form>
      )}

      {/* Search & Routing Filter */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-md">
          <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث برقم الباتش أو الصنف أو التوجيه أو الملاحظة..."
            className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white pr-10 pl-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setRoutingFilter('all')}
            className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
              routingFilter === 'all'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            الكل ({state.batches.length})
          </button>
          {uniqueRoutings.map((rt) => {
            const count = state.batches.filter((b) => getBatchRouting(b) === rt).length;
            return (
              <button
                key={rt}
                type="button"
                dir="ltr"
                onClick={() => setRoutingFilter(rt)}
                className={`min-h-[34px] rounded-md px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap shrink-0 ${
                  routingFilter === rt
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                {rt} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Datalist for custom routing input */}
      <datalist id="routing-suggestions">
        {suggestionList.map((sug) => (
          <option key={sug} value={sug} />
        ))}
      </datalist>

      {/* Batches Routing Table / Cards */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            {state.batches.length === 0
              ? 'لا توجد باتشات مسجلة بعد. ابدأ بتسجيل استلام أول باتش لتوجيهه.'
              : 'لا توجد باتشات مطابقة للبحث أو التصفية الحالية.'}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-right text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    {canRoute && (
                      <th className="w-10 px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAll}
                          aria-label="تحديد جميع الباتشات الظاهرة"
                          className="h-4 w-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                        />
                      </th>
                    )}
                    <th className="px-4 py-3">رقم الباتش</th>
                    <th className="px-4 py-3">الصنف</th>
                    <th className="px-4 py-3">التوجيه الحالي</th>
                    <th className="px-4 py-3">الملاحظة وآخر تحديث</th>
                    <th className="px-4 py-3 text-left">الكمية المتبقية</th>
                    {canRoute && <th className="px-4 py-3 text-left">إجراء</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((b) => {
                    const item = state.items.find((i) => i.id === b.itemId);
                    const isEditing = editingId === b.id;
                    const checked = selectedIds.includes(b.id);
                    return (
                      <React.Fragment key={b.id}>
                        <tr className={checked ? 'bg-teal-50/40 dark:bg-teal-950/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}>
                          {canRoute && (
                            <td className="px-4 py-3.5 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleSelect(b.id)}
                                aria-label={`تحديد الباتش ${b.batchCode}`}
                                className="h-4 w-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                              />
                            </td>
                          )}
                          <td className="px-4 py-3.5">
                            <button
                              type="button"
                              onClick={() => onOpenBatch(b.id)}
                              className="font-mono text-xs font-semibold text-slate-900 hover:text-[#0F766E] hover:underline dark:text-white dark:hover:text-teal-400"
                            >
                              {b.batchCode}
                            </button>
                          </td>
                          <td className="px-4 py-3.5">
                            {item ? (
                              <button
                                type="button"
                                onClick={() => onOpenItem(item.id)}
                                className="text-right font-medium text-slate-900 hover:text-[#0F766E] hover:underline dark:text-slate-100 dark:hover:text-teal-400"
                              >
                                {item.name}
                              </button>
                            ) : (
                              '—'
                            )}
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{b.supplier}</div>
                          </td>
                          <td className="px-4 py-3.5">
                            <RoutingTag routing={b.routing} />
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                            <div>{b.routingNote || '—'}</div>
                            {b.routingUpdatedAt && (
                              <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                                {b.routingUpdatedByName} · {formatDateTimeAr(b.routingUpdatedAt)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-left font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatNumber(b.remainingQty)} {item?.unit}
                          </td>
                          {canRoute && (
                            <td className="px-4 py-3.5 text-left">
                              <button
                                type="button"
                                onClick={() => (isEditing ? setEditingId(null) : startEdit(b))}
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>{isEditing ? 'إغلاق' : 'توجيه'}</span>
                              </button>
                            </td>
                          )}
                        </tr>

                        {canRoute && isEditing && (
                          <tr className="bg-slate-50/80 dark:bg-slate-800/40">
                            <td colSpan={7} className="px-5 py-4">
                              <form onSubmit={(e) => handleSaveSingle(e, b.id)} className="space-y-3">
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                  <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                                      التوجيه المخصص (اتركه فارغاً لحالة {DEFAULT_ROUTING})
                                    </label>
                                    <input
                                      type="text"
                                      list="routing-suggestions"
                                      autoFocus
                                      dir="auto"
                                      value={editRouting}
                                      onChange={(e) => setEditRouting(e.target.value)}
                                      placeholder="اكتب التوجيه (مثال: EU، FDA، DROP)"
                                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                    />
                                  </div>
                                  <div className="lg:col-span-2">
                                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                                      ملاحظة التوجيه (اختياري)
                                    </label>
                                    <input
                                      type="text"
                                      value={editNote}
                                      onChange={(e) => setEditNote(e.target.value)}
                                      placeholder="سبب التوجيه أو تعليمات خاصة بهذا الباتش"
                                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                    />
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {suggestionList.map((sug) => (
                                      <button
                                        key={sug}
                                        type="button"
                                        dir="ltr"
                                        onClick={() => setEditRouting(sug === DEFAULT_ROUTING ? '' : sug)}
                                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                      >
                                        {sug}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="submit"
                                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59]"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                      <span>حفظ</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingId(null)}
                                      className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                    >
                                      إلغاء
                                    </button>
                                  </div>
                                </div>
                              </form>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {filtered.map((b) => {
                const item = state.items.find((i) => i.id === b.itemId);
                const isEditing = editingId === b.id;
                const checked = selectedIds.includes(b.id);
                return (
                  <li key={b.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {canRoute && (
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelect(b.id)}
                            aria-label={`تحديد الباتش ${b.batchCode}`}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0F766E]"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenBatch(b.id)}
                              className="font-mono text-xs font-semibold text-slate-900 dark:text-white"
                            >
                              {b.batchCode}
                            </button>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <RoutingTag routing={b.routing} />
                          </div>
                          <div className="mt-0.5 text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                            {item?.name || '—'}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            المتبقي: <span className="font-mono font-semibold text-slate-900 dark:text-white">{formatNumber(b.remainingQty)}</span> {item?.unit}
                          </div>
                        </div>
                      </div>
                      {canRoute && (
                        <button
                          type="button"
                          onClick={() => (isEditing ? setEditingId(null) : startEdit(b))}
                          className="min-h-[38px] shrink-0 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                        >
                          {isEditing ? 'إغلاق' : 'توجيه'}
                        </button>
                      )}
                    </div>

                    {b.routingNote && !isEditing && (
                      <p className="text-xs text-slate-600 dark:text-slate-400">{b.routingNote}</p>
                    )}

                    {canRoute && isEditing && (
                      <form onSubmit={(e) => handleSaveSingle(e, b.id)} className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <input
                          type="text"
                          list="routing-suggestions"
                          dir="auto"
                          value={editRouting}
                          onChange={(e) => setEditRouting(e.target.value)}
                          placeholder={`التوجيه (فارغ = ${DEFAULT_ROUTING})`}
                          className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder="ملاحظة التوجيه (اختياري)"
                          className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {suggestionList.map((sug) => (
                            <button
                              key={sug}
                              type="button"
                              dir="ltr"
                              onClick={() => setEditRouting(sug === DEFAULT_ROUTING ? '' : sug)}
                              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            >
                              {sug}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            className="min-h-[42px] flex-1 rounded-lg bg-[#0F766E] text-xs font-semibold text-white"
                          >
                            حفظ التوجيه
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
                          >
                            إلغاء
                          </button>
                        </div>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
};
