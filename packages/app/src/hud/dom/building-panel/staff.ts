import { formatMessage, messages } from '@open-northland/i18n';
import { FIGURE } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setClass,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { createSection } from '@open-northland/ui/parts/section';
import type {
  BuildingPanelModel,
  BuildingStaffModel,
  PersonLook,
  StaffGroup,
  StaffPerson,
} from '../../details-panel/model/index.js';
import { createFigureWell, type FigureWell, showInWell } from '../figure-well.js';
import { createCardLink } from '../hover-card.js';
import type { BuildingPanelDeps } from './actions.js';

/** The wells a group shows before the rest reads as "+N": two rows beside a label. */
export const STAFF_WELLS_MAX = 12;

/** One well of a group: a person, a seat nobody holds, a family place free, or the rest counted. */
export type StaffWell =
  | { readonly kind: 'person'; readonly person: StaffPerson }
  | { readonly kind: 'seat' }
  | { readonly kind: 'more'; readonly count: number };

/** A group's wells: its people, then its free seats, at most {@link STAFF_WELLS_MAX}. Free seats give
 *  way first; people past the cap are counted in the last well. */
export function staffWells(group: StaffGroup): StaffWell[] {
  const people = group.people.map((person): StaffWell => ({ kind: 'person', person }));
  if (people.length > STAFF_WELLS_MAX) {
    const kept = people.slice(0, STAFF_WELLS_MAX - 1);
    return [...kept, { kind: 'more', count: people.length - kept.length }];
  }
  const free = group.capacity === null ? 0 : Math.max(0, group.capacity - people.length);
  const seats = Math.min(free, STAFF_WELLS_MAX - people.length);
  return [...people, ...Array.from({ length: seats }, (): StaffWell => ({ kind: 'seat' }))];
}

const LOOK_CLASS: Readonly<Record<PersonLook, string>> = {
  man: '',
  woman: 'on-seat-well--woman',
  soldier: 'on-seat-well--soldier',
  child: 'on-seat-well--child',
};

/** A trade's name with what its workers handle at this house: "Extractor (Wood)", "Tailor (Shoes,
 *  Leather Armor)". A trade that neither gathers nor makes anything here, or any line off a workplace,
 *  keeps the bare name. */
const withMakes = (job: string, makes: readonly string[] | undefined): string =>
  makes !== undefined && makes.length > 0 ? `${job} (${makes.join(', ')})` : job;

/** Workers, Residents or Builders: a line per group (a trade's seats, the sheltering crowd, a
 *  family) with a well per person showing it live, and the filled and declared seats on the rule, with
 *  "Release the garrison" beside them on a tower. A person's well opens the settler's card, as in the
 *  world; a press on it selects the person, and a press on a trade's free seat lists who could take it. */
export interface StaffSection {
  readonly element: HTMLElement;
  update(model: BuildingPanelModel): void;
  /** Every well shown, for the panel's figure painter. */
  wells(): readonly FigureWell[];
}

/** `staffOf` picks the section's groups from the model: its staff or a site's crew. */
export function createStaffSection(
  deps: BuildingPanelDeps,
  staffOf: (model: BuildingPanelModel) => BuildingStaffModel | null,
): StaffSection {
  const count = element('span', 'on-section__count');
  const release = button('on-more');
  let shown: { readonly building: number; readonly garrison: readonly number[] } | null = null;
  release.addEventListener('click', () => {
    if (shown !== null && !isDisabled(release)) deps.building.releaseGarrison(shown.building, shown.garrison);
  });
  const controls = element('span', 'on-section__group');
  controls.append(count, release);
  const title = createSection(controls);
  const list = element('div', 'on-staff');
  const root = element('div', '');
  root.append(title.element, list);
  let shape = '';
  let lines: { label: HTMLElement; wells: HTMLElement }[] = [];
  let wellNodes: FigureWell[][] = [];
  let allWells: FigureWell[] = [];
  let shownWells: StaffWell[][] = [];
  let shownGroups: StaffGroup[] = [];
  const personCard = createCardLink(deps.hoverCard, deps.settlerHover);
  /** The well under the cursor, by place: the person in it can change on a tick. */
  let hovered: { readonly group: number; readonly well: number } | null = null;
  const personAt = (at: { readonly group: number; readonly well: number } | null): number | null => {
    const shown = at === null ? undefined : shownWells[at.group]?.[at.well];
    return shown?.kind === 'person' ? shown.person.entity : null;
  };

  const paintWell = (well: FigureWell, shown: StaffWell, group: StaffGroup): void => {
    const copy = messages().hud.buildingPanel;
    const { node } = well;
    const person = shown.kind === 'person' ? shown.person : null;
    showInWell(well, person?.entity ?? null);
    const face =
      person === null
        ? shown.kind === 'more'
          ? `+${shown.count}`
          : ''
        : person.look === 'woman'
          ? FIGURE.woman
          : FIGURE.man;
    if (node.dataset.face !== face) {
      node.dataset.face = face;
      well.glyph.innerHTML = face;
    }
    for (const look of Object.keys(LOOK_CLASS) as PersonLook[]) {
      const name = LOOK_CLASS[look];
      if (name !== '') setClass(node, name, person?.look === look);
    }
    setClass(node, 'on-seat-well--empty', person === null);
    setClass(node, 'on-seat-well--more', shown.kind === 'more');
    // A person shows the card alone; a tip would only cover it.
    const tip =
      person !== null
        ? ''
        : shown.kind === 'more'
          ? formatMessage(copy.morePeople, { count: shown.count })
          : group.jobType !== null
            ? formatMessage(copy.emptySeat, { job: group.label })
            : group.label === ''
              ? copy.freeFamily
              : formatMessage(copy.freeSeat, { group: group.label });
    setTip(node, tip);
    setAttribute(
      node,
      'aria-label',
      person === null
        ? tip
        : formatMessage(copy.person, {
            name: person.name,
            job: withMakes(person.job, person.makes ?? group.makes),
          }),
    );
    setDisabled(node, person === null && (shown.kind !== 'seat' || group.jobType === null));
  };

  return {
    element: root,
    wells: () => allWells,
    update(model): void {
      const staff = staffOf(model);
      setHidden(root, staff === null);
      if (staff === null) {
        hovered = null;
        personCard.update(null);
        for (const well of allWells) showInWell(well, null);
        return;
      }
      const copy = messages().hud.buildingPanel;
      const garrison = staff.garrison;
      shown = garrison === null ? null : { building: model.entityId, garrison };
      setHidden(release, garrison === null);
      write(release, copy.releaseGarrison);
      const refused = model.ordersRefused;
      setDisabled(release, garrison === null || garrison.length === 0 || refused !== undefined);
      setTip(release, refused ?? copy.releaseGarrisonTooltip);
      title.update(staff.title);
      setHidden(count, staff.count === null);
      if (staff.count !== null) {
        write(count, `${staff.count.filled} / ${staff.count.capacity}`);
        setTip(count, staff.kind === 'residents' ? copy.familyCount : copy.seatCount);
      }
      // A home's free family places read as one line of empty wells after the families.
      const free =
        staff.kind === 'residents' && staff.count !== null
          ? Math.max(0, staff.count.capacity - staff.count.filled)
          : 0;
      const groups: StaffGroup[] =
        free > 0
          ? [...staff.groups, { key: 'free', label: '', people: [], capacity: free, jobType: null }]
          : [...staff.groups];
      shownGroups = groups;
      setClass(list, 'on-staff--families', staff.kind === 'residents');
      shownWells = groups.map(staffWells);
      const nextShape = groups.map((group, index) => `${group.key}:${shownWells[index]?.length}`).join('|');
      if (nextShape !== shape) {
        shape = nextShape;
        lines = [];
        wellNodes = [];
        // The wells under the cursor are replaced; the next pointer event over one finds it again.
        hovered = null;
        const nodes = groups.map((_, groupIndex) => {
          const line = element('div', 'on-staff__line');
          const label = element('span', 'on-staff__label');
          const wells = element('span', 'on-staff__wells');
          const buttons = (shownWells[groupIndex] ?? []).map((_, wellIndex) => {
            const well = createFigureWell('on-seat-well on-seat-well--person');
            well.node.addEventListener('click', () => {
              const shown = shownWells[groupIndex]?.[wellIndex];
              const jobType = shownGroups[groupIndex]?.jobType ?? null;
              if (shown?.kind === 'person') deps.actions.select(shown.person.entity);
              else if (shown?.kind === 'seat' && jobType !== null) deps.windows.residentsFor(jobType);
            });
            const point = (event: MouseEvent): void => {
              hovered = { group: groupIndex, well: wellIndex };
              personCard.hover(personAt(hovered), event);
            };
            well.node.addEventListener('mouseenter', point);
            well.node.addEventListener('mousemove', point);
            well.node.addEventListener('mouseleave', () => {
              hovered = null;
              personCard.hover(null, null);
            });
            return well;
          });
          wells.append(...buttons.map((well) => well.node));
          line.append(label, wells);
          lines.push({ label, wells });
          wellNodes.push(buttons);
          return line;
        });
        list.replaceChildren(...nodes);
        allWells = wellNodes.flat();
      }
      groups.forEach((group, groupIndex) => {
        const line = lines[groupIndex];
        if (line === undefined) return;
        const wells = shownWells[groupIndex] ?? [];
        const text = wells.length === 0 ? copy.nobody : group.label;
        setHidden(line.label, text === '');
        write(line.label, text);
        setClass(line.label, 'on-ledger--muted', wells.length === 0);
        wells.forEach((shown, wellIndex) => {
          const well = wellNodes[groupIndex]?.[wellIndex];
          if (well !== undefined) paintWell(well, shown, group);
        });
      });
      personCard.update(personAt(hovered));
    },
  };
}
