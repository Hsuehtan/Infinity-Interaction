'use client';
import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Bookmark } from 'lucide-react';
import { captureCheckpoint, saveBlocked, type Checkpoint } from '@/shared/checkpoints';
import { useRuntimeSessionStore as runtime } from '@/app/_features/runtime-session/store';
import { usePlayerStore as player } from '@/app/_store/usePlayerStore';
import type { RuntimeSnapshot } from '@/app/_utils/graphRuntime';
import { readSlot, writeSlot, eraseSlot, saveMessage, type Slot, type SaveContext } from './slot';

function label(ctx: SaveContext, p: Checkpoint) {
  const name = ctx.program.graph.nodes.find((n) => n.id === p.currentNodeId)?.data.title ?? '结局';
  const step = {
    entry: '章节入口',
    before: '互动开始前',
    after: '互动完成后',
    transition: '抵达新场景',
    completed: '已完成',
  }[p.kind];
  return name + ' · ' + step + ' · ' + p.timelineTime + ' 秒';
}
type View = {
  slot?: Slot;
  latest?: Checkpoint;
  blocked?: boolean;
  message: string;
  error: string;
  pending: boolean;
  playing: boolean;
  remember: boolean;
  open: boolean;
  round: number;
};

// A controller belongs to exactly one runtime and one partition, never to a project or persisted store.
class Session {
  constructor(readonly ctx: SaveContext) {}
  private view: View = {
    round: 0,
    pending: true,
    message: '',
    error: '',
    playing: false,
    remember: false,
    open: false,
  };
  private listeners = new Set<() => void>();
  private writes = Promise.resolve();
  private epoch = 0;
  private subscription?: () => void;
  snapshot = () => this.view;
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };
  set = (changes: Partial<View>) => {
    this.view = { ...this.view, ...changes };
    for (const cb of this.listeners) cb();
  };
  stop = () => {
    this.subscription?.();
    this.subscription = undefined;
    if (this.view.playing) {
      runtime.getState().stop();
      player.getState().reset();
    }
    this.epoch++;
    this.set({
      open: false,
      playing: false,
      remember: false,
      pending: true,
      slot: undefined,
      latest: undefined,
      error: '',
      message: '',
      blocked: false,
    });
  };
  load = async () => {
    const id = ++this.epoch;
    await this.writes;
    if (id !== this.epoch) return;
    try {
      const slot = await readSlot(this.ctx);
      if (id === this.epoch) this.set({ slot, pending: false, error: '' });
    } catch (error) {
      if (id === this.epoch) this.set({ error: saveMessage(error), pending: false });
    }
  };
  private save = (point: Checkpoint) => {
    const id = this.epoch;
    this.set({ pending: true, message: '正在保存…' });
    this.writes = this.writes.then(async () => {
      if (id !== this.epoch || !this.view.remember || !this.view.slot) return;
      try {
        const slot = await writeSlot(this.ctx, this.view.slot, point);
        if (id === this.epoch)
          this.set({ slot, pending: false, message: '已保存 · ' + label(this.ctx, point), error: '' });
      } catch (error) {
        if (id === this.epoch)
          this.set({
            pending: false,
            remember: false,
            message: '本局改为临时游玩。',
            error: saveMessage(error),
          });
      }
    });
  };
  private step = (s: RuntimeSnapshot, previous?: RuntimeSnapshot) => {
    if (!this.view.remember) return;
    const blocked = saveBlocked(this.ctx.policy, s);
    if (blocked !== !!this.view.blocked) this.set({ blocked });
    if (blocked) return;
    try {
      const selected = captureCheckpoint(this.ctx.program, this.ctx.policy, s, previous);
      if (selected) {
        this.set({ latest: selected.point });
        if (selected.mode === 'auto') this.save(selected.point);
      }
    } catch {
      this.set({ message: '此处包含不可保存的回答。请从上一个可用检查点继续。' });
    }
  };
  start = (remember: boolean, point?: Checkpoint, practice = false) => {
    const { program } = this.ctx;
    this.set({
      round: this.view.round + 1,
      playing: true,
      open: false,
      remember,
      pending: false,
      message: point ? '进度已恢复，未提交的操作需重新完成。' : '',
      latest: point,
      blocked: false,
      error: '',
    });
    player.getState().reset();
    const initial = runtime
      .getState()
      .start(program.graph, {
        entryNodeId: program.entryNodeId,
        achievementSystem: program.achievementSystem,
        checkpoint: point,
        initialState: { practice },
      });
    if (!initial) {
      this.stop();
      return;
    }
    if (!point) this.step(initial);
    this.subscription = runtime.subscribe((state, prev) => {
      if (!state.snapshot) {
        // Finish accepted writes even if the player exits before the local service commits.
        this.subscription?.();
        this.subscription = undefined;
        const id = this.epoch;
        this.set({ playing: false, open: false, pending: true, latest: undefined });
        void this.writes.then(() => {
          if (id === this.epoch && !this.view.playing) void this.load();
        });
      } else this.step(state.snapshot, prev.snapshot ?? undefined);
    });
    player.getState().setIsPlaying(true);
  };
  manual = () => {
    const { latest, remember, blocked } = this.view;
    if (
      remember &&
      latest &&
      !blocked &&
      window.confirm('保存到「' + label(this.ctx, latest) + '」？未提交的操作需重新完成。')
    )
      this.save(latest);
  };
  clear = async (restart = false) => {
    if (
      !this.view.slot ||
      this.view.pending ||
      !window.confirm(restart ? '清除本局和备份并重新开始？' : '删除本机进度与备份？本局将停止自动保存。')
    )
      return;
    const id = ++this.epoch;
    this.set({ pending: true, remember: false });
    try {
      const slot = await eraseSlot(this.view.slot!);
      if (id !== this.epoch) return;
      this.set({
        slot,
        pending: false,
        latest: undefined,
        message: '进度与备份已删除。',
        error: '',
        open: false,
      });
      if (restart) {
        this.subscription?.();
        this.start(true);
      }
    } catch (error) {
      if (id === this.epoch) this.set({ pending: false, error: saveMessage(error) });
    }
  };
}
const Context = createContext<Session | null>(null);
const noop = () => () => {};
const empty = () => null;
export function useProgress() {
  const session = useContext(Context);
  return useSyncExternalStore<View | null>(session?.subscribe ?? noop, session?.snapshot ?? empty, empty);
}
const btn =
  'min-h-11 px-4 rounded-full border border-white/35 hover:bg-white/15 focus-visible:outline focus-visible:outline-2 disabled:opacity-50';
const primary = 'min-h-11 px-4 rounded-full bg-orange-400 font-bold text-black hover:bg-orange-300';
function Last({ session, view }: { session: Session; view: View }) {
  const item = view.slot?.item;
  return (
    <>
      {view.slot?.problem === 'backup' && <p>当前进度损坏，可从上一次完整备份继续。</p>}
      {view.slot?.problem === 'corrupt' && <p>进度和备份均无法读取。可删除后重新开始。</p>}
      {view.slot?.problem === 'unsupported' && <p>无法安全还原此进度。已保留原存档，可选择仅本次游玩。</p>}
      {item && (
        <p>
          上次保存 · {label(session.ctx, item.point)}
          <br />
          {new Date(item.savedAt).toLocaleString()}
        </p>
      )}
      {view.error && <p role="alert">{view.error}</p>}
    </>
  );
}
export function SaveControls() {
  const session = useContext(Context);
  const view = useProgress();
  const ref = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const message = view?.message;
    if (!message || view?.pending) return;
    setNotice(message);
    const timer = setTimeout(() => setNotice(''), 2600);
    return () => clearTimeout(timer);
  }, [view?.message, view?.pending]);
  useEffect(() => {
    if (view?.open) ref.current?.showModal();
    else ref.current?.close();
  }, [view?.open]);
  if (!session || !view || (!view.remember && !view.error && !view.message)) return null;
  return (
    <>
      <button
        type="button"
        aria-label="本机进度"
        title={view.error || view.message || '本机进度'}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/30 bg-black/70"
        onClick={() => session.set({ open: true })}
      >
        <Bookmark size={18} fill={view.slot?.item ? 'currentColor' : 'none'} />
      </button>
      <span
        className={
          notice && !view.error && !view.open
            ? 'absolute top-12 left-0 pointer-events-none max-w-[75vw] w-max rounded-lg bg-black/80 px-3 py-1 text-xs'
            : 'sr-only'
        }
        role="status"
      >
        {notice}
      </span>
      {view.error && (
        <p className="absolute top-12 left-0 w-64 bg-black/90 p-2 text-sm" role="alert">
          {view.error}
        </p>
      )}
      <dialog
        ref={ref}
        onCancel={() => session.set({ open: false })}
        className="m-auto w-[min(90vw,400px)] rounded-2xl border border-white/25 bg-zinc-950 p-6 text-white backdrop:bg-black/70"
        aria-label="本机进度"
      >
        <div className="grid gap-3 text-sm">
          <h2 className="text-xl font-bold">本机进度</h2>
          <Last session={session} view={view} />
          <p role="status">{view.message}</p>
          {view.remember && (
            <>
              <p>
                {view.blocked
                  ? '当前片段禁止保存。'
                  : view.latest
                    ? '保存位置 · ' + label(session.ctx, view.latest) + '。未完成的操作需重做。'
                    : '还没有可用的检查点。'}
              </p>
              <button
                className={primary}
                disabled={view.pending || view.blocked || !view.latest}
                onClick={session.manual}
              >
                保存进度
              </button>
              <button className={btn} disabled={view.pending} onClick={() => void session.clear()}>
                删除进度
              </button>
            </>
          )}
          <button className={btn} onClick={() => session.set({ open: false })}>
            返回游戏
          </button>
        </div>
      </dialog>
    </>
  );
}
export function useRestart() {
  const session = useContext(Context);
  return (action: () => void) => {
    if (!session || !session.snapshot().remember) {
      action();
      return;
    }
    void session.clear(true);
  };
}
export function RememberPlayer({
  context,
  children,
  title,
  close,
  practice,
}: {
  context: SaveContext;
  children: ReactNode;
  title: string;
  close?: () => void;
  practice?: boolean;
}) {
  const [session] = useState(() => new Session(context));
  const view = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const { slot } = view;
  const item = slot?.item;
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    void session.load();
    return session.stop;
  }, [session]);
  useEffect(() => {
    if (close && !view.playing) ref.current?.showModal();
    else ref.current?.close();
  }, [close, view.playing]);
  const panel = (
    <div className="grid max-w-md gap-4 text-center text-white">
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="text-sm">
        {close ? '试玩进度仅供当前浏览器和当前修订测试。' : '此设备的共用浏览器可能会共用游戏进度。'}{' '}
        每个版本在本机保留最近一次进度和一份备份。清除浏览器 Cookie 后无法找回。
      </p>
      <Last session={session} view={view} />
      {view.pending ? (
        <p role="status">正在读取本机进度…</p>
      ) : (
        <>
          {item && (
            <>
              <button className={primary} onClick={() => session.start(true, item.point)}>
                {item.point.kind === 'completed'
                  ? '回看结局'
                  : slot.problem === 'backup'
                    ? '从备份继续'
                    : '继续游戏'}
              </button>
              <button className={btn} onClick={() => void session.clear(true)}>
                重新开始
              </button>
            </>
          )}
          {slot && !item && !slot.problem && (
            <button className={primary} onClick={() => session.start(true)}>
              在此设备记住进度
            </button>
          )}
          {(item || slot?.problem) && (
            <button className={btn} onClick={() => void session.clear()}>
              删除进度
            </button>
          )}
          <button className={btn} onClick={() => session.start(false)}>
            仅本次游玩
          </button>
          {practice && (
            <button className={btn} onClick={() => session.start(false, undefined, true)}>
              练习（不存档、不计成绩）
            </button>
          )}
        </>
      )}
      {close && (
        <button className={btn} onClick={close}>
          返回编辑器
        </button>
      )}
    </div>
  );
  return (
    <Context.Provider value={session}>
      {!view.playing &&
        (close ? (
          <dialog
            onCancel={close}
            ref={ref}
            className="m-auto w-[min(90vw,480px)] rounded-2xl bg-zinc-950 p-6 backdrop:bg-black/70"
          >
            {panel}
          </dialog>
        ) : (
          <section className="published-landing">{panel}</section>
        ))}
      {view.playing && <Fragment key={view.round}>{children}</Fragment>}
    </Context.Provider>
  );
}
