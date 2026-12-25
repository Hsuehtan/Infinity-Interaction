// Scene-normalized input. Keep self-contained: runtimeCore also serializes this function.
export function hitContains(target, point) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || target.disabled) return false;
  const r = target.rect,
    x = (point.x - r.x) / r.width,
    y = (point.y - r.y) / r.height;
  const eps = 1e-10;
  if (!(x >= -eps && x <= 1 + eps && y >= -eps && y <= 1 + eps)) return false;
  const hit = target.hit;
  if (!hit || hit.type === 'rect') return true;
  if (hit.type === 'ellipse') return (2 * x - 1) ** 2 + (2 * y - 1) ** 2 <= 1 + eps;
  if (hit.type !== 'polygon' || !hit.points?.length) return false;
  let inside = false;
  for (let i = 0, j = hit.points.length - 1; i < hit.points.length; j = i++) {
    const a = hit.points[j],
      b = hit.points[i];
    if (
      Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) <= eps &&
      x >= Math.min(a.x, b.x) - eps &&
      x <= Math.max(a.x, b.x) + eps &&
      y >= Math.min(a.y, b.y) - eps &&
      y <= Math.max(a.y, b.y) + eps
    )
      return true;
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}
export function hitClipPath(hit) {
  if (hit?.type === 'ellipse') return 'ellipse(50% 50% at 50% 50%)';
  if (hit?.type === 'polygon')
    return 'polygon(' + hit.points.map((p) => p.x * 100 + '% ' + p.y * 100 + '%').join(',') + ')';
  return 'inset(0)';
}
const eps = 1e-10;
const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const edges = (p) => p.map((a, i) => [a, p[(i + 1) % p.length]]);
const between = (a, b, x) => x >= Math.min(a, b) - eps && x <= Math.max(a, b) + eps;
const on = (a, b, p) =>
  Math.abs(cross(a, b, p)) <= eps && between(a.x, b.x, p.x) && between(a.y, b.y, p.y);
const proper = (a, b, c, d) =>
  cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
export function validPolygon(points) {
  if (
    points.length < 3 ||
    points.length > 64 ||
    points.some((p) => ![p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
  )
    return false;
  const lines = edges(points);
  let area = 0;
  for (const [i, [a, b]] of lines.entries()) {
    area += a.x * b.y - b.x * a.y;
    if (Math.hypot(a.x - b.x, a.y - b.y) < eps) return false;
    const prev = points[(i + points.length - 1) % points.length];
    if (on(prev, a, b) || on(a, b, prev)) return false;
    for (let j = i + 2; j < lines.length; j++) {
      if (!i && j === lines.length - 1) continue;
      const [c, d] = lines[j];
      if (proper(a, b, c, d) || on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b)) return false;
    }
  }
  return Math.abs(area) > eps;
}
function outline({ hit, rect: r }) {
  const pts =
    hit?.type === 'polygon'
      ? hit.points
      : [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ];
  return pts.map((p) => ({ x: r.x + p.x * r.width, y: r.y + p.y * r.height }));
}
function ellipseOverlap(a, b) {
  const r = a.rect,
    s = b.rect;
  const cx = r.x + r.width / 2,
    cy = r.y + r.height / 2;
  const norm = (p) => ({ x: ((p.x - cx) * 2) / r.width, y: ((p.y - cy) * 2) / r.height });
  if (b.hit?.type === 'ellipse') {
    // Transform A to a unit disk, then project the origin onto B via a monotone Lagrange multiplier.
    const p = norm({ x: s.x + s.width / 2, y: s.y + s.height / 2 });
    const u = (s.width / r.width) ** 2,
      v = (s.height / r.height) ** 2;
    const f = (k) => u * (p.x / (u + k)) ** 2 + v * (p.y / (v + k)) ** 2;
    if (f(0) <= 1) return true;
    let lo = 0,
      hi = Math.hypot(p.x * Math.sqrt(u), p.y * Math.sqrt(v));
    for (let i = 0; i < 80; i++) {
      const k = (lo + hi) / 2;
      if (f(k) > 1) lo = k;
      else hi = k;
    }
    return Math.hypot((p.x * hi) / (u + hi), (p.y * hi) / (v + hi)) < 1 - eps;
  }
  if (hitContains(b, { x: cx, y: cy })) return true;
  return edges(outline(b).map(norm)).some(([p, q]) => {
    const dx = q.x - p.x,
      dy = q.y - p.y,
      t = Math.max(0, Math.min(1, -(p.x * dx + p.y * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x + dx * t, p.y + dy * t) < 1 - eps;
  });
}
export function hitConflict(a, b) {
  const r = a.rect,
    s = b.rect;
  if (
    a.disabled ||
    b.disabled ||
    Math.min(r.x + r.width, s.x + s.width) <= Math.max(r.x, s.x) + eps ||
    Math.min(r.y + r.height, s.y + s.height) <= Math.max(r.y, s.y) + eps
  )
    return false;
  if (a.hit?.type === 'ellipse') return ellipseOverlap(a, b);
  if (b.hit?.type === 'ellipse') return ellipseOverlap(b, a);
  // For simple polygons without a proper crossing, interior intersections can be
  // detected in the open horizontal slabs between consecutive vertex heights.
  const p = outline(a),
    q = outline(b),
    left = edges(p),
    right = edges(q);
  if (left.some(([a, b]) => right.some(([c, d]) => proper(a, b, c, d)))) return true;
  const ys = [...new Set([...p, ...q].map((t) => t.y))].sort((x, y) => x - y);
  const cuts = (list, y) =>
    list
      .filter(([a, b]) => a.y > y !== b.y > y)
      .map(([a, b]) => a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y))
      .sort((a, b) => a - b);
  for (let k = 1; k < ys.length; k++) {
    const y = (ys[k] + ys[k - 1]) / 2,
      l = cuts(left, y),
      m = cuts(right, y);
    for (let i = 0, j = 0; i < l.length && j < m.length; ) {
      if (Math.min(l[i + 1], m[j + 1]) - Math.max(l[i], m[j]) > eps) return true;
      if (l[i + 1] < m[j + 1]) i += 2;
      else j += 2;
    }
  }
  return false;
}
