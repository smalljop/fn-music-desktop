import * as React from 'react';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '../../lib/cn';

export interface SliderProps
  extends React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> {
  trackClassName?: string;
  rangeClassName?: string;
  thumbClassName?: string;
}

export const Slider = React.forwardRef<
  React.ComponentRef<typeof SliderPrimitive.Root>,
  SliderProps
>(({ className, trackClassName, rangeClassName, thumbClassName, orientation = 'horizontal', ...props }, ref) => {
  const isVertical = orientation === 'vertical';
  return (
    <SliderPrimitive.Root
      ref={ref}
      orientation={orientation}
      className={cn(
        'relative flex touch-none select-none items-center cursor-pointer',
        isVertical ? 'h-full w-4 flex-col justify-center' : 'w-full h-4',
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track
        className={cn(
          'relative grow overflow-hidden rounded-full bg-white/15',
          isVertical ? 'w-1.5 h-full' : 'h-1.5 w-full',
          trackClassName,
        )}
      >
        <SliderPrimitive.Range
          className={cn(
            'absolute bg-brand rounded-full',
            isVertical ? 'w-full' : 'h-full',
            rangeClassName,
          )}
        />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        className={cn(
          'block h-3.5 w-3.5 rounded-full bg-white shadow-[0_1px_5px_rgba(0,0,0,0.5)] border border-white/60 transition-transform hover:scale-110',
          thumbClassName,
        )}
      />
    </SliderPrimitive.Root>
  );
});
Slider.displayName = 'Slider';
