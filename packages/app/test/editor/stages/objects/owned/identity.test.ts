import { commitDocumentEdit, createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { setPersonName } from '@open-northland/editor/objects';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { givenName } from '../../../../../src/editor/stages/objects/owned/identity.js';

/** Code points past the most a shown map text keeps. */
const LONG_NAME = 'a'.repeat(5000);

/** The fixture with person `u1` named `name` in Polish. */
function namedScope(name: string) {
  const model = openMapModel(openedFixture().map);
  const edit = setPersonName(model, null, 'u1', name);
  commitDocumentEdit(model, createHistory(), {
    stage: 'objects',
    subMap: null,
    step: { key: 'objects.properties.steps.name', params: {} },
    swaps: edit.swaps,
  });
  return model.main;
}

const person = (scope: ReturnType<typeof namedScope>) => {
  const unit = scope.script.units.find(
    (each): each is Extract<ScriptDocument['units'][number], { kind: 'person' }> =>
      each.id === 'u1' && each.kind === 'person',
  );
  if (unit === undefined) throw new Error('no person u1');
  return unit;
};

describe('a person’s authored name', () => {
  it('shows a hidden character as a visible mark and caps a long name', () => {
    const marked = namedScope('\u202eOlaf');
    expect(givenName(marked, person(marked), 'pol')).toBe('\ufffdOlaf');
    const long = namedScope(LONG_NAME);
    expect(givenName(long, person(long), 'pol')?.length).toBeLessThan(LONG_NAME.length);
  });
});
