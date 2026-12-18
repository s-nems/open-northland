import type { SubMapId } from '@open-northland/data';
import { type CheckId, type Finding, scopeToShow } from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import type { RuleId } from '@open-northland/map-format';
import type { ElevationField } from '@open-northland/render';
import type { CameraController } from '@open-northland/world-view/camera/index';
import { placeOf } from '../../check/place.js';
import type { CellGrid } from '../../layers/cells.js';
import type { EditorMenu } from '../../menu/menu.js';
import type { ObjectsStage } from '../../stages/objects/stage.js';
import type { PlayersStage } from '../../stages/players/stage.js';
import type { RulesStage } from '../../stages/rules/stage.js';
import type { TextsStage } from '../../stages/texts/stage.js';
import type { MapPlace, ShowPlace } from '../map/show-on-map.js';

/** What a view built anew says as its shell opens, and whether „Cofnij” beside it takes back the step
 *  that built it. */
export interface ShellNotice {
  readonly text: string;
  readonly undo: boolean;
}

/** Where a view built anew on another scope takes the author as its shell opens: a rule, a thing of
 *  Reguły's tabs, or the fix of a finding of that scope, in the stage open. */
export type ShellLanding =
  | { readonly kind: 'rule'; readonly rule: RuleId }
  /** A place, group, button or question, in its tab of Reguły. */
  | { readonly kind: 'thing'; readonly thing: string }
  | { readonly kind: 'fix'; readonly finding: Finding }
  /** „Pokaż na mapie” of a place on the map shown anew. */
  | { readonly kind: 'place'; readonly place: MapPlace }
  | { readonly kind: 'menu' | 'settings' };

/** The checks whose fix is a seat's start: the seat's row opens on it. */
const AT_START: ReadonlySet<CheckId> = new Set<CheckId>([
  'playable.personSeatWithoutUnit',
  'players.computerWithoutUnit',
  'players.noHeadquarters',
  'players.unreachableStart',
]);

export interface LandingDeps {
  /** The main map or the sub-map the view shows. */
  readonly shown: SubMapId | null;
  readonly rules: Pick<RulesStage, 'select' | 'showEnding' | 'openGroup' | 'openThing'>;
  readonly players: Pick<PlayersStage, 'openSeat' | 'openPlan' | 'openRoster'>;
  readonly texts: Pick<
    TextsStage,
    'openText' | 'openPage' | 'showMissing' | 'openDescription' | 'openMode' | 'openFile'
  >;
  readonly objects: Pick<ObjectsStage, 'showThing'>;
  readonly menu: Pick<EditorMenu, 'open' | 'openSettings'>;
  readonly openStage: (stage: StageId) => void;
  /** Shows the main map or sub-map `subMap` in place of the one shown, landing where `landing` says. */
  readonly showScope: (subMap: SubMapId | null, notice: ShellNotice | null, landing?: ShellLanding) => void;
  readonly showPlace: ShowPlace;
  readonly cells: CellGrid;
  readonly elevation: ElevationField;
  readonly camera: Pick<CameraController, 'centreOn'>;
}

/** Where the shell takes the author: to the control a finding's fix names, or where a view built anew
 *  lands. */
export interface Landing {
  /** The control a finding's fix names, in the stage the Check stage opened for it; a fix of another
   *  scope shows that scope and takes the author to it there. */
  showFix(finding: Finding): void;
  /** Takes the author where a view built anew on another scope lands. */
  land(landing: ShellLanding): void;
}

export function createLanding(deps: LandingDeps): Landing {
  const { rules, players, texts, objects } = deps;
  function showFix(finding: Finding): void {
    const elsewhere = scopeToShow(finding.subject, finding.fix, deps.shown);
    if (elsewhere !== undefined) {
      deps.showScope(elsewhere, null, { kind: 'fix', finding });
      return;
    }
    const to = finding.fix?.to;
    switch (to?.kind) {
      case 'rule':
        rules.select(to.rule, to.line);
        break;
      case 'ending':
        rules.showEnding();
        break;
      case 'group':
        rules.openGroup(to.group);
        break;
      case 'seat':
        players.openSeat(to.seat, AT_START.has(finding.check) ? 'start' : 'name');
        break;
      case 'plan':
        players.openPlan(to.seat, to.path);
        break;
      case 'players':
        players.openRoster();
        break;
      case 'text':
        texts.openText(to.subMap, to.text);
        break;
      case 'page':
        texts.openPage(to.subMap, to.page);
        break;
      case 'missingTexts':
        texts.showMissing(to.language);
        break;
      case 'description':
        texts.openDescription();
        break;
      case 'mode':
        texts.openMode();
        break;
      case 'file':
        texts.openFile(to.asset);
        break;
      // The unit selected in Obiekty, in view.
      case 'unit':
        objects.showThing({ kind: 'unit', id: to.unit });
        break;
      case 'place':
      case 'map':
      case undefined:
        break;
    }
  }
  return {
    showFix,
    land(landing) {
      switch (landing.kind) {
        case 'rule':
          deps.openStage('rules');
          rules.select(landing.rule);
          return;
        case 'thing':
          deps.openStage('rules');
          rules.openThing(landing.thing);
          return;
        case 'fix': {
          showFix(landing.finding);
          const at = placeOf(landing.finding, deps.shown, deps.cells, deps.elevation);
          if (at !== null) deps.camera.centreOn(at.x, at.y);
          return;
        }
        case 'place':
          deps.showPlace(landing.place);
          return;
        case 'menu':
          deps.menu.open();
          return;
        case 'settings':
          deps.menu.openSettings();
          return;
      }
    },
  };
}
