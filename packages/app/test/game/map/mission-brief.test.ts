import type { Language } from '@open-northland/data';
import {
  type BriefingDocument,
  briefingVoices,
  type ConvertedBlock,
  MAP_FORMAT_VERSION,
  type PageSources,
  type PageText,
} from '@open-northland/data/map-format';
import type { MissionStatus } from '@open-northland/sim';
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
};
const textOf = (id: number): string | undefined => TEXTS[id];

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
    );
    expect(goals.map(({ key, text, state }) => ({ key, text, state }))).toEqual([
      { key: '0', text: 'Pokonaj saracenów', state: 'done' },
      { key: '1', text: 'Zbuduj świątynię', state: 'open' },
      { key: '2', text: 'Zbuduj świątynię', state: 'idle' },
      { key: '5', text: '#999', state: 'open' },
    ]);
  });

  it('drops the emphasis mark the corpus prefixes some goals with and keeps it as emphasis', () => {
    const [goal] = missionGoals([status({ description: 301 })], textOf);
    expect(goal).toMatchObject({ text: 'Skolonizuj krainę!', emphasis: true });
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

  it('prefers the app language and falls back through the authoring languages', () => {
    expect(firstText(briefingPage(briefing, NO_SOURCES, 'eng', 500))).toBe('The vikings laid siege.');
    expect(firstText(briefingPage(briefing, NO_SOURCES, 'ger', 500))).toBe('BURZA PIASKOWA');
    // The page keeps the language it was found in, which sets its hyphenation.
    expect(briefingPage(briefing, NO_SOURCES, 'ger', 500)?.lang).toBe('pol');
    expect(briefingPage(briefing, NO_SOURCES, 'pol', 7)).toBeNull();
    expect(briefingPage(null, NO_SOURCES, 'pol', 500)).toBeNull();
  });

  it('shows no page a briefing holds in no language', () => {
    expect(briefingPage(briefingOf({}), NO_SOURCES, 'pol', 500)).toBeNull();
  });

  it('renders a page made in the editor from its texts, its voice speaking a clip of its own', () => {
    const voice = 'fedcba9876543210';
    const made: BriefingDocument = {
      ...briefing,
      pages: [
        {
          id: 'pg500',
          label: 'Plan',
          layout: [
            { kind: 'title', text: 't1' },
            { kind: 'voice', assets: { eng: voice } },
          ],
        },
        { id: 'pg501', label: 'Stara', converted: { pol: [...POLISH, { kind: 'voice', asset: voice }] } },
      ],
    };
    const texts = {
      header: { document: 'texts', format: MAP_FORMAT_VERSION, map: 'burza' },
      texts: { t1: { pol: 'Plan', eng: 'The plan' } },
    } as const;
    expect(
      briefingPage(made, { texts, assets: [], voices: briefingVoices(made), groups: [] }, 'eng', 500),
    ).toEqual({
      blocks: [
        { kind: 'text', style: 'title', text: 'The plan' },
        { kind: 'callback', args: [2000, 1, 0] },
      ],
      lang: 'eng',
    });
  });

  it('reads German and Russian pages before considering other languages', () => {
    const russian: ConvertedBlock[] = [{ kind: 'paragraph', style: 'body', words: 'Fixture RU' }];
    const translated = briefingOf({
      pol: POLISH,
      eng: ENGLISH,
      ger: [{ kind: 'paragraph', style: 'body', words: 'Fixture DE' }],
      rus: russian,
    });
    expect(firstText(briefingPage(translated, NO_SOURCES, 'ger', 500))).toBe('Fixture DE');
    expect(firstText(briefingPage(translated, NO_SOURCES, 'rus', 500))).toBe('Fixture RU');
    expect(briefingPage(briefingOf({ rus: russian }), NO_SOURCES, 'eng', 500)?.lang).toBe('rus');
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
      missionGoalList(source(rule), goals, textOf, outcome).map((g) => `${g.key}:${g.state}:${g.text}`);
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
