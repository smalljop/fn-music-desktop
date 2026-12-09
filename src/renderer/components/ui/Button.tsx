import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer disabled:pointer-events-none disabled:opacity-40 active:scale-[0.97]',
  {
    variants: {
      variant: {
        primary:
          'bg-brand text-white shadow-[0_4px_14px_rgba(var(--color-brand-rgb,249,61,99),0.35)] hover:bg-brand-hover',
        glass:
          'bg-white/[0.08] text-white/90 border border-white/[0.12] hover:bg-white/[0.14] hover:border-white/[0.2]',
        ghost: 'text-white/75 hover:bg-white/[0.1] hover:text-white',
        active:
          'bg-brand/20 text-brand-soft border border-brand/40 hover:bg-brand/28',
        danger:
          'bg-red-500/15 text-red-300 border border-red-400/25 hover:bg-red-500/25 hover:text-red-200',
      },
      size: {
        xs: 'h-6 px-2 text-[11px] rounded-md',
        sm: 'h-7 px-2.5 text-xs',
        md: 'h-8 px-3.5 text-xs',
        icon: 'h-7 w-7 rounded-full p-0',
        iconSm: 'h-6 w-6 rounded-full p-0',
        iconLg: 'h-9 w-9 rounded-full p-0',
      },
    },
    defaultVariants: {
      variant: 'glass',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
);
Button.displayName = 'Button';
