'use client';

import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Hint } from './overlays';
import { cn } from '@/app/lib/utils';

export const buttonVariants = cva('ii-button', {
  variants: {
    variant: {
      primary: 'ii-button-primary',
      secondary: 'ii-button-secondary',
      ghost: 'ii-button-ghost',
      destructive: 'ii-button-destructive',
      link: 'ii-button-link',
      surface: 'ii-button-surface',
    },
    size: { default: 'ii-control', sm: 'ii-control-sm', icon: 'ii-control-icon' },
  },
  defaultVariants: { variant: 'secondary', size: 'default' },
});

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

// Preserve native submit defaults and event/ref contracts during the migration.
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { asChild, className, variant, size, title, ...props }, ref,
) {
  const Comp = asChild ? Slot : 'button';
  const control = <Comp ref={ref} data-ui="button" className={cn(buttonVariants({ variant, size }), className)} title={title ?? props['aria-label']} {...props} />;
  return size === 'icon' && props['aria-label'] ? <Hint label={title || props['aria-label']}>{control}</Hint> : control;
});
