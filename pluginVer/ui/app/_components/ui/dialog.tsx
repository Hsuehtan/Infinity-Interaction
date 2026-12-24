'use client';

import * as React from 'react';
import * as Primitive from '@radix-ui/react-dialog';
import { cn } from '@/app/lib/utils';

export const Root = Primitive.Root;
export const Trigger = Primitive.Trigger;
export const Close = Primitive.Close;
export const Portal = Primitive.Portal;
export const Title = Primitive.Title;
export const Description = Primitive.Description;
export const Overlay = React.forwardRef<React.ElementRef<typeof Primitive.Overlay>, React.ComponentPropsWithoutRef<typeof Primitive.Overlay>>(function Overlay({ className, ...props }, ref) {
  return <Primitive.Overlay ref={ref} data-ui="overlay" className={cn('ii-overlay', className)} {...props} />;
});
export const Content = React.forwardRef<React.ElementRef<typeof Primitive.Content>, React.ComponentPropsWithoutRef<typeof Primitive.Content>>(function Content({ className, ...props }, ref) {
  return <Primitive.Content ref={ref} data-ui="dialog" data-ui-scope className={cn('ii-ui ii-dialog', className)} {...props} />;
});
