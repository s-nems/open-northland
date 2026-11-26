import type { EditorMessages } from '../eng/index.js';

/** `one` per il numero 1, `many` per ogni altro; l'italiano non ha `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const places = {
  intro: {
    title: 'Luoghi',
    text: 'Punti, aree e quadrati sono luoghi della mappa con un nome, a cui le regole rimandano. Scegline uno dall’elenco o aggiungine uno nuovo: lo indichi sulla mappa e gli dai un nome.',
  },
  sections: {
    point: { title: 'Punti', label: 'Punti della mappa', none: 'La mappa non ha ancora punti.' },
    area: { title: 'Aree', label: 'Aree della mappa', none: 'La mappa non ha ancora aree.' },
    square: { title: 'Quadrati', label: 'Quadrati della mappa', none: 'La mappa non ha ancora quadrati.' },
  },
  addTips: {
    point: 'Fai clic sulla mappa dove va il punto, poi gli dai un nome.',
    area: 'Fai clic sulla mappa al centro dell’area e trascina per impostare il raggio, poi le dai un nome.',
    square:
      'Fai clic sulla mappa al centro del quadrato e trascina per impostare il mezzo lato, poi gli dai un nome.',
  },
  unnamed: { point: 'Punto senza nome', area: 'Area senza nome', square: 'Quadrato senza nome' },
  names: { point: 'Nome del punto', area: 'Nome dell’area', square: 'Nome del quadrato' },
  where: {
    point: 'x {x}, y {y}',
    area: 'x {x}, y {y}, raggio {range}',
    square: 'x {x}, y {y}, mezzo lato {half}',
  },
  offMap: '{where}, fuori dalla mappa',
  about: 'Il nome lo vede solo l’autore: è così che le frasi delle regole chiamano questo luogo.',
  leads: {
    point:
      'Un punto è un nodo della mappa. Una regola vi mette persone, edifici o forzieri, vi manda persone o vi sposta la vista del giocatore.',
    area: 'Un’area è un centro e un raggio: ogni esagono non più lontano dal centro del raggio, bordo compreso. Una regola controlla chi vi si trova, oppure la scopre.',
    square:
      'Un quadrato è un centro e un mezzo lato: tanti nodi dal centro in ogni direzione. Una regola vi cambia il tempo atmosferico.',
  },
  offMapWarning:
    'Questo luogo è fuori dalla mappa, quindi le regole non vi trovano nulla. Scrivi la posizione o indicalo di nuovo sulla mappa.',
  sizes: { area: 'Raggio', square: 'Mezzo lato' },
  repick: 'Indica di nuovo sulla mappa',
  repickBanners: {
    point: 'Indica sulla mappa il nuovo posto del punto {name}',
    area: 'Indica sulla mappa il nuovo centro dell’area {name}',
    square: 'Indica sulla mappa il nuovo centro del quadrato {name}',
  },
  repickTips: {
    point: 'Fai clic sul nuovo posto. Le regole che usano questo punto lo seguono.',
    area: 'Fai clic sul nuovo centro o trascina da esso per impostare anche il raggio. Le regole che usano quest’area la seguono.',
    square:
      'Fai clic sul nuovo centro o trascina da esso per impostare anche il mezzo lato. Le regole che usano questo quadrato lo seguono.',
  },
  usedBy: 'Regole che lo usano',
  unused: {
    point: 'Nessuna regola usa questo punto.',
    area: 'Nessuna regola usa quest’area.',
    square: 'Nessuna regola usa questo quadrato.',
  },
  computer: 'Lo usa anche un piano del computer: {seats}.',
  deleting: {
    titles: {
      point: 'Eliminare il punto {name}?',
      area: 'Eliminare l’area {name}?',
      square: 'Eliminare il quadrato {name}?',
    },
    confirms: { point: 'Elimina il punto', area: 'Elimina l’area', square: 'Elimina il quadrato' },
    deleted: {
      point: 'Punto {name} eliminato.',
      area: 'Area {name} eliminata.',
      square: 'Quadrato {name} eliminato.',
    },
    lines: counted('Lo usa {count} riga delle regole.', 'Lo usano {count} righe delle regole.'),
    computer: 'Il piano del computer ({seats}) perde questo luogo: il suo campo resterà vuoto.',
  },
} as const satisfies EditorMessages['rules']['places'];
