import type { EditorMessages } from '../eng/index.js';

export const things = {
  search: 'Cerca',
  searchLabel: "Cerca nell'elenco",
  searchTip:
    'Cerca nei nomi e in ciò che una riga dice sotto il nome: dove si trova, quanti ne ha la mappa, il suo numero.',
  add: 'Aggiungi',
  addTip: 'Scegli cosa aggiungere',
  noMatch: 'Nulla corrisponde alla ricerca.',
  noRules: 'nessuna regola',
  nameEmpty: 'Il nome non può essere vuoto.',
  delete: 'Elimina',
  showUsers: "Mostra nell'elenco ({count})",
  explain: 'Spiegazione: {name}',
  explainThing: "Che cos'è?",
  perSeat: 'Ogni giocatore ha il proprio',
  perSeatTip:
    'Ogni giocatore ha il proprio. Una regola ripetuta per i giocatori legge e cambia quello del suo giocatore',
  perSeatOption:
    'Un contatore il cui valore iniziale è scelto dal giocatore prima della partita è uno per tutti',
  roles: { conditions: 'Nelle condizioni', actions: 'Nelle azioni' },
  deleting: {
    keep: 'In quelle righe resterà un campo vuoto: il gioco non caricherà la mappa finché non lo compili.',
    cancel: 'Annulla',
  },
} as const satisfies EditorMessages['rules']['things'];
