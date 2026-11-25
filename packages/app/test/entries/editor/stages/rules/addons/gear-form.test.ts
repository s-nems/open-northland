// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { modulesScript } from '../../../../../../../editor/test/fixtures/modules.js';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import {
  click,
  control,
  input,
  notes,
  openAddons,
  pick,
  settle,
  switchOf,
  type,
  useAddonsPage,
} from '../../../../../support/addons-tab.js';

const GEAR = 1;
const gearOf = (opened: Awaited<ReturnType<typeof openAddons>>) =>
  opened.model.main.script.modules.gearSchedule;

useAddonsPage();

describe('the gear schedule form', () => {
  it("switches a new schedule on for the computer's seats as one undo step, and the list counts its deliveries", async () => {
    const opened = await openAddons({ ...rulesScript(), modules: {} }, GEAR);
    click(switchOf());
    expect(gearOf(opened)?.seats).toEqual([1, 2]);
    expect(opened.history.nextUndo?.name.key).toBe('rules.addons.gearSchedule.steps.on');
    const row = document.querySelectorAll('.editor-addons__row')[GEAR];
    expect(row?.querySelector('.editor-addons__state')?.textContent).toBe('włączone · dostawy: 1');
    expect(input('steps.0.atSeconds').value).toBe('1:00:00');
  });

  it('says beside the seats why the last one stays, and keeps it', async () => {
    const opened = await openAddons(modulesScript(), GEAR);
    click(control('seats.1'));
    expect(gearOf(opened)?.seats).toEqual([2]);
    click(control('seats.2'));
    expect(gearOf(opened)?.seats).toEqual([2]);
    expect(notes()).toEqual([opened.words.gearSchedule.lastSeat]);
  });

  it('takes the focus along with a retimed delivery to the place it moved to', async () => {
    await openAddons(modulesScript(), GEAR);
    type('steps.0.atSeconds', '2:00:00');
    input('steps.0.notice.title').focus();
    await settle();
    expect(document.activeElement?.getAttribute('data-key')).toBe('steps.1.notice.title');
    expect(input('steps.1.atSeconds').value).toBe('2:00:00');
  });

  it("adds a good from the pick, and keeps a grant's last good and the grant a delivery needs", async () => {
    const opened = await openAddons(modulesScript(), GEAR);
    pick('steps.1.grants.0.goods.add', 'shoes');
    expect(gearOf(opened)?.steps[1]?.grants[0]?.goods).toEqual(['armor_chain', 'shoes']);
    click(control('steps.0.grants.1.goods.0.delete'));
    expect(gearOf(opened)?.steps[0]?.grants[1]?.goods).toEqual(['shoes']);
    expect(notes()).toEqual([opened.words.gearSchedule.lastGood]);
    const grant = control<HTMLButtonElement>('steps.1.grants.0.delete');
    click(grant);
    expect(gearOf(opened)?.steps[1]?.grants).toHaveLength(1);
    expect(notes()).toEqual([opened.words.gearSchedule.refusals.givesNothing]);
  });

  it('hands a new delivery its first field', async () => {
    await openAddons(modulesScript(), GEAR);
    click(control('steps.add'));
    expect(document.activeElement?.getAttribute('data-key')).toBe('steps.2.atSeconds');
  });
});
