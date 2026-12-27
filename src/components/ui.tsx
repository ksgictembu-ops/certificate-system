import React from 'react';
import { statusBadgeStyle } from '../lib/constants';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export function StatusBadge({ status, className = '' }: { status: string | undefined | null; className?: string }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${statusBadgeStyle(status)} ${className}`}
    >
      {status || 'Unknown'}
    </span>
  );
}

export function KpiCard({
  label,
  value,
  subtext,
  icon,
  tone = 'navy',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon: React.ReactNode;
  tone?: 'navy' | 'gold' | 'green' | 'amber' | 'rose' | 'sky';
}) {
  const iconStyles: Record<string, string> = {
    navy: 'bg-[#0E5528] text-white',
    gold: 'bg-[#C89B2B] text-white',
    green: 'bg-[#059678] text-white',
    amber: 'bg-[#DF6D09] text-white',
    rose: 'bg-rose-700 text-white',
    sky: 'bg-[#1565B8] text-white',
  };
  return (
    <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-xs hover:shadow-md hover:border-[#0E5528]/30 transition-all">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-extrabold text-[#0B3D1D] tracking-tight">{value}</p>
          {subtext ? <p className="mt-1 text-xs text-slate-500">{subtext}</p> : null}
        </div>
        <div className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 shadow-xs ${iconStyles[tone]}`}>{icon}</div>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  badge,
  actions,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200/90">
      <div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-2xl font-extrabold text-[#0B4320] tracking-tight">{title}</h1>
          {badge ? (
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#E6F4EC] text-[#0E5528] border border-[#CBE7D6]">
              {badge}
            </span>
          ) : null}
        </div>
        <div className="w-16 h-[2.5px] bg-[#C89B2B] mt-2 rounded-full" />
        {subtitle ? <p className="mt-2 text-sm text-slate-600">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2.5 flex-wrap">{actions}</div> : null}
    </div>
  );
}

export function AlertBanner({
  type,
  message,
  onClose,
}: {
  type: 'success' | 'error' | 'info';
  message: string;
  onClose?: () => void;
}) {
  const styles =
    type === 'success'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
      : type === 'error'
      ? 'bg-rose-50 border-rose-200 text-rose-900'
      : 'bg-sky-50 border-sky-200 text-sky-900';

  return (
    <div className={`flex items-start justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${styles}`}>
      <div className="flex items-start gap-2.5">
        {type === 'success' ? (
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
        ) : (
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
        )}
        <span>{message}</span>
      </div>
      {onClose ? (
        <button type="button" onClick={onClose} className="opacity-70 hover:opacity-100">
          <X className="w-4 h-4" />
        </button>
      ) : null}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className={`bg-white rounded-2xl shadow-2xl border border-slate-200 w-full ${maxWidth} my-8 overflow-hidden`}>
        <div className="flex items-start justify-between gap-4 px-6 py-4 bg-[#0E5528] text-white border-b-2 border-[#C89B2B]">
          <div>
            <h3 className="text-lg font-bold">{title}</h3>
            {subtitle ? <p className="text-xs text-slate-300 mt-0.5">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6 bg-white rounded-xl border border-dashed border-slate-300">
      <div className="p-3 rounded-full bg-slate-100 text-slate-500 mb-3">{icon}</div>
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="text-sm text-slate-500 max-w-md mt-1">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
