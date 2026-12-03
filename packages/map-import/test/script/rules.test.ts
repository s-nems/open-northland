import { lowerScript, type ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { CONVERSION_VIEW } from '../support/maps.js';
import { liftIni } from '../support/script.js';

/** One rule labelled `label` of `lines`, each a line as a map writes it. */
const section = (label: string, ...lines: string[]): string =>
  `[MissionData]\ndebuginfo "${label}"\ndescription -1\n${lines.join('\n')}\n`;

const folderShape = (document: ScriptDocument) =>
  document.folders.map((folder) => [folder.id, folder.label, folder.rules.map((rule) => rule.id)]);

/** The rules the game runs of `document`, which folders leave as they are. */
const missions = (document: ScriptDocument) => lowerScript(document, CONVERSION_VIEW.joins).script.missions;

describe('liftRules folders', () => {
  it('starts a folder at each separator, keeping it as the first rule, so every rule keeps its index', () => {
    const { document } = liftIni(
      section('start', 'goal "TimeGone" 5', 'result "ActivateMission" 4') +
        section('-----------------------------') +
        section('wave', 'goal "TimeGone" 9', 'result "ActivateMission" 0') +
        section('---  Attack  ---') +
        section('attack', 'goal "TimeGone" 2'),
    );
    expect(folderShape(document)).toEqual([
      ['f1', undefined, ['r0']],
      ['f2', undefined, ['r1', 'r2']],
      ['f3', 'Attack', ['r3', 'r4']],
    ]);
    const oneFolder = {
      ...document,
      folders: [{ id: 'f1' as const, rules: document.folders.flatMap((f) => f.rules) }],
    };
    expect(missions(document)).toEqual(missions(oneFolder));
  });

  it('reads a divider by the lines its author wrote, not the never a never-holding rule gets', () => {
    const { document } = liftIni(
      section('first') +
        `[MissionData]\ndebuginfo "--- Never ---"\ndescription -1\nsuccessfullif 7\n` +
        section('-----', 'goal "False"'),
    );
    expect(folderShape(document)).toEqual([
      ['f1', undefined, ['r0']],
      ['f2', 'Never', ['r1', 'r2']],
    ]);
  });

  it('leaves in its folder a dashed rule that is no divider', () => {
    const { document } = liftIni(
      section('first') +
        // Named by a line, so another rule switches it on.
        section('-----') +
        section('---', 'goal "TimeGone" 1') +
        section('--') +
        `[MissionData]\ndebuginfo "-----"\ndescription 0\n` +
        `[MissionData]\ndebuginfo "-----"\ndescription -1\nactive 1\n` +
        `[MissionData]\ndebuginfo "-----"\ndescription -1\nvisible 1\n` +
        section('-----x') +
        section('last', 'result "ActivateMission" 1'),
    );
    expect(folderShape(document)).toEqual([
      ['f1', undefined, ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8']],
    ]);
  });

  it('starts no empty folder before a separator that opens the script', () => {
    const { document } = liftIni(section('--- Intro ---') + section('rule', 'goal "TimeGone" 1'));
    expect(folderShape(document)).toEqual([['f1', 'Intro', ['r0', 'r1']]]);
  });
});

describe('liftRules repeat', () => {
  const kinds = (document: ScriptDocument) =>
    document.folders[0]?.rules.map((rule) => [
      rule.repeat === true,
      rule.actions.map((line) => ('rule' in line ? `${line.kind} ${line.rule}` : line.kind)),
    ]);

  it('stores a self switch-on no later action undoes as repeat, which lowers it to the last action', () => {
    const { document, report } = liftIni(
      section('first', 'result "ActivateMission" 0', 'result "ActivateMission" 1') +
        section('again', 'result "ActivateMission" 1', 'result "DisableAll"', 'result "ActivateMission" 1'),
    );
    expect(kinds(document)).toEqual([
      [true, ['switchOnRule r1']],
      [true, ['switchOnRule r1', 'switchOffAllRules']],
    ]);
    expect(report.changed).toEqual({ repeat: 2 });
    expect(missions(document)[0]?.results).toEqual([
      { opcode: 'ActivateMission', missionIndex: 1 },
      { opcode: 'ActivateMission', missionIndex: 0 },
    ]);
  });

  it('keeps a self switch-on a later switch-off of the rule undoes', () => {
    const { document, report } = liftIni(
      section('off', 'result "ActivateMission" 0', 'result "DeactivateMission" 0') +
        section('all off', 'result "ActivateMission" 1', 'result "DisableAll"'),
    );
    expect(kinds(document)).toEqual([
      [false, ['switchOnRule r0', 'switchOffRule r0']],
      [false, ['switchOnRule r1', 'switchOffAllRules']],
    ]);
    expect(report.changed).toEqual({});
  });
});
