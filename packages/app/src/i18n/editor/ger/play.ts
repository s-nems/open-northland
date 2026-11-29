import type { EditorMessages } from '../eng/index.js';

export const play = {
  label: 'Spielen',
  tip: 'Prüft die Karte, speichert sie nach deiner Bestätigung und beginnt darauf ein gewöhnliches Spiel (F5)',
  refused: {
    title: 'Auf dieser Karte kann man noch nicht spielen',
    count: {
      one: 'Das Spiel lädt diese Karte nicht: {count} Problem.',
      few: 'Das Spiel lädt diese Karte nicht: {count} Probleme.',
      many: 'Das Spiel lädt diese Karte nicht: {count} Probleme.',
    },
    more: {
      one: 'Und noch {count} Problem.',
      few: 'Und noch {count} Probleme.',
      many: 'Und noch {count} Probleme.',
    },
    note: 'Hinweise und eine fehlende Kartenbeschreibung verhindern das Spiel nicht.',
    cancel: 'Abbrechen',
    openCheck: 'Prüfung öffnen',
  },
  returned:
    'Die Karte ist so, wie sie vor dem Spiel gespeichert wurde. Der Verlauf zum Rückgängigmachen beginnt neu.',
  start: {
    title: 'Auf dieser Karte spielen',
    body: 'Der Editor speichert die Karte und öffnet den normalen Spielstart: Du wählst die Spieler und die Spieleinstellungen wie auf jeder Karte. Es ist dasselbe Spiel, ohne Testmodus.',
    copy: 'Diese Kopie kommt als „{name}“ in „Meine Karten“. Die Karte des Spiels bleibt unverändert.',
    human: 'In diesem Szenario spielst du als „{name}“ (Spieler {seat}, in der Lobby Spieler {lobby}).',
    back: 'Zurück: Drücke im Spiel Esc und wähle im Spielmenü „Zurück zum Editor“. Der Editor öffnet sich im selben Arbeitsschritt.',
    cancel: 'Abbrechen',
    confirm: 'Speichern und spielen',
  },
} as const satisfies EditorMessages['shell']['play'];
