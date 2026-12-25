import { z } from 'zod';
import { BalanceDamage, MAX_BALANCE_DAMAGE_COLUMNS, MAX_BALANCE_VALUE } from './map-balance.js';
import { EquipCategory, EquipCriticalHit, EquipRestorePct } from './schema/actors/equipment.js';
import { AssetId } from './schema/maps/ids.js';

/** The most custom items a map may hold. */
export const MAX_CUSTOM_ITEMS = 128;

/** A custom item's slug: lowercase words joined by hyphens, at most 48 characters. */
export const CustomItemId = z
  .string()
  .min(1)
  .max(48)
  .refine((id) => /^[a-z][a-z0-9-]*$/.test(id), 'Use lowercase letters, digits and hyphens');

/** The icon a custom item shows: another content good's icon or one of the map's pictures. */
export const CustomItemIcon = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('good'), good: z.string().min(1).max(64) }),
  z.strictObject({ kind: z.literal('picture'), asset: AssetId }),
]);
export type CustomItemIcon = z.infer<typeof CustomItemIcon>;

/**
 * Values a custom item replaces on its copied equipment: absent fields keep the base item's value.
 * `restorePct` and `criticalHit` replace their whole block so a field can be removed; `weaponDamage`
 * replaces single damage columns and leaves other columns of the base weapon untouched.
 */
export const CustomItemValues = z
  .strictObject({
    uses: z.number().int().positive().max(MAX_BALANCE_VALUE).optional(),
    workFactorPct: z.number().int().positive().max(MAX_BALANCE_VALUE).optional(),
    restorePct: EquipRestorePct.optional(),
    stopsToDrink: z.boolean().optional(),
    damageDealtPct: z.number().int().positive().max(MAX_BALANCE_VALUE).optional(),
    criticalHit: EquipCriticalHit.optional(),
    damageTakenPct: z.number().int().min(0).max(100).optional(),
    walkStepTicksSaved: z.number().int().positive().max(MAX_BALANCE_VALUE).optional(),
    frostOnHitPct: z.number().int().positive().max(MAX_BALANCE_VALUE).optional(),
    weaponDamage: z.array(BalanceDamage).max(MAX_BALANCE_DAMAGE_COLUMNS).optional(),
    weaponWeight: z.number().int().nonnegative().max(MAX_BALANCE_VALUE).optional(),
    armorBlockingValue: z.number().int().nonnegative().max(MAX_BALANCE_VALUE).optional(),
    armorWeight: z.number().int().nonnegative().max(MAX_BALANCE_VALUE).optional(),
  })
  .superRefine((values, ctx) => {
    const armors = new Set<number>();
    for (const [at, damage] of (values.weaponDamage ?? []).entries()) {
      if (armors.has(damage.armor)) {
        ctx.addIssue({ code: 'custom', message: 'listed twice', path: ['weaponDamage', at, 'armor'] });
      }
      armors.add(damage.armor);
    }
  });
export type CustomItemValues = z.infer<typeof CustomItemValues>;

/**
 * One item the map defines itself: rules and equip values copied from the content's equippable good
 * named in `base`, with its own name, slot, icon and optional value overrides.
 */
export const CustomItem = z.strictObject({
  id: CustomItemId,
  /** The numeric good id the compiled content gives the item; unique within the map. */
  typeId: z.number().int().min(1),
  /** The name the editor and the game show. */
  name: z.string().min(1).max(64),
  /** The content good whose function the item copies; a content good's slug. */
  base: z.string().min(1).max(64),
  /** The equipment slot the item fills; it must match the base good's slot. */
  slot: EquipCategory,
  /** The item's icon; the base good's icon when `{ kind: 'good', good: base }`. */
  icon: CustomItemIcon,
  /** The graphic the item shows lying on the ground; the base good's when absent. */
  ground: CustomItemIcon.optional(),
  /** Values replacing the copied ones; absent keeps the base item's values. */
  values: CustomItemValues.optional(),
});
export type CustomItem = z.infer<typeof CustomItem>;
