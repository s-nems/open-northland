import { isLanguage, MISSION_TRIBUTE_SLOTS, mapHoldsNode } from '@open-northland/data';
import { MAX_PAGE_PARAGRAPHS, pageParagraphs } from '../lower/page.js';
import { UNARMED_FIGURE_LINES } from '../script/identity.js';
import { ownerSeats } from '../script/seats.js';
import { type FindingDocument, Findings, type MapRefusal, refusal } from './findings.js';
import { forEachRuleLine } from './lines.js';
import type { ValidatedScope } from './scope.js';

/**
 * Stage 8: every unit lies on the map's lattice, and an editor page's text holds no more paragraphs
 * than the book sets, as the world build asks of them. A lobby table sits only on the main script of a
 * map listed for multiplayer (`listed`), which alone makes a map one, and a profession line names no
 * weapon. The tributes, one for every seat of each a seat has one of, fit the game's slots. The
 * fish swarms are checked with the lanes, at shape.
 */
export function fitRefusals(scopes: readonly ValidatedScope[], listed: boolean): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  for (const { subMap, documents } of scopes) {
    const { terrain, script, texts, briefing } = documents;
    for (const page of briefing.pages) {
      if (!('layout' in page)) continue;
      for (const block of page.layout) {
        if (block.kind !== 'body') continue;
        for (const [language, text] of Object.entries(texts.texts[block.text] ?? {})) {
          // A language this release does not know is passed over.
          if (text === undefined || !isLanguage(language)) continue;
          const paragraphs = pageParagraphs(text).length;
          if (paragraphs <= MAX_PAGE_PARAGRAPHS) continue;
          const at: FindingDocument = { document: 'texts', subMap };
          const params = { paragraphs, max: MAX_PAGE_PARAGRAPHS };
          refusals.push(refusal('fit.pageTextTooLong', at, ['texts', block.text, language], params));
        }
      }
    }
    const offMap = (at: FindingDocument, path: (string | number)[], hx: number, hy: number) => {
      if (!mapHoldsNode(terrain, hx, hy)) refusals.push(refusal('fit.offMap', at, path, { hx, hy }));
    };
    const at: FindingDocument = { document: 'script', subMap };
    if (script.lobby !== undefined && !(subMap === null && listed))
      refusals.push(refusal('fit.lobbyOffMultiplayer', at, ['lobby'], {}));
    const owned = script.tributes.filter((tribute) => tribute.perSeat === true).length;
    const slots = script.tributes.length + owned * (ownerSeats(script).length - 1);
    if (owned > 0 && slots > MISSION_TRIBUTE_SLOTS)
      refusals.push(refusal('fit.tooManyTributes', at, ['tributes'], { max: MISSION_TRIBUTE_SLOTS }));
    forEachRuleLine(script, ({ path, line }) => {
      if (UNARMED_FIGURE_LINES.has(line.kind) && 'figure' in line && hasWeapon(line.figure))
        refusals.push(refusal('fit.armedProfessionLine', at, [...path, 'figure', 'weapon'], {}));
    });
    for (const [index, unit] of script.units.entries()) offMap(at, ['units', index], unit.hx, unit.hy);
  }
  return refusals;
}

function hasWeapon(figure: unknown): boolean {
  return typeof figure === 'object' && figure !== null && 'weapon' in figure && figure.weapon !== undefined;
}
