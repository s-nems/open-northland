import { peopleTable } from '@open-northland/data';
import { assetIdOf } from '../../src/assets.js';
import type { MapContentNames } from '../../src/content/names.js';
import type { MapAssetFile, MapFiles } from '../../src/files.js';
import { encodeIndexSet, encodeLane } from '../../src/terrain/lanes.js';
import type { FindingPlace } from '../../src/validate/findings.js';
import { validateMap } from '../../src/validate/validate.js';
import { MAP_FORMAT_VERSION } from '../../src/version.js';
import { peopleRows } from '../support/people-rows.js';

export const MAP = '0b8f6a52-3c1d-4e7a-9f2b-6d5c4e3a2b1c';
export const PACK = 'c0ffee'.padEnd(64, '0');
const EMPTY = encodeLane([]);
const NO_INDEXES = encodeIndexSet([]);
/** The map's side in cells; its lattice is twice that in nodes. */
const SIDE = 2;
const CELLS = SIDE * SIDE;
const cells = (value: number) => encodeLane(new Array<number>(CELLS).fill(value));

const TRIBES = ['viking', 'saracen', 'bears', 'werewolf'];
const JOBS = ['carrier', 'civilian', 'child_male', 'soldier_unarmed', 'soldier_sword', 'hero_unarmed'];
const GOODS = ['wood', 'stone', 'shoes', 'mead', 'armor_leather', 'sword_short'];
const VEHICLES = ['handcart'];

/** The names of a small data pack: two peoples that fight a short sword as swordsmen, an animal and a
 *  monster. */
export const NAMES: MapContentNames = {
  tribes: TRIBES,
  species: ['bears'],
  monsters: ['werewolf'],
  jobs: JOBS,
  people: peopleTable(
    peopleRows({
      tribes: TRIBES,
      animals: ['bears'],
      monsters: ['werewolf'],
      jobs: JOBS,
      goods: GOODS,
      vehicles: VEHICLES,
      classes: { sword_short: 'soldier_sword' },
    }),
  ),
  goods: GOODS,
  vehicles: VEHICLES,
  buildings: ['headquarters', 'home'],
  experienceTracks: ['smith_general'],
  palettes: ['vik_man_base'],
  buildingSets: ['viking', 'frank'],
  buildingLooks: [
    { set: 'viking', houseType: 'headquarters', variant: 'ship', stages: 2 },
    { set: 'viking', houseType: 'headquarters', variant: 'hall', stages: 1 },
    { set: 'viking', houseType: 'home', stages: 1 },
    { set: 'frank', houseType: 'home', stages: 3 },
  ],
  landscape: ['tree 01', 'chest wooden'],
  chests: ['chest wooden'],
  patterns: ['meadow 01'],
  transitions: ['meadow 1'],
  materials: ['meadow green'],
  equipment: {
    goods: [
      { good: 'shoes', slot: 'boots' },
      { good: 'mead', slot: 'misc' },
      { good: 'armor_leather', slot: 'armor' },
      { good: 'sword_short', slot: 'weapon' },
    ],
    holders: [
      { job: 'carrier', goods: ['shoes', 'mead'] },
      { job: 'soldier_sword', goods: ['shoes', 'mead', 'armor_leather'] },
    ],
  },
  bodies: ['carrier', 'civilian', 'soldier_unarmed', 'soldier_sword', 'hero_unarmed'],
  aliases: {},
};

type Fields = Readonly<Record<string, unknown>>;
const header = (document: string, subMap?: string) => ({
  document,
  format: MAP_FORMAT_VERSION,
  map: MAP,
  ...(subMap === undefined ? {} : { subMap }),
});

/** A 2 x 2 meadow with nothing on it. */
export function terrain(fields: Fields = {}, subMap?: string) {
  return {
    header: header('terrain', subMap),
    width: SIDE,
    height: SIDE,
    materials: { names: ['meadow green'], cells: cells(0) },
    ground: { names: ['meadow 01'], a: cells(0), b: cells(0) },
    transitions: {
      names: [],
      layers: [
        { a: cells(0), b: cells(0) },
        { a: cells(0), b: cells(0) },
      ],
    },
    elevation: cells(0),
    shade: { cells: NO_INDEXES, values: EMPTY },
    roughness: { nodes: NO_INDEXES, values: EMPTY },
    roads: { nodes: NO_INDEXES },
    objects: {
      names: [],
      nodes: NO_INDEXES,
      types: EMPTY,
      levels: EMPTY,
      owners: { nodes: NO_INDEXES, seats: EMPTY },
      chests: [],
    },
    fish: [],
    picks: { transitions: NO_INDEXES },
    ...fields,
  };
}

export const SEAT = { seat: 0, control: 'human', tribe: 'viking', color: 'blue' };
export const PERSON = { id: 'u1', kind: 'person', hx: 1, hy: 1, seat: 0, profession: 'carrier' };
/** A swordsman of the seat's people. */
export const SWORDSMAN = { ...PERSON, profession: 'soldier', equipment: { weapon: 'sword_short' } };

/** One person seat with one carrier and an empty folder. */
export function script(fields: Fields = {}, subMap?: string) {
  return {
    header: header('script', subMap),
    seats: [SEAT],
    victory: [],
    relations: [],
    relationFlags: [],
    start: { papers: [], bans: [], weather: [] },
    places: [],
    groups: [],
    signals: [],
    tributes: [],
    folders: [{ id: 'f1', rules: [] }],
    computer: [],
    units: [PERSON],
    families: [],
    ...fields,
  };
}

/** A rule with the given lines that fires at once. */
export function rule(
  id: string,
  conditions: readonly Fields[],
  actions: readonly Fields[],
  fields: Fields = {},
) {
  return { id, active: true, require: 'all', conditions, actions, ...fields };
}

/** A script whose one folder holds `rules`. */
export function scriptWithRules(rules: readonly Fields[], fields: Fields = {}, subMap?: string) {
  return script({ folders: [{ id: 'f1', rules }], ...fields }, subMap);
}

const STAMP = { release: '0.9.0', at: '2026-01-02T03:04:05Z' };

export function meta(fields: Fields = {}) {
  return {
    header: header('meta'),
    identity: { revision: 1, created: STAMP, saved: STAMP },
    title: { pol: 'Dolina' },
    language: 'pol',
    checkedAgainst: { pack: PACK },
    origin: { kind: 'editor' },
    listing: { types: ['userSinglePlayer'] },
    subMaps: [],
    assets: [],
    ...fields,
  };
}

/** The meta document of a skirmish: listed for multiplayer, which a lobby table needs. */
export const multiplayerMeta = () => meta({ listing: { types: ['userSinglePlayer', 'userMultiplayer'] } });

/** The meta document of a converted original from `folder`: no stamps and no checked pack. */
export function originalMeta(folder?: string) {
  const { checkedAgainst: _checked, ...made } = meta();
  const origin = folder === undefined ? { kind: 'original' } : { kind: 'original', folder };
  return { ...made, identity: { revision: 1 }, origin };
}

export const textsDocument = (texts: Fields = {}, subMap?: string) => ({
  header: header('texts', subMap),
  texts,
});
export const briefing = (pages: readonly Fields[] = [], subMap?: string) => ({
  header: header('briefing', subMap),
  pages,
});

/** A sub-map's four documents, valid and empty of rules. */
export function subMap(id: string, documents: Fields = {}) {
  return {
    terrain: terrain({}, id),
    script: script({}, id),
    texts: textsDocument({}, id),
    briefing: briefing([], id),
    ...documents,
  };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const OGG_SIGNATURE = [0x4f, 0x67, 0x67, 0x53];
const EBML_SIGNATURE = [0x1a, 0x45, 0xdf, 0xa3];
const WEBVTT_SIGNATURE = [...'WEBVTT'].map((char) => char.charCodeAt(0));
/** A picture's sides in px, as its header chunk and its meta row give them. */
export const PICTURE_SIDE = 4;
/** A fixture file's length: a PNG's header chunk and a byte past it to mark the file. */
const FILE_BYTES = 32;

/** The PNG header chunk after the signature: its length and type, then width and height. */
const IHDR_LENGTH_AT = 8;
export const IHDR_TYPE_AT = 12;
const IHDR_WIDTH_AT = 16;
const IHDR_HEIGHT_AT = 20;
const IHDR_END = 24;
const IHDR_BYTES = 13;

/** The signature and header chunk of a PNG `width` by `height` px, its first bytes. */
export function pngHead(width: number, height: number): Uint8Array {
  const head = new Uint8Array(IHDR_END);
  const view = new DataView(head.buffer);
  head.set(PNG_SIGNATURE);
  view.setUint32(IHDR_LENGTH_AT, IHDR_BYTES);
  head.set(new TextEncoder().encode('IHDR'), IHDR_TYPE_AT);
  view.setUint32(IHDR_WIDTH_AT, width);
  view.setUint32(IHDR_HEIGHT_AT, height);
  return head;
}

/** A picture file of `length` bytes, the last telling two pictures apart, with its meta row. */
export function picture(mark: number, length = FILE_BYTES) {
  const size = { width: PICTURE_SIDE, height: PICTURE_SIDE };
  return asset('image/png', [...pngHead(PICTURE_SIDE, PICTURE_SIDE)], mark, length, size);
}

export function recording(mark: number, length = FILE_BYTES) {
  return asset('audio/ogg', OGG_SIGNATURE, mark, length, {});
}

/** A film whose poster is `poster` and whose subtitles in each language are `subtitles`. */
export function film(mark: number, poster: string, subtitles?: Readonly<Record<string, string>>) {
  return asset('video/webm', EBML_SIGNATURE, mark, FILE_BYTES, {
    poster,
    ...(subtitles === undefined ? {} : { subtitles }),
  });
}

export function subtitles(mark: number) {
  return asset('text/vtt', WEBVTT_SIGNATURE, mark, FILE_BYTES, {});
}

function asset(
  type: MapAssetFile['type'],
  signature: readonly number[],
  mark: number,
  length: number,
  size: Fields,
) {
  const bytes = new Uint8Array(length);
  bytes.set(signature);
  bytes[length - 1] = mark;
  const id = assetIdOf(bytes);
  return { id, file: { type, bytes }, row: { id, type, bytes: length, ...size } };
}

/** The documents of a map as values, before they become files. */
export interface Draft {
  terrain: unknown;
  script: unknown;
  meta: unknown;
  texts: unknown;
  briefing: unknown;
  subMaps: Record<string, Fields>;
  assets: Record<string, MapAssetFile> | null;
}

/** A valid map a person can play, changed by `fields`. */
export function draft(fields: Partial<Draft> = {}): Draft {
  return {
    terrain: terrain(),
    script: script(),
    meta: meta(),
    texts: textsDocument(),
    briefing: briefing(),
    subMaps: {},
    assets: {},
    ...fields,
  };
}

/** The files a store holds for `map`: each document as JSON text. */
export function filesOf(map: Draft): MapFiles {
  const text = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
  const texts = (documents: Fields) =>
    Object.fromEntries(Object.entries(documents).map(([kind, value]) => [kind, text(value)]));
  const { subMaps, assets, ...documents } = map;
  return {
    copy: 'whole',
    documents: texts(documents),
    subMaps: new Map(Object.entries(subMaps).map(([id, sub]) => [id, texts(sub)])),
    assets: assets === null ? null : new Map(Object.entries(assets)),
  };
}

/** The refusals of `map`, each as `reason @ place`: the sub-map and document, then the path's parts
 *  joined by dots. */
export function refusalsOf(map: Draft): string[] {
  const result = validateMap(filesOf(map), NAMES);
  return result.ok ? [] : result.refusals.map((refusal) => `${refusal.reason} @ ${placeOf(refusal)}`);
}

/** The warnings of `map`, written as {@link refusalsOf} writes refusals. */
export function warningsOf(map: Draft): string[] {
  return validateMap(filesOf(map), NAMES).warnings.map(
    (warning) => `${warning.warning} @ ${placeOf(warning)}`,
  );
}

function placeOf(place: FindingPlace): string {
  const document = [place.subMap, place.document].filter((part) => part !== null).join('/');
  return [document, place.path.join('.')].filter((part) => part !== '').join(' ');
}
