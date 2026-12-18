import { HARD_CAP_CHARS } from '@open-northland/editor-agent/budget';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { openAgentHost } from './agent-host.js';

/**
 * read_script detail "flow" on a converted campaign mission: a sub-map's quest reads as one chain from
 * its entry to its return, and the main map's whole flow fits one answer, so an agent can follow what
 * comes after an objective in one call.
 */
const MAP = 'wonder-campaign_03_03';

describe.runIf(hasRealIr())('read_script flow on a converted campaign map', () => {
  it(`reads the quest chains of ${MAP}`, async () => {
    const host = await openAgentHost(MAP);
    try {
      const sub = await host.call('read_script', { scope: 's1', detail: 'flow' });
      expect(sub.isError).toBe(false);
      expect(sub.text).toMatchInlineSnapshot(`
        "map "KOLOS Z RODOS " | scope s1 | rev 0 | map texts in pol
        Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, runs actions of: runs that rule's actions in place, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on or whose actions it runs.
        Sub-map s1: entered by main:r70 "SUB_Dungeon1"; its rules on at the start run on entry, and returnToMainMap goes back to main.
        On at the start (entry points):
        s1:r11 "Random_chests" [on] at start: dropChest
        s1:r0 "StartBriefing" [on] when timePassed: revealArea, moveCamera -> page s1:pg0 "SEKRETNE PRZEJŚCIE", on s1:r13, shows s1:r13 "Exit_reached_with_mead"
          s1:r13 "Exit_reached_with_mead" [off, hidden, objective s1:t100 "Zabierz wóz pełen miodu do wyjścia z tunelu. Upenij się, że wóz jest pełen!"] when groupInArea, goodsAmountInVehiclesInArea -> on s1:r3
            s1:r3 "Won" [off] once switched on: revealArea -> page s1:pg9 "DOBRA ROBOTA!", on s1:r2, watched by s1:r2
              s1:r2 "Won Text" [off] when timePassed, ruleHolds s1:r3 -> returns to main
        s1:r4 "Game Over" [on] when seatDefeated -> page s1:pg100 "ZADANIE NIEWYKONANE!", loses seat 0, all rules off, on s1:r1
          s1:r1 "EXIT" [off] once switched on -> ends the map
        s1:r6 "Teleport_Entrance" [on, repeat] when seatInArea: removeObjectsInArea, teleportSeatFromArea -> off s1:r7 "Teleport_Exit"
        s1:r8 "Healing_1" [on, repeat] when seatInArea: healPeopleInArea
        s1:r9 "Healing_2" [on, repeat] when seatInArea: healPeopleInArea
        s1:r10 "Healing_Message" [on] when any of seatInArea ×2 -> page s1:pg10 "Strona 10"
        s1:r14 "Vehicle_Destroyed" [on] when groupGone -> page s1:pg110 "Strona 110", loses seat 0, all rules off, on s1:r1 "EXIT" (above)
        s1:r16 "Refresh_Soldiers" [on] when groupGone: moveCamera, spawnPeople ×2 -> page s1:pg120 "Strona 120"
        Dead ends: off at the start and no rule switches them on, so they never fire:
        s1:r7 "Teleport_Exit", and 3 dividers"
      `);

      const main = await host.call('read_script', { scope: 'main', detail: 'flow' });
      expect(main.isError).toBe(false);
      expect(main.text.length).toBeLessThanOrEqual(HARD_CAP_CHARS);
      expect(main.text).not.toContain('Call again with cursor');

      const after = await host.call('read_script', { scope: 'main', detail: 'flow', ids: ['r117'] });
      expect(after.text.split('\n').slice(1, 6).join('\n')).toMatchInlineSnapshot(`
        "From the rules asked:
        main:r117 "Chares_arrived" [off, hidden, objective main:t131 "Dostarcz 25 bloków marmuru do Chares (jako trybut)."] when groupInArea: selectPerson, removeGroup, moveCamera, removeObjectsInArea ×2, sendGroup, addTributeGoods -> page main:pg450 "Strona 450", opens tribute main:tr10 (paid: main:r119), on main:r119, shows main:r119 "STEP_1"
          main:r119 "STEP_1" [off, hidden, objective main:t131 "Dostarcz 25 bloków marmuru do Chares (jako trybut)."] when tributePaid main:tr10: selectPerson, sendGroup, setBuildBanInArea, spawnBuilding -> on main:r120
            main:r120 "Negotiations1" [off] when groupInArea: selectPerson -> page main:pg460 "Strona 460", on main:r121
              main:r121 "Negotiations2" [off, hidden, objective main:t132 "Dostarcz 5 sztabek złota, 10 gliny i 10 obrobionych kamieni do Chares (jako tryb…"] when timePassed: addTributeGoods ×3, sendGroup -> page main:pg465 "Strona 465", opens tribute main:tr11 (paid: main:r122), on main:r122, shows main:r122 "STEP_2""
      `);
    } finally {
      host.dispose();
    }
  });
});
