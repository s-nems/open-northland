import { JOB_BABY_FEMALE, JOB_CIVILIST, JOB_MASON, JOB_WOMAN } from '@open-northland/content/catalog/jobs';
import type { GuiStrings } from '@open-northland/content/gui/gfx';
import {
  installOriginalNames,
  installOriginalTribeNames,
  type NameContent,
  originalNameOverlay,
} from '@open-northland/content/gui/original-names';
import { currentLocale, installNameOverlay, messages, tribeName } from '@open-northland/i18n';
import { systems } from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** Synthetic tables over the sandbox rows, so no game text enters the test. */
const sandbox = sandboxContent();
const HERO_JOB = 42;
const COLLECTOR_GENERAL_TRACK = 2;
const FIGHT_XP = systems.FIGHT_EXPERIENCE_TYPE.PERSONAL;
const VIKING = 1;
const DUCKS = 31;
/** A tribe the sandbox content has no row for. */
const FRANK = 2;

function typeOf(rows: readonly { readonly typeId: number; readonly id: string }[], slug: string): number {
  const row = rows.find((r) => r.id === slug);
  if (row === undefined) throw new Error(`sandbox has no ${slug}`);
  return row.typeId;
}

function jobRow(slug: string): NameContent['jobs'][number] {
  const row = sandbox.jobs.find((r) => r.id === slug);
  if (row === undefined) throw new Error(`sandbox has no job ${slug}`);
  return row;
}

/** Two vehicle jobs that share one slug. */
const CART_JOB = 50;
const OXCART_JOB = 51;
const SHARED_SLUG = 'vehicle_cart';

const content: NameContent = {
  ...sandbox,
  jobs: [
    ...sandbox.jobs,
    { ...jobRow('soldier_unarmed'), typeId: HERO_JOB, id: 'hero_unarmed' },
    { ...jobRow('civilian'), typeId: CART_JOB, id: SHARED_SLUG },
    { ...jobRow('civilian'), typeId: OXCART_JOB, id: SHARED_SLUG },
  ],
  tribes: sandbox.tribes.filter((tribe) => tribe.typeId !== FRANK),
};
const WOOD = typeOf(sandbox.goods, 'wood');
const HANDCART = typeOf(sandbox.goods, 'handcart');
const HANDCART_YARD = typeOf(sandbox.buildings, 'handcart');
const SCHOOL = typeOf(sandbox.buildings, 'school');
const SPEARMAN = typeOf(sandbox.jobs, 'soldier_spear_wooden');

const strings: GuiStrings = {
  goods: { [WOOD]: 'Fixture timber', [HANDCART]: 'Fixture barrow' },
  houses: { [SCHOOL]: 'Fixture academy', [HANDCART_YARD]: 'Fixture vehicle' },
  jobs: {
    [JOB_MASON]: 'Fixture stonecutter',
    [JOB_CIVILIST]: 'Fixture commoner',
    [JOB_BABY_FEMALE]: 'Fixture infant',
    [JOB_WOMAN]: 'Fixture lady',
    [SPEARMAN]: 'Fixture pikeman',
    [HERO_JOB]: 'Fixture bare-handed champion',
    [CART_JOB]: 'Fixture barrow driver',
    [OXCART_JOB]: 'Fixture ox driver',
  },
  jobsPlural: {
    [JOB_MASON]: 'Fixture stonecutters',
    [JOB_CIVILIST]: 'Fixture commoners',
    [JOB_WOMAN]: 'Fixture ladies',
    [SPEARMAN]: 'Fixture pikemen',
  },
  experiences: { [COLLECTOR_GENERAL_TRACK]: 'Fixture gathering', [FIGHT_XP]: 'Fixture brawling' },
  tribes: { [VIKING]: 'Fixture northman', [FRANK]: 'Fixture westman' },
};

afterEach(() => {
  installNameOverlay(currentLocale(), {});
  vi.unstubAllGlobals();
});

describe('originalNameOverlay', () => {
  it('maps each table to the catalog key it names', () => {
    const names = originalNameOverlay(strings, content);
    expect(names.goods).toEqual({ wood: 'Fixture timber', handcart: 'Fixture barrow' });
    expect(names.building?.school).toBe('Fixture academy');
    expect(names.profession).toMatchObject({ mason: 'Fixture stonecutter', idle: 'Fixture commoner' });
    expect(names.roleNames).toMatchObject({ baby_female: 'Fixture infant', civilian: 'Fixture commoner' });
    expect(names.soldierClass).toEqual({ soldier_spear_wooden: 'Fixture pikeman' });
    expect(names.heroNames).toEqual({ hero_unarmed: 'Fixture bare-handed champion' });
    expect(names.trackLabels).toEqual({ collector_general: 'Fixture gathering' });
    expect(names.weaponXp).toEqual({ fight: 'Fixture brawling' });
  });
});

describe('installed original names', () => {
  it('replace the catalog entries they cover and leave the rest authored', () => {
    const authored = messages();
    installOriginalNames(currentLocale(), strings, content);
    const shown = messages();
    expect(shown.goods.wood).toBe('Fixture timber');
    expect(shown.goods.flour).toBe(authored.goods.flour);
    expect(shown.building.school).toBe('Fixture academy');
    expect(shown.building.barracks).toBe(authored.building.barracks);
    expect(shown.profession.carrier).toBe(authored.profession.carrier);
    expect(tribeName(VIKING)).toBe('Fixture northman');
    expect(tribeName(DUCKS, 'ducks')).toBe('ducks');
  });
});

describe('launch-time tribe names', () => {
  const stubStrings = (body: GuiStrings | null): void => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          body === null ? new Response(null, { status: 404 }) : new Response(JSON.stringify(body)),
        ),
      ),
    );
  };

  it('name every tribe before any world boots, and a booted world keeps them', async () => {
    stubStrings(strings);
    const authoredGoods = messages().goods;
    await installOriginalTribeNames(currentLocale());
    expect([tribeName(VIKING), tribeName(FRANK)]).toEqual(['Fixture northman', 'Fixture westman']);
    expect(messages().goods).toEqual(authoredGoods);

    installOriginalNames(currentLocale(), strings, content);
    expect([tribeName(VIKING), tribeName(FRANK)]).toEqual(['Fixture northman', 'Fixture westman']);
  });
});
