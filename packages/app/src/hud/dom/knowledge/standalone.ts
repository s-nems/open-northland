import { currentLocale, installNameOverlay } from '@open-northland/i18n';
import type { KnowledgeView } from '@open-northland/world-view/knowledge/context';

/** Knowledge with no game running, and the game's names of its objects, which it shows them by. */
export interface StandaloneKnowledge {
  readonly view: KnowledgeView;
  /** Puts back the names the page showed before, once the view stops showing. */
  restoreNames(): void;
}

/**
 * Everything the view reads, imported only here: a page that never opens Knowledge downloads none of
 * it. The game's names go in as a world's boot installs them, and only while the view is still wanted;
 * a view that fails to build puts the page's names back. Null without content or once unwanted.
 */
export async function loadStandaloneKnowledge(wanted: () => boolean): Promise<StandaloneKnowledge | null> {
  const [{ loadRealContent }, { loadIr }, gui, names, base, view, art, icons] = await Promise.all([
    import('@open-northland/content/real-content'),
    import('@open-northland/content/ir/load'),
    import('@open-northland/content/gui/gfx'),
    import('@open-northland/content/gui/original-names'),
    import('../../knowledge/base.js'),
    import('./view.js'),
    import('@open-northland/world-view/knowledge/art'),
    import('@open-northland/world-view/art/good-art'),
    import('@open-northland/ui/foundation.css'),
  ]);
  const locale = currentLocale();
  const [content, ir, help, strings, before] = await Promise.all([
    loadRealContent(),
    loadIr(),
    gui.loadObjectHelp(locale),
    gui.loadGuiStrings(locale),
    names.originalTribeNameOverlay(locale),
  ]);
  if (content === null || !wanted()) return null;
  const shown = strings === null ? before : names.originalNameOverlay(strings, content);
  const restoreNames = (): void => installNameOverlay(locale, before);
  try {
    installNameOverlay(locale, shown);
    return {
      view: view.createKnowledgeView({
        base: base.createKnowledgeBase(content, help),
        art: art.createKnowledgeArt({ ir, goodIcon: icons.createGoodIconPainter(null, content) }),
        settlement: null,
      }),
      restoreNames,
    };
  } catch (error) {
    restoreNames();
    throw error;
  }
}
