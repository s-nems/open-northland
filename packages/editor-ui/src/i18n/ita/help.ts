import type { EditorMessages } from '../eng/index.js';

export const help = {
  groups: {
    view: 'Vista della mappa',
    tools: 'Strumenti',
    terrain: 'Strumenti: Terreno',
    objects: 'Strumenti: Oggetti',
    selection: 'Selezione',
    lists: 'Elenchi e tabelle',
    editing: 'Modifica',
    saving: 'Salvataggio e gioco',
  },
  inputs: {
    arrows: 'Frecce',
    edge: 'Cursore al bordo',
    drag: 'Trascina',
    click: 'clic',
    doubleClick: 'Doppio clic',
    openTab: 'Clic sulla scheda della fase aperta',
  },
  scoped: '{does} ({scope})',
  does: {
    zoom: "ingrandisce, riduce ({least}-{most}%); con l'interruttore della rotellina attivo: Alt + rotellina",
    grab: 'afferra e sposta la mappa',
    pan: 'sposta la vista',
    zoomKeys: 'ingrandisce, riduce',
    actualSize: 'scala 100%',
    fit: 'inquadra la selezione, altrimenti tutta la mappa',
    flat: 'vista piatta del suolo',
    seeThrough:
      'edifici e alberi diventano trasparenti come nel gioco (fuori da un campo, un elenco o una finestra)',
    grid: 'griglia sì, no',
    foldPanel:
      'nasconde il pannello della fase e la mappa occupa tutta la larghezza; un secondo clic lo mostra',
    cleanView:
      "vista pulita per uno screenshot: nasconde tutta l'interfaccia e i segni sulla mappa; {key} o Esc torna indietro",
    putDown: 'annulla, posa lo strumento; senza strumento apre il menu',
    opposite:
      "l'opposto del sinistro: abbassa, toglie strada o oggetti (Posa: solo della stessa sezione); annulla un incolla, un prelievo dalla mappa, un trascinamento",
    wheelBrush: "dimensione del pennello; con l'interruttore della rotellina attivo: la sola rotellina",
    pick: 'preleva dalla mappa cosa dipingere',
    brush: 'pennello più piccolo, più grande, larghezza della strada, gomma',
    place: 'Posa: uno alla volta, a pennello',
    squad: 'Posa con una persona: una squadra in file',
    run: 'Posa con una palizzata: un tratto intero',
    variant: 'variante successiva, precedente; con un set: nuova estrazione, precedente',
    frame: 'seleziona un rettangolo, sposta la selezione',
    addRemove: 'aggiunge o toglie dalla selezione',
    selectRun: 'seleziona un intero tratto di palizzata con i suoi cancelli',
    all: 'seleziona tutta la mappa',
    clipboard: 'copia, taglia, incolla',
    duplicate: 'duplica, incollando dove fai clic',
    move: 'sposta un pezzo di terreno',
    mirror: 'specchia in orizzontale, in verticale',
    turn: 'ruota di 180°, di 90°',
    remove: 'elimina gli oggetti selezionati',
    allRules: "seleziona tutte le regole dell'elenco",
    duplicateRules: 'duplica la regola o la selezione, le copie vanno sotto gli originali',
    pickRules: 'seleziona più regole, un intervallo',
    stepRules: 'aggiunge alla selezione le regole attraversate',
    dragRules:
      'sposta la regola o la selezione tra due righe, o in fondo alla cartella sulla cui intestazione la lasci',
    shiftRules: 'sposta la regola o la selezione di un posto in su o in giù, anche nella cartella accanto',
    removeRule: 'elimina la regola o la cartella',
    renameFolder: 'rinomina la cartella',
    nextCell: 'cella successiva, precedente',
    enterCell: 'salva e scende, sale; in una descrizione o in un briefing Shift + Invio va a capo',
    moveCell: "passa da una cella all'altra, «Dove» compreso",
    undo: 'annulla',
    redo: 'ripeti',
    stage: 'apre una fase, da {first} a {last}',
    search: 'va al campo di ricerca della fase aperta',
    save: 'salva subito',
    play: 'controlla la mappa, la salva dopo la tua conferma e apre il gioco',
    problems: 'problema successivo, precedente',
    walkPlayers: 'sceglie un giocatore nella lista',
    intoPlayer: 'entra in ciò che è scelto nella lista',
    backToPlayers: 'torna alla lista dei giocatori',
    shiftPlanLine: 'sposta una condizione o un compito del piano del computer',
    shiftRuleLine: "sposta di un posto una condizione o un'azione della regola aperta",
    followSlot:
      'apre la regola, il luogo, il gruppo, il tributo, la pagina del briefing o il testo indicato da un campo della riga; nel piano del computer, la condizione',
    dragRuleLine:
      "riordina una condizione o un'azione della regola aperta tramite la sua maniglia; rilasciata su una regola della lista, passa in fondo alle sue condizioni o azioni, una condizione prima della sua pausa",
  },
  goodToKnow: 'Da sapere',
  search: 'Cerca una scorciatoia: seleziona, annulla, griglia',
  searchLabel: 'Cerca nella guida',
  noMatch: 'Niente corrisponde a questa ricerca.',
  notes: {
    saved:
      'Una mappa in "{library}" è nell\'elenco mappe del gioco e si salva da sola finché "Salvataggio automatico" è spuntato sotto lo stato del salvataggio nella barra in alto.',
    firstSave: 'Una mappa nuova o la copia di una mappa del gioco ci arriva al primo {save}.',
    versions:
      "Il pulsante della versione accanto al nome della mappa nella barra in alto apre «{versions}»: copie con nome dell'intera mappa a cui puoi tornare; l'editor conserva anche da solo fino alle ultime {kept} versioni automatiche. «{versions}» sulla scheda di una mappa in «{library}» apre lo stesso senza aprire la mappa.",
    mapsFolder:
      'Le mappe di «{library}» stanno nella cartella delle mappe, che si apre con «{showFolder}» in «{library}». Il gioco carica anche i file ZIP e le cartelle di mappe che metti lì, e puoi modificare i file JSON di una mappa con un editor di testo. Le modifiche compaiono alla successiva apertura di un elenco di mappe.',
    seats: "I giocatori si contano da 0, come nello script; nella sala d'attesa da {lobby}.",
    rules:
      'Il gioco controlla le regole attive ogni {seconds} s, dall\'alto in basso. Per chiedere se un giocatore non ha più soldati, inverti "il giocatore … ha almeno 1 soldato" nel suo contrario, "meno di 1 soldato"; gli eroi non sono soldati.',
    once: 'Una regola scatta una volta. Scatta di nuovo quando qualcosa la riattiva: "{repeat}" o un\'altra regola. Per una ricompensa esatta ogni 5 uccisioni, una regola ripetuta imposta un contatore al numero di persone uccise da un giocatore e gli sottrae un contatore delle uccisioni già pagate; un\'altra, finché quel contatore è almeno 5, paga e aggiunge 5 alle uccisioni pagate.',
    clock:
      "L'orologio di una regola conta da quando si attiva, non dall'inizio della partita. Conta secondi di gioco, che a velocità di gioco ×1 sono secondi reali.",
    balance:
      'La forza di unità ed edifici e l’abilità del computer cambiano da una versione del gioco all’altra. Non tarare una mappa sulla forza esatta delle truppe.',
    items:
      'Gli oggetti propri di una mappa valgono solo su quella mappa. Ognuno copia funzione e valori di un oggetto del contenuto; i propri valori sostituiscono quelli copiati. Il computer non usa da solo i nuovi oggetti.',
    films:
      'I video si aggiungono in «Testi e file» → «File» e partono da una pagina di briefing o da una regola. Hanno {filmSpace} MiB tutti loro accanto agli altri file; chi riceve la mappa da una stanza multigiocatore può riceverla senza un video grande.',
    clipboard: "Gli appunti restano quando apri un'altra mappa.",
    mac: 'Su Mac premi Cmd al posto di Ctrl.',
  },
} as const satisfies EditorMessages['help'];
