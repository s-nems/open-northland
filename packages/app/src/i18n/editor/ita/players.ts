import type { EditorMessages } from '../eng/index.js';

/** `one` for the count 1, `many` for every other; Italian has no `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const players = {
  name: 'Giocatori',
  summary: 'Chi gioca, con che cosa e dove comincia.',
  notBuilt:
    "Il posizionamento delle partenze, le dotazioni, le persone, gli edifici e le scorte di una partenza e l'eliminazione di un giocatore sono ancora in costruzione. Per ora un giocatore parte dove la mappa ha già il suo quartier generale o la sua prima unità.",
  seat: 'giocatore {seat} ({name})',
  seatStart: 'Giocatore {seat} ({name})',
  missingSeat: 'non sulla mappa',
  objects: counted('{count} oggetto', '{count} oggetti'),
  ending: {
    line: 'Come finisce la partita:',
    trail: 'Come finisce la partita',
    waiting: '{choice}, in attesa dei giocatori',
    change: 'Cambia nelle Regole',
    choices: {
      eliminate: "L'ultimo sulla mappa",
      eliminateScenario: 'Sconfiggere i rivali',
      goods: 'Merci',
      inhabitants: 'Abitanti',
      soldiers: 'Soldati',
      timeLimit: 'Limite di tempo',
      ownRules: 'Regole proprie',
    },
  },
  tabs: {
    roster: 'Giocatori e partenze',
    teams: 'Squadre e atteggiamenti',
    room: 'Impostazioni della stanza',
  },
  tabsLabel: 'Parti della fase Giocatori',
  empty: {
    question: 'Quanti giocatori?',
    countLabel: counted('{count} giocatore', '{count} giocatori'),
    note: 'Un clic crea i giocatori nei colori della lobby. Il loro numero lo cambi dopo.',
    skirmish: 'In una schermaglia decide la stanza chi gioca quale giocatore e con quale tribù.',
    scenario:
      'In uno scenario il primo giocatore riceve il controllo «{human}», gli altri «{computer}». Lo cambi nella lista.',
  },
  add: 'Aggiungi giocatore',
  addFull: 'Una mappa contiene al massimo 16 giocatori, numeri da 0 a 15.',
  count: {
    missing: counted(
      'Senza punto di partenza: {count} giocatore. Il gioco non carica ancora una mappa così.',
      'Senza punto di partenza: {count} giocatori. Il gioco non carica ancora una mappa così.',
    ),
    started: 'Ogni giocatore che una persona può prendere ha dove cominciare.',
    noPerson: 'Nessun giocatore ha il controllo «{human}»: uno scenario ne ha bisogno di uno.',
    inGame: counted(
      'In partita: {count} giocatore, chiusi: {closed}.',
      'In partita: {count} giocatori, chiusi: {closed}.',
    ),
    numbers: 'Il numero sul colore è il numero del giocatore nello script, contato da 0.',
  },
  skirmishTribe:
    "La stanza permette di giocare ogni giocatore con un'altra civiltà, quindi qui la tribù è solo la scelta da cui la stanza parte.",
  controls: {
    room: 'Decide la stanza',
    closed: 'Chiuso',
    details: {
      human: 'lo gioca una persona',
      computer: 'nella lobby «{mapAi}»: lo gioca il computer del gioco',
      mapAi: 'nella lobby «{mapAi}»: il computer secondo il piano della mappa',
      room: 'una persona o il computer, come decide la stanza',
      closed: 'non è né in partita né nella lobby',
    },
    says: {
      human: 'Questo giocatore lo gioca una persona: nella lobby è il posto che un giocatore occupa.',
      computer:
        'Nessuno può prendere questo giocatore. Lo gioca il computer del gioco, e la lobby lo mostra come «{mapAi}».',
      mapAi:
        'Nessuno può prendere questo giocatore. Lo gioca il computer secondo il piano della mappa, e la lobby lo mostra come «{mapAi}».',
      room: 'Una persona può prendere questo giocatore. Se nessuno lo prende, lo gioca «{computer}», e la stanza può anche scegliere «{absent}».',
      idle: 'Nessuno può prendere questo giocatore e il computer non lo gioca: la lobby lo mostra come «{idle}».',
    },
  },
  row: {
    number: 'Numero del giocatore nello script: {seat}. Colore nella lobby: {colour}.',
    numberClosed: 'Numero del giocatore nello script: {seat}. Colore nella lobby: {colour}. Chiuso.',
    nameLabel: 'Nome del giocatore {seat}',
    namePlaceholder: '{colour} (senza nome)',
    colourLabel: 'Colore del giocatore {seat}',
    colourSwap: "ce l'ha il giocatore {seat}: si scambiano",
    tribeLabel: 'Tribù del giocatore {seat}',
    controlLabel: 'Controllo del giocatore {seat}',
    teamLabel: 'Squadra del giocatore {seat}',
    start: 'partenza {x}, {y}',
    startHidden: 'partenza {x}, {y} · nascosta',
    startTip: 'Mostra la partenza sulla mappa',
    startHiddenTip: 'La partenza è salvata ma nascosta sulla mappa. Un clic mostra il punto.',
    noStart: 'senza partenza',
    monsterTip: 'Una tribù di mostri di una mappa convertita resta come la mappa la ha.',
    closedLine: 'Chiuso: non è né in partita né nella lobby.',
    closedHolds: ' Sulla mappa ha: {objects}. Niente di tutto questo nasce, e la mappa non lo mostra.',
    closedSkirmish: '«{closed}» spegne il giocatore per sempre. Perché decida la stanza, scegli «{room}».',
    blankName:
      'Solo spazi non sono un nome. Svuota il campo perché il giocatore porti il nome del suo colore.',
    bansMoved: counted(
      '{count} divieto della mappa è passato alla tribù {tribe}.',
      '{count} divieti della mappa sono passati alla tribù {tribe}.',
    ),
    liftsStale: counted(
      '{count} regola li toglie per la tribù {tribe}, quindi non li toglie più.',
      '{count} regole li tolgono per la tribù {tribe}, quindi non li tolgono più.',
    ),
    gap: 'Il numero {seat} è libero. I numeri non cambiano.',
  },
  team: {
    none: 'nessuna squadra',
    with: 'nuova squadra con: {player}',
    formed: 'Nuova squadra: {players}.',
    broken: 'Squadra sciolta: {players}.',
    renumbered: 'Le squadre hanno ora altri numeri.',
  },
  toasts: {
    planRemoved: '{player}: il controllo «{computer}» ha tolto il piano del computer. Annulla lo riporta.',
    closed:
      '{player} è chiuso: non è né in partita né nella lobby. Ciò che possiede è sparito dalla vista della mappa, ma resta salvato.',
    demoted: '{player} ha ora il controllo «{control}»: uno scenario ha una sola persona.',
    reopened: '{player} è di nuovo in partita: {control}.',
  },
  detail: {
    heading: 'Partenza: {player}',
    pick: 'Scegli un giocatore nella lista per stabilire con che cosa comincia.',
    closed: {
      title: 'Questo giocatore è chiuso.',
      text: 'Non è né in partita né nella lobby, e la stanza non può aprirlo.',
      holds:
        'Sulla mappa ha: {objects}. Niente di tutto questo nasce in partita, quindi nemmeno la vista della mappa lo mostra.',
      nothing: 'Non ha ancora niente sulla mappa.',
      kept: 'Partenza, dotazione, atteggiamenti e regole restano salvati e tornano quando lo apri.',
      open: 'Apri il giocatore ({control})',
    },
    advanced: {
      title: 'Per esperti',
      neverDies: 'Non esce mai dal gioco',
      neverDiesNote:
        'Il gioco non conta mai questo giocatore come sconfitto e lo esclude dai rivali da sconfiggere.',
      hidden: 'Nascosto nella lista dei giocatori',
      hiddenNote: 'La scheda della mappa e la lobby non elencano questo giocatore, e nessuno può prenderlo.',
      hiddenNoLobby:
        'Questa mappa non ha una tabella della lobby, quindi niente nel gioco nasconde il giocatore per questa impostazione.',
      hiddenScenario:
        "Nessuno sceglie i giocatori di uno scenario in una lobby, quindi non c'è un elenco da cui nasconderlo.",
      key: 'Chiave nello script: {key}',
    },
  },
  papers: {
    title: 'Documenti',
    none: 'Il giocatore comincia senza documenti.',
    add: 'Aggiungi un documento…',
    addHouse: 'Piazza un edificio…',
    addStockedHouse: 'Piazza un edificio e riempine il magazzino…',
    placeHouse: 'Piazza {house}',
    placeStockedHouse: 'Piazza {house} e riempine il magazzino',
    houseLabel: 'Edificio del documento: {paper}',
    converted: 'da una mappa convertita; il gioco mostra questo documento e non ne fa nulla',
    remove: 'Rimuovi: {paper}',
    full: 'Un giocatore ha al massimo {max} documenti.',
    note: "Un documento erige subito e gratis un edificio finito. Il giocatore ha questi documenti dall'inizio della partita, al massimo {max}. Una stanza può disattivare i documenti con la sua impostazione «{papers}».",
  },
  bans: {
    title: 'Divieti della mappa',
    none: 'La mappa non vieta niente a questo giocatore.',
    kinds: { job: 'Professioni', house: 'Edifici', good: 'Prodotti' },
    otherTribe: '{name} [tribù: {tribe}]',
    remove: 'Togli il divieto: {name}',
    allowedRows: 'Righe «permesso» della mappa, che non vietano niente: {count}',
    add: 'Aggiungi un divieto…',
    note: 'Una professione vietata la gente del giocatore non la impara, un edificio vietato il giocatore non lo erige e un prodotto vietato le sue botteghe non lo fanno, finché una regola non toglie il divieto («togli il divieto della mappa»).',
    noLifting: 'Nessuna regola toglie i divieti di questo giocatore.',
    lifting: counted(
      '{count} regola toglie i divieti di questo giocatore:',
      '{count} regole tolgono i divieti di questo giocatore:',
    ),
    joiner: ', ',
    more: counted(' e altre {count}', ' e altre {count}'),
    rule: '#{number} «{label}»',
    ruleNumber: '#{number}',
  },
  teams: {
    title: 'Squadre',
    note: "I giocatori di una squadra sono amichevoli l'uno verso l'altro e vincono insieme.",
    empty: 'Prima aggiungi i giocatori, in «Giocatori e partenze».',
    closedTag: 'chiuso',
    closedNote: 'Un giocatore chiuso conserva squadra e atteggiamenti. Avranno effetto quando lo apri.',
    attitudes: 'Atteggiamenti',
    skirmishNote:
      "In una schermaglia decidono le squadre: i giocatori di squadre diverse cominciano ostili, e durante la partita lo cambia la diplomazia. La tabella degli atteggiamenti c'è nello scenario, dove si sa già chi gioca chi.",
    gridNote:
      "L'atteggiamento all'inizio della partita. La riga dice chi, la colonna verso chi. Le regole possono cambiarlo dopo.",
    gridLabel: 'Atteggiamenti tra i giocatori',
    corner: 'chi ↓ verso chi →',
    cell: '{from} verso {to}: {stance}',
    cellTeam: '(stessa squadra)',
    letters: { friend: 'A', neutral: 'N', enemy: 'O' },
    pickPair: "Fai clic su una casella della tabella per cambiare l'atteggiamento di quella coppia.",
    inTeam:
      '{a} e {b} sono nella stessa squadra. Ogni atteggiamento diverso da amichevole in entrambi i sensi scioglie la squadra.',
    pair: '{a} e {b}',
    direction: '{from} verso {to}',
    bothWays: 'in entrambi i sensi',
    bothWaysNote: "Come l'azione della regola «imposta l'atteggiamento … in entrambi i sensi».",
    locks: {
      title: 'Blocchi di questa coppia',
      counted: 'Blocchi di questa coppia ({count})',
      key: 'Chiave nello script: {key}',
      notChangeable: 'I giocatori non possono cambiare questo atteggiamento',
      hide: 'Nascondi questa coppia nella finestra {diplomacy}',
      hideDetails: "Senza i pulsanti dell'atteggiamento",
      notes: {
        notChangeable:
          "La finestra {diplomacy} dice «{blocked}»; una regola può ancora cambiare l'atteggiamento.",
        hide: "I due giocatori non si vedono l'un l'altro nella finestra {diplomacy}.",
        hideDetails:
          "La finestra {diplomacy} mostra la coppia senza i pulsanti che cambiano l'atteggiamento.",
      },
      firstSeen:
        'Dalla mappa convertita: nessun messaggio quando i due si vedono per la prima volta. Il gioco non legge questa riga.',
      note: 'Un blocco vale per la coppia in entrambi i sensi, anche quando gli atteggiamenti sono impostati separatamente.',
    },
  },
  room: {
    fixedColours: 'Colori della mappa',
    fixedColoursTip: 'Chiave nello script: playerfixcolors',
    fixedColoursOn:
      'La scelta dei colori nella stanza è bloccata: ogni giocatore tiene il colore della sua riga.',
    fixedColoursOff:
      'La stanza lascia che i giocatori cambino colore. Se lo attivi, la scelta si blocca e ogni giocatore tiene il colore della sua riga.',
    roomChoice: 'Decide la stanza',
    oreNote: 'La stanza apre la mappa con questo valore e può cambiarlo.',
    others:
      'Ogni altra impostazione («{map}», «{fog}», «{progression}» e le altre) la sceglie la stanza; la mappa non può bloccarne nessuna.',
  },
  steps: {
    addPlayers: 'aggiunta di giocatori ({count})',
    addPlayer: 'aggiunta del giocatore {seat}',
    colour: 'colore del giocatore {seat}',
    name: 'nome del giocatore {seat}',
    tribe: 'tribù del giocatore {seat}',
    control: 'controllo del giocatore {seat}',
    team: 'squadra del giocatore {seat}',
    stance: 'atteggiamento dei giocatori {from} e {to}',
    bothWays: 'atteggiamento dei giocatori {a} e {b}: in entrambi i sensi',
    lock: "blocco dell'atteggiamento dei giocatori {a} e {b}",
    neverDies: 'il giocatore {seat} non esce mai dal gioco',
    hideInMenu: 'giocatore {seat} nascosto nella lista dei giocatori',
    paper: 'documento alla partenza: giocatore {seat}',
    ban: 'divieto della mappa: giocatore {seat}',
    unban: 'divieto della mappa tolto: giocatore {seat}',
    start: 'partenza del giocatore {seat}',
    moveStart: 'spostamento della partenza del giocatore {seat}',
    kit: 'dotazione iniziale: giocatore {seat}',
    people: 'persone alla partenza: giocatore {seat}',
    stock: 'scorte alla partenza: giocatore {seat}',
    buildings: 'edifici alla partenza: giocatore {seat}',
    copyStart: 'copia della partenza del giocatore {seat}',
    oreYield: 'impostazione della stanza: giacimenti',
    fixedColours: 'colori della mappa',
  },
} as const satisfies EditorMessages['players'];
