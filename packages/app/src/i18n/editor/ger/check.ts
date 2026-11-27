import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Prüfung',
  summary: 'Ob das Spiel die Karte lädt und was sich zu verbessern lohnt.',
  previous: 'Vorheriges',
  next: 'Nächstes',
  previousTip: 'Vorheriges Problem (Umschalt + F8)',
  nextTip: 'Nächstes Problem (F8)',
  at: '{at} von {count}',
  listed: '{count} in der Liste',
  withEach: '{position} · {each}',
  each: '{at} von {count}',
  none: 'keine Probleme',
  sections: {
    blocks: {
      title: 'Verhindert das Spiel',
      note: 'Das Spiel lädt die Karte nicht, bis du das behebst.',
    },
    warning: {
      title: 'Zu prüfen',
      note: 'Das Spiel lädt die Karte. Wenn es so sein soll, markiere den Hinweis als gewollt.',
    },
    todo: {
      title: 'Vor dem ersten Spiel zu tun',
      note: 'Das sind keine Fehler, nur die nächsten Schritte einer neuen Karte.',
    },
    intended: {
      title: 'Gewollt',
      note: 'Sie zählen nicht als Hinweise. Die Markierung wird in der Karte gespeichert.',
    },
  },
  sectionLabel: '{title}: {count}',
  stage: 'Schritt {stage}',
  intended: 'So gewollt',
  intendedAll: 'So gewollt (alle)',
  intendedTip: 'Bleibt abgeblendet in der Liste und zählt nicht mehr als Hinweis',
  intendedAllTip:
    'Markiert alle diese Hinweise auf einmal. Sie bleiben abgeblendet in der Liste und zählen nicht mehr als Hinweise',
  unmark: 'Markierung aufheben',
  unmarkAll: 'Markierungen aufheben (alle)',
  showEach: 'Jeden zeigen ({count})',
  foldEach: 'Liste einklappen',
  clear: 'Nichts zu beheben. Die Karte ist spielbereit.',
  notRunning:
    'Die Prüfung der Karte entsteht noch. Hier wird stehen, was das Spiel am Laden der Karte hindert und was einen Blick wert ist, und jede Zeile wird zu ihrer Behebung führen.',
  trail: 'Prüfung {at} von {count}',
  trailFixed: 'Prüfung: behoben, {count} in der Liste',
  trailIntended: 'Prüfung: gewollt, {count} in der Liste',
  jumped: '{at} von {count}: {problem}',
  jumpedNoPlace: '{at} von {count}: {problem} (ohne Ort auf der Karte)',
  backToList: 'Zurück zur Liste',
  nothingToFix: 'Es gibt nichts zu beheben.',
  foot: {
    note: 'Eine Datei mit der Karte, um sie jemandem zu schicken oder als Kopie aufzubewahren. In einem Raum musst du sie nicht schicken: Der Raum gibt die Karte selbst an die Spieler weiter.',
    draftNote: {
      one: 'Das Speichern in eine Datei klappt immer. Jetzt entsteht ein Entwurf: Der Editor öffnet ihn, und das Spiel zeigt ihn in der Liste ausgegraut mit dem Grund, denn {count} Problem verhindert das Spielen.',
      few: 'Das Speichern in eine Datei klappt immer. Jetzt entsteht ein Entwurf: Der Editor öffnet ihn, und das Spiel zeigt ihn in der Liste ausgegraut mit dem Grund, denn {count} Probleme verhindern das Spielen.',
      many: 'Das Speichern in eine Datei klappt immer. Jetzt entsteht ein Entwurf: Der Editor öffnet ihn, und das Spiel zeigt ihn in der Liste ausgegraut mit dem Grund, denn {count} Probleme verhindern das Spielen.',
    },
    save: 'In Datei speichern',
    saveDraft: 'In Datei speichern (Entwurf)',
    tip: 'Eine Datei mit der ganzen Karte: ihren Unterkarten, Bildern und Aufnahmen.',
  },
  gameRefusals: {
    title: 'Das Spiel lädt diese Karte nicht:',
    openUnfilled: 'Leere Felder zeigen',
    openSeat: 'Spieler zeigen',
    openRoster: 'Spieler hinzufügen',
    openPlan: 'Computerplan zeigen',
    emptyPlan: 'Der Computerplan von Spieler {seat} ({name}) hat ein leeres Feld.',
  },
  notRunningWalk: 'Die Prüfung der Karte entsteht noch. Eine Liste der Probleme gibt es noch nicht.',
} as const satisfies EditorMessages['check'];
