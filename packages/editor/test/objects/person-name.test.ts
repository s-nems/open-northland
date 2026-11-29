import { subjectIcon } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { commitDocumentEdit, createHistory, type History } from '../../src/history/index.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import {
  namedPeople,
  nameShares,
  ownName,
  type PersonNameEdit,
  personName,
  removePersonName,
  setPersonName,
} from '../../src/objects/person-name.js';
import { openedFixture } from '../fixtures/map.js';

type Unit = ScriptDocument['units'][number];

const STEP = { key: 'objects.properties.steps.name', params: {} };

function commit(model: MapModel, history: History, edit: PersonNameEdit): void {
  expect(edit.refused).toBeNull();
  commitDocumentEdit(model, history, { stage: 'objects', subMap: null, step: STEP, swaps: edit.swaps });
}

/** The fixture's model with its main script made by `edit`. */
function modelWith(edit: (script: ScriptDocument) => ScriptDocument): MapModel {
  const model = openMapModel(openedFixture().map);
  model.setDocument(null, 'script', edit(model.main.script), ['units', 'rules']);
  return model;
}

describe('a placed person’s name', () => {
  it('gives a person without a group one of his own, and taking the name away leaves the map as it was', () => {
    const model = openMapModel(openedFixture().map);
    const [script, strings] = [model.main.script, model.main.strings];
    const history = createHistory();
    const named = setPersonName(model, null, 'u1', '  Bjarni ');
    commit(model, history, named);
    const made = new Set(named.made === null ? [] : [named.made]);
    const name = personName(model.main.script, 'u1');
    if (name?.kind !== 'named') throw new Error('u1 is named');
    expect(model.main.strings.texts[name.text]).toEqual({ pol: 'Bjarni' });
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).toMatchObject({ group: name.group });
    // The other person keeps no name.
    expect(personName(model.main.script, 'u2')).toEqual({ kind: 'unnamed', group: null });

    expect(named.made).toBe(name.group);
    commit(model, history, setPersonName(model, null, 'u1', 'Bjarni Mocny', made));
    expect(model.main.strings.texts[name.text]).toEqual({ pol: 'Bjarni Mocny' });

    commit(model, history, removePersonName(model, null, 'u1', made));
    expect(model.main.script).toEqual(script);
    expect(model.main.strings).toEqual(strings);
  });

  it('keeps a group the map had, the person alone in it, when his name goes', () => {
    const model = modelWith((script) => ({
      ...script,
      groups: [{ id: 'g14', kind: 'people', number: 3 }],
      units: script.units.map((unit) => (unit.id === 'u1' ? { ...unit, group: 'g14' } : unit)),
    }));
    const script = model.main.script;
    const named = setPersonName(model, null, 'u1', 'Gringo');
    expect(named.made).toBeNull();
    commit(model, createHistory(), named);
    commit(model, createHistory(), removePersonName(model, null, 'u1', new Set()));
    expect(model.main.script).toEqual(script);
  });

  it('names only the first person carrying his group’s number, as the game does', () => {
    const model = modelWith((script) => ({
      ...script,
      groups: [{ id: 'g1', kind: 'people', number: 1 }],
      units: script.units.map((unit) => ({ ...unit, group: 'g1' }) as ScriptDocument['units'][number]),
    }));
    expect(personName(model.main.script, 'u1')).toEqual({ kind: 'unnamed', group: 'g1' });
    expect(personName(model.main.script, 'u2')).toEqual({ kind: 'second', group: 'g1', first: 'u1' });
    expect(setPersonName(model, null, 'u2', 'Olaf').swaps).toEqual([]);
    commit(model, createHistory(), setPersonName(model, null, 'u1', 'Olaf'));
    expect([...namedPeople(model.main.script)]).toEqual(['u1']);
  });

  it('keeps a text another group shares and a group the rules name when the name goes', () => {
    const model = modelWith((script) => ({
      ...script,
      groups: [
        { id: 'g1', kind: 'people', number: 1, name: 't1', label: 'Wodzowie' },
        { id: 'g2', kind: 'people', number: 2, name: 't1' },
      ],
      units: script.units.map(
        (unit) => ({ ...unit, group: unit.id === 'u1' ? 'g1' : 'g2' }) as ScriptDocument['units'][number],
      ),
    }));
    commit(model, createHistory(), removePersonName(model, null, 'u1'));
    expect(model.main.script.groups[0]).toEqual({ id: 'g1', kind: 'people', number: 1, label: 'Wodzowie' });
    expect(model.main.strings.texts.t1).toEqual({ pol: 'Witaj' });
    expect(personName(model.main.script, 'u2')).toEqual({ kind: 'named', group: 'g2', text: 't1' });
  });

  it('copies a shared text for a person of his own, and gives a new group a number no briefing picture shows', () => {
    const model = modelWith((script) => ({
      ...script,
      groups: [
        { id: 'g1', kind: 'people', number: 1, name: 't1' },
        { id: 'g2', kind: 'people', number: 2, name: 't1' },
      ],
      units: script.units.map((unit) => ({ ...unit, group: unit.id === 'u1' ? 'g1' : 'g2' }) as Unit),
    }));
    // The groups and the briefing's title name the text.
    expect(nameShares(model, null, 'u1')).toBe(3);
    commit(model, createHistory(), ownName(model, null, 'u1'));
    const own = personName(model.main.script, 'u1');
    if (own?.kind !== 'named') throw new Error('u1 is named');
    expect(own.text).not.toBe('t1');
    expect(model.main.strings.texts[own.text]).toEqual({ pol: 'Witaj' });
    expect(nameShares(model, null, 'u1')).toBe(1);

    // A converted page shows the people of numbers 1 and 3, so a new name's group skips them.
    const shown = openMapModel(openedFixture().map);
    shown.setDocument(
      null,
      'briefing',
      {
        ...shown.main.briefing,
        pages: [
          ...shown.main.briefing.pages,
          {
            id: 'pg2',
            label: 'Strona 2',
            converted: {
              pol: [
                {
                  kind: 'icons',
                  icons: [subjectIcon({ kind: 'human', id: 1 }), subjectIcon({ kind: 'human', id: 3 })],
                  align: 'center',
                },
              ],
            },
          },
        ],
      },
      ['texts', 'assets'],
    );
    const named = setPersonName(shown, null, 'u1', 'Bjarni');
    commit(shown, createHistory(), named);
    expect(shown.main.script.groups.find((group) => group.id === named.made)?.number).toBe(2);
  });
});
