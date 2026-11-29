import type { EditorMessages } from '../eng/index.js';

/** `one` per il numero 1, `many` per ogni altro; l'italiano non ha `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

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
      name: 'Point',
      hint: 'One node: a rule places, sends or turns the view there.',
    },
    area: {
      name: 'Area',
      hint: 'A circle round a centre: a rule checks who stands in it, or uncovers it.',
    },
    square: {
      name: 'Square',
      hint: 'A square round a centre: a rule changes the weather in it.',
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
    'From 0. A rule reaches the hexes no farther than the size; a computer plan’s condition and a tint reach a little less.',
  wholeMap: 'Whole map',
  wholeMapValue: 'whole map',
  wholeMapTip:
    'The place reaches every hex of the map wherever its centre lies. Switched off, it gets back the size it had.',
  centreOnly:
    'A range of 0 holds the centre hex alone in a rule, and nothing in a computer plan’s condition. Careful: "reveal area" reveals the whole map for such an area.',
  repick: 'Indica di nuovo sulla mappa',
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
    lines: counted('Lo usa {count} riga delle regole.', 'Lo usano {count} righe delle regole.'),
    computer: 'Il piano del computer ({seats}) perde questo luogo: il suo campo resterà vuoto.',
  },
} as const satisfies EditorMessages['rules']['places'];
