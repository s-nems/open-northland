import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const ending = {
  waiting: 'in attesa dei giocatori',
  unwritten: 'non scritta',
  byRules: 'decidono le regole della mappa',
  byLastStanding: "fino all'ultimo sulla mappa",
  more: 'Dettagli',
  less: 'Chiudi',
  noWin: 'Nessuna regola dà la vittoria. Il gioco carica comunque la mappa.',
  detail: {
    lastStanding:
      "Vince l'ultimo giocatore o l'ultima squadra rimasta sulla mappa. Ci pensa il gioco stesso, quindi l'editor non scrive nulla.",
    rivals: 'Vince {human} quando sono eliminati: {rivals}.',
    otherHumans:
      'Vince solo {human}. Gli altri giocatori guidati da una persona contano come rivali: {others}.',
    goodsRow:
      'Vince chi per primo raccoglie {goods}. È una riga della tabella degli obiettivi della mappa, non una regola.',
    goodsRule: 'Vince {human} quando raccoglie {goods}.',
    goodsItem: '{amount} × {good}',
    peopleRow:
      'Vince chi per primo ha {people}. È una riga della tabella degli obiettivi della mappa, non una regola.',
    peopleRule: 'Vince {human} quando ha {people}.',
    timeWon: 'Dopo {time} di gioco {human} vince.',
    timeLost: 'Dopo {time} di gioco {human} perde e tutte le regole si spengono.',
    ownRules: "Decidono l'esito le tue regole con le azioni «vince» e «perde».",
    written: "L'editor l'ha scritto come regola normale nella cartella {folder}.",
    writtenRules: "L'editor l'ha scritto come regole normali nella cartella {folder}.",
    edited:
      "Le regole nella cartella {folder} differiscono da ciò che l'editor scriverebbe ora per i giocatori sulla mappa: le hai cambiate tu, oppure sono cambiati i giocatori.",
    editedRows:
      "Hai cambiato le righe della tabella degli obiettivi che chiudono la partita dopo che l'editor le ha scritte.",
    waits:
      "Prima aggiungi i giocatori: uno guidato da una persona e un suo rivale. L'editor scriverà la regola «{choice}» quando saranno sulla mappa.",
    openPlayers: 'Apri la fase Giocatori',
    verdictRules:
      'Le regole di questa mappa annunciano una vittoria, quindi il gioco non aggiunge la sua regola «Ultimo sulla mappa»: decidono queste regole.',
    noVerdictRules:
      'Nessuna regola annuncia una vittoria e nessuna riga della tabella degli obiettivi conta merci o persone, quindi il gioco chiude la partita con la sua regola «Ultimo sulla mappa».',
    allies: "Non devono essere eliminati quelli che all'inizio sono amichevoli con {human}: {allies}.",
    unwritten: "La regola di questa fine non è scritta: hai annullato la scrittura dell'editor.",
    write: 'Scrivi la regola',
    mainBuildingSkirmish:
      "Un giocatore perde quando cade il suo edificio principale. Vince l'ultimo giocatore o l'ultima squadra rimasta sulla mappa.",
    mainBuildingLoses: '{human} perde quando cade il suo edificio principale.',
    mainBuildingWins: '{human} vince quando cadono gli edifici principali di questi rivali: {rivals}.',
    withoutBuilding: 'Senza edificio principale: {seats}.',
    mainBuildingNoWin: 'Nessun rivale ha un edificio principale, quindi questo finale non dà la vittoria.',
  },
  inhabitants: plural('{count} abitante', '{count} abitanti'),
  soldiers: plural('{count} soldato', '{count} soldati'),
  fields: {
    amount: 'Quanti',
    goods: 'Merci, tutte insieme',
    addGood: 'Aggiungi una merce…',
    removeGood: 'Rimuovi: {name}',
    people: 'Chi',
    inhabitants: 'abitanti',
    soldiers: 'soldati',
    time: 'Dopo',
    outcome: 'Allora il giocatore',
    won: 'vince',
    lost: 'perde',
    buildings: 'Edificio principale di ogni giocatore',
    noBuilding: 'nessuno',
    building: '{house} in {x}, {y}: {seat}',
    pick: 'Indica un edificio sulla mappa',
    pickMouse: "sceglie l'edificio",
    pickTip: "L'edificio di qualsiasi giocatore: i giocatori che ne condividono uno perdono insieme.",
    banner: "Fai clic sulla mappa sull'edificio principale per {seat}",
    notBuilding: "Lì non c'è nessun edificio. Fai clic su un edificio o premi Esc.",
    group: 'Edificio principale: {seat}',
  },
  ask: {
    title: 'Che fare con le regole nella cartella {folder}?',
    rowsTitle: 'Che fare con le righe cambiate della tabella degli obiettivi?',
    text: "Le regole che contiene differiscono da ciò che l'editor scriverebbe ora per i giocatori sulla mappa: le hai cambiate tu, oppure sono cambiati i giocatori. Puoi tenerle come regole tue: restano e continuano a funzionare accanto alla nuova fine. Oppure eliminarle con la fine precedente. Annulla (Ctrl + Z) riporta tutto.",
    keep: 'Tienile come mie regole',
    remove: 'Elimina queste regole',
    cancel: 'Annulla',
  },
  removed: 'La cartella {folder} è sparita con la fine precedente.',
  emptied: plural(
    "{count} riga di un'altra regola che la nominava ora è vuota.",
    '{count} righe di altre regole che la nominavano ora sono vuote.',
  ),
  emptiedRules: plural(
    "{count} riga di un'altra regola nominava una regola che il finale non scrive più e ora è vuota.",
    '{count} righe di altre regole nominavano regole che il finale non scrive più e ora sono vuote.',
  ),
  rowsRemoved: plural(
    '{count} riga è sparita dalla tabella degli obiettivi.',
    '{count} righe sono sparite dalla tabella degli obiettivi.',
  ),
  pending:
    "Ora la mappa ha i suoi giocatori, quindi l'editor ha scritto la regola di fine partita nella cartella {folder}.",
  pendingAgain:
    "I giocatori sulla mappa sono cambiati, quindi l'editor ha riscritto la regola di fine partita.",
  pendingAgainBuildings:
    "I giocatori o i loro edifici principali sono cambiati, quindi l'editor ha riscritto le regole di fine partita.",
  groupsFull:
    'La mappa ha già tutti i gruppi che può contenere, quindi un edificio principale non ottiene un gruppo suo.',
  moved: plural(
    '{count} edificio ha lasciato il suo gruppo per uno tutto suo, che la fine della partita sorveglia.',
    '{count} edifici hanno lasciato i loro gruppi per gruppi tutti loro, che la fine della partita sorveglia.',
  ),
} as const satisfies EditorMessages['rules']['ending'];
