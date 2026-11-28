import type { EditorMessages } from '../eng/index.js';

const counted = (one: string, many: string) => ({ one, few: many, many });

export const subMaps = {
  main: 'Hauptkarte',
  switchTip: 'Diese Karte hat Unterkarten. Hier wählst du, welche du bearbeitest.',
  menu: 'Karten zum Bearbeiten',
  scopeMain: 'Hauptkarte',
  scopeSub: 'Unterkarte „{title}“',
  undone: 'Rückgängig gemacht: {step} ({scope})',
  redone: 'Wiederholt: {step} ({scope})',
  missing: 'Diese Karte hat die Unterkarte nicht, die die Adresse nennt. Die Hauptkarte wurde geöffnet.',
  gone: 'Die Unterkarte „{title}“ gibt es nicht mehr. Die Hauptkarte wurde geöffnet.',
  failed: 'Diese Karte ließ sich nicht öffnen. Du bearbeitest weiter die vorige.',
  ending:
    'Wie das Spiel endet, legt die Hauptkarte fest. Eine Unterkarte gibt das Spiel mit der Aktion „kehre zur Hauptkarte zurück“ an sie zurück.',
  room: 'Eine Unterkarte funktioniert nur im Einzelspiel: Die Raumeinstellungen hat die Hauptkarte.',
  emptyRules: 'Eine Unterkarte beginnt meist mit einer Einleitung und einem Ziel.',
  list: {
    heading: 'Unterkarten',
    note: 'Eine Karte kann andere Karten enthalten, etwa eine Höhle. Eine Regel bringt den Spieler mit der Aktion „wechsle zur Unterkarte“ dorthin. Unterkarten funktionieren nur im Einzelspiel.',
    listLabel: 'Unterkarten',
    size: '{width} x {height} Felder',
    none: 'Diese Karte hat keine Unterkarten.',
    title: 'Name der Unterkarte',
    description: 'Beschreibung der Unterkarte',
    descriptionEmpty:
      'Keine Beschreibung. Das Missionsbuch zeigt sie, wenn die Unterkarte keine Einleitung öffnet.',
    edit: 'Bearbeiten',
    editTip: 'Öffnet diese Unterkarte im Editor',
    shown: 'Du bearbeitest sie gerade',
    remove: 'Löschen',
    removeTip: 'Löscht die Unterkarte „{title}“',
    add: 'Unterkarte hinzufügen',
    full: 'Die Karte hat schon {count} Unterkarten, so viele, wie sie fasst.',
    empty: 'Eine Unterkarte braucht einen Namen.',
    taken: 'Diesen Namen trägt schon Unterkarte {number}.',
  },
  add: {
    title: 'Neue Unterkarte',
    subtitle:
      'Eine eigene Karte in dieser Karte, etwa eine Höhle. Eine Regel bringt den Spieler mit „wechsle zur Unterkarte“ dorthin.',
    name: 'Name der Unterkarte',
    defaultName: 'Unterkarte {number}',
    create: 'Unterkarte hinzufügen',
    done: 'Unterkarte „{title}“ hinzugefügt.',
  },
  remove: {
    title: 'Unterkarte „{title}“ löschen?',
    terrain: 'Ihr Gelände von {width} x {height} Feldern verschwindet mit allem, was darauf steht.',
    lost: 'Ebenso verschwinden: {list}.',
    rules: counted('{count} Regel', '{count} Regeln'),
    pages: counted('{count} Einleitungsseite', '{count} Einleitungsseiten'),
    texts: counted('{count} Text', '{count} Texte'),
    emptied: counted(
      '{count} Regel einer anderen Karte führt dorthin: ihr Feld wird leer und muss ausgefüllt werden.',
      '{count} Regeln anderer Karten führen dorthin: ihr Feld wird leer und muss ausgefüllt werden.',
    ),
    undo: 'Dieser Schritt lässt sich rückgängig machen.',
    confirm: 'Unterkarte löschen',
    cancel: 'Abbrechen',
    done: 'Unterkarte „{title}“ gelöscht.',
  },
  slot: {
    itself: 'Eine Unterkarte kann nicht zu sich selbst führen: das Spiel lehnt eine solche Karte ab.',
    loop: 'Regeln der Karte „{title}“ führen schon hierher zurück: das Spiel lehnt eine solche Schleife ab.',
  },
} as const satisfies EditorMessages['subMaps'];
