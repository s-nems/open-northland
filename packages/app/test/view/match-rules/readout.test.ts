import { messages } from '@open-northland/i18n';
import {
  CUSTOM_RULE_NAMES,
  type CustomRuleName,
  NO_RULE_OVERRIDES,
  type SessionRules,
} from '@open-northland/lockstep';
import { FOG_MODE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  ADVANCED_RULE_GROUPS,
  type AdvancedRuleName,
  type MatchRuleTexts,
  readMatchRules,
} from '../../../src/view/match-rules/readout.js';

const lobby = messages().mainMenu.lobby;
const ON = 'on';
const OFF = 'off';
const MAP_OWN = 'map own';

/** The lobby's texts with plain switch words, every rule offered unless `left` names it. */
function texts(left: readonly ('map' | 'peace')[] = []): MatchRuleTexts {
  const flag = (label: string) => ({ label, on: ON, off: OFF });
  return {
    inheritedLabel: MAP_OWN,
    ...(left.includes('map')
      ? {}
      : { map: { label: lobby.mapLabel, modes: lobby.mapModes, revealed: 'open' } }),
    ...(left.includes('peace') ? {} : { peace: lobby.peace }),
    custom: lobby.custom,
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
});
