'use client';

import * as React from 'react';
import * as Primitive from '@radix-ui/react-tabs';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '@/app/lib/utils';

export const Tabs = Primitive.Root;
export const TabsList = React.forwardRef<React.ElementRef<typeof Primitive.List>, React.ComponentPropsWithoutRef<typeof Primitive.List>>(function TabsList({ className, ...props }, ref) {
  return <Primitive.List ref={ref} data-ui="tabs" className={cn('ii-tabs', className)} {...props} />;
});
export const TabsTrigger = React.forwardRef<React.ElementRef<typeof Primitive.Trigger>, React.ComponentPropsWithoutRef<typeof Primitive.Trigger>>(function TabsTrigger({ className, ...props }, ref) {
  return <Primitive.Trigger ref={ref} data-ui="tab" className={cn('ii-tab', className)} {...props} />;
});
export const TabsContent = Primitive.Content;
export const Switch = React.forwardRef<React.ElementRef<typeof SwitchPrimitive.Root>, React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>>(function Switch({ className, ...props }, ref) {
  return <SwitchPrimitive.Root ref={ref} data-ui="switch" className={cn('ii-switch', className)} {...props}><SwitchPrimitive.Thumb className="ii-switch-thumb" /></SwitchPrimitive.Root>;
});
