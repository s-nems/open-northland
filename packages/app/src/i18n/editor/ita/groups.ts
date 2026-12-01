import type { EditorMessages } from '../eng/index.js';

/** `one` per il numero 1, `many` per ogni altro; l'italiano non ha `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const groups = {
  intro: {
    title: 'Gruppi',
    text: "Un gruppo è un insieme con un nome di persone, edifici, veicoli o animali di cui parlano le regole: una regola manda avanti un gruppo, lo conta o controlla se qualcuno di esso è vivo. Scegli un gruppo dall'elenco o aggiungine uno nuovo.",
  },
  sections: {
    people: {
      title: 'Persone',
      none: 'La mappa non ha ancora gruppi di persone.',
    },
    buildings: {
      title: 'Edifici',
      none: 'La mappa non ha ancora gruppi di edifici.',
    },
    vehicles: {
      title: 'Veicoli',
      none: 'La mappa non ha ancora gruppi di veicoli.',
    },
    animals: {
      title: 'Animali',
      none: 'La mappa non ha ancora gruppi di animali.',
    },
  },
  addMenu: {
    people: {
      name: 'Gruppo di persone',
      hint: 'Le regole le mandano avanti, le contano o controllano che siano vive.',
    },
    buildings: {
      name: 'Gruppo di edifici',
      hint: 'Le regole li contano, vi aggiungono merci o controllano che siano in piedi.',
    },
    vehicles: {
      name: 'Gruppo di veicoli',
      hint: 'Le regole li mandano avanti o controllano che ci siano.',
    },
    animals: {
      name: 'Gruppo di animali',
      hint: 'Le regole li contano o controllano che siano vivi.',
    },
  },
  name: 'Nome del gruppo',
  unnamed: 'Gruppo senza nome',
  emptyAtStart: "vuoto all'inizio, lo riempiono le regole",
  empty: "vuoto all'inizio",
  about: "Il nome lo vede solo l'autore: è così che le frasi delle regole chiamano questo gruppo.",
  leads: {
    people:
      'Fanno parte del gruppo le persone poste sulla mappa che indichi qui e quelle che crea una regola con il campo «gruppo». Una regola le manda avanti, le conta o controlla se sono vive.',
    buildings:
      'Fanno parte del gruppo gli edifici posti sulla mappa che indichi qui e quelli che costruisce una regola con il campo «gruppo». Una regola li conta, vi aggiunge merci o controlla se sono in piedi.',
    vehicles:
      'Fanno parte del gruppo i veicoli posti sulla mappa che indichi qui e quelli che crea una regola con il campo «gruppo». Una regola li manda avanti o controlla se ci sono.',
    animals:
      'Fanno parte del gruppo gli animali posti sulla mappa che indichi qui e quelli che crea una regola con il campo «gruppo». Una regola li conta o controlla se sono vivi.',
  },
  members: {
    people: counted('Sulla mappa: {count} persona.', 'Sulla mappa: {count} persone.'),
    buildings: counted('Sulla mappa: {count} edificio.', 'Sulla mappa: {count} edifici.'),
    vehicles: counted('Sulla mappa: {count} veicolo.', 'Sulla mappa: {count} veicoli.'),
    animals: counted('Sulla mappa: {count} animale.', 'Sulla mappa: {count} animali.'),
  },
  nobody: {
    people: 'Sulla mappa nessuno fa parte di questo gruppo.',
    buildings: 'Sulla mappa niente fa parte di questo gruppo.',
    vehicles: 'Sulla mappa niente fa parte di questo gruppo.',
    animals: 'Sulla mappa niente fa parte di questo gruppo.',
  },
  filled: 'Lo riempiranno le regole.',
  pickNote: {
    people:
      'Fai clic sulla mappa su chi deve far parte del gruppo; un clic su qualcuno del gruppo lo toglie. Esc termina.',
    buildings:
      'Fai clic sulla mappa su ciò che deve far parte del gruppo; un clic su qualcosa del gruppo lo toglie. Esc termina.',
    vehicles:
      'Fai clic sulla mappa su ciò che deve far parte del gruppo; un clic su qualcosa del gruppo lo toglie. Esc termina.',
    animals:
      'Fai clic sulla mappa su ciò che deve far parte del gruppo; un clic su qualcosa del gruppo lo toglie. Esc termina.',
  },
  emptyGroup: 'Togli tutti dal gruppo',
  emptied: 'Il gruppo {group} non ha più nessuno sulla mappa.',
  sharedNumber: 'Il n. {number} lo porta anche il gruppo {other}: il gioco non li distingue.',
  usedBy: 'Usato dalle regole',
  unused: 'Nessuna regola usa questo gruppo.',
  computer: 'Lo usa anche un piano del computer: {seats}.',
  deleting: {
    title: 'Eliminare il gruppo {name}?',
    confirm: 'Elimina il gruppo',
    deleted: 'Gruppo {name} eliminato.',
    lines: counted('Lo usa {count} riga delle regole.', 'Lo usano {count} righe delle regole.'),
    members: counted(
      '{count} membro sulla mappa resterà senza gruppo.',
      '{count} membri sulla mappa resteranno senza gruppo.',
    ),
    views: counted(
      '{count} vista della mappa nei briefing mostra questo gruppo: sparisce insieme a esso.',
      '{count} viste della mappa nei briefing mostrano questo gruppo: spariscono insieme a esso.',
    ),
    moves: counted(
      '{count} spostamento della telecamera nei briefing porta a questo gruppo: sparisce insieme a esso.',
      '{count} spostamenti della telecamera nei briefing portano a questo gruppo: spariscono insieme a esso.',
    ),
    computer: 'Il piano del computer ({seats}) perde questo gruppo.',
  },
} as const satisfies EditorMessages['rules']['groups'];
