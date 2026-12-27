import { type PlayerCommand, Simulation } from '@open-northland/sim';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { expect, it } from 'vitest';
import { testContent } from '../../../../../sim/test/fixtures/content.js';
import { createSeatAssistant } from '../../../../src/view/runtime/seat/assistant.js';
import { createLocalSeat } from '../../../../src/view/runtime/seat/local-seat.js';

const SEAT = 0;

it('takes the presses of a seat that was defeated as its save loaded and then plays on', () => {
  let refused = true;
  const submitted: PlayerCommand[] = [];
  const host = {
    ...inlineSessionHost(new Simulation({ seed: 7, content: testContent() })),
    seatOrdersRefused: () => refused,
  };
  const assistant = createSeatAssistant({
    host,
    seat: createLocalSeat({
      host,
      player: SEAT,
      observer: false,
      observerSeats: undefined,
      mapSize: { width: 10, height: 10 },
    }),
    submit: (command) => submitted.push(command),
    tooltip: { show() {}, hide() {} },
    paintGood: () => undefined,
  });
  const line = { order: [], off: [] };
  const press = (): boolean[] => [
    assistant.counters.set('extraMen', { value: 1, infinite: false }),
    assistant.switches.set('moveFlags', true),
    assistant.weapons.set('trainSword', line),
    assistant.armor.set('trainSword', line),
  ];
  expect(press()).toEqual([false, false, false, false]);
  expect(submitted).toEqual([]);
  refused = false;
  expect(press()).toEqual([true, true, true, true]);
  expect(submitted.map((command) => command.kind)).toEqual([
    'setAssistantCounter',
    'setAssistantMoveFlags',
    'setAssistantWeaponOrder',
    'setAssistantArmorOrder',
  ]);
});
