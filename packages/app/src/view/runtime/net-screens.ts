import type { HudDomRoot } from '@open-northland/ui/root';
import { createLinkLostScreen, type LinkLostWait } from '../../hud/dom/network/link-lost-screen.js';
import { mountNetOverlays, type NetOverlays, type NetOverlaysDeps } from '../net/overlays.js';

/** What a relayed game shows of its link: the overlays while it stands, and the screen that takes the
 *  page over once it is lost. */
export interface NetScreens extends Pick<NetOverlays, 'clockHeld' | 'chat'> {
  /** Once a frame. */
  frame(): void;
  /** Whether the lost link's screen stands over the game. */
  linkLost(): boolean;
  /** Its parts' ends in mount order, handed over one by one so that none depends on another's. */
  readonly disposers: readonly (() => void)[];
}

export function mountNetScreens(
  deps: Omit<NetOverlaysDeps, 'scale'> & {
    readonly hud: HudDomRoot;
    readonly setCameraSuspended: (suspended: boolean) => void;
    readonly onLeave: () => void;
    /** Called while the link is lost, for the menu that may be open under the screen. */
    readonly closeMenu: () => void;
    /** Hold the match's result back while the link is lost. */
    readonly suspendVerdict: (suspended: boolean) => void;
    readonly linkLostWait?: (() => LinkLostWait) | undefined;
    /** Whether the game is over for good, so a lost link costs nothing any more and takes nothing over. */
    readonly gameOver?: (() => boolean) | undefined;
  },
): NetScreens {
  const {
    source,
    hud,
    setCameraSuspended,
    onLeave,
    closeMenu,
    suspendVerdict,
    linkLostWait,
    gameOver,
    ...overlayDeps
  } = deps;
  const overlays = mountNetOverlays({ ...overlayDeps, source, scale: hud.currentScale });
  const lost = createLinkLostScreen({ hud, setCameraSuspended, onLeave, wait: linkLostWait });
  return {
    clockHeld: () => overlays.clockHeld(),
    chat: overlays.chat,
    linkLost: () => lost.isOpen(),
    frame() {
      overlays.refresh();
      // The lost link takes the page over, the open game menu included, until the relay is heard again.
      const loss = gameOver?.() === true ? null : (source.model()?.link.loss ?? null);
      if (loss !== null) {
        closeMenu();
        suspendVerdict(true);
      }
      lost.refresh(loss);
      if (loss === null) suspendVerdict(false);
    },
    disposers: [overlays.dispose, lost.dispose],
  };
}
