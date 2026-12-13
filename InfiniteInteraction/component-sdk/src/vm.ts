import type { AnyNode, FunctionDeclaration, Program } from 'acorn';
import { mathMethods, sdkMethods } from '../../shared/component-source';

type Value = undefined | null | string | number | boolean | Value[] | { [k: string]: Value };
type Env = { values: Map<string, Value>; parent?: Env; constants: Set<string> };
function scope(parent?: Env): Env {
  return { parent, values: new Map(), constants: new Set() };
}
function bad(code: string): never {
  throw Error(code);
}
function primitive(v: Value) {
  if (v !== null && typeof v === 'object') bad('EXPECTED_SCALAR');
  return v;
}
function field(v: Value) {
  if (typeof v !== 'string' && typeof v !== 'number') bad('EXPECTED_FIELD');
  const k = '' + v;
  if (k === 'prototype' || k in Object.prototype || k.length > 120) bad('UNSAFE_FIELD');
  return k;
}
function number(v: Value) {
  if (typeof v !== 'number' || !Number.isFinite(v)) bad('EXPECTED_NUMBER');
  return v;
}
function binary(op: string, a: Value, b: Value): Value {
  switch (op) {
    case '===':
    case '==':
      return a === b;
    case '!==':
    case '!=':
      return a !== b;
    case '+':
      return typeof a === 'string' || typeof b === 'string'
        ? String(primitive(a)) + String(primitive(b))
        : number(a) + number(b);
    case '-':
      return number(a) - number(b);
    case '*':
      return number(a) * number(b);
    case '/':
      return number(a) / number(b);
    case '%':
      return number(a) % number(b);
    case '>':
      return number(a) > number(b);
    case '<':
      return number(a) < number(b);
    case '>=':
      return number(a) >= number(b);
    case '<=':
      return number(a) <= number(b);
    default:
      bad('UNSUPPORTED_OPERATOR');
  }
}
function protect(value: Value): Value {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) protect(child);
    Object.freeze(value);
  }
  return value;
}
// Bound every retained graph and outbound tree *before* serializing. This rejects cycles,
// and prevents exponentially repeated references from becoming unbounded JSON.
function measure(v: Value, max: number) {
  let size = 0;
  function walk(value: Value, depth: number) {
    size += 8;
    if (size > max || depth > 24) bad('MEMORY_LIMIT');
    if (typeof value === 'string') size += value.length;
    if (value && typeof value === 'object') {
      for (const k in value)
        if (Object.hasOwn(value, k)) {
          size += k.length;
          walk((value as { [k: string]: Value })[k], depth + 1);
        }
    }
  }
  walk(v, 0);
  if (size > max) bad('MEMORY_LIMIT');
  return size;
}

export function machine(program: Program, initial: Record<string, Value>) {
  const globals = scope(),
    functions = new Map<string, FunctionDeclaration>();
  let fuel = 0,
    depth = 0,
    commandBytes = 0,
    location = '',
    commands: Value[][] = [];
  function locate(env: Env, k: string): Env {
    if (env.values.has(k)) return env;
    if (!env.parent) bad('UNBOUND_NAME');
    return locate(env.parent, k);
  }
  function reference(n: AnyNode, env: Env) {
    if (n.type === 'Identifier') {
      const box = locate(env, n.name);
      return {
        get: () => box.values.get(n.name),
        set: (v: Value) => {
          if (box.constants.has(n.name)) bad('READ_ONLY');
          box.values.set(n.name, v);
        },
      };
    }
    if (n.type !== 'MemberExpression') bad('EXPECTED_FIELD');
    if (
      n.object.type === 'Identifier' &&
      n.object.name === 'Math' &&
      n.property.type === 'Identifier' &&
      n.property.name === 'PI'
    ) {
      return { get: () => Math.PI, set: () => bad('READ_ONLY') };
    }
    const target = expr(n.object, env);
    const key = field(
      n.computed
        ? expr(n.property, env)
        : n.property.type === 'Identifier'
          ? n.property.name
          : undefined,
    );
    if (typeof target === 'string' && key === 'length')
      return { get: () => target.length, set: () => bad('READ_ONLY') };
    if (!target || typeof target !== 'object') bad('EXPECTED_OBJECT');
    const obj = target as { [k: string]: Value };
    return {
      get: () => (Object.hasOwn(obj, key) ? obj[key] : undefined),
      set: (v: Value) => {
        if (Object.isFrozen(obj)) bad('READ_ONLY');
        if (Array.isArray(obj) && (!/^(0|[1-9][0-9]{0,3})$/.test(key) || +key >= 2048))
          bad('ARRAY_LIMIT');
        obj[key] = v;
      },
    };
  }
  function invoke(name: string, args: Value[]): Value {
    const fn = functions.get(name);
    if (!fn || ++depth > 40) bad('CALL_LIMIT');
    const local = scope(globals);
    fn.params.forEach((p, i) => {
      if (p.type === 'Identifier') local.values.set(p.name, args[i]);
    });
    const result = run(fn.body, local);
    depth--;
    return result?.value;
  }
  function expr(n: AnyNode, env: Env): Value {
    if (--fuel < 0) bad('STEP_LIMIT');
    const v = calculate(n, env);
    if (typeof v === 'string' && v.length > 4096) bad('STRING_LIMIT');
    if (typeof v === 'number' && !Number.isFinite(v)) bad('NOT_FINITE');
    if (typeof v === 'string') fuel -= Math.floor(v.length / 24);
    return v;
  }
  function calculate(n: AnyNode, env: Env): Value {
    switch (n.type) {
      case 'Identifier':
      case 'MemberExpression':
        return reference(n, env).get();
      case 'Literal':
        return n.value as Value;
      case 'LogicalExpression': {
        const left = expr(n.left, env);
        return n.operator === '&&' ? left && expr(n.right, env) : left || expr(n.right, env);
      }
      case 'UnaryExpression': {
        const v = expr(n.argument, env);
        return n.operator === '!' ? !v : n.operator === '-' ? -number(v) : number(v);
      }
      case 'ConditionalExpression':
        return expr(n.test, env) ? expr(n.consequent, env) : expr(n.alternate, env);
      case 'BinaryExpression':
        return binary(n.operator, expr(n.left, env), expr(n.right, env));
      case 'ArrayExpression':
        return n.elements.map((v) => expr(v!, env));
      case 'ObjectExpression': {
        const obj: { [k: string]: Value } = Object.create(null);
        for (const p of n.properties) {
          if (p.type !== 'Property' || p.key.type !== 'Identifier') bad('INVALID_KEY');
          obj[field(p.key.name)] = expr(p.value, env);
        }
        return obj;
      }
      case 'AssignmentExpression': {
        const ref = reference(n.left, env);
        const v =
          n.operator === '='
            ? expr(n.right, env)
            : binary(n.operator[0], ref.get(), expr(n.right, env));
        ref.set(v);
        return v;
      }
      case 'UpdateExpression': {
        const ref = reference(n.argument, env),
          old = number(ref.get()),
          next = old + (n.operator === '++' ? 1 : -1);
        ref.set(next);
        return n.prefix ? next : old;
      }
      case 'CallExpression': {
        if (n.arguments.length > 16) bad('ARGUMENT_LIMIT');
        const c = n.callee,
          args = n.arguments.map((arg) => expr(arg, env));
        if (c.type === 'Identifier') return invoke(c.name, args);
        if (c.type !== 'MemberExpression' || c.property.type !== 'Identifier' || c.computed)
          bad('UNKNOWN_API');
        const method = c.property.name;
        if (c.object.type === 'Identifier' && c.object.name === 'sdk') {
          if (!sdkMethods.includes(method) || commands.length >= 512) bad('COMMAND_LIMIT');
          const cmd = [method, ...args];
          commandBytes += measure(cmd, 65536);
          if (commandBytes > 131072) bad('COMMAND_MEMORY_LIMIT');
          commands.push(structuredClone(cmd));
          return undefined;
        }
        if (c.object.type === 'Identifier' && c.object.name === 'Math') {
          if (!mathMethods.includes(method)) bad('UNKNOWN_MATH');
          return (Math as unknown as Record<string, (...ns: number[]) => number>)[method](
            ...args.map(number),
          );
        }
        const a = expr(c.object, env);
        if (!Array.isArray(a) || Object.isFrozen(a)) bad('READ_ONLY');
        if (method === 'push' && args.length === 1 && a.length < 2048) return a.push(args[0]);
        if (method === 'pop' && !args.length) return a.pop();
        bad('ARRAY_OPERATION');
      }
      default:
        bad('UNKNOWN_NODE');
    }
  }
  function run(n: AnyNode, env: Env): { value: Value } | undefined {
    if (--fuel < 0) bad('STEP_LIMIT');
    location = (n.loc?.source ?? 'main.js') + ':' + (n.loc?.start.line ?? 1);
    switch (n.type) {
      case 'BlockStatement': {
        const block = scope(env);
        for (const item of n.body) {
          const r = run(item, block);
          if (r) return r;
        }
        return;
      }
      case 'VariableDeclaration':
        for (const d of n.declarations) {
          if (d.id.type !== 'Identifier') bad('EXPECTED_NAME');
          env.values.set(d.id.name, d.init ? expr(d.init, env) : undefined);
          if (n.kind === 'const') env.constants.add(d.id.name);
        }
        return;
      case 'ReturnStatement':
        return { value: n.argument ? expr(n.argument, env) : undefined };
      case 'ExpressionStatement':
        expr(n.expression, env);
        return;
      case 'IfStatement':
        return expr(n.test, env)
          ? run(n.consequent, env)
          : n.alternate
            ? run(n.alternate, env)
            : undefined;
      case 'ForStatement':
      case 'WhileStatement': {
        const loop = scope(env);
        if (n.type === 'ForStatement' && n.init) {
          if (n.init.type === 'VariableDeclaration') run(n.init, loop);
          else expr(n.init, loop);
        }
        while (!n.test || expr(n.test, loop)) {
          const result = run(n.body, loop);
          if (result) return result;
          if (n.type === 'ForStatement' && n.update) expr(n.update, loop);
        }
        return;
      }
      case 'EmptyStatement':
      case 'FunctionDeclaration':
        return;
      default:
        bad('UNSUPPORTED_STATEMENT');
    }
  }
  function guarded<T>(fn: () => T) {
    try {
      fuel = 150000;
      depth = 0;
      return fn();
    } catch (err) {
      throw Error(
        (err instanceof Error && /^[A-Z_]+$/.test(err.message) ? err.message : 'VM_ERROR') +
          ' ' +
          location,
      );
    }
  }
  guarded(() => {
    for (const key of ['params', 'inputs', 'readOnly', 'review', 'undefined']) {
      globals.values.set(key, protect(initial[key]));
      globals.constants.add(key);
    }
    for (const n of program.body) if (n.type === 'FunctionDeclaration') functions.set(n.id.name, n);
    for (const n of program.body) run(n, globals);
    if (commands.length) bad('TOP_LEVEL_API');
  });
  return (event: Record<string, Value>) =>
    guarded(() => {
      commands = [];
      commandBytes = 0;
      invoke('update', [protect(event)]);
      measure([...globals.values.values()], 262144);
      measure(commands, 131072);
      if (new TextEncoder().encode(JSON.stringify(commands)).length > 32768) bad('MESSAGE_LIMIT');
      return commands;
    });
}
