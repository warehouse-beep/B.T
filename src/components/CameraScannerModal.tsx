import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Flashlight,
  ImageUp,
  Keyboard,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  Html5Qrcode,
  Html5QrcodeSupportedFormats,
  type CameraDevice,
} from 'html5-qrcode';

export interface CameraScannerModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  onScan: (decodedText: string) => void;
  onClose: () => void;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
];

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.11);
  } catch {
    // Ignore audio errors on restricted devices
  }
}

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({
  open,
  title = 'مسح الباركود أو الرمز المربع',
  subtitle = 'وجّه الكاميرا نحو ملصق الباتش أو أمر الشغل للإدخال التلقائي.',
  onScan,
  onClose,
}) => {
  const reactId = useId().replace(/:/g, '');
  const regionId = `tracking-scanner-${reactId}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hasScannedRef = useRef(false);

  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [activeCamIndex, setActiveCamIndex] = useState(0);
  const [status, setStatus] = useState<'starting' | 'active' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualValue, setManualValue] = useState('');
  const [showManual, setShowManual] = useState(false);

  const stopScannerSafely = async () => {
    const instance = scannerRef.current;
    if (!instance) return;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
      instance.clear();
    } catch {
      // Ignore cleanup errors
    } finally {
      scannerRef.current = null;
      setTorchOn(false);
      setTorchSupported(false);
    }
  };

  const handleSuccess = (decodedText: string) => {
    if (hasScannedRef.current) return;
    hasScannedRef.current = true;
    if (soundEnabled) playBeep();
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(70);
    }
    void stopScannerSafely().finally(() => {
      onScan(decodedText);
      onClose();
    });
  };

  const startWithCamera = async (cameraIdOrConfig: string | MediaTrackConstraints) => {
    await stopScannerSafely();
    setStatus('starting');
    setErrorMsg('');

    try {
      const instance = new Html5Qrcode(regionId, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      scannerRef.current = instance;

      await instance.start(
        cameraIdOrConfig,
        {
          fps: 12,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const size = Math.max(180, Math.min(280, Math.floor(minEdge * 0.72)));
            return { width: size, height: Math.floor(size * 0.78) };
          },
          aspectRatio: 1.333,
        },
        (decodedText) => {
          handleSuccess(decodedText);
        },
        () => {
          // Ignore per-frame decode misses
        }
      );

      setStatus('active');

      // Detect torch capability safely
      try {
        const capabilities = instance.getRunningTrackCameraCapabilities();
        setTorchSupported(Boolean(capabilities?.torchFeature?.()?.isSupported()));
      } catch {
        setTorchSupported(false);
      }
    } catch (err) {
      setStatus('error');
      const raw = err instanceof Error ? err.message : String(err);
      if (/permission|denied|notallowed/i.test(raw)) {
        setErrorMsg('تم رفض صلاحية الوصول إلى الكاميرا. يرجى السماح بالكاميرا من إعدادات المتصفح أو رفع صورة الملصق.');
      } else if (/notfound|no camera|device/i.test(raw)) {
        setErrorMsg('لم يتم العثور على كاميرا متاحة على هذا الجهاز. يمكنك رفع صورة باركود أو الإدخال اليدوي.');
      } else {
        setErrorMsg('تعذر تشغيل الكاميرا مباشرة. يمكنك رفع صورة الباركود أو إدخال الرمز يدوياً أدناه.');
      }
    }
  };

  useEffect(() => {
    if (!open) {
      void stopScannerSafely();
      return;
    }

    hasScannedRef.current = false;
    setShowManual(false);
    setManualValue('');

    let cancelled = false;

    const init = async () => {
      try {
        const found = await Html5Qrcode.getCameras();
        if (cancelled) return;
        setCameras(found);
        // Prefer rear/back camera on mobile devices
        const backIdx = found.findIndex((c) => /back|rear|environment|خلف/i.test(c.label));
        const chosenIdx = backIdx >= 0 ? backIdx : 0;
        setActiveCamIndex(chosenIdx);
        if (found.length > 0) {
          await startWithCamera(found[chosenIdx].id);
        } else {
          await startWithCamera({ facingMode: 'environment' });
        }
      } catch {
        if (!cancelled) {
          await startWithCamera({ facingMode: 'environment' });
        }
      }
    };

    const timer = window.setTimeout(init, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      void stopScannerSafely();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleSwitchCamera = () => {
    if (cameras.length < 2) return;
    const nextIdx = (activeCamIndex + 1) % cameras.length;
    setActiveCamIndex(nextIdx);
    void startWithCamera(cameras[nextIdx].id);
  };

  const handleToggleTorch = async () => {
    const instance = scannerRef.current;
    if (!instance || !torchSupported) return;
    try {
      const next = !torchOn;
      await instance.applyVideoConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore unsupported toggle
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setErrorMsg('');

    try {
      let tempScanner = scannerRef.current;
      const shouldStopAfter = !tempScanner;
      if (!tempScanner) {
        tempScanner = new Html5Qrcode(regionId, {
          formatsToSupport: SUPPORTED_FORMATS,
          verbose: false,
        });
      }
      const decoded = await tempScanner.scanFile(file, false);
      if (shouldStopAfter) tempScanner.clear();
      handleSuccess(decoded);
    } catch {
      setErrorMsg('تعذر قراءة رمز واضح من الصورة المرفوعة. تأكد من الإضاءة ووضوح الملصق.');
      setStatus('error');
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualValue.trim()) return;
    handleSuccess(manualValue.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Camera className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
              <h2 className="truncate">{title}</h2>
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void stopScannerSafely().finally(onClose);
            }}
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="إغلاق الماسح"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Camera Viewport */}
        <div className="relative bg-slate-950">
          <div id={regionId} className="min-h-[260px] w-full overflow-hidden [&_video]:w-full [&_video]:object-cover" />

          {status === 'starting' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white">
              <RefreshCw className="h-6 w-6 animate-spin text-teal-400" />
              <span className="text-xs">جاري تشغيل الكاميرا...</span>
            </div>
          )}

          {status === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/92 px-6 text-center text-white">
              <CameraOff className="h-8 w-8 text-amber-400" />
              <p className="text-xs leading-6 text-slate-200">{errorMsg}</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
              >
                <ImageUp className="h-4 w-4" />
                <span>اختيار صورة الملصق</span>
              </button>
            </div>
          )}

          {/* Crisp corner framing guide when active */}
          {status === 'active' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative h-44 w-60">
                <span className="absolute top-0 right-0 h-5 w-5 border-t-2 border-r-2 border-teal-400" />
                <span className="absolute top-0 left-0 h-5 w-5 border-t-2 border-l-2 border-teal-400" />
                <span className="absolute bottom-0 right-0 h-5 w-5 border-b-2 border-r-2 border-teal-400" />
                <span className="absolute bottom-0 left-0 h-5 w-5 border-b-2 border-l-2 border-teal-400" />
              </div>
            </div>
          )}
        </div>

        {/* Scanner Controls */}
        <div className="space-y-3 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {cameras.length > 1 && (
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>تبديل الكاميرا</span>
                </button>
              )}

              {torchSupported && (
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                    torchOn
                      ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Flashlight className="h-3.5 w-3.5" />
                  <span>{torchOn ? 'إطفاء الكشاف' : 'الكشاف'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <ImageUp className="h-3.5 w-3.5" />
                <span>من صورة</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                title={soundEnabled ? 'كتم صوت المسح' : 'تفعيل صوت المسح'}
                aria-label={soundEnabled ? 'كتم صوت المسح' : 'تفعيل صوت المسح'}
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setShowManual((m) => !m)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                title="إدخال الرمز يدوياً"
                aria-label="إدخال الرمز يدوياً"
              >
                <Keyboard className="h-4 w-4" />
              </button>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleFileUpload}
          />

          {showManual && (
            <form onSubmit={handleManualSubmit} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                dir="ltr"
                value={manualValue}
                onChange={(e) => setManualValue(e.target.value)}
                placeholder="BT-001 / WO-001"
                className="min-h-[42px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-left font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="submit"
                className="min-h-[42px] rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap"
              >
                تطبيق
              </button>
            </form>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            يدعم قراءة جميع أنواع الملصقات والباركود مع تعبئة تلقائية فورية.
          </p>
        </div>
      </div>
    </div>
  );
};
