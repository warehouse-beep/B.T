import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, ShieldAlert } from 'lucide-react';
import type {
  AppDatabaseState,
  AppUser,
  IssueSeverity,
  IssueStatus,
  WorkflowIssue,
} from '../types/domain';
import { formatDateTimeAr, getBatchRouting, hasPermission } from '../services/dataService';
import { RoutingTag } from './RoutingTag';
import {
  SmartFilterBar,
  matchesDateRange,
  matchesSmartSearch,
  type DatePresetId,
} from './SmartFilterBar';

interface IssuesViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  onCreateIssue: (issue: Pick<WorkflowIssue, 'batchId' | 'batchCode' | 'title' | 'description' | 'severity'>) => void;
  onResolveIssue: (issueId: string, note: string) => void;
  onOpenBatch: (batchId: string) => void;
}

const SEVERITY_LABEL: Record<IssueSeverity, string> = {
  low: 'منخفض',
  medium: 'متوسط',
  high: 'مرتفع',
  critical: 'حرج',
};

const STATUS_LABEL: Record<IssueStatus, string> = {
  open: 'مفتوح',
  in_review: 'قيد المراجعة',
  resolved: 'تم الحل',
};

export const IssuesView: React.FC<IssuesViewProps> = ({
  state,
  currentUser,
  onCreateIssue,
  onResolveIssue,
  onOpenBatch,
}) => {
  const canResolve = hasPermission(currentUser, state.rolePermissions, 'resolve_issues');
  const [filter, setFilter] = useState<'active' | 'resolved' | 'all'>('active');
  const [query, setQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'all' | IssueSeverity>('all');
  const [linkFilter, setLinkFilter] = useState<'all' | 'linked' | 'general'>('all');
  const [datePreset, setDatePreset] = useState<DatePresetId>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');

  // New issue form
  const [batchId, setBatchId] = useState(state.batches[0]?.id || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<IssueSeverity>('medium');

  const visibleIssues = useMemo(() => {
    return state.issues.filter((i) => {
      if (filter === 'active' && i.status === 'resolved') return false;
      if (filter === 'resolved' && i.status !== 'resolved') return false;
      if (severityFilter !== 'all' && i.severity !== severityFilter) return false;
      if (linkFilter === 'linked' && !i.batchId && !i.batchCode) return false;
      if (linkFilter === 'general' && (i.batchId || i.batchCode)) return false;
      if (!matchesDateRange(i.createdAt, dateFrom, dateTo)) return false;
      return matchesSmartSearch(query, [
        i.title,
        i.description,
        i.batchCode,
        i.reportedByName,
        i.resolvedByName,
        i.resolutionNote,
      ]);
    });
  }, [state.issues, filter, severityFilter, linkFilter, dateFrom, dateTo, query]);

  const activeFilterCount =
    (query.trim() ? 1 : 0) +
    (severityFilter !== 'all' ? 1 : 0) +
    (linkFilter !== 'all' ? 1 : 0) +
    (dateFrom || dateTo ? 1 : 0);

  const resetFilters = () => {
    setQuery('');
    setSeverityFilter('all');
    setLinkFilter('all');
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const b = state.batches.find((x) => x.id === batchId);
    onCreateIssue({
      batchId: b?.id,
      batchCode: b?.batchCode,
      title: title.trim(),
      description: description.trim(),
      severity,
    });
    setTitle('');
    setDescription('');
    setShowNew(false);
  };

  const handleResolveSubmit = (e: React.FormEvent, issueId: string) => {
    e.preventDefault();
    if (!resolutionNote.trim()) return;
    onResolveIssue(issueId, resolutionNote.trim());
    setResolvingId(null);
    setResolutionNote('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            متابعة المشاكل ومعالجة الاستثناءات
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            منصة المشرف العام لمتابعة فروق الكميات، تنبيهات الصلاحية، وإيقافات الجودة وتوثيق الحلول.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNew((s) => !s)}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>تسجيل بلاغ تشغيلي</span>
        </button>
      </div>

      {showNew && (
        <form
          onSubmit={handleAdd}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">رفع بلاغ جديد للمشرف العام</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">الباتش المرتبط</label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="">عام (غير مرتبط بباتش محدد)</option>
                {state.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchCode} [{getBatchRouting(b)}]
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">درجة الأولوية</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as IssueSeverity)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="low">منخفض</option>
                <option value="medium">متوسط</option>
                <option value="high">مرتفع</option>
                <option value="critical">حرج</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">عنوان المشكلة</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: نقص في عدد الكراتين أو تلف جزئي في العبوة"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">التفاصيل</label>
              <textarea
                required
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
            >
              إرسال البلاغ
            </button>
            <button
              type="button"
              onClick={() => setShowNew(false)}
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
        searchPlaceholder="بحث ذكي بعنوان البلاغ أو التفاصيل أو الباتش أو المبلّغ..."
        primaryControls={
          <>
            <select
              aria-label="تصفية حسب الأولوية"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'all' | IssueSeverity)}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">كل الأولويات</option>
              <option value="critical">حرج</option>
              <option value="high">مرتفع</option>
              <option value="medium">متوسط</option>
              <option value="low">منخفض</option>
            </select>
            <select
              aria-label="تصفية حسب الارتباط بالباتش"
              value={linkFilter}
              onChange={(e) => setLinkFilter(e.target.value as 'all' | 'linked' | 'general')}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">كل البلاغات</option>
              <option value="linked">مرتبط بباتش</option>
              <option value="general">بلاغ عام</option>
            </select>
          </>
        }
        showDateRange
        dateLabel="تاريخ البلاغ"
        datePreset={datePreset}
        onDatePresetChange={setDatePreset}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        activeCount={activeFilterCount}
        onReset={resetFilters}
        totalCount={state.issues.length}
        filteredCount={visibleIssues.length}
        countLabel="بلاغ"
      />

      <div className="flex w-fit items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            { id: 'active', label: 'المعلقة' },
            { id: 'resolved', label: 'تم حلها' },
            { id: 'all', label: 'الكل' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[34px] rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filter === tab.id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        {visibleIssues.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            {state.issues.length === 0 ? 'لا توجد بلاغات مسجلة حتى الآن.' : 'لا توجد بلاغات مطابقة للفلاتر الحالية.'}
          </p>
        ) : (
          visibleIssues.map((issue) => (
            <div key={issue.id} className="p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {issue.status === 'resolved' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : issue.severity === 'critical' ? (
                      <ShieldAlert className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    )}
                    <span
                      className={`font-medium ${
                        issue.status === 'resolved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : issue.severity === 'critical'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {STATUS_LABEL[issue.status]} · {SEVERITY_LABEL[issue.severity]}
                    </span>
                    {issue.batchCode && (
                      <>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <button
                          type="button"
                          onClick={() => issue.batchId && onOpenBatch(issue.batchId)}
                          className="font-mono font-medium text-[#0F766E] hover:underline dark:text-teal-400"
                        >
                          {issue.batchCode}
                        </button>
                        <RoutingTag
                          routing={state.batches.find((b) => b.id === issue.batchId)?.routing}
                          className="text-[11px]"
                        />
                      </>
                    )}
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="text-slate-500 tabular-nums">{formatDateTimeAr(issue.createdAt)}</span>
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold text-slate-900 dark:text-white">
                    {issue.title}
                  </h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">
                    {issue.description}
                  </p>
                  <p className="mt-1.5 text-xs text-slate-400">
                    بواسطة: {issue.reportedByName}
                  </p>

                  {issue.status === 'resolved' && issue.resolutionNote && (
                    <div className="mt-3 rounded-lg border border-emerald-200/80 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                      <strong>الإجراء التصحيحي ({issue.resolvedByName}):</strong> {issue.resolutionNote}
                    </div>
                  )}
                </div>

                {canResolve && issue.status !== 'resolved' && resolvingId !== issue.id && (
                  <button
                    type="button"
                    onClick={() => setResolvingId(issue.id)}
                    className="min-h-[38px] shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap"
                  >
                    تسجيل الحل وإغلاق
                  </button>
                )}
              </div>

              {resolvingId === issue.id && (
                <form
                  onSubmit={(e) => handleResolveSubmit(e, issue.id)}
                  className="mt-4 space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800"
                >
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    توثيق الإجراء التصحيحي المتخذ
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder="اكتب قرار المشرف العام أو نتيجة إعادة الفحص..."
                    className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="min-h-[38px] rounded-lg bg-[#0F766E] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#115E59]"
                    >
                      اعتماد الإغلاق
                    </button>
                    <button
                      type="button"
                      onClick={() => setResolvingId(null)}
                      className="min-h-[38px] rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
                    >
                      إلغاء
                    </button>
                  </div>
                </form>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
