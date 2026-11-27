import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type MapsIndexEntry, mapLobbySlots } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import type { ScriptDocument, Unit } from '@open-northland/data/map-format';
import { commitDocumentEdit, createHistory, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  attackWaves,
  commitEndingEdit,
  defeatOnDeath,
  objectiveWithReward,
  setEnding,
  shop,
} from '@open-northland/editor/rules';
import { hexDistanceBetween, type Simulation, systems } from '@open-northland/sim';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import {
  loadMapScript,
  loadTerrainMap,
  lowerMapTerrain,
  mapContentNamesOf,
} from '../../../src/content/map/loader.js';
import { MAX_INSTALLED_MAP_BYTES } from '../../../src/content/map-source/installed.js';
import { createMapSourceRegistry } from '../../../src/content/map-source/sources.js';
import { loweringRowsOf } from '../../../src/entries/editor/save/lowering-rows.js';
import { openMapForEditing } from '../../../src/entries/editor/save/open.js';
import { createMapSaver } from '../../../src/entries/editor/save/saver.js';
import { buildMapWorldFromInputs } from '../../../src/entries/map/world-inputs.js';
import { mapSession } from '../../../src/game/match/session-url.js';
import { directLink, storeRevision, watchedStorage } from '../../entries/editor/save/support.js';
import { contentDir, hasRealIr, loadContentUnderTest, mapsDir, rawIrUnderTest } from '../helpers.js';
import {
  createLog,
  eventsOfKind,
  fired,
  kill,
  missionTable,
  nodeOf,
  payTribute,
  personsOf,
  placeFinished,
  problems,
  run,
  SECOND,
  withMissionId,
} from '../playtest/drive.js';

/**
 * The rules a recipe or „Jak kończy się gra” writes are rules the game runs: a scenario opened in the
 * editor as a copy, its own rules taken out, the recipe written, saved into the web library and loaded
 * back through the game's own map source, then played headless until the rule fires and does what the
 * recipe promised.
 */

vi.mock('../../../src/content/map-source/index.js', async (original) => ({
  ...(await original<typeof import('../../../src/content/map-source/index.js')>()),
  findMapSource: async () => null,
  mapFetch: async () => async (path: string) => {
    const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
    return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 });
  },
}));

/** A 50 x 50 scenario: seat 0 a person's with 23 people, seat 1 a computer's with soldiers, seat 2 a
 *  computer's with nobody on the map. */
const MAP_ID = 'demo_mainmenu_10';
const COPY = {
  id: '6b7c8d9e-0f1a-4b2c-8d3e-4f5a6b7c8d9e',
  made: { release: 'dev', at: '2026-11-27T10:00:00Z' },
  pack: 'cd'.repeat(32),
};
const SAVED = { release: 'dev', at: '2026-11-27T10:30:00Z' };
const HUMAN = 0;
const ATTACKER = 1;
/** A wave every half minute of play, so the run sees two. */
const WAVE_SECONDS = 30;
const MEN = 3;
/** Seconds before the wave's time the run looks for a wave too early. */
const EARLY_SECONDS = 5;
/** Seconds the wave marches before the run measures how far it came. */
const MARCH_SECONDS = 15;
/** The shop's price in wood, and the men a reward brings. */
const PRICE = 5;
const REWARD_MEN = 2;
/** People the objective asks seat 0 to have, fewer than it starts with. */
const PEOPLE_ASKED = 5;
/** Seconds of play a run waits for a rule at most beyond its time: a check every 3 s, and the
 *  soldiers' deaths settling. */
const SLACK_SECONDS = 20;
const TIMEOUT_MS = 300_000;

/** The map opened as a copy with `edit` made on it, saved and loaded back as the game loads it, and the
 *  world the game builds of it for seat 0, its rules on. */
async function savedWorld(edit: (model: MapModel, history: History) => void): Promise<Simulation> {
  const ir = rawIrUnderTest() as ContentIr;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the IR under test has no ground rows');
  const opened = await openMapForEditing(MAP_ID, names, () => COPY);
  if (opened.model === null) throw new Error(`${MAP_ID} does not open in the editor: ${opened.why}`);
  const { model } = opened;
  edit(model, createHistory());
  const library = watchedStorage(MAX_INSTALLED_MAP_BYTES);
  const { store } = library.open();
  const saver = createMapSaver({
    model,
    stored: opened.stored,
    content: loweringRowsOf(ir),
    names,
    connect: () => directLink(library.open),
    desktopPort: () => null,
    stamp: () => SAVED,
    revision: storeRevision,
    copyTitle: async () => null,
  });
  expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY.id });
  const shipped = JSON.parse(
    readFileSync(resolve(contentDir(), 'maps-index.json'), 'utf8'),
  ) as MapsIndexEntry[];
  const registry = createMapSourceRegistry({
    shipped: async () => shipped,
    store: () => store,
    running: { build: null, pack: null, irVersion: IR_VERSION },
  });
  const fetchFile = await registry.fetchFor(COPY.id);
  const [terrain, lowered] = await Promise.all([
    loadTerrainMap(COPY.id, fetchFile),
    loadMapScript(COPY.id, ir, fetchFile),
  ]);
  if (terrain === null || lowered === null) throw new Error('the saved map does not load');
  const { merge } = await loadContentUnderTest();
  return buildMapWorldFromInputs({
    map: lowerMapTerrain(terrain, ir),
    ir,
    script: lowered.script,
    entities: lowered.entities,
    content: merge.content,
    session: mapSession(
      new URLSearchParams({ map: COPY.id, player: String(HUMAN), seed: '1' }),
      mapLobbySlots(lowered.script),
    ),
    missions: true,
    save: null,
  }).sim;
}

/** The map without its own rules, with every seat mortal and none allied at the start, so only what a
 *  test writes decides. */
function bare(model: MapModel): void {
  const { script } = model.main;
  const seats = script.seats.map(({ neverDies: _, ...seat }) => seat);
  const folders = [{ id: script.folders[0]?.id ?? 'f1', rules: [] }];
  const next: ScriptDocument = { ...script, seats, folders, relations: [] };
  model.setDocument(null, 'script', next, ['rules', 'seats']);
}

type Person = Extract<Unit, { readonly kind: 'person' }>;
const isPerson = (unit: Unit): unit is Person => unit.kind === 'person';

/** The first placed person of `seat`, of `job` where given. */
function unitOf(model: MapModel, seat: number, job?: string): Person {
  const found = model.main.script.units
    .filter(isPerson)
    .find((unit) => unit.seat === seat && (job === undefined || unit.job === job));
  if (found === undefined) throw new Error(`no person of seat ${seat} on the map`);
  return found;
}

/** Steps the world until mission `index` has fired `times` times or `seconds` of play went. */
function runUntil(
  sim: Simulation,
  log: ReturnType<typeof createLog>,
  index: number,
  times: number,
  seconds: number,
): void {
  for (let tick = 0; tick < seconds * SECOND && (sim.missionStatus()[index]?.fireCount ?? 0) < times; tick++)
    run(sim, log, 1);
}

describe.skipIf(!hasRealIr())('recipes saved from the editor', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it(
    '„Fale ataków”: a wave comes at its time and again at its interval, its men in the wave’s group',
    async () => {
      const { merge } = await loadContentUnderTest();
      const soldier = merge.content.jobs.find(
        (job) => systems.isFighterJobRow(job) && !systems.isHeroJobRow(job),
      );
      if (soldier === undefined) throw new Error('the content has no soldier');
      let number = 0;
      let target = { hx: 0, hy: 0 };
      const sim = await savedWorld((model, history) => {
        bare(model);
        const from = unitOf(model, ATTACKER);
        const to = unitOf(model, HUMAN);
        target = { hx: to.hx, hy: to.hy };
        const edit = attackWaves(
          model,
          {
            attacker: ATTACKER,
            tribe: from.tribe,
            troops: [{ job: soldier.id, amount: MEN }],
            spawn: { place: { kind: 'point', hx: from.hx, hy: from.hy }, label: 'Przystań' },
            target: { place: { kind: 'point', hx: to.hx, hy: to.hy }, label: 'Cel fal' },
            group: { label: 'Fala', members: [] },
            first: WAVE_SECONDS,
            interval: WAVE_SECONDS,
            waves: 'endless',
          },
          { folder: 'Fale ataków', wave: 'Fala', first: 'Pierwsza fala', numbered: (n) => `Fala ${n}` },
        );
        commitDocumentEdit(model, history, edit.edit);
        number = model.main.script.groups.at(-1)?.number ?? 0;
      });
      const log = createLog();
      const before = personsOf(sim, ATTACKER, soldier.id).length;
      // Nothing comes before the wave's time.
      run(sim, log, (WAVE_SECONDS - EARLY_SECONDS) * SECOND);
      expect(fired(sim, 0), missionTable(sim)).toBe(false);
      expect(personsOf(sim, ATTACKER, soldier.id).length).toBe(before);
      runUntil(sim, log, 0, 1, EARLY_SECONDS + SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(personsOf(sim, ATTACKER, soldier.id).length).toBe(before + MEN);
      const wave = withMissionId(sim, number);
      expect(wave).toHaveLength(MEN);
      // The wave marches on the target: its men stand nearer to it a while later.
      const distance = () =>
        wave.reduce((sum, man) => {
          const at = nodeOf(sim, man);
          return sum + hexDistanceBetween(at.hx, at.hy, target.hx, target.hy);
        }, 0);
      const start = distance();
      run(sim, log, MARCH_SECONDS * SECOND);
      expect(distance()).toBeLessThan(start);
      // The rule switches itself on again and the next wave comes an interval later.
      runUntil(sim, log, 0, 2, WAVE_SECONDS + SLACK_SECONDS);
      expect(sim.missionStatus()[0]?.fireCount, missionTable(sim)).toBe(2);
      expect(withMissionId(sim, number)).toHaveLength(2 * MEN);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Porażka po śmierci postaci”: once the character dies, its page shows and the seat loses',
    async () => {
      let number = 0;
      let page = '';
      const sim = await savedWorld((model, history) => {
        bare(model);
        const hero = unitOf(model, HUMAN, 'scout');
        const edit = defeatOnDeath(
          model,
          {
            hero: { label: 'Zwiadowca', members: [hero.id] },
            loser: HUMAN,
            page: { title: 'Koniec', body: 'Zwiadowca zginął.' },
          },
          { folder: 'Porażka po śmierci postaci', rule: 'Porażka', page: 'Porażka' },
        );
        commitDocumentEdit(model, history, edit.edit);
        number = model.main.script.groups.at(-1)?.number ?? 0;
        page = model.main.briefing.pages.at(-1)?.id ?? '';
      });
      const log = createLog();
      run(sim, log, SECOND * SLACK_SECONDS);
      expect(fired(sim, 0), 'the character still lives, so the rule waits').toBe(false);
      kill(sim, log, withMissionId(sim, number), 'the character falls');
      runUntil(sim, log, 0, 1, SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(eventsOfKind(log, 'missionCutscene').map((event) => `pg${event.page}`)).toEqual([page]);
      expect(eventsOfKind(log, 'playerDefeated').map((event) => event.player)).toContain(HUMAN);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Pokonanie rywali”: once every rival is out, the person’s seat wins',
    async () => {
      const sim = await savedWorld((model, history) => {
        bare(model);
        commitEndingEdit(
          model,
          history,
          setEnding(model.meta, model.main.script, { choice: 'eliminate' }, 'Pokonanie rywali'),
        );
      });
      const log = createLog();
      // Past the death check's grace seat 2, which has nobody, is out; seat 1 still stands.
      run(sim, log, systems.MATCH_DEATH_GRACE_TICKS + 2 * systems.MATCH_DEATH_CHECK_INTERVAL_TICKS);
      expect(fired(sim, 0), 'a rival stands, so the match goes on').toBe(false);
      kill(sim, log, personsOf(sim, ATTACKER), 'the rival falls');
      runUntil(sim, log, 0, 1, SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(eventsOfKind(log, 'playerWon').map((event) => event.player)).toEqual([HUMAN]);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Sklep”: the tribute opens with its price at the start, and its payment brings the reward',
    async () => {
      const soldier = await soldierJob();
      let slot = 0;
      let near = { hx: 0, hy: 0 };
      const sim = await savedWorld((model, history) => {
        bare(model);
        const buyer = unitOf(model, HUMAN);
        near = { hx: buyer.hx, hy: buyer.hy };
        const edit = shop(
          model,
          {
            buyer: HUMAN,
            seller: ATTACKER,
            text: 'Wojsko za drewno',
            price: [{ good: 'wood', amount: PRICE }],
            reward: {
              kind: 'units',
              tribe: buyer.tribe,
              job: soldier,
              amount: REWARD_MEN,
              point: { place: { kind: 'point', hx: buyer.hx, hy: buyer.hy }, label: 'Brama' },
            },
            repeat: false,
          },
          { folder: 'Sklep', opening: 'Sklep otwarty', paid: 'Sklep', tribute: 'Sklep' },
        );
        commitDocumentEdit(model, history, edit.edit);
        slot = model.main.script.tributes.at(-1)?.slot ?? 0;
      });
      const log = createLog();
      run(sim, log, SECOND);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(fired(sim, 1), 'the shop waits for its payment').toBe(false);
      placeFinished(sim, log, HUMAN, 'stock_00', near.hx, near.hy, { ignoreGate: true });
      const before = personsOf(sim, HUMAN, soldier).length;
      payTribute(sim, log, HUMAN, slot);
      runUntil(sim, log, 1, 1, SLACK_SECONDS);
      expect(fired(sim, 1), missionTable(sim)).toBe(true);
      expect(personsOf(sim, HUMAN, soldier).length).toBe(before + REWARD_MEN);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Cel z nagrodą”: the objective shows, and once met the reward comes',
    async () => {
      const soldier = await soldierJob();
      const sim = await savedWorld((model, history) => {
        bare(model);
        const at = unitOf(model, HUMAN);
        const edit = objectiveWithReward(
          model,
          {
            player: HUMAN,
            text: 'Miej pięciu mieszkańców',
            ask: { kind: 'people', amount: PEOPLE_ASKED },
            reward: {
              kind: 'units',
              tribe: at.tribe,
              job: soldier,
              amount: REWARD_MEN,
              point: { place: { kind: 'point', hx: at.hx, hy: at.hy }, label: 'Nagroda' },
            },
            page: null,
          },
          { folder: 'Cel z nagrodą', rule: 'Cel', page: 'Cel spełniony' },
        );
        commitDocumentEdit(model, history, edit.edit);
      });
      const log = createLog();
      expect(sim.missionStatus()[0]?.visible).toBe(true);
      const before = personsOf(sim, HUMAN, soldier).length;
      runUntil(sim, log, 0, 1, SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(personsOf(sim, HUMAN, soldier).length).toBe(before + REWARD_MEN);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );
});

/** The first soldiers' trade of the content under test. */
async function soldierJob(): Promise<string> {
  const { merge } = await loadContentUnderTest();
  const soldier = merge.content.jobs.find(
    (job) => systems.isFighterJobRow(job) && !systems.isHeroJobRow(job),
  );
  if (soldier === undefined) throw new Error('the content has no soldier');
  return soldier.id;
}
