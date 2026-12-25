// This module is also serialized into frozen offline players. Inject helpers explicitly.
export function targetRect(target, relativeSec) {
  if (target.keyframes?.length) {
    const r = {...target.rect};
    for(const prop of ['x','y','width','height','opacity','rotation']){
      const points=target.keyframes.filter(k=>k.property===prop).sort((x,y)=>x.time-y.time);
      if(!points.length)continue;
      const next=points.findIndex(k=>k.time>relativeSec);
      const left=next<=0?(next===0?points[0]:points.at(-1)):points[next-1];
      const right=points[next];
      r[prop]=next<=0||left.interpolation==='hold'?left.value:left.value+(right.value-left.value)*(relativeSec-left.time)/(right.time-left.time);
    }
    if(!target.frames?.length)return r;
    target={...target,rect:r};
  }
  const keys = target.frames;
  if (!keys?.length) return target.rect;
  const right = keys.findIndex((k) => relativeSec <= k.time);
  if (right === -1) return keys.at(-1).rect;
  if (right === 0) return keys[0].rect;
  const a = keys[right - 1],
    b = keys[right];
  const weight = (relativeSec - a.time) / (b.time - a.time);
  const lerp = (k) => a.rect[k] + (b.rect[k] - a.rect[k]) * weight;
  return { x: lerp('x'), y: lerp('y'), width: lerp('width'), height: lerp('height') };
}

export function temporalStep(program, state, clip, event, settle, rectAt, hitContains) {
  const a = clip.activity,
    draft = state.activity,
    visit = state.history.length;
  const input = event.type === 'temporal.input';
  if (!Number.isFinite(event.time) || event.time < 0 || event.time > 1e6) return state;
  if (
    input &&
    (event.nodeId !== state.currentNodeId ||
      event.clipId !== clip.id ||
      event.visit !== visit ||
      event.attempt !== draft.attempt ||
      typeof event.eventId !== 'string' ||
      !event.eventId ||
      event.eventId.length > 100 ||
      draft.seen.includes(event.eventId))
  )
    return state;
  if (!input && (event.type !== 'timeline.time.update' || a.mode === 'paused')) return state;
  const batch = input ? (event.inputs ?? [event]) : [];
  if (!Array.isArray(batch) || batch.length > 64 || batch.some((e) => !e || typeof e.action !== 'string'))
    return state;
  const us = (s) => Math.round(s * 1e6);
  const start = us(clip.startTime),
    end = start + us(clip.duration);
  const temp = { ...draft.temporal, holds: draft.temporal.holds.map((h) => ({ ...h })) };
  const now = temp.buffering ? temp.us : us(event.time);
  if (now < temp.us) return state;
  const values = { ...draft.values };
  const find = (id) => a.targets.find((t) => t.id === id);
  const opens = (t) => start + us(t.window?.[0] ?? 0),
    closes = (t) => start + us(t.window?.[1] ?? clip.duration);
  const active = (t, at) => !t.disabled && opens(t) <= at && at < closes(t);
  const contains = (t, p, at) => {
    const r = rectAt(t, (at - start) / 1e6);
    if (t.hit) return hitContains({ ...t, rect: r }, p);
    return p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
  };
  const resolve = (p, at) =>
    a.targets
      .filter((t) => active(t, at) && contains(t, p, at))
      .sort((x, y) => (y.priority ?? 0) - (x.priority ?? 0))[0];
  let feedback = draft.feedback,
    rejected = !!draft.rejected;
  const note = (message, id, bad = true) => {
    feedback = message;
    temp.feedbackId = id;
    rejected = bad;
  };
  const save = () => ({
    ...state,
    timelineTime: a.mode === 'paused' ? clip.startTime : temp.us / 1e6,
    activity: {
      ...draft,
      values,
      temporal: temp,
      feedback,
      rejected,
      seen: input && event.action !== 'tick' ? [...draft.seen.slice(-255), event.eventId] : draft.seen,
    },
  });
  const finish = (outcome, at) => {
    const route =
      outcome === 'exit'
        ? a.escape
        : outcome === 'timeout'
          ? a.timeout
          : a.exits.find((r) => !r.when || values[r.when.field] === true);
    if (!route) return state;
    const outputId = 'activity:' + clip.id + ':' + route.id;
    const edge = program.graph.edges.find(
      (e) => e.source === state.currentNodeId && e.sourceHandle === outputId,
    );
    if (!route.resume && !program.graph.nodes.some((n) => n.id === edge?.target)) {
      temp.holds = [];
      note('出口未连接，请退出并检查连线');
      return save();
    }
    const next = {
      ...state,
      activity: undefined,
      passed: { ...state.passed, [visit + ':' + clip.id]: true },
      lastActivityExit: route.id,lastActivityExits:undefined,
      timelineTime: a.mode === 'paused' ? clip.startTime : at / 1e6,
    };
    // The activity layer unmounts at settlement. Keep this one-shot cue on
    // the runtime, independent of the destination and outside saved checkpoints.
    const last = outcome === 'success' && temp.lastId && find(temp.lastId);
    if (last && (last.feedback || last.assetId)) {
      next.timedCue = { text: last.feedback, assetId: last.assetId };
    }
    if (outcome !== 'exit') {
      next.records = {
        ...state.records,
        [a.record]: { values, count: (state.records?.[a.record]?.count ?? 0) + 1 },
      };
      const effects = outcome === 'timeout' ? [clip.achievementActions?.timeout??[]] :
        [a.effects??[], ...a.targets.map(t=>values[t.id]===true ? t.effects??[] : [])];
      if (effects.some(batch=>batch.length) && !state.practice)
        next.achievements = settle(
          program.achievementSystem,
          state.achievements,
          effects,
          outcome === 'success' && a.milestone
            ? 'milestone:' + a.milestone
            : 'activity:' + visit + ':' + clip.id,
        );
    }
    if (!route.resume) {
      next.currentNodeId = edge.target;
      next.timelineTime = 0;
      next.history = [...state.history, edge.target];
      next.lastTransition = { sourceSceneId: state.currentNodeId, outputId, targetSceneId: edge.target };
    }
    return next;
  };
  const remove = (h) => {
    temp.holds = temp.holds.filter((item) => item !== h);
  };
  const due = (h) => h.start + us(find(h.id).holdSec);
  const pointer = (e) => String(e.pointer ?? 'main').slice(0, 100);
  // Process crossed keyframes and deadlines in order, independent of render frequency.
  const times = new Set([now]);
  for (const h of temp.holds) {
    const target = find(h.id);
    times.add(due(h));
    times.add(closes(target));
    if (target.trigger === 'release') times.add(h.start + us(target.releaseBeforeSec));
    for (const key of target.frames ?? []) times.add(start + us(key.time));
  }
  if (end <= now) times.add(end);
  for (const at of [...times].filter((t) => t >= temp.us && t <= now).sort((x, y) => x - y)) {
    const inputs = at === now ? batch : [];
    if (inputs.some((e) => e.action === 'exit') && a.escape) return finish('exit', at);
    const interrupted = inputs.some((e) => e.action === 'interrupt');
    const buffering = inputs.some((e) => e.action === 'buffer');
    const cancelled = new Set(inputs.filter((e) => e.action === 'cancel').map(pointer));
    const previous = temp.us;
    temp.us = at;
    for (const h of [...temp.holds]) {
      const t = find(h.id);
      const moved = inputs.find(
        (e) =>
          ['move', 'up'].includes(e.action) &&
          pointer(e) === h.pointer &&
          Number.isFinite(e.x) &&
          Number.isFinite(e.y),
      );
      if (moved) {
        h.x = moved.x;
        h.y = moved.y;
      }
      let reason;
      if (interrupted || cancelled.has(h.pointer)) reason = '操作中断，请重新按住';
      else if (!active(t, at)) reason = '已错过操作时机';
      else if (h.x !== undefined && !contains(t, h, at)) reason = '已移出，请重新按住';
      else if (t.trigger === 'release' && at >= h.start + us(t.releaseBeforeSec)) reason = '松开太迟，请重试';
      if (reason) {
        remove(h);
        note(reason, h.id);
      }
    }
    if (at >= end) return finish('timeout', end);
    if (buffering) temp.buffering = true;
    if (temp.buffering) {
      for (const h of [...temp.holds])
        if (inputs.some((e) => ['up', 'alternative'].includes(e.action) && pointer(e) === h.pointer)) {
          remove(h);
          note('缓冲时已松开，请重试', h.id);
        }
      if (inputs.some((e) => e.action === 'resume')) temp.buffering = false;
      continue;
    }
    if (interrupted) continue;
    const hits = new Set();
    for (const e of inputs) {
      const p = pointer(e);
      if (e.repeat || cancelled.has(p)) continue;
      const captured = temp.holds.find((h) => h.pointer === p);
      if (e.action === 'up' || (captured && e.action === 'alternative')) {
        if (
          captured &&
          e.action === 'alternative' &&
          (e.x !== undefined || e.y !== undefined) &&
          resolve(e, at)?.id !== captured.id
        )
          continue;
        if (!captured) continue;
        remove(captured);
        if (due(captured) <= at) hits.add(captured.id);
        else note('松开太早，请重新按住', captured.id);
        continue;
      }
      if (captured || !['down', 'alternative', 'tap'].includes(e.action)) continue;
      const coords = e.x !== undefined || e.y !== undefined;
      const t = coords ? resolve(e, at) : find(e.targetId);
      if (!t || !active(t, at)) {
        if (!coords || !find(e.targetId)?.hit) note('目标当前不可用', e.targetId);
        continue;
      }
      if (temp.holds.some((h) => h.id === t.id)) continue;
      if (t.action === 'tap') {
        if (t.key && e.key !== t.key) continue;
        if ((t.clickCount??1)>1) {
          const count=(temp.clicks?.[t.id]??0)+1;
          temp.clicks={...temp.clicks,[t.id]:count};
          if(count<t.clickCount)continue;
        }
        hits.add(t.id);
      }
      else if (e.action === 'tap') note('请持续按住', t.id);
      else {
        temp.holds.push({ pointer: p, id: t.id, start: at, ...(coords ? { x: e.x, y: e.y } : {}) });
        note('保持按住', t.id, false);
      }
    }
    for (const h of [...temp.holds])
      if (due(h) <= at) {
        if (find(h.id).trigger === 'threshold') {
          remove(h);
          hits.add(h.id);
        } else if (previous < due(h)) note('现在松开', h.id, false);
      }
    if (!hits.size) continue;
    const c = a.completion;
    for (const t of a.targets)
      if (hits.has(t.id)) {
        const next = c.sequence?.find((id) => !values[id]);
        if (next && t.id !== next && !values[t.id]) {
          note(find(next).errorHint || t.errorHint || '请先完成「' + find(next).name + '」', t.id);
          continue;
        }
        values[t.id] = true;
        temp.serial++;
        temp.lastId = t.id;
        note(t.feedback || '已完成 ' + t.name, t.id, false);
        // A first-hit choice settles one option even when a single input batch
        // includes two pointers. All-of and sequence windows still collect hits.
        if (c.any) break;
      }
    if (
      c.any ||
      c.allOf?.every((id) => values[id]) ||
      c.sequence?.every((id) => values[id]) ||
      Object.keys(values).length >= c.count
    )
      return finish('success', at);
  }
  return save();
}
