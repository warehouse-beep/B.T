import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export function useAutoUpdate() {
  const [updateNotice, setUpdateNotice] = useState<'none' | 'updating' | 'offline_ready'>('none');

  useEffect(() => {
    let intervalId: number | undefined;
    let swRegistration: ServiceWorkerRegistration | undefined;

    const triggerUpdateCheck = () => {
      if (swRegistration && navigator.onLine) {
        swRegistration.update().catch(() => {
          // Ignore silent background check errors
        });
      }
    };

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setUpdateNotice('updating');
        // Seamlessly apply new version in background without requiring manual refresh
        window.setTimeout(() => {
          updateSW(true);
        }, 600);
      },
      onOfflineReady() {
        setUpdateNotice('offline_ready');
        window.setTimeout(() => setUpdateNotice('none'), 3500);
      },
      onRegisteredSW(_swUrl, r) {
        if (!r) return;
        swRegistration = r;
        // Silent background update polling every 5 minutes
        intervalId = window.setInterval(triggerUpdateCheck, 5 * 60 * 1000);
      },
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerUpdateCheck();
      }
    };

    window.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', triggerUpdateCheck);

    return () => {
      if (intervalId) window.clearInterval(intervalId);
      window.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', triggerUpdateCheck);
    };
  }, []);

  return { updateNotice, dismissNotice: () => setUpdateNotice('none') };
}
