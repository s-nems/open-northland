import type { EditorMessages } from '../eng/index.js';

export const versions = {
  open: 'Versionen',
  openTip: 'Aufbewahrte Kopien der ganzen Karte, zu denen du zurückkehren kannst',
  chipTip:
    'Jetzt: {version}. Versionen sind aufbewahrte Kopien der ganzen Karte, zu denen du zurückkehren kannst',
  title: 'Versionen',
  close: 'Zurück zur Karte',
  current: {
    named: 'Jetzt: {version}',
    none: 'Jetzt: noch keine benannte Version',
  },
  changed: '{label} + Änderungen',
  name: {
    label: 'Name der Version',
    action: 'Version speichern',
    tip: 'Speichert die Karte und bewahrt sie als Version unter diesem Namen auf',
    empty: 'Gib einen Namen für die Version ein.',
    notLine: 'Ein Versionsname ist eine Zeile einfacher Text.',
    long: {
      one: 'Ein Versionsname hat höchstens {count} Zeichen.',
      few: 'Ein Versionsname hat höchstens {count} Zeichen.',
      many: 'Ein Versionsname hat höchstens {count} Zeichen.',
    },
  },
  description: {
    label: 'Beschreibung (optional)',
    placeholder: 'Zum Beispiel, was sich in dieser Version geändert hat',
    long: {
      one: 'Eine Versionsbeschreibung hat höchstens {count} Zeichen.',
      few: 'Eine Versionsbeschreibung hat höchstens {count} Zeichen.',
      many: 'Eine Versionsbeschreibung hat höchstens {count} Zeichen.',
    },
    more: 'Ganze Beschreibung zeigen',
    less: 'Weniger zeigen',
  },
  named: 'Benannte Versionen',
  auto: {
    heading: 'Automatische Versionen ({count})',
    about:
      'Der Editor bewahrt die Karte von selbst zu Beginn jeder Bearbeitung auf und vor einer Wiederherstellung, einem Import oder einer Formataktualisierung. Er behält bis zu {count} der letzten.',
  },
  reason: {
    session: 'Beginn der Bearbeitung',
    beforeRestore: 'Vor der Wiederherstellung',
    beforeImport: 'Vor dem Import',
    beforeMigration: 'Vor der Formataktualisierung',
  },
  now: { same: 'jetzt', changed: 'jetzt, mit Änderungen' },
  basedOn: 'auf Grundlage von {label}',
  revision: 'Revision {revision}',
  release: 'Spiel {release}',
  format: 'Kartenformat {format}',
  kib: '{size} KiB',
  mib: '{size} MiB',
  autoCalled: '{reason}, {date}',
  action: {
    restore: 'Wiederherstellen',
    openAsMap: 'Als eigene Karte öffnen',
    restoreTip: 'Die Karte kehrt zu dieser Version zurück. Ihr jetziger Stand bleibt aufbewahrt.',
    openAsMapTip:
      'Speichert diese Version als neue, eigene Karte in „Meine Karten“. Diese Karte und ihre Versionen bleiben, wie sie sind.',
    download: 'Herunterladen',
    remove: 'Löschen',
  },
  newerTip:
    'Mit einer neueren Version des Spiels erstellt (Kartenformat {format}). Aktualisiere das Spiel, um sie wiederherzustellen oder zu öffnen.',
  restore: {
    title: '„{version}“ wiederherstellen?',
    body: 'Die Karte übernimmt den Inhalt dieser Version. Der Editor bewahrt ihren jetzigen Stand vorher als automatische Version „{before}“ auf, sodass nichts verloren geht.',
    others: 'Die anderen Versionen bleiben in der Liste, und du kannst zu jeder zurückkehren.',
    unsaved: 'Ungespeicherte Änderungen werden vorher gespeichert.',
    confirm: 'Wiederherstellen',
    cancel: 'Abbrechen',
    failed: 'Die Version wurde nicht wiederhergestellt.',
  },
  restored: {
    notice:
      '„{version}“ wiederhergestellt. Der vorherige Stand der Karte ist als automatische Version „{before}“ aufbewahrt.',
    undo: 'Wiederherstellung rückgängig',
    show: 'Versionen zeigen',
  },
  replace: {
    title: 'Version {version} gibt es schon',
    question: 'Durch den aktuellen Stand ersetzen?',
    warning:
      'Wenn du sie schon jemandem geschickt hast, gibt es zwei verschiedene Karten mit demselben Versionsnamen.',
    all: {
      one: 'Das ersetzt {count} Version mit diesem Namen.',
      few: 'Das ersetzt alle {count} Versionen mit diesem Namen.',
      many: 'Das ersetzt alle {count} Versionen mit diesem Namen.',
    },
    confirm: 'Ersetzen',
  },
  remove: {
    title: '„{version}“ löschen?',
    trash: 'Die Version kommt in den Papierkorb des Systems.',
    permanent: 'Die Version wird endgültig gelöscht. Das lässt sich nicht rückgängig machen.',
    confirm: 'Löschen',
  },
  toast: {
    named: 'Version „{version}“ gespeichert.',
    replaced: 'Version „{version}“ durch den aktuellen Stand ersetzt.',
    replacedTrash: 'Version „{version}“ ersetzt. Die alte liegt im Papierkorb des Systems.',
    removed: 'Version „{version}“ gelöscht.',
    trashed: 'Version „{version}“ in den Papierkorb verschoben.',
    removeFailed: 'Die Version konnte nicht gelöscht werden.',
  },
  failure: {
    notSaved: 'Die Karte wurde nicht gespeichert, daher wurde keine Version gespeichert.',
    oldKept:
      'Version „{version}“ gespeichert, aber die alte ließ sich nicht entfernen. Beide stehen in der Liste.',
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
  nameInEditor:
    'Eine neue Version speicherst du im Editor: Öffne die Karte und klicke auf die Versionsschaltfläche neben ihrem Namen.',
  unavailable: 'Die Versionen konnten nicht gelesen werden.',
} as const satisfies EditorMessages['versions'];
