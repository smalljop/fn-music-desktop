import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const badgeVariants = cva(
  'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums',
  {
    variants: {
      variant: {
        default: 'bg-white/10 text-white/80 border border-white/10',
        success: 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/25',
        danger: 'bg-red-500/20 text-red-300 border border-red-400/25',
        brand: 'bg-brand/20 text-brand-soft border border-brand/35',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
