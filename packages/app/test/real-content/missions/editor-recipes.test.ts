import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { loadMapScript, loadTerrainMap } from '@open-northland/content/map/loader';
import { MAX_INSTALLED_MAP_BYTES } from '@open-northland/content/map-source/installed';
import { createMapSourceRegistry } from '@open-northland/content/map-source/sources';
import {
  HALF_CELLS_PER_CELL,
  hexDistanceBetween,
  type MapsIndexEntry,
  mapLobbySlots,
  type PeopleIndex,
  type PlayedPair,
  peopleIndex,
} from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { commitDocumentEdit, createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, NO_OBJECT } from '@open-northland/editor/model';
import { pairOfUnit } from '@open-northland/editor/objects';
import {
  attackWaves,
  attitudeChange,
  buttonReward,
  chestReward,
  commitEndingEdit,
  commitRecipe,
  defeatOnDeath,
  followUp,
  LANDING_REACH,
  NO_OUTCOME,
  objective,
  openPath,
  reinforcements,
  setEnding,
  takeOver,
  tributeReward,
} from '@open-northland/editor/rules';
import type { Rule, ScriptDocument, TextId, Unit } from '@open-northland/map-format';
import { idNumber, loweringRowsOf, seatTribes } from '@open-northland/map-format';
import { components, FOG_STATE, type Simulation, systems } from '@open-northland/sim';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMapForEditing } from '../../../../editor-ui/src/save/open.js';
import { createMapSaver } from '../../../../editor-ui/src/save/saver.js';
import { directLink, storeRevision, watchedStorage } from '../../../../editor-ui/test/save/support.js';
import {
  contentDir,
  hasRealIr,
  loadContentUnderTest,
  rawIrUnderTest,
  servedContentFile,
} from '../helpers.js';
import {
  admin,
  createLog,
  eventsOfKind,
  fired,
  kill,
  missionTable,
  nodeOf,
  order,
  payTribute,
  personsOf,
  placeFinished,
  problems,
  run,
  SECOND,
  teleport,
  withMissionId,
} from '../playtest/drive.js';

/**
 * The rules a recipe or „Jak kończy się gra” writes are rules the game runs: a scenario opened in the
 * editor as a copy, its own rules taken out, the recipe written, saved into the web library and loaded
 * back through the game's own map source, then played headless until the rule fires and does what the
 * recipe promised.
 */

vi.mock('@open-northland/content/map-source/index', async (original) => {
  return {
    ...(await original<typeof import('@open-northland/content/map-source/index')>()),
    findMapSource: async () => null,
    mapFetch: async () => servedContentFile,
    // A shipped map's store holds no editor's document.
    servedMap: async () => ({ fetch: servedContentFile, editorDocument: false, rules: null }),
  };
});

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
const ENDING_NAMES = { folder: 'Pokonanie rywali', group: (seat: number) => `Główny budynek: gracz ${seat}` };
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
/** The time the timed recipes below wait, half a minute of play. */
const TIMED_SECONDS = 30;
/** Hexes round a point an area of a recipe reaches. */
const AREA_RANGE = 3;
/** A scenario with a crossing by sea its own rules make: men on a shore (`p10`), a ship's berth by it
 *  (`p11`), and a shore to land on across the water (`p12`). */
const SEA_MAP_ID = 'mroczny_swiat';
const SEA = { board: 'p10', at: 'p11', arrival: 'p12' } as const;
/** A seat of that map the computer plays. */
const SEA_COMPUTER = 3;
/** The small ship, its seats beside the commander's, and how long the crossing may take at most. */
const SHIP = 'ship_small';
const SHIP_SEATS = 19;
const CROSSING_SECONDS = 240;
/** What the reinforcements recipe names its folder, rules, page, groups and area. */
const REINFORCEMENT_NAMES = {
  folder: 'Posiłki',
  rule: 'Posiłki',
  page: 'Posiłki',
  men: 'Posiłki',
  ship: 'Statek posiłków',
  ashore: 'Posiłki wysiadają',
  arrived: 'Posiłki przybyły',
  landing: 'Przybycie posiłków',
};
/** A cell node in the map's far corner, out of sight of every seat's people, who stand round its middle. */
const FAR = { hx: 84, hy: 84 } as const;
/** Objects a passage removes one by one, and hexes from the arrival point the reinforcements stand. */
const PASSAGE_OBJECTS = 2;
const ARRIVAL_HEXES = 6;
/** The wooden chest's graphic, and the hexes from a person of seat 0 the chest recipe first tries. */
const CHEST_GRAPHIC = 'chest wooden';
const CHEST_DISTANCE = 3;

/** Map `mapId` opened as a copy with `edit` made on it, saved and loaded back as the game loads it, and
 *  the world the game builds of it for seat 0, its rules on. */
async function savedWorld(
  edit: (model: MapModel, history: History) => void,
  mapId: string = MAP_ID,
): Promise<Simulation> {
  const ir = rawIrUnderTest() as ContentIr;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the IR under test has no ground rows');
  const opened = await openMapForEditing(mapId, names, () => COPY);
  if (opened.model === null) throw new Error(`${mapId} does not open in the editor: ${opened.why}`);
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

/** The people table of the content under test. */
function contentPeople(): PeopleIndex {
  const names = mapContentNamesOf(rawIrUnderTest() as ContentIr);
  if (names === null) throw new Error('the IR under test has no ground rows');
  return peopleIndex(names.people);
}

/** A placed person with the people and the job the content plays him as. */
type Person = Pick<Unit, 'id' | 'hx' | 'hy'> & PlayedPair;

/** The first placed person of a people of `seat`, played as `job` where given. */
function unitOf(model: MapModel, seat: number, job?: string): Person {
  const people = contentPeople();
  const { script } = model.main;
  const seatTribe = seatTribes(script)(seat);
  for (const unit of script.units) {
    if (unit.kind !== 'person' || unit.seat !== seat) continue;
    const pair = pairOfUnit(unit, seatTribe, people);
    if (pair !== undefined && (job === undefined || pair.job === job))
      return { id: unit.id, hx: unit.hx, hy: unit.hy, ...pair };
  }
  throw new Error(`no person of seat ${seat} on the map`);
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
      const soldier = merge.content.jobs.find((job) => systems.isSoldierJob(merge.content, job.typeId));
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
          null,
          {
            attacker: ATTACKER,
            tribe: from.tribe,
            troops: [{ job: soldier.id, amount: MEN }],
            spawn: { place: { kind: 'point', hx: from.hx, hy: from.hy }, label: 'Przystań' },
            target: { place: { kind: 'point', hx: to.hx, hy: to.hy }, label: 'Cel fal' },
            group: { label: 'Fala', members: [] },
            first: WAVE_SECONDS,
            pace: 'time',
            interval: WAVE_SECONDS,
            waves: 'endless',
          },
          {
            folder: 'Fale ataków',
            wave: 'Fala',
            first: 'Pierwsza fala',
            numbered: (n) => `Fala ${n}`,
            armed: (job) => `Fala: ${job}`,
          },
          contentPeople(),
        );
        commitDocumentEdit(model, history, edit.edit);
        const made = model.main.script.groups.at(-1);
        number = made === undefined ? 0 : idNumber(made.id);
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
          null,
          {
            hero: { label: 'Zwiadowca', members: [hero.id] },
            loser: HUMAN,
            page: { title: 'Koniec', body: 'Zwiadowca zginął.' },
          },
          { folder: 'Porażka po śmierci postaci', rule: 'Porażka', page: 'Porażka' },
        );
        commitDocumentEdit(model, history, edit.edit);
        const made = model.main.script.groups.at(-1);
        number = made === undefined ? 0 : idNumber(made.id);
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
          setEnding(model.editor, model.main.script, { choice: 'eliminate' }, ENDING_NAMES),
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
    '„Trybut: zapłać i dostań”: the tribute opens with its price at the start, and its payment brings the reward',
    async () => {
      const soldier = await soldierJob();
      let slot = 0;
      let near = { hx: 0, hy: 0 };
      const sim = await savedWorld((model, history) => {
        bare(model);
        const buyer = unitOf(model, HUMAN);
        near = { hx: buyer.hx, hy: buyer.hy };
        const edit = tributeReward(
          model,
          null,
          {
            trigger: { kind: 'start' },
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
          { folder: 'Trybut', opening: 'Trybut otwarty', paid: 'Trybut zapłacony', tribute: 'Trybut' },
          contentPeople(),
        );
        commitDocumentEdit(model, history, edit.edit);
        const tribute = model.main.script.tributes.at(-1);
        slot = tribute === undefined ? 0 : idNumber(tribute.id);
      });
      const log = createLog();
      run(sim, log, SECOND);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(fired(sim, 1), 'the tribute waits for its payment').toBe(false);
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
    'shows the player a button and gives the units of each press on its own tick',
    async () => {
      const soldier = await soldierJob();
      let near = { hx: 0, hy: 0 };
      const sim = await savedWorld((model, history) => {
        bare(model);
        const presser = unitOf(model, HUMAN);
        near = { hx: presser.hx, hy: presser.hy };
        const edit = buttonReward(
          model,
          null,
          {
            player: HUMAN,
            trigger: { kind: 'start' },
            text: 'Wezwij posiłki',
            icon: 'horn',
            pinned: true,
            reward: {
              kind: 'units',
              tribe: presser.tribe,
              job: soldier,
              amount: REWARD_MEN,
              point: { place: { kind: 'point', hx: near.hx, hy: near.hy }, label: 'Brama' },
            },
            repeat: true,
            cooldownSeconds: null,
          },
          { folder: 'Przycisk', opening: 'Przycisk pokazany', pressed: 'Przycisk kliknięty' },
          contentPeople(),
        );
        commitDocumentEdit(model, history, edit.edit);
      });
      const log = createLog();
      run(sim, log, SECOND);
      const [shown] = sim.shownButtons(HUMAN);
      expect(shown, missionTable(sim)).toMatchObject({ icon: 'horn', pinned: true, locked: false });
      const before = personsOf(sim, HUMAN, soldier).length;
      for (const presses of [1, 2]) {
        order(sim, HUMAN, { kind: 'pressButton', player: HUMAN, button: shown?.button ?? 0 });
        run(sim, log, 1);
        expect(personsOf(sim, HUMAN, soldier).length).toBe(before + presses * REWARD_MEN);
      }
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Cel do wykonania”: the objective shows, and once met the reward comes',
    async () => {
      const soldier = await soldierJob();
      const sim = await savedWorld((model, history) => {
        bare(model);
        const at = unitOf(model, HUMAN);
        const edit = objective(
          model,
          null,
          {
            player: HUMAN,
            text: 'Miej pięciu mieszkańców',
            active: true,
            ask: { kind: 'people', amount: PEOPLE_ASKED },
            reward: {
              kind: 'units',
              tribe: at.tribe,
              job: soldier,
              amount: REWARD_MEN,
              point: { place: { kind: 'point', hx: at.hx, hy: at.hy }, label: 'Nagroda' },
            },
            after: { next: null, page: null },
          },
          { folder: 'Cel do wykonania', rule: 'Cel', page: 'Cel spełniony' },
          contentPeople(),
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

  it(
    '„Cel do wykonania” of a place reached: once someone of the seat stands in the area, the next objective shows and the page opens',
    async () => {
      let page = '';
      const sim = await savedWorld((model, history) => {
        bare(model);
        // The next objective is off at the start and has a text for the mission objectives: any of the map's.
        const [text] = Object.keys(model.main.texts.texts) as TextId[];
        const next: Rule = {
          id: 'r1',
          label: 'Następny cel',
          ...(text === undefined ? {} : { objective: text }),
          require: 'all',
          conditions: [{ kind: 'timePassed', seconds: TIMED_SECONDS }],
          actions: [],
        };
        const { script } = model.main;
        const folders = script.folders.map((folder) => ({ ...folder, rules: [next] }));
        model.setDocument(null, 'script', { ...script, folders }, ['rules']);
        const edit = objective(
          model,
          null,
          {
            player: HUMAN,
            text: '',
            active: true,
            ask: {
              kind: 'reached',
              who: { seat: HUMAN },
              area: { place: { kind: 'area', ...FAR, range: AREA_RANGE }, label: 'Obóz' },
            },
            reward: null,
            after: { next: next.id, page: { title: 'Na miejscu', body: 'Dotarłeś do obozu.' } },
          },
          { folder: 'Cel do wykonania', rule: 'Dotarcie', page: 'Dotarcie' },
          contentPeople(),
        );
        commitDocumentEdit(model, history, edit.edit);
        page = model.main.briefing.pages.at(-1)?.id ?? '';
      });
      const log = createLog();
      run(sim, log, SLACK_SECONDS * SECOND);
      expect(fired(sim, 1), 'nobody of seat 0 is there yet').toBe(false);
      expect(sim.missionStatus()[0]).toMatchObject({ active: false, visible: false });
      const [walker] = personsOf(sim, HUMAN);
      if (walker === undefined) throw new Error('seat 0 has nobody');
      const there = teleport(sim, log, [walker], FAR.hx, FAR.hy);
      expect(hexDistanceBetween(there.hx, there.hy, FAR.hx, FAR.hy)).toBeLessThanOrEqual(AREA_RANGE);
      runUntil(sim, log, 1, 1, SLACK_SECONDS);
      expect(fired(sim, 1), missionTable(sim)).toBe(true);
      expect(eventsOfKind(log, 'missionCutscene').map((event) => `pg${event.page}`)).toEqual([page]);
      // The next objective is on and listed, and its own clock runs from now.
      expect(sim.missionStatus()[0]).toMatchObject({ active: true, visible: true });
      runUntil(sim, log, 0, 1, TIMED_SECONDS + SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Wiadomość po czasie” with a reveal: after its time the area is revealed to the seat',
    async () => {
      const centre = FAR;
      const sim = await savedWorld((model, history) => {
        bare(model);
        const area = { place: { kind: 'area', ...centre, range: AREA_RANGE }, label: 'Obóz' } as const;
        const edit = followUp(
          model,
          null,
          {
            trigger: { kind: 'time', seconds: TIMED_SECONDS },
            after: { ...NO_OUTCOME, reveal: { player: HUMAN, area } },
          },
          { folder: 'Wiadomość po czasie', rule: 'Odkrycie', page: 'Odkrycie' },
        );
        commitDocumentEdit(model, history, edit.edit);
      });
      const log = createLog();
      admin(sim, { kind: 'setFogMode', mode: components.FOG_MODE.CLASSIC });
      const cell = () =>
        sim.fog?.stateAt(HUMAN, centre.hx / HALF_CELLS_PER_CELL, centre.hy / HALF_CELLS_PER_CELL);
      run(sim, log, (TIMED_SECONDS - EARLY_SECONDS) * SECOND);
      expect(fired(sim, 0), missionTable(sim)).toBe(false);
      expect(cell()).toBe(FOG_STATE.UNEXPLORED);
      runUntil(sim, log, 0, 1, EARLY_SECONDS + SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(cell()).toBe(FOG_STATE.VISIBLE);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Gdy zadziała inna reguła”: a follow-up waits until the rule it names has fired, not from the start',
    async () => {
      const sim = await savedWorld((model, history) => {
        bare(model);
        const first: Rule = {
          id: 'r1',
          label: 'Po pół minucie',
          active: true,
          require: 'all',
          conditions: [{ kind: 'timePassed', seconds: TIMED_SECONDS }],
          actions: [],
        };
        const { script } = model.main;
        const folders = script.folders.map((folder) => ({ ...folder, rules: [first] }));
        model.setDocument(null, 'script', { ...script, folders }, ['rules']);
        const edit = followUp(
          model,
          null,
          {
            trigger: { kind: 'rule', rule: first.id },
            after: { ...NO_OUTCOME, reveal: { player: HUMAN, area: 'wholeMap' } },
          },
          { folder: 'Gracz pokonany', rule: 'Odkrycie', page: 'Odkrycie' },
        );
        commitDocumentEdit(model, history, edit.edit);
      });
      const log = createLog();
      run(sim, log, (TIMED_SECONDS - EARLY_SECONDS) * SECOND);
      expect([fired(sim, 0), fired(sim, 1)], missionTable(sim)).toEqual([false, false]);
      runUntil(sim, log, 1, 1, EARLY_SECONDS + SLACK_SECONDS);
      expect([fired(sim, 0), fired(sim, 1)], missionTable(sim)).toEqual([true, true]);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Zmiana stosunku”: after its time both seats are friendly toward each other, the attitude locked',
    async () => {
      const sim = await savedWorld((model, history) => {
        bare(model);
        const edit = attitudeChange(
          model,
          null,
          {
            player: HUMAN,
            other: ATTACKER,
            stance: 'friend',
            trigger: { kind: 'time', seconds: TIMED_SECONDS },
            lock: true,
            page: null,
          },
          { folder: 'Zmiana stosunku', rule: 'Zmiana stosunku', page: 'Zmiana stosunku' },
        );
        commitDocumentEdit(model, history, edit.edit);
      });
      const log = createLog();
      const stances = () => [
        components.diplomacyStance(sim.world, HUMAN, ATTACKER),
        components.diplomacyStance(sim.world, ATTACKER, HUMAN),
        components.diplomacyLocked(sim.world, HUMAN, ATTACKER),
      ];
      run(sim, log, (TIMED_SECONDS - EARLY_SECONDS) * SECOND);
      expect(stances()).not.toContain('friend');
      runUntil(sim, log, 0, 1, EARLY_SECONDS + SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(stances()).toEqual(['friend', 'friend', true]);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Wioska się przyłącza”: once the player reaches the village, everyone of the village is the player’s',
    async () => {
      const village = FAR;
      const sim = await savedWorld((model, history) => {
        bare(model);
        const edit = takeOver(
          model,
          null,
          {
            taken: { kind: 'all', village: ATTACKER },
            player: HUMAN,
            trigger: {
              kind: 'reached',
              who: { seat: HUMAN },
              area: { place: { kind: 'area', ...village, range: AREA_RANGE }, label: 'Wioska' },
            },
            after: { next: null, page: null },
          },
          { folder: 'Wioska się przyłącza', rule: 'Wioska się przyłącza', page: 'Wioska' },
        );
        commitDocumentEdit(model, history, edit.edit);
      });
      const log = createLog();
      run(sim, log, SLACK_SECONDS * SECOND);
      expect(fired(sim, 0), 'the player is not at the village yet').toBe(false);
      const ours = personsOf(sim, HUMAN).length;
      const theirs = personsOf(sim, ATTACKER).length;
      expect(theirs).toBeGreaterThan(0);
      const [walker] = personsOf(sim, HUMAN);
      if (walker === undefined) throw new Error('seat 0 has nobody');
      teleport(sim, log, [walker], village.hx, village.hy);
      runUntil(sim, log, 0, 1, SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect([personsOf(sim, ATTACKER).length, personsOf(sim, HUMAN).length]).toEqual([0, ours + theirs]);
      // Left with nothing, the village is out of the game once the death check has looked.
      expect(components.isPlayerDead(sim.world, ATTACKER)).toBe(false);
      run(sim, log, systems.MATCH_DEATH_GRACE_TICKS + 2 * systems.MATCH_DEATH_CHECK_INTERVAL_TICKS);
      expect(components.isPlayerDead(sim.world, ATTACKER)).toBe(true);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    'An unlock as the reward of „Cel do wykonania”: the seat may build a building it could not, ban lifted and discovered',
    async () => {
      const { merge } = await loadContentUnderTest();
      let house = '';
      let tribe = 0;
      const sim = await savedWorld((model, history) => {
        bare(model);
        const seat = model.main.script.seats.find((row) => row.seat === HUMAN);
        tribe = merge.content.tribes.find((row) => row.id === seat?.tribe)?.typeId ?? 0;
        house = merge.content.buildings.at(-1)?.id ?? '';
        // The map bans the house for the seat, so only the rule's lifting of the ban allows it.
        const { script } = model.main;
        const ban = { seat: HUMAN, kind: 'houseType', houseType: house } as const;
        const start = { ...script.start, bans: [...script.start.bans, ban] };
        model.setDocument(null, 'script', { ...script, start }, ['rules', 'seats']);
        const edit = objective(
          model,
          null,
          {
            player: HUMAN,
            text: '',
            active: true,
            ask: { kind: 'people', amount: PEOPLE_ASKED },
            reward: { kind: 'unlock', tribe: seat?.tribe ?? '', thing: { kind: 'house', houseType: house } },
            after: { next: null, page: null },
          },
          { folder: 'Cel do wykonania', rule: 'Odblokowanie', page: 'Odblokowanie' },
          contentPeople(),
        );
        commitDocumentEdit(model, history, edit.edit);
      });
      const log = createLog();
      const type = merge.content.buildings.find((row) => row.id === house)?.typeId ?? 0;
      const status = () => {
        const { allowed, enabled } = sim.unlockStatus('house', type, tribe, HUMAN);
        return { allowed, enabled };
      };
      expect(status().allowed).toBe(false);
      runUntil(sim, log, 0, 1, SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(status()).toEqual({ allowed: true, enabled: true });
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Otwórz przejście”: after its time the objects picked are gone from the map, and the others stay',
    async () => {
      let picked: { hx: number; hy: number }[] = [];
      const sim = await savedWorld((model, history) => {
        bare(model);
        picked = objectNodes(model).slice(0, PASSAGE_OBJECTS);
        const edit = openPath(
          model,
          null,
          {
            objects: {
              kind: 'points',
              points: picked.map((at) => ({ place: { kind: 'point', ...at }, label: 'Przejście' })),
              replacement: null,
            },
            trigger: { kind: 'time', seconds: TIMED_SECONDS },
            sound: null,
            page: null,
          },
          { folder: 'Otwórz przejście', rule: 'Przejście', page: 'Przejście' },
        );
        commitDocumentEdit(model, history, edit.edit);
      });
      const log = createLog();
      const ids = authoredAt(sim, picked);
      expect(ids).toHaveLength(PASSAGE_OBJECTS);
      run(sim, log, (TIMED_SECONDS - EARLY_SECONDS) * SECOND);
      expect(sim.landscapeEdits().removed.filter((id) => ids.includes(id))).toEqual([]);
      runUntil(sim, log, 0, 1, EARLY_SECONDS + SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(sim.landscapeEdits().removed).toEqual(ids.toSorted((a, b) => a - b));
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Posiłki” by land: after its time the seat gets its men at the arrival point and the camera goes there',
    async () => {
      const soldier = await soldierJob();
      let arrival = { hx: 0, hy: 0 };
      const sim = await savedWorld((model, history) => {
        bare(model);
        const at = unitOf(model, HUMAN);
        arrival = { hx: at.hx, hy: at.hy };
        const edit = reinforcements(
          model,
          null,
          {
            player: HUMAN,
            tribe: at.tribe,
            troops: [{ job: soldier, amount: REWARD_MEN }],
            arrival: { place: { kind: 'point', ...arrival }, label: 'Posiłki' },
            ship: null,
            trigger: { kind: 'time', seconds: TIMED_SECONDS },
            camera: true,
            page: null,
          },
          REINFORCEMENT_NAMES,
          contentPeople(),
        );
        commitDocumentEdit(model, history, edit.edit);
      });
      const log = createLog();
      const before = personsOf(sim, HUMAN, soldier);
      run(sim, log, (TIMED_SECONDS - EARLY_SECONDS) * SECOND);
      expect(personsOf(sim, HUMAN, soldier)).toHaveLength(before.length);
      runUntil(sim, log, 0, 1, EARLY_SECONDS + SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      const came = personsOf(sim, HUMAN, soldier).filter((man) => !before.includes(man));
      expect(came).toHaveLength(REWARD_MEN);
      for (const man of came) {
        const at = nodeOf(sim, man);
        expect(hexDistanceBetween(at.hx, at.hy, arrival.hx, arrival.hy)).toBeLessThanOrEqual(ARRIVAL_HEXES);
      }
      expect(eventsOfKind(log, 'missionCamera').map((event) => event.point)).toEqual([arrival]);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it.each([
    ['a person', HUMAN],
    ['the computer', SEA_COMPUTER],
  ])(
    '„Posiłki” by ship for %s: the men board the ship by its shore, cross and step ashore at the arrival, and then the page shows',
    async (_who, seat) => {
      const soldier = await soldierJob();
      let men = 0;
      let ship = 0;
      let page = '';
      let arrival = { hx: 0, hy: 0 };
      const sim = await savedWorld((model, history) => {
        bare(model);
        const landing = model.main.script.places.find((place) => place.id === SEA.arrival);
        if (landing?.kind !== 'point') throw new Error('the arrival is a point of the map');
        arrival = { hx: landing.hx, hy: landing.hy };
        const edit = reinforcements(
          model,
          null,
          {
            player: seat,
            tribe: model.main.script.seats.find((row) => row.seat === seat)?.tribe ?? '',
            troops: [{ job: soldier, amount: MEN }],
            arrival: { held: SEA.arrival },
            ship: { vehicleType: SHIP, seats: SHIP_SEATS, at: { held: SEA.at }, board: { held: SEA.board } },
            trigger: { kind: 'time', seconds: TIMED_SECONDS },
            camera: true,
            page: { title: 'Posiłki', body: 'Przypłynęli.' },
          },
          REINFORCEMENT_NAMES,
          contentPeople(),
        );
        commitDocumentEdit(model, history, edit.edit);
        const [people, vehicles] = model.main.script.groups.slice(-2);
        men = people === undefined ? 0 : idNumber(people.id);
        ship = vehicles === undefined ? 0 : idNumber(vehicles.id);
        page = model.main.briefing.pages.at(-1)?.id ?? '';
      }, SEA_MAP_ID);
      const log = createLog();
      runUntil(sim, log, 0, 1, TIMED_SECONDS + SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      const [vessel] = withMissionId(sim, ship).filter((entity) => sim.world.has(entity, components.Vehicle));
      if (vessel === undefined) throw new Error('no ship came');
      expect(components.ownerOf(sim.world, vessel)).toBe(seat);
      // People and vehicles count groups apart, so the soldiers are told from the commander by trade.
      const soldiers = new Set(personsOf(sim, seat, soldier));
      const crew = withMissionId(sim, men).filter((man) => soldiers.has(man));
      expect(crew).toHaveLength(MEN);
      // The camera and the page wait for the landing.
      expect(eventsOfKind(log, 'missionCutscene')).toEqual([]);
      expect(eventsOfKind(log, 'missionCamera')).toEqual([]);
      runUntil(sim, log, 2, 1, CROSSING_SECONDS);
      expect([fired(sim, 1), fired(sim, 2)], missionTable(sim)).toEqual([true, true]);
      // The arrival is seen as the ship brings them there: a rider stands where its ship stands.
      const docked = nodeOf(sim, vessel);
      expect(hexDistanceBetween(docked.hx, docked.hy, arrival.hx, arrival.hy)).toBeLessThanOrEqual(
        LANDING_REACH,
      );
      expect(eventsOfKind(log, 'missionCutscene').map((event) => `pg${event.page}`)).toEqual([page]);
      expect(eventsOfKind(log, 'missionCamera').map((event) => event.point)).toEqual([arrival]);
      // Then the ship moors and lets every man off onto the land by the arrival point.
      const landed = () =>
        crew.filter((man) => {
          if (sim.world.has(man, components.Rider)) return false;
          const at = nodeOf(sim, man);
          return hexDistanceBetween(at.hx, at.hy, arrival.hx, arrival.hy) <= LANDING_REACH;
        }).length;
      for (let tick = 0; tick < SLACK_SECONDS * SECOND && landed() < MEN; tick++) run(sim, log, 1);
      expect(landed()).toBe(MEN);
      // The ship's commander, numbered as the ship and apart from the men, stays aboard.
      const commanders = withMissionId(sim, ship).filter((entity) =>
        sim.world.has(entity, components.Person),
      );
      expect(men).not.toBe(ship);
      expect(commanders.map((entity) => sim.world.tryGet(entity, components.Rider)?.vehicle)).toEqual([
        vessel,
      ]);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '„Skrzynia z własną nagrodą”: the rule waits while the chest it laid stays closed, and opening it gives only the rule’s reward',
    async () => {
      const soldier = await soldierJob();
      let near = { hx: 0, hy: 0 };
      const sim = await savedWorld((model, history) => {
        bare(model);
        const opener = unitOf(model, HUMAN);
        near = freeNodeNear(model, opener);
        const edit = chestReward(
          model,
          null,
          {
            at: near,
            chest: { name: CHEST_GRAPHIC, stands: false, full: false },
            player: HUMAN,
            reward: {
              kind: 'units',
              tribe: opener.tribe,
              job: soldier,
              amount: REWARD_MEN,
              point: { place: { kind: 'point', ...near }, label: 'Skrzynia' },
            },
            after: { next: null, page: null },
          },
          { folder: 'Skrzynia', rule: 'Skrzynia otwarta', page: 'Skrzynia', place: 'Skrzynia' },
          contentPeople(),
        );
        commitRecipe(model, history, edit);
      });
      const log = createLog();
      run(sim, log, SLACK_SECONDS * SECOND);
      expect(fired(sim, 0), 'the chest is still closed').toBe(false);
      const chest = [...sim.world.query(components.Chest, components.Position)].find((entity) => {
        const at = nodeOf(sim, entity);
        return at.hx === near.hx && at.hy === near.hy;
      });
      if (chest === undefined) throw new Error('the recipe laid no chest');
      // Everyone of seat 0 is sent; the first grown one to arrive opens it, as a player's click would.
      const people = personsOf(sim, HUMAN);
      for (const entity of people) order(sim, HUMAN, { kind: 'openChest', entity, chest });
      runUntil(sim, log, 0, 1, SLACK_SECONDS);
      expect(fired(sim, 0), missionTable(sim)).toBe(true);
      expect(eventsOfKind(log, 'chestOpened')).toHaveLength(1);
      // The chest's own contents give nothing: the seat gains the rule's men and nobody else.
      expect(personsOf(sim, HUMAN).length).toBe(people.length + REWARD_MEN);
      expect(personsOf(sim, HUMAN, soldier).length).toBeGreaterThanOrEqual(REWARD_MEN);
      expect(problems(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );
});

/** A node of the main map a few hexes east of `unit` that holds no object and no unit. */
function freeNodeNear(
  model: MapModel,
  unit: { readonly hx: number; readonly hy: number },
): { hx: number; hy: number } {
  const { width, lanes } = model.main.terrain;
  const across = width * HALF_CELLS_PER_CELL;
  const taken = new Set(model.main.script.units.map((each) => `${each.hx},${each.hy}`));
  for (let hexes = CHEST_DISTANCE; hexes < CHEST_DISTANCE + AREA_RANGE; hexes++) {
    const hx = unit.hx + 2 * hexes;
    const hy = unit.hy;
    if (lanes.objectType[hy * across + hx] === NO_OBJECT && !taken.has(`${hx},${hy}`)) return { hx, hy };
  }
  throw new Error('no free node near the unit');
}

/** The nodes of the main map that hold a landscape object, in reading order. */
function objectNodes(model: MapModel): { hx: number; hy: number }[] {
  const { width, lanes } = model.main.terrain;
  const across = width * HALF_CELLS_PER_CELL;
  const nodes: { hx: number; hy: number }[] = [];
  lanes.objectType.forEach((type, node) => {
    if (type !== NO_OBJECT) nodes.push({ hx: node % across, hy: Math.floor(node / across) });
  });
  return nodes;
}

/** The authored ids of the world's landscape placements standing on `nodes`. */
function authoredAt(sim: Simulation, nodes: readonly { hx: number; hy: number }[]): number[] {
  const placements = sim.terrain?.landscapes?.placements;
  if (placements === undefined) throw new Error('the world has no landscape');
  const rows = Array.isArray(placements)
    ? placements
    : Array.from({ length: placements.length }, (_, at) => placements.at(at));
  return nodes.flatMap(({ hx, hy }) =>
    rows.filter((row) => row.hx === hx && row.hy === hy).map((row) => row.id),
  );
}

/** The first soldiers' trade of the content under test. */
async function soldierJob(): Promise<string> {
  const { merge } = await loadContentUnderTest();
  const soldier = merge.content.jobs.find((job) => systems.isSoldierJob(merge.content, job.typeId));
  if (soldier === undefined) throw new Error('the content has no soldier');
  return soldier.id;
}
