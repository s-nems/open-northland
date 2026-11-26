import type { EditorMessages } from '../eng/index.js';

export const things = {
  add: 'Aggiungi',
  noRules: 'nessuna regola',
  nameEmpty: 'Il nome non può essere vuoto.',
  delete: 'Elimina',
  showUsers: "Mostra queste regole nell'elenco ({count})",
  roles: { conditions: 'Nelle condizioni', actions: 'Nelle azioni' },
  computerSeat: 'giocatore {seat}',
  computerLater: 'Il piano del computer si modifica nella fase Giocatori, ancora in costruzione.',
  deleting: {
    keep: 'In quelle righe resterà un campo vuoto: la mappa non partirà finché non lo riempi.',
    cancel: 'Annulla',
  },
} as const satisfies EditorMessages['rules']['things'];
