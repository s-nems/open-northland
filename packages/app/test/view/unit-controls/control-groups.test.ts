import { DEFAULT_KEY_BINDINGS } from '@open-northland/ui/keybindings';
import { describe, expect, it } from 'vitest';
import { snapshotOf } from '../../../../world/test/support/snapshot.js';
import {
  controlGroupCommand,
  createControlGroups,
  groupRecallEffect,
  isControlGroupMember,
} from '../../../src/view/unit-controls/control-groups.js';

/** Classifies every id as a unit, for tests about membership rather than the units-only rule. */
const ALL_UNITS = (): boolean => true;

const press = (overrides: Partial<Parameters<typeof controlGroupCommand>[0]> = {}) => ({
  code: 'Digit1',
  repeat: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...overrides,
});

describe('controlGroupCommand', () => {
  it('maps plain, Ctrl, and Shift presses through the current binding', () => {
    expect(controlGroupCommand(press(), DEFAULT_KEY_BINDINGS)).toEqual({
      action: 'controlGroup1',
      mode: 'recall',
    });
    expect(controlGroupCommand(press({ ctrlKey: true }), DEFAULT_KEY_BINDINGS)?.mode).toBe('replace');
    expect(controlGroupCommand(press({ shiftKey: true }), DEFAULT_KEY_BINDINGS)?.mode).toBe('add');
    expect(
      controlGroupCommand(press({ code: 'KeyG' }), {
        ...DEFAULT_KEY_BINDINGS,
        controlGroup1: 'KeyG',
      })?.action,
    ).toBe('controlGroup1');
  });

  it('uses independently rebound recall, replace, and steal chords', () => {
    const bindings = {
      ...DEFAULT_KEY_BINDINGS,
      controlGroup1: 'KeyR',
      controlGroup1Replace: 'Shift+KeyR',
      controlGroup1Add: 'Ctrl+KeyG',
    };
    expect(controlGroupCommand(press({ code: 'KeyR' }), bindings)?.mode).toBe('recall');
    expect(controlGroupCommand(press({ code: 'KeyR', shiftKey: true }), bindings)?.mode).toBe('replace');
    expect(controlGroupCommand(press({ code: 'KeyG', ctrlKey: true }), bindings)?.mode).toBe('add');
  });
});

describe('control groups', () => {
  it('recalls owned actors and vehicles off-screen but rejects foreign, neutral, and livestock refs', () => {
    const snapshot = snapshotOf([
      { id: 1, components: { Settler: {}, Owner: { player: 0 } } },
      { id: 2, components: { Building: {}, Owner: { player: 0 } } },
      { id: 3, components: { Settler: {}, Owner: { player: 1 } } },
      { id: 4, components: { Settler: {} } },
      { id: 5, components: { Settler: {}, Livestock: {}, Owner: { player: 0 } } },
      { id: 6, components: { Vehicle: {}, Owner: { player: 0 } } },
    ]);

    expect(isControlGroupMember(snapshot, 1, 0)).toBe(true);
    expect(isControlGroupMember(snapshot, 2, 0)).toBe(true);
    expect(isControlGroupMember(snapshot, 3, 0)).toBe(false);
    expect(isControlGroupMember(snapshot, 3, null)).toBe(true);
    expect(isControlGroupMember(snapshot, 4, null)).toBe(false);
    expect(isControlGroupMember(snapshot, 5, null)).toBe(false);
    expect(isControlGroupMember(snapshot, 6, 0)).toBe(true);
    expect(isControlGroupMember(snapshot, 99, null)).toBe(false);
  });

  it('Shift-adds members in insertion order and steals them from every other group', () => {
    const groups = createControlGroups();
    groups.replace('controlGroup1', [4, 2]);
    groups.replace('controlGroup2', [7, 9]);
    groups.replace('controlGroup3', [2, 8]);
    groups.addExclusive('controlGroup2', [2, 7]);

    expect(groups.recall('controlGroup1', () => true, ALL_UNITS)).toEqual([4]);
    expect(groups.recall('controlGroup2', () => true, ALL_UNITS)).toEqual([7, 9, 2]);
    expect(groups.recall('controlGroup3', () => true, ALL_UNITS)).toEqual([8]);
  });

  it('overwrites and clears a group with the current selection', () => {
    const groups = createControlGroups();
    groups.replace('controlGroup1', [1, 2]);
    groups.replace('controlGroup1', [9]);
    expect(groups.recall('controlGroup1', () => true, ALL_UNITS)).toEqual([9]);

    groups.replace('controlGroup1', []);
    expect(groups.recall('controlGroup1', () => true, ALL_UNITS)).toBeNull();
  });

  it('recalls a lone building, but only the units of stored members that mix them', () => {
    const BARRACKS = 2;
    const isUnit = (id: number): boolean => id !== BARRACKS;
    const groups = createControlGroups();
    groups.replace('controlGroup1', [BARRACKS]);
    groups.replace('controlGroup2', [1, BARRACKS, 3]);

    expect(groups.recall('controlGroup1', () => true, isUnit)).toEqual([BARRACKS]);
    expect(groups.recall('controlGroup2', () => true, isUnit)).toEqual([1, 3]);
  });

  it('forgets invalid members and leaves selection unchanged when none remain', () => {
    const groups = createControlGroups();
    groups.replace('controlGroup1', [1, 2]);
    expect(groups.recall('controlGroup1', (id) => id === 2, ALL_UNITS)).toEqual([2]);
    expect(groups.recall('controlGroup1', () => false, ALL_UNITS)).toBeNull();
    expect(groups.recall('controlGroup1', () => true, ALL_UNITS)).toBeNull();
  });

  it('hands its non-empty groups out for a save and starts from saved ones', () => {
    const groups = createControlGroups();
    groups.replace('controlGroup1', [4, 2]);
    groups.replace('controlGroup5', []);
    groups.replace('controlGroup0', [9]);
    const saved = groups.members();
    expect(saved).toEqual({ controlGroup1: [4, 2], controlGroup0: [9] });

    const restored = createControlGroups(saved);
    expect(restored.recall('controlGroup1', () => true, ALL_UNITS)).toEqual([4, 2]);
    expect(restored.recall('controlGroup0', () => true, ALL_UNITS)).toEqual([9]);
    expect(restored.numbers().get(9)).toEqual(['0']);
  });
});

describe('recall of an already selected group', () => {
  it('centres only for the exact group; a partial or wider selection selects', () => {
    expect(groupRecallEffect([1, 2], new Set([1, 2]))).toBe('centre');
    expect(groupRecallEffect([1, 2], new Set([1, 2, 3]))).toBe('select');
    expect(groupRecallEffect([1, 2], new Set([1]))).toBe('select');
    expect(groupRecallEffect([1, 2], new Set())).toBe('select');
  });
});
