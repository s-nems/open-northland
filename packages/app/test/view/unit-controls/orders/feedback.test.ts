import type { UiCue } from '@open-northland/audio';
import { expect, it } from 'vitest';
import { createOrderFeedback } from '../../../../src/view/unit-controls/orders/feedback.js';

it('confirms no order in a session that takes none, while its selections still click', async () => {
  const played: UiCue[] = [];
  let readOnly = false;
  const feedback = createOrderFeedback(
    (cue) => played.push(cue),
    () => readOnly,
  );
  feedback.orderCue('confirm');
  expect(played).toEqual(['confirm']);

  readOnly = true;
  played.length = 0;
  feedback.orderCue('confirm');
  // A walk acknowledged once its formation answered asks for the same click.
  const acknowledge = feedback.deferGroundConfirmation();
  feedback.orderCue('confirm');
  acknowledge();
  await Promise.resolve();
  expect(played).toEqual([]);
  feedback.orderCue('fail');
  feedback.cue('confirm');
  expect(played).toEqual(['fail', 'confirm']);
});
