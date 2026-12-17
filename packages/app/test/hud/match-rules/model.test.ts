import { presetOfRules } from '@open-northland/client-shell/match-rules/presets';
import { formatMessage, messages } from '@open-northland/i18n';
import { NO_RULE_OVERRIDES, type SessionRules } from '@open-northland/lockstep';
import { CAMPAIGN_ORE_YIELD } from '@open-northland/world/game/match/session-rules';
import { describe, expect, it } from 'vitest';
import { rulesReadout, rulesReadoutSource } from '../../../src/hud/match-rules/model.js';
import { decodeSharedRules } from '../../../src/view/match-rules/share.js';

const rules = (patch: Partial<SessionRules>): SessionRules => ({ ...NO_RULE_OVERRIDES, ...patch });
const advanced = messages().mainMenu.lobby.advanced;
const lobby = messages().mainMenu.lobby;

describe('the match rules a running game shows', () => {
  it('reads the standard game as the entry state, and changed rules as their count and lines', () => {
    const local = { kind: 'local', multiplayerMap: true, roomDefaults: undefined } as const;
    expect(rulesReadout(rulesReadoutSource(rules({}), local))).toMatchObject({
      changes: [],
      state: advanced.standard,
    });
    const view = rulesReadout(rulesReadoutSource(rules({ needs: false, peace: 60, buildingCost: 3 }), local));
    expect(view.state).toBe(formatMessage(advanced.groupChanges, { count: 3 }));
    expect(view.changes).toEqual([
      `${lobby.needsLabel}: ${lobby.needsModes.off}`,
      `${lobby.custom.buildingCost.label}: ×3`,
      `${lobby.peace.label}: ${formatMessage(lobby.peace.minutes, { minutes: 60 })}`,
    ]);
  });

  it('lists every rule its lobby offered under the lobby group names, and shares them as the lobby does', () => {
    const played = rules({ storageCapacity: 3, oreYield: 2 });
    const view = rulesReadout(
      rulesReadoutSource(played, { kind: 'room', multiplayerMap: false, roomDefaults: { oreYield: 2 } }),
    );
    expect(view.groups.map((group) => group.title)).toEqual([
      advanced.settlersGroup,
      advanced.familiesGroup,
      advanced.economyGroup,
      advanced.combatGroup,
      advanced.worldGroup,
    ]);
    const shown = view.groups.flatMap((group) => group.readings.map((read) => read.rule));
    expect(shown).toEqual(expect.arrayContaining(['map', 'fogOfWar', 'alliedVision', 'peace', 'aiDamage']));
    // The map's own ore richness is its standard; a room starts allies sharing the map.
    expect(view.changes).toEqual([`${lobby.storage.label}: ×3`]);
    const shared = decodeSharedRules(view.shared);
    expect(shared).toEqual({ ok: true, rules: presetOfRules(played, 2) });
  });

  it('reads a campaign at its own standard, its custom rules included, without the map setting or the peace', () => {
    const played = rules({ oreYield: CAMPAIGN_ORE_YIELD, alliedVision: false, playerHitpoints: 200 });
    const view = rulesReadout(rulesReadoutSource(played, { kind: 'campaign' }));
    const shown = view.groups.flatMap((group) => group.readings.map((read) => read.rule));
    expect(shown).not.toContain('map');
    expect(shown).not.toContain('peace');
    expect(view.changes).toEqual([
      `${lobby.custom.playerHitpoints.label}: 200%`,
      `${lobby.alliedVisionLabel}: ${messages().networkRoom.disabled}`,
    ]);
  });

  it('offers the map setting and the peace on a local multiplayer map alone', () => {
    const shows = (multiplayerMap: boolean) =>
      rulesReadout(rulesReadoutSource(rules({}), { kind: 'local', multiplayerMap, roomDefaults: undefined }))
        .groups.flatMap((group) => group.readings.map((read) => read.rule))
        .filter((rule) => rule === 'map' || rule === 'peace');
    expect(shows(true)).toEqual(['peace', 'map']);
    expect(shows(false)).toEqual([]);
  });
});
