import {
  type DecodedTerrain,
  type MapContentNames,
  type MapDocuments,
  type MapWarning,
  mapDocumentWarnings,
  mapStageRefusals,
  type StageRefusals,
  type WarningId,
} from '@open-northland/data/map-format';
import type { CatalogueText, MapContent, MapScopeModel } from '../model/index.js';
import type { Finding } from './checker.js';
import type { EditorCheckId } from './ids.js';
import { fixAt, type Located, locate } from './places.js';

/** The editor's check each warning of the format's validator is a row of. */
const WARNING_CHECKS: { readonly [Id in WarningId]: EditorCheckId } = {
  'script.rawLine': 'rules.rawLine',
  'script.unlistedSeat': 'players.unlistedSeat',
  'script.wildSeatUnread': 'rules.wildSeatUnread',
  'script.placeOffMap': 'rules.placeOffMap',
  'script.repeatWithoutTime': 'rules.repeatWithoutPause',
  'script.animalsReadBuildings': 'rules.animalsReadBuildings',
  'strings.missingMainLanguage': 'texts.missingMainLanguage',
  'meta.missingMainLanguage': 'texts.missingMainLanguage',
  'meta.unreferencedAsset': 'texts.unusedFile',
  'meta.staleIntendedMark': 'check.staleMark',
  'meta.danglingEndingFolder': 'rules.endingFolderGone',
  'terrain.unknownMaterial': 'terrain.unknownMaterial',
  'terrain.unknownPattern': 'terrain.unknownPattern',
  'terrain.unknownTransition': 'terrain.unknownTransition',
  'terrain.unknownObjectType': 'objects.unknownObjectType',
};

/**
 * What the game's stages after the shape stage, and the format's warnings, find in `map` against the
 * content `names`, as findings. `terrainOf` gives a scope's terrain in the format's form, a pass over
 * its lanes that a holder of the map keeps until the terrain changes.
 */
export function gameStageFindings(
  map: MapContent,
  names: MapContentNames,
  terrainOf: (scope: MapScopeModel) => DecodedTerrain,
): Finding[] {
  const documents: MapDocuments = {
    meta: map.meta,
    main: { ...map.main, terrain: terrainOf(map.main) },
    subMaps: new Map([...map.subMaps].map(([id, scope]) => [id, { ...scope, terrain: terrainOf(scope) }])),
  };
  const { warnings } = mapDocumentWarnings(documents, names);
  return validationFindings(map, mapStageRefusals(documents, null, names), warnings);
}

/**
 * The rows the game's own stages give `map`: every refusal of `refusals`, which blocks play and is
 * told in the game's words, and every warning, a row of the editor's check named after it. Each leads
 * to the control that edits the value it names, a refusal's empty field to the field's line.
 */
function validationFindings(
  map: MapContent,
  refusals: readonly StageRefusals[],
  warnings: readonly MapWarning[],
): Finding[] {
  const findings: Finding[] = [];
  for (const { refusals: reasons } of refusals) {
    for (const refusal of reasons) {
      const at = locate(map, refusal);
      findings.push({
        ...placed(map, at, refusal.reason === 'references.emptyField'),
        check: refusal.reason,
        message: { key: refusal.reason, params: refusal.params },
        stage: at.stage,
      });
    }
  }
  for (const warning of warnings) {
    findings.push({
      ...placed(map, locate(map, warning), false),
      check: WARNING_CHECKS[warning.warning],
      message: warningMessage(warning),
    });
  }
  return findings;
}

function placed(map: MapContent, at: Located, fills: boolean): Pick<Finding, 'subject' | 'fix' | 'node'> {
  return {
    subject: at.subject,
    fix: at.to === null ? null : fixAt(map, at.to, fills),
    ...(at.node === undefined ? {} : { node: at.node }),
  };
}

/** A warning's sentence: equal ones fold into one row, which a parameter tells apart only where the
 *  row says it. */
function warningMessage(warning: MapWarning): CatalogueText {
  const text = (key: string, params: CatalogueText['params'] = {}): CatalogueText => ({
    key: `check.problems.${key}`,
    params,
  });
  switch (warning.warning) {
    case 'script.rawLine':
      return text(warning.path.includes('conditions') ? 'rules.rawCondition' : 'rules.rawAction');
    case 'script.unlistedSeat':
      return text('players.unlistedSeat', { seat: warning.params.seat });
    case 'terrain.unknownMaterial':
    case 'terrain.unknownPattern':
    case 'terrain.unknownTransition':
    case 'terrain.unknownObjectType':
      return text(WARNING_CHECKS[warning.warning], { name: warning.params.name });
    case 'script.wildSeatUnread':
    case 'script.placeOffMap':
    case 'script.repeatWithoutTime':
    case 'script.animalsReadBuildings':
    case 'strings.missingMainLanguage':
    case 'meta.missingMainLanguage':
    case 'meta.unreferencedAsset':
    case 'meta.staleIntendedMark':
    case 'meta.danglingEndingFolder':
      return text(WARNING_CHECKS[warning.warning]);
  }
}
