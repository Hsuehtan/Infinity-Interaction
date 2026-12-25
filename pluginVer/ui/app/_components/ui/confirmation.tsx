'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { Button } from './button';
import { Input } from './input';
import { Notice } from './surface';

type Request = {
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onAccept?: (value: string) => Promise<void>;
  input?: { label: string; defaultValue: string };
};

/** One pending decision per owner; changing scope or unmounting cancels it. */
export function useConfirmation(scope?: string) {
  const inputId = useId();
  const [request, setRequest] = useState<Request | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const pending = useRef<((value: string | null) => void) | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const finish = useCallback((result: string | null) => {
    const resolve = pending.current;
    pending.current = null;
    setRequest(null);
    resolve?.(result);
  }, []);
  useEffect(() => {
    setRequest(null);
    return () => { const resolve = pending.current; pending.current = null; resolve?.(null); };
  }, [scope]);
  const ask = useCallback((next: Request): Promise<string | null> => {
    if (pending.current) return Promise.resolve(null);
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setValue(next.input?.defaultValue ?? '');
    setError('');setBusy(false);submitting.current=false;
    setRequest(next);
    return new Promise(resolve => { pending.current = resolve; });
  }, []);
  const confirm = useCallback(async (next: Omit<Request, 'input'>) => (await ask(next)) !== null, [ask]);
  const accept = async () => {
    if (!request || submitting.current || (request.input && !value.trim())) return;
    const decision = pending.current;
    const result = request.input ? value.trim() : 'confirmed';
    submitting.current = true;
    if (request.onAccept) setBusy(true);
    try {
      await request.onAccept?.(result);
      if (pending.current === decision) finish(result);
    } catch (error) {
      if (pending.current === decision) setError(error instanceof Error ? error.message : '保存失败，请重试。');
    } finally {
      if (pending.current === decision || !pending.current) { submitting.current = false; setBusy(false); }
    }
  };
  const confirmation = <AlertDialog.Root open={!!request} onOpenChange={open => { if (!open && !submitting.current) finish(null); }}>
    <AlertDialog.Portal>
      <AlertDialog.Overlay data-ui="overlay" className="ii-overlay" />
      <AlertDialog.Content data-ui="dialog" data-ui-scope className="ii-ui ii-dialog ii-confirmation"
        onEscapeKeyDown={event => { if (submitting.current) event.preventDefault(); }}
        onOpenAutoFocus={event => { if (request?.input) { event.preventDefault(); document.getElementById(inputId)?.focus(); } }}
        onCloseAutoFocus={event => { if (returnFocus.current?.isConnected) { event.preventDefault(); returnFocus.current.focus(); } }}>
        <AlertDialog.Title>{request?.title}</AlertDialog.Title>
        <AlertDialog.Description>{request?.description}</AlertDialog.Description>
        <form onSubmit={event => { event.preventDefault(); void accept(); }}>
          {request?.input && <label htmlFor={inputId}>{request.input.label}<Input id={inputId} value={value} disabled={busy} onChange={event => {setValue(event.target.value);setError('');}} required onKeyDown={event => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault(); }} /></label>}
          {error && <Notice>{error}</Notice>}
          <footer><AlertDialog.Cancel asChild><Button type="button" disabled={busy}>取消</Button></AlertDialog.Cancel><Button type="submit" variant={request?.destructive ? 'destructive' : 'primary'} disabled={busy || (!!request?.input && !value.trim())}>{busy ? '正在保存…' : request?.confirmLabel ?? '确认'}</Button></footer>
        </form>
      </AlertDialog.Content>
    </AlertDialog.Portal>
  </AlertDialog.Root>;
  return { confirm, prompt: ask, confirmation };
}
