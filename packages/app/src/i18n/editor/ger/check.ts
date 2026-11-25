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
  stage: 'Schritt {stage}',
  intended: 'So gewollt',
  intendedAll: 'So gewollt (alle)',
  intendedTip: 'Bleibt abgeblendet in der Liste und zählt nicht mehr als Hinweis',
  intendedAllTip:
    'Markiert alle diese Hinweise auf einmal. Sie bleiben abgeblendet in der Liste und zählen nicht mehr als Hinweise',
  unmark: 'Markierung aufheben',
  showEach: 'Jeden zeigen ({count})',
  foldEach: 'Liste einklappen',
  clear: 'Nichts zu beheben. Die Karte ist spielbereit.',
  notRunning:
    'Die Prüfung der Karte entsteht noch. Hier wird stehen, was das Spiel am Laden der Karte hindert und was einen Blick wert ist, und jede Zeile wird zu ihrer Behebung führen.',
  trail: 'Prüfung {at} von {count}',
  backToList: 'Zurück zur Liste',
  emptyList: 'Die Liste der Probleme ist leer.',
  notRunningWalk: 'Die Prüfung der Karte entsteht noch, daher gibt es keine Liste zum Durchgehen.',
} as const satisfies EditorMessages['check'];
