// @vitest-environment jsdom
import { JOB_CIVILIST } from '@open-northland/content/catalog/jobs';
import type { Entity, SimEvent, WorldSnapshot } from '@open-northland/sim';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as noticeArt from '../../../../src/hud/dom/notices/art.js';
import type { FigureFrames } from '../../../../src/hud/figures/figure-frames.js';
import { createMessageCenter } from '../../../../src/hud/tool-panel/messages/index.js';

const FIRST_SEAT = 0;
const SECOND_SEAT = 1;
/** Two people of each seat, so the same event stacks on either seat's column. */
const PEOPLE = [
  { id: 1, player: FIRST_SEAT },
  { id: 2, player: FIRST_SEAT },
  { id: 3, player: SECOND_SEAT },
  { id: 4, player: SECOND_SEAT },
];

const snapshotAt = (tick: number): WorldSnapshot => ({
  tick,
  events: [],
  entities: PEOPLE.map(({ id, player }) => ({
    id,
    components: {
      Owner: { player },
      Position: { x: 0, y: 0 },
      Settler: { tribe: 1, jobType: JOB_CIVILIST },
      Person: { person: true },
    },
  })),
});
const grownUp: SimEvent[] = PEOPLE.map(({ id }) => ({ kind: 'settlerGrewUp', entity: id as Entity }));

beforeEach(() => {
  // jsdom images cannot decode the notice art; the cards draw their line glyphs without it.
  vi.spyOn(noticeArt, 'createNoticeArt').mockReturnValue(null);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("a spectator's switch to another seat closes the open stack and lists that seat's own people", () => {
  const plane = document.createElement('div');
  document.body.append(plane);
  let seat = FIRST_SEAT;
  const center = createMessageCenter({
    ctx: { uiString: (_table, _id, fallback) => fallback, cue: () => {} },
    settlerName: (settler) => `settler ${settler.id}`,
    plane,
    bottomInset: 0,
    figureFrames: { generation: () => 0 } as FigureFrames,
    viewer: { seat: () => seat, wholeMap: () => false, sharedSight: () => false, version: () => seat },
    buildingLabel: () => undefined,
    vehicleLabel: () => undefined,
    paperLabel: () => '',
    technologyName: () => undefined,
    buildingTrades: () => undefined,
    playerLabel: () => null,
    metSeats: () => [],
    fogView: () => null,
    onSelect: () => {},
  });
  const press = (selector: string): void => {
    const button = plane.querySelector(selector);
    if (button === null) throw new Error(`${selector} missing`);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  };
  const listed = (): (string | null)[] =>
    [...plane.querySelectorAll('.on-member__label')].map((label) => label.textContent);

  center.present(snapshotAt(10), grownUp, [], 0);
  press('.on-notice__toggle');
  center.present(snapshotAt(11), [], [], 0);
  expect(listed().sort()).toEqual(['settler 1', 'settler 2']);

  seat = SECOND_SEAT;
  center.present(snapshotAt(12), grownUp, [], 0);
  expect(listed()).toEqual([]);
  press('.on-notice__toggle');
  center.present(snapshotAt(13), [], [], 0);
  expect(listed().sort()).toEqual(['settler 3', 'settler 4']);
  center.dispose();
});
