/** A piece of a template: text, a `{name}` placeholder, or an `[...]` part around exactly one. */
export type Token =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'slot'; readonly name: string }
  | { readonly kind: 'optional'; readonly name: string; readonly tokens: readonly Token[] };

const PIECE = /(\{[A-Za-z][A-Za-z0-9]*\}|\[|\])/;
const SLOT = /^\{([A-Za-z][A-Za-z0-9]*)\}$/;
const parsed = new Map<string, readonly Token[]>();

/** The tokens of `template`; throws on a stray bracket or brace, a nested part, or a part without
 *  exactly one placeholder. */
export function parseTemplate(template: string): readonly Token[] {
  const known = parsed.get(template);
  if (known !== undefined) return known;
  const top: Token[] = [];
  let part: Token[] | undefined;
  for (const piece of template.split(PIECE)) {
    if (piece === '') continue;
    if (piece === '[') {
      if (part !== undefined) throw new Error(`a part inside a part in "${template}"`);
      part = [];
      continue;
    }
    if (piece === ']') {
      if (part === undefined) throw new Error(`a part closed before it opens in "${template}"`);
      const names = part.flatMap((token) => (token.kind === 'slot' ? [token.name] : []));
      const [name] = names;
      if (name === undefined || names.length > 1) throw new Error(`a part without one slot in "${template}"`);
      top.push({ kind: 'optional', name, tokens: part });
      part = undefined;
      continue;
    }
    const slot = SLOT.exec(piece)?.[1];
    if (slot === undefined && /[{}]/.test(piece)) throw new Error(`a stray brace in "${template}"`);
    (part ?? top).push(slot === undefined ? { kind: 'text', text: piece } : { kind: 'slot', name: slot });
  }
  if (part !== undefined) throw new Error(`a part left open in "${template}"`);
  parsed.set(template, top);
  return top;
}

/** Every placeholder of `template`, its parts' included. */
export function placeholders(template: string): readonly string[] {
  return parseTemplate(template).flatMap((token) => (token.kind === 'text' ? [] : [token.name]));
}

/** `template`, which has no parts, with its placeholders replaced by `values`. */
export function fill(template: string, values: Readonly<Record<string, string | number>>): string {
  return parseTemplate(template)
    .map((token) => {
      if (token.kind === 'text') return token.text;
      const value = token.kind === 'slot' ? values[token.name] : undefined;
      if (value === undefined) throw new Error(`"${template}" cannot be filled at ${token.name}`);
      return String(value);
    })
    .join('');
}
