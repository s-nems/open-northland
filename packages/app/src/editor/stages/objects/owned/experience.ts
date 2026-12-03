import type { MapScopeModel } from '@open-northland/editor/model';
import { type ExperienceTrack, type OwnedUnit, setExperience } from '@open-northland/editor/objects';
import { CATAPULT_TRACK, FIGHT_TRACK, type ScriptDocument } from '@open-northland/map-format';
import { systems } from '@open-northland/sim';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { noteLine } from '../../../controls/note.js';
import { createStepper } from '../../../controls/stepper.js';
import type { ExperienceTrackChoice, PlayerChoices } from '../../../units/choices.js';
import { listAdder, listRow } from '../../../units/list.js';
import { type InspectorNotes, inspectorRow, type Section } from '../inspector/parts.js';

/** The key of the section's controls, which the keyboard finds again once they are drawn anew. */
const KEY = 'unit.experience';
/** The steps of the steppers: fight experience in points of its full hundred, work in repeats. Editor
 *  design values. */
const FIGHT_STEP = 10;
const WORK_STEP = 5;

export interface ExperienceDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose units the section edits. */
  readonly scope: MapScopeModel;
  readonly choices: Pick<PlayerChoices, 'experienceTracks' | 'isHero' | 'jobOf'>;
  /** Put `next` in place as one undo step of `unit`. */
  readonly commit: (next: ScriptDocument, step: 'experience', unit: OwnedUnit) => void;
}

/**
 * „Doświadczenie” of a placed person: „Walka”, the points of fight experience he starts with out of the
 * hundred that make a veteran, and a row per track of work experience with the repeats he starts with;
 * „Dodaj doświadczenie…” adds a track, those of his own trade first. Original behavior: the game counts a
 * map's experience in repeats of the work, its fight experience into one counter, and gives a hero none.
 */
export function experienceSection(deps: ExperienceDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const { scope } = deps;
  const own = deps.words.objects.properties.experience;
  const steps = deps.words.players.start;
  const trackName = (track: ExperienceTrackChoice): string =>
    track.goods.length === 0
      ? formatMessage(own.general, { job: track.jobName })
      : formatMessage(own.track, {
          job: track.jobName,
          goods: track.goods.join(deps.words.shell.listJoiner),
        });

  return (unit) => {
    if (unit.kind !== 'person') return null;
    const rows = unit.experience ?? [];
    const job = deps.choices.jobOf(unit);
    if (job !== undefined && deps.choices.isHero(job))
      return rows.length === 0 ? null : { id: 'experience', title: own.title, rows: [noteLine(own.hero)] };
    const set = (track: ExperienceTrack, amount: number, at: string, note: string): null => {
      deps.commit(setExperience(scope.script, unit.id, track, amount), 'experience', unit);
      if (note !== '') notes.keep(at, note);
      return null;
    };
    const fight = rows.reduce((sum, row) => (row.track === FIGHT_TRACK ? sum + row.amount : sum), 0);
    const fightKey = `${KEY}.fight`;
    const fightRow = inspectorRow(own.fight, [
      createStepper(steps, {
        key: fightKey,
        name: own.fight,
        range: { max: Math.max(systems.FIGHT_EXPERIENCE_FULL, fight), step: FIGHT_STEP },
        value: fight,
        enabled: true,
        said: notes.told(fightKey),
        set: (points, note) => set(FIGHT_TRACK, points, fightKey, note),
      }),
      noteLine(formatMessage(own.fightNote, { full: systems.FIGHT_EXPERIENCE_FULL })),
    ]);
    const known = new Map(deps.choices.experienceTracks.map((track) => [track.slug, track]));
    const work = rows.flatMap((row) =>
      row.track === FIGHT_TRACK ? [] : [{ track: row.track, amount: row.amount }],
    );
    const list = document.createElement('ul');
    list.className = 'editor-players__items';
    for (const { track, amount } of work) {
      const choice = known.get(track);
      const name =
        choice !== undefined
          ? trackName(choice)
          : track === CATAPULT_TRACK
            ? own.catapult
            : formatMessage(own.unnamed, { track });
      const key = `${KEY}.${track}`;
      list.append(
        listRow(
          name,
          createStepper(steps, {
            key,
            name,
            range: { max: Math.max(systems.MAX_EXPERIENCE_REPEATS, amount), step: WORK_STEP },
            value: amount,
            enabled: true,
            said: notes.told(key),
            set: (count, note) => set(track, count, key, note),
          }),
        ),
      );
    }
    const held = new Set<ExperienceTrack>(work.map((row) => row.track));
    const ofOwnJob = (track: ExperienceTrackChoice): number => (track.job === job ? 0 : 1);
    const offered = deps.choices.experienceTracks
      .filter((track) => !held.has(track.slug))
      .sort((a, b) => ofOwnJob(a) - ofOwnJob(b));
    const adder = listAdder(
      `${KEY}.add`,
      own.add,
      offered.map((track) => ({ slug: track.slug, name: trackName(track) })),
      false,
      (slug) => set(slug, WORK_STEP, `${KEY}.add`, ''),
    );
    return {
      id: 'experience',
      title: own.title,
      ...(rows.length > 0 ? { count: rows.length } : {}),
      rows: [fightRow, ...(work.length > 0 ? [list] : []), adder, noteLine(own.workNote)],
      startsFolded: rows.length === 0,
    };
  };
}
