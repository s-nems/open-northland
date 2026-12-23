import type { BuildingType, ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { FRANK, GOOD, HOUSE, knowledgeContent } from '../../../../content/test/support/knowledge-content.js';
import { createKnowledgeBase } from '../../../src/hud/knowledge/base.js';
import {
  BUILDING_CARD_HEIGHT,
  CARD_WIDTH,
  type PlaneRect,
  relateBuilding,
  relateGood,
  spotLine,
} from '../../../src/hud/knowledge/tree-layout.js';

describe('chains over the cards', () => {
  const base = createKnowledgeBase(knowledgeContent());

  it('relates a good to its whole chain and draws its links', () => {
    const relation = relateGood(base, 'good:flour');
    expect(relation.up).toEqual(new Set(['good:wheat']));
    expect(relation.down).toEqual(new Set(['good:bread', 'good:amulet_food']));
    expect(relation.links).toEqual([
      { from: 'good:wheat', to: 'good:flour', kind: 'up' },
      { from: 'good:flour', to: 'good:bread', kind: 'down' },
    ]);
  });

  it('relates a building through its lane parents and the workplace of its discovery', () => {
    const relation = relateBuilding(base, 'building:work_druid_00', FRANK);
    expect(relation.up).toEqual(new Set(['building:work_herb_hut', 'building:work_smithy_00']));
    expect(relation.down).toEqual(new Set(['building:work_druid_01']));
    expect(relation.links).toEqual([
      { from: 'building:work_smithy_00', to: 'building:work_druid_00', kind: 'up' },
    ]);
  });

  /** The smithy upgrades to the bakery, and the druid's hut is built of the bakery's bread. */
  function materialBase() {
    const content = knowledgeContent();
    const edit = (row: BuildingType): BuildingType => {
      if (row.typeId === HOUSE.smithy) return { ...row, upgradeTarget: HOUSE.bakery };
      if (row.typeId === HOUSE.druid) return { ...row, construction: [{ goodType: GOOD.bread, amount: 1 }] };
      return row;
    };
    const edited: ContentSet = { ...content, buildings: content.buildings.map(edit) };
    return createKnowledgeBase(edited);
  }

  it('links the level that makes a construction good instead of a lower level of its line', () => {
    const relation = relateBuilding(materialBase(), 'building:work_druid_00', FRANK);
    expect(relation.links).toEqual([
      { from: 'building:work_bakery_00', to: 'building:work_druid_00', kind: 'up' },
    ]);
    expect(relation.up).toEqual(
      new Set(['building:work_herb_hut', 'building:work_smithy_00', 'building:work_bakery_00']),
    );
  });
});

describe('spotLine', () => {
  /** Where a path or head starts, as [x, y]. */
  const start = (d: string): number[] => (/^M(\S+) (\S+?)[A-Za-z]/.exec(d) ?? []).slice(1).map(Number);
  const FAR_COLUMN = 800;
  const card = (left: number, top: number): PlaneRect => ({
    left,
    right: left + CARD_WIDTH,
    top,
    bottom: top + BUILDING_CARD_HEIGHT,
    mid: top + BUILDING_CARD_HEIGHT / 2,
  });
  it('bows under the row into the bottom of a target to the left in the same row', () => {
    const from = card(FAR_COLUMN, 0);
    const to = card(0, 0);
    const { path, head } = spotLine(from, to);
    expect(start(path)).toEqual([(from.left + from.right) / 2, from.bottom]);
    expect(start(head)).toEqual([(to.left + to.right) / 2, to.bottom]);
  });
});
