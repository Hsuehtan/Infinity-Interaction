/** Deliberately small arithmetic language. This function is also embedded in exported players. */
export function evaluateAchievementFormula(source, x = 0, syntaxOnly = false) {
  if (typeof source !== 'string' || !source.trim() || source.length > 256) throw new Error('公式需为 1–256 个字符。');
  const tokens = []; let offset = 0;
  while (offset < source.length) {
    if (/\s/.test(source[offset])) { offset++; continue; }
    const match = /^(?:\d+(?:\.\d+)?|\.\d+|[xX()+\-*/])/.exec(source.slice(offset));
    if (!match) throw new Error('公式仅支持 X、数字、四则运算与括号。');
    tokens.push(match[0]); offset += match[0].length;
    if (tokens.length > 128) throw new Error('公式过于复杂。');
  }
  let cursor = 0, depth = 0;
  const check = value => { if (!syntaxOnly && !Number.isFinite(value)) throw new Error('公式结果不是有限数值。'); return value; };
  const factor = () => {
    if (++depth > 24) throw new Error('公式括号过深。');
    const token = tokens[cursor++]; let value;
    if (token === '+' || token === '-') value = (token === '-' ? -1 : 1) * factor();
    else if (token === '(') { value = expression(); if (tokens[cursor++] !== ')') throw new Error('公式括号不匹配。'); }
    else if (token?.toLowerCase() === 'x') value = x;
    else if (token && /^(?:\d|\.)/.test(token)) value = Number(token);
    else throw new Error('公式缺少数值或 X。');
    depth--; return check(value);
  };
  const product = () => {
    let value = factor();
    while (cursor < tokens.length) {
      const token = tokens[cursor];
      const implicit = token === '(' || token?.toLowerCase() === 'x';
      if (token !== '*' && token !== '/' && !implicit) break;
      if (!implicit) cursor++;
      const right = factor();
      if (token === '/' && right === 0 && !syntaxOnly) throw new Error('公式不能除以零。');
      value = check(token === '/' ? (syntaxOnly && right === 0 ? 0 : value / right) : value * right);
    }
    return value;
  };
  const expression = () => {
    let value = product();
    while (tokens[cursor] === '+' || tokens[cursor] === '-') {
      const token = tokens[cursor++], right = product(); value = check(token === '+' ? value + right : value - right);
    }
    return value;
  };
  const result = expression();
  if (cursor !== tokens.length) throw new Error('公式格式不正确。');
  return check(result);
}

export function achievementProgress(definition, value) {
  return Math.max(0, Math.min(1, (value - definition.min) / (definition.max - definition.min)));
}
export function initialAchievementState(system) {
  /** @type {Record<string, number>} */ const values = {};
  /** @type {Record<string, boolean>} */ const achieved = {};
  /** @type {Record<string, boolean>} */ const settled = {};
  /** @type {Array<{eventKey:string,message:string}>} */ const diagnostics = [];
  for (const definition of system?.definitions ?? []) {
    values[definition.id] = definition.initial;
    if (definition.initial >= definition.target) achieved[definition.id] = true;
  }
  return { values, achieved, settled, diagnostics };
}
/** Commit atomically. Apply the clip first, then each selected option in target order. */
export function settleAchievementEvent(system, current, effects, eventKey, evaluate = evaluateAchievementFormula) {
  const state = current ?? initialAchievementState(system);
  if (state.settled[eventKey]) return state;
  const next = { ...state, values: { ...state.values }, achieved: { ...state.achieved }, settled: { ...state.settled, [eventKey]: true } };
  try {
    for (const batch of Array.isArray(effects?.[0]) ? effects : [effects ?? []]) {
    const seen = new Set();
    for (const effect of batch) {
      if (seen.has(effect.achievementId)) throw new Error('同一事件不能重复修改同一成就。');
      seen.add(effect.achievementId);
      const definition = system?.definitions?.find(item => item.id === effect.achievementId);
      if (!definition) throw new Error('成就引用已失效。');
      const result = evaluate(effect.formula, next.values[definition.id] ?? definition.initial);
      const bounded = Math.max(definition.min, Math.min(definition.max, result));
      const value = Math.sign(bounded) * Math.round(Math.abs(bounded) * 10000) / 10000;
      next.values[definition.id] = value;
      if (value >= definition.target) next.achieved[definition.id] = true;
    }
    }
    return next;
  } catch (error) {
    return { ...state, settled: next.settled, diagnostics: [...state.diagnostics, { eventKey, message: error instanceof Error ? error.message : '成就结算失败。' }].slice(-50) };
  }
}
