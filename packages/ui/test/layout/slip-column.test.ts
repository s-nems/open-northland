// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { slipColumn } from '../../src/layout/slip-column.js';

describe('the slip column', () => {
  it('opens the first present slip, then the tab last pressed, and folds on a press of the open one', () => {
    const column = slipColumn(document.createElement('div'));
    expect(column.open()).toBeNull();
    column.present('actions', true);
    expect(column.open()).toBe('actions');
    column.present('goals', true);
    expect(column.open()).toBe('goals');
    column.toggle('actions');
    expect(column.open()).toBe('actions');
    column.toggle('actions');
    expect(column.open()).toBeNull();
    column.toggle('goals');
    expect(column.open()).toBe('goals');
  });

  it('falls back to the other slip when the picked one leaves, and tells only the slip that did not move it', () => {
    const column = slipColumn(document.createElement('div'));
    const goals = vi.fn();
    const actions = vi.fn();
    column.onChange('goals', goals);
    column.onChange('actions', actions);
    column.present('goals', true);
    column.present('actions', true);
    column.toggle('actions');
    expect(goals).toHaveBeenCalledTimes(1);
    expect(actions).toHaveBeenCalledTimes(1);
    column.present('actions', false);
    expect(column.open()).toBe('goals');
    expect(goals).toHaveBeenCalledTimes(2);
  });

  it('shows a slip over the open one and over a fold, and once it is present', () => {
    const column = slipColumn(document.createElement('div'));
    const goals = vi.fn();
    column.onChange('goals', goals);
    column.present('goals', true);
    column.show('actions');
    expect(column.open()).toBe('goals');
    column.present('actions', true);
    expect(column.open()).toBe('actions');
    column.toggle('actions');
    column.show('actions');
    expect(column.open()).toBe('actions');
    expect(goals).toHaveBeenCalledTimes(3);
  });

  it('is one column per plane', () => {
    const plane = document.createElement('div');
    expect(slipColumn(plane)).toBe(slipColumn(plane));
    expect(plane.querySelectorAll('.on-slip-column')).toHaveLength(1);
  });
});
