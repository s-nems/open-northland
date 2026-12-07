import { jsonFingerprint } from '@open-northland/data';
import type { EditableMeta } from '@open-northland/editor/model';
import { type Mode, withMode } from '@open-northland/editor/texts';
import { MetaDocument } from '@open-northland/map-format';
import { MODE_ID, settingEtag } from '../../players/index.js';
import type { Draft, EntityHandler, OpHandler, Validation } from '../handler.js';
import { type JsonPath, type Problem, problem } from '../problems.js';
import { valuePath } from '../things.js';

/** The mode as the meta document stores it, or the format's refusals. */
type Checked =
  | { readonly ok: true; readonly value: Mode }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** Where the meta document holds the mode. */
const MODE_PATH = ['listing', 'mode'] as const;

/** The mode `value` as the meta document takes it, and not of the map itself. */
function checkedMode(value: object, meta: EditableMeta, path: JsonPath): Checked {
  const parsed = MetaDocument.safeParse({ ...meta, listing: { ...meta.listing, mode: value } });
  const issues = parsed.success
    ? []
    : parsed.error.issues.filter((issue) => MODE_PATH.every((key, at) => issue.path[at] === key));
  if (issues.length > 0)
    return {
      ok: false,
      problems: issues.map((issue) => {
        const keys = issue.path
          .slice(MODE_PATH.length)
          .filter((key): key is string | number => typeof key !== 'symbol');
        return problem([...path, ...keys], 'invalidValue', `${issue.message.replace(/\.$/u, '')}.`);
      }),
    };
  const mode = parsed.success ? parsed.data.listing.mode : undefined;
  if (mode === undefined)
    return { ok: false, problems: [problem(path, 'invalidValue', 'got no mode; a delete takes it out.')] };
  if (mode.of === meta.header.map)
    return {
      ok: false,
      problems: [problem([...path, 'of'], 'invalidValue', `got "${mode.of}", this map itself.`)],
    };
  return { ok: true, value: mode };
}

const modeOf = (draft: Pick<Draft, 'meta'>): Mode | undefined => draft.meta.listing.mode;

function writing(value: Mode | null, change: 'replaced' | 'patched' | 'deleted'): Validation {
  return {
    ok: true,
    apply(draft) {
      const same = jsonFingerprint(modeOf(draft) ?? null) === jsonFingerprint(value);
      if (!same) {
        draft.meta = withMode(draft.meta, value);
        draft.parts.add('texts');
      }
      draft.touched.push({ type: 'mode', id: MODE_ID, change: same ? 'unchanged' : change });
    },
  };
}

const replace: OpHandler<'replace'> = {
  validate(op, _id, batch) {
    const result = checkedMode(op.value, batch.meta, valuePath(op.index));
    return result.ok ? writing(result.value, 'replaced') : { ok: false, problems: result.problems };
  },
};

const patch: OpHandler<'patch'> = {
  validate(op, _id, batch) {
    const current = batch.meta.listing.mode;
    const path = valuePath(op.index);
    if (current === undefined) {
      const message = 'the map has no mode; a replace with its whole value sets one.';
      return { ok: false, problems: [problem(path, 'invalidValue', message)] };
    }
    const result = checkedMode({ ...current, ...op.value }, batch.meta, path);
    return result.ok ? writing(result.value, 'patched') : { ok: false, problems: result.problems };
  },
};

const remove: OpHandler<'delete'> = {
  validate() {
    return writing(null, 'deleted');
  },
};

/** The main map's mode: the name of its rules, and the map it is a mode of. A replace sets it or
 *  rewrites it, a delete takes it out. */
export const MODE_HANDLER: EntityHandler = {
  newId: () => ({ prefix: '', taken: () => [] }),
  stored: ({ main }) => new Map(main ? [[MODE_ID, { id: MODE_ID }]] : []),
  missing: (id, { main }) =>
    main
      ? { code: 'unknownId', message: `got "${id}". The mode's id is "${MODE_ID}", or leave id out.` }
      : { code: 'mainScopeOnly', message: 'Only the main map has a mode; write it with scope "main".' },
  etag: (documents) => settingEtag(documents.meta.listing.mode),
  current: (documents) => JSON.stringify(documents.meta.listing.mode ?? null),
  summary: (_id, _touches, draft) => {
    const value = modeOf(draft);
    const state = value === undefined ? 'none' : JSON.stringify(value);
    return `mode: ${state} | etag ${settingEtag(value)}`;
  },
  ops: { replace, patch, delete: remove },
};
