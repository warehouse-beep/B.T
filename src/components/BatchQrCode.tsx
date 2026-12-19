import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface BatchQrCodeProps {
  value: string;
  size?: number;
  label?: string;
}

export const BatchQrCode: React.FC<BatchQrCodeProps> = ({ value, size = 128, label }) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-lg border border-slate-200 bg-white text-[10px] text-slate-400"
      >
        الرمز
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={label || `رمز تعبئة الباتش ${value}`}
      className="rounded-md border border-slate-200 bg-white p-1"
    />
  );
};
