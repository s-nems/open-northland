import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Sprawdzenie',
  summary: 'Czy gra wczyta mapę i co warto poprawić.',
  previous: 'Poprzedni',
  next: 'Następny',
  previousTip: 'Poprzedni problem (Shift + F8)',
  nextTip: 'Następny problem (F8)',
  at: '{at} z {count}',
  listed: '{count} na liście',
  none: 'brak problemów',
  sections: {
    blocks: { title: 'Blokuje grę', note: 'Gra nie wczyta mapy, dopóki tego nie poprawisz.' },
    warning: {
      title: 'Warto sprawdzić',
      note: 'Gra wczyta mapę. Jeśli tak ma być, oznacz uwagę jako zamierzoną.',
    },
    todo: { title: 'Do zrobienia przed pierwszą grą', note: 'To nie błędy, tylko kolejne kroki nowej mapy.' },
    intended: { title: 'Zamierzone', note: 'Nie liczą się do uwag. Oznaczenie jest zapisane w mapie.' },
  },
  stage: 'etap {stage}',
  intended: 'Tak ma być',
  intendedAll: 'Tak ma być (wszystkie)',
  intendedTip: 'Zostaje na liście przygaszona i nie liczy się do uwag',
  intendedAllTip: 'Oznacza wszystkie te uwagi naraz. Zostają na liście przygaszone i nie liczą się do uwag',
  unmark: 'Cofnij oznaczenie',
  showEach: 'Pokaż każdą ({count})',
  foldEach: 'Zwiń listę',
  clear: 'Nic do poprawy. Mapa jest gotowa do gry.',
  notRunning:
    'Sprawdzanie mapy jeszcze powstaje. Tu stanie lista tego, przez co gra nie wczyta mapy, i tego, co warto sprawdzić, a każdy wiersz zaprowadzi do poprawki.',
  trail: 'Sprawdzenie {at} z {count}',
  backToList: 'Wróć do listy',
  emptyList: 'Lista problemów jest pusta.',
  notRunningWalk: 'Sprawdzanie mapy jeszcze powstaje, więc nie ma listy do przejścia.',
} as const satisfies EditorMessages['check'];
