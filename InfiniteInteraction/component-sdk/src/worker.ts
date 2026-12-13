import { machine } from './vm';
import { compileSource } from '../../shared/component-source';

// Only this fixed Worker is executable. Packages are posted as data.
let update: ReturnType<typeof machine> | undefined;
let session = '';
let received = 0;
self.onmessage = ({ data }) => {
  try {
    if (data.seq !== received + 1 || (received && session !== data.session)) return;
    if (!received) {
      session = data.session;
      update = machine(compileSource(data.pkg), data.initial);
    }
    received++;
    if (!update) throw Error('WORKER_INIT');
    self.postMessage({ session, seq: received, commands: update(data.event) });
  } catch (e) {
    const message =
      e instanceof Error && /^[A-Z_]+(?: [a-zA-Z0-9/_:.-]+)?$/.test(e.message)
        ? e.message
        : 'VM_ERROR';
    self.postMessage({ session, seq: data.seq, error: message });
  }
};
