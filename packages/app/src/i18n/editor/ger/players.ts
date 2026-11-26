import type { EditorMessages } from '../eng/index.js';

/** `one` for the count 1, `many` for every other; German has no `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

export const players = {
  name: 'Spieler',
  summary: 'Wer spielt, womit und wo er beginnt.',
  notBuilt:
    'Starts setzen, die Ausstattungen, Leute, Gebäude und Vorräte eines Starts und das Löschen eines Spielers sind noch im Bau. Vorerst beginnt ein Spieler dort, wo die Karte schon sein Hauptquartier oder seine erste Einheit hat.',
  seat: 'Spieler {seat} ({name})',
  seatStart: 'Spieler {seat} ({name})',
  missingSeat: 'nicht auf der Karte',
  objects: counted('{count} Objekt', '{count} Objekte'),
  ending: {
    line: 'Wie das Spiel endet:',
    trail: 'Wie das Spiel endet',
    waiting: '{choice}, wartet auf Spieler',
    change: 'In den Regeln ändern',
    choices: {
      eliminate: 'Der Letzte auf der Karte',
      eliminateScenario: 'Die Rivalen besiegen',
      goods: 'Waren',
      inhabitants: 'Einwohner',
      soldiers: 'Soldaten',
      timeLimit: 'Zeitlimit',
      ownRules: 'Eigene Regeln',
    },
  },
  tabs: { roster: 'Spieler und Starts', teams: 'Teams und Verhältnisse', room: 'Raumeinstellungen' },
  tabsLabel: 'Teile der Stufe Spieler',
  empty: {
    question: 'Wie viele Spieler?',
    countLabel: counted('{count} Spieler', '{count} Spieler'),
    note: 'Ein Klick legt die Spieler in den Farben der Lobby an. Ihre Zahl kannst du später ändern.',
    skirmish: 'Im Gefecht entscheidet der Raum, wer welchen Spieler spielt und mit welchem Stamm.',
    scenario:
      'Im Szenario bekommt der erste Spieler die Steuerung „{human}”, die anderen „{computer}”. Das änderst du in der Liste.',
  },
  add: 'Spieler hinzufügen',
  addFull: 'Eine Karte fasst höchstens 16 Spieler, Nummern 0 bis 15.',
  count: {
    missing: counted(
      'Ohne Startplatz: {count} Spieler. Eine solche Karte lädt das Spiel noch nicht.',
      'Ohne Startplatz: {count} Spieler. Eine solche Karte lädt das Spiel noch nicht.',
    ),
    started: 'Jeder Spieler, den ein Mensch übernehmen kann, hat einen Startplatz.',
    noPerson: 'Kein Spieler hat die Steuerung „{human}”: ein Szenario braucht einen.',
    inGame: counted(
      'Im Spiel: {count} Spieler, geschlossen: {closed}.',
      'Im Spiel: {count} Spieler, geschlossen: {closed}.',
    ),
    numbers: 'Die Zahl auf der Farbe ist die Nummer des Spielers im Skript, ab 0 gezählt.',
  },
  skirmishTribe:
    'Der Raum lässt jeden Spieler als andere Zivilisation spielen, der Stamm ist hier also nur die Wahl, mit der der Raum beginnt.',
  controls: {
    room: 'Der Raum entscheidet',
    closed: 'Geschlossen',
    details: {
      human: 'ein Mensch spielt ihn',
      computer: 'in der Lobby „{mapAi}”: der Computer des Spiels spielt ihn',
      mapAi: 'in der Lobby „{mapAi}”: der Computer nach dem Plan der Karte',
      room: 'ein Mensch oder der Computer, wie der Raum entscheidet',
      closed: 'nicht im Spiel und nicht in der Lobby',
    },
    says: {
      human: 'Ein Mensch spielt diesen Spieler: In der Lobby ist das der Platz, den ein Spieler einnimmt.',
      computer:
        'Niemand kann diesen Spieler übernehmen. Der Computer des Spiels spielt ihn, und die Lobby zeigt ihn als „{mapAi}”.',
      mapAi:
        'Niemand kann diesen Spieler übernehmen. Der Computer spielt ihn nach dem Plan der Karte, und die Lobby zeigt ihn als „{mapAi}”.',
      room: 'Ein Mensch kann diesen Spieler übernehmen. Tut es niemand, spielt ihn „{computer}”, und der Raum kann auch „{absent}” wählen.',
      idle: 'Niemand kann diesen Spieler übernehmen, und der Computer spielt ihn nicht: Die Lobby zeigt ihn als „{idle}”.',
    },
  },
  row: {
    number: 'Nummer des Spielers im Skript: {seat}. Farbe in der Lobby: {colour}.',
    numberClosed: 'Nummer des Spielers im Skript: {seat}. Farbe in der Lobby: {colour}. Geschlossen.',
    nameLabel: 'Name von Spieler {seat}',
    namePlaceholder: '{colour} (ohne Namen)',
    colourLabel: 'Farbe von Spieler {seat}',
    colourSwap: 'Spieler {seat} hat sie: sie tauschen',
    tribeLabel: 'Stamm von Spieler {seat}',
    controlLabel: 'Steuerung von Spieler {seat}',
    teamLabel: 'Team von Spieler {seat}',
    start: 'Start {x}, {y}',
    startHidden: 'Start {x}, {y} · verborgen',
    startTip: 'Start auf der Karte zeigen',
    startHiddenTip: 'Der Start ist gespeichert, aber auf der Karte verborgen. Klicken zeigt die Stelle.',
    noStart: 'ohne Start',
    monsterTip: 'Ein Monsterstamm einer umgewandelten Karte bleibt, wie die Karte ihn hat.',
    closedLine: 'Geschlossen: nicht im Spiel und nicht in der Lobby.',
    closedHolds: ' Auf der Karte hat er: {objects}. Nichts davon entsteht, und die Karte zeigt es nicht.',
    closedSkirmish:
      '„{closed}” schaltet den Spieler für immer ab. Damit der Raum entscheidet, wähle „{room}”.',
    blankName:
      'Leerzeichen allein sind kein Name. Leere das Feld, damit der Spieler den Namen seiner Farbe trägt.',
    bansMoved: counted(
      '{count} Kartenverbot ging auf den Stamm {tribe} über.',
      '{count} Kartenverbote gingen auf den Stamm {tribe} über.',
    ),
    liftsStale: counted(
      '{count} Regel hebt sie für den Stamm {tribe} auf und hebt sie darum nicht mehr auf.',
      '{count} Regeln heben sie für den Stamm {tribe} auf und heben sie darum nicht mehr auf.',
    ),
    gap: 'Nummer {seat} ist frei. Nummern ändern sich nicht.',
  },
  team: {
    none: 'ohne Team',
    with: 'neues Team mit {player}',
    formed: 'Neues Team: {players}.',
    broken: 'Team aufgelöst: {players}.',
    renumbered: 'Die Teams haben jetzt andere Nummern.',
  },
  toasts: {
    planRemoved:
      '{player}: Die Steuerung „{computer}” hat den Computerplan entfernt. Rückgängig holt ihn zurück.',
    closed:
      '{player} ist geschlossen: nicht im Spiel und nicht in der Lobby. Was er besitzt, ist aus der Kartenansicht verschwunden, bleibt aber gespeichert.',
    demoted: '{player} hat jetzt die Steuerung „{control}”: Ein Szenario hat einen Menschen.',
    reopened: '{player} ist wieder im Spiel: {control}.',
  },
  detail: {
    heading: 'Start: {player}',
    pick: 'Wähle einen Spieler in der Liste, um festzulegen, womit er beginnt.',
    closed: {
      title: 'Dieser Spieler ist geschlossen.',
      text: 'Er ist nicht im Spiel und nicht in der Lobby, und der Raum kann ihn nicht öffnen.',
      holds:
        'Auf der Karte hat er: {objects}. Nichts davon entsteht im Spiel, darum zeigt es auch die Kartenansicht nicht.',
      nothing: 'Er hat noch nichts auf der Karte.',
      kept: 'Start, Ausstattung, Verhältnisse und Regeln bleiben gespeichert und kommen zurück, wenn du ihn öffnest.',
      open: 'Spieler öffnen ({control})',
    },
    advanced: {
      title: 'Für Fortgeschrittene',
      neverDies: 'Scheidet nie aus',
      neverDiesNote:
        'Das Spiel zählt diesen Spieler nie als besiegt und nicht zu den Rivalen, die zu besiegen sind.',
      hidden: 'In der Spielerliste verborgen',
      hiddenNote: 'Kartenkarte und Lobby nennen diesen Spieler nicht, und niemand kann ihn übernehmen.',
      hiddenNoLobby:
        'Diese Karte hat keine Lobbytabelle, also verbirgt nichts im Spiel den Spieler wegen dieser Einstellung.',
      hiddenScenario:
        'Die Spieler eines Szenarios wählt niemand in einer Lobby, also gibt es keine Liste, aus der man ihn verbergen könnte.',
      key: 'Schlüssel im Skript: {key}',
    },
  },
  papers: {
    title: 'Briefe',
    none: 'Der Spieler beginnt ohne Briefe.',
    add: 'Brief hinzufügen…',
    addHouse: 'Ein Gebäude setzen…',
    addStockedHouse: 'Ein Gebäude setzen und sein Lager füllen…',
    placeHouse: '{house} setzen',
    placeStockedHouse: '{house} setzen und sein Lager füllen',
    houseLabel: 'Gebäude des Briefs: {paper}',
    converted: 'aus einer umgewandelten Karte; das Spiel zeigt diesen Brief und tut nichts damit',
    remove: 'Entfernen: {paper}',
    full: 'Ein Spieler hat höchstens {max} Briefe.',
    note: 'Ein Brief stellt ein fertiges Gebäude sofort und kostenlos auf. Der Spieler hat diese Briefe ab Spielbeginn, höchstens {max}. Ein Raum kann Briefe mit seiner Einstellung „{papers}” abschalten.',
  },
  bans: {
    title: 'Kartenverbote',
    none: 'Die Karte verbietet diesem Spieler nichts.',
    kinds: { job: 'Berufe', house: 'Gebäude', good: 'Erzeugnisse' },
    otherTribe: '{name} [Stamm: {tribe}]',
    remove: 'Verbot aufheben: {name}',
    allowedRows: 'Zeilen „erlaubt” aus der Karte, die nichts verbieten: {count}',
    add: 'Verbot hinzufügen…',
    note: 'Einen verbotenen Beruf lernen die Leute des Spielers nicht, ein verbotenes Gebäude stellt er nicht auf und ein verbotenes Erzeugnis stellen seine Werkstätten nicht her, bis eine Regel das Verbot aufhebt („hebe das Kartenverbot auf”).',
    noLifting: 'Keine Regel hebt die Verbote dieses Spielers auf.',
    lifting: counted(
      '{count} Regel hebt Verbote dieses Spielers auf:',
      '{count} Regeln heben Verbote dieses Spielers auf:',
    ),
    joiner: ', ',
    more: counted(' und {count} weitere', ' und {count} weitere'),
    rule: '#{number} „{label}”',
    ruleNumber: '#{number}',
  },
  teams: {
    title: 'Teams',
    note: 'Spieler eines Teams sind einander freundlich gesinnt und gewinnen zusammen.',
    empty: 'Füge zuerst Spieler hinzu, unter „Spieler und Starts”.',
    closedTag: 'geschlossen',
    closedNote: 'Ein geschlossener Spieler behält Team und Verhältnisse. Sie wirken, wenn du ihn öffnest.',
    attitudes: 'Verhältnisse',
    skirmishNote:
      'Im Gefecht entscheiden die Teams über die Verhältnisse: Spieler verschiedener Teams beginnen feindlich, und im Spiel ändert das die Diplomatie. Die Tabelle der Verhältnisse gibt es im Szenario, wo feststeht, wer wen spielt.',
    gridNote:
      'Das Verhältnis zu Spielbeginn. Die Zeile sagt wer, die Spalte zu wem. Regeln können es später ändern.',
    gridLabel: 'Verhältnisse zwischen den Spielern',
    corner: 'wer ↓ zu wem →',
    cell: '{from} zu {to}: {stance}',
    cellTeam: '(dasselbe Team)',
    letters: { friend: 'F', neutral: 'N', enemy: 'G' },
    pickPair: 'Klicke ein Feld der Tabelle, um das Verhältnis dieses Paars zu ändern.',
    inTeam:
      '{a} und {b} sind in einem Team. Jedes Verhältnis außer freundlich in beide Richtungen löst das Team auf.',
    pair: '{a} und {b}',
    direction: '{from} zu {to}',
    bothWays: 'in beide Richtungen',
    bothWaysNote: 'Wie die Regelaktion „setze das Verhältnis … in beide Richtungen”.',
    locks: {
      title: 'Sperren dieses Paars',
      counted: 'Sperren dieses Paars ({count})',
      key: 'Schlüssel im Skript: {key}',
      notChangeable: 'Spieler können dieses Verhältnis nicht ändern',
      hide: 'Dieses Paar im Fenster {diplomacy} verbergen',
      hideDetails: 'Ohne Knöpfe für das Verhältnis',
      notes: {
        notChangeable:
          'Das Fenster {diplomacy} sagt „{blocked}”; eine Regel kann das Verhältnis weiter ändern.',
        hide: 'Die beiden Spieler sehen einander im Fenster {diplomacy} nicht.',
        hideDetails: 'Das Fenster {diplomacy} zeigt das Paar ohne die Knöpfe, die das Verhältnis ändern.',
      },
      firstSeen:
        'Aus der umgewandelten Karte: keine Meldung, wenn sich die beiden zum ersten Mal sehen. Das Spiel liest diese Zeile nicht.',
      note: 'Eine Sperre gilt für das Paar in beide Richtungen, auch wenn die Verhältnisse getrennt gesetzt sind.',
    },
  },
  room: {
    fixedColours: 'Farben der Karte',
    fixedColoursTip: 'Schlüssel im Skript: playerfixcolors',
    fixedColoursOn: 'Die Farbwahl im Raum ist gesperrt: Jeder Spieler behält die Farbe seiner Zeile.',
    fixedColoursOff:
      'Der Raum lässt die Spieler ihre Farben ändern. Eingeschaltet sperrt es die Wahl, und jeder Spieler behält die Farbe seiner Zeile.',
    roomChoice: 'Der Raum entscheidet',
    oreNote: 'Der Raum öffnet die Karte mit diesem Wert und kann ihn ändern.',
    others:
      'Jede andere Einstellung („{map}”, „{fog}”, „{progression}” und die übrigen) wählt der Raum; die Karte kann keine davon sperren.',
  },
  steps: {
    addPlayers: 'Spieler hinzufügen ({count})',
    addPlayer: 'Spieler {seat} hinzufügen',
    colour: 'Farbe von Spieler {seat}',
    name: 'Name von Spieler {seat}',
    tribe: 'Stamm von Spieler {seat}',
    control: 'Steuerung von Spieler {seat}',
    team: 'Team von Spieler {seat}',
    stance: 'Verhältnis der Spieler {from} und {to}',
    bothWays: 'Verhältnis der Spieler {a} und {b}: in beide Richtungen',
    lock: 'Sperre des Verhältnisses der Spieler {a} und {b}',
    neverDies: 'Spieler {seat} scheidet nie aus',
    hideInMenu: 'Spieler {seat} in der Spielerliste verborgen',
    paper: 'Brief zum Start: Spieler {seat}',
    ban: 'Kartenverbot: Spieler {seat}',
    unban: 'Kartenverbot aufgehoben: Spieler {seat}',
    start: 'Start von Spieler {seat}',
    moveStart: 'Start von Spieler {seat} versetzt',
    kit: 'Startausstattung: Spieler {seat}',
    people: 'Leute am Start: Spieler {seat}',
    stock: 'Vorräte am Start: Spieler {seat}',
    buildings: 'Gebäude am Start: Spieler {seat}',
    copyStart: 'Start von Spieler {seat} kopiert',
    oreYield: 'Raumeinstellung: Erzvorkommen',
    fixedColours: 'Farben der Karte',
  },
} as const satisfies EditorMessages['players'];
