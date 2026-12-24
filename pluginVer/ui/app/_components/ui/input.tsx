'use client';

import * as React from 'react';
import { cn } from '@/app/lib/utils';

export const Input = React.forwardRef<HTMLInputElement, React.ComponentPropsWithoutRef<'input'>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} data-ui="input" className={cn('ii-input', className)} {...props} />;
});
export const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.ComponentPropsWithoutRef<'input'>, 'type'>>(function Checkbox(props, ref) {
  return <Input {...props} ref={ref} type="checkbox" />;
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentPropsWithoutRef<'textarea'>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} data-ui="textarea" className={cn('ii-textarea', className)} {...props} />;
});
// Native selects keep option values, FormData, required and change events intact.
export const Select = React.forwardRef<HTMLSelectElement, React.ComponentPropsWithoutRef<'select'>>(function Select({ className, ...props }, ref) {
  return <select ref={ref} data-ui="select" className={cn('ii-select', className)} {...props} />;
});
