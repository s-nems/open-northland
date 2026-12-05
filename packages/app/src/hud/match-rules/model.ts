import type { RoomDefaults } from '@open-northland/data';
import type { SessionRules } from '@open-northland/lockstep';
import {
  CAMPAIGN_ALLIED_VISION,
  CAMPAIGN_ORE_YIELD,
  mapOreYield,
  ROOM_ALLIED_VISION,
} from '../../game/match/session-rules.js';
import { formatMessage, messages } from '../../i18n/index.js';
import { presetOfRules } from '../../view/match-rules/presets.js';
import {
  groupedReadings,
  MATCH_RULE_GROUPS,
  type MatchRuleScope,
  type MatchRuleTexts,
  type RuleGroupName,
  type RuleReading,
  readMatchRules,
} from '../../view/match-rules/readout.js';
import { encodeSharedRules } from '../../view/match-rules/share.js';

/** The rules a running match plays by, with what its lobby offered and counted as standard. */
export interface RulesReadoutSource {
  readonly rules: SessionRules;
  readonly scope: MatchRuleScope;
  /** The map setting and the peace, which a multiplayer map's lobby offers. */
  readonly mapSetting: boolean;
  /** The host's custom rules and the presets, which every lobby but the campaigns' offers. */
  readonly customRules: boolean;
}

/** Where a match was set up: a campaign mission, a network room, or a local lobby. */
export type MatchSetup =
  | { readonly kind: 'campaign' }
  | {
      readonly kind: 'room' | 'local';
      /** A multiplayer map's lobby offers the map setting and the peace, and starts allies sharing it. */
      readonly multiplayerMap: boolean;
      /** The played map's room defaults, which name its standard ore richness. */
      readonly roomDefaults: RoomDefaults | undefined;
    };

/** `rules` with what the lobby that set them up offered and counted as standard. A room plays a
 *  multiplayer map and starts allies sharing it whatever the map. */
export function rulesReadoutSource(rules: SessionRules, setup: MatchSetup): RulesReadoutSource {
  if (setup.kind === 'campaign')
    return {
      rules,
      scope: { standardOreYield: CAMPAIGN_ORE_YIELD, standardAlliedVision: CAMPAIGN_ALLIED_VISION },
      mapSetting: false,
      customRules: false,
    };
  const room = setup.kind === 'room';
  return {
    rules,
    scope: {
      standardOreYield: mapOreYield(setup.roomDefaults),
      standardAlliedVision: room ? ROOM_ALLIED_VISION : setup.multiplayerMap,
    },
    mapSetting: room || setup.multiplayerMap,
    customRules: true,
  };
}

/** What the game menu's entry and its page show of the match's rules. */
export interface RulesReadout {
  readonly groups: readonly {
    readonly title: string;
    readonly readings: readonly RuleReading[];
  }[];
  /** Each rule the standard game plays otherwise, as the lobby's summary names it. */
  readonly changes: readonly string[];
  /** The entry's state: the standard game, or how many rules differ. */
  readonly state: string;
  /** The rules as the lobby's Copy shares them; null where the lobby offered no presets. */
  readonly shared: string | null;
}

/** The lobby's words for the rules the match offered; fog of war and the shared map read on or off,
 *  as the room's guest reads them. */
function matchRuleTexts(source: RulesReadoutSource): MatchRuleTexts {
  const lobby = messages().mainMenu.lobby;
  const room = messages().networkRoom;
  return {
    inheritedLabel: room.authored,
    ...(source.mapSetting
      ? {
          map: { label: lobby.mapLabel, modes: lobby.mapModes, revealed: messages().admin.fogModes.off },
          peace: lobby.peace,
        }
      : {}),
    fogOfWar: {
      label: lobby.fogOfWarLabel,
      detail: lobby.fogOfWarModes.on,
      on: room.enabled,
      off: room.disabled,
    },
    alliedVision: {
      label: lobby.alliedVisionLabel,
      detail: lobby.alliedVisionDetail,
      on: room.enabled,
      off: room.disabled,
    },
    progression: {
      label: lobby.progressionLabel,
      detail: lobby.progressionDetail,
      ...lobby.progressionModes,
    },
    needs: { label: lobby.needsLabel, detail: lobby.needsDetail, ...lobby.needsModes },
    papers: lobby.papers,
    storage: lobby.storage,
    basicYield: lobby.basicYield,
    oreYield: lobby.oreYield,
    weather: { label: lobby.weatherLabel, modes: lobby.weatherModes },
    dayNight: { label: lobby.dayNightLabel, modes: lobby.dayNightModes },
    ...(source.customRules ? { custom: lobby.custom } : {}),
  };
}

/** Every rule the match's lobby showed, under the lobby's group names, each with its value. */
export function rulesReadout(source: RulesReadoutSource): RulesReadout {
  const advanced = messages().mainMenu.lobby.advanced;
  const titles: Readonly<Record<RuleGroupName, string>> = {
    settlers: advanced.settlersGroup,
    families: advanced.familiesGroup,
    economy: advanced.economyGroup,
    combat: advanced.combatGroup,
    world: advanced.worldGroup,
  };
  const reads = readMatchRules(source.rules, source.scope, matchRuleTexts(source));
  const groups = groupedReadings(reads, MATCH_RULE_GROUPS).map((group) => ({
    title: titles[group.name],
    readings: group.readings,
  }));
  const changes = groups.flatMap((group) =>
    group.readings.flatMap((reading) => (reading.changed ? [reading.line] : [])),
  );
  return {
    groups,
    changes,
    state:
      changes.length === 0
        ? advanced.standard
        : formatMessage(advanced.groupChanges, { count: changes.length }),
    shared: source.customRules
      ? encodeSharedRules(presetOfRules(source.rules, source.scope.standardOreYield))
      : null,
  };
}
