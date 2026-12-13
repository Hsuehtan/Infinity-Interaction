'use client';

import * as React from 'react';
import * as Primitive from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';

/** Use for finite choices; Native Select remains available for native event/ref contracts. */
export function ChoiceSelect({ label, placeholder, options, ...props }: React.ComponentProps<typeof Primitive.Root> & {
  label: string;
  placeholder?: string;
  options: Array<{ value: string; label: string; disabled?: boolean }>;
}) {
  return <Primitive.Root {...props}>
    <Primitive.Trigger className="ii-choice" data-ui="choice" aria-label={label}>
      <Primitive.Value placeholder={placeholder} /><Primitive.Icon><ChevronDown size={16} /></Primitive.Icon>
    </Primitive.Trigger>
    <Primitive.Portal><Primitive.Content className="ii-ui ii-choice-menu" position="popper" sideOffset={6} collisionPadding={12}>
      <Primitive.ScrollUpButton className="ii-choice-scroll"><ChevronUp size={16} /></Primitive.ScrollUpButton>
      <Primitive.Viewport>{options.map(option=><Primitive.Item className="ii-choice-item" key={option.value} value={option.value} disabled={option.disabled}>
        <Primitive.ItemText>{option.label}</Primitive.ItemText><Primitive.ItemIndicator><Check size={16} /></Primitive.ItemIndicator>
      </Primitive.Item>)}</Primitive.Viewport>
      <Primitive.ScrollDownButton className="ii-choice-scroll"><ChevronDown size={16} /></Primitive.ScrollDownButton>
    </Primitive.Content></Primitive.Portal>
  </Primitive.Root>;
}
