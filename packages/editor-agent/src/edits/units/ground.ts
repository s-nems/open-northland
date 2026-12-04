import { scopeOf } from '@open-northland/editor/model';
import type { Sails } from '@open-northland/editor/objects';
import type { Call } from '../../call/index.js';
import type { PlacementGround, PlacementPort } from '../../ports/index.js';
import {
  type Anchor,
  type AnchorWritten,
  resolveAnchor,
  type ScopeLattice,
  scopeLattice,
} from '../../terrain/index.js';
import { EDIT_CODES, type EditCode } from '../codes.js';
import { type JsonPath, type Problem, pathText, problem } from '../problems.js';

/** What a unit's placement reads: the scope's placement ground and terrain, the port's houses and
 *  ships, and the anchors `at: {"near": ...}` names; or why the host has no ground yet. */
export type UnitPlacing =
  | {
      readonly ok: true;
      readonly ground: PlacementGround;
      readonly lattice: ScopeLattice;
      readonly sails: Sails;
      readonly houseOf: PlacementPort['houseOf'];
      anchor(written: AnchorWritten, path: JsonPath): AnchorProblems;
    }
  | { readonly ok: false; readonly unavailable: string };

export type AnchorProblems =
  | { readonly ok: true; readonly anchor: Anchor }
  | { readonly ok: false; readonly problems: readonly Problem[] };

const isEditCode = (code: string): code is EditCode => code in EDIT_CODES;
/** The codes of an anchor's refusal rows that an edit names otherwise. */
const ANCHOR_CODES: Readonly<Record<string, EditCode>> = { otherKind: 'wrongKind' };
/** A refusal row: `code  message`, the message led by the argument path the terrain tools write. */
const REFUSAL_ROW = /^(\S+) {2}(?:[^:]*: )?(.*)$/;

/** The rows a terrain anchor refused with, as problems at `path`. */
function anchorProblems(refusal: string, path: JsonPath): Problem[] {
  return refusal.split('\n').map((row) => {
    const [, code = '', message = row] = REFUSAL_ROW.exec(row) ?? [];
    const named = ANCHOR_CODES[code] ?? code;
    return problem(path, isEditCode(named) ? named : 'invalidValue', message);
  });
}

/** The placement of `call`'s scope a batch's units read, fetched once per call that writes a unit. */
export async function unitPlacing(call: Call): Promise<UnitPlacing> {
  const { placement } = call.ports;
  const ground = await placement.ground(call.scope);
  if (ground === null) return { ok: false, unavailable: placement.unavailable };
  const scope = scopeOf(call.map.model, call.scope);
  const lattice = scopeLattice(call, scope.terrain);
  return {
    ok: true,
    ground,
    lattice,
    sails: placement.sails,
    houseOf: placement.houseOf,
    anchor(written, path) {
      const answer = resolveAnchor({ call, scope, lattice, ground }, written, pathText(path));
      return answer.ok ? answer : { ok: false, problems: anchorProblems(answer.refusal, path) };
    },
  };
}
