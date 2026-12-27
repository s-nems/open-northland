import { parseArgs } from 'node:util';
import { COMMANDS, type Command, OPTIONS } from './commands.js';
import type { Desk } from './desk.js';
import { recordChange } from './operator-log.js';

/** The longest reason or operator name worth keeping. */
const MAX_NOTE = 500;

/** Runs one operator command and returns what to print. It throws an error with a message for the operator
 *  when nothing was done. `operator` signs the changes unless `--by` names somebody. */
export async function runCommand(
  desk: Desk,
  argv: readonly string[],
  operator: string,
): Promise<readonly string[]> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    options: { ...OPTIONS, why: { type: 'string' }, by: { type: 'string' } },
    allowPositionals: true,
  });
  const { name, command } = commandOf(positionals);
  const { why = '', by = operator, ...options } = values;
  const args = positionals.slice(name.split(' ').length);
  const [least, most] = command.takes;
  const strange = Object.keys(options).filter(
    (option) => !command.options?.some((known) => known === option),
  );
  if (args.length < least || args.length > most || strange.length > 0) {
    throw new Error(`usage: ${usageOf(name, command)}`);
  }
  const call = { args, options };
  if ('read' in command) return command.read(desk, call);
  const reason = why.trim();
  const { needsReason } = command;
  if (reason === '' && (typeof needsReason === 'function' ? needsReason(call) : needsReason)) {
    throw new Error('say why with --why "<reason>"');
  }
  if (reason.length > MAX_NOTE || by.length > MAX_NOTE) throw new Error('that is too long to keep');
  return desk.database.transaction(() => {
    const { lines, log } = command.change(desk, call);
    const at = desk.ranked.now();
    for (const entry of log)
      recordChange(desk.database, { at, operator: by, action: name, reason, ...entry });
    return lines;
  });
}

function commandOf(words: readonly string[]): { readonly name: string; readonly command: Command } {
  for (const name of [words.slice(0, 2).join(' '), words[0] ?? '']) {
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
    if (command !== undefined) return { name, command };
  }
  throw new Error(`there is no command "${words.slice(0, 2).join(' ')}"; help lists them`);
}

function usageOf(name: string, command: Command): string {
  const reason = 'change' in command && command.needsReason === true ? '--why "<reason>"' : '';
  return [name, command.usage, reason].filter((part) => part !== '').join(' ');
}

/** What the commands are, for `help`. */
export function usage(): readonly string[] {
  return [
    ...Object.entries(COMMANDS).flatMap(([name, command]) => [
      usageOf(name, command),
      `    ${command.about}`,
    ]),
    '',
    'Every change is kept in the log with its reason and who made it: --by <name>, else the user of the system.',
  ];
}
