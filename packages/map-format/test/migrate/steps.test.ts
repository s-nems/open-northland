import { describe, expect, it } from 'vitest';
import type { MapFileSuffix } from '../../src/files.js';
import { FORMAT_STEPS, type FormatStep, liftedMap, readsMapFormat } from '../../src/migrate/steps.js';
import { liftedStoredMap } from '../../src/migrate/stored.js';
import { V2_STEP } from '../../src/migrate/v2.js';
import { validateMap } from '../../src/validate/validate.js';
import { MAP_FORMAT_VERSION } from '../../src/version.js';
import {
  inRehearsalFormat,
  REHEARSAL_FORMAT,
  REHEARSAL_STEP,
  REHEARSAL_STEPS,
} from '../support/rehearsal-format.js';
import { type Draft, draft, filesOf, MAP, meta, NAMES, subMap, textsDocument } from '../validate/fixture.js';

const STEPS = REHEARSAL_STEPS;
const WITH_SUB_MAP = { meta: meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] }) };

/** `map` as the rehearsal format holds it. */
function older(map: Draft): Draft {
  const { subMaps, assets, ...main } = map;
  const subs = Object.entries(subMaps).map(([id, scope]) => [id, inRehearsalFormat(scope)]);
  return { ...inRehearsalFormat(main), subMaps: Object.fromEntries(subs), assets } as Draft;
}

const reasonsOf = (map: Draft, steps: readonly FormatStep[] = STEPS) => {
  const read = validateMap(filesOf(map), NAMES, steps);
  return read.ok ? [] : read.refusals.map(({ reason, params }) => ({ reason, params }));
};

describe('the migration chain', () => {
  it('reads a map of an older format as the map it is in this one, sub-maps and a dropped document included', () => {
    const map = draft({ ...WITH_SUB_MAP, subMaps: { s1: subMap('s1') } });
    const stored = older(map);
    expect(stored.briefing).toBeUndefined();
    expect(validateMap(filesOf(stored), NAMES, STEPS)).toEqual(validateMap(filesOf(map), NAMES));
    expect(validateMap(filesOf(map), NAMES).ok).toBe(true);
  });

  it('lifts a room copy, which holds no sub-map', () => {
    const { documents } = filesOf(older(draft(WITH_SUB_MAP)));
    expect(validateMap({ copy: 'room', documents, assets: null }, NAMES, STEPS).ok).toBe(true);
  });

  it('leaves a map of the current format as it was read', () => {
    expect(liftedMap({ main: { ...draft() }, subMaps: new Map() }, STEPS)).toEqual({ kind: 'current' });
    expect(readsMapFormat(MAP_FORMAT_VERSION)).toBe(true);
    expect(readsMapFormat(MAP_FORMAT_VERSION + 1)).toBe(false);
    expect(readsMapFormat(REHEARSAL_FORMAT)).toBe(false);
    expect(readsMapFormat(REHEARSAL_FORMAT, STEPS)).toBe(true);
  });

  it('refuses an older format whose step throws, gives no map or leaves a document in the older format', () => {
    const refused = (step: FormatStep) => reasonsOf(older(draft()), [step, ...FORMAT_STEPS]);
    const unliftable = [{ reason: 'version.unliftable', params: { format: REHEARSAL_FORMAT } }];
    const throwing: FormatStep = {
      from: REHEARSAL_FORMAT,
      lift: () => {
        throw new TypeError('folders.map is not a function');
      },
    };
    expect(refused(throwing)).toEqual(unliftable);
    const lost = { from: REHEARSAL_FORMAT, lift: () => null } as unknown as FormatStep;
    expect(refused(lost)).toEqual(unliftable);
    const forgetful: FormatStep = { from: REHEARSAL_FORMAT, lift: (map) => map };
    expect(refused(forgetful)).toEqual(unliftable);
    const half: FormatStep = {
      from: REHEARSAL_FORMAT,
      lift: (map) => ({
        ...REHEARSAL_STEP.lift(map),
        main: { ...REHEARSAL_STEP.lift(map).main, script: map.main.script },
      }),
    };
    expect(refused(half)).toEqual(unliftable);
  });

  it('reads a format below the first one as damaged files, not as an older version', () => {
    const read = validateMap(filesOf(older(draft())), NAMES, []);
    expect(read).toMatchObject({ ok: false, stage: 'parse' });
    expect(reasonsOf(older(draft()), []).map(({ reason }) => reason)).toContain('parse.unreadableHeader');
    expect(liftedStoredMap(new Map([['.meta.json', JSON.stringify(older(draft()).meta)]]), [])).toBeNull();
  });

  it('hands a map in this format to no step, so documents a store lifted are not lifted again', () => {
    let runs = 0;
    const counting: FormatStep = {
      from: REHEARSAL_FORMAT,
      lift: (map) => {
        runs++;
        return REHEARSAL_STEP.lift(map);
      },
    };
    const { documents } = filesOf(older(draft()));
    const suffixes = {
      terrain: '.terrain.json',
      script: '.script.json',
      meta: '.meta.json',
      texts: '.texts.json',
    };
    const stored = new Map<MapFileSuffix, string>(
      Object.entries(suffixes).map(([kind, suffix]) => [
        suffix as MapFileSuffix,
        documents[kind as keyof typeof suffixes] ?? '',
      ]),
    );
    const served = liftedStoredMap(stored, [counting, ...FORMAT_STEPS]);
    expect(runs).toBe(1);
    const texts = Object.fromEntries(
      [...(served?.texts ?? [])].map(([suffix, text]) => [suffix.slice(1, -'.json'.length), text]),
    );
    expect(
      validateMap({ copy: 'whole', documents: texts, subMaps: new Map(), assets: null }, NAMES, [
        counting,
        ...FORMAT_STEPS,
      ]).ok,
    ).toBe(true);
    expect(runs).toBe(1);
  });

  it('refuses documents written in different formats by that, not by their shape', () => {
    const mixed = { ...draft(), texts: older(draft()).texts } as Draft;
    expect(reasonsOf(mixed)).toEqual([
      { reason: 'version.mixed', params: { oldest: REHEARSAL_FORMAT, newest: MAP_FORMAT_VERSION } },
    ]);
  });

  it('lifts whatever JSON an older map holds without throwing, and leaves the shape stage to name it', () => {
    const hostile: readonly unknown[] = [null, 7, 'text', [], { header: 3 }, { header: { format: 0 } }];
    for (const document of hostile) {
      for (const kind of ['meta', 'texts', 'script', 'terrain'] as const) {
        const read = validateMap(filesOf({ ...older(draft()), [kind]: document } as Draft), NAMES, STEPS);
        expect(read.ok, `${kind} as ${JSON.stringify(document)}`).toBe(false);
      }
    }
  });
});

describe('the step to format 2', () => {
  it('renumbers the documents and leaves whatever else they hold, hostile JSON included', () => {
    const header = { document: 'texts', format: 1, map: MAP };
    const odd: readonly unknown[] = [null, 7, [], { header: 3 }, { header: { format: 'x' } }];
    for (const document of odd)
      expect(V2_STEP.lift({ main: { texts: document }, subMaps: new Map() }).main.texts).toBe(document);
    const { main, subMaps } = V2_STEP.lift({
      main: { texts: { header, texts: 4 } },
      subMaps: new Map([['s1', { texts: { header } }]]),
    });
    expect(main).toEqual({ texts: { header: { ...header, format: 2 }, texts: 4 } });
    expect(subMaps.get('s1')).toEqual({ texts: { header: { ...header, format: 2 } } });
  });

  it('gives a patrol a route through the nodes of the points it named, and none to a round left too short', () => {
    const header = { document: 'script', format: 1, map: MAP };
    const patrol = (points: unknown) => ({ kind: 'patrol', condition: 'always', points });
    const script = {
      header,
      places: [
        { id: 'p1', kind: 'point', hx: 1, hy: 2 },
        { id: 'p2', kind: 'point', hx: 3, hy: 4 },
        { id: 'rt4', kind: 'area', hx: 0, hy: 0, range: 1 },
      ],
      computer: [
        { seat: 0, tasks: [patrol(['p1', 'p2', 'p1']), patrol(['p1', null, 'p9']), patrol('p1'), 7] },
        null,
      ],
    };
    const lifted = V2_STEP.lift({ main: { script }, subMaps: new Map() }).main.script;
    expect(lifted).toEqual({
      header: { ...header, format: 2 },
      places: [
        ...script.places,
        {
          id: 'rt5',
          kind: 'route',
          nodes: [
            { hx: 1, hy: 2 },
            { hx: 3, hy: 4 },
            { hx: 1, hy: 2 },
          ],
        },
      ],
      computer: [
        {
          seat: 0,
          tasks: [
            { kind: 'patrol', condition: 'always', route: 'rt5' },
            { kind: 'patrol', condition: 'always', route: null },
            patrol('p1'),
            7,
          ],
        },
        null,
      ],
    });
  });

  it('sends a group to its point in the field that takes a point or a route, and renames no other point', () => {
    const header = { document: 'script', format: 1, map: MAP };
    const rule = (actions: unknown) => ({ id: 'r1', actions });
    const script = {
      header,
      folders: [
        {
          rules: [
            rule([
              { kind: 'sendGroup', group: 'gp1', point: 'p1' },
              { kind: 'sendGroup', group: null, point: null },
              { kind: 'moveCamera', seat: 0, point: 'p1' },
            ]),
            rule({ kind: 'sendGroup', point: 7, destination: 'p2' }),
          ],
        },
      ],
    };
    const lifted = V2_STEP.lift({ main: { script }, subMaps: new Map() }).main.script;
    expect(lifted).toEqual({
      header: { ...header, format: 2 },
      folders: [
        {
          rules: [
            rule([
              { kind: 'sendGroup', group: 'gp1', destination: 'p1' },
              { kind: 'sendGroup', group: null, destination: null },
              { kind: 'moveCamera', seat: 0, point: 'p1' },
            ]),
            rule({ kind: 'sendGroup', point: 7, destination: 'p2' }),
          ],
        },
      ],
    });
  });
});

describe('the documents a store serves of an older map', () => {
  const stored = (map: Draft): Map<MapFileSuffix, string> => {
    const { documents } = filesOf(map);
    const suffixes = {
      terrain: '.terrain.json',
      script: '.script.json',
      meta: '.meta.json',
      texts: '.texts.json',
    };
    return new Map(
      Object.entries(suffixes).flatMap(([kind, suffix]) => {
        const text = documents[kind as keyof typeof suffixes];
        return text === undefined ? [] : [[suffix as MapFileSuffix, text] as const];
      }),
    );
  };

  it('are every document of the lifted map, one the older format lacked among them', () => {
    const lifted = liftedStoredMap(stored(older(draft())), STEPS);
    expect(lifted?.from).toBe(REHEARSAL_FORMAT);
    expect([...(lifted?.texts.keys() ?? [])].sort()).toEqual(
      ['.briefing.json', '.meta.json', '.script.json', '.terrain.json', '.texts.json'].sort(),
    );
    const briefing: unknown = JSON.parse(lifted?.texts.get('.briefing.json') ?? 'null');
    expect(briefing).toEqual({
      header: { document: 'briefing', format: MAP_FORMAT_VERSION, map: MAP },
      pages: [],
    });
  });

  it('are the stored ones for a map in this format, a newer one, and one nothing lifts', () => {
    expect(liftedStoredMap(stored(draft()), STEPS)).toBeNull();
    const newer = { ...meta(), header: { ...meta().header, format: MAP_FORMAT_VERSION + 1 } };
    expect(liftedStoredMap(stored(draft({ meta: newer })), STEPS)).toBeNull();
    const mixed = { ...older(draft()), texts: textsDocument() } as Draft;
    expect(liftedStoredMap(stored(mixed), STEPS)).toBeNull();
  });
});
