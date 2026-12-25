import { messages } from '@open-northland/i18n';
import type { Entity, WorldSnapshot } from '@open-northland/sim';
import { ONE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { FightAreas } from '../../../../src/hud/tool-panel/messages/fight-areas.js';
import { messagesFromEvents } from '../../../../src/hud/tool-panel/messages/from-events.js';
import type { MessageNaming } from '../../../../src/hud/tool-panel/messages/raise.js';
import { composeMessageText } from '../../../../src/hud/tool-panel/messages/text.js';
import { USER_MESSAGE_TYPE } from '../../../../src/hud/tool-panel/messages/types.js';

const LOCAL = 0;
const POSTER = 1;
const HOUSE = 42;

const snap: WorldSnapshot = {
  tick: 1,
  events: [],
  entities: [
    {
      id: HOUSE,
      components: {
        Owner: { player: POSTER },
        Position: { x: ONE, y: ONE },
        Building: { buildingType: 12, built: ONE, level: 0 },
      },
    },
  ],
};

const naming: MessageNaming = {
  settler: () => ({ name: '', jobLabel: null, female: false }),
  building: () => 'Warehouse',
  vehicle: () => '',
  player: (player) => `Player ${player}`,
  stance: (state) => state,
  paper: (paper) => paper.kind,
  technology: () => undefined,
  text: (type, parts) => composeMessageText(type, parts, messages().userMessages),
};

describe('tradeOfferPosted notice', () => {
  it('tells the recipient which player posted an offer and where', () => {
    const notes = messagesFromEvents(
      [{ kind: 'tradeOfferPosted', player: LOCAL, from: POSTER, house: HOUSE as Entity, offer: 7 }],
      snap,
      [],
      LOCAL,
      naming,
      () => undefined,
      new FightAreas(),
    );
    expect(notes).toHaveLength(1);
    const note = notes[0];
    expect(note?.pending).toMatchObject({
      type: USER_MESSAGE_TYPE.tradeOfferPosted,
      subject: { kind: 'building', entity: HOUSE },
    });
    expect(note?.compose().short).toContain('Player 1');
    expect(note?.compose().full).toContain('Player 1');
    expect(note?.compose().full).toContain('Warehouse');
  });

  it('does not tell the poster or another seat', () => {
    const notes = messagesFromEvents(
      [{ kind: 'tradeOfferPosted', player: POSTER, from: POSTER, house: HOUSE as Entity, offer: 7 }],
      snap,
      [],
      LOCAL,
      naming,
      () => undefined,
      new FightAreas(),
    );
    expect(notes).toEqual([]);
  });
});
