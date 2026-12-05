import {
  CUSTOM_RULE_NAMES,
  type CustomRuleName,
  NO_RULE_OVERRIDES,
  type SessionRules,
} from '@open-northland/lockstep';
import { FOG_MODE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { messages } from '../../../src/i18n/index.js';
import {
  ADVANCED_RULE_GROUPS,
  type AdvancedRuleName,
  groupedReadings,
  MATCH_RULE_GROUPS,
  type MatchRuleTexts,
  readMatchRules,
} from '../../../src/view/match-rules/readout.js';

const lobby = messages().mainMenu.lobby;
const ON = 'on';
const OFF = 'off';
const MAP_OWN = 'map own';

/** The lobby's texts with plain switch words, every rule offered unless `left` names it. */
function texts(left: readonly ('map' | 'peace' | 'custom')[] = []): MatchRuleTexts {
  const flag = (label: string) => ({ label, on: ON, off: OFF });
  return {
    inheritedLabel: MAP_OWN,
    ...(left.includes('map')
      ? {}
      : { map: { label: lobby.mapLabel, modes: lobby.mapModes, revealed: 'open' } }),
    ...(left.includes('peace') ? {} : { peace: lobby.peace }),
    ...(left.includes('custom') ? {} : { custom: lobby.custom }),
    fogOfWar: flag(lobby.fogOfWarLabel),
    alliedVision: flag(lobby.alliedVisionLabel),
    progression: flag(lobby.progressionLabel),
    needs: flag(lobby.needsLabel),
    papers: flag(lobby.papers.label),
    storage: lobby.storage,
    basicYield: lobby.basicYield,
    oreYield: lobby.oreYield,
    weather: { label: lobby.weatherLabel, modes: lobby.weatherModes },
    dayNight: { label: lobby.dayNightLabel, modes: lobby.dayNightModes },
  };
}

const SCOPE = { standardOreYield: 2, standardAlliedVision: true } as const;

const rules = (patch: Partial<SessionRules>): SessionRules => ({ ...NO_RULE_OVERRIDES, ...patch });

/** Every rule the advanced window holds beside the custom ones. */
const WINDOW_RULES: Readonly<Record<Exclude<AdvancedRuleName, CustomRuleName>, true>> = {
  progression: true,
  needs: true,
  papers: true,
  storage: true,
  basicYield: true,
  oreYield: true,
  weather: true,
  dayNight: true,
};

describe('the match rules readout', () => {
  it('lists every rule of the advanced window in exactly one of its groups', () => {
    const listed = ADVANCED_RULE_GROUPS.flatMap((group) => group.rules);
    expect([...listed].sort()).toEqual([...CUSTOM_RULE_NAMES, ...Object.keys(WINDOW_RULES)].sort());
  });

  it('reads a rule whose switch is off as playing no part, unchanged, its value kept', () => {
    const reads = readMatchRules(
      rules({ needs: false, progression: false, needsRate: 150, learningSlowdown: 3 }),
      SCOPE,
      texts(),
    );
    expect(reads.needsRate).toMatchObject({ value: '150%', changed: false, inactive: true });
    expect(reads.learningSlowdown).toMatchObject({ value: '×3', changed: false, inactive: true });
    expect(reads.needs).toMatchObject({ changed: true, inactive: false });
    const on = readMatchRules(rules({ needs: null, needsRate: 150 }), SCOPE, texts());
    expect(on.needsRate).toMatchObject({ changed: true, inactive: false });
  });

  it('flags only what the standard game plays otherwise, the map own reading as standard', () => {
    const reads = readMatchRules(
      rules({
        fog: FOG_MODE.RECON,
        progression: null,
        needs: false,
        alliedVision: false,
        peace: 60,
        oreYield: 2,
        buildingCost: 3,
        weather: 'winter',
      }),
      SCOPE,
      texts(),
    );
    const changed = Object.values(reads).flatMap((read) => (read.changed ? [read.rule] : []));
    expect(changed.sort()).toEqual(
      ['alliedVision', 'buildingCost', 'fogOfWar', 'map', 'needs', 'peace', 'weather'].sort(),
    );
    expect(reads.progression?.value).toBe(MAP_OWN);
    expect(reads.oreYield?.value).toBe('×2');
    expect(reads.map?.value).toBe(lobby.mapModes.recon.label);
    expect(reads.needs?.line).toBe(`${lobby.needsLabel}: ${OFF}`);
  });

  it('names a switched-on shared map by its label alone and counts it against the standard given', () => {
    const shared = readMatchRules(
      rules({ alliedVision: true }),
      { ...SCOPE, standardAlliedVision: false },
      texts(),
    );
    expect(shared.alliedVision).toMatchObject({ changed: true, line: lobby.alliedVisionLabel });
    expect(readMatchRules(rules({ alliedVision: true }), SCOPE, texts()).alliedVision?.changed).toBe(false);
  });

  it('reads a world without fog as an open map without fog of war', () => {
    const reads = readMatchRules(rules({ fog: FOG_MODE.OFF }), SCOPE, texts());
    expect([reads.map?.value, reads.map?.changed]).toEqual(['open', true]);
    expect([reads.fogOfWar?.value, reads.fogOfWar?.changed]).toEqual([OFF, true]);
  });

  it('leaves out the rules a lobby did not offer and the groups they empty', () => {
    const reads = readMatchRules(rules({}), SCOPE, texts(['map', 'peace', 'custom']));
    expect(reads.map).toBeUndefined();
    expect(reads.peace).toBeUndefined();
    expect(reads.aiDamage).toBeUndefined();
    const groups = groupedReadings(reads, MATCH_RULE_GROUPS);
    expect(groups.map((group) => group.name)).toEqual(['settlers', 'economy', 'world']);
    expect(groups.flatMap((group) => group.readings.map((read) => read.rule))).toHaveLength(
      Object.keys(reads).length,
    );
  });
});
