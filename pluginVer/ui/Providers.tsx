import type { ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import messages from './messages/zh-CN.json';

// Preserve the platform's stylesheet order and scoped theme boundaries.
import '@xyflow/react/dist/style.css';
import './app/globals.css';
import './app/infinite/workbench.css';
import './app/infinite/workshop.css';
import './app/_components/ui/theme.css';
import './app/_components/ui/editor.css';
import './app/infinite/workshop-wall.css';

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}
