// @vitest-environment jsdom

import { scopeOf } from '@open-northland/editor/model';
import type { Route, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openWithScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import { loadEditorMessages } from '../../src/i18n/index.js';
import type { PlanMark } from '../../src/marks/plan-marks.js';
import { createScriptMoves } from '../../src/marks/script-moves.js';

/** The fixture with rule `r3` sending its group along route `rt1` in place of point `p1`. */
function marchAlongRoute(): ScriptDocument {
  const script = rulesScript();
  const [start, end] = script.folders;
  const [r1, r2, r3, ...rest] = start?.rules ?? [];
  if (start === undefined || end === undefined || r1 === undefined || r2 === undefined || r3 === undefined)
    throw new Error('no rules');
  const route: Route = {
    id: 'rt1',
    kind: 'route',
    nodes: [
      { hx: 20, hy: 20 },
      { hx: 30, hy: 20 },
    ],
  };
  const actions = r3.actions.map((line) =>
    line.kind === 'sendGroup' ? { ...line, destination: route.id } : line,
  );
  return {
    ...script,
    places: [...script.places, route],
    folders: [{ ...start, rules: [r1, r2, { ...r3, actions }, ...rest] }, end],
  };
}

describe('„Ruchy ze skryptu”', () => {
  it('draws a march along a route and gives the line that orders it under a click on its way', async () => {
    const words = await loadEditorMessages('pol');
    const { model } = openWithScript(marchAlongRoute());
    const shown: PlanMark[][] = [];
    const moves = createScriptMoves({
      words: words.shell.moves,
      model,
      scope: scopeOf(model, null),
      layer: { show: (marks) => shown.push([...marks]) },
      place: () => () => {},
    });
    moves.setShown(true);
    moves.light('r3');
    expect(shown.at(-1)?.some((mark) => mark.kind === 'arrow')).toBe(true);
    expect(moves.at(30, 20)).toMatchObject({ rule: 'r3', line: 0, end: 'stay' });
    expect(moves.at(60, 60)).toBeNull();
    moves.dispose();
  });
});
