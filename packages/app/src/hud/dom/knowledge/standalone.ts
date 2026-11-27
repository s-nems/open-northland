import { currentLocale, installNameOverlay } from '../../../i18n/index.js';
import type { KnowledgeView } from './context.js';

/** Knowledge with no game running, and the game's names of its objects, which it shows them by. */
export interface StandaloneKnowledge {
  readonly view: KnowledgeView;
  /** Shows the game's names again, as the view reads them while it shows. */
  showNames(): void;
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
    import('../../../content/real-content.js'),
    import('../../../content/ir/load.js'),
    import('../../../content/gui/gfx.js'),
    import('../../../content/gui/original-names.js'),
    import('../../knowledge/base.js'),
    import('./view.js'),
    import('./art.js'),
    import('../good-art.js'),
    import('../foundation.css'),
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
  const showNames = (): void => installNameOverlay(locale, shown);
  const restoreNames = (): void => installNameOverlay(locale, before);
  try {
    showNames();
    return {
      view: view.createKnowledgeView({
        base: base.createKnowledgeBase(content, help),
        art: art.createKnowledgeArt({ ir, goodIcon: icons.createGoodIconPainter(null, content) }),
        settlement: null,
      }),
      showNames,
      restoreNames,
    };
  } catch (error) {
    restoreNames();
    throw error;
  }
}
