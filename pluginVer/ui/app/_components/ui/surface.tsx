'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, Info, LoaderCircle, TriangleAlert } from 'lucide-react';
import { cn } from '@/app/lib/utils';

type SurfaceProps = React.HTMLAttributes<HTMLElement> & { as?: 'div' | 'section' | 'article' | 'header' | 'nav' | 'p' };
export const Card = React.forwardRef<HTMLElement, SurfaceProps>(function Card({ as: Tag = 'div', className, ...props }, ref) {
  return <Tag ref={ref as React.Ref<never>} data-ui="card" className={cn('ii-card', className)} {...props} />;
});
export function PageHeader({ as: Tag = 'header', className, ...props }: SurfaceProps) {
  return <Tag data-ui="page-header" className={cn('ii-page-header', className)} {...props} />;
}
export function Toolbar({ as: Tag = 'div', className, ...props }: SurfaceProps) {
  return <Tag data-ui="toolbar" className={cn('ii-toolbar', className)} {...props} />;
}
export function EmptyState({ as: Tag = 'div', className, ...props }: SurfaceProps) {
  return <Tag data-ui="empty" className={cn('ii-empty', className)} {...props} />;
}
export function FormField({ className, ...props }: React.ComponentPropsWithoutRef<'label'>) {
  return <label data-ui="field" className={cn('ii-field', className)} {...props} />;
}
export function Badge({ className, tone = 'neutral', ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent' }) {
  return <span data-ui="badge" data-tone={tone} className={cn('ii-badge', className)} {...props} />;
}
export function StatusBadge({ tone = 'neutral', children, ...props }: React.ComponentProps<typeof Badge>) {
  const Icon = { neutral: Info, success: CheckCircle2, warning: TriangleAlert, danger: AlertCircle, accent: LoaderCircle }[tone];
  return <Badge tone={tone} {...props}><Icon aria-hidden="true" width={14} height={14}/>{children}</Badge>;
}
export function Notice({ className, children, tone = 'danger', ...props }: React.HTMLAttributes<HTMLDivElement> & { tone?: 'danger' | 'warning' | 'success' | 'neutral' }) {
  const Icon = { danger: AlertCircle, warning: TriangleAlert, success: CheckCircle2, neutral: Info }[tone];
  return <div role={tone === 'danger' ? 'alert' : 'status'} data-ui="notice" data-tone={tone} className={cn('ii-notice', className)} {...props}><Icon aria-hidden="true" /><div>{children}</div></div>;
}
export function LoadingState({ children = '正在载入…' }: { children?: React.ReactNode }) {
  return <div className="ii-loading" role="status" aria-busy="true"><LoaderCircle aria-hidden="true" className="ii-spin" /><span>{children}</span></div>;
}
