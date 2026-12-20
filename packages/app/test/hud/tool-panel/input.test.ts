import type { UiCue } from '@open-northland/audio';
import { DEFAULT_KEY_BINDINGS } from '@open-northland/ui/keybindings';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToolPanelInput, type HeldMode } from '../../../src/hud/tool-panel/input.js';
import type { NavEntryId } from '../../../src/hud/tool-panel/nav-effects.js';

/**
 * The tool panel's canvas and key input over a fake canvas and window: which press plays which GUI
 * click, the Escape ladder (an open bar list, a held mode, then the open central window, then the unit controls' turn,
 * then the game menu), the menu and window hotkeys and the F-row.
 */

/** A press the handler reads like a MouseEvent: client point, button, modifiers. */
function press(x: number, y: number, button = 0, ctrlKey = false): Event {
  return Object.assign(new Event('mousedown', { cancelable: true }), {
    clientX: x,
    clientY: y,
    button,
    ctrlKey,
    metaKey: false,
    shiftKey: false,
  });
}

function key(code: string): Event {
  return Object.assign(new Event('keydown', { cancelable: true }), { code, key: code });
}

/** A hold that stays active until cancelled and takes no world click of its own. */
function heldMode(): HeldMode & { active: boolean } {
  const mode = {
    active: false,
    isActive: (): boolean => mode.active,
    cancel: (): void => {
      mode.active = false;
    },
    handleClick: (): boolean => mode.active,
  };
  return mode;
}

/** The key listener registers on `window` and its typing-target guard probes DOM classes; the node test
 *  environment has neither, so each test lends empty stand-ins. */
let windowTarget: EventTarget;
beforeEach(() => {
  windowTarget = new EventTarget();
  vi.stubGlobal('window', windowTarget);
  vi.stubGlobal('HTMLInputElement', TextField);
  vi.stubGlobal('HTMLTextAreaElement', class {});
  vi.stubGlobal('HTMLSelectElement', Dropdown);
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('Element', DialogButton);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stand-ins for the DOM classes the keyboard-owner guard probes. */
class TextField {}
class Dropdown {}
class DialogButton {
  closest(selector: string): object | null {
    return selector === '[aria-modal="true"]' ? this : null;
  }
}

function mount(
  keyboardOwned?: () => boolean,
  escapeClaimed?: () => boolean,
  ctrlClickIsRightButton = false,
  escapeTakenAbove?: () => boolean,
) {
  const canvas = new EventTarget() as unknown as HTMLCanvasElement;
  const cues: UiCue[] = [];
  let menuOpened = 0;
  const navToggled: NavEntryId[] = [];
  let hudToggled = 0;
  const ran: string[] = [];
  const held = heldMode();
  const arm = (): void => {
    held.active = true;
  };
  let windowOpen = false;
  const closed: number[] = [];
  const input = createToolPanelInput({
    canvas,
    held: [held],
    bindings: DEFAULT_KEY_BINDINGS,
    closeWindow: () => {
      if (!windowOpen) return false;
      windowOpen = false;
      closed.push(1);
      return true;
    },
    ...(keyboardOwned !== undefined ? { keyboardOwned } : {}),
    ...(escapeClaimed !== undefined ? { escapeClaimed } : {}),
    ...(escapeTakenAbove !== undefined ? { escapeTakenAbove } : {}),
    openMenu: () => {
      menuOpened++;
    },
    toggleNav: (id) => {
      navToggled.push(id);
    },
    togglePause: () => undefined,
    cycleSpeed: () => ran.push('speed'),
    openLoad: () => ran.push('load'),
    openSave: () => ran.push('save'),
    quickLoad: () => ran.push('quickload'),
    quickSave: () => ran.push('quicksave'),
    palisadeTool: () => ran.push('wall'),
    gateTool: () => ran.push('gate'),
    toggleDiplomacyMap: () => ran.push('diplomacy map'),
    toggleReveal: () => ran.push('reveal'),
    toggleHud: () => {
      hudToggled++;
    },
    cue: (cue) => {
      cues.push(cue);
    },
    ctrlClickIsRightButton,
  });
  return {
    canvas,
    input,
    cues,
    held,
    arm,
    openWindow: (): void => {
      windowOpen = true;
    },
    closed,
    windowTarget,
    menuOpened: (): number => menuOpened,
    navToggled,
    hudToggled: (): number => hudToggled,
    ran,
  };
}

describe('tool panel input clicks', () => {
  it('fails a right-click that calls a held mode off, and stays silent with nothing held', () => {
    const { canvas, input, cues, held, arm } = mount();
    canvas.dispatchEvent(press(400, 300, 2));
    expect(cues).toEqual([]);
    arm();
    canvas.dispatchEvent(press(400, 300, 2));
    expect(cues).toEqual(['fail']);
    expect(held.isActive()).toBe(false);
    input.dispose();
  });

  it('calls a held mode off for a right press the game canvas never saw, and leaves any other press', () => {
    const { input, cues, held, arm } = mount();
    const rightPress = { button: 2, ctrlKey: false };
    expect(input.callOffHeld(rightPress)).toBe(false);
    arm();
    expect(input.callOffHeld({ button: 0, ctrlKey: false })).toBe(false);
    expect(held.isActive()).toBe(true);
    expect(input.callOffHeld(rightPress)).toBe(true);
    expect(held.isActive()).toBe(false);
    expect(cues).toEqual(['fail']);
    input.dispose();
  });

  it('spends one right-click or Escape per rung: a held step back first, then the mode', () => {
    const { canvas, input, cues, held, arm } = mount();
    let steps = 1;
    const stepping = Object.assign(held, {
      stepBack: (): boolean => {
        if (steps === 0) return false;
        steps--;
        return true;
      },
    });
    arm();
    canvas.dispatchEvent(press(400, 300, 2));
    expect(stepping.isActive()).toBe(true);
    windowTarget.dispatchEvent(key('Escape'));
    expect(stepping.isActive()).toBe(false);
    expect(cues).toEqual(['fail', 'fail']);
    input.dispose();
  });

  it('hands a held mode the Ctrl press macOS delivers on the right button as a primary press to keep', () => {
    const { canvas, input, cues, held, arm } = mount(undefined, undefined, true);
    const presses: Array<{ readonly keep: boolean } | undefined> = [];
    held.handleClick = (_x, _y, mods) => {
      presses.push(mods);
      return true;
    };
    arm();
    canvas.dispatchEvent(press(400, 300, 2, true));
    canvas.dispatchEvent(press(400, 300));
    expect(held.isActive()).toBe(true);
    expect(cues).toEqual([]);
    expect(presses).toEqual([{ keep: true }, { keep: false }]);
    input.dispose();
  });

  it('hands a held mode each move with the left button down, and the release anywhere', () => {
    const { canvas, input, held, arm } = mount();
    const strokes: string[] = [];
    Object.assign(held, {
      handleDrag: (x: number, y: number) => strokes.push(`drag ${x},${y}`),
      handleRelease: () => strokes.push('release'),
    });
    arm();
    const move = (x: number, buttons: number): Event =>
      Object.assign(new Event('mousemove'), {
        clientX: x,
        clientY: 7,
        buttons,
        shiftKey: false,
        altKey: false,
      });
    canvas.dispatchEvent(move(10, 0));
    canvas.dispatchEvent(move(20, 1));
    windowTarget.dispatchEvent(Object.assign(new Event('mouseup'), { button: 2 }));
    windowTarget.dispatchEvent(Object.assign(new Event('mouseup'), { button: 0 }));
    expect(strokes).toEqual(['drag 20,7', 'release']);
    input.dispose();
  });

  it('calls a held mode off on a Ctrl right-click where Ctrl-click is no right-click', () => {
    const { canvas, input, cues, held, arm } = mount();
    let clicks = 0;
    held.handleClick = () => {
      clicks++;
      return true;
    };
    arm();
    canvas.dispatchEvent(press(400, 300, 2, true));
    expect(held.isActive()).toBe(false);
    expect(cues).toEqual(['fail']);
    expect(clicks).toBe(0);
    input.dispose();
  });

  it('lets a plain left press through to the world when nothing claims it', () => {
    const { canvas, input, cues } = mount();
    const event = press(400, 300);
    canvas.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(cues).toEqual([]);
    input.dispose();
  });
});

describe('tool panel Escape ladder', () => {
  it('cancels a held mode first, then closes the open window, then leaves the press to a claimant', () => {
    const { input, cues, held, arm, openWindow, closed, windowTarget, menuOpened } = mount(
      undefined,
      () => true,
    );
    arm();
    openWindow();

    const first = key('Escape');
    windowTarget.dispatchEvent(first);
    expect(held.isActive()).toBe(false);
    expect(closed).toEqual([]);
    expect(cues).toEqual(['fail']);
    expect(first.defaultPrevented).toBe(true);

    const second = key('Escape');
    windowTarget.dispatchEvent(second);
    expect(closed).toEqual([1]);
    expect(second.defaultPrevented).toBe(true);

    const third = key('Escape');
    windowTarget.dispatchEvent(third);
    expect(third.defaultPrevented).toBe(false); // nothing left for the shell: the unit controls' turn
    expect(cues).toEqual(['fail']);
    expect(menuOpened()).toBe(0);
    input.dispose();
  });

  it('leaves the press to an open list of the top bar, then closes the window on the next', () => {
    let listOpen = true;
    const { input, arm, held, openWindow, closed, windowTarget } = mount(
      undefined,
      undefined,
      false,
      () => listOpen,
    );
    arm();
    openWindow();
    const first = key('Escape');
    windowTarget.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(false); // the list's own listener closes it
    expect(held.isActive()).toBe(true);
    expect(closed).toEqual([]);

    listOpen = false;
    held.cancel();
    windowTarget.dispatchEvent(key('Escape'));
    expect(closed).toEqual([1]);
    input.dispose();
  });

  it('opens the game menu on Escape once nothing is held, open or claimed', () => {
    const { input, openWindow, windowTarget, menuOpened } = mount(undefined, () => false);
    openWindow();
    windowTarget.dispatchEvent(key('Escape'));
    expect(menuOpened()).toBe(0);
    const clear = key('Escape');
    windowTarget.dispatchEvent(clear);
    expect(menuOpened()).toBe(1);
    expect(clear.defaultPrevented).toBe(true);
    input.dispose();
  });

  it('leaves the menu shut when a DOM surface already took the Escape', () => {
    windowTarget.addEventListener('keydown', (e) => e.preventDefault()); // a breakdown or a pinned note
    const { input, windowTarget: target, menuOpened } = mount(undefined, () => false);
    target.dispatchEvent(key('Escape'));
    expect(menuOpened()).toBe(0);
    input.dispose();
  });

  it('opens the menu at once on a key of its own, and keeps Escape as the plain cancel', () => {
    const { input, arm, held, openWindow, closed, windowTarget, menuOpened } = mount(undefined, () => false);
    const bindings = { ...DEFAULT_KEY_BINDINGS, gameMenu: 'KeyM' };
    const other = createToolPanelInput({
      canvas: new EventTarget() as unknown as HTMLCanvasElement,
      held: [],
      bindings,
      closeWindow: () => false,
      openMenu: () => {
        opened++;
      },
      toggleNav: () => undefined,
      togglePause: () => undefined,
      cycleSpeed: () => undefined,
      toggleHud: () => undefined,
      toggleReveal: () => undefined,
      toggleDiplomacyMap: () => undefined,
      cue: () => undefined,
    });
    let opened = 0;
    input.dispose();
    arm();
    openWindow();
    const menuKey = key('KeyM');
    windowTarget.dispatchEvent(menuKey);
    expect(opened).toBe(1);
    expect(menuKey.defaultPrevented).toBe(true);
    expect(held.isActive()).toBe(true); // the ladder is Escape's alone
    expect(closed).toEqual([]);
    windowTarget.dispatchEvent(key('Escape'));
    expect(opened).toBe(1);
    expect(menuOpened()).toBe(0);
    other.dispose();
  });

  it('toggles each beam window on its key, unless another surface owns the keyboard', () => {
    let owned = false;
    const { input, windowTarget, navToggled, cues } = mount(() => owned);
    for (const code of ['KeyB', 'F2', 'KeyE', 'F6', 'F1', 'F5', 'F7']) {
      const press = key(code);
      windowTarget.dispatchEvent(press);
      expect(press.defaultPrevented, code).toBe(true);
    }
    expect(navToggled).toEqual([
      'build',
      'residents',
      'assistant',
      'statistics',
      'mission',
      'diplomacy',
      'knowledge',
    ]);
    owned = true;
    windowTarget.dispatchEvent(key('KeyB'));
    expect(navToggled).toHaveLength(7);
    expect(cues).toEqual([]);
    input.dispose();
  });

  it('switches a held line over upgrade ground on its key, and leaves the key alone with no line held', () => {
    const { input, windowTarget, held, arm } = mount();
    let switched = 0;
    held.toggleUpgradeGround = (): boolean => {
      switched++;
      return true;
    };
    const idle = key('KeyG');
    windowTarget.dispatchEvent(idle);
    expect(idle.defaultPrevented).toBe(false);
    arm();
    const press = key('KeyG');
    windowTarget.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    expect(switched).toBe(1);
    input.dispose();
  });

  it('leaves a field its letters, but takes an F-key from inside one', () => {
    const { input, windowTarget, navToggled } = mount();
    // A focused `<select>` keeps its letters: they run its own type-ahead, not a game action.
    const inList = key('KeyB');
    Object.defineProperty(inList, 'target', { value: new Dropdown() });
    windowTarget.dispatchEvent(inList);
    expect(inList.defaultPrevented).toBe(false);
    const typed = key('F2');
    Object.defineProperty(typed, 'target', { value: new TextField() });
    windowTarget.dispatchEvent(typed);
    windowTarget.dispatchEvent(key('KeyB'));
    expect(navToggled).toEqual(['residents', 'build']);
    input.dispose();
  });

  it('toggles the HUD on its key, from a text field too, but not under the system menu', () => {
    let owned = false;
    const { input, windowTarget, hudToggled } = mount(() => owned);
    const hide = key('F8');
    windowTarget.dispatchEvent(hide);
    expect(hudToggled()).toBe(1);
    expect(hide.defaultPrevented).toBe(true);
    const typed = key('F8');
    Object.defineProperty(typed, 'target', { value: new TextField() });
    windowTarget.dispatchEvent(typed);
    expect(hudToggled()).toBe(2);
    owned = true;
    windowTarget.dispatchEvent(key('F8'));
    expect(hudToggled()).toBe(2);
    input.dispose();
  });

  it("keeps the browser's own F-row actions off a running match, bound or not", () => {
    const { input, windowTarget, navToggled } = mount(() => true);
    const reload = key('F5');
    const unbound = Object.assign(key('F9'), { shiftKey: true });
    const fullscreen = key('F11');
    const closeWindow = Object.assign(key('F4'), { altKey: true });
    for (const press of [reload, unbound, fullscreen, closeWindow]) windowTarget.dispatchEvent(press);
    expect(reload.defaultPrevented).toBe(true);
    expect(unbound.defaultPrevented).toBe(true);
    expect(fullscreen.defaultPrevented).toBe(false);
    expect(closeWindow.defaultPrevented).toBe(false);
    expect(navToggled).toEqual([]);
    input.dispose();
  });

  it('runs the load, save, quick, speed and wall tool keys, Shift+D taking the gate rather than the wall', () => {
    let owned = false;
    const { input, windowTarget, ran } = mount(() => owned);
    for (const press of [
      key('F3'),
      key('F4'),
      key('F9'),
      key('F10'),
      key('KeyL'),
      key('KeyD'),
      Object.assign(key('KeyD'), { shiftKey: true }),
    ]) {
      windowTarget.dispatchEvent(press);
    }
    expect(ran).toEqual(['load', 'save', 'quickload', 'quicksave', 'speed', 'wall', 'gate']);
    owned = true;
    windowTarget.dispatchEvent(key('F4'));
    windowTarget.dispatchEvent(key('F10'));
    expect(ran).toHaveLength(7);
    input.dispose();
  });

  it('leaves P and L to a modal dialog, whose search types them', () => {
    const { input, windowTarget, ran } = mount();
    for (const code of ['KeyP', 'KeyL']) {
      const typed = key(code);
      Object.defineProperty(typed, 'target', { value: new DialogButton() });
      windowTarget.dispatchEvent(typed);
      expect(typed.defaultPrevented, code).toBe(false);
    }
    expect(ran).toEqual([]);
    input.dispose();
  });

  it('leaves the network key alone outside a relayed game', () => {
    const { input, windowTarget, cues, ran, navToggled } = mount();
    let reached = 0;
    windowTarget.addEventListener('keydown', () => {
      reached++;
    });
    const networkKey = DEFAULT_KEY_BINDINGS.network;
    if (networkKey === null) throw new Error('network key unbound');
    windowTarget.dispatchEvent(key(networkKey));
    expect(reached).toBe(1);
    expect([cues, ran, navToggled]).toEqual([[], [], []]);
    input.dispose();
  });

  it('toggles the diplomacy map on its key, which a modal dialog keeps for its search', () => {
    const { input, windowTarget, ran } = mount();
    const mapKey = DEFAULT_KEY_BINDINGS.diplomacyMap;
    if (mapKey === null) throw new Error('diplomacy map key unbound');
    const typed = key(mapKey);
    Object.defineProperty(typed, 'target', { value: new DialogButton() });
    windowTarget.dispatchEvent(typed);
    expect(typed.defaultPrevented).toBe(false);
    expect(ran).toEqual([]);
    windowTarget.dispatchEvent(key(mapKey));
    expect(ran).toEqual(['diplomacy map']);
    input.dispose();
  });

  it('toggles the see-through view once per press, keeps a held key from the browser and leaves a modal dialog its own', () => {
    const { input, windowTarget, ran } = mount();
    const revealKey = DEFAULT_KEY_BINDINGS.revealToggle;
    if (revealKey === null) throw new Error('see-through key unbound');
    const typed = key(revealKey);
    Object.defineProperty(typed, 'target', { value: new DialogButton() });
    windowTarget.dispatchEvent(typed);
    expect(typed.defaultPrevented).toBe(false);
    windowTarget.dispatchEvent(key(revealKey));
    const held = Object.assign(key(revealKey), { repeat: true });
    windowTarget.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    expect(ran).toEqual(['reveal']);
    input.dispose();
  });

  it('blocks a held F-key without toggling again, and matches its chord exactly', () => {
    const { input, windowTarget, navToggled } = mount();
    windowTarget.dispatchEvent(key('F5'));
    const held = Object.assign(key('F5'), { repeat: true });
    windowTarget.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    const shifted = Object.assign(key('F2'), { shiftKey: true });
    windowTarget.dispatchEvent(shifted);
    expect(shifted.defaultPrevented).toBe(true);
    expect(navToggled).toEqual(['diplomacy']);
    input.dispose();
  });

  it('leaves Escape to a text field, a modal dialog and the system menu', () => {
    const { input, cues, arm, openWindow, closed, windowTarget } = mount(() => menuOpen);
    let menuOpen = false;
    arm();
    openWindow();
    const typed = key('Escape');
    Object.defineProperty(typed, 'target', { value: new TextField() });
    windowTarget.dispatchEvent(typed);
    const inDialog = key('Escape');
    Object.defineProperty(inDialog, 'target', { value: new DialogButton() });
    windowTarget.dispatchEvent(inDialog);
    menuOpen = true;
    windowTarget.dispatchEvent(key('Escape'));
    expect(cues).toEqual([]);
    expect(closed).toEqual([]);
    menuOpen = false;
    windowTarget.dispatchEvent(key('Escape'));
    expect(cues).toEqual(['fail']);
    input.dispose();
  });

  it('stops a consumed Escape before the listeners registered after it', () => {
    const { input, openWindow, windowTarget } = mount(undefined, () => true);
    let reached = 0;
    windowTarget.addEventListener('keydown', () => {
      reached++;
    });
    openWindow();
    windowTarget.dispatchEvent(key('Escape'));
    expect(reached).toBe(0);
    windowTarget.dispatchEvent(key('Escape'));
    expect(reached).toBe(1);
    input.dispose();
  });
});
