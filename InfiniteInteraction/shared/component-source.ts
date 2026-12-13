import { parse, type AnyNode, type Program } from 'acorn';
import type { ComponentPackage } from './component';

// This is the compiler front-end, also used by the standalone packer. Nothing
// in a source file is evaluated. The interpreter has a separate capability table.
export const sdkMethods = [
  'line',
  'circle',
  'text',
  'rect',
  'image',
  'clear',
  'svg',
  'button',
  'hint',
  'sound',
  'submit',
  'cancel',
  'frame',
  'draft',
];
export const mathMethods = [
  'min',
  'max',
  'round',
  'abs',
  'sqrt',
  'hypot',
  'sin',
  'cos',
  'tan',
  'atan2',
  'floor',
  'ceil',
  'pow',
  'sign',
  'trunc',
];
export const reserved = ['params', 'inputs', 'review', 'readOnly', 'sdk', 'Math', 'undefined'];
const nameAllowed = (name: string) => name !== 'prototype' && !(name in Object.prototype);
const allowedTypes = new Set([
  'Program',
  'FunctionDeclaration',
  'BlockStatement',
  'VariableDeclaration',
  'VariableDeclarator',
  'Literal',
  'Identifier',
  'ReturnStatement',
  'ExpressionStatement',
  'IfStatement',
  'ForStatement',
  'WhileStatement',
  'EmptyStatement',
  'AssignmentExpression',
  'BinaryExpression',
  'LogicalExpression',
  'UnaryExpression',
  'UpdateExpression',
  'ArrayExpression',
  'ObjectExpression',
  'Property',
  'MemberExpression',
  'CallExpression',
  'ConditionalExpression',
]);
const operators = [
  '=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '++',
  '--',
  '===',
  '!==',
  '==',
  '!=',
  '<',
  '<=',
  '>',
  '>=',
  '+',
  '-',
  '*',
  '/',
  '%',
  '&&',
  '||',
  '!',
];
export function compileSource(pkg: ComponentPackage) {
  const m = pkg.manifest;
  const files = new Map(pkg.files.map((f) => [f.path, f.content]));
  const main: Program = { type: 'Program', start: 0, end: 0, sourceType: 'script', body: [] };
  const functions = new Set<string>();
  const globalNames = new Set(reserved);
  let count = 0;
  function fail(n: AnyNode, code = 'UNSUPPORTED_SYNTAX'): never {
    throw Error(
      code +
        ' ' +
        (n.loc?.source ?? m.entry) +
        ':' +
        (n.loc?.start.line ?? 1) +
        ':' +
        (n.loc?.start.column ?? 0),
    );
  }
  for (const path of [...(m.modules ?? []), m.entry]) {
    let unit: Program;
    try {
      unit = parse(files.get(path) ?? '', {
        ecmaVersion: 2020,
        locations: true,
        sourceFile: path,
        sourceType: 'script',
      });
    } catch (err) {
      const loc = (err as { loc?: { line: number; column: number } }).loc;
      throw Error('SOURCE_SYNTAX ' + path + ':' + (loc?.line ?? 1) + ':' + (loc?.column ?? 0));
    }
    for (const n of unit.body) {
      if (n.type === 'FunctionDeclaration') {
        if (functions.has(n.id.name)) fail(n, 'DUPLICATE_FUNCTION');
        functions.add(n.id.name);
      }
      main.body.push(n);
    }
  }
  if (!functions.has('update')) throw Error('MISSING_UPDATE ' + m.entry);
  function declare(scope: Set<string>, n: AnyNode) {
    if (
      n.type !== 'Identifier' ||
      !nameAllowed(n.name) ||
      reserved.includes(n.name) ||
      functions.has(n.name)
    )
      fail(n, 'INVALID_DECLARATION');
    scope.add(n.name);
  }
  function inspect(n: AnyNode, names: Set<string>, depth: number, parent?: AnyNode) {
    if (++count > 50000 || depth > 90) fail(n, 'SOURCE_LIMIT');
    if (!allowedTypes.has(n.type) || ('operator' in n && !operators.includes(n.operator))) fail(n);
    if (n.type === 'Program' || n.type === 'BlockStatement') {
      if (n.type === 'BlockStatement') names = new Set(names);
      for (const stmt of n.body)
        if (stmt.type === 'VariableDeclaration')
          for (const d of stmt.declarations) declare(names, d.id);
    }
    if (n.type === 'ForStatement' && n.init?.type === 'VariableDeclaration') {
      names = new Set(names);
      for (const d of n.init.declarations) declare(names, d.id);
    }
    if (n.type === 'FunctionDeclaration') {
      if (
        !n.id ||
        parent?.type !== 'Program' ||
        n.generator ||
        n.async ||
        reserved.includes(n.id.name) ||
        !nameAllowed(n.id.name)
      )
        fail(n);
      names = new Set(names);
      for (const a of n.params) declare(names, a);
    }
    if (n.type === 'VariableDeclaration' && n.kind !== 'const' && n.kind !== 'let') fail(n);
    if (
      n.type === 'Literal' &&
      (n.regex ||
        n.bigint ||
        (typeof n.value === 'number' && !Number.isFinite(n.value)) ||
        (typeof n.value === 'string' && n.value.length > 4096))
    )
      fail(n);
    if (
      n.type === 'Property' &&
      (n.computed || n.kind !== 'init' || n.method || n.key.type !== 'Identifier')
    )
      fail(n);
    if (n.type === 'Identifier') {
      if (!nameAllowed(n.name)) fail(n, 'UNSAFE_NAME');
      if (
        !(parent?.type === 'MemberExpression' && parent.property === n && !parent.computed) &&
        !(parent?.type === 'Property' && parent.key === n) &&
        !names.has(n.name) &&
        !functions.has(n.name)
      )
        fail(n, 'UNKNOWN_NAME');
    }
    if (n.type === 'CallExpression') {
      const c = n.callee;
      if (c.type === 'MemberExpression' && !c.computed && c.property.type === 'Identifier') {
        const name = c.object.type === 'Identifier' ? c.object.name : '';
        const methods =
          name === 'sdk' ? sdkMethods : name === 'Math' ? mathMethods : ['push', 'pop'];
        if (!methods.includes(c.property.name)) fail(n, 'UNKNOWN_API');
      } else if (c.type !== 'Identifier' || !functions.has(c.name)) fail(n, 'UNKNOWN_API');
    }
    for (const value of Object.values(n)) {
      if (Array.isArray(value)) {
        for (const child of value) {
          if (!child) fail(n);
          inspect(child, names, depth + 1, n);
        }
      } else if (value && typeof value === 'object' && 'type' in value)
        inspect(value as AnyNode, names, depth + 1, n);
    }
  }
  inspect(main, globalNames, 0);
  return main;
}

export type Heading = {
  tag: 'span' | 'strong' | 'p';
  text: string;
  style: { color?: string; fontSize?: number; fontWeight?: number };
};
export function componentView(pkg: ComponentPackage) {
  const m = pkg.manifest,
    files = new Map(pkg.files.map((f) => [f.path, f.content]));
  const style = new Map<string, Heading['style']>();
  const html: Heading[] = [];
  const invalid = (path: string): never => {
    throw Error('INVALID_VIEW ' + path);
  };
  if (m.css) {
    const css = files.get(m.css) ?? '';
    if (css.length > 2048) invalid(m.css);
    const rest = css.replace(/(span|strong|p)\s*\{([^{}]*)\}/g, (_, tag: string, body: string) => {
      const rule: Heading['style'] = {};
      for (const item of body.split(';')) {
        if (!item.trim()) continue;
        const [key, v, ...other] = item.split(':').map((s) => s.trim());
        if (other.length || !v) invalid(m.css!);
        if (key === 'color' && /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(v)) rule.color = v;
        else if (key === 'font-size' && /^(1[4-9]|2[0-4])px$/.test(v)) rule.fontSize = parseInt(v);
        else if (key === 'font-weight' && /^[4-8]00$/.test(v)) rule.fontWeight = parseInt(v);
        else invalid(m.css!);
      }
      style.set(tag, rule);
      return '';
    });
    if (rest.trim()) invalid(m.css);
  }
  if (m.html) {
    const source = files.get(m.html) ?? '';
    if (source.length > 2048) invalid(m.html);
    const rest = source.replace(
      /<(span|strong|p)>([^<>]{1,120})<\/\1>/g,
      (_, tag: Heading['tag'], text: string) => {
        html.push({ tag, text, style: style.get(tag) ?? {} });
        return '';
      },
    );
    if (rest.trim() || html.length > 4) invalid(m.html);
  }
  let svg = '';
  if (m.svg) {
    // Fixed 100 x 100 viewport. Build a fresh SVG, never load the original bytes.
    const source = files.get(m.svg) ?? '';
    if (source.length > 8192) invalid(m.svg);
    const body = source.trim().match(/^<svg viewBox="0 0 100 100">([\s\S]+)<\/svg>$/)?.[1];
    if (!body) throw Error('INVALID_VIEW ' + m.svg);
    let shapes = '';
    const rest = body.replace(
      /<(rect|circle|polygon) ([^<>]*)\/>/g,
      (_, tag: string, attrs: string) => {
        const needed =
          tag === 'rect'
            ? ['x', 'y', 'width', 'height', 'fill']
            : tag === 'circle'
              ? ['cx', 'cy', 'r', 'fill']
              : ['points', 'fill'];
        shapes += '<' + tag;
        const extra = attrs.replace(/([a-z]+)="([^"]+)"/g, (_, name: string, value: string) => {
          if (!needed.includes(name)) invalid(m.svg!);
          needed.splice(needed.indexOf(name), 1);
          const ok =
            name === 'fill'
              ? /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(value)
              : name === 'points'
                ? /^[0-9., ]{5,512}$/.test(value)
                : /^\d{1,3}(?:\.\d{1,3})?$/.test(value);
          if (!ok) invalid(m.svg!);
          shapes += ' ' + name + '="' + value + '"';
          return '';
        });
        if (extra.trim() || needed.length) invalid(m.svg!);
        shapes += '/>';
        return '';
      },
    );
    if (rest.trim() || !shapes) invalid(m.svg);
    svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' + shapes + '</svg>';
  }
  return { html, svg };
}
export function validateSource(pkg: ComponentPackage): void {
  compileSource(pkg);
  componentView(pkg);
}
