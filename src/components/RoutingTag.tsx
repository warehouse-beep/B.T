import React from 'react';
import { DEFAULT_ROUTING } from '../services/dataService';

interface RoutingTagProps {
  routing?: string | null;
  className?: string;
}

export function getRoutingToneClass(routing: string): string {
  const normalized = routing.trim().toUpperCase();
  if (!normalized || normalized === DEFAULT_ROUTING) {
    return 'text-amber-700 dark:text-amber-400';
  }
  if (normalized === 'EU') {
    return 'text-[#0F766E] dark:text-teal-400';
  }
  if (normalized === 'FDA') {
    return 'text-sky-700 dark:text-sky-400';
  }
  if (normalized === 'DROP') {
    return 'text-red-700 dark:text-red-400';
  }
  return 'text-indigo-700 dark:text-indigo-400';
}

export const RoutingTag: React.FC<RoutingTagProps> = ({ routing, className = '' }) => {
  const label = routing?.trim() || DEFAULT_ROUTING;
  return (
    <span
      dir="ltr"
      className={`inline-flex items-center font-mono text-xs font-semibold tracking-wide ${getRoutingToneClass(label)} ${className}`}
    >
      {label}
    </span>
  );
};
