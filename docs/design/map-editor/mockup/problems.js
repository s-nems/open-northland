// The problem list of the open map and the state mark of each stage tab.
// Levels: "blocking" (the game would refuse the map, so an export is a draft), "warning", and "todo"
// (a step a fresh map has not reached yet: shown grey, never red).

import { playerText, plural } from './data.js';
import { orderOf, project, seatClosed } from './state.js';
import { ruleWarnings } from './rules-model.js';

export const MIN_PLAYERS = 2;

// A stage adds its own findings through a provider: () => problem rows. A row is
// { key, level, stage, text, action, focus?, place?, stopsPlay?, same? }. `focus` is handed to that
// stage's `focus()` so the row lands on the exact control; `stopsPlay` marks what the game refuses.
const providers = [];
export const registerProblems = (provider) => providers.push(provider);

export function collectProblems() {
  const problems = project.problems.map((problem) => ({ ...problem }));
  if (project.players.length < MIN_PLAYERS) {
    problems.push({ key: 'todo-players', level: 'todo', stage: 'players', text: 'Dodaj co najmniej dwóch graczy i ich miejsca startu.', action: 'Otwórz etap Gracze', focus: { control: 'count' }, stopsPlay: true });
  }
  for (const player of project.players) {
    // A closed seat is not in the match, so it needs no start.
    if (player.start !== null || seatClosed(player.n)) continue;
    const text = `${playerText(player)[0].toUpperCase()}${playerText(player).slice(1)} nie ma miejsca startu.`;
    problems.push({ key: `start-${player.n}`, level: project.demo === null ? 'todo' : 'blocking', stage: 'players', text, action: `Postaw start gracza ${player.n}`, focus: { player: player.n, control: 'start' }, stopsPlay: true });
  }
  if (project.demo === null && project.kind === 'scenario' && project.rules.length === 0) {
    problems.push({ key: 'todo-rules', level: 'todo', stage: 'rules', text: 'Scenariusz nie ma jeszcze reguł ani odprawy.', action: 'Zacznij od gotowych reguł', focus: 'recipes' });
  }
  for (const provider of providers) problems.push(...provider());
  const usedRules = project.rules.filter((rule) => rule.used);
  if (project.ending.mode === 'own' && project.rules.length > 0 && !usedRules.some((rule) => rule.acts.some((line) => line.e === 'R12'))) {
    problems.push({ key: 'no-win', level: 'warning', stage: 'rules', text: 'Żadna reguła nie daje nikomu wygranej. Gra wczyta mapę, ale nikt jej nie wygra.', action: 'Ustaw, jak kończy się gra', focus: 'ending' });
  }
  for (const rule of usedRules) {
    const warnings = ruleWarnings(rule);
    if (warnings.length === 0) continue;
    const more = warnings.length > 1 ? ` (i jeszcze ${warnings.length - 1} ${plural(warnings.length - 1, 'uwaga', 'uwagi', 'uwag')})` : '';
    problems.push({ key: `rule-${rule.id}`, level: 'warning', stage: 'rules', text: `Reguła #${orderOf(rule)} „${rule.name}”: ${warnings[0].text}${more}`, action: 'Otwórz regułę', ruleId: rule.id, focus: { rule: rule.id, field: warnings[0].focus }, same: `${rule.name}|${warnings[0].text}`, sameText: `„${rule.name}”: ${warnings[0].text}` });
  }
  for (const problem of problems) problem.intended = problem.level === 'warning' && project.intended.has(problem.key);
  return problems;
}

// What stops "Zagraj": only what the game itself refuses, never a missing description.
export const playStoppers = (problems = collectProblems()) => problems.filter((problem) => problem.level === 'blocking' || problem.stopsPlay === true);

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
  const started = project.demo !== null || project.started.has(stageId) || (stageId === 'rules' && project.rules.length > 0) || (stageId === 'players' && project.players.length > 0);
  return { state: started ? 'started' : 'empty', count: 0 };
}
