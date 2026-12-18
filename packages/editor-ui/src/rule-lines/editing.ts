import type { ScriptEdit, SlotLine, TextScriptEdit } from '@open-northland/editor/rules';
import type { NewPage } from '@open-northland/editor/texts';
import type { RuleId } from '@open-northland/map-format';
import type { LineList } from './lines.js';

/** The slot of a line's kind: the chooser that switches a line of a family to another kind of it. */
export const KIND_FIELD = 'kind';

/** A slot of the opened rule the author opened. */
export interface SlotTarget {
  readonly rule: RuleId;
  readonly list: LineList;
  /** The line's index; an action row's first line. */
  readonly index: number;
  /** The line's opcode, which the line found at the index again must have. */
  readonly kind: string;
  readonly field: string;
  readonly anchor: HTMLButtonElement;
  /** Where the popover stands in the page, away from the line, whose list takes keys of its own. */
  readonly host: HTMLElement;
  /** The words of the optional part the slot fills, and whether it shows; null for a required slot. */
  readonly optional: { readonly label: string; readonly shown: boolean } | null;
  /** What the slot waits for, as its empty box names it. */
  readonly noun: string;
  /** Give the keyboard back to the slot, drawn anew or not. */
  readonly refocus: () => void;
  /** Open the slot's popover again on the slot as the line is drawn now, after an edit the author goes
   *  on from; whether the slot is still there. */
  readonly reopen: () => boolean;
}

/** A slot being edited from its popover: what its line holds now, and how a part writes into it. */
export interface SlotEditing {
  readonly target: SlotTarget;
  readonly slot: SlotLine;
  /** What the slot's field holds. */
  readonly value: unknown;
  /** Write `values` into the line as one undo step; `made` is the edit that made a new thing it names,
   *  with the texts that thing wrote, whose step names the whole. */
  put(values: Readonly<Record<string, unknown>>, made?: ScriptEdit | TextScriptEdit): void;
  /** Write page `made` into the slot as one undo step with the page and its texts, named as the page's
   *  step is; the keyboard goes where the author goes next. Whether it wrote: not once the slot's line
   *  went. */
  putPage(made: NewPage): boolean;
  /** Close the popover, then do `go`. */
  leaveFor(go: () => void): void;
  /** Close the popover and give the slot back the keyboard. */
  leave(): void;
  /** A value typed into the popover, which the author may leave without confirming. */
  typing(pending: Pending): void;
}

/** A typed value of a popover, taken when the author leaves it if it holds one. */
export interface Pending {
  /** Whether the author typed over what the slot holds. */
  changed(): boolean;
  /** Take the value; false while the field refuses it, its note saying why. */
  take(): boolean;
}
