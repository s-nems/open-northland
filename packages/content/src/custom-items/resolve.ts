import type { ContentSet } from '@open-northland/data';
import type { MetaDocument } from '@open-northland/map-format';
import { resolveCustomPeoples } from '../custom-peoples/compile.js';
import type { ContentIr } from '../ir/rows.js';
import { resolveMapBalance } from '../map-balance/resolve.js';
import { type CustomItemProblem, resolveCustomItems } from './compile.js';

/** What a map's own content compiled to: items, peoples and, where asked, the map's balancing. */
export interface ResolvedMapContent {
  readonly ir: ContentIr;
  readonly content: ContentSet | null;
  readonly itemProblems: readonly CustomItemProblem[];
  readonly peopleProblems: ReturnType<typeof resolveCustomPeoples>['problems'];
  readonly balanceProblems: ReturnType<typeof resolveMapBalance>['problems'];
}

/**
 * Compiles a map's own content in the order the game plays it: custom items first, so custom peoples
 * inherit them in their permissions and tech graph, then custom peoples, then the map's balancing
 * values. `withBalance` false keeps the panel's standard values for the balancing editor.
 */
export function resolveMapContent(
  ir: ContentIr,
  content: ContentSet | null,
  meta: Pick<MetaDocument, 'items' | 'peoples' | 'balance'>,
  options: { readonly withBalance?: boolean } = {},
): ResolvedMapContent {
  const items = resolveCustomItems(ir, content, meta.items);
  const peoples = resolveCustomPeoples(items.ir, items.content, meta.peoples);
  const balance =
    options.withBalance === false || peoples.content === null
      ? { content: peoples.content, problems: [] }
      : resolveMapBalance(peoples.content, meta.balance);
  return {
    ir: peoples.ir,
    content: balance.content,
    itemProblems: items.problems,
    peopleProblems: peoples.problems,
    balanceProblems: balance.problems,
  };
}
