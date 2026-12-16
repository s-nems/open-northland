import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'IA',
  on: "Connessione all'agente IA: attiva",
  off: "Connessione all'agente IA: disattivata",
  failed: "Connessione all'agente IA: non avviata",
  starting: "Connessione all'agente IA: in avvio",
  startingSummary: 'In avvio. Tra un attimo un agente potrà collegarsi.',
  title: "Connessione all'agente IA",
  helpButton: 'Come funziona?',
  help: [
    "Il gioco non ha un'IA propria. Questo interruttore apre solo un punto di collegamento a cui può collegarsi un programma di IA su questo computer.",
    'Attivarlo da solo non fa nulla. Ti serve un programma del genere, per esempio Claude Desktop, ChatGPT, Claude Code o Codex.',
    "L'IA può leggere tutta la mappa, scrivere script e testi (anche tradurli), piazzare unità e impostare i giocatori. Non cambia il terreno né il paesaggio, non aggiunge giocatori e non salva la mappa.",
    "Attivalo, scegli il tuo programma nella scheda «Collega» e segui i passi. Poi scrivi all'IA in quel programma, e lei modifica la mappa nell'editor.",
  ],
  offSummary:
    'Disattivata. Una volta attivata, un agente IA su questo computer può leggere e modificare la mappa aperta finché questo editor resta aperto. Ogni sua modifica si annulla come una tua.',
  onSummary: 'Attiva: un agente può collegarsi finché questo editor resta aperto.',
  moved:
    "La porta {port} era occupata, quindi l'indirizzo è cambiato. I client configurati prima hanno bisogno del nuovo indirizzo.",
  portsTaken:
    'La connessione non si è avviata: la porta {port} e le successive sono occupate da altri programmi. Chiudine uno e riattiva la connessione.',
  notStarted: 'La connessione non si è avviata. Riattivala o riavvia il gioco.',
  address: 'Indirizzo del server',
  pages: { connect: 'Collega', activity: 'Attività' },
  clientsLabel: 'Client',
  kinds: { app: 'App', editor: 'Editor di codice', terminal: 'Terminale', other: 'Altro' },
  otherClient: 'Altro client',
  clients: {
    claudeDesktop: {
      save: "Salva l'estensione. Trova l'editor da sola, quindi un indirizzo cambiato non ne richiede una nuova.",
      settings: 'In Claude Desktop apri le impostazioni «Settings» (Cmd+, su Mac, Ctrl+, su Windows).',
      desktopApp: "Scegli «Desktop app» in fondo all'elenco a sinistra.",
      manage: 'Accanto a «Extensions» fai clic su «Manage».',
      drop: 'Rilascia il file salvato su quella pagina, oppure scegli «Advanced settings» > «Install Extension…» e seleziona il file.',
      confirm:
        "Conferma con «Install». In una nuova chat Claude vede gli strumenti dell'editor finché l'editor è aperto con la connessione attiva.",
      warning:
        'Non «Plugins» e non la finestra della chat: lì il file viene solo allegato o rifiutato, e non si installa nulla.',
      alternative: 'Puoi anche fare doppio clic sul file salvato nel Finder o in Esplora file.',
    },
    chatgpt: {
      open: "Nell'app desktop di ChatGPT apri Settings > MCP servers e scegli Add server.",
      add: "Inserisci il nome northland-editor, scegli Streamable HTTP e incolla l'indirizzo:",
      save: 'Scegli Save, poi Restart.',
      note: "ChatGPT nel browser non raggiunge un server su questo computer. L'app ChatGPT, Codex CLI e l'estensione Codex condividono questa impostazione.",
    },
    cursor: {
      open: 'Apri ~/.cursor/mcp.json nella tua cartella home, oppure .cursor/mcp.json in un progetto per usare il server solo lì.',
      paste: 'Aggiungi il server:',
      enable: 'Controlla nelle impostazioni MCP di Cursor che il server sia attivo.',
    },
    vscode: {
      open: 'GitHub Copilot legge i server da ~/.copilot/mcp-config.json. Apri quel file, oppure esegui MCP: Add Server dalla tavolozza dei comandi e scegli Global, poi Copilot Global.',
      paste: 'Aggiungi il server:',
    },
    windsurf: {
      open: 'In Windsurf apri il menu MCP nel pannello Cascade e scegli Open MCP config file.',
      paste: 'Aggiungi il server:',
      refresh: 'Salva il file e premi il pulsante di aggiornamento nelle impostazioni MCP.',
    },
    jetbrains: {
      open: 'Apri Settings | Tools | AI Assistant | Model Context Protocol (MCP) e fai clic su Add.',
      paste: 'Scegli HTTP e incolla:',
      apply: 'Fai clic su OK, poi su Apply.',
      note: 'Vale per AI Assistant in IntelliJ IDEA, PyCharm, WebStorm e gli altri IDE JetBrains.',
    },
    cline: {
      open: 'Nel pannello di Cline fai clic su MCP Servers, apri la scheda Configure e scegli Configure MCP Servers.',
      paste: 'Aggiungi il server al file:',
      note: 'Lascia "type": "streamableHttp". Senza, Cline usa il vecchio trasporto SSE e non riesce a collegarsi.',
    },
    trae: {
      open: "In Trae apri Settings > MCP e scegli Add > Create Manually. Nella finestra Agent scegli l'ambiente Local.",
      paste: 'Incolla la voce:',
      confirm: 'Fai clic su Confirm.',
    },
    claudeCode: {
      run: 'Esegui nel terminale:',
      check: 'In Claude Code digita /mcp per controllare la connessione.',
    },
    codex: {
      paste: 'Aggiungi questo a ~/.codex/config.toml:',
      check: 'In Codex digita /mcp per vedere i server collegati.',
      note: "L'app desktop di ChatGPT e l'estensione Codex leggono lo stesso file.",
    },
    gemini: {
      run: 'Esegui nel terminale:',
      check: 'In Gemini CLI digita /mcp per controllare la connessione.',
    },
    qwen: {
      run: 'Esegui nel terminale:',
      check: 'In Qwen Code digita /mcp per controllare la connessione.',
    },
    opencode: {
      run: 'Esegui nel terminale:',
      check: "Inizia una nuova sessione e troverai gli strumenti dell'editor.",
    },
    other: {
      address: 'Qualsiasi client MCP con Streamable HTTP si collega a questo indirizzo, senza accesso:',
      json: 'Molti client accettano questa voce nelle impostazioni JSON:',
      note: "La chiave dell'indirizzo può chiamarsi url, serverUrl o httpUrl: lo dice la documentazione del client. Se chiede un trasporto o un tipo, scegli Streamable HTTP, non SSE. Un client che avvia i server solo tramite stdio e qualsiasi pagina nel browser non possono collegarsi.",
    },
    chat: {
      ask: "Fatto. Ora scrivi nella chat, con parole tue, cosa vuoi fare con la mappa aperta nell'editor. Per esempio:",
      examples: [
        'Raccontami cosa succede su questa mappa.',
        'Aggiungi un obiettivo: raccogliere 20 di legno, in premio 3 trasportatori.',
        'Controlla se la mappa ha errori.',
      ],
      ready:
        "Il gioco deve essere avviato, con una mappa aperta nell'editor e la connessione attiva. Puoi annullare ogni modifica: Ctrl+Z oppure «Annulla le modifiche dell'agente» nella scheda Attività.",
    },
    thenAsk: "Poi chiedi all'agente quello che vuoi sulla mappa aperta nell'editor.",
  },
  saveExtension: "Salva l'estensione per Claude Desktop",
  extensionSaved: '{name} salvato.',
  extensionFailed: "Impossibile salvare l'estensione.",
  showInFolder: 'Mostra nella cartella',
  copy: 'Copia',
  copied: 'Copiato',
  copyFailed: 'Copia non riuscita. Seleziona il testo e copialo manualmente.',
  web: "La connessione all'agente IA funziona solo nella versione desktop del gioco. Installala per usare l'IA.",
  download: 'Scarica la versione desktop',
  activity: {
    working: "L'agente sta lavorando…",
    log: "Chiamate dell'agente",
    empty:
      "Qui compariranno le chiamate dell'agente: cosa ha letto e ogni modifica con la sua nota. Ogni modifica è un normale passo che annulli come uno tuo.",
    kinds: {
      read: 'lettura',
      change: 'modifica',
      unchanged: 'nessuna modifica',
      refused: 'rifiutata',
      failed: 'errore',
      check: 'verifica',
    },
    reads: { one: '{count} lettura', few: '{count} letture', many: '{count} letture' },
    changed: {
      one: "L'agente ha modificato la mappa in {count} passo.",
      few: "L'agente ha modificato la mappa in {count} passi.",
      many: "L'agente ha modificato la mappa in {count} passi.",
    },
    rollBack: "Annulla le modifiche dell'agente",
    rollback: {
      title: "Annullare le modifiche dell'agente?",
      undoes: {
        one: "Verrà annullato {count} passo fatto dalla prima modifica dell'agente.",
        few: "Verranno annullati {count} passi fatti dalla prima modifica dell'agente.",
        many: "Verranno annullati {count} passi fatti dalla prima modifica dell'agente.",
      },
      yours: {
        one: 'Di questi, {count} è tuo: la cronologia è una sola linea, quindi i tuoi passi intermedi non si possono conservare.',
        few: 'Di questi, {count} sono tuoi: la cronologia è una sola linea, quindi i tuoi passi intermedi non si possono conservare.',
        many: 'Di questi, {count} sono tuoi: la cronologia è una sola linea, quindi i tuoi passi intermedi non si possono conservare.',
      },
      since:
        "Le modifiche dell'agente contano dalla sua prima modifica dopo l'attivazione della connessione, l'apertura della mappa o l'ultimo annullamento delle sue modifiche.",
      restoreHint: 'Finché non fai una nuova modifica, «Ripristina» nel messaggio riporta indietro i passi.',
      cancel: 'Annulla',
      confirm: 'Annulla le modifiche',
      done: {
        one: "Annullato {count} passo: la mappa è com'era prima delle modifiche dell'agente.",
        few: "Annullati {count} passi: la mappa è com'era prima delle modifiche dell'agente.",
        many: "Annullati {count} passi: la mappa è com'era prima delle modifiche dell'agente.",
      },
      restore: 'Ripristina',
      restored: {
        one: 'Ripristinato {count} passo.',
        few: 'Ripristinati {count} passi.',
        many: 'Ripristinati {count} passi.',
      },
      restoreGone: 'Non è più possibile ripristinare i passi: la mappa è cambiata nel frattempo.',
    },
  },
} as const satisfies EditorMessages['agent'];
