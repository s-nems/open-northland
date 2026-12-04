import type { ContentSet, NodeBox, SubMapId } from '@open-northland/data';
import type { HostBusy, HostView } from '@open-northland/editor-agent/ports';
import type { EditorHeld } from '../shell/index.js';
import type { PlayerChoices } from '../units/choices.js';
import type { WorldDocuments } from '../view/world/documents.js';
import type { EditorWorldContent } from '../view/world/rebuild.js';
import { BUSY_WORDS } from './busy.js';
import type { PlacementWorld } from './placement.js';

/** A world of one scope, as the agent places on it, with the documents it was built from. */
export interface PlacedWorld {
  readonly world: PlacementWorld;
  readonly documents: WorldDocuments;
}

/** What a map view loaded that the agent's ports read: a view built anew loads it anew, in the
 *  language the player reads then. */
export interface AgentViewContent {
  readonly content: ContentSet;
  readonly choices: PlayerChoices;
  /** What the view's worlds are built on, which a world of a scope it does not show is built on too. */
  readonly world: EditorWorldContent;
}

/** What the agent reads of the map view the player looks at; `C` is what the view loaded. */
export interface AgentViewSource<C extends object = AgentViewContent> {
  readonly scope: SubMapId | null;
  readonly content: C;
  /** The nodes the player sees; null when no node of the map shows. */
  visible(): NodeBox | null;
  /** The ids the open stage has selected, unqualified. */
  selected(): readonly string[];
  held(): EditorHeld | null;
  /** The newest world built of the scope; it may lag the documents (`builtFromCurrent`). */
  newestWorld(): PlacedWorld;
}

/** What the player holds the view with, as the tools name it; null for nothing, or for no view. */
export function viewHeld(view: Pick<AgentViewSource<object>, 'held'> | null): string | null {
  const held = view?.held() ?? null;
  return held === null ? null : BUSY_WORDS[held];
}

/** What a write waits for: what the player holds open, or no view shown while one is built (after a
 *  resize, a switch of scope or a settings change), which ends by itself. */
export function hostBusy(held: string | null, view: AgentViewSource<object> | null): HostBusy | null {
  if (held !== null) return { kind: 'held', what: held };
  return view === null ? { kind: 'loading' } : null;
}

/** What the player is looking at, as the tools read it; null without a view or with none of the map in
 *  sight. */
export function hostView(view: AgentViewSource<object> | null): HostView | null {
  const visible = view?.visible() ?? null;
  if (view === null || visible === null) return null;
  return { scope: view.scope, selected: view.selected(), visible };
}
