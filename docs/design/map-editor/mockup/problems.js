// The problem list of the open map and the state mark of each stage tab.
// Levels: "blocking" (the game would refuse the map, so an export is a draft), "warning", and "todo"
// (a step a fresh map has not reached yet: shown grey, never red).

import { orderOf, project } from './state.js';
import { ruleWarnings } from './rules-model.js';

export const MIN_PLAYERS = 2;

export function collectProblems() {
  const problems = project.problems.map((problem) => ({ ...problem }));
  if (!project.demo) {
    if (project.players.length < MIN_PLAYERS) {
      problems.push({ key: 'todo-players', level: 'todo', stage: 'players', text: 'Dodaj co najmniej dwóch graczy i ich miejsca startu.', action: 'Przejdź do Graczy' });
    }
    if (project.kind === 'scenario' && project.rules.length === 0) {
      problems.push({ key: 'todo-rules', level: 'todo', stage: 'rules', text: 'Scenariusz nie ma jeszcze reguł ani odprawy.', action: 'Zacznij od gotowych reguł', focus: 'recipes' });
    }
    problems.push({ key: 'todo-texts', level: 'todo', stage: 'texts', text: 'Dodaj krótki opis mapy na listę map.', action: 'Przejdź do Tekstów' });
  }
  const usedRules = project.rules.filter((rule) => rule.used);
  if (project.ending.mode === 'own' && !usedRules.some((rule) => rule.acts.some((line) => line.e === 'R12'))) {
    problems.push({ key: 'no-win', level: 'warning', stage: 'rules', text: 'Żadna reguła nie daje nikomu wygranej. Gra wczyta mapę, ale nikt jej nie wygra.', action: 'Ustaw, jak kończy się gra', focus: 'ending' });
  }
  for (const rule of usedRules) {
    const warnings = ruleWarnings(rule);
    if (warnings.length === 0) continue;
    const more = warnings.length > 1 ? ` (i jeszcze ${warnings.length - 1})` : '';
    problems.push({ key: `rule-${rule.id}`, level: 'warning', stage: 'rules', text: `Reguła #${orderOf(rule)} „${rule.name}”: ${warnings[0]}${more}`, action: 'Otwórz regułę', ruleId: rule.id });
  }
  for (const problem of problems) problem.intended = problem.level === 'warning' && project.intended.has(problem.key);
  return problems;
}

export function countProblems(problems = collectProblems()) {
  const open = problems.filter((problem) => !problem.intended);
  return {
    blocking: open.filter((problem) => problem.level === 'blocking').length,
    warnings: open.filter((problem) => problem.level === 'warning').length,
    todo: open.filter((problem) => problem.level === 'todo').length,
  };
}

// A tab shows one of: empty, started, warnings (with a count), blocking (with a count).
export function stageState(stageId, problems) {
  if (stageId === 'check') {
    const total = countProblems(problems);
    if (total.blocking > 0) return { state: 'blocking', count: total.blocking };
    if (total.warnings > 0) return { state: 'warnings', count: total.warnings };
    return { state: total.todo > 0 ? 'empty' : 'started', count: 0 };
  }
  const own = countProblems(problems.filter((problem) => problem.stage === stageId));
  if (own.blocking > 0) return { state: 'blocking', count: own.blocking };
  if (own.warnings > 0) return { state: 'warnings', count: own.warnings };
  const started = project.demo || project.started?.has(stageId) || (stageId === 'rules' && project.rules.length > 0);
  return { state: started ? 'started' : 'empty', count: 0 };
}
