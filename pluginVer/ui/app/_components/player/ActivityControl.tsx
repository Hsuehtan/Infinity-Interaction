import React, { useState, type CSSProperties } from 'react';
import type { ActivityTarget } from '../../../shared/activity';
import { hitClipPath } from '../../../shared/hit.mjs';
import { getButtonClipInlineStyle, getButtonLabelStyle } from '../../_features/node-timeline/button-style';

export type ControlState = 'normal' | 'hover' | 'pressed' | 'done' | 'disabled' | 'focus';
export const hitClip = (target: ActivityTarget) => hitClipPath(target.hit);

// Option overrides inherit the choice's appearance, including its inactive states.
export function optionControl(target: ActivityTarget, option: NonNullable<ActivityTarget['options']>[number]): ActivityTarget {
  const style = { ...target.style };
  for (const state of Object.keys(option.style ?? {}) as ControlState[]) {
    style[state] = { ...style[state], ...option.style?.[state] };
  }
  return {
    ...target, style, label: option.label,
    ...(target.layout !== 'text' && option.rect ? { rect: option.rect, hit: option.hit } : {}),
  };
}

export function resolveControl(target: ActivityTarget, state: ControlState, selected = false) {
  const invisible =
    ['inspect', 'step', 'mark'].includes(target.kind) || (target.kind === 'place' && !!target.assetId);
  const skin = target.style;
  const readOnly = target.kind === 'display';
  const active = !readOnly && (selected || state === 'done');
  const normal = skin?.normal;
  return {
    fill: invisible ? '#ffffff' : '#182d40',
    opacity: invisible ? 0 : 0.93,
    stroke: '#bed6df',
    strokeWidth: invisible ? 0 : 1,
    color: '#ffffff',
    radius: invisible ? 0 : 9,
    fontSize: 15,
    showLabel: !invisible,
    ...(readOnly ? { opacity: 0, strokeWidth: 0, radius: 0, fontSize: 17 } : {}),
    ...normal,
    ...(active && !invisible ? { stroke: '#80efdf', strokeWidth: 2 } : {}),
    ...(active ? skin?.done : {}),
    ...(state === 'pressed' && !invisible && normal?.opacity === undefined ? { opacity: 0.78 } : {}),
    ...skin?.[state],
  };
}
export function controlStyle(
  target: ActivityTarget,
  state: ControlState = 'normal',
  selected = false,
): CSSProperties {
  const s = resolveControl(target, state, selected);
  const clip = {
    mode: 'normal' as const,
    style: {
      fillColor: s.fill,
      fillOpacity: s.opacity,
      borderColor: s.stroke,
      borderWidth: s.strokeWidth,
      borderOpacity: s.borderOpacity ?? 1,
      textColor: s.color,
      fontSize: s.fontSize,
      shadow: 'none' as const,
      textWrap: s.textWrap ?? 'wrap' as const,
      fontWeight:s.fontWeight,textAlign:s.textAlign,lineHeight:s.lineHeight,
    },
  };
  return {
    ...getButtonClipInlineStyle(clip),
    ...getButtonLabelStyle(clip),
    fontSize: s.fontSize,
    ...(target.kind==='display' && !target.style?.normal?.color
      ? {textShadow:'0 1px 3px #000, 0 0 6px #000',pointerEvents:'none' as const} : {}),
    borderRadius: s.radius,
    borderWidth: s.strokeWidth,
    boxSizing: 'border-box',
  };
}

export function ControlSurface({
  target,
  state = 'normal',
  label = target.label ?? target.name,
  selected = false,
}: {
  target: ActivityTarget;
  state?: ControlState;
  label?: string;
  selected?: boolean;
}) {
  const s = resolveControl(target, state, selected);
  const shape = target.hit;
  const geometry = shape?.type === 'polygon' || shape?.type === 'ellipse';
  const visual = controlStyle(target, state, selected);
  return (
    <span
      aria-hidden
      style={{
        ...visual,
        position: 'absolute',
        inset: 0,
        display: 'grid',
        placeItems: 'center',justifyItems:s.textAlign==='left'?'start':s.textAlign==='right'?'end':'center',
        pointerEvents: 'none',
        overflow: 'hidden',
        lineHeight: s.lineHeight ?? 1.2,
        ...(geometry ? { backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0 } : {}),
        ...(!geometry && state === 'focus'
          ? { boxShadow: 'inset 0 0 0 2px white, inset 0 0 0 4px #142132' }
          : {}),
      }}
    >
      {geometry && (
        <svg
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          width="100%"
          height="100%"
          style={{ position: 'absolute', inset: 0 }}
        >
          {(state === 'focus'
            ? [
                { stroke: '#142132', width: 9 },
                { stroke: s.strokeWidth ? s.stroke : '#ffffff', width: 5 },
              ]
            : [{ stroke: s.stroke, width: s.strokeWidth * 2 }]
          ).map((outline, i) => {
            const props = {
              fill: i ? 'none' : s.fill,
              fillOpacity: s.opacity,
              stroke: outline.stroke,strokeOpacity:state==='focus'?1:s.borderOpacity,
              strokeWidth: outline.width,
              vectorEffect: 'non-scaling-stroke' as const,
              strokeLinejoin: 'round' as const,
            };
            return shape.type === 'ellipse' ? (
              <ellipse key={i} cx=".5" cy=".5" rx=".5" ry=".5" {...props} />
            ) : (
              <polygon key={i} points={shape.points.map((p) => p.x + ',' + p.y).join(' ')} {...props} />
            );
          })}
        </svg>
      )}
      {s.showLabel && <span style={{ position: 'relative', padding: '0 .2em' }}>{label}</span>}
    </span>
  );
}

export function ActivityButton({
  target,
  selected = false,
  label,
  onClick,
  disabled,
  style,
  children,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onKeyDown,
  onKeyUp,
  onBlur,
  ...rest
}: {
  target: ActivityTarget;
  selected?: boolean;
  label?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const [state, setState] = useState<ControlState>('normal');
  const current = disabled ? 'disabled' : state === 'normal' && selected ? 'done' : state;
  return (
    <button
      type="button"
      className="ic-control"
      data-state={current}
      aria-pressed={selected}
      aria-label={label ?? target.name}
      title={target.hint || undefined}
      disabled={disabled}
      style={{ ...style, clipPath: hitClip(target) }}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch') setState('hover');
      }}
      onPointerLeave={(e) => setState(e.currentTarget.matches(':focus-visible') ? 'focus' : 'normal')}
      onFocus={(e) => {
        if (e.currentTarget.matches(':focus-visible')) setState('focus');
      }}
      onBlur={(e) => {
        setState('normal');
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') setState('pressed');
        onKeyDown?.(e);
      }}
      onKeyUp={(e) => {
        setState('focus');
        onKeyUp?.(e);
      }}
      onPointerDown={(e) => {
        setState('pressed');
        onPointerDown?.(e);
      }}
      onPointerUp={(e) => {
        setState(e.pointerType === 'touch' ? 'normal' : 'hover');
        onPointerUp?.(e);
      }}
      onPointerCancel={(e) => {
        setState('normal');
        onPointerCancel?.(e);
      }}
      onClick={onClick}
      {...rest}
    >
      <ControlSurface target={target} state={current} label={label} selected={selected} />
      {children}
    </button>
  );
}
