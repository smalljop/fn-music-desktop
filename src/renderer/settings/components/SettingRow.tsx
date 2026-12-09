import type * as React from 'react';
import { cn } from '../../lib/cn';

interface SettingCardProps {
  title?: string;
  children: React.ReactNode;
  className?: string;
}

export function SettingCard({ title, children, className }: SettingCardProps) {
  return (
    <section className={cn('space-y-1.5', className)}>
      {title && (
        <h3 className="px-1 text-[11px] font-medium tracking-wide text-white/45">{title}</h3>
      )}
      <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.1] bg-white/[0.045] px-3.5">
        {children}
      </div>
    </section>
  );
}

interface SettingRowProps {
  label: string;
  description?: React.ReactNode;
  disabled?: boolean;
  children: React.ReactNode;
}

export function SettingRow({ label, description, disabled, children }: SettingRowProps) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-4 py-2.5 transition-opacity',
        disabled && 'pointer-events-none opacity-45',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-white/90">{label}</div>
        {description && <div className="mt-0.5 text-[11px] text-white/45">{description}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
