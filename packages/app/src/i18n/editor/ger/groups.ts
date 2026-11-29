import type { EditorMessages } from '../eng/index.js';

/** `one` für die Zahl 1, `many` für jede andere; Deutsch hat kein `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const groups = {
  intro: {
    title: 'Gruppen',
    text: 'Eine Gruppe besteht aus benannten Leuten, Gebäuden, Fahrzeugen oder Tieren, um die es in den Regeln geht: Eine Regel schickt eine Gruppe weiter, zählt sie oder prüft, ob noch jemand von ihr lebt. Wähle eine Gruppe aus der Liste oder füge eine neue hinzu.',
  },
  sections: {
    people: {
      title: 'Leute',
      none: 'Die Karte hat noch keine Gruppen von Leuten.',
    },
    buildings: {
      title: 'Gebäude',
      none: 'Die Karte hat noch keine Gebäudegruppen.',
    },
    vehicles: {
      title: 'Fahrzeuge',
      none: 'Die Karte hat noch keine Fahrzeuggruppen.',
    },
    animals: { title: 'Tiere', none: 'Die Karte hat noch keine Tiergruppen.' },
  },
  addMenu: {
    people: {
      name: 'Group of people',
      hint: 'Rules send them on, count them or check that they live.',
    },
    buildings: {
      name: 'Group of buildings',
      hint: 'Rules count them, add goods to them or check that they stand.',
    },
    vehicles: {
      name: 'Group of vehicles',
      hint: 'Rules send them on or check that they are there.',
    },
    animals: {
      name: 'Group of animals',
      hint: 'Rules count them or check that they live.',
    },
  },
  name: 'Name der Gruppe',
  unnamed: 'Gruppe ohne Namen',
  emptyAtStart: 'zu Beginn leer, Regeln füllen sie',
  empty: 'zu Beginn leer',
  about: 'Den Namen sieht nur der Autor: So nennen die Sätze der Regeln diese Gruppe.',
  leads: {
    people:
      'Zur Gruppe gehören die auf der Karte gesetzten Leute, die du hier auswählst, und die, die eine Regel mit dem Feld „Gruppe“ erschafft. Eine Regel schickt sie weiter, zählt sie oder prüft, ob sie leben.',
    buildings:
      'Zur Gruppe gehören die auf der Karte gesetzten Gebäude, die du hier auswählst, und die, die eine Regel mit dem Feld „Gruppe“ baut. Eine Regel zählt sie, legt ihnen Waren hinein oder prüft, ob sie stehen.',
    vehicles:
      'Zur Gruppe gehören die auf der Karte gesetzten Fahrzeuge, die du hier auswählst, und die, die eine Regel mit dem Feld „Gruppe“ erschafft. Eine Regel schickt sie weiter oder prüft, ob es sie gibt.',
    animals:
      'Zur Gruppe gehören die auf der Karte gesetzten Tiere, die du hier auswählst, und die, die eine Regel mit dem Feld „Gruppe“ erschafft. Eine Regel zählt sie oder prüft, ob sie leben.',
  },
  members: {
    people: counted('Auf der Karte: {count} Person.', 'Auf der Karte: {count} Personen.'),
    buildings: counted('Auf der Karte: {count} Gebäude.', 'Auf der Karte: {count} Gebäude.'),
    vehicles: counted('Auf der Karte: {count} Fahrzeug.', 'Auf der Karte: {count} Fahrzeuge.'),
    animals: counted('Auf der Karte: {count} Tier.', 'Auf der Karte: {count} Tiere.'),
  },
  nobody: {
    people: 'Auf der Karte gehört niemand zu dieser Gruppe.',
    buildings: 'Auf der Karte gehört nichts zu dieser Gruppe.',
    vehicles: 'Auf der Karte gehört nichts zu dieser Gruppe.',
    animals: 'Auf der Karte gehört nichts zu dieser Gruppe.',
  },
  filled: 'Regeln füllen sie.',
  pickNote: {
    people:
      'Klicke auf der Karte die an, die zur Gruppe gehören sollen; ein Klick auf jemanden aus der Gruppe nimmt ihn heraus. Esc beendet.',
    buildings:
      'Klicke auf der Karte an, was zur Gruppe gehören soll; ein Klick auf etwas aus der Gruppe nimmt es heraus. Esc beendet.',
    vehicles:
      'Klicke auf der Karte an, was zur Gruppe gehören soll; ein Klick auf etwas aus der Gruppe nimmt es heraus. Esc beendet.',
    animals:
      'Klicke auf der Karte an, was zur Gruppe gehören soll; ein Klick auf etwas aus der Gruppe nimmt es heraus. Esc beendet.',
  },
  emptyGroup: 'Alle aus der Gruppe nehmen',
  emptied: 'Gruppe {group} hat niemanden mehr auf der Karte.',
  sharedNumber: 'Nr. {number} trägt auch Gruppe {other}: Das Spiel kann sie nicht unterscheiden.',
  usedBy: 'Von Regeln verwendet',
  unused: 'Keine Regel verwendet diese Gruppe.',
  computer: 'Auch ein Computerplan verwendet sie: {seats}.',
  deleting: {
    title: 'Gruppe {name} löschen?',
    confirm: 'Gruppe löschen',
    deleted: 'Gruppe {name} gelöscht.',
    lines: counted('In {count} Zeile der Regeln verwendet.', 'In {count} Zeilen der Regeln verwendet.'),
    members: counted(
      '{count} Mitglied auf der Karte bleibt ohne Gruppe.',
      '{count} Mitglieder auf der Karte bleiben ohne Gruppe.',
    ),
    views: counted(
      '{count} map view in the briefings shows this group: it goes with it.',
      '{count} map views in the briefings show this group: they go with it.',
    ),
    computer: 'Der Computerplan ({seats}) verliert diese Gruppe.',
  },
} as const satisfies EditorMessages['rules']['groups'];
