import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const subMaps = {
  main: 'Mappa principale',
  switchTip: 'Questa mappa ha sottomappe. Qui scegli quale modificare.',
  menu: 'Mappe da modificare',
  scopeMain: 'mappa principale',
  scopeSub: 'sottomappa «{title}»',
  undone: 'Annullato: {step} ({scope})',
  redone: 'Ripetuto: {step} ({scope})',
  missing: "Questa mappa non ha la sottomappa indicata dall'indirizzo. È aperta la mappa principale.",
  gone: 'La sottomappa «{title}» non esiste più. È aperta la mappa principale.',
  failed: 'Quella mappa non si è aperta. Continui a modificare la precedente.',
  ending:
    "Come finisce la partita lo stabilisce la mappa principale. Una sottomappa le restituisce la partita con l'azione «torna alla mappa principale».",
  room: 'Una sottomappa si gioca solo in giocatore singolo: le impostazioni della stanza sono della mappa principale.',
  emptyRules: 'Una sottomappa di solito inizia con un briefing e un obiettivo.',
  list: {
    heading: 'Sottomappe',
    note: "Una mappa può contenere altre mappe, per esempio una grotta. Una regola vi porta il giocatore con l'azione «passa alla sottomappa». Le sottomappe si giocano solo in giocatore singolo.",
    listLabel: 'Sottomappe',
    size: '{width} x {height} caselle',
    none: 'Questa mappa non ha sottomappe.',
    title: 'Nome della sottomappa',
    description: 'Descrizione della sottomappa',
    descriptionEmpty:
      'Nessuna descrizione. Il libro delle missioni la mostra quando la sottomappa non apre un briefing.',
    edit: 'Modifica',
    editTip: "Apre questa sottomappa nell'editor",
    shown: 'La stai modificando ora',
    remove: 'Elimina',
    removeTip: 'Elimina la sottomappa «{title}»',
    add: 'Aggiungi sottomappa',
    full: 'La mappa ha già {count} sottomappe, tante quante ne può contenere.',
    empty: 'Una sottomappa ha bisogno di un nome.',
    taken: 'Questo nome è già della sottomappa {number}.',
  },
  add: {
    title: 'Nuova sottomappa',
    subtitle:
      'Una mappa a sé dentro questa, per esempio una grotta. Una regola vi porta il giocatore con «passa alla sottomappa».',
    name: 'Nome della sottomappa',
    defaultName: 'Sottomappa {number}',
    create: 'Aggiungi sottomappa',
    done: 'Aggiunta la sottomappa «{title}».',
    tooLarge:
      "La sottomappa non è stata aggiunta: la mappa sarebbe troppo grande perché il gioco la carichi (oltre {max} MiB). Rimuovi un'altra sottomappa o rimpicciolisci una delle mappe.",
  },
  remove: {
    title: 'Eliminare la sottomappa «{title}»?',
    terrain: 'Sparisce il suo terreno di {width} x {height} caselle con tutto ciò che vi si trova.',
    lost: 'Spariscono anche: {list}.',
    rules: plural('{count} regola', '{count} regole'),
    pages: plural('{count} pagina di briefing', '{count} pagine di briefing'),
    texts: plural('{count} testo', '{count} testi'),
    emptied: plural(
      "{count} regola di un'altra mappa porta lì: il suo campo resterà vuoto, da compilare.",
      '{count} regole di altre mappe portano lì: il loro campo resterà vuoto, da compilare.',
    ),
    undo: 'Puoi annullare questo passo.',
    confirm: 'Elimina sottomappa',
    cancel: 'Annulla',
    done: 'Eliminata la sottomappa «{title}».',
  },
  slot: {
    itself: 'Una sottomappa non può portare a sé stessa: il gioco rifiuterebbe la mappa.',
    loop: 'Le regole della mappa «{title}» riportano già qui: il gioco rifiuterebbe un simile ciclo.',
  },
} as const satisfies EditorMessages['subMaps'];
