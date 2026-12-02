import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { ToolMouse } from './mouse-line.js';
import type { StatusBar } from './status-bar.js';

/** The key a held Space is, as the camera reads it. */
const SPACE_CODE = 'Space';

export interface MouseHintDeps extends Pick<StatusBar, 'setMouse' | 'setWheel'> {
  readonly words: EditorMessages['shell']['mouse'];
  /** Whether a held Space grabs the map, as the camera decides. */
  readonly spaceGrabs: () => boolean;
}

/** What the mouse does now, which the status bar shows: the armed map's left button first, else the open
 *  stage's tool, and while a held Space grabs the map, the move. */
export interface MouseHint {
  /** What the open stage's tool does now; null once the stage has none. */
  tool(mouse: ToolMouse | null): void;
  /** What the left button does for the armed map; null once the map is not armed. */
  armed(mouse: string | null): void;
  /** From now on the wheel's hint follows `wheel`, shown at once; until then the hint leaves it alone,
   *  as the stages and the view bar it reads are made after the hint. */
  followWheel(wheel: WheelSource): void;
  /** What the wheel does, which follows the tool and the view bar's wheel toggle. */
  wheel(): void;
}

/** What the wheel's hint reads. */
export interface WheelSource {
  /** Whether the open stage's tool has a brush the wheel may size. */
  readonly brushed: () => boolean;
  /** Whether the wheel over the map sizes the armed brush rather than zooming. */
  readonly sizes: () => boolean;
}

export function watchMouseHint(deps: MouseHintDeps, signal: AbortSignal): MouseHint {
  const { words } = deps;
  let armedMouse: string | null = null;
  let toolMouse: ToolMouse | null = null;
  /** Whether a held Space grabs the map, so the left button moves the view whatever the tool. */
  let grabbing = false;
  let source: WheelSource | null = null;
  const wheel = (): void => {
    if (source === null) return;
    deps.setWheel(!source.brushed() ? words.zooms : source.sizes() ? words.wheelSizes : words.wheelZooms);
  };
  const show = (): void => {
    wheel();
    deps.setMouse(
      grabbing ? words.moves : (armedMouse ?? toolMouse?.left ?? null),
      // While the map is armed, the right button and Esc cancel it.
      grabbing
        ? []
        : armedMouse !== null
          ? [
              {
                inputs: [{ mouse: 'right' }, { joint: '/' }, { key: words.escape }],
                does: words.cancels,
              },
            ]
          : toolMouse === null
            ? []
            : [
                ...(toolMouse.right === undefined
                  ? []
                  : [{ inputs: [{ mouse: 'right' } as const], does: toolMouse.right }]),
                ...toolMouse.keys,
              ],
    );
  };
  // The camera decides whether a held Space grabs; the mouse line follows once it has.
  const followSpace = (event: Event): void => {
    if (event instanceof KeyboardEvent && event.code !== SPACE_CODE) return;
    queueMicrotask(() => {
      const next = deps.spaceGrabs();
      if (next === grabbing) return;
      grabbing = next;
      show();
    });
  };
  for (const type of ['keydown', 'keyup', 'blur'] as const)
    window.addEventListener(type, followSpace, { signal });
  return {
    tool(mouse) {
      toolMouse = mouse;
      show();
    },
    armed(mouse) {
      armedMouse = mouse;
      show();
    },
    followWheel(next) {
      source = next;
      wheel();
    },
    wheel,
  };
}
