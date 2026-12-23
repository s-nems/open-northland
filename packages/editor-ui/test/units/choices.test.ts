import { VIKING } from '@open-northland/content/catalog/buildings';
import { FRANK } from '@open-northland/content/catalog/civilizations';
import { JOB_HERO } from '@open-northland/content/catalog/jobs';
import { sandboxContent } from '@open-northland/world/game/sandbox/content/index';
import { describe, expect, it } from 'vitest';
import { playerChoices } from '../../src/units/choices.js';

/** Every record by its slug, but the two bakeries under one name, as two real records may be. */
/** A wonder's building type, which no sandbox building takes. */
const WONDER_TYPE = 47;
const names = {
  content: (_: string, slug: string) => (slug.startsWith('work_bakery') ? 'Piekarnia' : slug),
  stance: (stance: string) => stance,
};

describe('playerChoices', () => {
  it('offers a ban only what it acts on, and tells two records of one name apart by their slugs', () => {
    const offered = playerChoices(sandboxContent(), names).bansOf('viking');
    const jobs = offered.profession.map((choice) => choice.slug);
    expect(jobs).toEqual(expect.arrayContaining(['builder', 'collector', 'trader', 'soldier_unarmed']));
    // A ban of the soldier bans every class, so no class is offered beside it.
    for (const untaken of [
      'soldier_bow',
      'baby_male',
      'child_female',
      'woman',
      'civilian',
      'adult_animal',
      'vehicle_catapult',
    ])
      expect(jobs).not.toContain(untaken);
    // A gathered good is offered beside the made ones.
    expect(offered.good.map((choice) => choice.slug)).toContain('wood');
    expect(offered.houseType.filter((choice) => choice.name === 'Piekarnia')).toEqual([
      { slug: 'work_bakery_00', name: 'Piekarnia', detail: 'work_bakery_00' },
      { slug: 'work_bakery_01', name: 'Piekarnia', detail: 'work_bakery_01' },
    ]);
  });

  it('offers a settler the soldier classes his people binds a weapon to, and a trade it permits; an animal none', () => {
    // The sandbox permits every people every job; the franks here bind no weapon.
    const content = sandboxContent();
    const choices = playerChoices(
      { ...content, weapons: content.weapons.filter((weapon) => weapon.tribeType !== FRANK) },
      names,
    );
    const viking = choices.tradesOf('viking').map((choice) => choice.slug);
    const frank = choices.tradesOf('frank').map((choice) => choice.slug);
    expect(viking).toEqual(expect.arrayContaining(['soldier_unarmed', 'soldier_bow', 'collector']));
    expect(frank).toEqual(expect.arrayContaining(['soldier_unarmed', 'collector']));
    expect(frank).not.toContain('soldier_bow');
    expect(choices.tradesOf('wolves')).toEqual([]);
  });

  it("reads a building's stock slots by its look, as the game's own table holds them", () => {
    const base = sandboxContent();
    const home = (level: number) => {
      const building = base.buildings.find((row) => row.id === `home_level_0${level}`);
      if (building === undefined) throw new Error(`the sandbox lacks home level ${level}`);
      return building;
    };
    const record = (level: number) => ({
      tribeId: VIKING,
      typeId: home(level).typeId,
      level,
      bmd: 'data/engine2d/bin/bobs/ls_houses_viking.bmd',
      paletteName: 'house01',
      editName: 'viking house',
      bobId: level,
    });
    // Each level of a home is a house type of its own, at a look of one stage.
    const look = (level: number) => ({
      set: 'viking',
      typeId: home(level).typeId,
      record: { tribeId: VIKING, editName: 'viking house' },
      stageLevels: [level],
    });
    const choices = playerChoices(
      {
        ...base,
        buildingBobs: [record(0), record(1)],
        buildingSets: [{ id: 'viking', nation: VIKING }],
        buildingLooks: [look(0), look(1)],
      },
      names,
    );
    const slugOf = new Map(base.goods.map((good) => [good.typeId, good.id]));
    for (const level of [0, 1]) {
      const declared = home(level).stock.map((slot) => [slugOf.get(slot.goodType), slot.capacity]);
      expect([...(choices.stockSlots({ houseType: home(level).id, set: 'viking' }) ?? [])]).toEqual(declared);
    }
    expect(choices.stockSlots({ houseType: 'martian house', set: 'viking' })).toBeUndefined();
  });

  it('lets a storehouse, the barracks or a tower that stores goods go without a stock limit, no other', () => {
    const base = sandboxContent();
    const headquarters = base.buildings.find((row) => row.id === 'headquarters');
    if (headquarters === undefined) throw new Error('the sandbox lacks a headquarters');
    // The sandbox barracks stores nothing; the game's holds the soldiers' kit.
    const buildings = base.buildings.map((row) =>
      row.id === 'barracks' ? { ...row, stock: headquarters.stock.slice(0, 1) } : row,
    );
    const ids = ['headquarters', 'barracks', 'school', 'tower_00', 'tower_01', 'work_mill_00'];
    const typeOf = (id: string) => {
      const building = buildings.find((row) => row.id === id);
      if (building === undefined) throw new Error(`the sandbox lacks ${id}`);
      return building.typeId;
    };
    const choices = playerChoices(
      {
        ...base,
        buildings,
        buildingBobs: ids.map((id, bobId) => ({
          tribeId: VIKING,
          typeId: typeOf(id),
          level: 0,
          bmd: 'data/engine2d/bin/bobs/ls_houses_viking.bmd',
          paletteName: 'house01',
          editName: id,
          bobId,
        })),
        buildingSets: [{ id: 'viking', nation: VIKING }],
        buildingLooks: ids.map((id) => ({
          set: 'viking',
          typeId: typeOf(id),
          record: { tribeId: VIKING, editName: id },
          stageLevels: [0],
        })),
      },
      names,
    );
    expect(ids.filter((id) => choices.unlimitedStock({ houseType: id, set: 'viking' }))).toEqual([
      'headquarters',
      'barracks',
      'tower_00',
    ]);
  });

  it('puts a building up at its first stage and a wonder finished, at its last', () => {
    const base = sandboxContent();
    const home = base.buildings.find((row) => row.id === 'home_level_00');
    if (home === undefined) throw new Error('the sandbox lacks a home');
    const wonder = { ...home, typeId: WONDER_TYPE, id: 'wonder_lighthouse', kind: 'wonder' as const };
    const record = (typeId: number, editName: string, level: number) => ({
      tribeId: VIKING,
      typeId,
      level,
      bmd: 'data/engine2d/bin/bobs/ls_wonders.bmd',
      paletteName: 'wonders',
      editName,
      bobId: level,
    });
    const buildingBobs = [0, 1, 2].flatMap((level) => [
      record(home.typeId, 'viking house', level),
      record(WONDER_TYPE, 'wonder lighthouse', level),
    ]);
    const look = (typeId: number, editName: string) => ({
      set: 'viking',
      typeId,
      record: { tribeId: VIKING, editName },
      stageLevels: [0, 1, 2],
    });
    const choices = playerChoices(
      {
        ...base,
        tribes: base.tribes.map((row) => (row.typeId === VIKING ? { ...row, buildingSet: 'viking' } : row)),
        buildings: [...base.buildings, wonder],
        buildingBobs,
        buildingSets: [{ id: 'viking', nation: VIKING }],
        buildingLooks: [look(home.typeId, 'viking house'), look(WONDER_TYPE, 'wonder lighthouse')],
      },
      names,
    );
    expect([choices.houseIn('viking', home.id), choices.houseIn('viking', wonder.id)]).toEqual([
      { houseType: home.id, set: 'viking' },
      { houseType: wonder.id, set: 'viking', stage: 2 },
    ]);
  });

  it('offers every look of a type in each set that has it, and moves a house between sets', () => {
    const base = sandboxContent();
    const home = base.buildings.find((row) => row.id === 'home_level_00');
    if (home === undefined) throw new Error('the sandbox lacks a home');
    const look = (set: string, variant: string | undefined, stageLevels: number[], mapOnly = false) => ({
      set,
      typeId: home.typeId,
      ...(variant === undefined ? {} : { variant }),
      record: { tribeId: VIKING, editName: `${set} ${variant ?? 'house'}` },
      stageLevels,
      ...(mapOnly ? { mapOnly: true as const } : {}),
    });
    const choices = playerChoices(
      {
        ...base,
        buildingSets: [
          { id: 'viking', nation: VIKING },
          { id: 'viking_old', nation: VIKING },
          { id: 'ruins' },
        ],
        buildingLooks: [
          // A look only maps place comes first: „Postaw” still puts up the one the set builds.
          look('viking', 'burnt', [0], true),
          look('viking', undefined, [0, 1]),
          look('viking', 'tall', [0, 1, 2]),
          look('viking_old', 'tall', [0]),
        ],
      },
      names,
    );
    expect(choices.buildingSets).toEqual([
      { id: 'viking', nation: 'viking' },
      { id: 'viking_old', nation: 'viking' },
      { id: 'ruins', nation: undefined },
    ]);
    expect(choices.typesIn('viking')).toEqual([home.id]);
    expect(choices.setsWith(home.id).map(({ id }) => id)).toEqual(['viking', 'viking_old']);
    expect(choices.houseIn('viking', home.id)).toEqual({ houseType: home.id, set: 'viking' });
    expect(
      choices
        .looksOf({ houseType: home.id, set: 'viking' })
        .map((each) => [each.variant, each.stages, each.mapOnly]),
    ).toEqual([
      ['burnt', 1, true],
      [undefined, 2, false],
      ['tall', 3, false],
    ]);
    // The same variant where the other set has it, at the stage it reaches; else the look it builds.
    const tall = { houseType: home.id, set: 'viking', variant: 'tall', stage: 2 };
    expect(choices.inSet(tall, 'viking_old')).toEqual({
      houseType: home.id,
      set: 'viking_old',
      variant: 'tall',
    });
    expect(choices.inSet({ houseType: home.id, set: 'viking_old', variant: 'tall' }, 'viking')).toEqual({
      houseType: home.id,
      set: 'viking',
      variant: 'tall',
    });
    expect(choices.inSet(tall, 'ruins')).toBeUndefined();
    expect(choices.houseNation(tall)).toBe('viking');
  });

  it("raises a nation's house as the new tribe's look of its variant or its default, a shared set's as is", () => {
    const base = sandboxContent();
    const home = base.buildings.find((row) => row.id === 'home_level_00');
    const [viking] = base.tribes;
    if (home === undefined || viking === undefined) throw new Error('the sandbox lacks a home or a viking');
    const look = (set: string, variant: string | undefined, stageLevels: number[]) => ({
      set,
      typeId: home.typeId,
      ...(variant === undefined ? {} : { variant }),
      record: { tribeId: VIKING, editName: `${set} ${variant ?? 'house'}` },
      stageLevels,
    });
    const { houses } = playerChoices(
      {
        ...base,
        tribes: [
          { ...viking, buildingSet: 'viking' },
          { ...viking, typeId: FRANK, id: 'frank', buildingSet: 'frank' },
        ],
        buildingSets: [{ id: 'viking', nation: VIKING }, { id: 'frank', nation: FRANK }, { id: 'walls' }],
        buildingLooks: [
          look('viking', 'stone', [0, 1, 2]),
          look('viking', 'tall', [0, 1]),
          // The frank set builds its unnamed look and has no stone one.
          look('frank', undefined, [0]),
          look('frank', 'tall', [0, 1]),
          look('walls', 'wall', [0]),
        ],
      },
      names,
    );
    const vikingHouse = (variant: string, stage: number) => ({
      houseType: home.id,
      set: 'viking',
      variant,
      stage,
    });
    expect(houses.forTribe({ houseType: home.id, set: 'walls', variant: 'wall' }, 'frank')).toEqual({
      houseType: home.id,
      set: 'walls',
      variant: 'wall',
    });
    expect(houses.forTribe(vikingHouse('tall', 1), 'frank')).toEqual({
      houseType: home.id,
      set: 'frank',
      variant: 'tall',
      stage: 1,
    });
    expect(houses.forTribe(vikingHouse('stone', 0), 'frank')).toEqual({ houseType: home.id, set: 'frank' });
    // The frank default has one stage, so a stone house past it has no frank look.
    expect(houses.forTribe(vikingHouse('stone', 2), 'frank')).toBeUndefined();
  });

  it('offers a gatherer the goods his flag takes, a vehicle its hold and its seats, and tells a hero', () => {
    const choices = playerChoices(sandboxContent(), names);
    expect(choices.gatherGoods('collector').map((good) => good.slug)).toEqual(
      expect.arrayContaining(['wood', 'stone', 'mud']),
    );
    expect(choices.gatherGoods('woman')).toEqual([]);
    // A catapult carries nothing and seats its commander alone; a ship's crew starts aboard.
    expect(choices.cargo('catapult')).toBeUndefined();
    expect(choices.cargo('handcart')?.room).toBe(15);
    expect(choices.cargo('handcart')?.goods.has('wood')).toBe(true);
    const seats = (vehicle: string) => {
      const type = choices.crewRules.vehicle(vehicle);
      return type === undefined ? null : [type.seats, type.boarded, type.admits('carrier')];
    };
    expect([seats('catapult'), seats('ship_small'), seats('cart_no_ox')]).toEqual([
      [1, false, false],
      [20, true, true],
      null,
    ]);
    expect(choices.experienceTracks[0]).toEqual({
      slug: 'collector_general',
      job: 'collector',
      jobName: 'collector',
      goods: [],
    });
    // The sandbox declares no hero, so one is added the way a mission map's content carries it.
    const base = sandboxContent();
    const withHero = {
      ...base,
      jobs: [
        ...base.jobs,
        {
          typeId: JOB_HERO,
          id: 'hero_unarmed',
          allowedAtomics: [],
          forbiddenAtomics: [],
          plays: { profession: JOB_HERO, hero: 1 },
        },
      ],
    };
    const heroChoices = playerChoices(withHero, names);
    expect([heroChoices.isHero('hero_unarmed'), heroChoices.isHero('collector')]).toEqual([true, false]);
  });
});
