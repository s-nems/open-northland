import type { MapNode } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import type { OwnedUnit } from '@open-northland/editor/objects';
import type { GroupId, ScriptDocument, UnitId } from '@open-northland/map-format';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { element, setHidden, setTip } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { focusedKey, focusFirstKey } from '../../../controls/control-key.js';
import { createNote, noteLine } from '../../../controls/note.js';
import type { ShowPlace } from '../../../shell/map/show-on-map.js';
import type { PlayerChoices } from '../../../units/choices.js';
import type { Clothing } from '../../../units/clothing.js';
import {
  behaviourView,
  createInspectorFrame,
  type InspectorNotes,
  inspectorHeader,
  inspectorSections,
  type Section,
  type SectionFolds,
  type SectionView,
} from '../inspector/parts.js';
import type { OwnerChoice } from '../options/options.js';
import type { HousePicture } from '../picker/kind-picker.js';
import { basicsSection } from './basics.js';
import { behaviourRows, behavioursOn, OFFERED_BEHAVIOUR, peopleBehaviour } from './behaviour.js';
import { bodyBlock, peopleBody } from './body.js';
import { clothingSection } from './clothing.js';
import type { Crew } from './crew.js';
import { equipmentBlock, peopleHolder, takesGoods } from './equipment.js';
import { experienceSection } from './experience.js';
import { familySection } from './family.js';
import { givenName, type IdentityDeps, identitySection } from './identity.js';
import type { OwnedNames } from './names.js';
import type { PeopleLinks } from './people-links.js';
import type { OwnedPlacing } from './placing.js';
import { cargoSection, offersSection, stockSection } from './storage.js';

type Unit = ScriptDocument['units'][number];

/** What a unit carries from the map that no field edits, in the order the line names it. */
const KEPT_FIELDS = ['behaviour'] as const;
type KeptField = (typeof KEPT_FIELDS)[number];

/** The edits of a unit's properties, each an undo step of its own name. */
export type UnitStep =
  | 'label'
  | 'owner'
  | 'set'
  | 'look'
  | 'stage'
  | 'condition'
  | 'job'
  | 'stock'
  | 'offer'
  | 'cargo'
  | 'crew'
  | 'gathers'
  | 'link'
  | 'addWorker'
  | 'equipment'
  | 'experience'
  | 'hitpoints'
  | 'scale'
  | 'behaviour'
  | 'name'
  | 'family'
  | 'people'
  | 'kind';

/** What the properties read and do. */
export interface OwnedPropertiesDeps
  extends Omit<IdentityDeps, 'words' | 'scope' | 'names' | 'choices' | 'placing' | 'commit'> {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose units it edits. */
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  readonly names: OwnedNames;
  readonly placing: OwnedPlacing;
  readonly goodIcons: GoodIconPainter;
  /** Which sections the author folded. */
  readonly folds: SectionFolds;
  /** Paints the game's picture of `unit`; false where it has none. */
  readonly picture: (image: HTMLImageElement, unit: OwnedUnit) => boolean;
  readonly housePicture: HousePicture;
  /** Each building set's name by its id. */
  readonly setNames: ReadonlyMap<string, string>;
  /** The players a unit may belong to, by script number. */
  readonly owners: () => readonly OwnerChoice[];
  /** Put `next` in place as one undo step named `step` of the unit `unit`; `placed`, the units it put on
   *  a node they did not hold, show until the world has them. */
  readonly commit: (next: ScriptDocument, step: UnitStep, unit: OwnedUnit, placed?: readonly Unit[]) => void;
  /** The section „Skrypty” of `unit`. */
  readonly links: (unit: Unit) => SectionView;
  /** A vehicle's crew and the vehicle a person crews. */
  readonly crew: Pick<Crew, 'section'>;
  /** The looks a person's group may dress him in. */
  readonly clothing: Clothing;
  /** Open group `id` in Reguły, the way back giving the keyboard to the control of key `at`. */
  readonly openGroup: (id: GroupId, at: string) => void;
  /** A building's people and a person's home and workplace, and the pick of a person on the map. */
  readonly peopleLinks: Pick<PeopleLinks, 'section' | 'pickPerson'>;
  /** Select unit `id`, as a click on it would. */
  readonly select: (id: UnitId) => void;
  /** Move `unit` to node `to` as a drag of it does, asking first where a rule's group holds it; why not
   *  in words, or null once it moved or a question asks first. */
  readonly move: (unit: OwnedUnit, to: MapNode) => string | null;
  readonly showPlace: ShowPlace;
}

/** The properties of the selected unit. */
export interface OwnedProperties {
  readonly element: HTMLElement;
  /** Show `unit`'s properties, or nothing with null. */
  show(unit: OwnedUnit | null): void;
}

/** The fields `unit` carries from the map that no control edits. */
function keptFields(unit: OwnedUnit): readonly KeptField[] {
  const held: Readonly<Record<KeptField, boolean>> = {
    // „Zachowanie” edits the traits it offers; the others stay the map's.
    behaviour:
      unit.kind === 'person' && unit.behavior?.some((trait) => !OFFERED_BEHAVIOUR.has(trait)) === true,
  };
  return KEPT_FIELDS.filter((field) => held[field]);
}

/**
 * The inspector of one building, person, vehicle or signpost: the header with its picture, name, kind
 * and owner, then its sections in the order an author thinks of them: a person's „Tożsamość”, „Podstawy”, a person's „Cechy”, „Wygląd”,
 * „Doświadczenie”, „Zachowanie” and „Wyposażenie”, a person's „Dom i praca” and „Rodzina” or a building's people, a building's „Zapasy w budynku” and
 * „Oferty handlowe”, a vehicle's „Ładunek”, and „Skrypty”; and the line „Z mapy: …” naming what the unit keeps that no field
 * edits. Each edit is one undo step; a refused one says why beside its control.
 */
export function createOwnedProperties(deps: OwnedPropertiesDeps): OwnedProperties {
  const { scope } = deps;
  const own = deps.words.objects.properties;
  const root = element('section', 'editor-objects__properties editor-inspector');
  // Holds the keyboard where the control it was on is gone.
  root.tabIndex = -1;
  const frame = createInspectorFrame();
  root.append(frame.element);
  /** What a control's last edit said, until the next edit. */
  const notices = new Map<string, string>();
  let shown: OwnedUnit | null = null;
  let drawnScript: ScriptDocument | null = null;
  let drawnTexts: MapScopeModel['texts'] | null = null;
  /** Set while the properties are drawn: a control the drawing takes away commits as it loses the
   *  keyboard, and the drawing its edit asks for waits until this one is done. */
  let drawing = false;
  let again = false;

  const notes: InspectorNotes = {
    tell(at, text) {
      notices.set(at, text);
      draw(true);
    },
    keep: (at, text) => notices.set(at, text),
    said(at) {
      const note = createNote();
      const text = notices.get(at);
      if (text !== undefined) note.say(text);
      return note.element;
    },
    told: (at) => notices.get(at) ?? '',
  };

  const traits: Section<OwnedUnit> = (unit) => {
    if (unit.kind !== 'person') return null;
    const holder = peopleBody(
      [unit],
      deps.choices,
      () => scope.script,
      (next, step) => deps.commit(next, step, unit),
    );
    return { id: 'traits', title: own.traits, rows: bodyBlock(deps, holder) };
  };
  const behaviour: Section<OwnedUnit> = (unit) => {
    if (unit.kind !== 'person') return null;
    const holder = peopleBehaviour(
      [unit],
      () => scope.script,
      (next) => deps.commit(next, 'behaviour', unit),
      deps.choices.isHero,
    );
    return behaviourView(own.behaviours.title, behavioursOn(holder), behaviourRows(deps.words, holder));
  };
  const equipment: Section<OwnedUnit> = (unit) => {
    if (unit.kind !== 'person') return null;
    // What a map already gives a monster stays in view, so the author can take it off.
    if (!takesGoods(deps.choices, unit) && unit.equipment === undefined) return null;
    const holder = peopleHolder(
      [unit],
      own.equipment.nothing,
      () => scope.script,
      (next) => deps.commit(next, 'equipment', unit),
    );
    if (holder === null) return null;
    return {
      id: 'equipment',
      title: own.equipment.title,
      rows: equipmentBlock(deps, holder, { titled: false }),
    };
  };
  /** The sections in the order the inspector lays them; a kind of unit shows those that answer it. */
  const sections: readonly Section<OwnedUnit>[] = [
    identitySection(deps, notes),
    basicsSection(deps, notes),
    traits,
    clothingSection(deps),
    experienceSection(deps, notes),
    behaviour,
    equipment,
    (unit) => deps.peopleLinks.section(unit, notes),
    (unit) => deps.crew.section(unit, notes),
    familySection(deps, notes),
    stockSection(deps, notes),
    cargoSection(deps, notes),
    offersSection(deps, notes),
    (unit) => deps.links(unit),
  ];

  function header(unit: OwnedUnit): HTMLElement {
    const owner = deps.owners().find((choice) => choice.seat === unit.seat) ?? String(unit.seat);
    const kind = deps.names.unitName(unit);
    // A person the game names stands under his name, his trade beside what he is.
    const given = givenName(scope, unit, deps.model.meta.language);
    return inspectorHeader({
      title: given ?? kind,
      kind:
        given === null
          ? own.kinds[unit.kind]
          : formatMessage(own.kindAndTrade, { kind: own.kinds[unit.kind], trade: kind }),
      owner,
      paint: (image) => deps.picture(image, unit),
    });
  }

  function keptLine(unit: OwnedUnit): HTMLElement[] {
    const kept = keptFields(unit);
    if (kept.length === 0) return [];
    const line = noteLine(
      formatMessage(own.fromMap, {
        fields: kept.map((each) => own.kept[each]).join(deps.words.shell.listJoiner),
      }),
    );
    line.classList.add('editor-objects__kept');
    setTip(line, own.fromMapTip);
    return [line];
  }

  /** Draw the properties of the unit shown; `keep` keeps what the last edit said beside its control. */
  function draw(keep = false): void {
    if (drawing) {
      again = true;
      return;
    }
    drawing = true;
    try {
      drawNow(keep);
    } finally {
      drawing = false;
    }
    if (again) {
      again = false;
      draw();
    }
  }
  function drawNow(keep: boolean): void {
    const unit = shown;
    setHidden(root, unit === null);
    if (unit === null) return;
    if (!keep) {
      drawnScript = scope.script;
      drawnTexts = scope.texts;
    }
    const key = focusedKey(root);
    frame.lay(header(unit), [
      ...inspectorSections(
        sections.map((section) => section(unit)),
        deps.folds,
      ),
      ...keptLine(unit),
    ]);
    if (key !== null) focusFirstKey(root, [key], root);
  }

  return {
    element: root,
    show(unit) {
      const { script, texts } = scope;
      // An edit clears what the edits before it said.
      const edited = script !== drawnScript || texts !== drawnTexts;
      if (edited) notices.clear();
      if (unit === shown && !edited) return;
      shown = unit;
      draw();
    },
  };
}
