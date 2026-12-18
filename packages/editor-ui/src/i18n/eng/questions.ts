import { plural } from '../plural.js';

/** The "Choices" part of the Actions tab of the Rules stage: its list and a question's form. */
export const questions = {
  part: 'Choices',
  none: 'The map has no choices yet.',
  add: {
    name: 'Choice',
    hint: 'A question a rule puts to a player in a window; the option they pick fires the rules waiting for it.',
  },
  name: 'Choice name',
  lead: 'A choice is a question the map puts to a player: a rule asks it, the game opens a window with its title, text and options, and the window waits until the player picks one. Each option fires the rules that wait for it.',
  about:
    'Only the author sees the name; without one the editor shows the title. The game knows this choice as no. {slot}.',
  title: 'Title ({language})',
  titleNote: 'The heading of the window. Translations are added in the Texts and files stage.',
  titleKept: 'A choice always has a title: an emptied one keeps the words it had.',
  text: 'Text ({language})',
  textNote:
    'The longer text under the title, such as what a character says. It may stay empty. Enter starts a new line; **words** read bold and *words* in italics.',
  textNone: 'none',
  picture: 'Speaker picture',
  pictureNote: 'Shows beside the words of the choice, such as the portrait of the character who speaks.',
  answers: 'Options',
  answersNote:
    'The player picks one of {min} to {max} options. A rule waits for an option by its number, so removing one moves the later ones up and the rules follow them.',
  answer: 'Option {number} ({language})',
  answerKept: 'An option always has words: emptied ones keep the words they had.',
  answerIcon: 'Picture of option {number}',
  noIcon: 'No picture',
  removeAnswer: 'Remove option {number}',
  addAnswer: 'Add option',
  answerProposed: 'Option {number}',
  answersFull: 'A choice offers at most {count} options.',
  answersFew: 'A choice offers at least {count} options.',
  answerDeleting: {
    title: 'Remove option {number}?',
    confirm: 'Remove the option',
    deleted: 'Removed option {number}.',
    lines: plural('{count} line of the rules waits for it.', '{count} lines of the rules wait for it.'),
  },
  computer: 'A computer player picks',
  computerNote:
    'A computer player picks this option as soon as a rule asks it. Without one the choice stays open for a computer player.',
  computerNone: 'nothing (the choice stays open)',
  computerAnswer: 'option {number}: {text}',
  usedBy: 'Rules that use it',
  roles: {
    asks: 'Ask it',
    closes: 'Close it',
    answered: 'Wait for a pick',
  },
  unasked: 'No rule asks this choice, so no player ever sees it.',
  addAsking: 'Add a rule that asks it',
  askingRuleName: 'Ask {name}',
  unanswered: 'No rule waits for option {number}, so picking it changes nothing.',
  addAnswered: 'Add a rule that waits for option {number}',
  answeredRuleName: 'After option {number} of {name}',
  proposed: 'Choice {number}',
  full: 'The map already has {count} choices, as many as it takes.',
  detail: 'no. {slot} · {answers}',
  answerCount: plural('{count} option', '{count} options'),
  deleting: {
    title: 'Delete choice {name}?',
    confirm: 'Delete the choice',
    deleted: 'Deleted choice {name}.',
    lines: plural('{count} line of the rules uses it.', '{count} lines of the rules use it.'),
  },
} as const;
