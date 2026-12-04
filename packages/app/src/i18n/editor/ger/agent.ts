import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'KI',
  on: 'Verbindung zum KI-Agenten: an',
  off: 'Verbindung zum KI-Agenten: aus',
  failed: 'Verbindung zum KI-Agenten: nicht gestartet',
  title: 'Verbindung zum KI-Agenten',
  allows:
    'Ein KI-Agent auf diesem Computer kann die im Editor geöffnete Karte lesen und ändern. Jede seiner Änderungen ist ein gewöhnlicher Schritt, den du rückgängig machen kannst.',
  offHint: 'Schalte sie ein, um einen Agenten wie Claude Code, Codex CLI oder Cursor zu verbinden.',
  address: 'Adresse für den Agenten',
  moved:
    'Port {port} war belegt, deshalb hat sich die Adresse geändert. Bereits eingerichtete Clients brauchen die neue Adresse.',
  portsTaken:
    'Die Verbindung konnte nicht gestartet werden: Port {port} und die folgenden sind von anderen Programmen belegt. Schließe eines davon und schalte die Verbindung erneut ein.',
  notStarted:
    'Die Verbindung konnte nicht gestartet werden. Schalte sie erneut ein oder starte das Spiel neu.',
  claudeCode: 'Claude Code: im Terminal ausführen.',
  codex: 'Codex CLI: in ~/.codex/config.toml eintragen.',
  cursor: 'Cursor: diesen Eintrag in ~/.cursor/mcp.json ergänzen.',
  claudeDesktop:
    'Claude Desktop: Speichere die Erweiterung, öffne die Datei dann per Doppelklick oder ziehe sie in das Fenster von Claude Desktop und bestätige die Installation.',
  saveExtension: 'Erweiterung für Claude Desktop speichern',
  extensionSaved: '{name} gespeichert.',
  extensionFailed: 'Die Erweiterung konnte nicht gespeichert werden.',
  copy: 'Kopieren',
  copied: 'Kopiert',
  copyFailed: 'Kopieren fehlgeschlagen. Markiere den Text und kopiere ihn selbst.',
  web: 'Die Verbindung zum KI-Agenten gibt es nur in der Desktop-Version des Spiels. Installiere sie, um KI zu nutzen.',
  download: 'Desktop-Version herunterladen',
  activity: {
    working: 'Der Agent arbeitet …',
    log: 'Aufrufe des Agenten',
    outcomes: {
      applied: 'übernommen',
      unchanged: 'keine Änderung',
      refused: 'abgelehnt',
      failed: 'fehlgeschlagen',
    },
    changed: {
      one: 'Der Agent hat die Karte in {count} Schritt geändert.',
      few: 'Der Agent hat die Karte in {count} Schritten geändert.',
      many: 'Der Agent hat die Karte in {count} Schritten geändert.',
    },
    rollBack: 'Zurück zum Stand vor dem Chat',
    rollback: {
      title: 'Zurück zum Stand vor dem Chat?',
      undoes: {
        one: '{count} Schritt seit dem Arbeitsbeginn des Agenten wird rückgängig gemacht.',
        few: '{count} Schritte seit dem Arbeitsbeginn des Agenten werden rückgängig gemacht.',
        many: '{count} Schritte seit dem Arbeitsbeginn des Agenten werden rückgängig gemacht.',
      },
      yours: {
        one: 'Davon stammt {count} von dir: Der Verlauf ist eine einzige Linie, deine Schritte dazwischen bleiben daher nicht erhalten.',
        few: 'Davon stammen {count} von dir: Der Verlauf ist eine einzige Linie, deine Schritte dazwischen bleiben daher nicht erhalten.',
        many: 'Davon stammen {count} von dir: Der Verlauf ist eine einzige Linie, deine Schritte dazwischen bleiben daher nicht erhalten.',
      },
      chat: 'Der Chat beginnt mit der ersten Änderung des Agenten nach dem Einschalten der Verbindung, dem Öffnen der Karte oder der letzten Rückkehr.',
      restoreHint:
        'Solange du nichts Neues änderst, holt „Wiederherstellen“ in der Meldung die Schritte zurück.',
      cancel: 'Abbrechen',
      confirm: 'Schritte zurücknehmen',
      done: {
        one: '{count} Schritt rückgängig gemacht: Die Karte ist wie vor dem Chat.',
        few: '{count} Schritte rückgängig gemacht: Die Karte ist wie vor dem Chat.',
        many: '{count} Schritte rückgängig gemacht: Die Karte ist wie vor dem Chat.',
      },
      restore: 'Wiederherstellen',
      restored: {
        one: '{count} Schritt wiederhergestellt.',
        few: '{count} Schritte wiederhergestellt.',
        many: '{count} Schritte wiederhergestellt.',
      },
      restoreGone:
        'Die Schritte lassen sich nicht mehr wiederherstellen: Die Karte hat sich seitdem geändert.',
    },
  },
} as const satisfies EditorMessages['agent'];
