// Pure reducer, also serialized into the offline player. Keep dependencies explicit.
export function activityStep(
  program,
  state,
  event,
  settle,
  temporal,
  rectAt,
  hitContains,
  groups,
  member = false,
) {
  const node = program.graph.nodes.find((n) => n.id === state.currentNodeId);
  // Include disabled, hidden and off-time clips: no second gameplay engine
  // may take over at any point in an invalid scene.
  if (!member && node && !state.activity) {
    const interactions=(node.data.timeline?.tracks??[]).flatMap(t=>t.clips).filter(c=>c.type==='button');
    const web=interactions.filter(c=>c.activity?.kind==='component').sort((a,b)=>a.startTime-b.startTime);
    const mode=node.data.gameplayMode??(web.length?'external':'native');
    if ((mode!=='external'&&mode!=='native') ||
        (mode==='external' ? web.length!==interactions.length : web.length>0) ||
        web.some((c,i)=>i&&Math.round(c.startTime*1e9)<Math.round((web[i-1].startTime+web[i-1].duration)*1e9))) {
      return {...state,status:'ended',activity:undefined,gameplayError:'SCENE_GAMEPLAY_CONFLICT'};
    }
  }
  const clips = (node?.data.timeline?.tracks ?? [])
    .filter((t) => t.type === 'interaction' && !t.hidden)
    .flatMap((t) => t.clips)
    .filter((c) => c.activity && c.enabled !== false && !c.hidden)
    .sort((a, b) => a.startTime - b.startTime);
  const visit = state.history.length;
  const current = state.activity;
  const records = state.records ?? {};
  if (current?.members) {
    if (
      event.type !== 'activity.action' ||
      event.visit !== visit ||
      event.nodeId !== node?.id ||
      event.attempt !== current.attempt ||
      typeof event.eventId !== 'string' ||
      !event.eventId ||
      event.eventId.length > 100
    )
      return state;
    const sessions = current.members;
    const index = sessions.findIndex((m) => m.clipId === event.clipId);
    if (index < 0 && event.action === 'exit') {
      const owner = clips.find((c) => c.id === event.clipId);
      if (!owner?.activity.escape) return state;
      // A permanent escape belongs to its original clip. Never submit the open drafts.
      const result = activityStep(
        program,
        { ...state, activity: sessions[0] },
        event,
        settle,
        temporal,
        rectAt,
        hitContains,
        groups,
        true,
      );
      if (result.activity)
        return {
          ...state,
          activity: { ...current, feedback: result.activity.feedback, rejected: true },
        };
      return { ...result, lastActivityExits: { [owner.id]: result.lastActivityExit } };
    }
    if (index < 0 || sessions[index].seen.includes(event.eventId)) return state;
    const members = sessions.map((m) => clips.find((c) => c.id === m.clipId));
    if (members.some((c) => !c)) return state;
    const active = sessions[index];
    const run = (base, session, action) =>
      activityStep(
        program,
        { ...base, activity: session },
        { ...event, clipId: session.clipId, action },
        settle,
        temporal,
        rectAt,
        hitContains,
        groups,
        true,
      );
    const report = (list, feedback = '', rejected = false) => ({
      ...state,
      activity: { ...list[0], members: list, review: list.some((m) => m.review), feedback, rejected },
    });
    const fail = (reason) =>
      report(
        sessions.map((m) => (m === active ? { ...m, seen: [...m.seen, event.eventId] } : m)),
        reason,
        true,
      );
    const action = event.action;
    const abort = action === 'cancel' || action === 'exit';
    if (!abort && sessions.some((m) => m.opened && (m !== active || action !== 'close')))
      return fail('请先关闭当前内容');
    if (action === 'redo') {
      if (!current.review) return state;
      return report(
        sessions.map((m) => ({
          ...m,
          attempt: m.attempt + 1,
          values: {},
          seen: [],
          invalid: {},
          undo: [],
          review: false,
          feedback: '',
          rejected: false,
          placement: undefined,
          inputEpoch: (m.inputEpoch ?? 0) + 1,
        })),
      );
    }
    if (action === 'cancel' && !current.review && members.some((c) => records[c.activity.record])) {
      return report(
        sessions.map((m, i) => {
          const original = records[members[i].activity.record];
          return {
            ...m,
            attempt: m.attempt + 1,
            values: original?.values ?? {},
            seen: [],
            invalid: {},
            undo: [],
            review: !!original,
            feedback: '',
            rejected: false,
            opened: null,
            placement: undefined,
            inputEpoch: (m.inputEpoch ?? 0) + 1,
          };
        }),
      );
    }
    if (!abort && action !== 'submit') {
      const result = run(state, active, action).activity;
      if (!result || result === active) return state;
      return report(
        sessions.map((m) => (m === active ? result : m)),
        result.feedback,
        result.rejected,
      );
    }
    if (
      abort &&
      !(action === 'cancel' ? members[index].activity.cancel : members[index].activity.escape)
    )
      return state;
    // Validate against isolated snapshots. A later rejection discards every provisional
    // record, achievement, passed flag and transition, retaining only the input drafts.
    let candidate = state,
      transition,
      last;
    const exits = [];
    let failedEffect;
    for (let i = 0; i < members.length; i++) {
      const clip = members[i],
        session = sessions[i];
      if (abort && i !== index) continue;
      const result = run(candidate, session, action);
      if (result.activity) {
        const target =
          clip.activity.targets.find(
            (t) => !t.disabled && t.kind !== 'display' && session.values[t.id] === undefined,
          ) ?? clip.activity.targets[0];
        return fail(target.name + '：' + result.activity.feedback);
      }
      if (result.history.length > visit) {
        if (transition && transition.targetSceneId !== result.currentNodeId)
          return fail('同屏操作指向不同场景，请统一去向后重试');
        transition ??= result.lastTransition;
      }
      last = result.lastActivityExit;
      exits.push([clip.id, last]);
      if (result.achievements?.diagnostics !== candidate.achievements?.diagnostics)
        failedEffect = result.achievements?.diagnostics;
      candidate = { ...candidate, records: result.records, achievements: result.achievements };
    }
    // Invalid formulas do not block story progress, but roll back the whole screen's values.
    if (failedEffect)
      candidate.achievements = {
        ...state.achievements,
        settled: candidate.achievements.settled,
        diagnostics: failedEffect,
      };
    const passed = { ...state.passed };
    for (const clip of members) passed[visit + ':' + clip.id] = true;
    const chosen = transition
      ? exits.find(([clip, id]) => 'activity:' + clip + ':' + id === transition.outputId)?.[1]
      : last;
    return {
      ...candidate,
      activity: undefined,
      passed,
      lastActivityExit: chosen,
      lastActivityExits: Object.fromEntries(exits),
      ...(transition
        ? {
            currentNodeId: transition.targetSceneId,
            history: [...state.history, transition.targetSceneId],
            timelineTime: 0,
            lastTransition: transition,
          }
        : {}),
    };
  }
  if (current?.temporal && (event.type === 'timeline.time.update' || event.type === 'temporal.input')) {
    const clip = clips.find((c) => c.id === current.clipId);
    return clip ? temporal(program, state, clip, event, settle, rectAt, hitContains) : state;
  }
  if (event.type === 'temporal.input') return state;
  let timedOut = false;
  if (current?.component && event.type === 'component.seek') {
    const c = clips.find(c=>c.id===current.clipId);
    if (!c || current.review || event.channel!==current.component.channel || event.nodeId!==node.id ||
        event.visit!==visit || !c.activity.manifest.capabilities?.includes('media.seek') ||
        !Number.isFinite(event.time)||event.time<c.startTime||event.time>=c.startTime+c.duration)return state;
    return {...state,timelineTime:event.time};
  }
  if (current?.component && event.type === 'timeline.time.update') {
    const c = clips.find((c) => c.id === current.clipId);
    if (
      !c ||
      c.activity.mode !== 'playing' ||
      !Number.isFinite(event.time) ||
      event.time <= state.timelineTime
    )
      return state;
    const end = Math.round((c.startTime + c.duration) * 1e6);
    if (Math.round(event.time * 1e6) < end) return { ...state, timelineTime: event.time };
    timedOut = true;
    state = { ...state, timelineTime: end / 1e6 };
    event = {
      type: 'activity.action',
      action: 'timeout',
      nodeId: node.id,
      visit,
      clipId: c.id,
      attempt: current.attempt,
      eventId: 'timeout:' + current.attempt,
    };
  }
  if (event.type === 'timeline.time.update') {
    if (current) return state;
    const parallel =
      !member && clips.length > 1 ? groups(node.data.timeline).filter((g) => g.clips.length > 1) : [];
    const starts = new Map(parallel.flatMap((g) => g.clips.map((c) => [c.id, g.start])));
    const next = clips.find(
      (c) =>
        (starts.get(c.id) ?? c.startTime) >= state.timelineTime &&
        (starts.get(c.id) ?? c.startTime) <= event.time &&
        !state.passed?.[visit + ':' + c.id],
    );
    if (!next) return null;
    const config = next.activity;
    if (config.version === 2 && config.kind === 'native') {
      const entering = {
        ...state,
        timelineTime: next.startTime,
        activity: {
          clipId: next.id,
          attempt: state.attemptSeed ?? 1,
          seen: [],
          undo: [],
          values: {},
          review: false,
          feedback: '',
          opened: null,
          comparison: 'current',
          temporal: {
            us: Math.round(next.startTime * 1e6),
            mode: config.mode,
            buffering: false,
            holds: [],
            serial: 0,
          },
        },
      };
      return temporal(program, entering, next, event, settle, rectAt, hitContains);
    }
    const group = parallel.find((g) => g.clips.some((c) => c.id === next.id));
    const sessionFor = (next) => {
      const config = next.activity;
      const direct = !group && config.version===1 && config.completion==='auto' &&
        config.targets.length===1 && ['select','inspect'].includes(config.targets[0].kind);
      const record = records[config.reviewOf ?? config.record];
      // A private checkpoint can retain the count but never its branch. Replay
      // the interaction in that case instead of locking an unrouteable review.
      const previous = direct || (config.manifest?.sdkMajor===2 && !config.reviewOf && !record?.exit) ? undefined : record;
      const component = config.kind === 'component';
      const channel = component ? globalThis.crypto.randomUUID() : undefined;
      const original = records[config.compareTo]?.values ?? {};
      // Resolve against this program's source at entry. Saved values remain IDs,
      // including after checkpoint restore. A frozen program keeps its own labels.
      const labels = {};
      if (config.version === 1 && config.targets.some((t) => t.source)) {
        const producers = new Map();
        for (const scene of program.graph.nodes)
          for (const track of scene.data.timeline?.tracks ?? [])
            for (const item of track.clips)
              if (item.activity?.version === 1)
                producers.set(item.activity.record, item.activity.targets);
        for (const t of config.targets) {
          if (!t.source) continue;
          const { record, field, empty } = t.source;
          const producer = producers.get(record)?.find((source) => source.id === field);
          if (producer?.kind !== 'select' && producer?.kind !== 'level') continue;
          const value = records[record]?.values[field];
          labels[t.id] = producer.options?.find((o) => o.id === value)?.label ?? empty;
        }
      }
      return {
        clipId: next.id,
        attempt: state.attemptSeed ?? 1,
        seen: [],
        undo: [],
        ...(Object.keys(labels).length ? { labels } : {}),
        values: previous?.values ?? { ...original },
        review: !!previous || !!config.reviewOf,
        ...(component ? { component: { channel, mode: config.mode, seq: 0 } } : {}),
        feedback: '',
        opened: null,
        comparison: 'current',
      };
    };
    if (!group) return { ...state, timelineTime: next.startTime, activity: sessionFor(next) };
    const sessions = group.clips.map(sessionFor);
    return {
      ...state,
      timelineTime: group.start,
      activity: { ...sessions[0], members: sessions, review: sessions.some((m) => m.review) },
    };
  }
  if (event.type !== 'activity.action') return current ? state : null;
  if (
    typeof event.eventId !== 'string' ||
    !event.eventId ||
    event.eventId.length > 100 ||
    event.visit !== visit ||
    event.nodeId !== node?.id
  )
    return state;
  const clip = clips.find((c) => c.id === event.clipId);
  if (!clip) return state;
  const a = clip.activity;
  const action = event.action;
  const exit = action === 'exit';
  if (!exit && a.version === 2 && a.kind === 'native') return state;
  if (exit && state.attemptSeed && event.attempt !== (current?.attempt ?? 0)) return state;
  if (
    !exit &&
    (!current ||
      current.clipId !== clip.id ||
      current.attempt !== event.attempt ||
      (!member && current.seen.includes(event.eventId)))
  )
    return state;
  const draft = current ?? { values: {}, seen: [] };
  let values = draft.values;
  let reviewData;
  const update = (patch) => ({
    ...state,
    activity: { ...draft, seen: [...draft.seen, event.eventId], ...patch },
  });
  const reject = (message) => update({ feedback: message, rejected: true });
  const ok = (patch) => update({ rejected: false, feedback: '', ...patch });
  const matches = (condition) => !condition || values[condition.field] === condition.equals;
  if (a.kind === 'component' && !exit && !timedOut) {
    if (!['submit', 'cancel', 'redo'].includes(action) || (a.reviewOf && action === 'redo'))
      return state;
    if (action === 'submit' && draft.review && event.value !== undefined) return reject('回看不可提交');
    if (action === 'submit' && !draft.review) {
      const v = event.value;
      if (
        !v ||
        v.channel !== draft.component.channel ||
        v.digest !== a.digest ||
        v.seq !== draft.component.seq + 1
      )
        return reject('组件版本、信道或次序失效');
      const web = a.manifest.sdkMajor === 2;
      if(web && (!a.manifest.exits?.includes(v.exit)||!a.exits.some(r=>r.id===v.exit)))return reject('请选择已声明的结果');
      if (Object.keys(v).some((k) => !(web && k==='exit') && !['channel', 'digest', 'seq', 'outputs', 'review'].includes(k)))
        return reject('未声明的提交字段');
      const bytes = (x) => {
        try {
          return new TextEncoder().encode(JSON.stringify(x)).length;
        } catch {
          return Infinity;
        }
      };
      if (bytes(v) > 32768) return reject('组件提交超过 32 KiB');
      if (Object.entries(a.manifest.resources).some(([k, r]) => r.required && !a.resources[k]))
        return reject('组件资源未就绪');
      const out = v.outputs;
      if (
        !out ||
        typeof out !== 'object' ||
        Array.isArray(out) ||
        Object.keys(out).length !== Object.keys(a.manifest.outputs).length
      )
        return reject('输出字段不匹配');
      for (const [k, s] of Object.entries(a.manifest.outputs)) {
        const x = out[k];
        if (
          !Object.hasOwn(out, k) ||
          !(s.type === 'boolean'
            ? typeof x === 'boolean'
            : s.type === 'text' ? typeof x === 'string' && [...x].length <= s.maxLength
            : s.type === 'enum'
              ? s.values.includes(x)
              : Number.isFinite(x) && x >= s.min && x <= s.max)
        )
          return reject('输出无效 ' + k);
      }
      const r = v.review,
        s = a.manifest.review;
      if (r !== undefined) {
        if (
          !s ||
          !Array.isArray(r) ||
          r.length > s.maxItems ||
          bytes(r) > 16384 ||
          !r.every((x) =>
            s.type === 'numberList'
              ? Number.isFinite(x)
              : x &&
                Object.keys(x).length === 2 &&
                [x.x, x.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
          )
        )
          return reject('回看数据无效');
        reviewData = structuredClone(r);
      }
      values = { ...out };
    }
  }
  const basic = a.version === 1;
  const interactive = basic ? a.targets.filter((t) => !t.disabled && t.kind !== 'display') : [];
  const optionalInput =
    interactive.length === 1 &&
    ['text', 'number'].includes(interactive[0].kind) &&
    !interactive[0].required;
  const auto =
    basic &&
    interactive.length > 0 &&
    (a.completion === 'auto' ||
      (!a.completion && a.targets.every((t) => ['inspect', 'step'].includes(t.kind))));
  const targets = (a.targets ?? []).filter((t) => !t.disabled && matches(t.when));
  const original = records[a.compareTo]?.values ?? {};
  const old = records[a.record];
  // Both explicit submission and automatic completion use the same constraints and route.
  const completionIssue = (values, targets, invalid, partial = false) => {
    if (invalid && Object.keys(invalid).length)
      return targets.find((t) => invalid[t.id])?.errorHint || '请先修正输入错误';
    const visibleActions = basic ? targets.filter((t) => t.kind !== 'display') : targets;
    const allVisible = basic && !a.minimumMode && a.minimum === interactive.length;
    const minimum =
      basic && (!interactive.length || optionalInput)
        ? 0
        : allVisible
          ? visibleActions.length
          : (a.minimum ?? (auto ? 1 : 0));
    const count = visibleActions.filter((t) => values[t.id] !== undefined && values[t.id] !== '').length;
    if (count < minimum) {
      const missing = targets.filter((t) => values[t.id] === undefined || values[t.id] === '');
      return partial
        ? false
        : missing.find((t) => t.required && t.errorHint)?.errorHint ||
            missing.find((t) => t.errorHint)?.errorHint ||
            '还需完成 ' + (minimum - count) + ' 处操作';
    }
    for (const t of targets) {
      const value = values[t.id];
      if (t.required && (value === undefined || value === ''))
        return partial ? false : t.errorHint || '请完成' + t.name;
      if (
        basic &&
        !t.required &&
        ['text', 'number'].includes(t.kind) &&
        (value === undefined || value === '')
      )
        continue;
      // An optional drop quota applies once the player starts placing items.
      // Explicit requirements and accepted values retain their gates.
      if (basic && interactive.length > 1 && t.kind === 'place' && value === undefined && !t.accept)
        continue;
      if (t.kind === 'place' && (value ?? 0) < (t.requiredCount ?? 0))
        return partial
          ? false
          : t.errorHint || '还需放置' + t.name + ' ' + (t.requiredCount - (value ?? 0)) + ' 次';
      if (
        t.accept &&
        !t.accept.some((v) =>
          typeof value === 'number' ? Number(v) === value : v === String(value ?? '').trim(),
        )
      )
        return t.errorHint || '请核对' + t.name;
      if (
        t.kind === 'text' &&
        value !== undefined &&
        (!value.trim() || t.forbidden?.includes(value.trim()))
      )
        return t.errorHint || '请检查' + t.name + '，不可为空或与原件同名';
    }
    if (a.sequence && JSON.stringify(values.$order) !== JSON.stringify(a.sequence))
      return partial
        ? false
        : targets.find((t) => t.id === a.sequence[values.$order?.length ?? 0])?.errorHint ||
            '顺序不正确，请撤销后重新排列';
    if (
      a.compareTo &&
      (!records[a.compareTo] ||
        a.targets.filter((t) => t.kind === 'color' && values[t.id] !== original[t.id]).length !== 1)
    )
      return '请只改变一处颜色';
  };
  function changedOrComplete(patch) {
    const next = ok(patch);
    if (member || !auto || next.activity.opened || draft.review) return next;
    const values = next.activity.values;
    if (optionalInput && values[interactive[0].id] === undefined) return next;
    const active = a.targets.filter(
      (t) => !t.disabled && (!t.when || values[t.when.field] === t.when.equals),
    );
    const message = completionIssue(values, active, next.activity.invalid, true);
    // Incomplete collections wait quietly. Malformed answers need actionable feedback.
    if (message === false) return next;
    if (message) return { ...next, activity: { ...next.activity, feedback: message, rejected: true } };
    const completed = commit(next, values);
    if (!completed.activity && patch.feedback && (action === 'open' || action === 'order')) {
      return { ...completed, timedCue: { text: patch.feedback } };
    }
    return completed;
  }
  const commit = (base, values) => {
    const route = timedOut
      ? a.timeout
      : exit
        ? a.escape
        : action === 'cancel'
          ? a.cancel
          : a.manifest?.sdkMajor===2
            ? a.exits.find(r=>r.id===(draft.review ? (a.reviewOf&&a.exits.length===1?a.exits[0].id:records[a.reviewOf??a.record]?.exit) : event.value?.exit))
            : a.exits.find((r) => !r.when || values[r.when.field] === r.when.equals);
    if (!route) return exit ? state : reject('暂时无法离开，请重试');
    const outputId = 'activity:' + clip.id + ':' + route.id;
    const edge = program.graph.edges.find((e) => e.source === node.id && e.sourceHandle === outputId);
    if (!route.resume && !program.graph.nodes.some((n) => n.id === edge?.target))
      return current
        ? {
            ...base,
            activity: {
              ...base.activity,
              opened: null,
              rejected: true,
              feedback: '出口未连接，请重试或退出',
            },
          }
        : state;
    let next = {
      ...base,
      activity: undefined,
      passed: { ...state.passed, [visit + ':' + clip.id]: true },
      lastActivityExit: route.id,
      lastActivityExits: undefined,
    };
    if (!timedOut && !exit && action !== 'cancel' && !draft.review) {
      next.records = {
        ...records,
        [a.record]: {
          ...(a.manifest?.sdkMajor===2 ? {exit:route.id} : {}),
          ...(reviewData !== undefined ? { reviewData, digest: a.digest } : {}),
          values: { ...values },
          count: (old?.count ?? 0) + 1,
        },
      };
      const effects = [a.kind==='component' && a.effectExit && a.effectExit!==route.id ? [] : a.effects ?? [], ...(a.version===1 ? targets.map(t =>
        t.kind==='select' ? t.options.find(o=>!o.disabled && o.id===values[t.id])?.effects??[] : []) : [])];
      if (effects.some(batch=>batch.length) && !state.practice)
        next.achievements = settle(
          program.achievementSystem,
          state.achievements,
          effects,
          a.milestone ? 'milestone:' + a.milestone : 'activity:' + visit + ':' + clip.id,
        );
    }
    if (!route.resume)
      next = {
        ...next,
        currentNodeId: edge.target,
        history: [...state.history, edge.target],
        timelineTime: 0,
        lastTransition: { sourceSceneId: node.id, outputId, targetSceneId: edge.target },
      };
    return next;
  };

  if (basic && draft.opened && !exit && !['close', 'cancel'].includes(action))
    return reject('请先关闭当前内容');
  if (timedOut || exit || action === 'submit' || action === 'cancel') {
    if (!member && action === 'cancel' && old && !draft.review && !(auto && a.targets.length===1 && ['select','inspect'].includes(a.targets[0].kind)))
      return ok({
        review: true,
        invalid: {},
        values: old.values,
        opened: null,
        undo: [],
        ...(draft.component
          ? { component: { ...draft.component, channel: globalThis.crypto.randomUUID(), seq: 0 } }
          : {}),
        attempt: draft.attempt + 1,
        seen: [],
      });
    if (action === 'submit' && !draft.review) {
      const message = completionIssue(values, targets, draft.invalid);
      if (message) return reject(message);
    }
    return commit(state, values);
  }
  if (action === 'redo' && old && draft.review)
    return ok({
      review: false,
      ...(draft.component
        ? { component: { ...draft.component, channel: globalThis.crypto.randomUUID(), seq: 0 } }
        : {}),
      attempt: draft.attempt + 1,
      seen: [],
      values: { ...original },
      undo: [],
      opened: null,
    });
  if (action === 'close')
    return draft.opened ? changedOrComplete({ opened: null }) : reject('当前没有打开的内容');
  if (action === 'compare')
    return a.compareTo &&
      (['original', 'current', 'both'].includes(event.value) ||
        (Number.isFinite(event.value) && event.value >= 0 && event.value <= 100))
      ? ok({ comparison: event.value })
      : reject('不支持的对照方式');
  if (draft.review) return reject('回看时请先选择重做');
  if (action === 'undo')
    return draft.undo.length
      ? ok({
          placement: undefined,
          inputEpoch: (draft.inputEpoch ?? 0) + 1,
          invalid: {},
          values: draft.undo.at(-1),
          undo: draft.undo.slice(0, -1),
          opened: null,
        })
      : reject('没有可撤销的操作');
  if (action === 'reset')
    return ok({
      placement: undefined,
      inputEpoch: (draft.inputEpoch ?? 0) + 1,
      values: { ...original },
      invalid: {},
      undo: [],
      opened: null,
      comparison: 'current',
    });
  const target = targets.find((t) => t.id === event.targetId);
  if (!target) return reject('目标尚不可用');
  const id = target.id;
  const value = event.value;
  const changed = { ...values };
  const invalid = { ...draft.invalid };
  delete invalid[id];
  const badInput = (message) =>
    update({
      invalid: { ...invalid, [id]: target.errorHint || message },
      rejected: true,
      feedback: target.errorHint || target.name + ' · ' + message,
    });
  const point =
    value &&
    typeof value === 'object' &&
    [value.x, value.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
  if (['open', 'order'].includes(action) && (basic || target.hit)) {
    for (const supplied of [event.point, value])
      if (supplied != null && !hitContains({...target,rect:rectAt(target,state.timelineTime-clip.startTime)}, supplied)) return reject('未点中目标');
  }
  const showDetail = ['open', 'order'].includes(action) &&
      (target.detail ?? !!(target.assetId || (action === 'open' && target.feedback)));
  if (action === 'open' && target.kind === 'inspect') {
    if (values[id] === true)
      return changedOrComplete({ opened: showDetail ? id : null, feedback: target.feedback });
    changed[id] = true;
  } else if (
    basic &&
    action === 'set' &&
    ['text', 'number'].includes(target.kind) &&
    typeof value === 'string' &&
    value.trim() === ''
  ) {
    delete changed[id];
  } else if (action === 'set' && target.kind === 'text') {
    if (
      typeof value !== 'string' ||
      [...value].length > (target.maxLength ?? 120) ||
      /[\x00-\x1f]/.test(value)
    )
      return badInput('请输入不超过 ' + (target.maxLength ?? 120) + ' 个字符的单行文字');
    changed[id] = value;
  } else if (action === 'set' && target.kind === 'number') {
    if (!Number.isFinite(value) || value < (target.min ?? -1e9) || value > (target.max ?? 1e9))
      return badInput('数值超出范围，请重新填写');
    changed[id] = value;
  } else if (
    action === 'set' &&
    ['select', 'color', 'level'].includes(target.kind) &&
    target.options.some((o) => !o.disabled && o.id === value)
  ) {
    if (basic && event.point !== undefined) {
      const option = target.options.find((o) => o.id === value);
      if (target.layout === 'text' || !option.rect || !hitContains({...option,rect:rectAt(option,state.timelineTime-clip.startTime)}, event.point))
        return reject('未点中选项');
    }
    if (a.compareTo && target.kind === 'color')
      for (const t of a.targets) if (t.kind === 'color') changed[t.id] = original[t.id];
    changed[id] = value;
  } else if (action === 'mark' && target.kind === 'mark' && point) {
    // Marks store target-relative coordinates, unlike scene-relative click events.
    if (basic && !hitContains({ ...target, rect: { x: 0, y: 0, width: 1, height: 1 } }, value))
      return reject('未点中目标');
    changed[id] = { x: value.x, y: value.y };
  } else if (action === 'place' && target.kind === 'place' && point) {
    const r = target.drop;
    if (value.x < r.x || value.x > r.x + r.width || value.y < r.y || value.y > r.y + r.height)
      return reject(target.errorHint || '请放到标记区域内');
    if ((values[id] ?? 0) >= target.max) return reject('已完成放置');
    changed[id] = (values[id] ?? 0) + 1;
  } else if (action === 'order' && target.kind === 'step') {
    const order = values.$order ?? [];
    if (a.sequence?.[order.length] !== id) {
      if (basic && showDetail && values[id] === true)
        return ok({ opened: id, feedback: target.feedback });
      return reject(
        targets.find((t) => t.id === a.sequence?.[order.length])?.errorHint ||
          target.errorHint ||
          '顺序不对，请换一个对象',
      );
    }
    changed.$order = [...order, id];
    changed[id] = true;
  } else return reject('操作与目标不匹配');
  // A changed dependency invalidates hidden answers, including nested guards.
  for (let i = 0; i < a.targets.length; i++) {
    let removed = false;
    for (const t of a.targets)
      if (t.when && changed[t.when.field] !== t.when.equals) {
        delete invalid[t.id];
        if (t.id in changed) {
          delete changed[t.id];
          removed = true;
        }
      }
    if (!removed) break;
  }
  return changedOrComplete({
    invalid,
    placement: action === 'place' ? id : undefined,
    values: changed,
    undo: [...draft.undo, values].slice(-100),
    opened: showDetail ? id : null,
    feedback: target.feedback,
  });
}
