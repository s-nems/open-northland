import { freeLabel } from '@open-northland/editor/model';
import {
  firstNode,
  groupText,
  labelTaken,
  type MarchChain,
  marchChain,
  mergeMarchChain,
  placeAtStart,
  placeText,
  type ScriptEdit,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  MAX_LABEL_CHARS,
  ROUTE_NODES_MAX,
  ROUTE_NODES_MIN,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/map-format';
import { element, setAttribute, write } from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { openEditorDialog } from '../../../controls/dialog.js';
import { noteLine } from '../../../controls/note.js';
import { type EditorMessages, joinSentences } from '../../../i18n/index.js';
import type { RuleMarks } from '../../../marks/rule-marks.js';
import type { RuleReading } from '../../../reading/reading.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';

/** Design px of the dialog, an editor design value. */
const WIDTH = 560;

export interface MarchChainDeps {
  readonly words: EditorMessages;
  readonly reading: RuleReading;
  readonly script: () => ScriptDocument;
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
  readonly scale: () => number;
  /** The map's marks, which draw the route the dialog would make. */
  readonly marks: Pick<RuleMarks, 'preview'>;
}

/** Whether line `line` of rule `rule` starts a chain of marches the dialog can merge. */
export const startsMarchChain = (script: ScriptDocument, rule: RuleId, line: number): boolean =>
  marchChain(script, rule, line) !== null;

/**
 * „Scal marsze w trasę” of the chain line `line` of rule `rule` starts: the marches of the group in
 * order, each ticked to join the way or left as it is, the first always in; the route the ticked ones
 * make drawn on the map, and its name. Says which rules go with their only action and that what they
 * waited for goes too. Confirming is one undo step.
 */
export function openMarchChainDialog(deps: MarchChainDeps, rule: RuleId, line: number): void {
  const { words, reading } = deps;
  const own = words.rules.opened.marchChain;
  const slots = words.rules.slots;
  const script = deps.script();
  const chain: MarchChain | null = marchChain(script, rule, line);
  if (chain === null) return;
  const kept = new Set(chain.steps.map((_, at) => at));
  const routes = script.places.filter((place) => place.kind === 'route');
  const proposed = freeLabel(routes, (number) => formatMessage(slots.proposedPlaces.route, { number }));
  const name = quietTextField(element('input', 'editor-textfield editor-slot-menu__input'));
  name.type = 'text';
  name.maxLength = MAX_LABEL_CHARS;
  name.value = proposed;
  const nameOf = (): string => name.value.trim() || proposed;
  const places = new Map(script.places.map((place) => [place.id, place]));
  /** The nodes the ticked marches lead through, two in a row on one node as one. */
  const nodesOf = (): { hx: number; hy: number }[] => {
    const nodes: { hx: number; hy: number }[] = [];
    for (const [at, step] of chain.steps.entries()) {
      const place = places.get(step.point);
      if (!kept.has(at) || place === undefined) continue;
      const node = firstNode(placeAtStart(place, script.units));
      const last = nodes[nodes.length - 1];
      if (last === undefined || last.hx !== node.hx || last.hy !== node.hy) nodes.push(node);
    }
    return nodes;
  };
  const dialog = openEditorDialog({
    title: own.title,
    subtitle: formatMessage(own.subtitle, { group: groupText(chain.group, reading.context) }),
    width: WIDTH,
    scale: deps.scale(),
    closed: () => deps.marks.preview(null),
    actions: {
      cancel: slots.cancel,
      primary: {
        label: own.confirm,
        run() {
          const now = deps.script();
          // The dialog is modal, so the script it read still stands; a chain that moved is read again.
          const fresh = marchChain(now, rule, line);
          if (fresh === null || fresh.steps.length !== chain.steps.length) return;
          const merged = mergeMarchChain(now, fresh, [...kept], nameOf());
          if (merged.refused !== null) {
            deps.toast(
              merged.refused === 'routeShort'
                ? formatMessage(slots.route.short, { count: ROUTE_NODES_MIN })
                : merged.refused === 'routeFull'
                  ? formatMessage(slots.route.full, { count: ROUTE_NODES_MAX })
                  : refusalText(words, merged.refused),
            );
            return;
          }
          deps.commit(merged);
          const said = formatMessage(reading.context.plural(merged.removed.length, own.merged), {
            name: nameOf(),
            count: merged.removed.length,
          });
          const waited = merged.unconditioned.map((id) => reading.title(id)).join(words.shell.listJoiner);
          // One toast shows at a time, so both facts stand in one.
          deps.toast(
            joinSentences(words.shell, [
              said,
              waited === '' ? '' : formatMessage(own.unconditioned, { rules: waited }),
            ]),
          );
        },
      },
    },
  });
  const note = element('p', 'editor-note');
  note.setAttribute('role', 'status');
  const settle = (): void => {
    const nodes = nodesOf();
    const taken = labelTaken(routes, nameOf());
    const short = nodes.length < ROUTE_NODES_MIN;
    setAttribute(name, 'aria-invalid', String(taken));
    write(
      note,
      short ? formatMessage(slots.route.short, { count: ROUTE_NODES_MIN }) : taken ? slots.taken : '',
    );
    note.hidden = !short && !taken;
    dialog.primary.disabled = short || taken;
    deps.marks.preview(short ? null : { kind: 'route', nodes, label: nameOf(), lit: true });
  };
  const list = element('ol', 'editor-march-chain');
  for (const [at, step] of chain.steps.entries()) {
    const row = element('li', 'editor-march-chain__step');
    const label = element('label', 'editor-slot-menu__check');
    const box = element('input', '');
    box.type = 'checkbox';
    box.checked = true;
    // The march the author started from is the way's first.
    box.disabled = at === 0;
    box.addEventListener('change', () => {
      if (box.checked) kept.add(at);
      else kept.delete(at);
      settle();
    });
    const text = element('span', '');
    write(
      text,
      formatMessage(own.step, {
        point: placeText(step.point, reading.context),
        rule: reading.title(step.rule),
      }),
    );
    label.append(box, text);
    row.append(label);
    const effect = at === 0 ? own.first : step.alone ? (step.waits ? own.goesWaiting : own.goes) : null;
    if (effect !== null) {
      const small = element('small', 'editor-march-chain__effect');
      write(small, effect);
      row.append(small);
    }
    list.append(row);
  }
  const field = element('label', 'editor-name-dialog__field');
  const caption = element('span', '');
  write(caption, words.rules.places.names.route);
  name.addEventListener('input', settle);
  field.append(caption, name, note);
  dialog.body.append(noteLine(own.intro), list, noteLine(own.waits), field);
  settle();
  name.focus();
  name.select();
}
