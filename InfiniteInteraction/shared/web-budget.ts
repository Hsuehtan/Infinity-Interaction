import { parse, type Node } from 'acorn';

// Cooperative CPU limits for the author scripts. Static code only (CSP denies
// eval, new Function and scripts without the per-document nonce).
export function budgetScript(source: string) {
  const tree = parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const changes = new Map<number, string[]>();
  const insert = (offset: number, code: string) => {
    changes.set(offset, [...(changes.get(offset) ?? []), code]);
  };
  const tick = 'globalThis.__iiBudget();';
  let count = 0;
  function visit(n: Node, depth: number) {
    if (++count > 250000 || depth > 450) throw Error('脚本过于复杂，行 ' + n.loc?.start.line);
    const node = n as Node & { name?: string; body?: Node; id?: Node };
    if (n.type === 'Identifier' && node.name === '__iiBudget')
      throw Error('SDK 保留名称，行 ' + n.loc?.start.line);
    const loop = [
      'ForStatement',
      'ForOfStatement',
      'ForInStatement',
      'WhileStatement',
      'DoWhileStatement',
    ].includes(n.type);
    if (loop && node.body) {
      const b = node.body;
      if (b.type === 'BlockStatement') insert(b.start + 1, tick);
      else {
        insert(b.start, '{' + tick);
        insert(b.end, '}');
      }
    }
    for (const value of Object.values(n)) {
      if (Array.isArray(value)) {
        for (const v of value) if (v && typeof v.type === 'string') visit(v, depth + 1);
      } else if (value && typeof value.type === 'string') visit(value, depth + 1);
    }
  }
  visit(tree, 0);
  let result = '',
    start = 0;
  for (const offset of [...changes.keys()].sort((a, b) => a - b)) {
    result += source.slice(start, offset) + changes.get(offset)!.join('');
    start = offset;
  }
  return result + source.slice(start);
}
