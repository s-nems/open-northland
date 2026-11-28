// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import type { BuildingPanelModel, StaffPerson } from '../../../../src/hud/details-panel/model/index.js';
import type { BuildingPanelDeps } from '../../../../src/hud/dom/building-panel/actions.js';
import { createStaffSection } from '../../../../src/hud/dom/building-panel/staff.js';
import { warmBuildingModel } from '../../../../src/hud/dom/building-panel/warm-model.js';
import type { HoverCard } from '../../../../src/hud/dom/hover-card.js';
import { TIP_ATTRIBUTE } from '../../../../src/hud/dom/parts/dom.js';
import type { HoverCardModel, SettlerHoverModel } from '../../../../src/hud/hover-card/model.js';

const WORKER = 41;
const NEWCOMER = 42;
const CARPENTER = 5;

function recordingCard(): HoverCard {
  let shown: HoverCardModel | null = null;
  return {
    show: (_x, _y, model) => {
      shown = model;
    },
    hide: () => {
      shown = null;
    },
    showing: () => shown,
    dispose: () => {},
  };
}

function card(id: number): SettlerHoverModel {
  return {
    kind: 'settler',
    entityId: id,
    title: `settler ${id}`,
    profession: 'Carpenter',
    products: null,
    owner: null,
    facts: [{ label: 'Carpenter', value: '+18%' }],
  };
}

function workshop(people: readonly StaffPerson[]): BuildingPanelModel {
  return {
    ...warmBuildingModel([]),
    staff: {
      kind: 'workers',
      title: 'Workers',
      groups: [{ key: `job:${CARPENTER}`, label: 'Carpenter', people, capacity: 2, jobType: CARPENTER }],
      count: { filled: people.length, capacity: 2 },
      garrison: null,
    },
  };
}

const person = (entity: number): StaffPerson => ({
  entity,
  name: `settler ${entity}`,
  job: 'Carpenter',
  look: 'man',
});

function setup() {
  const hoverCard = recordingCard();
  const deps = {
    hoverCard,
    settlerHover: card,
    actions: { select: vi.fn() },
    windows: { residentsFor: vi.fn() },
    building: { releaseGarrison: vi.fn() },
  } as unknown as BuildingPanelDeps;
  const section = createStaffSection(deps, (model) => model.staff);
  const firstWell = (): HTMLElement => {
    const node = section.wells()[0]?.node;
    if (node === undefined) throw new Error('no well drawn');
    return node;
  };
  return { hoverCard, section, firstWell };
}

describe('building panel staff wells', () => {
  it("open a worker's settler card in place of a tip, and close it when the worker leaves the well", () => {
    const { hoverCard, section, firstWell } = setup();
    section.update(workshop([person(WORKER), person(NEWCOMER)]));
    expect(firstWell().hasAttribute(TIP_ATTRIBUTE)).toBe(false);
    firstWell().dispatchEvent(new MouseEvent('mouseenter', { clientX: 10, clientY: 20 }));
    expect(hoverCard.showing()).toMatchObject({ entityId: WORKER, facts: [{ value: '+18%' }] });
    firstWell().dispatchEvent(new MouseEvent('mouseleave'));
    expect(hoverCard.showing()).toBeNull();
    firstWell().dispatchEvent(new MouseEvent('mousemove'));
    // The worker left; the card of whoever stands in the well now waits for the next pointer move.
    section.update(workshop([person(NEWCOMER), person(WORKER)]));
    expect(hoverCard.showing()).toBeNull();
    firstWell().dispatchEvent(new MouseEvent('mousemove'));
    expect(hoverCard.showing()).toMatchObject({ entityId: NEWCOMER });
  });

  it('keeps the free seat a tip and drops the card when the section goes', () => {
    const { hoverCard, section, firstWell } = setup();
    section.update(workshop([]));
    expect(firstWell().getAttribute(TIP_ATTRIBUTE)).not.toBeNull();
    firstWell().dispatchEvent(new MouseEvent('mouseenter'));
    expect(hoverCard.showing()).toBeNull();
    section.update(workshop([person(WORKER)]));
    firstWell().dispatchEvent(new MouseEvent('mouseenter'));
    expect(hoverCard.showing()).toMatchObject({ entityId: WORKER });
    section.update({ ...workshop([]), staff: null });
    expect(hoverCard.showing()).toBeNull();
  });
});
