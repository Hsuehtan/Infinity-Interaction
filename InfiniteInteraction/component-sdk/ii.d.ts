/** II · SDK 1.0.0. JavaScript subset; no ambient web APIs or DOM. */
type Point = { x: number; y: number };
type ReviewData = Point[] | number[];
type Output = string | boolean | number;
declare const params: Readonly<Record<string, string | number>>;
declare const inputs: Readonly<Record<string, Output>>;
declare const review: ReviewData | undefined;
declare const readOnly: boolean;
interface IIEvent {
  type:
    | 'mount'
    | 'resize'
    | 'pause'
    | 'resume'
    | 'reject'
    | 'action'
    | 'key'
    | 'down'
    | 'move'
    | 'up'
    | 'hold'
    | 'cancel'
    | 'tick'
    | 'frame';
  width: number;
  height: number;
  time: number;
  mediaTime?: number;
  x?: number;
  y?: number;
  key?: string;
  id?: string;
  duration?: number;
  reducedMotion?: boolean;
}
declare const sdk: {
  clear(): void;
  rect(x: number, y: number, w: number, h: number, color: string): void;
  circle(x: number, y: number, radius: number, color: string): void;
  line(x: number, y: number, endX: number, endY: number, color: string, width?: number): void;
  image(slot: string, x: number, y: number, w: number, h: number): void;
  svg(x: number, y: number, w: number, h: number): void;
  text(x: number, y: number, text: string, color: string, size?: number): void;
  hint(label: string): void;
  button(id: string, label: string): void;
  sound(slot: string): void;
  frame(): void;
  draft(delta: Record<string, Output>): void;
  submit(outputs: Record<string, Output>, review?: ReviewData): void;
  cancel(): void;
};
