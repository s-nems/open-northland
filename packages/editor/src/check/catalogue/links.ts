import type { MapModel } from '../../model/index.js';
import { type LinkRules, linkIndex } from '../../objects/links.js';
import type { Check, Finding } from '../checker.js';
import { finding, scopeSubject, scopesOf } from './finding.js';

/**
 * The people of the main map and of each sub-map with a home or workplace link the game ignores at
 * start: a home link to no home or a work link to a home, a building of another trade, of another
 * player, a full one, or one of an unknown record. The fix shows the person, whose „Dom” and „Praca”
 * remove the link.
 */
export function ignoredLinks(rules: LinkRules): Check<MapModel> {
  return {
    ids: ['objects.ignoredLink'],
    run(model) {
      return scopesOf(model).flatMap(({ subMap, script }) => {
        const index = linkIndex(script, rules);
        const findings: Finding[] = [];
        for (const unit of script.units) {
          if (unit.kind !== 'person' || !index.of(unit.id).some((link) => link.refused !== null)) continue;
          const subject = scopeSubject(subMap, { kind: 'id', id: unit.id });
          const to = { kind: 'unit', unit: unit.id } as const;
          findings.push({
            ...finding(model, 'objects.ignoredLink', subject, { key: 'objects.ignoredLink' }, to),
            node: { hx: unit.hx, hy: unit.hy },
          });
        }
        return findings;
      });
    },
  };
}
