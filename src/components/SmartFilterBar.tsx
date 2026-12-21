import React, { useState } from 'react';
import { Calendar, ChevronDown, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { getTodayDateInputValue, normalizeArLabelKey, toLocalDateInputValue } from '../services/dataService';

export type DatePresetId = 'all' | 'today' | 'last_7' | 'last_30' | 'this_month' | 'custom';

export const DATE_PRESETS: { id: DatePresetId; label: string }[] = [
  { id: 'all', label: 'كل الفترات' },
  { id: 'today', label: 'اليوم' },
  { id: 'last_7', label: 'آخر 7 أيام' },
  { id: 'last_30', label: 'آخر 30 يوم' },
  { id: 'this_month', label: 'هذا الشهر' },
  { id: 'custom', label: 'مخصص' },
];

export function computeDateRangePreset(preset: DatePresetId): { from: string; to: string } {
  const today = getTodayDateInputValue();
  if (preset === 'all') return { from: '', to: '' };
  if (preset === 'today') return { from: today, to: today };
  const now = new Date();
  if (preset === 'last_7') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: toLocalDateInputValue(start.toISOString()), to: today };
  }
  if (preset === 'last_30') {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { from: toLocalDateInputValue(start.toISOString()), to: today };
  }
  if (preset === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: toLocalDateInputValue(start.toISOString()), to: today };
  }
  return { from: '', to: '' };
}

export function matchesDateRange(isoOrDate: string | undefined | null, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!isoOrDate) return false;
  const trimmed = isoOrDate.trim();
  const key = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : toLocalDateInputValue(trimmed);
  if (!key) return false;
  if (from && key < from) return false;
  if (to && key > to) return false;
  return true;
}

/**
 * Arabic-smart multi-token search across any list of fields.
 * Normalizes hamzas, ة/ه, ى/ي, spacing, and case, and requires every word in the query to match.
 */
export function matchesSmartSearch(
  rawQuery: string,
  fields: Array<string | number | undefined | null>
): boolean {
  const normalizedQuery = normalizeArLabelKey(rawQuery);
  if (!normalizedQuery) return true;
  const tokens = normalizedQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = normalizeArLabelKey(fields.filter((f) => f !== null && f !== undefined && f !== '').join(' '));
  return tokens.every((t) => haystack.includes(t));
}

export interface SmartFilterBarProps {
  query: string;
  onQueryChange: (value: string) => void;
  searchPlaceholder: string;
  searchSlotAfter?: React.ReactNode;
  primaryControls?: React.ReactNode;
  advancedControls?: React.ReactNode;
  showDateRange?: boolean;
  datePreset?: DatePresetId;
  onDatePresetChange?: (preset: DatePresetId) => void;
  dateFrom?: string;
  dateTo?: string;
  onDateFromChange?: (value: string) => void;
  onDateToChange?: (value: string) => void;
  dateLabel?: string;
  activeCount: number;
  advancedActiveCount?: number;
  onReset: () => void;
  totalCount: number;
  filteredCount: number;
  countLabel?: string;
  defaultExpanded?: boolean;
  className?: string;
}

export const SmartFilterBar: React.FC<SmartFilterBarProps> = ({
  query,
  onQueryChange,
  searchPlaceholder,
  searchSlotAfter,
  primaryControls,
  advancedControls,
  showDateRange = false,
  datePreset = 'all',
  onDatePresetChange,
  dateFrom = '',
  dateTo = '',
  onDateFromChange,
  onDateToChange,
  dateLabel = 'الفترة',
  activeCount,
  advancedActiveCount = 0,
  onReset,
  totalCount,
  filteredCount,
  countLabel = 'سجل',
  defaultExpanded = false,
  className = '',
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const hasAdvanced = Boolean(advancedControls);

  const handlePresetClick = (preset: DatePresetId) => {
    onDatePresetChange?.(preset);
    if (preset !== 'custom') {
      const range = computeDateRangePreset(preset);
      onDateFromChange?.(range.from);
      onDateToChange?.(range.to);
    }
  };

  return (
    <div
      className={`no-print rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-3 dark:border-slate-800 dark:bg-slate-900 ${className}`}
    >
      {/* Main Row: Smart Search + Primary Controls + Advanced Toggle */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex w-full items-center gap-2 lg:max-w-md">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50/60 pr-9 pl-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:bg-slate-950"
            />
            {query && (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                aria-label="مسح نص البحث"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {searchSlotAfter}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {primaryControls}
          {hasAdvanced && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                expanded || advancedActiveCount > 0
                  ? 'border-[#0F766E] bg-[#0F766E]/8 text-[#0F766E] dark:border-teal-500/70 dark:bg-teal-950/50 dark:text-teal-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>فلاتر متقدمة</span>
              {advancedActiveCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded bg-[#0F766E] px-1 font-mono text-[10px] font-bold text-white">
                  {advancedActiveCount}
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>
      </div>

      {/* Optional Date Range Row */}
      {showDateRange && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <Calendar className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
            <span>{dateLabel}:</span>
          </span>
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
            {DATE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePresetClick(p.id)}
                className={`min-h-[30px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  datePreset === p.id
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {(datePreset === 'custom' || dateFrom || dateTo) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <label className="inline-flex items-center gap-1 text-slate-500">
                <span>من</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    onDatePresetChange?.('custom');
                    onDateFromChange?.(e.target.value);
                  }}
                  className="min-h-[32px] rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] text-slate-800 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
              <label className="inline-flex items-center gap-1 text-slate-500">
                <span>إلى</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    onDatePresetChange?.('custom');
                    onDateToChange?.(e.target.value);
                  }}
                  className="min-h-[32px] rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] text-slate-800 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Advanced Filters Panel */}
      {hasAdvanced && expanded && (
        <div className="grid gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800">
          {advancedControls}
        </div>
      )}

      {/* Summary & Reset Footer */}
      {(activeCount > 0 || totalCount !== filteredCount) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800">
          <div className="text-slate-600 dark:text-slate-300">
            عرض{' '}
            <strong className="font-mono text-slate-900 dark:text-white">{filteredCount}</strong>{' '}
            من{' '}
            <strong className="font-mono text-slate-900 dark:text-white">{totalCount}</strong>{' '}
            {countLabel}
            {activeCount > 0 && (
              <span className="mr-2 text-[#0F766E] font-semibold dark:text-teal-400">
                ({activeCount} {activeCount === 1 ? 'فلتر نشط' : 'فلاتر نشطة'})
              </span>
            )}
          </div>
          {activeCount > 0 && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-300"
            >
              <RotateCcw className="h-3 w-3" />
              <span>مسح الفلاتر</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
