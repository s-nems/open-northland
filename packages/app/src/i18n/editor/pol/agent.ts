import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'AI',
  on: 'Połączenie z agentem AI: włączone',
  off: 'Połączenie z agentem AI: wyłączone',
  failed: 'Połączenie z agentem AI: nie uruchomiło się',
  title: 'Połączenie z agentem AI',
  allows:
    'Agent AI na tym komputerze może czytać i zmieniać mapę otwartą w edytorze. Każda jego zmiana to zwykły krok, który można cofnąć.',
  offHint: 'Włącz, aby podłączyć agenta, na przykład Claude Code, Codex CLI albo Cursor.',
  address: 'Adres dla agenta',
  moved:
    'Port {port} był zajęty, więc adres się zmienił. Klienci ustawieni wcześniej potrzebują nowego adresu.',
  portsTaken:
    'Połączenie się nie uruchomiło: port {port} i kolejne zajmują inne programy. Zamknij jeden z nich i włącz połączenie ponownie.',
  notStarted: 'Połączenie się nie uruchomiło. Włącz je ponownie albo uruchom grę jeszcze raz.',
  claudeCode: 'Claude Code: wpisz w terminalu.',
  codex: 'Codex CLI: dopisz do pliku ~/.codex/config.toml.',
  cursor: 'Cursor: dodaj ten wpis do pliku ~/.cursor/mcp.json.',
  claudeDesktop:
    'Claude Desktop: zapisz rozszerzenie, a potem kliknij dwukrotnie plik albo przeciągnij go do okna Claude Desktop i potwierdź instalację.',
  saveExtension: 'Zapisz rozszerzenie dla Claude Desktop',
  extensionSaved: 'Zapisano {name}.',
  extensionFailed: 'Nie udało się zapisać rozszerzenia.',
  copy: 'Kopiuj',
  copied: 'Skopiowano',
  copyFailed: 'Nie udało się skopiować. Zaznacz tekst i skopiuj go samodzielnie.',
  web: 'Połączenie z agentem AI działa tylko w wersji gry na komputer. Zainstaluj ją, aby korzystać z AI.',
  download: 'Pobierz wersję na komputer',
  activity: {
    working: 'Agent pracuje…',
    log: 'Wywołania agenta',
    outcomes: { applied: 'wprowadzono', unchanged: 'bez zmian', refused: 'odrzucono', failed: 'błąd' },
    changed: {
      one: 'Agent zmienił mapę w {count} kroku.',
      few: 'Agent zmienił mapę w {count} krokach.',
      many: 'Agent zmienił mapę w {count} krokach.',
    },
    rollBack: 'Wróć do stanu sprzed czata',
    rollback: {
      title: 'Wrócić do stanu sprzed czata?',
      undoes: {
        one: 'Zostanie cofnięty {count} krok zrobiony od chwili, gdy agent zaczął pracę.',
        few: 'Zostaną cofnięte {count} kroki zrobione od chwili, gdy agent zaczął pracę.',
        many: 'Zostanie cofniętych {count} kroków zrobionych od chwili, gdy agent zaczął pracę.',
      },
      yours: {
        one: 'W tym {count} Twój: historia zmian to jedna linia, więc Twoich kroków zrobionych pomiędzy nie da się zachować.',
        few: 'W tym {count} Twoje: historia zmian to jedna linia, więc Twoich kroków zrobionych pomiędzy nie da się zachować.',
        many: 'W tym {count} Twoich: historia zmian to jedna linia, więc Twoich kroków zrobionych pomiędzy nie da się zachować.',
      },
      chat: 'Czat liczy się od pierwszej zmiany agenta po włączeniu połączenia, otwarciu mapy albo ostatnim powrocie.',
      restoreHint: 'Dopóki nie zrobisz nowej zmiany, przycisk „Przywróć” w komunikacie odda te kroki.',
      cancel: 'Anuluj',
      confirm: 'Cofnij kroki',
      done: {
        one: 'Cofnięto {count} krok: mapa jest taka jak przed czatem.',
        few: 'Cofnięto {count} kroki: mapa jest taka jak przed czatem.',
        many: 'Cofnięto {count} kroków: mapa jest taka jak przed czatem.',
      },
      restore: 'Przywróć',
      restored: {
        one: 'Przywrócono {count} krok.',
        few: 'Przywrócono {count} kroki.',
        many: 'Przywrócono {count} kroków.',
      },
      restoreGone: 'Tych kroków nie da się już przywrócić: mapa zmieniła się od cofnięcia.',
    },
  },
} as const satisfies EditorMessages['agent'];
