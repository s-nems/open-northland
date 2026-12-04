import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'IA',
  on: "Connessione all'agente IA: attiva",
  off: "Connessione all'agente IA: disattivata",
  failed: "Connessione all'agente IA: non avviata",
  title: "Connessione all'agente IA",
  allows:
    "Un agente IA su questo computer può leggere e modificare la mappa aperta nell'editor. Ogni sua modifica è un normale passo che puoi annullare.",
  offHint: 'Attivala per collegare un agente come Claude Code, Codex CLI o Cursor.',
  address: "Indirizzo per l'agente",
  moved:
    "La porta {port} era occupata, quindi l'indirizzo è cambiato. I client configurati prima hanno bisogno del nuovo indirizzo.",
  portsTaken:
    'La connessione non si è avviata: la porta {port} e le successive sono occupate da altri programmi. Chiudine uno e riattiva la connessione.',
  notStarted: 'La connessione non si è avviata. Riattivala o riavvia il gioco.',
  claudeCode: 'Claude Code: esegui questo comando nel terminale.',
  codex: 'Codex CLI: aggiungi questo a ~/.codex/config.toml.',
  cursor: 'Cursor: aggiungi questa voce a ~/.cursor/mcp.json.',
  claudeDesktop:
    "Claude Desktop: salva l'estensione, poi fai doppio clic sul file o trascinalo nella finestra di Claude Desktop e conferma l'installazione.",
  saveExtension: "Salva l'estensione per Claude Desktop",
  extensionSaved: '{name} salvato.',
  extensionFailed: "Impossibile salvare l'estensione.",
  copy: 'Copia',
  copied: 'Copiato',
  copyFailed: 'Copia non riuscita. Seleziona il testo e copialo manualmente.',
  web: "La connessione all'agente IA funziona solo nella versione desktop del gioco. Installala per usare l'IA.",
  download: 'Scarica la versione desktop',
  activity: {
    working: "L'agente sta lavorando…",
    log: "Chiamate dell'agente",
    outcomes: {
      applied: 'applicata',
      unchanged: 'nessuna modifica',
      refused: 'rifiutata',
      failed: 'non riuscita',
    },
    changed: {
      one: "L'agente ha modificato la mappa in {count} passo.",
      few: "L'agente ha modificato la mappa in {count} passi.",
      many: "L'agente ha modificato la mappa in {count} passi.",
    },
    rollBack: 'Torna a prima della chat',
    rollback: {
      title: 'Tornare a prima della chat?',
      undoes: {
        one: "Verrà annullato {count} passo fatto da quando l'agente ha iniziato a lavorare.",
        few: "Verranno annullati {count} passi fatti da quando l'agente ha iniziato a lavorare.",
        many: "Verranno annullati {count} passi fatti da quando l'agente ha iniziato a lavorare.",
      },
      yours: {
        one: 'Di questi, {count} è tuo: la cronologia è una sola linea, quindi i tuoi passi intermedi non si possono conservare.',
        few: 'Di questi, {count} sono tuoi: la cronologia è una sola linea, quindi i tuoi passi intermedi non si possono conservare.',
        many: 'Di questi, {count} sono tuoi: la cronologia è una sola linea, quindi i tuoi passi intermedi non si possono conservare.',
      },
      chat: "La chat parte dalla prima modifica dell'agente dopo l'attivazione della connessione, l'apertura della mappa o l'ultimo ritorno.",
      restoreHint: 'Finché non fai una nuova modifica, «Ripristina» nel messaggio riporta indietro i passi.',
      cancel: 'Annulla',
      confirm: 'Torna indietro',
      done: {
        one: "Annullato {count} passo: la mappa è com'era prima della chat.",
        few: "Annullati {count} passi: la mappa è com'era prima della chat.",
        many: "Annullati {count} passi: la mappa è com'era prima della chat.",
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
