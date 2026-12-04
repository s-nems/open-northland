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
  claudeDesktop: 'Claude Desktop nie połączy się jeszcze z tą wersją.',
  copy: 'Kopiuj',
  copied: 'Skopiowano',
  copyFailed: 'Nie udało się skopiować. Zaznacz tekst i skopiuj go samodzielnie.',
  web: 'Połączenie z agentem AI działa tylko w wersji gry na komputer. Zainstaluj ją, aby korzystać z AI.',
  download: 'Pobierz wersję na komputer',
} as const satisfies EditorMessages['agent'];
