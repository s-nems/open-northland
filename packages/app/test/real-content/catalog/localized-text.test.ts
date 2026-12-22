import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GuiStrings } from '@open-northland/content/gui/gfx';
import { originalNameOverlay } from '@open-northland/content/gui/original-names';
import { HypertextBook } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { BriefingDocument, briefingVoices } from '@open-northland/map-format';
import { briefingPage } from '@open-northland/world/game/map/mission-brief';
import { describe, expect, it } from 'vitest';
import { contentDir, hasRealIr, loadContentUnderTest } from '../helpers.js';

/** A language whose text is in another alphabet, so a table filled from another one or read in the wrong
 *  encoding shows. */
const LANG = 'rus';

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(join(contentDir(), path), 'utf8'));
}

describe.runIf(hasRealIr())('generated localized text', () => {
  it('serves its GUI, game-object names, history and briefing text', async () => {
    const gui = readJson(`gui/strings/${LANG}.json`) as GuiStrings;
    expect(Object.keys(gui.misclogic ?? {}).length).toBeGreaterThan(40);
    expect(Object.values(gui.misclogic ?? {}).join(' ')).toMatch(/[А-Яа-я]/u);

    const { merge } = await loadContentUnderTest();
    const names = originalNameOverlay(gui, merge.content);
    // The mod leaves a few ids out of this language's table, so the authored name fills those in.
    const authored = messages(LANG);
    const goodNames: Readonly<Record<string, string | undefined>> = { ...authored.goods, ...names.goods };
    const buildingNames: Readonly<Record<string, string | undefined>> = {
      ...authored.building,
      ...names.building,
    };
    expect(merge.content.goods.filter((good) => goodNames[good.id] === undefined)).toEqual([]);
    expect(merge.content.buildings.filter((house) => buildingNames[house.id] === undefined)).toEqual([]);
    expect(Object.keys(names.goods ?? {}).length).toBeGreaterThan(merge.content.goods.length / 2);
    // The group panel's plurals come from the same tables as the singulars beside them.
    expect(Object.keys(names.professions ?? {})).toEqual(Object.keys(names.profession ?? {}));
    expect(Object.keys(names.soldierClasses ?? {})).toEqual(Object.keys(names.soldierClass ?? {}));

    const history = HypertextBook.parse(readJson(`gui/history/${LANG}.json`));
    expect(Object.keys(history.pages).length).toBeGreaterThan(1);
    expect(JSON.stringify(history.pages)).toMatch(/[А-Яа-я]/u);

    let pages = 0;
    for (const file of readdirSync(join(contentDir(), 'maps')).filter((name) =>
      name.endsWith('.briefing.json'),
    )) {
      const briefing = BriefingDocument.parse(readJson(`maps/${file}`));
      for (const page of briefing.pages) {
        if (!('converted' in page) || page.converted[LANG] === undefined) continue;
        const id = Number(page.id.slice('pg'.length));
        const sources = { texts: null, assets: [], voices: briefingVoices(briefing), groups: [] };
        expect(briefingPage(briefing, sources, LANG, id)?.lang, `${file}:${id}`).toBe(LANG);
        pages++;
      }
    }
    expect(pages).toBeGreaterThan(0);
  });
});
