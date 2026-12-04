import type { ContentSet } from '@open-northland/data';
import { landscapeKinds, type ObjectCategory, plantGroupOf } from '@open-northland/editor/objects';
import type { ContentPort, ObjectKind } from '@open-northland/editor-agent/ports';
import { familyOf } from '../stages/objects/catalogue/names.js';

/** The agent's kind of each part of the Objects stage's plants. */
const PLANT_KINDS = {
  trees: 'tree',
  bushes: 'bush',
  mushrooms: 'mushroom',
  crops: 'crop',
  meadow: 'meadow',
} as const satisfies Readonly<Record<ReturnType<typeof plantGroupOf>, ObjectKind>>;

/** The agent's kind of each other category a landscape object of the Objects stage stands in. */
const CATEGORY_KINDS: Readonly<Partial<Record<ObjectCategory, ObjectKind>>> = {
  rocks: 'rock',
  deposits: 'deposit',
  goods: 'good',
  chests: 'chest',
  walls: 'wall',
  decor: 'decor',
  effects: 'effect',
};

/** What each landscape object of `content` is, by its name, as the Objects stage files it. */
export function objectKinds(content: ContentSet): NonNullable<ContentPort['objectKind']> {
  const logicKinds = new Map(content.landscape.map((row) => [row.typeId, row.id]));
  const logicOf = new Map<string, number>();
  for (const graphic of content.landscapeGfx)
    if (graphic.editName !== undefined && !logicOf.has(graphic.editName))
      logicOf.set(graphic.editName, graphic.logicType);
  const kinds = new Map<string, ObjectKind>();
  for (const kind of landscapeKinds(content).values()) {
    const logicType = logicOf.get(kind.name);
    const logic = (logicType === undefined ? undefined : logicKinds.get(logicType)) ?? '';
    kinds.set(
      kind.name,
      kind.category === 'plants'
        ? PLANT_KINDS[plantGroupOf(logic, familyOf(kind.name))]
        : (CATEGORY_KINDS[kind.category] ?? 'other'),
    );
  }
  return (name) => kinds.get(name);
}
