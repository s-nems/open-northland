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

/** The brackets of an aside, the full-width ones of the Chinese templates among them. */
const ASIDE_OPENS = new Set(['(', '（']);
const ASIDE_CLOSES = new Set([')', '）']);

/**
 * `tokens` without their parenthesised asides and the spaces before each. The slots inside an aside go
 * with it, and so does a part whose slot was inside one.
 */
export function withoutAsides(tokens: readonly Token[]): readonly Token[] {
  const kept: Token[] = [];
  let depth = 0;
  /** Takes the spaces before an aside off the end of what is kept. */
  const trimEnd = (text: string): string => {
    const last = kept.at(-1);
    if (text !== '' || last?.kind !== 'text') return text.trimEnd();
    kept.pop();
    const trimmed = last.text.trimEnd();
    if (trimmed !== '') kept.push({ kind: 'text', text: trimmed });
    return '';
  };
  for (const token of tokens) {
    if (token.kind === 'slot') {
      if (depth === 0) kept.push(token);
      continue;
    }
    if (token.kind === 'optional') {
      if (depth > 0) continue;
      const inner = withoutAsides(token.tokens);
      if (inner.some((each) => each.kind === 'slot')) kept.push({ ...token, tokens: inner });
      continue;
    }
    let text = '';
    for (const char of token.text) {
      if (ASIDE_OPENS.has(char)) {
        if (depth === 0) text = trimEnd(text);
        depth += 1;
      } else if (ASIDE_CLOSES.has(char) && depth > 0) depth -= 1;
      else if (depth === 0) text += char;
    }
    if (text !== '') kept.push({ kind: 'text', text });
  }
  return kept;
}
