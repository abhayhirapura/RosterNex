import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function monthName(month: number): string {
  return [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ][month - 1];
}

export function fmtDate(ds: string): string {
  const d = new Date(`${ds}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

export function shortWeekday(ds: string): string {
  const d = new Date(`${ds}T00:00:00Z`);
  return d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

export const STATUS_LABELS: Record<string, string> = {
  working: 'Working',
  weeklyOff: 'Weekly Off',
  leave: 'Leave',
  compOff: 'Comp-Off',
  holiday: 'Holiday',
  unavailable: 'Unavailable',
};

export const STATUS_STYLES: Record<string, string> = {
  working: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  weeklyOff: 'bg-slate-100 text-slate-600 border-slate-200',
  leave: 'bg-amber-50 text-amber-800 border-amber-200',
  compOff: 'bg-violet-50 text-violet-800 border-violet-200',
  holiday: 'bg-sky-50 text-sky-800 border-sky-200',
  unavailable: 'bg-rose-50 text-rose-800 border-rose-200',
};
