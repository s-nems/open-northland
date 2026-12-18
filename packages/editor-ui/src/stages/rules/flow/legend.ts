import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setTip, write } from '@open-northland/ui/parts/dom';
import { createPopover, type Popover } from '../../../controls/popover.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { ruleTags } from '../list/rows.js';
import { linkGlyph, linkSwatch } from './link-glyph.js';

/** The count a hub's sample shows, an example only. */
const SAMPLE_COUNT = 12;
/** The seat colours the seats' sample shows, as two seats of a rule. */
const SAMPLE_SEATS = ['--editor-flow-on', '--editor-flow-shown'] as const;

export interface FlowLegend {
  /** „?” in the window head, which opens the key under it. */
  readonly button: HTMLButtonElement;
  dispose(): void;
}

/** The key to what the flow draws: one line per mark, its sample beside one or two words. */
export function createFlowLegend(
  frame: HTMLElement,
  flow: EditorMessages['rules']['flow'],
  list: EditorMessages['rules']['list'],
  tag: string,
): FlowLegend {
  const press = button('editor-flow__icon editor-flow__legend-open', SHELL_GLYPH.help);
  setAttribute(press, 'aria-label', flow.legend.label);
  setTip(press, flow.legend.label);
  let popover: Popover | null = null;

  const line = (sample: readonly HTMLElement[], text: string): HTMLElement => {
    const row = element('span', 'editor-flow__legend-row');
    const samples = element('span', 'editor-flow__legend-sample');
    samples.append(...sample);
    const label = element('span', 'editor-flow__legend-text');
    write(label, text);
    row.append(samples, label);
    return row;
  };
  const tagSample = (view: Partial<Parameters<typeof ruleTags>[1]>): HTMLElement =>
    ruleTags(
      list,
      {
        repeat: null,
        goal: false,
        goalEmpty: false,
        offAtStart: false,
        skipped: false,
        warnings: 0,
        ...view,
      },
      tag,
    );

  function made(): Popover {
    if (popover !== null) return popover;
    const opened = createPopover(frame, press, 'editor-flow__legend', flow.legend.label);
    const eye = element('span', 'editor-flow__eye editor-flow__eye--sample', GLYPH.eye);
    const stub = element('span', 'editor-flow__back', linkGlyph('on'));
    stub.dataset.kind = 'on';
    const hub = element('span', 'editor-flow__hub', linkGlyph('on'));
    hub.dataset.kind = 'on';
    hub.append(String(SAMPLE_COUNT));
    const seats = SAMPLE_SEATS.map((tone) => {
      const dot = element('i', 'editor-flow__seat');
      dot.style.setProperty('--editor-seat', `var(${tone})`);
      return dot;
    });
    opened.body.append(
      line([linkSwatch('on')], flow.links.on),
      line([linkSwatch('runs')], flow.links.runs),
      line([linkSwatch('off')], flow.links.off),
      line([linkSwatch('shown'), eye], flow.links.shown),
      line([linkSwatch('waits')], flow.links.waits),
      line([linkSwatch('tribute')], flow.legend.tribute),
      line([linkSwatch('plan')], flow.legend.plan),
      line([stub], flow.legend.stub),
      line([hub], flow.legend.hub),
      line(seats, flow.legend.seats),
      line([tagSample({ goal: true })], flow.legend.goal),
      line([tagSample({ repeat: flow.legend.repeat })], flow.legend.repeat),
      line([tagSample({ skipped: true })], flow.legend.skip),
    );
    // The key is the innermost thing: Esc closes it alone, the window stays.
    opened.body.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      opened.close();
    });
    popover = opened;
    return opened;
  }
  press.addEventListener('click', () => made().toggle());
  return { button: press, dispose: () => popover?.dispose() };
}
