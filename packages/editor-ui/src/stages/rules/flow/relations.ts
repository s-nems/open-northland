import type { FlowHub, FlowLink, RuleFlow } from '@open-northland/editor/rules';
import type { RuleId, TributeId } from '@open-northland/map-format';

/** Which rules a card's links, counts and marks lead to. */
export interface FlowRelations {
  /** The links drawn at `rule`, either end, as lines or as stubs. */
  drawnAt(rule: RuleId, offShown: boolean): readonly FlowLink[];
  /** The rules at the other end of the links that `hub` counts on `rule`'s card. */
  hubEnds(rule: RuleId, hub: FlowHub): readonly RuleId[];
  /** The rules that open or wait for `tribute` where it marks their cards. */
  tributeRules(tribute: TributeId): readonly RuleId[];
}

const bundled = (link: FlowLink): boolean => link.bundledAtFrom || link.bundledAtTo;
const shown = (link: FlowLink, offShown: boolean): boolean => offShown || link.kind !== 'off';

const relations = new WeakMap<RuleFlow, FlowRelations>();

/** The relations of `flow`, read once per flow. */
export function flowRelations(flow: RuleFlow): FlowRelations {
  const known = relations.get(flow);
  if (known !== undefined) return known;
  const at = new Map<RuleId, FlowLink[]>();
  const file = (rule: RuleId, link: FlowLink): void => {
    const list = at.get(rule);
    if (list === undefined) at.set(rule, [link]);
    else list.push(link);
  };
  for (const link of flow.links) {
    file(link.from, link);
    file(link.to, link);
  }
  const tributes = new Map<TributeId, RuleId[]>();
  for (const card of flow.cards.values())
    for (const { tribute } of card.tributes) {
      const list = tributes.get(tribute);
      if (list === undefined) tributes.set(tribute, [card.rule]);
      else if (!list.includes(card.rule)) list.push(card.rule);
    }

  const made: FlowRelations = {
    drawnAt: (rule, offShown) =>
      (at.get(rule) ?? []).filter((link) => !bundled(link) && shown(link, offShown)),
    hubEnds: (rule, hub) =>
      (at.get(rule) ?? []).flatMap((link) =>
        link.kind !== hub.kind
          ? []
          : hub.direction === 'out' && link.from === rule && link.bundledAtFrom
            ? [link.to]
            : hub.direction === 'in' && link.to === rule && link.bundledAtTo
              ? [link.from]
              : [],
      ),
    tributeRules: (tribute) => tributes.get(tribute) ?? [],
  };
  relations.set(flow, made);
  return made;
}
