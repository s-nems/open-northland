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
  claudeDesktop: 'Claude Desktop non può ancora collegarsi a questa versione.',
  copy: 'Copia',
  copied: 'Copiato',
  copyFailed: 'Copia non riuscita. Seleziona il testo e copialo tu.',
  web: "La connessione all'agente IA funziona solo nella versione desktop del gioco. Installala per usare l'IA.",
  download: 'Scarica la versione desktop',
} as const satisfies EditorMessages['agent'];
