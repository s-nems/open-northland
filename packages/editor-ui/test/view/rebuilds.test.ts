// @vitest-environment jsdom
import { createHistory } from '@open-northland/editor/history';
import { scopeOf } from '@open-northland/editor/model';
import { diag } from '@open-northland/platform/log';
import { afterEach, expect, it, vi } from 'vitest';
import { editorMessages as words } from '../../src/i18n/pol/index.js';
import { followViewRebuilds } from '../../src/view/rebuilds.js';
import { copiedModel } from '../save/support.js';
import { saverIn } from '../support/saver.js';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** The view of a map with three unsaved changes left for a sub-map, no view of which can be built; resolves
 *  once the session ended. */
async function unbuildable(saver: ReturnType<typeof saverIn>['saver']): Promise<void> {
  vi.spyOn(diag, 'warn').mockImplementation(() => undefined);
  const model = copiedModel();
  await new Promise<void>((ended) => {
    const rebuilds = followViewRebuilds({
      words,
      swap: async () => undefined,
      params: new URLSearchParams(),
      subMap: null,
      model,
      scope: scopeOf(model, null),
      history: createHistory(),
      saver,
      camera: {
        camera: () => ({ offsetX: 0, offsetY: 0, scale: 1 }),
        uncoveredView: () => ({ minX: 0, minY: 0, maxX: 1, maxY: 1 }),
      },
      session: { show: () => undefined, waitFor: () => undefined, end: ended },
      teardown: () => document.body.appendChild(document.createElement('canvas')),
      show: async () => {
        throw new Error('no graphics');
      },
    });
    rebuilds.showScope('s1', null);
  });
}

it('says in the notice of a map no view shows that the edits a refused save left are not stored', async () => {
  const refused = saverIn({ status: 'unsaved', unsaved: true, unsavedSteps: 3 });
  refused.calls.next = { saved: false, failure: { kind: 'changed' } };
  await unbuildable(refused.saver);
  const notice = document.querySelector('.on-window')?.textContent;
  expect(notice).toContain(words.subMaps.failed);
  expect(notice).toContain('Mapa nie jest zapisana');
  expect(notice).toContain('Niezapisane: 3 zmiany.');
  document.body.replaceChildren();

  const stored = saverIn({ status: 'unsaved', unsaved: true, unsavedSteps: 3 });
  await unbuildable(stored.saver);
  expect(stored.calls.saves).toBe(1);
  expect(document.querySelector('.on-window')?.textContent).not.toContain('Mapa nie jest zapisana');
});
