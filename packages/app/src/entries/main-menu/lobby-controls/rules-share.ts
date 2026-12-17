import type { PresetRules } from '@open-northland/client-shell/match-rules/presets';
import { CLIPBOARD_DONE_SHOWN_MS, readClipboard, writeClipboard } from '@open-northland/ui/parts/clipboard';
import {
  decodeSharedRules,
  encodeSharedRules,
  type SharedRulesRefusal,
} from '../../../view/match-rules/share.js';
import { node } from '../dom.js';
import { OWN_ESCAPE_ATTRIBUTE } from './advanced.js';
import { presetIcon } from './preset-icons.js';

export interface ShareText {
  /** The button that copies the window's rules as a text to send. */
  readonly copy: string;
  readonly copyTip: string;
  /** The button that applies rules from a copied text. */
  readonly paste: string;
  readonly pasteTip: string;
  /** The rules text's field, for a clipboard the page cannot reach. */
  readonly textLabel: string;
  /** Asks to copy the selected text by hand. */
  readonly copyByHand: string;
  /** Asks to paste the text into the field; also the empty field's placeholder. */
  readonly pasteByHand: string;
  /** Applies the text pasted into the field. */
  readonly apply: string;
  /** Closes the copy field. */
  readonly close: string;
  readonly cancel: string;
  readonly copied: string;
  readonly pasted: string;
  /** Why a pasted text changed nothing, by its refusal. */
  readonly refused: Readonly<Record<SharedRulesRefusal, string>>;
}

/** The two ways of carrying the rules as a text, which is also what the text field is open for: a
 *  clipboard the page could not reach. */
type ShareAction = 'copy' | 'paste';

/** How long a refused paste's message stays. */
const REFUSAL_SHOWN_MS = 10000;

/**
 * Copy and paste of the advanced window's rules as a text (`view/match-rules/share.ts`): two icon
 * buttons, and a field standing in for a clipboard the page cannot reach. A pasted text applies as a
 * preset does.
 */
export function rulesShare(options: {
  readonly text: ShareText;
  /** The window's rules as a preset holds them. */
  readonly current: () => PresetRules;
  readonly apply: (rules: PresetRules) => void;
  /** The field is about to open over the bar. */
  readonly opening: () => void;
  /** The field opened or closed. */
  readonly laid: () => void;
}) {
  const { text } = options;
  const form = node('form', 'main-menu__preset-editor');
  form.setAttribute(OWN_ESCAPE_ATTRIBUTE, '');
  form.hidden = true;
  const field = node('input', 'main-menu__preset-name main-menu__rules-text');
  field.type = 'text';
  field.spellcheck = false;
  field.autocomplete = 'off';
  field.setAttribute('aria-label', text.textLabel);
  const applyText = node('button', 'main-menu__ghost is-accent', text.apply);
  applyText.type = 'submit';
  const textDone = node('button', 'main-menu__ghost');
  textDone.type = 'button';
  const hint = node('span', 'main-menu__preset-hint');
  form.append(field, applyText, textDone, hint);

  /** An icon button at the bar's end; the tip names it with what it does. */
  const shareButton = (name: ShareAction, label: string, tip: string): HTMLButtonElement => {
    const button = node('button', 'main-menu__preset-share main-menu__tip-host');
    button.type = 'button';
    button.dataset.tip = tip;
    button.setAttribute('aria-label', label);
    button.append(presetIcon(name));
    return button;
  };
  const tips: Readonly<Record<ShareAction, string>> = { copy: text.copyTip, paste: text.pasteTip };
  const copy = shareButton('copy', text.copy, tips.copy);
  const paste = shareButton('paste', text.paste, tips.paste);
  const buttonOf: Readonly<Record<ShareAction, HTMLButtonElement>> = { copy, paste };
  const buttons = node('div', 'main-menu__presets-share');
  buttons.append(copy, paste);
  // A refusal shows as a bubble; a done copy or paste only speaks to a screen reader, the button's
  // check showing it.
  const message = node('p', 'main-menu__presets-message');
  message.setAttribute('role', 'status');
  message.hidden = true;

  let open: ShareAction | null = null;
  let readonly = false;
  /** Set once the window is gone, so a clipboard answering late changes nothing. */
  let disposed = false;
  let messageTimer: ReturnType<typeof setTimeout> | undefined;
  const doneTimers = new Map<ShareAction, ReturnType<typeof setTimeout>>();

  /** Why a paste changed nothing, in a bubble under the bar's end for a while. */
  function refuse(why: string): void {
    clearTimeout(messageTimer);
    message.textContent = why;
    message.hidden = false;
    message.classList.remove('is-quiet');
    messageTimer = setTimeout(() => {
      message.hidden = true;
    }, REFUSAL_SHOWN_MS);
  }

  /** A done copy or paste: its button shows a check and the tip says what happened, for a moment. */
  function done(action: ShareAction, said: string): void {
    clearTimeout(messageTimer);
    message.textContent = said;
    message.hidden = false;
    message.classList.add('is-quiet');
    const button = buttonOf[action];
    clearTimeout(doneTimers.get(action));
    button.classList.add('is-done');
    button.dataset.tip = said;
    button.replaceChildren(presetIcon('done'));
    doneTimers.set(
      action,
      setTimeout(() => {
        doneTimers.delete(action);
        button.classList.remove('is-done');
        button.dataset.tip = tips[action];
        button.replaceChildren(presetIcon(action));
      }, CLIPBOARD_DONE_SHOWN_MS),
    );
  }

  /** Opens the field over the bar: the copied text selected, or an empty field to paste into. */
  function openText(action: ShareAction, value: string): void {
    options.opening();
    open = action;
    field.value = value;
    field.readOnly = action === 'copy';
    field.placeholder = action === 'paste' ? text.pasteByHand : '';
    applyText.hidden = action === 'copy';
    textDone.textContent = action === 'copy' ? text.close : text.cancel;
    hint.textContent = action === 'copy' ? text.copyByHand : text.pasteByHand;
    message.hidden = true;
    options.laid();
    field.focus();
    field.select();
  }

  /** Closes the field, the focus back on `focus`. */
  function closeText(focus: HTMLElement | null): void {
    if (open === null) return;
    open = null;
    options.laid();
    focus?.focus();
  }

  /** Closes the field, the focus back on the button that opened it. */
  const dismiss = (): void => closeText(open === 'copy' ? copy : paste);

  /** Applies a shared text's rules as a preset's, or says why it changed nothing. */
  function take(shared: string): boolean {
    const read = decodeSharedRules(shared);
    if (!read.ok) {
      refuse(text.refused[read.refusal]);
      return false;
    }
    options.apply(read.rules);
    done('paste', text.pasted);
    return true;
  }

  async function copyRules(): Promise<void> {
    const shared = encodeSharedRules(options.current());
    const written = await writeClipboard(shared);
    if (disposed) return;
    if (written) done('copy', text.copied);
    else openText('copy', shared);
  }

  async function pasteRules(): Promise<void> {
    const read = await readClipboard();
    // The window may have gone, or the right to change the rules, while the clipboard answered.
    if (disposed || readonly) return;
    if (read === null) openText('paste', '');
    else take(read);
  }

  copy.addEventListener('click', () => void copyRules());
  paste.addEventListener('click', () => void pasteRules());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (open === 'copy') closeText(copy);
    else if (open === 'paste' && !readonly && take(field.value)) closeText(paste);
  });
  textDone.addEventListener('click', dismiss);
  // Escape anywhere in the field's form closes it and goes no further: the screen behind would
  // take it as a step back.
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  });

  return {
    buttons,
    form,
    message,
    isOpen: (): boolean => open !== null,
    /** Closes the field for the bar's other field. */
    close: (): void => closeText(null),
    /** Shows the field while open, else the buttons unless `covered`; a viewer who cannot change the
     *  rules keeps Copy alone. */
    lay(covered: boolean): void {
      form.hidden = open === null;
      buttons.hidden = covered || open !== null;
      paste.hidden = readonly;
    },
    /** Whether the viewer can change the rules; losing the right closes a paste field. */
    setReadonly(frozen: boolean): void {
      readonly = frozen;
      if (frozen && open === 'paste') closeText(null);
    },
    dispose(): void {
      disposed = true;
      clearTimeout(messageTimer);
      for (const timer of doneTimers.values()) clearTimeout(timer);
      doneTimers.clear();
    },
  };
}
