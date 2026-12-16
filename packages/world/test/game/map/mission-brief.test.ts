import type { Language } from '@open-northland/data';
import {
  type BriefingDocument,
  briefingVoices,
  type ConvertedBlock,
  MAP_FORMAT_VERSION,
  type PageSources,
  type PageText,
} from '@open-northland/map-format';
import { type MissionStatus, TICKS_PER_SECOND } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  briefingPage,
  type MissionBriefSource,
  mapBriefFallback,
  missionGoalList,
  missionGoals,
  missionPage,
  missionReader,
} from '../../../src/game/map/mission-brief.js';

/** The pure joins behind the mission book: which goals show in which state, and how a page falls back
 *  when a map ships no briefing. */

const TEXTS: Readonly<Record<number, string>> = {
  300: 'Pokonaj saracenów',
  301: '@Skolonizuj krainę!',
  302: 'Zbuduj świątynię',
  303: 'Odparte fale: %d z %d',
  304: 'Wytrzymaj jeszcze %t',
};
const textOf = (id: number): string | undefined => TEXTS[id];
/** The tick the goals are read on. */
const NOW = 1200;

function status(over: Partial<MissionStatus>, index = 0): MissionStatus {
  return {
    index,
    description: 300,
    visible: true,
    active: true,
    done: false,
    firstFiredTick: undefined,
    lastFiredTick: undefined,
    fireCount: 0,
    ...over,
  };
}

describe('missionGoals', () => {
  it('lists the visible missions that name a text, in script order, marked by their flags', () => {
    const goals = missionGoals(
      [
        status({ done: true }),
        status({ description: 302, active: true }, 1),
        status({ description: 302, active: false }, 2),
        status({ description: 302, visible: false }, 3),
        status({ description: undefined }, 4),
        status({ description: 999 }, 5),
      ],
      textOf,
      NOW,
    );
    expect(goals.map(({ key, text, state }) => ({ key, text, state }))).toEqual([
      { key: '0', text: 'Pokonaj saracenów', state: 'done' },
      { key: '1', text: 'Zbuduj świątynię', state: 'open' },
      { key: '2', text: 'Zbuduj świątynię', state: 'idle' },
      { key: '5', text: '#999', state: 'open' },
    ]);
  });

  it("lists one seat's goal for that seat and for a viewer of no seat, never for another seat", () => {
    const OWN = 1;
    const OTHER = 2;
    const listed = [status({}, 0), status({ description: 302, seat: OWN }, 1)];
    const keysFor = (viewer: number | null) => missionGoals(listed, textOf, NOW, viewer).map((g) => g.key);
    expect(keysFor(OWN)).toEqual(['0', '1']);
    expect(keysFor(OTHER)).toEqual(['0']);
    expect(keysFor(null)).toEqual(['0', '1']);
  });

  it('drops the emphasis mark the corpus prefixes some goals with and keeps it as emphasis', () => {
    const [goal] = missionGoals([status({ description: 301 })], textOf, NOW);
    expect(goal).toMatchObject({ text: 'Skolonizuj krainę!', emphasis: true });
  });

  it("prints the live value of a goal's counter at the text's first %d alone", () => {
    const [counted, plain] = missionGoals(
      [status({ description: 303, counter: 2 }), status({ description: 303 }, 1)],
      textOf,
      NOW,
    );
    expect([counted?.text, plain?.text]).toEqual(['Odparte fale: 2 z %d', 'Odparte fale: %d z %d']);
  });

  it("prints a goal's countdown at the text's first %t, whole until its mission is switched on", () => {
    const countdown = { seconds: 600 };
    const [running, waiting] = missionGoals(
      [
        status({ description: 304, countdown: { ...countdown, endsAtTick: NOW + 462 * TICKS_PER_SECOND } }),
        status({ description: 304, countdown }, 1),
      ],
      textOf,
      NOW,
    );
    expect([running?.text, waiting?.text]).toEqual(['Wytrzymaj jeszcze 07:42', 'Wytrzymaj jeszcze 10:00']);
  });
});

/** A briefing whose one converted page, cutscene 500, reads `converted`. */
function briefingOf(converted: Partial<Record<Language, ConvertedBlock[]>>): BriefingDocument {
  return {
    header: { document: 'briefing', format: MAP_FORMAT_VERSION, map: 'burza' },
    pages: [{ id: 'pg500', label: 'BURZA PIASKOWA', converted }],
  };
}

/** A converted page reads nothing beside its blocks. */
const NO_SOURCES: PageSources = {
  texts: null,
  assets: [],
  voices: briefingVoices({ pages: [] }),
  groups: [],
};

describe('briefingPage and missionBrief', () => {
  const POLISH: ConvertedBlock[] = [
    { kind: 'paragraph', style: 'title', words: 'BURZA PIASKOWA' },
    { kind: 'paragraph', style: 'body', words: 'Wikingowie rozpoczęli oblężenie.' },
  ];
  const ENGLISH: ConvertedBlock[] = [{ kind: 'paragraph', style: 'body', words: 'The vikings laid siege.' }];
  const briefing = briefingOf({ pol: POLISH, eng: ENGLISH });

  /** The first block of a page, when it is text: every fixture page here opens on a paragraph. */
  const firstText = (page: PageText | null): string | undefined => {
    const first = page?.blocks[0];
    return first?.kind === 'text' ? first.text : undefined;
  };

  const source = (skirmishGoal: string | null): MissionBriefSource => ({
    page: (id) => briefingPage(briefing, NO_SOURCES, 'pol', id),
    fallback: { title: 'Burza Piaskowa', description: 'Opis z menu.' },
    skirmishGoal,
  });

  it('finds the page of a cutscene id, as data lowers it, and none for an unknown id or no briefing', () => {
    expect(firstText(briefingPage(briefing, NO_SOURCES, 'eng', 500))).toBe('The vikings laid siege.');
    expect(briefingPage(briefing, NO_SOURCES, 'pol', 7)).toBeNull();
    expect(briefingPage(briefing, NO_SOURCES, 'pol', null)).toBeNull();
    expect(briefingPage(null, NO_SOURCES, 'pol', 500)).toBeNull();
  });

  it('carries the page as authored, else the map name over its menu description', () => {
    expect(missionPage(source(null), 500)).toEqual({
      title: '',
      blocks: [
        { kind: 'text', style: 'title', text: 'BURZA PIASKOWA' },
        { kind: 'text', style: 'body', text: 'Wikingowie rozpoczęli oblężenie.' },
      ],
      lang: 'pol',
    });
    expect(missionPage(source(null), null)).toEqual({
      title: 'Burza Piaskowa',
      blocks: [{ kind: 'text', style: 'body', text: 'Opis z menu.' }],
      lang: null,
    });
    expect(missionPage(source(null), 7).title).toBe('Burza Piaskowa');
  });

  it('lists the authored goals, then the match rule unless the author wrote it, done on victory', () => {
    const goals = [status({})];
    const texts = (outcome: 'undecided' | 'victory', rule: string | null) =>
      missionGoalList(source(rule), goals, textOf, outcome, NOW).map((g) => `${g.key}:${g.state}:${g.text}`);
    expect(texts('undecided', null)).toEqual(['0:open:Pokonaj saracenów']);
    expect(texts('undecided', 'Pokonaj wszystkich.')).toEqual([
      '0:open:Pokonaj saracenów',
      'skirmish:open:Pokonaj wszystkich.',
    ]);
    expect(texts('victory', 'Pokonaj wszystkich.').at(-1)).toBe('skirmish:done:Pokonaj wszystkich.');
    expect(texts('undecided', 'Pokonaj saracenów')).toHaveLength(1);
  });

  it('keeps one goal list per tick and reads the flags anew on the next', () => {
    let tick = 1;
    let reads = 0;
    const reader = missionReader(
      source(null),
      {
        tick: () => tick,
        status: () => {
          reads++;
          return [status({})];
        },
        outcome: () => 'undecided',
      },
      textOf,
    );
    const first = reader.goals();
    expect(reader.goals()).toBe(first);
    tick = 2;
    expect(reader.goals()).not.toBe(first);
    expect(reads).toBe(2);
    expect(reader.missionName).toBe('Burza Piaskowa');
  });

  it('re-reads the goal texts when the revision moves, even while the tick stands', () => {
    let tick = 1;
    let revision = 0;
    let reads = 0;
    const reader = missionReader(
      source(null),
      {
        tick: () => tick,
        status: () => {
          reads++;
          return [status({})];
        },
        outcome: () => 'undecided',
      },
      (id) => (id === 300 && revision > 0 ? 'Besiege die Sarazenen' : textOf(id)),
      () => revision,
    );
    expect(reader.goals()[0]?.text).toBe('Pokonaj saracenów');
    const before = reader.goals();
    expect(reader.goals()).toBe(before); // the same revision and tick hold one list
    revision = 1;
    const next = reader.goals();
    expect(next).not.toBe(before);
    expect(next[0]?.text).toBe('Besiege die Sarazenen');
    expect(next).toBe(reader.goals());
    expect(reads).toBe(2); // one list per revision, not per call
    tick = 2;
    expect(reader.goals()[0]?.text).toBe('Besiege die Sarazenen');
  });
});

describe('mapBriefFallback', () => {
  it('reads the title and description in the player language, else a shipped one', () => {
    const meta = { title: { pol: 'Burza Piaskowa', eng: 'Sandstorm' }, description: { pol: 'Opis z menu.' } };
    expect(mapBriefFallback(meta, 'eng')).toEqual({
      title: 'Sandstorm',
      description: 'Opis z menu.',
      lang: 'pol',
    });
    expect(mapBriefFallback(null, 'eng')).toEqual({ title: '' });
  });
});
