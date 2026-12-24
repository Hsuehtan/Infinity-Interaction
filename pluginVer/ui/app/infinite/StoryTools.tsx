import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Layers, Search, X } from 'lucide-react';
import { Button } from '../_components/ui/button';
import { Input } from '../_components/ui/input';
import * as Dialog from '../_components/ui/dialog';
import type { StoryCard, StoryGroup } from './story-layout';

export function StoryFinder({ groups, cards, locate }: {
  groups: StoryGroup[]; cards: StoryCard[]; locate: (id: string) => void;
}) {
  const [mode, setMode] = useState<'find'|'list'|null>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (document.querySelector('[role=dialog],[role=alertdialog]')) return;
      if (event.key === 'Escape' && mode) {
        event.preventDefault(); event.stopPropagation(); setMode(null);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f' && !event.altKey) {
        const target = event.target;
        if (target instanceof Element && target !== input.current && target.closest('input,textarea,select,[contenteditable=true]')) return;
        event.preventDefault(); event.stopPropagation();
        setMode('find'); setIndex(0);
        input.current?.select();
      }
    }
    function outside(event: PointerEvent) {
      if (!popover.current?.contains(event.target as Node)) setMode(null);
    }
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', outside);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', outside); };
  }, [mode]);
  useEffect(() => { if (mode === 'find') { input.current?.focus(); input.current?.select(); } }, [mode]);
  useEffect(() => { results.current?.children[index]?.scrollIntoView?.({ block:'nearest' }); }, [index]);

  const needle = query.trim().toLocaleLowerCase();
  const matches = mode === 'find' && needle ? [
    ...groups.filter(group => group.title.toLocaleLowerCase().includes(needle)).map(group => ({ id: group.id, title: group.title, hint:'分组' })),
    ...cards.filter(card => [card.number, card.title, card.context, ...card.rows.map(row => row.label)].join(' ').toLocaleLowerCase().includes(needle))
      .map(card => ({ id:card.id, title:card.title, hint:card.number + ' ' + card.context })),
  ] : [];
  const choose = (id: string) => { setMode(null); locate(id); };
  return <div ref={popover} className="story-finder ii-ui">
    {mode !== 'find' && !!groups.length && <Button size="sm" aria-expanded={mode === 'list'} onClick={() => setMode(mode === 'list' ? null : 'list')}>
      <Layers/>已展开 {groups.filter(group => group.open).length} / {groups.length} 组<ChevronDown/>
    </Button>}
    {mode === 'list' && <div className="story-popover">{groups.map(group => <button key={group.id} onClick={() => choose(group.id)}>
      <strong>{group.title}</strong><span>{group.open ? '已展开' : '已收起'}</span>
    </button>)}</div>}
    {mode === 'find' && <div className="story-popover" role="search">
      <div><Search size={16}/><Input ref={input} aria-label="查找场景" placeholder="搜索组名、场景、短号或选项" value={query}
        onChange={event => { setQuery(event.target.value); setIndex(0); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || !matches.length) return;
          if (event.key === 'Enter') choose((matches[index] ?? matches[0]).id);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault(); setIndex((index + (event.key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length);
          }
        }}/>
        <Button variant="ghost" size="icon" aria-label="关闭搜索" onClick={() => setMode(null)}><X/></Button>
      </div>
      {needle && !matches.length && <p>没有找到匹配的场景或分组</p>}
      <div ref={results}>{matches.map((item, i) => <button key={item.id} data-active={i === index} onClick={() => choose(item.id)}>
        <strong>{item.title}</strong><span>{item.hint}</span>
      </button>)}</div>
    </div>}
  </div>;
}

export function StoryDialog({ group, mode, count, onClose, onSave, onUngroup, reset }: {
  group?: StoryGroup; mode: 'help'|'group'; count: number; onClose(): void;
  onSave(title: string): void; onUngroup(): void; reset?(): void;
}) {
  const [title, setTitle] = useState(group?.title ?? '');
  const [confirm, setConfirm] = useState(false);
  return <Dialog.Root open onOpenChange={value => { if (!value) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay/><Dialog.Content className="story-options">
      <Dialog.Title>{mode === 'help' ? '故事画布' : group ? '分组设置' : '编组'}</Dialog.Title>
      <Dialog.Description>分组和画面显示保存在当前浏览器，拖动与整理场景会保存到项目。</Dialog.Description>
      {mode === 'help' ? <>
        <dl>
          <dt>查找</dt><dd>Ctrl / ⌘ + F 搜索，方向键切换，Enter 定位，Esc 关闭。</dd>
          <dt>编辑</dt><dd>单击选中，点缩略图或按 Enter 剪辑。点 ··· 管理场景资料。</dd>
          <dt>连接</dt><dd>从右侧端口拖向下一幕，点出口修改去向。实线前进，虚线回跳。</dd>
          <dt>多选</dt><dd>Shift 点选多幕或框选，拖动标题移动。按住空格平移。</dd>
          <dt>分组</dt><dd>点组卡展开，点组头收起。收起两端时，数字为同向连线数量。</dd>
        </dl>
        {reset && confirm && <p role="alert">重新分组会替换当前分组和名称，保留场景与连线。</p>}
        <footer>{reset && <Button onClick={() => confirm ? reset() : setConfirm(true)}>{confirm ? '确认重新分组' : '按故事自动分组'}</Button>}
          <Button variant="primary" onClick={onClose}>知道了</Button></footer>
      </> : <form onSubmit={event => { event.preventDefault(); if (title.trim()) onSave(title.trim()); }}>
        <label>分组名称<Input aria-label="分组名称" required maxLength={120} value={title} placeholder="例如，开场与天空" onChange={event => setTitle(event.target.value)}/></label>
        <p>{group ? '解组后，场景和连线都会保留。' : '选中的 ' + count + ' 幕将从原分组移入新组。'}</p>
        <footer>{group && <Button type="button" variant="destructive" onClick={onUngroup}>解组</Button>}
          <Button type="button" onClick={onClose}>取消</Button><Button type="submit" variant="primary" disabled={!title.trim()}>{group ? '保存' : '创建分组'}</Button></footer>
      </form>}
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
