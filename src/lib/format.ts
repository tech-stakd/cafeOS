import type { OrderStatus } from '../shared/types.ts';

export function formatCents(cents: number, currency = 'USD'): string {
  const value = (cents || 0) / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `$${value.toFixed(2)}`;
  }
}

export function formatElapsedMinutes(isoDate: string): { minutes: number; label: string; isOverdue: boolean } {
  const diffMs = Math.max(0, Date.now() - new Date(isoDate).getTime());
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return { minutes: 0, label: 'Just now', isOverdue: false };
  if (minutes < 60) return { minutes, label: `${minutes}m ago`, isOverdue: minutes >= 10 };
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return { minutes, label: `${hours}h ${rem}m ago`, isOverdue: true };
}

export function formatTime(isoDate: string): string {
  return new Date(isoDate).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDateTime(isoDate: string): string {
  return new Date(isoDate).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; textColor: string; bgColor: string; borderColor: string; stepIndex: number }
> = {
  NEW: {
    label: 'Order Placed',
    textColor: 'text-amber-800',
    bgColor: 'bg-amber-50',
    borderColor: 'border-amber-200',
    stepIndex: 0,
  },
  ACCEPTED: {
    label: 'Accepted by Kitchen',
    textColor: 'text-sky-800',
    bgColor: 'bg-sky-50',
    borderColor: 'border-sky-200',
    stepIndex: 1,
  },
  PREPARING: {
    label: 'Preparing',
    textColor: 'text-indigo-800',
    bgColor: 'bg-indigo-50',
    borderColor: 'border-indigo-200',
    stepIndex: 2,
  },
  READY: {
    label: 'Ready for Pickup',
    textColor: 'text-emerald-800',
    bgColor: 'bg-emerald-50',
    borderColor: 'border-emerald-200',
    stepIndex: 3,
  },
  ASSIGNED: {
    label: 'Waiter En Route',
    textColor: 'text-teal-800',
    bgColor: 'bg-teal-50',
    borderColor: 'border-teal-200',
    stepIndex: 4,
  },
  DELIVERED: {
    label: 'Delivered',
    textColor: 'text-stone-700',
    bgColor: 'bg-stone-100',
    borderColor: 'border-stone-200',
    stepIndex: 5,
  },
  CANCELLED: {
    label: 'Cancelled',
    textColor: 'text-red-800',
    bgColor: 'bg-red-50',
    borderColor: 'border-red-200',
    stepIndex: -1,
  },
};
