'use client';

import * as React from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import * as Popover from '@radix-ui/react-popover';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { cn } from '@/app/lib/utils';

export function Hint({ children, label }: { children: React.ReactElement; label: string }) {
  return <Tooltip.Provider delayDuration={350}><Tooltip.Root><Tooltip.Trigger asChild>{children}</Tooltip.Trigger><Tooltip.Portal><Tooltip.Content data-ui-scope className="ii-ui ii-tooltip" sideOffset={8}>{label}<Tooltip.Arrow /></Tooltip.Content></Tooltip.Portal></Tooltip.Root></Tooltip.Provider>;
}
export const PopoverRoot = Popover.Root;
export const PopoverTrigger = Popover.Trigger;
export const PopoverClose = Popover.Close;
export const PopoverAnchor = Popover.Anchor;
type PopoverContentProps = React.ComponentPropsWithoutRef<typeof Popover.Content> & { portalled?: boolean };
export const PopoverContent = React.forwardRef<React.ElementRef<typeof Popover.Content>, PopoverContentProps>(function PopoverContent({ className, sideOffset = 8, portalled = true, ...props }, ref) {
  const content = <Popover.Content ref={ref} data-ui-scope className={cn('ii-ui ii-popover', className)} sideOffset={sideOffset} {...props} />;
  return portalled ? <Popover.Portal>{content}</Popover.Portal> : content;
});
export const Menu = Dropdown.Root;
export const MenuTrigger = Dropdown.Trigger;
export const MenuContent = React.forwardRef<React.ElementRef<typeof Dropdown.Content>, React.ComponentPropsWithoutRef<typeof Dropdown.Content>>(function MenuContent({ className, sideOffset = 8, ...props }, ref) {
  return <Dropdown.Portal><Dropdown.Content ref={ref} data-ui-scope className={cn('ii-ui ii-menu', className)} sideOffset={sideOffset} {...props} /></Dropdown.Portal>;
});
export const MenuItem = React.forwardRef<React.ElementRef<typeof Dropdown.Item>, React.ComponentPropsWithoutRef<typeof Dropdown.Item>>(function MenuItem({ className, ...props }, ref) {
  return <Dropdown.Item ref={ref} className={cn('ii-menu-item', className)} {...props} />;
});
