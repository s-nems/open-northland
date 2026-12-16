import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type GuiStrings, uiStringLookup } from '@open-northland/content/gui/gfx';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { departmentOf, OWN_SOWINGS, ownAssortments, packAssortments } from '@open-northland/editor/objects';
import { bcp47Tag, type Locale, setActiveLocale } from '@open-northland/i18n';
import { describe, expect, it } from 'vitest';
import { loadEditorMessages } from '../../../../editor-ui/src/i18n/index.js';
import { assortmentEntries } from '../../../../editor-ui/src/stages/objects/catalogue/assortments.js';
import { objectCatalogue } from '../../../../editor-ui/src/stages/objects/catalogue/catalogue.js';
import {
  type LandscapeEntry,
  offered,
  rarelyPlaced,
} from '../../../../editor-ui/src/stages/objects/catalogue/entries.js';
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
      if (rarelyPlaced(entry)) continue;
      byLabel.set(entry.label, [...(byLabel.get(entry.label) ?? []), entry.kind.name]);
    }
    expect([...byLabel].filter(([, kinds]) => kinds.length > 1)).toEqual([]);
  });

  it.each(LOCALES)(
    '%s: lists every set in its own words, and no two of a department alike',
    async (locale) => {
      const { merge } = await loadContentUnderTest();
      const catalogue = await catalogueOf(locale);
      const words = (await loadEditorMessages(locale)).objects;
      const names: Readonly<Partial<Record<string, Readonly<Partial<Record<string, string>>>>>> =
        words.setNames;
      const kinds = new Map(catalogue.map((entry) => [entry.kind.name, entry.kind]));
      const ours = ownAssortments(kinds);
      const sets = [...ours, ...packAssortments(merge.content.landscapeGroups, kinds, ours)];
      const unnamed = sets.flatMap((set) =>
        set.source === 'pack' && names[departmentOf(set.section)]?.[set.name] === undefined
          ? [`${departmentOf(set.section)}: ${set.name}`]
          : [],
      );
      const entries = assortmentEntries(
        sets,
        new Map(catalogue.map((entry) => [entry.kind.name, entry])),
        words,
        (species) => species,
        bcp47Tag(locale),
      );
      const byLabel = new Map<string, number>();
      for (const { assortment, label } of entries) {
        const shown = `${departmentOf(assortment.section)}: ${label}`;
        byLabel.set(shown, (byLabel.get(shown) ?? 0) + 1);
      }
      expect({
        unnamed,
        unlisted: sets.length - entries.length,
        alike: [...byLabel].filter(([, count]) => count > 1),
      }).toEqual({ unnamed: [], unlisted: 0, alike: [] });
    },
  );

  it.each(LOCALES)(
    '%s: offers none of the kinds the pack draws as the pile of another good',
    async (locale) => {
      const hidden = (await catalogueOf(locale))
        .filter((entry) => !offered(entry))
        .map(({ kind }) => kind.name);
      expect(hidden).toEqual([]);
    },
  );

  it('offers every graphic and holds every species our sets sow', async () => {
    const { merge } = await loadContentUnderTest();
    const graphics = new Set((await catalogueOf('eng')).filter(offered).map(({ kind }) => kind.name));
    const species = new Set(merge.content.tribes.map(({ id }) => id));
    const missing = Object.values(OWN_SOWINGS).flatMap((sowing) =>
      sowing.sows === 'landscape'
        ? sowing.parts
            .flatMap((part) => Object.values(part.kinds).flat())
            .filter((name) => !graphics.has(name))
        : sowing.sows === 'herds'
          ? sowing.parts.map((part) => part.species).filter((slug) => !species.has(slug))
          : [],
    );
    expect(missing).toEqual([]);
  });
});
