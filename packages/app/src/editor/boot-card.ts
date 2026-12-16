import { tipPanel } from '@open-northland/world-view/boot/loading-tips';
import {
  type BootPhase,
  type BootProgress,
  mountBootProgress,
} from '@open-northland/world-view/boot/progress';
import type { EditorMessages } from '../i18n/editor/index.js';

/** The steps of opening a map in the editor's view. */
const MAP_VIEW_BOOT_PHASES = [
  'map',
  'graphics',
  'content',
  'sprites',
  'terrain',
  'objects',
  'world',
  'shaders',
  'nightShaders',
] as const satisfies readonly BootPhase[];

/** The steps of a view built anew over the map already open: everything but reading the map. */
export const REBUILT_VIEW_BOOT_PHASES = MAP_VIEW_BOOT_PHASES.filter(
  (phase) => phase !== 'map' && phase !== 'graphics',
);

/** The loading card of a map the editor opens through `phases`, its tip on how to move the map. The
 *  entry puts it up before the view's code loads, so a page that reloads into the editor shows it at
 *  once. */
export function mountMapBootCard(
  words: EditorMessages,
  phases: readonly BootPhase[] = MAP_VIEW_BOOT_PHASES,
): BootProgress {
  return mountBootProgress(phases, undefined, tipPanel(words.shell.loadingTip));
}
