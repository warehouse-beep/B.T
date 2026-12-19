import React from 'react';
import { WifiOff, RefreshCw, CheckCircle2, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface SystemNoticesProps {
  updateNotice: 'none' | 'updating' | 'offline_ready';
  dismissNotice: () => void;
}

export const SystemNotices: React.FC<SystemNoticesProps> = ({ updateNotice, dismissNotice }) => {
  const isOnline = useOnlineStatus();

  if (isOnline && updateNotice === 'none') return null;

  return (
    <div className="no-print fixed bottom-20 left-4 right-4 z-50 flex flex-col items-start gap-2 sm:bottom-5 sm:left-5 sm:right-auto">
      {!isOnline && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900 shadow-sm dark:border-amber-800 dark:bg-amber-950/90 dark:text-amber-100"
        >
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>وضع عدم الاتصال — يتم العمل على البيانات المحفوظة مؤقتاً</span>
        </div>
      )}

      {updateNotice === 'updating' && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-900 shadow-sm dark:border-teal-800 dark:bg-teal-950/90 dark:text-teal-100"
        >
          <RefreshCw className="h-4 w-4 shrink-0 animate-spin" />
          <span>تم رصد تحديث جديد — جاري التحديث التلقائي في الخلفية…</span>
        </div>
      )}

      {updateNotice === 'offline_ready' && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
          <span>التطبيق جاهز للعمل دون اتصال ومزود بالتحديث التلقائي.</span>
          <button
            type="button"
            onClick={dismissNotice}
            className="mr-1 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            aria-label="إغلاق التنبيه"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
