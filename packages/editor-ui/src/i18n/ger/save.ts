export const save = {
  label: 'Speicherstand der Karte',
  state: {
    copy: 'Kopie, nicht gespeichert',
    copyChanged: 'Kopie, ungespeicherte Änderungen',
    unsaved: 'Ungespeicherte Änderungen',
    saving: 'Wird gespeichert…',
    savingCopy: 'Kopie wird gespeichert…',
    saved: 'Gespeichert',
    failed: 'Nicht gespeichert',
  },
  tipSavedAt: '{state}. Zuletzt gespeichert: {time}',
  copyChanges: {
    one: 'Kopie: {count} ungespeicherte Änderung',
    few: 'Kopie: {count} ungespeicherte Änderungen',
    many: 'Kopie: {count} ungespeicherte Änderungen',
  },
  tipCopy: 'Von dieser Kopie bleibt bis zum ersten Speichern nichts erhalten (Strg+S).',
  newMap: {
    state: { copy: 'Neue Karte, nicht gespeichert', copyChanged: 'Neue Karte, ungespeicherte Änderungen' },
    changes: {
      one: 'Neue Karte: {count} ungespeicherte Änderung',
      few: 'Neue Karte: {count} ungespeicherte Änderungen',
      many: 'Neue Karte: {count} ungespeicherte Änderungen',
    },
    tip: 'Von dieser Karte bleibt bis zum ersten Speichern nichts erhalten (Strg+S).',
    about:
      'Das ist eine neue Karte. Das erste Speichern legt sie unter „Meine Karten“ ab, danach speichert sie sich selbst.',
    aboutManual: 'Das ist eine neue Karte. Das erste Speichern legt sie unter „Meine Karten“ ab.',
    leave: 'Das ist eine neue Karte, die noch nicht unter „Meine Karten“ liegt.',
  },
  about: {
    copy: 'Das ist eine Kopie einer Karte des Spiels. Beim Speichern kommt sie als neue Karte zu „Meine Karten“, die Karte des Spiels bleibt unverändert.',
    mission: 'Die Kopie ist eine eigene Karte außerhalb der Kampagne.',
    missionWithSubMaps:
      'Die Kopie ist eine eigene Karte außerhalb der Kampagne, mit den Unterkarten dieser Karte.',
    unsaved: 'Die Karte hat Änderungen, die noch nicht in „Meine Karten“ stehen.',
    saving: 'Die Karte wird gespeichert…',
    saved: 'Die Karte ist in „Meine Karten“ gespeichert. Im Spiel findest du sie in der Kartenliste.',
  },
  lastSave: 'Zuletzt gespeichert: {time}.',
  cause: {
    browser: 'Zu wenig Platz im Browser für diese Karte ({needs} MiB).',
    disk: 'Zu wenig Platz auf dem Datenträger für diese Karte ({needs} MiB).',
    changed:
      'Diese Karte wurde inzwischen in einem anderen Fenster gespeichert: In „Meine Karten“ steht jetzt diese Fassung. Damit nichts überschrieben wird, speichert der Editor deine Änderungen nicht darüber.',
    removed:
      'Die gespeicherte Karte wurde inzwischen aus „Meine Karten“ entfernt, zum Beispiel in einem anderen Fenster.',
    binned:
      'Diese Karte wurde inzwischen in den Papierkorb gelegt, zum Beispiel in einem anderen Fenster. „Wiederherstellen und speichern“ holt sie mit deinen Änderungen aus dem Papierkorb.',
    failed: 'Die Karte konnte nicht gespeichert werden.',
    migrationNotKept:
      'Diese Karte ist in einem älteren Format gespeichert. Vor der Umstellung auf das aktuelle ließ sich keine Kopie im alten Format aufbewahren, daher hat der Editor sie nicht überschrieben.',
    tooLarge:
      'Die Karte ist zu groß, als dass das Spiel sie laden könnte: Sie würde {size} MiB belegen, das Spiel lädt höchstens {max} MiB. Verkleinere die Karte oder entferne eine Unterkarte und speichere dann erneut.',
  },
  details: 'Einzelheiten',
  storedIntact: 'Der letzte Speicherstand von {time} ist unversehrt.',
  notStoredYet: 'Diese Karte steht noch nicht in „Meine Karten“.',
  changesKept:
    'Deine Änderungen sind im offenen Editor: Du arbeitest weiter, Rückgängig funktioniert. Sie gehen erst verloren, wenn du den Editor ohne Speichern schließt.',
  unsavedSteps: {
    one: 'Ungespeicherte Änderungen: {count}.',
    few: 'Ungespeicherte Änderungen: {count}.',
    many: 'Ungespeicherte Änderungen: {count}.',
  },
  action: {
    save: 'Speichern',
    saveCopy: 'Kopie speichern',
    saveNew: 'Karte speichern',
    retry: 'Erneut versuchen',
    saveAsNew: 'Als neue Karte speichern',
    openStored: 'Gespeicherte Fassung laden',
    openLibrary: 'Meine Karten öffnen',
    restoreAndSave: 'Wiederherstellen und speichern',
    exportFile: 'In Datei speichern',
  },
  saveKey: 'Strg+S',
  autosave: 'Automatisch speichern',
  autosaveTip:
    'Speichert eine Karte aus „Meine Karten“ kurz nach jeder Änderung. Aus: Die Karte wird nur mit „Speichern“ oder Strg+S gespeichert, und wer mit ungespeicherten Änderungen geht, wird zuerst gefragt.',
  toast: {
    saved: 'Karte gespeichert.',
    savedCopy: 'Karte in „Meine Karten“ als „{name}“ gespeichert. Ab jetzt speichert sie sich selbst.',
    savedCopyManual: 'Karte in „Meine Karten“ als „{name}“ gespeichert.',
    failed:
      'Die Karte konnte nicht gespeichert werden. Der Grund steht unter „Nicht gespeichert“ in der oberen Leiste.',
    sessionVersionLost:
      'Karte gespeichert, aber der Stand vor dieser Bearbeitungssitzung ließ sich nicht als Version aufbewahren.',
  },
  leave: {
    title: 'Die Karte ist nicht gespeichert',
    copy: 'Das ist eine Kopie einer Karte des Spiels, die noch nicht in „Meine Karten“ steht.',
    lose: 'Wenn du ohne Speichern gehst, gehen die ungespeicherten Änderungen verloren.',
    stay: 'Im Editor bleiben',
    discard: 'Ohne Speichern verlassen',
    saveAndLeave: 'Speichern und verlassen',
    saveAsNewAndLeave: 'Als neue Karte speichern und verlassen',
    playing: '„Spielen“ spielt die gespeicherte Karte, darum muss die Karte zuerst gespeichert werden.',
    saveAndPlay: 'Speichern und spielen',
    saveAsNewAndPlay: 'Als neue Karte speichern und spielen',
  },
  openStored: {
    title: 'Gespeicherte Fassung laden?',
    body: 'Der Editor öffnet die Karte so, wie sie in „Meine Karten“ gespeichert ist. Die Änderungen aus diesem Fenster gehen verloren.',
    cancel: 'Abbrechen',
  },
  noDataPack:
    'Diese Spielversion kennt ihr Datenpaket nicht, deshalb öffnet der Editor keine Karte des Spiels als Kopie.',
} as const;
