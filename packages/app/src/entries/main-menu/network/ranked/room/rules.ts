import { segControl } from '@open-northland/client-shell/settings/controls';
import { RANKED_BONUS_GAMES } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { RANKED_PAUSES, type RankedStake } from '@open-northland/net-protocol';
import { isolated, signedPoints } from '../../../../../hud/ranked/words.js';
import { node } from '../../../dom.js';
import { formatShare } from '../../../ranking/format.js';
import { stakeTexts } from './model.js';

interface RulesView {
  readonly speeds: readonly number[];
  readonly speed: number;
  /** Null while not known. */
  readonly peaceMinutes: number | null;
  /** Null for a player who only reads the speed. */
  readonly pick: { readonly disabled: boolean } | null;
  /** What the match is worth to the reader; null without an opponent. */
  readonly stake: RankedStake | null;
  /** What the stake is of a full match's points. */
  readonly share: number;
  /** The points this match brings the reader whatever its result, 0 for none, and which of the season's it is. */
  readonly bonus: { readonly points: number; readonly game: number };
  /** The name of a season that began while the room waited. */
  readonly season: string | null;
}

/** What the match is played for and by. */
export function rulesCard(onSpeed: (speed: number) => void) {
  const { room, rules } = messages().networkRanked;
  const root = node('section', 'network-match-rules');
  const win = node('strong', 'network-ok');
  const loss = node('strong', 'network-bad');
  const stake = node('div', 'network-stake');
  for (const [amount, words] of [
    [win, rules.win],
    [loss, rules.loss],
  ] as const) {
    const cell = node('div');
    cell.append(amount, node('span', 'network-muted network-small', words));
    stake.append(cell);
  }
  stake.setAttribute('role', 'img');
  const note = node('p', 'network-muted network-small');
  note.setAttribute('role', 'status');
  const read = node('strong', 'network-speed__value');
  let pick = segControl<string>([], '', () => undefined);
  let listed = '';
  const list = node('ul', 'network-facts');
  const fact = (name: string, ...value: readonly HTMLElement[]): HTMLElement => {
    const row = node('li');
    const held = node('span');
    held.append(...value);
    row.append(node('span', '', name), held);
    list.append(row);
    return row;
  };
  const speed = fact(room.speed, pick.root, read);
  const minutes = node('span');
  const peace = fact(rules.peace, minutes);
  fact(rules.pauses, node('span', '', formatMessage(rules.pausesEach, { pauses: RANKED_PAUSES })));
  fact(rules.leaving, node('span', '', rules.leavingLoses));
  const terms = node('div');
  terms.append(node('h3', 'network-caption', rules.title), list);
  root.append(stake, note, terms);

  /** The slowest first. */
  function lay(speeds: readonly number[]): void {
    const key = speeds.join();
    if (key === listed) return;
    listed = key;
    const next = segControl(
      [...speeds].sort((a, b) => a - b).map((speed) => ({ id: String(speed), label: `×${speed}` })),
      '',
      (id) => onSpeed(Number(id)),
      room.speed,
    );
    pick.root.replaceWith(next.root);
    pick = next;
  }
  return {
    root,
    /** Shows a change of the speed. */
    speed,
    update(view: RulesView): void {
      lay(view.speeds);
      pick.setActive(String(view.speed));
      pick.root.hidden = view.pick === null;
      pick.setDisabled(view.pick?.disabled !== false);
      read.hidden = view.pick !== null;
      read.textContent = `×${view.speed}`;
      peace.hidden = view.peaceMinutes === null;
      if (view.peaceMinutes !== null)
        minutes.textContent = formatMessage(rules.minutes, { minutes: view.peaceMinutes });
      stake.hidden = view.stake === null;
      if (view.stake !== null) {
        const texts = stakeTexts(view.stake);
        win.textContent = texts.win;
        loss.textContent = texts.loss;
        stake.setAttribute('aria-label', texts.sentence);
      }
      const { newSeason, repeated, bonus } = room;
      const notes = [
        ...(view.season === null ? [] : [formatMessage(newSeason, { season: isolated(view.season) })]),
        ...(stake.hidden || view.share === 1
          ? []
          : [formatMessage(repeated, { percent: formatShare(view.share) })]),
        ...(view.bonus.points === 0
          ? []
          : [
              formatMessage(bonus, {
                points: signedPoints(view.bonus.points),
                game: view.bonus.game,
                games: RANKED_BONUS_GAMES,
              }),
            ]),
      ].join(' ');
      if (note.textContent !== notes) note.textContent = notes;
      note.hidden = notes === '';
    },
  };
}
