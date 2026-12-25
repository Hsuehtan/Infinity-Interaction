import React, { memo, useLayoutEffect, useRef } from 'react';
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';
import { ArrowRight, Check, ChevronDown, ChevronUp, LockKeyhole, MoreHorizontal, Music2, Plus } from 'lucide-react';
import type { StoryCard } from '../../infinite/story-layout';
import { useResolvedMediaSrc } from '../../_hooks/useResolvedMediaSrc';
import OpenFMVVideo from '../video/OpenFMVVideo';

export type SceneActions = {
  open(id: string): void;
  details(id: string, outputId?: string): void;
  toggle(id: string): void;
  highlight(edge?: string): void;
};

const Media = memo(function Media({ clip }: { clip: StoryCard['media'] }) {
  const src = useResolvedMediaSrc(clip?.type === 'image' ? clip.src : undefined);
  if (clip?.src === 'data:,') return <span className="text-xs text-orange-200">缺少素材</span>;
  if (clip?.type === 'video') return <OpenFMVVideo src={clip.src} poster={clip.poster} controls={false} muted playsInline preload={clip.poster ? 'none' : 'metadata'} />;
  if (clip?.type === 'image') return <img src={src || undefined} alt={clip.name || '场景画面'} loading="lazy" draggable={false}/>;
  if (clip?.type === 'audio') return <Music2 size={18}/>;
  return <Plus size={18}/>;
});

export default function EditorNodeCardBody({ card, actions, selected, multiple, connectable }: {
  card: StoryCard; actions: SceneActions; selected: boolean; multiple: boolean; connectable: boolean;
}) {
  const refresh = useUpdateNodeInternals();
  const handles = JSON.stringify(card.rows.map(row => row.id));
  // Handle IDs may change without the height changing after a timeline edit.
  const previous = useRef(handles);
  useLayoutEffect(() => {
    if (previous.current !== handles) refresh(card.id);
    previous.current = handles;
  }, [card.id, handles, refresh]);
  const mediaLabel = (card.media ? '剪辑场景 ' : '添加素材到 ') + card.title;
  const preview = <button type="button" aria-label={mediaLabel} title={mediaLabel} className="nodrag nopan story-thumb"
    onClick={event => { event.stopPropagation(); actions.open(card.id); }}>
    <Media clip={card.media}/>
  </button>;
  const kind = card.type === 'start' ? '开始' : card.type === 'end' ? '结局' : '';
  return <div className={'story-card' + (selected ? ' selected' : '')} role="group" tabIndex={0}
    aria-label={'场景：' + card.title + ' ' + card.number + '，按 Enter 剪辑'}
    onKeyDown={event => {
      if (event.target === event.currentTarget && event.key === 'Enter') {
        event.preventDefault(); event.stopPropagation(); actions.open(card.id);
      }
    }}>
    {selected && multiple && <span className="story-checked"><Check size={13}/></span>}
    {card.large && <div className="story-film">{preview}</div>}
    <div className="scene-handle" data-locked={card.locked}>
      {!card.large && preview}
      <div className="story-caption">
        <strong title={card.title}>{card.title}</strong>
        <span title={card.context}><b>{card.number}</b>{card.locked && <LockKeyhole aria-label="位置已锁定" size={12}/>}{kind && <em>{kind}</em>} · {card.gameplayMode==="external"?"外部玩法":"原生玩法"}{card.context && ' · ' + card.context}</span>
      </div>
      <div className="story-compact-actions">
        <span>{card.media && card.duration > 0 ? card.duration.toFixed(1) + 's' : '—'}</span>
        <div>
          {card.media && card.media.type !== 'audio' && <button type="button" className="nodrag" aria-label={card.large ? '收起画面' : '放大画面'}
            aria-expanded={card.large} onClick={event => { event.stopPropagation(); actions.toggle(card.id); }}>
            {card.large ? <ChevronUp size={15}/> : <ChevronDown size={15}/>}
          </button>}
          <button type="button" className="nodrag" aria-label="编辑场景资料" title="场景资料、出口、复制与删除"
            onClick={event => { event.stopPropagation(); actions.details(card.id); }}><MoreHorizontal size={16}/></button>
        </div>
      </div>
    </div>
    {card.rows.map(row => <div key={row.id} className={'story-exit' + (row.warning ? ' unresolved' : '')}
      onMouseEnter={() => actions.highlight(row.edge)} onMouseLeave={() => actions.highlight()}>
      <button className="nodrag" type="button" title={row.label + ' → ' + row.target + ' ' + row.title}
        aria-label={'设置出口：' + row.label} onClick={event => { event.stopPropagation(); actions.details(card.id, row.id); }}
        onFocus={() => actions.highlight(row.edge)} onBlur={() => actions.highlight()}>
        <span>{row.label}</span><ArrowRight size={13}/><b>{row.target}</b>
      </button>
      <Handle type="source" position={Position.Right} id={row.id} isConnectable={connectable}
        title="拖动连接下一幕" onClick={event => { event.stopPropagation(); actions.details(card.id, row.id); }}/>
    </div>)}
    <Handle type="target" position={Position.Left} isConnectable={connectable}/>
  </div>;
}
