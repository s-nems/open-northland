import type { EditorMessages } from '../eng/index.js';

export const agent = {
  button: 'KI',
  on: 'Verbindung zum KI-Agenten: an',
  off: 'Verbindung zum KI-Agenten: aus',
  failed: 'Verbindung zum KI-Agenten: nicht gestartet',
  title: 'Verbindung zum KI-Agenten',
  allows:
    'Ein KI-Agent auf diesem Computer kann die im Editor geöffnete Karte lesen und ändern. Jede seiner Änderungen ist ein gewöhnlicher Schritt, den du rückgängig machen kannst.',
  offHint: 'Schalte sie ein, um einen Agenten wie Claude Code, Codex CLI oder Cursor zu verbinden.',
  address: 'Adresse für den Agenten',
  moved:
    'Port {port} war belegt, deshalb hat sich die Adresse geändert. Früher eingerichtete Clients brauchen die neue Adresse.',
  portsTaken:
    'Die Verbindung ist nicht gestartet: Port {port} und die folgenden sind von anderen Programmen belegt. Schließe eines davon und schalte die Verbindung erneut ein.',
  notStarted: 'Die Verbindung ist nicht gestartet. Schalte sie erneut ein oder starte das Spiel neu.',
  claudeCode: 'Claude Code: im Terminal ausführen.',
  codex: 'Codex CLI: in ~/.codex/config.toml eintragen.',
  cursor: 'Cursor: diesen Eintrag in ~/.cursor/mcp.json ergänzen.',
  claudeDesktop: 'Claude Desktop kann sich mit dieser Version noch nicht verbinden.',
  copy: 'Kopieren',
  copied: 'Kopiert',
  copyFailed: 'Kopieren fehlgeschlagen. Markiere den Text und kopiere ihn selbst.',
  web: 'Die Verbindung zum KI-Agenten gibt es nur in der Desktop-Version des Spiels. Installiere sie, um KI zu nutzen.',
  download: 'Desktop-Version herunterladen',
} as const satisfies EditorMessages['agent'];
