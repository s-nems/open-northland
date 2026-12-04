import assert from 'node:assert/strict';
import type { Page } from 'playwright';

/** The label the journey names the stored copy's first version. */
const FIRST_LABEL = '1.0';

/** The versions button beside the map's name reads „Wersje” until a version is named, opens the
 *  versions panel, and reads the label once one is: the panel marks that version as the map now. */
export async function nameFirstVersion(page: Page): Promise<void> {
  const versions = page.locator('.editor-top__versions');
  await versions.waitFor();
  assert.equal(await versions.textContent(), 'Wersje', 'a map without a named version reads „Wersje”');
  await versions.click();
  const panel = page.locator('dialog.editor-versions[open]');
  await panel.locator('.editor-versions__input').fill(FIRST_LABEL);
  await panel.getByRole('button', { name: 'Nazwij wersję' }).click();
  await panel.locator('.editor-version--now', { hasText: FIRST_LABEL }).waitFor();
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  assert.equal(await versions.textContent(), FIRST_LABEL, 'the button reads the version named');
}
