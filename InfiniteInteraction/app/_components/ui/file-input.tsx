'use client';

import * as React from 'react';
import { Upload } from 'lucide-react';
import { Input } from './input';

/** Keep the native file chooser, cancellation and same-file reset contracts. */
export const FileInput = React.forwardRef<HTMLInputElement, Omit<React.ComponentPropsWithoutRef<'input'>, 'type'>>(function FileInput(props, ref) {
  return <span className="ii-file-input"><Upload size={20} aria-hidden="true" /><Input {...props} ref={ref} type="file" /></span>;
});
