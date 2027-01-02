import {
  type CharacterPalette,
  createHumanPaletteIdentity,
  type HumanPaletteIdentity,
  UNARMORED_TIER,
} from '../../../data/palettes/human-palettes.js';
import type { DrawItem } from '../../../data/scene/index.js';
import { HUMAN_HEAD_ROW_OFFSET } from '../../textures/human-palette-lut.js';
import { type SpriteSheet, sheetRevision } from '../../textures/sprite-sheet.js';
import { cartDriveLook } from './cart-drive.js';
import { humanCharacter, isUnseenHuman } from './character.js';
import type { ResolvedLayer } from './resolved-layer.js';

/** The look of a character loaded without palette data: the book's fallback base alone. */
const BASE_ONLY: CharacterPalette = { body: '', head: '', random: [] };

/**
 * Write the palette identity `item` draws with into `out`: an indexed settler's own, or a driven cart's
 * driver with the cart's recipe. False for anything drawn without the human LUT.
 *
 * Approximations, since the sim keeps no palette history: the palettes are recomposed from what the human
 * is now, not built up over its life.
 * - A job's `[jobchangegraphics]` recipe (its own record's, else its base job's) applies whenever the
 *   human holds that job, not only after changing into it.
 * - The rolled `gfxpaletterandom` recipe comes from the current look's record, so a civilian turned
 *   soldier rolls from the soldier's list and a child's roll switches when it grows up.
 * - The armor recipe follows the armor worn now, tier 0 for a soldier wearing none; the original applies
 *   it at the job change, with the armor worn then.
 * - A cart's driver is drawn without the recipes its map laid over it.
 *
 * A fixed-by-job character (the heroes) is an authored identity: its worn armor still counts in combat
 * but adds no armor recipe.
 */
export function humanPaletteIdentity(
  sheet: SpriteSheet | undefined,
  item: DrawItem,
  out: HumanPaletteIdentity,
): boolean {
  const lut = sheet?.palette;
  const characters = sheet?.characters;
  if (lut === undefined || characters === undefined) return false;
  // A cart drawn as its driver, commander inside or carrier pulling it, reads the driver's identity.
  const driven = cartDriveLook(sheet, item);
  if (item.kind === 'vehicle' || driven !== undefined) {
    const driver = item.driver;
    if (driven === undefined || driver === undefined) return false;
    out.look = driven.character.palette ?? BASE_ONLY;
    out.player = item.player ?? 0;
    out.female = driver.female === true;
    out.jobChange = lut.book.jobChangeRecipe(driver.tribe, driver.jobType);
    out.armorTier = undefined;
    out.weaponRamp = undefined;
    out.scripted = undefined;
    out.cart = driven.cartRecipe;
    out.carried = undefined;
    out.seed = driver.ref;
    return true;
  }
  if (item.tribe !== undefined && characters.animals?.tribes.has(item.tribe) === true) return false;
  if (isUnseenHuman(characters, item)) return false;
  const young = item.young === true;
  const character = humanCharacter(characters, item.tribe, item.jobType, young, item.weaponGood, item.ref);
  if (character.indexed === false) return false;
  const table = (item.tribe !== undefined ? characters.byTribe?.[item.tribe] : undefined) ?? characters;
  const fixed = !young && item.jobType !== undefined && table.fixedByJob?.[item.jobType] !== undefined;
  const armorGood = item.armorGood;
  out.look = character.palette ?? BASE_ONLY;
  out.player = item.player ?? 0;
  // Original behavior: a fixed hero look takes the men's player recipe, which paints the body's team
  // band. The women's recipe paints only the dress band of the regular female bodies, so the heroine's
  // heroine-bow look on a male body (the Frankish Santa, a tribe's soldier fallback) keeps its team
  // colour. Heroine-Xena's own look overrides both bands with its recipe, so its colour is unaffected.
  out.female = item.female === true && !fixed;
  out.jobChange = lut.book.jobChangeRecipe(item.tribe, character.paletteJobType ?? item.jobType);
  const worn = armorGood == null ? undefined : lut.armor.tierByGood.get(armorGood);
  const soldier = item.jobType !== undefined && lut.armor.soldierJobs.has(item.jobType);
  out.armorTier = fixed ? undefined : (worn ?? (soldier ? UNARMORED_TIER : undefined));
  out.weaponRamp =
    item.jobType === undefined ? undefined : character.palette?.weapon?.rampByJob[item.jobType];
  out.scripted = item.scriptedLook;
  out.cart = undefined;
  out.carried = item.carrying === true ? item.carryGood : undefined;
  out.seed = item.ref;
  return true;
}

/**
 * One drawn human's LUT row, its palette identity resolved once per draw item: items are immutable, so
 * the identity changes only with the item and the looks the sheet holds. The row is still asked for on
 * every frame, which keeps it from eviction.
 */
export class HumanPaletteRow {
  private readonly identity = createHumanPaletteIdentity(BASE_ONLY);
  private item: DrawItem | undefined;
  private sheet: SpriteSheet | undefined;
  private sheetRevision = 0;
  private indexed = false;

  /** The human LUT body row `item` reads this frame, 0 when it draws without the human LUT. */
  row(sheet: SpriteSheet | undefined, item: DrawItem): number {
    const lut = sheet?.palette;
    if (lut === undefined) return 0;
    const revision = sheetRevision(sheet);
    if (item !== this.item || sheet !== this.sheet || revision !== this.sheetRevision) {
      this.item = item;
      this.sheet = sheet;
      this.sheetRevision = revision;
      this.indexed = humanPaletteIdentity(sheet, item, this.identity);
    }
    return this.indexed ? lut.rowFor(item.ref, this.identity) : 0;
  }
}

/** The row one resolved layer reads: its human's head row for a head overlay, else `bodyRow`. */
export function humanLayerRow(layer: Pick<ResolvedLayer, 'head'>, bodyRow: number): number {
  return layer.head === true ? bodyRow + HUMAN_HEAD_ROW_OFFSET : bodyRow;
}
