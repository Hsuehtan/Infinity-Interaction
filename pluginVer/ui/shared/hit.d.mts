type Point = { x: number; y: number };
export type Hit = { type: 'rect' } | { type: 'ellipse' } | { type: 'polygon'; points: Point[] };
type Target = { rect: Point & { width: number; height: number }; hit?: Hit; disabled?: boolean };
export function hitContains(target: Target, point: Point): boolean;
export function hitClipPath(hit?: Hit): string;
export function hitConflict(a: Target, b: Target): boolean;
export function validPolygon(points: readonly Point[]): boolean;
