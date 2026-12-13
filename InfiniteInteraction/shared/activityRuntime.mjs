// Pure reducer, also serialized into the offline player. Keep dependencies explicit.
export function activityStep(program, state, event, settle, temporal, rectAt) {
  const node = program.graph.nodes.find((n) => n.id === state.currentNodeId);
  const clips = (node?.data.timeline?.tracks ?? [])
    .filter((t) => t.type === 'interaction' && !t.hidden)
    .flatMap((t) => t.clips)
    .filter((c) => c.activity && c.enabled !== false && !c.hidden)
    .sort((a, b) => a.startTime - b.startTime);
  const visit = state.history.length;
  const current = state.activity;
  const records = state.records ?? {};
  if (current?.temporal && (event.type === 'timeline.time.update' || event.type === 'temporal.input')) {
    const clip=clips.find(c=>c.id===current.clipId);
    return clip ? temporal(program,state,clip,event,settle,rectAt) : state;
  }
  if (event.type === 'temporal.input') return state;
  let timedOut = false;
  if(current?.component && event.type==='timeline.time.update'){
    const c=clips.find(c=>c.id===current.clipId);
    if(!c||c.activity.mode!=='playing'||!Number.isFinite(event.time)||event.time<=state.timelineTime)return state;
    const end=Math.round((c.startTime+c.duration)*1e6);
    if(Math.round(event.time*1e6)<end)return {...state,timelineTime:event.time};
    timedOut=true;
    state={...state,timelineTime:end/1e6};
    event={type:'activity.action',action:'timeout',nodeId:node.id,visit,clipId:c.id,attempt:current.attempt,eventId:'timeout:'+current.attempt};
  }
  if (event.type === 'timeline.time.update') {
    if (current) return state;
    const next = clips.find(
      (c) =>
        c.startTime >= state.timelineTime && c.startTime <= event.time && !state.passed?.[visit + ':' + c.id],
    );
    if (!next) return null;
    const config = next.activity;
    if(config.version===2 && config.kind==='native'){
      const entering={
        ...state,timelineTime:next.startTime,
        activity:{
          clipId:next.id,attempt:state.attemptSeed??1,seen:[],undo:[],values:{},review:false,
          feedback:'',opened:null,comparison:'current',
          temporal:{us:Math.round(next.startTime*1e6),mode:config.mode,buffering:false,holds:[],serial:0},
        }
      };
      return temporal(program,entering,next,event,settle,rectAt);
    }
    const previous = records[config.reviewOf??config.record];
    const component=config.kind==='component';
    const channel=component?globalThis.crypto.randomUUID():undefined;
    const original = records[config.compareTo]?.values ?? {};
    return {
      ...state,
      timelineTime: next.startTime,
      activity: {
        clipId: next.id,
        attempt: state.attemptSeed ?? 1,
        seen: [],
        undo: [],
        values: previous?.values ?? { ...original },
        review: !!previous||!!config.reviewOf,
        ...(component?{component:{channel,mode:config.mode,seq:0}}:{}),
        feedback: '',
        opened: null,
        comparison: 'current',
      },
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
  if(!exit && a.version===2 && a.kind==='native') return state;
  if(exit && state.attemptSeed && event.attempt !== (current?.attempt ?? 0)) return state;
  if (
    !exit &&
    (!current ||
      current.clipId !== clip.id ||
      current.attempt !== event.attempt ||
      current.seen.includes(event.eventId))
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
  if(a.kind==='component'&&!exit&&!timedOut){
    if(!['submit','cancel','redo'].includes(action)||a.reviewOf&&action==='redo')return state;
    if(action==='submit'&&draft.review&&event.value!==undefined)return reject('回看不可提交');
    if(action==='submit'&&!draft.review){
      const v=event.value;
      if(!v||v.channel!==draft.component.channel||v.digest!==a.digest||v.seq!==draft.component.seq+1)return reject('组件版本、信道或次序失效');
      if(Object.keys(v).some(k=>!['channel','digest','seq','outputs','review'].includes(k)))return reject('未声明的提交字段');
      const bytes=x=>{try{return new TextEncoder().encode(JSON.stringify(x)).length}catch{return Infinity}};
      if(bytes(v)>32768)return reject('组件提交超过 32 KiB');
      if(Object.entries(a.manifest.resources).some(([k,r])=>r.required&&!a.resources[k]))return reject('组件资源未就绪');
      const out=v.outputs;
      if(!out||typeof out!=='object'||Array.isArray(out)||Object.keys(out).length!==Object.keys(a.manifest.outputs).length)return reject('输出字段不匹配');
      for(const [k,s] of Object.entries(a.manifest.outputs)){
        const x=out[k];
        if(!Object.hasOwn(out,k)||!(s.type==='boolean'?typeof x==='boolean':s.type==='enum'?s.values.includes(x):Number.isFinite(x)&&x>=s.min&&x<=s.max))return reject('输出无效 '+k);
      }
      const r=v.review,s=a.manifest.review;
      if(r!==undefined){
        if(!s||!Array.isArray(r)||r.length>s.maxItems||bytes(r)>16384||!r.every(x=>s.type==='numberList'?Number.isFinite(x):x&&Object.keys(x).length===2&&[x.x,x.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)))return reject('回看数据无效');
        reviewData=structuredClone(r);
      }
      values={...out};
    }
  }
  const targets = (a.targets??[]).filter((t) => matches(t.when));
  const original = records[a.compareTo]?.values ?? {};
  const old = records[a.record];
  if (action === 'submit' && draft.invalid && Object.keys(draft.invalid).length)
    return reject('请先修正输入错误');
  if (timedOut || exit || action === 'submit' || action === 'cancel') {
    if (action === 'cancel' && old && !draft.review)
      return ok({
        review: true,
        invalid: {},
        values: old.values,
        opened: null,
        undo: [],
        ...(draft.component?{component:{...draft.component,channel:globalThis.crypto.randomUUID(),seq:0}}:{}),
      attempt: draft.attempt + 1,
        seen: [],
      });
    if (action === 'submit' && !draft.review) {
      const count = targets.filter((t) => values[t.id] !== undefined && values[t.id] !== '').length;
      if (count < (a.minimum ?? 0)) return reject('还需完成 ' + (a.minimum - count) + ' 处操作');
      for (const t of targets) {
        const value = values[t.id];
        if (t.required && (value === undefined || value === '')) return reject('请完成' + t.name);
        if (t.accept && !t.accept.includes(String(value ?? '').trim())) return reject('请核对' + t.name);
        if (
          t.kind === 'text' &&
          value !== undefined &&
          (!value.trim() || t.forbidden?.includes(value.trim()))
        )
          return reject('请检查' + t.name + '，不可为空或与原件同名');
      }
      if (a.sequence && JSON.stringify(values.$order) !== JSON.stringify(a.sequence))
        return reject('顺序不正确，请撤销后重新排列');
      if (
        a.compareTo &&
        (!records[a.compareTo] ||
          a.targets.filter((t) => t.kind === 'color' && values[t.id] !== original[t.id]).length !== 1)
      )
        return reject('请只改变一处颜色');
    }
    const route = timedOut?a.timeout:exit ? a.escape : action === 'cancel' ? a.cancel : a.exits.find((r) => matches(r.when));
    if (!route) return exit ? state : reject('暂时无法离开，请重试');
    const outputId = 'activity:' + clip.id + ':' + route.id;
    const edge = program.graph.edges.find((e) => e.source === node.id && e.sourceHandle === outputId);
    if (!route.resume && !program.graph.nodes.some((n) => n.id === edge?.target))
      return current ? reject('出口未连接，请重试或退出') : state;
    let next = {
      ...state,
      activity: undefined,
      passed: { ...state.passed, [visit + ':' + clip.id]: true },
      lastActivityExit: route.id,
    };
    if (action === 'submit' && !draft.review) {
      next.records = { ...records, [a.record]: { ...(reviewData!==undefined?{reviewData,digest:a.digest}:{}),values: { ...values }, count: (old?.count ?? 0) + 1 } };
      if (a.effects?.length && !state.practice)
        next.achievements = settle(
          program.achievementSystem,
          state.achievements,
          a.effects,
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
  }
  if (action === 'redo' && old && draft.review)
    return ok({
      review: false,
      ...(draft.component?{component:{...draft.component,channel:globalThis.crypto.randomUUID(),seq:0}}:{}),
      attempt: draft.attempt + 1,
      seen: [],
      values: { ...original },
      undo: [],
      opened: null,
    });
  if (action === 'close') return draft.opened ? ok({ opened: null }) : reject('当前没有打开的内容');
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
      invalid: { ...invalid, [id]: message },
      rejected: true,
      feedback: target.name + ' · ' + message,
    });
  const point =
    value &&
    typeof value === 'object' &&
    [value.x, value.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
  if (action === 'open' && target.kind === 'inspect') {
    if (values[id] === true) return ok({ opened: id, feedback: target.feedback });
    changed[id] = true;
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
    target.options.some((o) => o.id === value)
  ) {
    if (a.compareTo && target.kind === 'color')
      for (const t of a.targets) if (t.kind === 'color') changed[t.id] = original[t.id];
    changed[id] = value;
  } else if (action === 'mark' && target.kind === 'mark' && point) changed[id] = { x: value.x, y: value.y };
  else if (action === 'place' && target.kind === 'place' && point) {
    const r = target.drop;
    if (value.x < r.x || value.x > r.x + r.width || value.y < r.y || value.y > r.y + r.height)
      return reject('请放到标记区域内');
    if ((values[id] ?? 0) >= target.max) return reject('已完成放置');
    changed[id] = (values[id] ?? 0) + 1;
  } else if (action === 'order' && target.kind === 'step') {
    const order = values.$order ?? [];
    if (a.sequence?.[order.length] !== id) return reject('顺序不对，请换一个对象');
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
  return ok({
    invalid,
    placement: action === 'place' ? id : undefined,
    values: changed,
    undo: [...draft.undo, values].slice(-100),
    opened: action === 'open' ? id : null,
    feedback: target.feedback,
  });
}
