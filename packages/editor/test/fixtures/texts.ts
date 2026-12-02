import type { SubMapId } from '@open-northland/data';
import {
  BriefingDocument,
  MAP_FORMAT_VERSION,
  type MapContentNames,
  type MapDocuments,
  MetaDocument,
  ScriptDocument,
  TextsDocument,
  validateMap,
  writeMapDocument,
} from '@open-northland/data/map-format';
import type { StoredMap } from '../../src/io/index.js';
import type { MapModel } from '../../src/model/index.js';
import { STORED_STAMP } from '../support/save-stamps.js';
import { CONTENT_NAMES, MAP_ID, SUB_MAP, storedFiles } from './map.js';

const header = (document: string) => ({ document, format: MAP_FORMAT_VERSION, map: MAP_ID });
const PICTURE = '0123456789abcdef';
const VOICE_PL = '1111111111111111';
const VOICE_EN = '2222222222222222';

/** The content names the texts fixture's modules need beside the map fixture's. */
export const TEXTS_CONTENT: MapContentNames = { ...CONTENT_NAMES, goods: ['wood'] };

/**
 * A scenario whose main map names a text in every place a script and a briefing can: seat 0's name
 * `t2` and short name `t3`, seat 1's name `t4`; rule `r1` lists `t1` among the goals, shows the info
 * line `t6`, asks the tribute described by `t7` and names group `g1` with `t5`, which is also the
 * group's name; rule `r2`, skipped, lists `t8`; a gear step's notice says `t9`; the editor page `pg1`
 * shows the title `t10` and body `t11` with a Polish and an English recording; the converted page
 * `pg2` holds Polish and English blocks and a voice, recorded in English alone. Nothing names `t12` or the empty `t13`.
 * The meta document holds a title, a description, the sub-map's title and the mode's title and
 * description. English misses: the description, the sub-map title, the mode's description, `t4`, `t6`, `t7`,
 * `t8` (skipped) and `t11`.
 */
function scriptDocument(): ScriptDocument {
  return ScriptDocument.parse({
    header: header('script'),
    seats: [
      { seat: 0, control: 'human', tribe: 'viking', color: 'blue', name: 't2', shortName: 't3' },
      { seat: 1, control: 'computer', tribe: 'viking', color: 'red', name: 't4' },
    ],
    victory: [],
    relations: [],
    relationFlags: [],
    places: [],
    groups: [{ id: 'g1', kind: 'people', number: 200, name: 't5' }],
    signals: [],
    tributes: [{ id: 'tr1', slot: 0 }],
    units: [
      { id: 'u1', kind: 'person', hx: 1, hy: 1, seat: 0, tribe: 'viking', job: 'carrier', group: 'g1' },
      { id: 'u2', kind: 'person', hx: 4, hy: 2, seat: 1, tribe: 'viking', job: 'carrier' },
    ],
    families: [],
    start: { papers: [], bans: [], weather: [] },
    folders: [
      {
        id: 'f1',
        label: 'Start',
        rules: [
          {
            id: 'r1',
            label: 'Powitanie',
            active: true,
            visible: true,
            objective: 't1',
            require: 'all',
            conditions: [{ kind: 'always' }],
            actions: [
              { kind: 'showInfoText', seat: 'every', infoLine: 1, text: 't6' },
              { kind: 'openTribute', tribute: 'tr1', from: 0, to: 1, text: 't7' },
              { kind: 'namePerson', people: 'g1', text: 't5' },
            ],
          },
          {
            id: 'r2',
            label: 'Stary cel',
            visible: true,
            objective: 't8',
            require: 'all',
            conditions: [],
            actions: [],
            skip: true,
          },
        ],
      },
    ],
    computer: [],
    modules: {
      gearSchedule: {
        seats: [0],
        steps: [{ atSeconds: 60, notice: { title: 't9' }, grants: [{ goods: ['wood'] }] }],
      },
    },
  });
}

function textsDocument(): TextsDocument {
  return TextsDocument.parse({
    header: header('texts'),
    texts: {
      t1: { pol: 'Zbuduj osadę', eng: 'Build a settlement' },
      t2: { pol: 'Eryk', eng: 'Eric' },
      t3: { pol: 'E' },
      t4: { pol: 'Frankowie' },
      t5: { pol: 'Bjarni', eng: 'Bjarni' },
      t6: { pol: 'Nadchodzi zima' },
      t7: { pol: 'Okup' },
      t8: { pol: 'Stary cel' },
      t9: { pol: 'Nowa broń', eng: 'New arms' },
      t10: { pol: 'Wstęp', eng: 'Introduction' },
      t11: { pol: 'Eryk przybił do brzegu.' },
      t12: { pol: 'Usunięty cel', eng: 'Removed goal' },
      t13: {},
    },
  });
}

function briefingDocument(): BriefingDocument {
  const text = (words: string) => ({ kind: 'paragraph', style: 'body', words });
  return BriefingDocument.parse({
    header: header('briefing'),
    pages: [
      {
        id: 'pg1',
        label: 'Wstęp',
        layout: [
          { kind: 'title', text: 't10' },
          { kind: 'picture', asset: PICTURE },
          { kind: 'body', text: 't11' },
          { kind: 'voice', assets: { pol: VOICE_PL, eng: VOICE_EN } },
        ],
      },
      {
        id: 'pg2',
        label: 'Stara strona',
        converted: {
          pol: [text('Stara strona'), { kind: 'voice' }],
          eng: [text('Old page'), { kind: 'voice', asset: VOICE_EN }],
        },
      },
    ],
  });
}

function metaDocument(): MetaDocument {
  return MetaDocument.parse({
    header: header('meta'),
    identity: { revision: 4, created: STORED_STAMP, saved: STORED_STAMP },
    title: { pol: 'Fiord', eng: 'Fjord' },
    description: { pol: 'Osada nad fiordem.' },
    language: 'pol',
    checkedAgainst: { pack: 'c0ffee'.padEnd(64, '0') },
    origin: { kind: 'editor' },
    listing: {
      types: ['userSinglePlayer'],
      mode: {
        of: 'dolina',
        title: { pol: 'Szybka gra', eng: 'Quick game' },
        description: { pol: 'Bez mgły.' },
      },
    },
    subMaps: [{ id: SUB_MAP, title: { pol: 'Jaskinia' } }],
    assets: [
      { id: PICTURE, type: 'image/png', bytes: 100, width: 64, height: 64 },
      { id: VOICE_PL, type: 'audio/ogg', bytes: 100 },
      { id: VOICE_EN, type: 'audio/ogg', bytes: 100 },
    ],
  });
}

/** The texts fixture as the validator opens it, with the store's texts a save compares with. */
export function textsFixture(): { readonly map: MapDocuments; readonly stored: StoredMap } {
  const base = storedFiles();
  const stored = {
    ...base,
    documents: {
      ...base.documents,
      meta: writeMapDocument(MetaDocument, metaDocument()),
      script: writeMapDocument(ScriptDocument, scriptDocument()),
      texts: writeMapDocument(TextsDocument, textsDocument()),
      briefing: writeMapDocument(BriefingDocument, briefingDocument()),
    },
  };
  const validation = validateMap(stored, TEXTS_CONTENT);
  if (!validation.ok) throw new Error(`texts fixture refused: ${JSON.stringify(validation.refusals)}`);
  return { map: validation.map, stored };
}

/** The model's documents written out and read back as the validator reads a store's files. */
export function revalidated(model: MapModel, stored: StoredMap) {
  const scope = (subMap: SubMapId | null) => (subMap === null ? model.main : model.subMaps.get(subMap));
  const sub = scope(SUB_MAP);
  if (sub === undefined) throw new Error('the fixture has a sub-map');
  return validateMap(
    {
      copy: 'whole',
      assets: null,
      documents: {
        ...stored.documents,
        meta: writeMapDocument(MetaDocument, model.meta),
        texts: writeMapDocument(TextsDocument, model.main.texts),
        briefing: writeMapDocument(BriefingDocument, model.main.briefing),
      },
      subMaps: new Map([
        [
          SUB_MAP,
          {
            ...stored.subMaps.get(SUB_MAP),
            texts: writeMapDocument(TextsDocument, sub.texts),
            briefing: writeMapDocument(BriefingDocument, sub.briefing),
          },
        ],
      ]),
    },
    TEXTS_CONTENT,
  );
}
