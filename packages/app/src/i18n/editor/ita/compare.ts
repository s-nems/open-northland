import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

/** Le parole di „Porównanie startów” nella fase Gracze. */
export const compareWords = {
  open: 'Confronta le partenze',
  title: 'Confronta le partenze',
  subtitle: "Con che cosa parte ogni giocatore e che cosa c'è entro {radius} esagoni dalla sua partenza.",
  back: "Torna all'elenco dei giocatori",
  radius: 'Raggio dei dintorni in esagoni',
  rest: 'Posti che nessuna persona può prendere',
  empty: 'Non ci sono ancora giocatori da confrontare.',
  player: 'Giocatore',
  columns: {
    people: 'Persone',
    buildings: 'Edifici',
    goods: 'Scorte',
    room: 'Spazio per costruire',
    trees: 'Alberi',
    stone: 'Pietra',
    deposits: 'Giacimenti',
    fish: 'Pesci',
    rival: 'Al rivale più vicino',
  },
  tips: {
    people: 'Tutte le persone che il giocatore ha sulla mappa.',
    buildings: 'Tutti gli edifici che il giocatore ha sulla mappa, quartier generale compreso.',
    goods:
      'Le merci negli edifici, nei carri e nelle navi della partenza; per un giocatore senza quartier generale, in tutti i suoi edifici, carri e navi.',
    room: 'Il terreno intorno alla partenza su cui ora può sorgere un edificio. Alberi, rocce ed edifici lo occupano.',
    trees:
      'Alberi intorno alla partenza che un taglialegna abbatte per il legno. Cespugli, funghi, erbe e grano non contano.',
    stone: 'Quanta pietra danno le rocce intorno alla partenza.',
    deposits:
      'Quanto ferro, oro e argilla hanno i giacimenti intorno alla partenza. Ogni merce si confronta a parte: il segno dice di quale un giocatore ha meno o non ne ha affatto.',
    fish: 'Quanti pesci hanno i banchi intorno alla partenza.',
    rival:
      "Passi a piedi fino al rivale più vicino, aggirando l'acqua e ciò che sta in mezzo. Un rivale è un nemico (fino al suo quartier generale o, senza, al suo edificio o alla sua persona più vicina) o un giocatore neutrale con quartier generale (fino a esso); mai un alleato.",
  },
  room: forms('{count} casella', '{count} caselle', '{count} caselle'),
  hexes: forms('{count} esagono', '{count} esagoni', '{count} esagoni'),
  rival: 'rivale: {player}',
  noRival: 'nessun rivale',
  noRoute: 'a piedi non ci arriva',
  straight: "{hexes} in linea d'aria, rivale: {player}",
  goodsJoiner: ' · ',
  good: '{good} {units}',
  goodMissing: '{good}: assente',
  goodLowest: '{good}: il minimo',
  lowest: 'il minimo',
  nearest: 'il più vicino',
  closed: 'Chiuso: non è in partita.',
  noStart: 'Senza partenza.',
  place: 'Posiziona la partenza',
  pick: 'Mostra questa partenza sulla mappa',
  position: '{hx}, {hy}',
  unitsPosition: 'partenza senza quartier generale, {hx}, {hy}',
  note: 'Il segnale di avviso indica il valore più basso di una colonna solo se è inferiore a {share} del valore centrale della colonna (metà dei giocatori ha di più, metà di meno). Si confrontano solo i posti che una persona può prendere; gli altri hanno numeri senza segnali, e se nessuna persona può prendere un posto, si confrontano tutti. Un rivale è un nemico, oppure un giocatore neutrale con un quartier generale, anche senza atteggiamento salvato; mai un alleato. È un consiglio, non un errore: una mappa squilibrata può essere voluta.',
} as const satisfies EditorMessages['players']['compare'];
