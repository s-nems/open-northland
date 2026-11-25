import type { RuleId } from '@open-northland/data/map-format';
import type { ScriptEdit, SlotLine } from '@open-northland/editor/rules';
import type { LineList } from '../opened/lines.js';

/** A slot of the opened rule the author opened. */
export interface SlotTarget {
  readonly rule: RuleId;
  readonly list: LineList;
  /** The line's index; an action row's first line. */
  readonly index: number;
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
}

/** A slot being edited from its popover: what its line holds now, and how a part writes into it. */
export interface SlotEditing {
  readonly target: SlotTarget;
  readonly slot: SlotLine;
  /** What the slot's field holds. */
  readonly value: unknown;
  /** Write `values` into the line as one undo step; `made` is the edit that made a new thing it names,
   *  whose step names the whole. */
  put(values: Readonly<Record<string, unknown>>, made?: ScriptEdit): void;
  /** Close the popover, then do `go`. */
  leaveFor(go: () => void): void;
}
