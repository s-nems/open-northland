import {
  JOB_BUILDER,
  JOB_CARRIER,
  JOB_CIVILIST,
  JOB_COLLECTOR,
  JOB_FISHER,
  JOB_HERO,
  JOB_HUNTER,
  JOB_SCOUT,
  JOB_SOLDIER,
} from '@open-northland/content/catalog/jobs';
import type { ContentSet } from '@open-northland/data';
import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { components, fx, systems, type WorldSnapshot } from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import type { ActionCommandId } from '../../../../src/hud/action-ring/index.js';
import {
  allowedActions,
  orderRecipients,
  withheldActions,
} from '../../../../src/view/unit-controls/action-ring/menu-state.js';
import { schoolStudents } from '../../../../src/view/unit-controls/panels/school-dialog.js';

/**
 * Which orders the ring offers a selection: the per-settler gates mirror what each simulation command
 * accepts, and a selection of several keeps the group orders any member allows.
 */

/** One per process: every case here reads the same session content. */
const content = sandboxContent();

const TRIBE = 1;
const HOME = 50;
const WORKSHOP = 51;
const BARRACKS = 52;
const SITE = 53;
const FLAG = 54;
const CART = 55;
interface Opts {
  readonly female?: boolean;
  readonly child?: boolean;
  readonly spouse?: number;
  readonly growingChild?: number;
  readonly home?: boolean;
  readonly workplace?: boolean;
  readonly stance?: number;
  readonly drilling?: boolean;
  readonly site?: boolean;
  readonly workFlag?: boolean;
  readonly noRegeneration?: boolean;
  readonly rider?: boolean;
  readonly tribe?: number;
  readonly behaviour?: number;
  /** The seat that owns the settler, as a person. */
  readonly owner?: number;
}

function settler(id: number, jobType: number, opts: Opts = {}): Ent {
  return {
    id,
    components: {
      Settler: { jobType, tribe: opts.tribe ?? TRIBE },
      Position: { x: fx.fromInt(id), y: fx.fromInt(id) },
      ...(opts.female === true ? { Female: {} } : {}),
      ...(opts.child === true ? { Age: { ticks: 0, stage: 'child' } } : {}),
      ...(opts.spouse !== undefined
        ? { Marriage: { spouse: opts.spouse, child: opts.growingChild ?? null } }
        : {}),
      ...(opts.home === true ? { Residence: { home: HOME } } : {}),
      ...(opts.workplace === true ? { JobAssignment: { workplace: WORKSHOP } } : {}),
      ...(opts.stance !== undefined ? { Stance: { mode: opts.stance, anchorCell: null } } : {}),
      ...(opts.drilling === true ? { TrainingOrder: { house: BARRACKS, drillTicksLeft: 10 } } : {}),
      ...(opts.site === true ? { SiteAssignment: { site: SITE, pinned: true } } : {}),
      ...(opts.workFlag === true ? { WorkFlag: { flag: FLAG, radius: 24 } } : {}),
      ...(opts.noRegeneration === true ? { NoRegeneration: { prohibited: true } } : {}),
      ...(opts.behaviour !== undefined ? { MissionBehaviour: { flags: opts.behaviour } } : {}),
      ...(opts.rider === true ? { Rider: { vehicle: CART, boarding: false } } : {}),
      ...(opts.owner !== undefined ? { Owner: { player: opts.owner }, Person: {} } : {}),
    },
  };
}

const allowed = (snapshot: WorldSnapshot, ids: readonly number[]): ActionCommandId[] =>
  [...allowedActions(content, snapshot, ids)].sort();

describe('allowedActions - one settler', () => {
  it('offers nothing for an empty or non-settler selection', () => {
    expect(allowed(snapshotOf([]), [])).toEqual([]);
    expect(allowed(snapshotOf([settler(1, JOB_COLLECTOR)]), [99])).toEqual([]);
  });

  it('offers a lone collector the walk, needs, talk, trade, place, strike and wedding orders but no releases', () => {
    const snapshot = snapshotOf([settler(1, JOB_COLLECTOR)]);
    expect(allowed(snapshot, [1])).toEqual(
      [
        'assignHome',
        'assignLearningPlace',
        'assignVehicle',
        'assignWorkArea',
        'assignWorkPlace',
        'attackAnimal',
        'attackBuilding',
        'attackInhabitants',
        'attackVehicle',
        'changeEquipment',
        'changeProfession',
        'eat',
        'goTo',
        'marry',
        'pray',
        'sleep',
        'talk',
      ].sort(),
    );
  });

  it('offers talk and prayer to the trades whose atomics allow them', () => {
    // Prayer is inherited from the civilian; a trade's explicit prohibition wins over that grant.
    const talkative: ContentSet = {
      ...content,
      jobs: content.jobs.map((job) =>
        job.typeId === JOB_COLLECTOR
          ? {
              ...job,
              allowedAtomics: [...job.allowedAtomics, components.TALK_ATOMIC_ID],
            }
          : job.typeId === JOB_HUNTER
            ? {
                ...job,
                forbiddenAtomics: [
                  ...job.forbiddenAtomics,
                  systems.PRAY_ATOMIC_ID,
                  components.TALK_ATOMIC_ID,
                ],
              }
            : job,
      ),
    };
    const snapshot = snapshotOf([settler(1, JOB_COLLECTOR), settler(2, JOB_HUNTER)]);
    const collector = allowedActions(talkative, snapshot, [1]);
    expect(collector.has('talk')).toBe(true);
    expect(collector.has('pray')).toBe(true);
    const hunter = allowedActions(talkative, snapshot, [2]);
    expect(hunter.has('talk')).toBe(false);
    expect(hunter.has('pray')).toBe(false);
  });

  it('sends any adult at a settler, the other strikes at men and heroines, the position at fighters', () => {
    const man = allowedActions(content, snapshotOf([settler(1, JOB_COLLECTOR)]), [1]);
    expect(man.has('attackInhabitants')).toBe(true);
    expect(man.has('attackBuilding')).toBe(true);
    expect(man.has('attackPosition')).toBe(false);
    const woman = allowedActions(content, snapshotOf([settler(1, JOB_CIVILIST, { female: true })]), [1]);
    expect(woman.has('attackInhabitants')).toBe(true);
    expect(woman.has('attackBuilding')).toBe(false);
    // The sandbox catalog holds no hero trade; the served content names every one of them `hero*`.
    const civilian = content.jobs.find((job) => job.typeId === JOB_CIVILIST);
    if (civilian === undefined) throw new Error('the sandbox has no civilian row');
    const heroineRow = {
      ...civilian,
      id: 'heroine_bow_xena',
      typeId: JOB_HERO,
      plays: { profession: JOB_HERO, hero: 5 },
    };
    const withHeroine: ContentSet = { ...content, jobs: [...content.jobs, heroineRow] };
    const heroine = allowedActions(withHeroine, snapshotOf([settler(1, JOB_HERO, { female: true })]), [1]);
    expect(heroine.has('attackBuilding')).toBe(true);
    expect(heroine.has('attackPosition')).toBe(true);
    const child = allowedActions(content, snapshotOf([settler(1, JOB_CIVILIST, { child: true })]), [1]);
    expect(child.has('attackInhabitants')).toBe(false);
  });

  it('adds the release orders once a post, a home, a site or a drill is held', () => {
    const snapshot = snapshotOf([settler(1, JOB_COLLECTOR, { home: true, workplace: true })]);
    const set = allowedActions(content, snapshot, [1]);
    expect(set.has('removeHome')).toBe(true);
    expect(set.has('removeWorkPlace')).toBe(true);
    expect(set.has('removeBuildingSite')).toBe(false);
    expect(set.has('removeLearningPlace')).toBe(false);
    const pinned = allowedActions(content, snapshotOf([settler(1, JOB_BUILDER, { site: true })]), [1]);
    expect(pinned.has('removeBuildingSite')).toBe(true);
    const drilling = allowedActions(
      content,
      snapshotOf([settler(1, JOB_COLLECTOR, { drilling: true })]),
      [1],
    );
    expect(drilling.has('removeLearningPlace')).toBe(true);
    const riding = allowedActions(content, snapshotOf([settler(1, JOB_COLLECTOR, { rider: true })]), [1]);
    expect(riding.has('removeVehicle')).toBe(true);
    expect(set.has('removeVehicle')).toBe(false);
  });

  it('offers no way off a pinned ship, where the order would act on the ship and not the cart', () => {
    const rider = settler(1, JOB_COLLECTOR, { rider: true });
    const ship = (rider.components.Rider as { vehicle: number }).vehicle;
    const aboard = {
      ...rider,
      components: {
        ...rider.components,
        TradeShip: { vehicle: ship },
        HaulingCart: { vehicle: CART },
      },
    };
    expect(allowedActions(content, snapshotOf([aboard]), [1]).has('removeVehicle')).toBe(false);
  });

  it('keeps the trade and the equipment orders from a woman', () => {
    const snapshot = snapshotOf([settler(1, JOB_CIVILIST, { female: true })]);
    expect(allowed(snapshot, [1])).toEqual(
      ['assignHome', 'assignVehicle', 'attackInhabitants', 'eat', 'goTo', 'marry', 'sleep'].sort(),
    );
  });

  it('offers a hero no building or trade order, alone or beside a man who takes them, but its bag', () => {
    // The sandbox catalog holds no hero trade; the served content names every one of them `hero*`.
    const heroContent = {
      ...content,
      jobs: content.jobs.map((job) =>
        job.typeId === JOB_SOLDIER
          ? { ...job, id: 'hero_test', plays: { profession: JOB_SOLDIER, hero: 1 } }
          : job,
      ),
    };
    const snapshot = snapshotOf([settler(1, JOB_SOLDIER), settler(2, JOB_COLLECTOR)]);
    const hero = allowedActions(heroContent, snapshot, [1]);
    for (const id of ['assignHome', 'assignLearningPlace', 'assignWorkPlace', 'changeProfession'] as const) {
      expect(hero.has(id), id).toBe(false);
    }
    expect(hero.has('changeEquipment')).toBe(true);
    expect(orderRecipients(heroContent, snapshot, [1, 2], 'assignWorkPlace')).toEqual([2]);
    expect(orderRecipients(heroContent, snapshot, [1, 2], 'assignHome')).toEqual([2]);
  });

  it('gives a growing child the walk and the needs alone', () => {
    const snapshot = snapshotOf([settler(1, JOB_CIVILIST, { child: true })]);
    expect(allowed(snapshot, [1])).toEqual(['eat', 'goTo', 'sleep']);
  });

  it('shows the work area only once the gatherer carries a flag to draw it around', () => {
    const bare = allowedActions(content, snapshotOf([settler(1, JOB_COLLECTOR)]), [1]);
    expect(bare.has('assignWorkArea')).toBe(true);
    expect(bare.has('showWorkArea')).toBe(false);
    const flagged = allowedActions(content, snapshotOf([settler(1, JOB_COLLECTOR, { workFlag: true })]), [1]);
    expect(flagged.has('showWorkArea')).toBe(true);
  });

  it('offers a post flag to a carrier at a warehouse or a recipe workshop, and to a posted field worker', () => {
    const HEADQUARTERS = 1;
    const WELL = 10;
    const FARM = 12;
    const MILL = 13;
    const postedAt = (
      buildingType: number,
      flagged = false,
      job = JOB_CARRIER,
    ): ReadonlySet<ActionCommandId> => {
      const worker = settler(1, job, { workplace: true });
      const flag = flagged ? { HaulFlag: { flag: FLAG, radius: 32 } } : {};
      const snapshot = snapshotOf([
        { ...worker, components: { ...worker.components, ...flag } },
        { id: WORKSHOP, components: { Building: { buildingType } } },
      ]);
      return allowedActions(content, snapshot, [1]);
    };
    for (const post of [HEADQUARTERS, MILL]) {
      expect(postedAt(post).has('assignWorkArea')).toBe(true);
      expect(postedAt(post).has('showWorkArea')).toBe(false);
      expect(postedAt(post, true).has('showWorkArea')).toBe(true);
    }
    for (const post of [WELL, FARM]) expect(postedAt(post).has('assignWorkArea')).toBe(false);
    for (const job of [JOB_COLLECTOR, JOB_HUNTER, JOB_FISHER]) {
      expect(postedAt(HEADQUARTERS, false, job).has('assignWorkArea')).toBe(true);
      expect(postedAt(HEADQUARTERS, false, job).has('showWorkArea')).toBe(false);
      expect(postedAt(HEADQUARTERS, true, job).has('showWorkArea')).toBe(true);
    }
    expect(allowedActions(content, snapshotOf([settler(1, JOB_CARRIER)]), [1]).has('assignWorkArea')).toBe(
      false,
    );
  });

  it('offers a soldier the regeneration toggle that flips the state it is in', () => {
    const allowing = allowedActions(content, snapshotOf([settler(1, JOB_SOLDIER)]), [1]);
    expect(allowing.has('prohibitRegeneration')).toBe(true);
    expect(allowing.has('allowRegeneration')).toBe(false);
    const held = allowedActions(
      content,
      snapshotOf([settler(1, JOB_SOLDIER, { noRegeneration: true })]),
      [1],
    );
    expect(held.has('allowRegeneration')).toBe(true);
    expect(held.has('prohibitRegeneration')).toBe(false);
  });

  it('swaps the work area for the building site on a builder and adds the scout orders on a scout', () => {
    const builder = allowedActions(content, snapshotOf([settler(1, JOB_BUILDER)]), [1]);
    expect(builder.has('assignBuildingSite')).toBe(true);
    expect(builder.has('assignWorkArea')).toBe(false);
    expect(builder.has('showWorkArea')).toBe(false);
    const scout = allowedActions(content, snapshotOf([settler(1, JOB_SCOUT)]), [1]);
    expect(scout.has('erectSignpost')).toBe(true);
    expect(scout.has('explore')).toBe(true);
    expect(scout.has('assignBuildingSite')).toBe(false);
  });

  it('offers a soldier the attack position and every mode but the one it holds', () => {
    const snapshot = snapshotOf([settler(1, JOB_SOLDIER, { stance: systems.MILITARY_MODE.ATTACK })]);
    const set = allowedActions(content, snapshot, [1]);
    expect(set.has('attackPosition')).toBe(true);
    expect(set.has('attackInhabitants')).toBe(true);
    expect(set.has('attackMode')).toBe(false);
    expect(set.has('defenceMode')).toBe(true);
    expect(set.has('ignorantMode')).toBe(true);
    // Regeneration is never prohibited here, so the lone soldier is offered the prohibit toggle only.
    expect(set.has('prohibitRegeneration')).toBe(true);
    expect(set.has('allowRegeneration')).toBe(false);
    // A civilian never sees the military orders.
    const civil = allowedActions(content, snapshotOf([settler(1, JOB_COLLECTOR)]), [1]);
    expect(civil.has('attackPosition')).toBe(false);
    expect(civil.has('defenceMode')).toBe(false);
    expect(civil.has('prohibitRegeneration')).toBe(false);
  });
});

describe('allowedActions - family orders', () => {
  it('offers the wedding with no partner anywhere, so the order can report there is none', () => {
    const snapshot = snapshotOf([
      settler(1, JOB_COLLECTOR),
      settler(2, JOB_CIVILIST, { female: true, spouse: 3 }),
      settler(3, JOB_COLLECTOR, { spouse: 2 }),
      settler(4, JOB_CIVILIST, { female: true, tribe: TRIBE + 1 }),
    ]);
    expect(allowedActions(content, snapshot, [1]).has('marry')).toBe(true);
  });

  it('drops it while the seeker is off to drill, which the wedding order refuses', () => {
    const snapshot = snapshotOf([
      settler(1, JOB_COLLECTOR, { drilling: true }),
      settler(2, JOB_CIVILIST, { female: true }),
    ]);
    expect(allowedActions(content, snapshot, [1]).has('marry')).toBe(false);
  });

  it('offers a wife with a home both children while her husband lives and none of hers is growing', () => {
    const couple = [
      settler(1, JOB_CIVILIST, { female: true, spouse: 2, home: true }),
      settler(2, JOB_COLLECTOR, { spouse: 1, home: true }),
    ];
    const wife = allowedActions(content, snapshotOf(couple), [1]);
    expect(wife.has('haveBoy')).toBe(true);
    expect(wife.has('haveGirl')).toBe(true);
    expect(wife.has('marry')).toBe(false);
    // The husband gets no child order, and a growing child blocks the next one.
    expect(allowedActions(content, snapshotOf(couple), [2]).has('haveBoy')).toBe(false);
    const raising = snapshotOf([
      settler(1, JOB_CIVILIST, { female: true, spouse: 2, growingChild: 3, home: true }),
      settler(2, JOB_COLLECTOR, { spouse: 1, home: true }),
      settler(3, JOB_CIVILIST, { child: true }),
    ]);
    expect(allowedActions(content, raising, [1]).has('haveGirl')).toBe(false);
  });

  it('offers a homeless wife no child, as the sim would block the order', () => {
    const homeless = snapshotOf([
      settler(1, JOB_CIVILIST, { female: true, spouse: 2 }),
      settler(2, JOB_COLLECTOR, { spouse: 1 }),
    ]);
    const wife = allowedActions(content, homeless, [1]);
    expect(wife.has('haveBoy')).toBe(false);
    expect(wife.has('haveGirl')).toBe(false);
  });
});

describe('the child orders at the population limit', () => {
  const SEAT = 0;
  const RULES = 90;
  const wedded = (): Ent[] => [
    settler(1, JOB_CIVILIST, { female: true, spouse: 2, home: true, owner: SEAT }),
    settler(2, JOB_COLLECTOR, { spouse: 1, home: true, owner: SEAT }),
  ];
  const limited = (limit: number, extra: Ent[] = []) =>
    snapshotOf([
      ...wedded(),
      ...extra,
      {
        id: RULES,
        components: { CustomRules: { ...components.standardCustomRules(), populationLimit: limit } },
      },
    ]);

  it('withholds them, greyed out with the reason, once the seat holds the limit', () => {
    const full = limited(2);
    expect(allowedActions(content, full, [1]).has('haveBoy')).toBe(false);
    expect(orderRecipients(content, full, [1], 'haveGirl')).toEqual([]);
    expect([...withheldActions(full, [1])]).toEqual([
      ['haveBoy', 'populationLimit'],
      ['haveGirl', 'populationLimit'],
    ]);
  });

  it('counts a birth under way against the limit', () => {
    const underWay = limited(3, [
      settler(3, JOB_CIVILIST, { female: true, spouse: 4, home: true, owner: SEAT }),
      settler(4, JOB_COLLECTOR, { spouse: 3, home: true, owner: SEAT }),
      { id: HOME, components: { MakingLove: { wife: 3 } } },
    ]);
    expect(withheldActions(underWay, [1]).has('haveBoy')).toBe(true);
  });

  it('offers them below the limit, livestock aside, and withholds nothing a wife could not order anyway', () => {
    const cow: Ent = {
      id: 5,
      components: { Settler: { jobType: JOB_COLLECTOR, tribe: TRIBE }, Owner: { player: SEAT } },
    };
    const room = limited(3, [cow]);
    expect(allowedActions(content, room, [1]).has('haveBoy')).toBe(true);
    expect(withheldActions(room, [1]).size).toBe(0);
    // The husband is offered no child order, at the limit or not.
    expect(withheldActions(limited(2), [2]).size).toBe(0);
  });
});

describe('allowedActions - several settlers', () => {
  it('drops the single-settler orders and keeps what any member allows', () => {
    const snapshot = snapshotOf([
      settler(1, JOB_SOLDIER, { stance: systems.MILITARY_MODE.ATTACK }),
      settler(2, JOB_SOLDIER, { stance: systems.MILITARY_MODE.DEFEND }),
    ]);
    // A group is offered all three modes and both regeneration toggles whatever each member holds.
    expect(allowed(snapshot, [1, 2])).toEqual(
      [
        'allowRegeneration',
        'assignHome',
        'assignLearningPlace',
        'assignWorkPlace',
        'attackAnimal',
        'attackBuilding',
        'attackInhabitants',
        'attackMode',
        'attackPosition',
        'attackVehicle',
        'changeEquipment',
        'changeProfession',
        'defenceMode',
        'eat',
        'ignorantMode',
        'prohibitRegeneration',
        'sleep',
      ].sort(),
    );
  });

  it('keeps an order one member refuses and sends it to the members that allow it', () => {
    const snapshot = snapshotOf([settler(1, JOB_SOLDIER), settler(2, JOB_COLLECTOR)]);
    const set = allowedActions(content, snapshot, [1, 2]);
    expect(set.has('attackPosition')).toBe(true);
    expect(set.has('defenceMode')).toBe(true);
    expect(orderRecipients(content, snapshot, [1, 2], 'attackPosition')).toEqual([1]);
    expect(orderRecipients(content, snapshot, [1, 2], 'defenceMode')).toEqual([1]);
    expect(orderRecipients(content, snapshot, [1, 2], 'changeProfession')).toEqual([1, 2]);
  });

  it('sends a marriage order to the unmarried members only', () => {
    const snapshot = snapshotOf([
      settler(1, JOB_CIVILIST, { female: true }),
      settler(2, JOB_CIVILIST, { female: true }),
      settler(3, JOB_CIVILIST, { female: true }),
      settler(4, JOB_COLLECTOR, { spouse: 7 }),
      settler(5, JOB_COLLECTOR, { spouse: 8 }),
      settler(6, JOB_COLLECTOR),
      settler(7, JOB_CIVILIST, { female: true, spouse: 4 }),
      settler(8, JOB_CIVILIST, { female: true, spouse: 5 }),
    ]);
    const group = [1, 2, 3, 4, 5, 6];
    expect(allowedActions(content, snapshot, group).has('marry')).toBe(true);
    expect(orderRecipients(content, snapshot, group, 'marry')).toEqual([1, 2, 3, 6]);
  });

  it('sends a home order to every adult and a release only to the housed', () => {
    const snapshot = snapshotOf([
      settler(1, JOB_CIVILIST, { female: true, home: true }),
      settler(2, JOB_CIVILIST, { female: true }),
      settler(3, JOB_CIVILIST, { child: true }),
    ]);
    expect(orderRecipients(content, snapshot, [1, 2, 3], 'assignHome')).toEqual([1, 2]);
    expect(orderRecipients(content, snapshot, [1, 2, 3], 'removeHome')).toEqual([1]);
  });

  it('sends a single-settler order to nobody in a group', () => {
    const snapshot = snapshotOf([settler(1, JOB_SCOUT), settler(2, JOB_SCOUT)]);
    expect(allowedActions(content, snapshot, [1, 2]).has('erectSignpost')).toBe(false);
    expect(orderRecipients(content, snapshot, [1, 2], 'erectSignpost')).toEqual([]);
    expect(orderRecipients(content, snapshot, [1], 'erectSignpost')).toEqual([1]);
  });

  it('sends every scout of a group exploring', () => {
    const snapshot = snapshotOf([
      settler(1, JOB_SCOUT),
      settler(2, JOB_SCOUT),
      settler(3, JOB_CIVILIST, { child: true }),
    ]);
    expect(orderRecipients(content, snapshot, [1, 2, 3], 'explore')).toEqual([1, 2]);
  });
});

describe('orders a map script took away', () => {
  const { JOB_LOCKED, NOT_CONTROLLABLE } = MISSION_BEHAVIOUR;

  it('offers a unit a script put out of reach no order, and a group sends it none', () => {
    const state = snapshotOf([
      settler(1, JOB_SOLDIER, { behaviour: NOT_CONTROLLABLE }),
      settler(2, JOB_SOLDIER),
    ]);
    expect(allowed(state, [1])).toEqual([]);
    expect(orderRecipients(content, state, [1, 2], 'defenceMode')).toEqual([2]);
  });

  it('keeps a locked trade out of the profession and learning-place orders', () => {
    const state = snapshotOf([settler(1, JOB_COLLECTOR, { behaviour: JOB_LOCKED })]);
    const offered = allowed(state, [1]);
    expect(offered).not.toContain('changeProfession');
    expect(offered).not.toContain('assignLearningPlace');
    expect(offered).toContain('assignWorkPlace'); // a post keeps the trade it has
    expect(schoolStudents(content, state, [1])).toEqual([]);
  });
});

describe('school students', () => {
  it('excludes women, children and heroes, keeping eligible men in a mixed selection', () => {
    const heroContent = {
      ...content,
      jobs: content.jobs.map((job) =>
        job.typeId === JOB_SOLDIER
          ? { ...job, id: 'hero_test', plays: { profession: JOB_SOLDIER, hero: 1 } }
          : job,
      ),
    };
    const state = snapshotOf([
      settler(1, JOB_COLLECTOR),
      settler(2, JOB_CIVILIST, { female: true }),
      settler(3, JOB_CIVILIST, { child: true }),
      settler(4, JOB_SOLDIER),
    ]);
    expect(schoolStudents(heroContent, state, [1, 2, 3, 4])).toEqual([1]);
    for (const id of [2, 3, 4]) expect(schoolStudents(heroContent, state, [id])).toEqual([]);
  });
});
