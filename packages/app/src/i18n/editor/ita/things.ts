import type { EditorMessages } from '../eng/index.js';

export const things = {
  add: 'Aggiungi',
  noRules: 'nessuna regola',
  nameEmpty: 'Il nome non può essere vuoto.',
  delete: 'Elimina',
  showUsers: "Mostra queste regole nell'elenco ({count})",
  deleting: {
    keep: 'In quelle righe resterà un campo vuoto: la mappa non partirà finché non lo riempi.',
    cancel: 'Annulla',
  },
} as const satisfies EditorMessages['rules']['things'];
