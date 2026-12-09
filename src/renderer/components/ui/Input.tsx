import * as React from 'react';
import { cn } from '../../lib/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex h-8 w-full rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 text-xs text-white/95 placeholder:text-white/35 transition-colors focus:border-brand/60 focus:bg-white/[0.09] disabled:opacity-40 select-text',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
