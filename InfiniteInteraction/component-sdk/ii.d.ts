interface IILayout {
  width: number;
  height: number;
  stage: { width: number; height: number };
  fit: string;
  pixelRatio: number;
  media?: {
    x: number;
    y: number;
    width: number;
    height: number;
    naturalWidth: number;
    naturalHeight: number;
    scaleX: number;
    scaleY: number;
  };
  rect: { x: number; y: number; width: number; height: number };
  safeArea: { top: number; bottom: number; left: number; right: number };
}
interface IITime {
  sceneTime: number;
  clipTime: number;
  sourceTime: number;
  rate: number;
  paused: boolean;
}
interface IIEvents {
  time: IITime;
  layout: IILayout;
  pause: void;
  resume: void;
  dispose: void;
}
type IIValues = Record<string, string | number | boolean>;
declare const ii: {
  readonly ready: Promise<{
    params: Record<string, string | number>;
    inputs: IIValues;
    resources: Record<string, string>;
    layout: IILayout;
    time: IITime;
    readOnly: boolean;
    review?: unknown;
    capabilities: string[];
  }>;
  cancel(): Promise<void>;
  submit(result: { exit: string; outputs: IIValues; review?: unknown }): Promise<void>;
  on<K extends keyof IIEvents>(name: K, handler: (data: IIEvents[K]) => void): () => void;
  readonly media: {
    pause(): Promise<number>;
    resume(): Promise<number>;
    seek(sceneTime: number): Promise<number>;
  };
};
interface Window {
  readonly ii: typeof ii;
}
