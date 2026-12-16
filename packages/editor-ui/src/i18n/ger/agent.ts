import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'KI',
  on: 'Verbindung zum KI-Agenten: an',
  off: 'Verbindung zum KI-Agenten: aus',
  failed: 'Verbindung zum KI-Agenten: nicht gestartet',
  starting: 'Verbindung zum KI-Agenten: startet',
  startingSummary: 'Startet. Gleich kann sich ein Agent verbinden.',
  title: 'Verbindung zum KI-Agenten',
  helpButton: 'Wie funktioniert das?',
  help: [
    'Das Spiel hat keine eigene KI. Dieser Schalter öffnet nur einen Anschluss, an den sich ein KI-Programm auf diesem Computer verbinden kann.',
    'Das Einschalten allein bewirkt nichts. Du brauchst so ein Programm, zum Beispiel Claude Desktop, ChatGPT, Claude Code oder Codex.',
    'Die KI kann die ganze Karte lesen, Skripte und Texte schreiben (auch übersetzen), Einheiten setzen und Spieler einstellen. Sie ändert kein Gelände und keine Landschaft, fügt keine Spieler hinzu und speichert die Karte nicht.',
    'Schalte ihn ein, wähle im Reiter „Verbinden“ dein Programm und folge den Schritten. Dann schreibst du der KI in diesem Programm, und sie ändert die Karte im Editor.',
  ],
  offSummary:
    'Aus. Eingeschaltet kann ein KI-Agent auf diesem Computer die geöffnete Karte lesen und ändern, solange dieser Editor offen ist. Jede seiner Änderungen machst du rückgängig wie deine eigene.',
  onSummary: 'An: Ein Agent kann sich verbinden, solange dieser Editor offen ist.',
  moved:
    'Port {port} war belegt, deshalb hat sich die Adresse geändert. Bereits eingerichtete Clients brauchen die neue Adresse.',
  portsTaken:
    'Die Verbindung konnte nicht gestartet werden: Port {port} und die folgenden sind von anderen Programmen belegt. Schließe eines davon und schalte die Verbindung erneut ein.',
  notStarted:
    'Die Verbindung konnte nicht gestartet werden. Schalte sie erneut ein oder starte das Spiel neu.',
  address: 'Serveradresse',
  pages: { connect: 'Verbinden', activity: 'Aktivität' },
  clientsLabel: 'Client',
  kinds: { app: 'Apps', editor: 'Code-Editoren', terminal: 'Terminal', other: 'Andere' },
  otherClient: 'Anderer Client',
  clients: {
    claudeDesktop: {
      save: 'Speichere die Erweiterung. Sie findet den Editor selbst, eine geänderte Adresse braucht also keine neue.',
      settings:
        'Öffne in Claude Desktop die Einstellungen „Settings“ (Cmd+, auf dem Mac, Strg+, unter Windows).',
      desktopApp: 'Wähle „Desktop app“ unten in der Liste links.',
      manage: 'Klicke neben „Extensions“ auf „Manage“.',
      drop: 'Lege die gespeicherte Datei auf dieser Seite ab oder wähle „Advanced settings“ > „Install Extension…“ und dann die Datei.',
      confirm:
        'Bestätige mit „Install“. In einem neuen Chat sieht Claude die Werkzeuge des Editors, solange der Editor mit eingeschalteter Verbindung offen ist.',
      warning:
        'Nicht „Plugins“ und nicht das Chatfenster: Dort wird die Datei nur angehängt oder abgelehnt, installiert wird nichts.',
      alternative: 'Du kannst die gespeicherte Datei auch im Finder oder Explorer doppelklicken.',
    },
    chatgpt: {
      open: 'Öffne in der ChatGPT-Desktop-App Settings > MCP servers und wähle Add server.',
      add: 'Gib den Namen northland-editor ein, wähle Streamable HTTP und füge die Adresse ein:',
      save: 'Wähle Save und dann Restart.',
      note: 'ChatGPT im Browser erreicht keinen Server auf diesem Computer. Die ChatGPT-App, Codex CLI und die Codex-Erweiterung teilen sich diese Einstellung.',
    },
    cursor: {
      open: 'Öffne ~/.cursor/mcp.json in deinem Benutzerordner oder .cursor/mcp.json in einem Projekt, um den Server nur dort zu nutzen.',
      paste: 'Trage den Server dort ein:',
      enable: 'Prüfe in den MCP-Einstellungen von Cursor, ob der Server eingeschaltet ist.',
    },
    vscode: {
      open: 'GitHub Copilot liest Server aus ~/.copilot/mcp-config.json. Öffne diese Datei oder führe in der Befehlspalette MCP: Add Server aus und wähle Global, dann Copilot Global.',
      paste: 'Trage den Server dort ein:',
    },
    windsurf: {
      open: 'Öffne in Windsurf das MCP-Menü im Cascade-Bereich und wähle Open MCP config file.',
      paste: 'Trage den Server dort ein:',
      refresh: 'Speichere die Datei und drücke in den MCP-Einstellungen die Schaltfläche zum Aktualisieren.',
    },
    jetbrains: {
      open: 'Öffne Settings | Tools | AI Assistant | Model Context Protocol (MCP) und klicke auf Add.',
      paste: 'Wähle HTTP und füge ein:',
      apply: 'Klicke auf OK und dann auf Apply.',
      note: 'So funktioniert AI Assistant in IntelliJ IDEA, PyCharm, WebStorm und den anderen JetBrains-IDEs.',
    },
    cline: {
      open: 'Klicke im Cline-Bereich auf MCP Servers, öffne den Tab Configure und wähle Configure MCP Servers.',
      paste: 'Trage den Server in die Datei ein:',
      note: 'Lass "type": "streamableHttp" stehen. Ohne diese Zeile nutzt Cline den älteren SSE-Transport und kann sich nicht verbinden.',
    },
    trae: {
      open: 'Öffne in Trae Settings > MCP und wähle Add > Create Manually. Wähle im Agent-Fenster die Umgebung Local.',
      paste: 'Füge den Eintrag ein:',
      confirm: 'Klicke auf Confirm.',
    },
    claudeCode: {
      run: 'Führe das im Terminal aus:',
      check: 'Gib in Claude Code /mcp ein, um die Verbindung zu prüfen.',
    },
    codex: {
      paste: 'Trage das in ~/.codex/config.toml ein:',
      check: 'Gib in Codex /mcp ein, um die verbundenen Server zu sehen.',
      note: 'Die ChatGPT-Desktop-App und die Codex-Erweiterung lesen dieselbe Datei.',
    },
    gemini: {
      run: 'Führe das im Terminal aus:',
      check: 'Gib in Gemini CLI /mcp ein, um die Verbindung zu prüfen.',
    },
    qwen: {
      run: 'Führe das im Terminal aus:',
      check: 'Gib in Qwen Code /mcp ein, um die Verbindung zu prüfen.',
    },
    opencode: {
      run: 'Führe das im Terminal aus:',
      check: 'Beginne eine neue Sitzung, dann sind die Werkzeuge des Editors da.',
    },
    other: {
      address: 'Jeder MCP-Client mit Streamable HTTP verbindet sich über diese Adresse, ohne Anmeldung:',
      json: 'Viele Clients nehmen diesen Eintrag in ihren JSON-Einstellungen an:',
      note: 'Der Schlüssel der Adresse heißt je nach Client url, serverUrl oder httpUrl; die Dokumentation des Clients sagt, welcher. Fragt er nach Transport oder Typ, wähle Streamable HTTP, nicht SSE. Ein Client, der Server nur über stdio startet, und jede Seite im Browser können sich nicht verbinden.',
    },
    chat: {
      ask: 'Fertig. Schreib jetzt einfach im Chatfenster in deinen eigenen Worten, was du mit der Karte im Editor machen möchtest. Zum Beispiel:',
      examples: [
        'Erzähl mir, was auf dieser Karte passiert.',
        'Füge ein Ziel hinzu: 20 Holz sammeln, als Belohnung 3 Träger.',
        'Prüf, ob die Karte Fehler hat.',
      ],
      ready:
        'Das Spiel muss laufen, mit einer Karte im Editor und eingeschalteter Verbindung. Jede Änderung lässt sich zurücknehmen: Strg+Z oder „Änderungen des Agenten zurücknehmen“ im Reiter Aktivität.',
    },
    thenAsk: 'Frag dann den Agenten nach der Karte im Editor.',
  },
  saveExtension: 'Erweiterung für Claude Desktop speichern',
  extensionSaved: '{name} gespeichert.',
  extensionFailed: 'Die Erweiterung konnte nicht gespeichert werden.',
  showInFolder: 'Im Ordner zeigen',
  copy: 'Kopieren',
  copied: 'Kopiert',
  copyFailed: 'Kopieren fehlgeschlagen. Markiere den Text und kopiere ihn selbst.',
  web: 'Die Verbindung zum KI-Agenten gibt es nur in der Desktop-Version des Spiels. Installiere sie, um KI zu nutzen.',
  download: 'Desktop-Version herunterladen',
  activity: {
    working: 'Der Agent arbeitet …',
    log: 'Aufrufe des Agenten',
    empty:
      'Hier erscheinen die Aufrufe des Agenten: was er gelesen hat und jede Änderung mit seiner Notiz. Jede Änderung ist ein gewöhnlicher Schritt, den du wie deinen eigenen rückgängig machst.',
    kinds: {
      read: 'gelesen',
      change: 'Änderung',
      unchanged: 'unverändert',
      refused: 'abgelehnt',
      failed: 'Fehler',
      check: 'Prüfung',
    },
    reads: { one: '{count} Lesezugriff', few: '{count} Lesezugriffe', many: '{count} Lesezugriffe' },
    changed: {
      one: 'Der Agent hat die Karte in {count} Schritt geändert.',
      few: 'Der Agent hat die Karte in {count} Schritten geändert.',
      many: 'Der Agent hat die Karte in {count} Schritten geändert.',
    },
    rollBack: 'Änderungen des Agenten zurücknehmen',
    rollback: {
      title: 'Änderungen des Agenten zurücknehmen?',
      undoes: {
        one: '{count} Schritt seit der ersten Änderung des Agenten wird rückgängig gemacht.',
        few: '{count} Schritte seit der ersten Änderung des Agenten werden rückgängig gemacht.',
        many: '{count} Schritte seit der ersten Änderung des Agenten werden rückgängig gemacht.',
      },
      yours: {
        one: 'Davon stammt {count} von dir: Der Verlauf ist eine einzige Linie, deine Schritte dazwischen bleiben daher nicht erhalten.',
        few: 'Davon stammen {count} von dir: Der Verlauf ist eine einzige Linie, deine Schritte dazwischen bleiben daher nicht erhalten.',
        many: 'Davon stammen {count} von dir: Der Verlauf ist eine einzige Linie, deine Schritte dazwischen bleiben daher nicht erhalten.',
      },
      since:
        'Die Änderungen des Agenten zählen ab seiner ersten Änderung nach dem Einschalten der Verbindung, dem Öffnen der Karte oder dem letzten Zurücknehmen seiner Änderungen.',
      restoreHint:
        'Solange du nichts Neues änderst, holt „Wiederherstellen“ in der Meldung die Schritte zurück.',
      cancel: 'Abbrechen',
      confirm: 'Änderungen zurücknehmen',
      done: {
        one: '{count} Schritt rückgängig gemacht: Die Karte ist wie vor den Änderungen des Agenten.',
        few: '{count} Schritte rückgängig gemacht: Die Karte ist wie vor den Änderungen des Agenten.',
        many: '{count} Schritte rückgängig gemacht: Die Karte ist wie vor den Änderungen des Agenten.',
      },
      restore: 'Wiederherstellen',
      restored: {
        one: '{count} Schritt wiederhergestellt.',
        few: '{count} Schritte wiederhergestellt.',
        many: '{count} Schritte wiederhergestellt.',
      },
      restoreGone:
        'Die Schritte lassen sich nicht mehr wiederherstellen: Die Karte hat sich seitdem geändert.',
    },
  },
} as const satisfies EditorMessages['agent'];
