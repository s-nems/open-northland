import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SCATTER_PRESETS } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import { type GuiStrings, uiStringLookup } from '../../../src/content/gui/gfx.js';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import {
  type LandscapeEntry,
  objectCatalogue,
  offered,
} from '../../../src/entries/editor/stages/objects/catalogue.js';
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

/** The catalogue of `locale` over the content under test. */
async function catalogueOf(locale: Locale): Promise<readonly LandscapeEntry[]> {
  const { merge } = await loadContentUnderTest();
  setActiveLocale(locale);
  const words = (await loadEditorMessages(locale)).objects;
  return objectCatalogue(
    {
      ir: rawIrUnderTest() as ContentIr,
      content: merge.content,
      uiString: uiStringLookup(guiStrings(locale)),
    },
    words,
    bcp47Tag(locale),
  );
}

describe.skipIf(!hasRealIr())("the editor's Objects catalogue over the content", () => {
  it.each(LOCALES)('%s: gives no two shown kinds one label', async (locale) => {
    const catalogue = await catalogueOf(locale);
    const byLabel = new Map<string, string[]>();
    for (const entry of catalogue) {
      if (entry.rarelyPlaced) continue;
      byLabel.set(entry.label, [...(byLabel.get(entry.label) ?? []), entry.kind.name]);
    }
    expect([...byLabel].filter(([, kinds]) => kinds.length > 1)).toEqual([]);
  });

  it.each(LOCALES)(
    '%s: offers none of the kinds the pack draws as the pile of another good',
    async (locale) => {
      const hidden = (await catalogueOf(locale))
        .filter((entry) => !offered(entry))
        .map(({ kind }) => kind.name);
      // Fish, sausage and wild bees draw as the gold pile, fruit as the bread, the stamina amulet as the
      // food amulet's.
      expect(hidden.sort()).toEqual([
        'amulett stamina',
        'fish pile 01',
        'fruit pile 01',
        'honey mine 01',
        'sausage pile 01',
      ]);
    },
  );

  it('offers every graphic and holds every species the presets of „Rozsiej” sow', async () => {
    const { merge } = await loadContentUnderTest();
    const graphics = new Set((await catalogueOf('eng')).filter(offered).map(({ kind }) => kind.name));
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
