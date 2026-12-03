import { z } from 'zod';
import { refusalLine, refused, type ToolReply } from '../call/index.js';

export type ArgsAnswer<Args> =
  | { readonly ok: true; readonly args: Args }
  | { readonly ok: false; readonly reply: ToolReply };

/** A node of the lattice as an agent writes it: `{"hx": 230, "hy": 151}` or `"230,151"`. */
export const NodeArg = z.union([
  z.strictObject({ hx: z.number().int(), hy: z.number().int() }),
  z.string().regex(/^\s*-?\d+\s*,\s*-?\d+\s*$/, 'a node is "hx,hy"'),
]);

export interface Node {
  readonly hx: number;
  readonly hy: number;
}

/** The node `written` names; `NodeArg` already checked its form. */
export function nodeOf(written: z.infer<typeof NodeArg>): Node {
  if (typeof written !== 'string') return written;
  const [hx = 0, hy = 0] = written.split(',').map((part) => Number.parseInt(part, 10));
  return { hx, hy };
}

const pathText = (path: readonly PropertyKey[]): string =>
  path
    .map((key, at) => (typeof key === 'number' ? `[${key}]` : `${at > 0 ? '.' : ''}${String(key)}`))
    .join('');

/** `args` read by `schema`; every problem refused at once, an unknown key with the keys accepted. */
export function parseArgs<Schema extends z.ZodObject>(
  schema: Schema,
  args: unknown,
): ArgsAnswer<z.infer<Schema>> {
  const parsed = schema.safeParse(args ?? {});
  if (parsed.success) return { ok: true, args: parsed.data };
  const accepted = Object.keys(schema.shape).join(', ');
  const rows = parsed.error.issues.map((issue) => {
    const at = issue.path.length === 0 ? '' : `${pathText(issue.path)}: `;
    if (issue.code === 'unrecognized_keys') {
      const keys = issue.keys.map((key) => `"${key}"`).join(', ');
      const known = issue.path.length === 0 ? ` Accepted keys: ${accepted}.` : '';
      return refusalLine('unknownKey', `${at}unknown key ${keys}.${known}`);
    }
    return refusalLine('badArgument', `${at}${issue.message}.`);
  });
  return { ok: false, reply: refused(['Nothing was read.', ...rows].join('\n')) };
}
