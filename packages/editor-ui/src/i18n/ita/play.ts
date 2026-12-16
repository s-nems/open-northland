import type { EditorMessages } from '../eng/index.js';

export const play = {
  label: 'Gioca',
  tip: 'Controlla la mappa, la salva dopo la tua conferma e ci avvia una partita normale (F5)',
  refused: {
    title: 'Su questa mappa non si può ancora giocare',
    count: {
      one: 'Il gioco non caricherà questa mappa: {count} problema.',
      few: 'Il gioco non caricherà questa mappa: {count} problemi.',
      many: 'Il gioco non caricherà questa mappa: {count} problemi.',
    },
    more: {
      one: 'E ancora {count} problema.',
      few: 'E ancora {count} problemi.',
      many: 'E ancora {count} problemi.',
    },
    note: 'Gli avvisi e la descrizione mancante della mappa non impediscono di giocare.',
    cancel: 'Annulla',
    openCheck: 'Apri Verifica',
  },
  returned:
    "La mappa è com'era salvata prima della partita. La cronologia degli annullamenti ricomincia da capo.",
  start: {
    title: 'Gioca su questa mappa',
    body: "L'editor salva la mappa e apre il normale avvio della partita: scegli i giocatori e le impostazioni come su ogni mappa. È lo stesso gioco, senza modalità di prova.",
    copy: "Questa copia entra in «Le mie mappe» come «{name}». La mappa del gioco resta com'è.",
    human: 'In questo scenario giochi come «{name}» (giocatore {seat}, nella lobby Giocatore {lobby}).',
    back: "Per tornare, nel gioco premi Esc e scegli «Torna all'editor» nel menu di gioco. L'editor si apre nella stessa fase.",
    cancel: 'Annulla',
    confirm: 'Salva e gioca',
  },
} as const satisfies EditorMessages['shell']['play'];
