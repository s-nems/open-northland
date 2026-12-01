import { isLanguage } from '../../languages.js';
import { mapHoldsNode } from '../../map-modules/fit.js';
import { MAX_PAGE_PARAGRAPHS, pageParagraphs } from '../lower/page.js';
import { moduleNodes, moduleSeats } from '../module-fit.js';
import { type FindingDocument, Findings, type MapRefusal, refusal } from './findings.js';
import type { ValidatedScope } from './scope.js';

/**
 * Stage 8: every unit and module point lies on the map's lattice, the modules name only seats the
 * script lists, and an editor page's text holds no more paragraphs than the book sets, as the world
 * build asks of them. The fish swarms are checked with the lanes, at shape.
 */
export function fitRefusals(scopes: readonly ValidatedScope[]): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  for (const { subMap, documents, ids } of scopes) {
    const { terrain, script, strings, briefing } = documents;
    for (const page of briefing.pages) {
      if (!('layout' in page)) continue;
      for (const block of page.layout) {
        if (block.kind !== 'body') continue;
        for (const [language, text] of Object.entries(strings.texts[block.text] ?? {})) {
          // A language this release does not know is passed over.
          if (text === undefined || !isLanguage(language)) continue;
          const paragraphs = pageParagraphs(text).length;
          if (paragraphs <= MAX_PAGE_PARAGRAPHS) continue;
          const at: FindingDocument = { document: 'strings', subMap };
          const params = { paragraphs, max: MAX_PAGE_PARAGRAPHS };
          refusals.push(refusal('fit.pageTextTooLong', at, ['texts', block.text, language], params));
        }
      }
    }
    const offMap = (at: FindingDocument, path: (string | number)[], hx: number, hy: number) => {
      if (!mapHoldsNode(terrain, hx, hy)) refusals.push(refusal('fit.offMap', at, path, { hx, hy }));
    };
    const at: FindingDocument = { document: 'script', subMap };
    for (const [index, unit] of script.units.entries()) offMap(at, ['units', index], unit.hx, unit.hy);
    for (const { path, hx, hy } of moduleNodes(script.modules)) offMap(at, ['modules', ...path], hx, hy);
    for (const { path, seat } of moduleSeats(script.modules)) {
      if (!ids.seats.has(seat))
        refusals.push(refusal('fit.unlistedModuleSeat', at, ['modules', ...path], { seat }));
    }
  }
  return refusals;
}
