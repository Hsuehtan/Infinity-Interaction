'use client';
import { WebStage } from './WebStage';
import React, { useState } from 'react';
import type { ComponentPackage } from '@/shared/component';
type Initial = {
  pkg: ComponentPackage;
  params: Record<string, unknown>;
  inputs?: Record<string, unknown>;
  review?: unknown;
  readOnly?: boolean;
};
import './component-stage.css';

export type ComponentStageProps = Initial & {
  channel: string;
  resources: Record<string, string>;
  paused?: boolean;
  mediaTime?: number;
  onDraft?: (delta: Record<string, unknown>) => void;
  onSubmit: (outputs: Record<string, unknown>, review?: unknown, exit?: string) => void | string;
  startTime?: number; duration?: number; sourceTime?: number; rate?: number; mediaPaused?:boolean; fit?:string;
  onMedia?: (action:'pause'|'resume'|'seek',time?:number)=>Promise<number>;
  onExit: () => void;
  onCancel: () => void;
  onRetry?: () => void;
  onManualPauseChange?: (v: boolean) => void;
  onReadyChange?: (ready: boolean) => void;
};
export function ComponentStage(props: ComponentStageProps) {
  const [attempt, retry] = useState(0);
  if (props.pkg.manifest.sdkMajor !== 2) return <p role="alert">请使用 SDK 2 玩法包</p>;
  return (
    <WebStage
      key={props.channel + ':' + attempt}
      {...props}
      onRetry={() => {
        props.onRetry?.();
        retry((i) => i + 1);
      }}
    />
  );
}
