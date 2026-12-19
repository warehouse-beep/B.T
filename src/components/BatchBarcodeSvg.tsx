import React from 'react';

interface BatchBarcodeSvgProps {
  code: string;
  height?: number;
}

/** Deterministic crisp inline SVG barcode (Code-128 style bars) for printed batch labels. */
export const BatchBarcodeSvg: React.FC<BatchBarcodeSvgProps> = ({ code, height = 44 }) => {
  const bars: { x: number; w: number }[] = [];
  let x = 4;

  // Start guard
  bars.push({ x, w: 2 });
  x += 4;
  bars.push({ x, w: 1 });
  x += 3;

  for (let i = 0; i < code.length; i++) {
    const ch = code.charCodeAt(i);
    const pattern = [
      (ch % 3) + 1,
      ((ch >> 1) % 2) + 1,
      ((ch >> 2) % 3) + 1,
      ((ch >> 3) % 2) + 1,
    ];
    for (let j = 0; j < pattern.length; j++) {
      if (j % 2 === 0) {
        bars.push({ x, w: pattern[j] });
      }
      x += pattern[j] + 1;
    }
  }

  // End guard
  bars.push({ x, w: 1 });
  x += 3;
  bars.push({ x, w: 2 });
  x += 6;

  return (
    <svg
      viewBox={`0 0 ${x} ${height}`}
      className="h-auto w-full max-w-[260px] text-slate-900 dark:text-slate-100"
      role="img"
      aria-label={`باركود الباتش ${code}`}
    >
      {bars.map((b, idx) => (
        <rect key={idx} x={b.x} y={0} width={b.w} height={height} fill="currentColor" />
      ))}
    </svg>
  );
};
