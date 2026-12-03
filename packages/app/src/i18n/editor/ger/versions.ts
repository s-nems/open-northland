import type { EditorMessages } from '../eng/index.js';

export const versions = {
  open: 'Versionen…',
  openTip: 'Aufbewahrte Kopien der ganzen Karte, zu denen du zurückkehren kannst',
  title: 'Versionen',
  close: 'Zurück zur Karte',
  current: {
    named: 'Jetzt: {version}, Revision {revision}',
    none: 'Jetzt: noch keine Version, Revision {revision}',
  },
  changed: '{label} + Änderungen',
  name: {
    label: 'Name der Version',
    action: 'Version benennen',
    tip: 'Speichert die Karte und bewahrt sie als Version unter diesem Namen auf',
    empty: 'Gib einen Namen für die Version ein.',
    long: {
      one: 'Ein Versionsname hat höchstens {count} Zeichen.',
      few: 'Ein Versionsname hat höchstens {count} Zeichen.',
      many: 'Ein Versionsname hat höchstens {count} Zeichen.',
    },
  },
  named: 'Benannte Versionen',
  auto: {
    heading: 'Automatische Versionen ({count})',
    about:
      'Der Editor bewahrt die Karte von selbst zu Beginn jeder Bearbeitung auf und vor einer Wiederherstellung, einem Import oder einer Formataktualisierung. Er behält die letzten {count}.',
  },
  reason: {
    session: 'Beginn der Bearbeitung',
    beforeRestore: 'Vor der Wiederherstellung',
    beforeImport: 'Vor dem Import',
    beforeMigration: 'Vor der Formataktualisierung',
  },
  kind: { manual: 'benannt', auto: 'automatisch' },
  revision: 'Revision {revision}',
  release: 'Spiel {release}',
  format: 'Kartenformat {format}',
  kib: '{size} KiB',
  mib: '{size} MiB',
  autoCalled: '{reason}, {date}',
  action: {
    restore: 'Wiederherstellen',
    openAsMap: 'Als eigene Karte öffnen',
    download: 'Herunterladen',
    remove: 'Löschen',
  },
  newerTip:
    'Mit einer neueren Version des Spiels erstellt (Kartenformat {format}). Aktualisiere das Spiel, um sie wiederherzustellen oder zu öffnen.',
  restore: {
    title: '„{version}“ wiederherstellen?',
    body: 'Die Karte kehrt zu dieser Version zurück. Ihr jetziger Stand wird vorher als automatische Version aufbewahrt, sodass du zu ihm zurückkehren kannst.',
    unsaved: 'Ungespeicherte Änderungen werden vorher gespeichert.',
    confirm: 'Wiederherstellen',
    cancel: 'Abbrechen',
    failed: 'Die Version wurde nicht wiederhergestellt.',
  },
  remove: {
    title: '„{version}“ löschen?',
    trash: 'Die Version kommt in den Papierkorb des Systems.',
    permanent: 'Die Version wird endgültig gelöscht. Das lässt sich nicht rückgängig machen.',
    confirm: 'Löschen',
    cancel: 'Abbrechen',
  },
  toast: {
    named: 'Version „{version}“ aufbewahrt.',
    removed: 'Version „{version}“ gelöscht.',
    trashed: 'Version „{version}“ in den Papierkorb verschoben.',
    removeFailed: 'Die Version konnte nicht gelöscht werden.',
  },
  failure: {
    notSaved: 'Die Karte wurde nicht gespeichert, daher wurde keine Version benannt.',
    notKept:
      'Die Karte wurde mit diesem Versionsnamen gespeichert, aber ihre Kopie konnte nicht aufbewahrt werden.',
    full: 'Es ist nicht genug Platz.',
    missing: 'Diese Version gibt es nicht mehr. Vielleicht wurde sie in einem anderen Fenster gelöscht.',
    removed: 'Die Karte ist nicht mehr in „Meine Karten“ oder liegt im Papierkorb.',
    changed: 'Die Karte wurde inzwischen in einem anderen Fenster gespeichert.',
    newer:
      'Sie wurde mit einer neueren Version des Spiels erstellt (Kartenformat {format}), die diese Version nicht lesen kann.',
    beforeNotKept: 'Der jetzige Stand der Karte konnte vorher nicht als Version aufbewahrt werden.',
    failed: 'Die Karte konnte nicht geschrieben werden.',
    noDataPack:
      'Diese Version des Spiels kennt ihr Datenpaket nicht und kann daher keine Version als Karte öffnen.',
    notOpened: 'Die Version wurde nicht als Karte geöffnet.',
  },
  total: 'Die Versionen dieser Karte belegen zusammen {size}.',
  empty:
    'Eine Version ist eine aufbewahrte Kopie der ganzen Karte, zu der du zurückkehren kannst. Die Karte, an der du arbeitest, speichert weiter wie gewohnt.',
  noNamed: 'Noch keine benannten Versionen.',
  unavailable: 'Die Versionen konnten nicht gelesen werden.',
} as const satisfies EditorMessages['versions'];
