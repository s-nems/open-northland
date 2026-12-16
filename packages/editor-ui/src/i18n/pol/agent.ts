import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'AI',
  on: 'Połączenie z agentem AI: włączone',
  off: 'Połączenie z agentem AI: wyłączone',
  failed: 'Połączenie z agentem AI: nie uruchomiło się',
  starting: 'Połączenie z agentem AI: uruchamia się',
  startingSummary: 'Uruchamia się. Za chwilę agent będzie mógł się połączyć.',
  title: 'Połączenie z agentem AI',
  helpButton: 'Jak to działa?',
  help: [
    'Gra nie ma w sobie AI. Ten przełącznik tylko otwiera punkt połączenia, do którego może się podłączyć program z AI na tym komputerze.',
    'Samo włączenie nic nie zrobi. Potrzebujesz takiego programu, na przykład Claude Desktop, ChatGPT, Claude Code albo Codex.',
    'AI może czytać całą mapę, pisać skrypty i teksty (także tłumaczyć), stawiać jednostki i ustawiać graczy. Nie zmienia terenu ani krajobrazu, nie dodaje graczy i nie zapisuje mapy.',
    'Włącz przełącznik, w karcie „Połącz” wybierz swój program i wykonaj kroki. Potem piszesz do AI w tamtym programie, a ono zmienia mapę w edytorze.',
  ],
  offSummary:
    'Wyłączone. Po włączeniu agent AI na tym komputerze może czytać i zmieniać otwartą mapę, dopóki edytor jest otwarty. Każdą jego zmianę cofniesz jak własną.',
  onSummary: 'Włączone: agent może się połączyć, dopóki edytor jest otwarty.',
  moved:
    'Port {port} był zajęty, więc adres się zmienił. Klienci ustawieni wcześniej potrzebują nowego adresu.',
  portsTaken:
    'Połączenie się nie uruchomiło: port {port} i kolejne zajmują inne programy. Zamknij jeden z nich i włącz połączenie ponownie.',
  notStarted: 'Połączenie się nie uruchomiło. Włącz je ponownie albo uruchom grę jeszcze raz.',
  address: 'Adres serwera',
  pages: { connect: 'Połącz', activity: 'Aktywność' },
  clientsLabel: 'Klient',
  kinds: { app: 'Aplikacje', editor: 'Edytory kodu', terminal: 'Terminal', other: 'Inne' },
  otherClient: 'Inny klient',
  clients: {
    claudeDesktop: {
      save: 'Zapisz rozszerzenie. Samo znajduje edytor, więc po zmianie adresu nie trzeba go zapisywać od nowa.',
      settings: 'W Claude Desktop otwórz ustawienia „Settings” (Cmd+, na Macu, Ctrl+, w Windows).',
      desktopApp: 'Wybierz „Desktop app” na dole listy po lewej.',
      manage: 'Obok „Extensions” kliknij „Manage”.',
      drop: 'Upuść zapisany plik na tej stronie albo wybierz „Advanced settings” > „Install Extension…” i wskaż plik.',
      confirm:
        'Potwierdź przyciskiem „Install”. W nowej rozmowie Claude zobaczy narzędzia edytora, dopóki edytor jest otwarty z włączonym połączeniem.',
      warning:
        'Nie „Plugins” i nie okno rozmowy: tam plik tylko się dołącza albo zostaje odrzucony, nic się nie instaluje.',
      alternative: 'Możesz też kliknąć dwukrotnie zapisany plik w Finderze albo Eksploratorze plików.',
    },
    chatgpt: {
      open: 'W aplikacji ChatGPT na komputer otwórz Settings > MCP servers i wybierz Add server.',
      add: 'Wpisz nazwę northland-editor, wybierz Streamable HTTP i wklej adres:',
      save: 'Wybierz Save, a potem Restart.',
      note: 'ChatGPT w przeglądarce nie połączy się z serwerem na tym komputerze. Aplikacja ChatGPT, Codex CLI i rozszerzenie Codex mają wspólne ustawienia.',
    },
    cursor: {
      open: 'Otwórz plik ~/.cursor/mcp.json w folderze domowym albo .cursor/mcp.json w projekcie, jeśli serwer ma działać tylko w nim.',
      paste: 'Dopisz do niego serwer:',
      enable: 'Sprawdź w ustawieniach MCP Cursora, że serwer jest włączony.',
    },
    vscode: {
      open: 'GitHub Copilot czyta serwery z pliku ~/.copilot/mcp-config.json. Otwórz go albo uruchom z palety poleceń MCP: Add Server i wybierz Global, a potem Copilot Global.',
      paste: 'Dopisz do niego serwer:',
    },
    windsurf: {
      open: 'W Windsurf otwórz menu MCP w panelu Cascade i wybierz Open MCP config file.',
      paste: 'Dopisz do niego serwer:',
      refresh: 'Zapisz plik i kliknij przycisk odświeżania w ustawieniach MCP.',
    },
    jetbrains: {
      open: 'Otwórz Settings | Tools | AI Assistant | Model Context Protocol (MCP) i kliknij Add.',
      paste: 'Wybierz HTTP i wklej:',
      apply: 'Kliknij OK, a potem Apply.',
      note: 'Tak działa AI Assistant w IntelliJ IDEA, PyCharm, WebStorm i pozostałych środowiskach JetBrains.',
    },
    cline: {
      open: 'W panelu Cline kliknij MCP Servers, otwórz kartę Configure i wybierz Configure MCP Servers.',
      paste: 'Dopisz serwer do pliku:',
      note: 'Zostaw "type": "streamableHttp". Bez tego Cline używa starszego transportu SSE i się nie połączy.',
    },
    trae: {
      open: 'W Trae otwórz Settings > MCP i wybierz Add > Create Manually. W oknie Agent wybierz środowisko Local.',
      paste: 'Wklej wpis:',
      confirm: 'Kliknij Confirm.',
    },
    claudeCode: {
      run: 'Uruchom w terminalu:',
      check: 'W Claude Code wpisz /mcp, aby sprawdzić połączenie.',
    },
    codex: {
      paste: 'Dopisz do pliku ~/.codex/config.toml:',
      check: 'W Codex wpisz /mcp, aby zobaczyć podłączone serwery.',
      note: 'Ten sam plik czyta aplikacja ChatGPT na komputer i rozszerzenie Codex.',
    },
    gemini: {
      run: 'Uruchom w terminalu:',
      check: 'W Gemini CLI wpisz /mcp, aby sprawdzić połączenie.',
    },
    qwen: {
      run: 'Uruchom w terminalu:',
      check: 'W Qwen Code wpisz /mcp, aby sprawdzić połączenie.',
    },
    opencode: {
      run: 'Uruchom w terminalu:',
      check: 'Zacznij nową sesję: narzędzia edytora będą na liście.',
    },
    other: {
      address: 'Każdy klient MCP z obsługą Streamable HTTP łączy się pod tym adresem, bez logowania:',
      json: 'Wiele klientów przyjmuje taki wpis w ustawieniach JSON:',
      note: 'Klucz adresu bywa nazwany url, serverUrl albo httpUrl: sprawdź w dokumentacji klienta. Gdy klient pyta o transport albo typ, wybierz Streamable HTTP, nie SSE. Nie połączy się klient, który uruchamia serwery tylko przez stdio, ani strona w przeglądarce.',
    },
    chat: {
      ask: 'Gotowe. Teraz po prostu napisz w oknie rozmowy, własnymi słowami, co chcesz zrobić z mapą otwartą w edytorze. Na przykład:',
      examples: [
        'Opowiedz mi, co się dzieje na tej mapie.',
        'Dodaj cel: zbierz 20 drewna, w nagrodę 3 tragarzy.',
        'Sprawdź, czy mapa ma błędy.',
      ],
      ready:
        'Gra musi działać, z mapą otwartą w edytorze i włączonym połączeniem. Każdą zmianę cofniesz: Ctrl+Z albo „Cofnij zmiany agenta” w karcie Aktywność.',
    },
    thenAsk: 'Potem zapytaj agenta o mapę otwartą w edytorze.',
  },
  saveExtension: 'Zapisz rozszerzenie dla Claude Desktop',
  extensionSaved: 'Zapisano {name}.',
  extensionFailed: 'Nie udało się zapisać rozszerzenia.',
  showInFolder: 'Pokaż w folderze',
  copy: 'Kopiuj',
  copied: 'Skopiowano',
  copyFailed: 'Nie udało się skopiować. Zaznacz tekst i skopiuj go samodzielnie.',
  web: 'Połączenie z agentem AI działa tylko w wersji gry na komputer. Zainstaluj ją, aby korzystać z AI.',
  download: 'Pobierz wersję na komputer',
  activity: {
    working: 'Agent pracuje…',
    log: 'Wywołania agenta',
    empty:
      'Tu pojawią się wywołania agenta: co odczytał i każda zmiana z jego opisem. Każda zmiana to zwykły krok, który cofniesz jak własny.',
    kinds: {
      read: 'odczyt',
      change: 'zmiana',
      unchanged: 'bez zmian',
      refused: 'odrzucone',
      failed: 'błąd',
      check: 'sprawdzenie',
    },
    reads: { one: '{count} odczyt', few: '{count} odczyty', many: '{count} odczytów' },
    changed: {
      one: 'Agent zmienił mapę w {count} kroku.',
      few: 'Agent zmienił mapę w {count} krokach.',
      many: 'Agent zmienił mapę w {count} krokach.',
    },
    rollBack: 'Cofnij zmiany agenta',
    rollback: {
      title: 'Cofnąć zmiany agenta?',
      undoes: {
        one: 'Zostanie cofnięty {count} krok zrobiony od pierwszej zmiany agenta.',
        few: 'Zostaną cofnięte {count} kroki zrobione od pierwszej zmiany agenta.',
        many: 'Zostanie cofniętych {count} kroków zrobionych od pierwszej zmiany agenta.',
      },
      yours: {
        one: 'W tym {count} Twój: historia zmian to jedna linia, więc Twoich kroków zrobionych pomiędzy nie da się zachować.',
        few: 'W tym {count} Twoje: historia zmian to jedna linia, więc Twoich kroków zrobionych pomiędzy nie da się zachować.',
        many: 'W tym {count} Twoich: historia zmian to jedna linia, więc Twoich kroków zrobionych pomiędzy nie da się zachować.',
      },
      since:
        'Zmiany agenta liczą się od jego pierwszej zmiany po włączeniu połączenia, otwarciu mapy albo ostatnim cofnięciu jego zmian.',
      restoreHint: 'Dopóki nie zrobisz nowej zmiany, przycisk „Przywróć” w komunikacie odda te kroki.',
      cancel: 'Anuluj',
      confirm: 'Cofnij zmiany',
      done: {
        one: 'Cofnięto {count} krok: mapa jest taka jak przed zmianami agenta.',
        few: 'Cofnięto {count} kroki: mapa jest taka jak przed zmianami agenta.',
        many: 'Cofnięto {count} kroków: mapa jest taka jak przed zmianami agenta.',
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
