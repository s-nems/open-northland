import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const questions = {
  part: 'Entscheidungen',
  none: 'Die Karte hat noch keine Entscheidungen.',
  add: {
    name: 'Entscheidung',
    hint: 'Eine Frage, die eine Regel einem Spieler in einem Fenster stellt; die gewählte Option löst die Regeln aus, die auf sie warten.',
  },
  name: 'Name der Entscheidung',
  lead: 'Eine Entscheidung ist eine Frage, die die Karte einem Spieler stellt: Eine Regel legt sie vor, das Spiel öffnet ein Fenster mit Titel, Text und Optionen, und das Fenster wartet, bis der Spieler eine wählt. Jede Option löst die Regeln aus, die auf sie warten.',
  about:
    'Den Namen sieht nur der Autor; ohne ihn zeigt der Editor den Titel. Das Spiel kennt diese Entscheidung als Nr. {slot}.',
  title: 'Titel ({language})',
  titleNote:
    'Die Überschrift des Fensters. Übersetzungen fügst du im Arbeitsschritt „Texte und Dateien“ hinzu.',
  titleKept: 'Eine Entscheidung hat immer einen Titel: Leerst du ihn, bleibt der bisherige Text.',
  text: 'Text ({language})',
  textNote:
    'Der längere Text unter dem Titel, etwa was eine Figur sagt. Er darf leer bleiben. Enter beginnt eine neue Zeile; **Wörter** erscheinen fett und *Wörter* kursiv.',
  textNone: 'keiner',
  picture: 'Bild des Gesprächspartners',
  pictureNote: 'Steht neben dem Text der Entscheidung, etwa das Porträt der Figur, die spricht.',
  answers: 'Optionen',
  answersNote:
    'Der Spieler wählt eine von {min} bis {max} Optionen. Eine Regel wartet auf eine Option über ihre Nummer: Entfernst du eine, rücken die späteren auf, und die Regeln folgen ihnen.',
  answer: 'Option {number} ({language})',
  answerKept: 'Eine Option hat immer einen Text: Leerst du ihn, bleibt der bisherige.',
  answerIcon: 'Bild der Option {number}',
  noIcon: 'Kein Bild',
  removeAnswer: 'Option {number} entfernen',
  addAnswer: 'Option hinzufügen',
  answerProposed: 'Option {number}',
  answersFull: 'Eine Entscheidung hat höchstens {count} Optionen.',
  answersFew: 'Eine Entscheidung hat mindestens {count} Optionen.',
  answerDeleting: {
    title: 'Option {number} entfernen?',
    confirm: 'Option entfernen',
    deleted: 'Option {number} entfernt.',
    lines: plural('{count} Zeile der Regeln wartet auf sie.', '{count} Zeilen der Regeln warten auf sie.'),
  },
  computer: 'Ein Computerspieler wählt',
  computerNote:
    'Ein Computerspieler wählt diese Option, sobald eine Regel ihm die Entscheidung vorlegt. Ohne sie bleibt die Entscheidung für ihn offen.',
  computerNone: 'nichts (die Entscheidung bleibt offen)',
  computerAnswer: 'Option {number}: {text}',
  usedBy: 'Von Regeln verwendet',
  roles: {
    asks: 'Legen sie vor',
    closes: 'Schließen sie',
    answered: 'Warten auf eine Wahl',
  },
  unasked: 'Keine Regel legt diese Entscheidung vor, daher sieht sie nie ein Spieler.',
  addAsking: 'Regel hinzufügen, die sie vorlegt',
  askingRuleName: 'Entscheidung {name} vorlegen',
  unanswered: 'Keine Regel wartet auf Option {number}, also ändert ihre Wahl nichts.',
  addAnswered: 'Regel hinzufügen, die auf Option {number} wartet',
  answeredRuleName: 'Nach Option {number} der Entscheidung {name}',
  proposed: 'Entscheidung {number}',
  full: 'Die Karte hat bereits so viele Entscheidungen, wie sie haben kann: {count}.',
  detail: 'Nr. {slot} · {answers}',
  answerCount: plural('{count} Option', '{count} Optionen'),
  deleting: {
    title: 'Entscheidung {name} löschen?',
    confirm: 'Entscheidung löschen',
    deleted: 'Entscheidung {name} gelöscht.',
    lines: plural('In {count} Zeile der Regeln verwendet.', 'In {count} Zeilen der Regeln verwendet.'),
  },
} as const satisfies EditorMessages['rules']['questions'];
