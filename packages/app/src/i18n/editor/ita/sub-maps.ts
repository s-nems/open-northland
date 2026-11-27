import type { EditorMessages } from '../eng/index.js';

const counted = (one: string, many: string) => ({ one, few: many, many });

export const subMaps = {
  main: 'Mappa principale',
  switchTip: 'Questa mappa ha mappe secondarie. Qui scegli quale modificare.',
  menu: 'Mappe da modificare',
  scopeMain: 'mappa principale',
  scopeSub: 'mappa secondaria «{title}»',
  undone: 'Annullato: {step} ({scope})',
  redone: 'Ripetuto: {step} ({scope})',
  missing: "Questa mappa non ha la mappa secondaria indicata dall'indirizzo. È aperta la mappa principale.",
  gone: 'La mappa secondaria «{title}» non esiste più. È aperta la mappa principale.',
  failed: 'Quella mappa non si è aperta. Continui a modificare la precedente.',
  ending:
    "Come finisce la partita lo stabilisce la mappa principale. Una mappa secondaria le restituisce la partita con l'azione «torna alla mappa principale».",
  room: 'Una mappa secondaria si gioca solo in giocatore singolo: le impostazioni della stanza sono della mappa principale.',
  emptyRules: 'Una mappa secondaria di solito inizia con un briefing e un obiettivo.',
  list: {
    heading: 'Mappe secondarie',
    note: "Una mappa può contenere altre mappe, per esempio una grotta. Una regola vi porta il giocatore con l'azione «passa alla mappa secondaria». Le mappe secondarie si giocano solo in giocatore singolo.",
    listLabel: 'Mappe secondarie',
    size: '{width} x {height} caselle',
    none: 'Questa mappa non ha mappe secondarie.',
    title: 'Nome della mappa secondaria',
    description: 'Descrizione della mappa secondaria',
    descriptionEmpty:
      'Nessuna descrizione. Il libro della missione la mostra quando la mappa secondaria non apre un briefing.',
    edit: 'Modifica',
    editTip: "Apre questa mappa secondaria nell'editor",
    shown: 'La stai modificando ora',
    remove: 'Elimina',
    removeTip: 'Elimina la mappa secondaria «{title}»',
    add: 'Aggiungi mappa secondaria',
    full: 'La mappa ha già {count} mappe secondarie, tante quante ne può contenere.',
    empty: 'Una mappa secondaria ha bisogno di un nome.',
    taken: 'Questo nome è già della mappa secondaria {number}.',
  },
  add: {
    title: 'Nuova mappa secondaria',
    subtitle:
      'Una mappa a sé dentro questa, per esempio una grotta. Una regola vi porta il giocatore con «passa alla mappa secondaria».',
    name: 'Nome della mappa secondaria',
    defaultName: 'Mappa secondaria {number}',
    create: 'Aggiungi mappa secondaria',
    done: 'Aggiunta la mappa secondaria «{title}».',
  },
  remove: {
    title: 'Eliminare la mappa secondaria «{title}»?',
    terrain: 'Sparisce il suo terreno di {width} x {height} caselle con tutto ciò che vi si trova.',
    lost: 'Spariscono anche: {list}.',
    rules: counted('{count} regola', '{count} regole'),
    pages: counted('{count} pagina di briefing', '{count} pagine di briefing'),
    texts: counted('{count} testo', '{count} testi'),
    emptied: counted(
      "{count} regola di un'altra mappa porta lì: il suo campo resterà vuoto, da compilare.",
      '{count} regole di altre mappe portano lì: il loro campo resterà vuoto, da compilare.',
    ),
    undo: 'Puoi annullare questo passo.',
    confirm: 'Elimina mappa secondaria',
    cancel: 'Annulla',
    done: 'Eliminata la mappa secondaria «{title}».',
  },
  slot: {
    itself: 'Una mappa secondaria non può portare a sé stessa: il gioco rifiuterebbe la mappa.',
    loop: 'Le regole della mappa «{title}» riportano già qui: il gioco rifiuterebbe un simile giro.',
  },
} as const satisfies EditorMessages['subMaps'];
