// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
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
  shownForm,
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

  it('says beside the seats why the last one stays, and keeps it, the focus on the chip pressed', async () => {
    const opened = await openAddons(modulesScript(), GEAR);
    control('seats.1').focus();
    click(control('seats.1'));
    expect(document.activeElement?.getAttribute('data-key')).toBe('seats.1');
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

  it('keeps a delivery retimed past one of another shape, its time field holding the focus, when the field the drawing takes fires its change', async () => {
    const opened = await openAddons(modulesScript(), GEAR);
    const replace = Element.prototype.replaceWith;
    // As a browser does: the focused field the drawing takes away fires its change as it blurs, and a
    // node no longer in its parent cannot be replaced.
    vi.spyOn(Element.prototype, 'replaceWith').mockImplementation(function (this: Element, ...nodes) {
      const focused = document.activeElement;
      if (focused instanceof HTMLInputElement && this.contains(focused))
        focused.dispatchEvent(new Event('change'));
      if (this.parentNode === null) throw new DOMException('no longer a child', 'NotFoundError');
      replace.apply(this, nodes);
    });
    input('steps.1.atSeconds').focus();
    type('steps.1.atSeconds', '0:10');
    await settle();
    expect(gearOf(opened)?.steps.map((step) => step.atSeconds)).toEqual([10, 3600]);
    expect(gearOf(opened)?.steps[0]?.grants).toHaveLength(1);
    expect(notes()).toEqual([]);
    expect(document.activeElement?.getAttribute('data-key')).toBe('steps.0.atSeconds');
  });

  it("adds a good from the pick, and keeps a grant's last good and the grant a delivery needs", async () => {
    const opened = await openAddons(modulesScript(), GEAR);
    pick('steps.1.grants.0.goods.add', 'shoes');
    expect(gearOf(opened)?.steps[1]?.grants?.[0]?.goods).toEqual(['armor_chain', 'shoes']);
    click(control('steps.0.grants.1.goods.0.delete'));
    expect(gearOf(opened)?.steps[0]?.grants?.[1]?.goods).toEqual(['shoes']);
    expect(notes()).toEqual([opened.words.gearSchedule.lastGood]);
    const grant = control<HTMLButtonElement>('steps.1.grants.0.delete');
    click(grant);
    expect(gearOf(opened)?.steps[1]?.grants).toHaveLength(1);
    expect(notes()).toEqual([opened.words.gearSchedule.refusals.givesNothing]);
  });

  it('keeps the second line of an emptied notice, unchangeable, and brings it back with a new title', async () => {
    const opened = await openAddons(modulesScript(), GEAR);
    type('steps.0.notice.description', 'Miecze');
    type('steps.0.notice.title', '');
    expect(gearOf(opened)?.steps[0]?.notice).toBeUndefined();
    expect(input('steps.0.notice.description').value).toBe('Miecze');
    expect(input('steps.0.notice.description').disabled).toBe(true);
    const waiting = [
      ...shownForm().querySelectorAll<HTMLElement>('[data-row="steps.0"] .editor-addon__hint'),
    ];
    expect(waiting.filter((line) => !line.hidden).map((line) => line.textContent)).toContain(
      opened.words.form.notice.detailKept,
    );
    type('steps.0.notice.title', 'Znowu');
    expect(gearOf(opened)?.steps[0]?.notice).toEqual({ title: 't1', description: 't2' });
    expect(input('steps.0.notice.description').disabled).toBe(false);
  });

  it('hands a new delivery or grant its first field, past the delete buttons of its goods', async () => {
    await openAddons(modulesScript(), GEAR);
    click(control('steps.add'));
    expect(document.activeElement?.getAttribute('data-key')).toBe('steps.2.atSeconds');
    click(control('steps.0.grants.add'));
    expect(document.activeElement?.getAttribute('data-key')).toBe('steps.0.grants.2.goods.add');
  });

  it('offers the first weapon not yet upgraded, and says beside it why an upgrade that changes nothing is refused', async () => {
    const opened = await openAddons(modulesScript(), GEAR);
    click(control('steps.0.upgrades.add'));
    expect(gearOf(opened)?.steps[0]?.weaponUpgrades?.[1]).toEqual({ from: 'spear_iron', to: 'sword_long' });
    pick('steps.0.upgrades.1.from', 'spear_wooden');
    expect(gearOf(opened)?.steps[0]?.weaponUpgrades?.[1]?.from).toBe('spear_iron');
    expect(notes()).toEqual([opened.words.gearSchedule.refusals.weaponTwice]);
  });

  it('shows an empty list of weapon upgrades not at all while the schedule is off', async () => {
    await openAddons(modulesScript(), GEAR);
    click(switchOf());
    const captions = [
      ...shownForm().querySelectorAll<HTMLElement>('[data-row="steps.1"] .editor-addon__caption'),
    ];
    expect(captions.filter((caption) => !caption.hidden).map((caption) => caption.textContent)).toEqual([
      'Dostawa 2',
      'Przydziały',
    ]);
  });
});
