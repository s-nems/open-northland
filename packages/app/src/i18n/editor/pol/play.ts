import type { EditorMessages } from '../eng/index.js';

export const play = {
  label: 'Zagraj',
  tip: 'Sprawdza mapę, po potwierdzeniu zapisuje ją i zaczyna na niej zwykłą grę (F5)',
  refused: {
    title: 'Na tej mapie nie da się jeszcze zagrać',
    count: {
      one: 'Gra nie wczyta tej mapy: {count} problem.',
      few: 'Gra nie wczyta tej mapy: {count} problemy.',
      many: 'Gra nie wczyta tej mapy: {count} problemów.',
    },
    more: {
      one: 'I jeszcze {count} problem.',
      few: 'I jeszcze {count} problemy.',
      many: 'I jeszcze {count} problemów.',
    },
    note: 'Uwagi i brakujący opis mapy nie przeszkadzają w grze.',
    cancel: 'Anuluj',
    openCheck: 'Otwórz Sprawdzenie',
  },
  returned: 'Mapa jest taka, jak ją zapisano przed grą. Historia cofania zaczyna się od nowa.',
  start: {
    title: 'Zagraj na tej mapie',
    body: 'Edytor zapisze mapę i otworzy zwykły start gry: wybierzesz graczy i ustawienia rozgrywki jak na każdej mapie. To ta sama gra, bez trybu testowego.',
    copy: 'Ta kopia trafi do „Moich map” jako „{name}”. Mapa z gry zostanie bez zmian.',
    human: 'W scenariuszu zagrasz jako „{name}” (gracz {seat}, w poczekalni Gracz {lobby}).',
    back: 'Powrót: w grze naciśnij Esc i wybierz „Wróć do edytora” w menu gry. Edytor otworzy się na tym samym etapie.',
    cancel: 'Anuluj',
    confirm: 'Zapisz i zagraj',
  },
} as const satisfies EditorMessages['shell']['play'];
