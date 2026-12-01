import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { EditorDocument } from '../../../editor/src/model/editor-document.js';
import { BriefingShape } from '../../src/map-format/briefing.js';
import { MetaShape } from '../../src/map-format/meta.js';
import { ScriptShape } from '../../src/map-format/script.js';
import { TerrainShape } from '../../src/map-format/terrain.js';
import { TextsShape } from '../../src/map-format/texts.js';

type Def = { readonly type: string } & Readonly<Record<string, unknown>>;
const defOf = (schema: unknown): Def => (schema as z.ZodType).def as unknown as Def;

/** Every stored document, the editor's among them, by the name its paths start with. */
const DOCUMENTS = {
  terrain: TerrainShape,
  script: ScriptShape,
  meta: MetaShape,
  texts: TextsShape,
  briefing: BriefingShape,
  editor: EditorDocument,
};

/** A key of an object of a document, and the kinds of value it holds. */
interface Key {
  readonly path: string;
  readonly key: string;
  readonly holds: ReadonlySet<string>;
}
interface Walked {
  readonly keys: Key[];
  /** Every text value an enum or a literal takes, with the path it stands at. */
  readonly values: [path: string, value: string][];
  /** The key each union with a discriminator tells its members apart by, with the union's path. */
  readonly discriminators: [path: string, key: string][];
}

/** The kinds of value `schema` holds: `number`, `boolean`, `string`, `array`, `object`, `record`, ... */
function holds(schema: unknown): string[] {
  const def = defOf(schema);
  switch (def.type) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'readonly':
    case 'prefault':
      return holds(def.innerType);
    case 'pipe':
      return holds(def.in);
    case 'union':
      return (def.options as unknown[]).flatMap(holds);
    case 'literal':
      // A literal `true` is a flag, written only when set.
      return (def.values as unknown[]).map((value) => (value === true ? 'flag' : typeof value));
    case 'enum':
    case 'template_literal':
      return ['string'];
    default:
      return [def.type];
  }
}

function walk(schema: unknown, path: string, found: Walked): void {
  const def = defOf(schema);
  switch (def.type) {
    case 'enum':
      for (const value of Object.values(def.entries as object)) found.values.push([path, String(value)]);
      return;
    case 'literal':
      for (const value of def.values as unknown[])
        if (typeof value === 'string') found.values.push([path, value]);
      return;
    case 'optional':
    case 'nullable':
    case 'default':
    case 'readonly':
    case 'prefault':
      walk(def.innerType, path, found);
      return;
    case 'pipe':
      walk(def.in, path, found);
      return;
    case 'array':
      walk(def.element, path, found);
      return;
    case 'record':
      walk(def.valueType, `${path}.*`, found);
      return;
    case 'tuple':
      for (const item of def.items as unknown[]) walk(item, path, found);
      return;
    case 'union':
      if (typeof def.discriminator === 'string') found.discriminators.push([path, def.discriminator]);
      for (const option of def.options as unknown[]) walk(option, path, found);
      return;
    case 'object':
      for (const [key, value] of Object.entries(def.shape as object)) {
        const at = `${path}.${key}`;
        found.keys.push({ path: at, key, holds: new Set(holds(value)) });
        walk(value, at, found);
      }
      return;
    default:
  }
}

const found: Walked = { keys: [], values: [], discriminators: [] };
for (const [name, schema] of Object.entries(DOCUMENTS)) walk(schema, name, found);

/** A name's words, lower case: `withheldSeats` is `withheld`, `seats`. */
const words = (name: string): string[] =>
  name.split(/(?=[A-Z])|[^A-Za-z0-9]+/).map((word) => word.toLowerCase());
/** Whether `name` holds the words of `stem` in a row, a plural `s` on the last allowed. */
function holdsStem(name: string, stem: string): boolean {
  const [have, want] = [words(name), words(stem)];
  return have.some((_, at) =>
    want.every((word, offset) => {
      const word2 = have[at + offset];
      return word2 === word || (offset === want.length - 1 && word2 === `${word}s`);
    }),
  );
}
const unique = (list: readonly string[]): string[] => [...new Set(list)].sort();

/** Where a name breaks a rule below on purpose, each with its reason. */
const ALLOWED = {
  /** A picture's or recording's type is its media type. */
  camelCase: new Set([
    'meta.assets.type audio/ogg',
    'meta.assets.type image/png',
    'meta.assets.type image/webp',
  ]),
  stems: new Set([
    // A person plays the seat: the lobby's and the roster's word for it.
    'script.seats.control human',
    'script.lobby.offers.allowed human',
    // The menu lists of the game are named for a single player.
    'meta.listing.types singlePlayer',
    'meta.listing.types userSinglePlayer',
    // A separate map is named by the campaign and mission numbers its listing carries.
    'meta.listing.campaignMission campaignMission',
    'meta.listing.campaignMission.mission mission',
    'script.folders.rules.actions.map.mission mission',
    // The flags of a pair of seats: locked, hidden, without details, met without a word.
    'script.relationFlags relationFlags',
  ]),
  discriminators: new Set([
    // An asset is told apart by its media type.
    'meta.assets type',
    // A placed person of no people holds neither tribe nor job.
    'script.units noPeople',
  ]),
  /** Numbers whose unit their name or the format's units fix: a seat, a slot or row of a game table,
   *  an id or a version, a node (`hx`, `hy`), a hex (`range`), cells, bytes, lines and heads. */
  unitFree: new Set([
    ...['seat', 'a', 'b', 'from', 'to', 'attacker', 'victim', 'seer', 'seen', 'partner', 'raider'],
    ...['slot', 'condition', 'of', 'marker', 'infoLine', 'overlay', 'tint', 'sound', 'film', 'music', 'step'],
    ...['number', 'campaign', 'mission', 'revision', 'format', 'editorFormat', 'cell', 'level', 'size'],
    ...['hx', 'hy', 'range', 'width', 'height', 'bytes', 'lines', 'ships', 'hitpoints', 'seconds'],
    ...['count', 'amount', 'min', 'max', 'cap', 'target', 'limit', 'weight', 'secondNumber', 'peoplePerShip'],
    // A siege's guard in people, as the module names it beside its refill.
    ...['base', 'perSeatStep', 'perSeatMax'],
    // Weather in ten-thousandths of full, and a room's ore as a multiple of its authored amount.
    ...['density', 'oreYield'],
  ]),
  /** Lists named by a mass noun, or by what the set's members share. */
  lists: new Set([
    ...['terrain.fish', 'script.start.weather', 'script.units.stock', 'script.units.experience'],
    ...['script.units.behavior', 'script.folders.rules.actions.behavior', 'script.units.equipment.misc'],
    ...['script.modules.siege.jobMix', 'script.victory', 'script.computer', 'briefing.pages.layout'],
    ...[
      'script.lobby.hidden',
      'script.lobby.offers.allowed',
      'script.computer.switchedOff',
      'editor.intended',
    ],
  ]),
};
const named = (path: string, name: string) => `${path} ${name}`;
const allNames = (): (readonly [string, string])[] => [
  ...found.keys.map(({ path, key }) => [path, key] as const),
  ...found.values,
];

describe('the names of every document', () => {
  it('are camelCase, keys and values', () => {
    const paths = new Set(found.keys.map(({ path }) => path));
    const deep = [
      'terrain.objects.owners.seats.encoding',
      'script.modules.siege.porters.rangeNodes',
      'script.folders.rules.actions.withCaptain',
      'briefing.pages.converted.*.views.group',
      'editor.intended.target.cell',
    ];
    expect(
      deep.filter((path) => !paths.has(path)),
      'the walk reaches every document',
    ).toEqual([]);
    const wrong = allNames().filter(([, name]) => !/^[a-z][A-Za-z0-9]*$/.test(name));
    expect(
      unique(wrong.map(([path, name]) => named(path, name))).filter((name) => !ALLOWED.camelCase.has(name)),
    ).toEqual([]);
  });

  it('use no word of the original or of British spelling', () => {
    const BANNED = [
      'player',
      'human',
      'mission',
      'objectId',
      'flag',
      'pos',
      'landscape',
      'cutscene',
      'string',
    ];
    const SPELLING = ['colour', 'behaviour', 'diplomacy', 'unparsed'];
    const wrong = allNames().filter(([, name]) =>
      [...BANNED, ...SPELLING].some((stem) => holdsStem(name, stem)),
    );
    expect(
      unique(wrong.map(([path, name]) => named(path, name))).filter((name) => !ALLOWED.stems.has(name)),
    ).toEqual([]);
  });

  it('tell the members of a union apart by kind', () => {
    const others = found.discriminators
      .filter(([, key]) => key !== 'kind')
      .map(([path, key]) => named(path, key));
    expect(others.filter((name) => !ALLOWED.discriminators.has(name))).toEqual([]);
  });

  it('say the unit of a number', () => {
    const UNIT = /(Seconds|Pct|Nodes|People)$/;
    const bare = found.keys.filter(({ key, holds: kinds }) => kinds.has('number') && !UNIT.test(key));
    expect(unique(bare.map(({ key }) => key)).filter((key) => !ALLOWED.unitFree.has(key))).toEqual([]);
  });

  it('write a flag only as true, but for a field of a rule line, which is always written', () => {
    const LINES = /^script\.folders\.rules\.(conditions|actions)\./;
    const both = found.keys.filter(({ path, holds: kinds }) => kinds.has('boolean') && !LINES.test(path));
    expect(both.map(({ path }) => path)).toEqual([]);
  });

  it('name a list by a plural', () => {
    const lists = found.keys.filter(({ key, holds: kinds }) => kinds.has('array') && !key.endsWith('s'));
    expect(unique(lists.map(({ path }) => path)).filter((path) => !ALLOWED.lists.has(path))).toEqual([]);
  });
});
