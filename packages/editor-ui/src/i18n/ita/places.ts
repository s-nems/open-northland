import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const places = {
  intro: {
    title: 'Luoghi',
    text: "Punti, aree e quadrati sono luoghi della mappa con un nome, a cui le regole rimandano. Scegline uno dall'elenco o aggiungine uno nuovo: lo indichi sulla mappa e gli dai un nome.",
  },
  sections: {
    point: { title: 'Punti', none: 'La mappa non ha ancora punti.' },
    area: { title: 'Aree', none: 'La mappa non ha ancora aree.' },
    square: { title: 'Quadrati', none: 'La mappa non ha ancora quadrati.' },
  },
  addTips: {
    point: 'Fai clic sulla mappa dove va il punto, poi gli dai un nome.',
    area: "Fai clic sulla mappa al centro dell'area e trascina per impostare il raggio, poi le dai un nome.",
    square:
      'Fai clic sulla mappa al centro del quadrato e trascina per impostare il mezzo lato, poi gli dai un nome.',
  },
  addMenu: {
    point: {
      name: 'Punto',
      hint: 'Un nodo: una regola vi posa qualcosa, vi manda persone o vi sposta la vista.',
    },
    area: {
      name: 'Area',
      hint: 'Un cerchio attorno a un centro: una regola controlla chi vi si trova, oppure lo rivela.',
    },
    square: {
      name: 'Quadrato',
      hint: 'Un quadrato attorno a un centro: una regola vi cambia il meteo.',
    },
  },
  unnamed: { point: 'Punto senza nome', area: 'Area senza nome', square: 'Quadrato senza nome' },
  usedIn: { one: 'nella regola {rule}', more: 'nella regola {rule} e in altre' },
  names: { point: 'Nome del punto', area: "Nome dell'area", square: 'Nome del quadrato' },
  offMap: '{where}, fuori dalla mappa',
  about: "Il nome lo vede solo l'autore: è così che le frasi delle regole chiamano questo luogo.",
  leads: {
    point:
      'Un punto è un nodo della mappa. Una regola vi mette persone, edifici o casse, vi manda persone o vi sposta la vista del giocatore.',
    area: "Un'area è un centro e un raggio: ogni esagono che dista dal centro non più del raggio, bordo compreso. Una regola controlla chi vi si trova, oppure la rivela.",
    square:
      'Un quadrato è un centro e un mezzo lato: tanti nodi dal centro in ogni direzione. Una regola vi cambia il meteo.',
  },
  offMapWarning:
    'Questo luogo è fuori dalla mappa, quindi le regole non vi trovano nulla. Scrivi la posizione o indicalo di nuovo sulla mappa.',
  sizes: { area: 'Raggio', square: 'Mezzo lato' },
  sizeTip:
    "Da 0. Una regola raggiunge gli esagoni fino alla dimensione; la condizione di un piano del computer e la tinta del suolo arrivano un po' meno lontano.",
  wholeMap: 'Tutta la mappa',
  wholeMapValue: 'tutta la mappa',
  wholeMapTip:
    'Il luogo raggiunge ogni esagono della mappa, ovunque si trovi il suo centro. Se lo disattivi, torna alla dimensione che aveva.',
  centreOnly:
    "Un raggio di 0 in una regola comprende solo l'esagono centrale, e nella condizione di un piano del computer niente. Attenzione: «rivela l'area» con un'area così rivela tutta la mappa.",
  repick: 'Indica di nuovo sulla mappa',
  seatNodes: {
    title: 'Luoghi dei giocatori',
    asPlace: 'dove sta il luogo',
    at: '{x}, {y}',
    pick: 'Indica sulla mappa',
    clear: 'Come il luogo',
    banner: 'Indica sulla mappa il luogo di {seat}',
    tip: 'Clicca dove deve stare il luogo di questo giocatore. Quelli degli altri restano dove sono.',
  },
  repickBanners: {
    point: 'Indica sulla mappa il nuovo posto del punto {name}',
    area: "Indica sulla mappa il nuovo centro dell'area {name}",
    square: 'Indica sulla mappa il nuovo centro del quadrato {name}',
  },
  repickTips: {
    point: 'Fai clic sul nuovo posto. Le regole che usano questo punto lo seguono.',
    area: "Fai clic sul nuovo centro o trascina da esso per impostare anche il raggio. Le regole che usano quest'area la seguono.",
    square:
      'Fai clic sul nuovo centro o trascina da esso per impostare anche il mezzo lato. Le regole che usano questo quadrato lo seguono.',
  },
  follows: {
    label: 'Segue un gruppo',
    none: 'resta fermo',
    on: "Il luogo è sempre dov'è il membro di questo gruppo da più tempo sulla mappa. Finché nessuno del gruppo è sulla mappa, un effetto non fa nulla e una condizione non vale.",
    off: 'Scegli un gruppo perché il luogo si muova con esso.',
    taken: 'Una regola sposta questo luogo o un piano del computer lo usa, quindi non può seguire un gruppo.',
  },
  usedBy: 'Usato dalle regole',
  unused: {
    point: 'Nessuna regola usa questo punto.',
    area: "Nessuna regola usa quest'area.",
    square: 'Nessuna regola usa questo quadrato.',
  },
  computer: 'Lo usa anche un piano del computer: {seats}.',
  deleting: {
    titles: {
      point: 'Eliminare il punto {name}?',
      area: "Eliminare l'area {name}?",
      square: 'Eliminare il quadrato {name}?',
    },
    confirms: { point: 'Elimina il punto', area: "Elimina l'area", square: 'Elimina il quadrato' },
    deleted: {
      point: 'Punto {name} eliminato.',
      area: 'Area {name} eliminata.',
      square: 'Quadrato {name} eliminato.',
    },
    lines: plural('Lo usa {count} riga delle regole.', 'Lo usano {count} righe delle regole.'),
    computer: 'Il piano del computer ({seats}) perde questo luogo: il suo campo resterà vuoto.',
  },
} as const satisfies EditorMessages['rules']['places'];
