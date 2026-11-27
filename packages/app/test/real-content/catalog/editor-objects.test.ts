import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SCATTER_PRESETS } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import { type GuiStrings, uiStringLookup } from '../../../src/content/gui/gfx.js';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { objectCatalogue } from '../../../src/entries/editor/stages/objects/catalogue.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { bcp47Tag, type Locale, setActiveLocale } from '../../../src/i18n/index.js';
import { contentDir, hasRealIr, loadContentUnderTest, rawIrUnderTest } from '../helpers.js';

/** The editor's languages, each with the game's string table of its own name. */
const LOCALES: readonly Locale[] = ['eng', 'pol', 'ger', 'ita', 'rus', 'chs', 'cht'];

/** The game's string table of `locale` under test, or none where the content lacks it. */
function guiStrings(locale: Locale): GuiStrings | null {
  const path = resolve(contentDir(), 'gui', 'strings', `${locale}.json`);
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as GuiStrings) : null;
}

describe.skipIf(!hasRealIr())("the editor's Objects catalogue over the content", () => {
  it.each(LOCALES)('%s: gives no two shown kinds one label', async (locale) => {
    const { merge } = await loadContentUnderTest();
    setActiveLocale(locale);
    const words = (await loadEditorMessages(locale)).objects;
    const catalogue = objectCatalogue(
      {
        ir: rawIrUnderTest() as ContentIr,
        content: merge.content,
        uiString: uiStringLookup(guiStrings(locale)),
      },
      words,
      bcp47Tag(locale),
    );
    const byLabel = new Map<string, string[]>();
    for (const entry of catalogue) {
      if (entry.rarelyPlaced) continue;
      byLabel.set(entry.label, [...(byLabel.get(entry.label) ?? []), entry.kind.name]);
    }
    expect([...byLabel].filter(([, kinds]) => kinds.length > 1)).toEqual([]);
  });

  it('holds every graphic and species the presets of „Rozsiej” sow', async () => {
    const { merge } = await loadContentUnderTest();
    const ir = rawIrUnderTest() as ContentIr;
    const graphics = new Set(
      (ir.landscapeGfx ?? []).flatMap(({ editName }) => (editName === undefined ? [] : [editName])),
    );
    const species = new Set(merge.content.tribes.map(({ id }) => id));
    const missing = SCATTER_PRESETS.flatMap((preset) =>
      preset.sows === 'landscape'
        ? preset.parts
            .flatMap((part) => Object.values(part.kinds).flat())
            .filter((name) => !graphics.has(name))
        : preset.sows === 'herds'
          ? preset.parts.map((part) => part.species).filter((slug) => !species.has(slug))
          : [],
    );
    expect(missing).toEqual([]);
  });
});
