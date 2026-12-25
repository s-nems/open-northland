export const itRefusedMap = {
  draftTag: 'bozza',
  newerTag: 'da una versione più recente del gioco',
  title: 'Il gioco non caricherà questa mappa.',
  newerTitle: 'Su questa mappa non si può ancora giocare.',
  draftNote: "È una bozza dell'editor di mappe: correggila lì e tornerà nell'elenco come una mappa normale.",
  openInEditor: "Apri nell'editor",
  cannotPlay: 'Il gioco non caricherà questa mappa',
  reasons: {
    assetTooLarge: 'Una delle immagini o registrazioni della mappa è troppo grande.',
    tooLarge: 'La mappa è troppo grande perché il gioco la carichi.',
    missingFiles: 'Manca una parte dei file della mappa.',
    damaged: 'I file della mappa sono danneggiati.',
    tooManySubMaps: 'La mappa ha più sottomappe di quante il gioco ne carichi ({max}).',
    newer: 'Creata con la versione {release}. Aggiorna il gioco per giocarci.',
    newerUnnamed: 'Creata con una versione più recente del gioco. Aggiorna il gioco per giocarci.',
    mixedFormats: 'I file della mappa provengono da versioni diverse del gioco.',
    unliftable:
      'La mappa viene da una versione precedente del gioco e non è stato possibile portarla a questa.',
    emptyField: 'Nelle regole della mappa è rimasto un campo da compilare.',
    dangling: 'La mappa rimanda a qualcosa che non contiene più.',
    wrongGroupKind: 'Una regola della mappa indica un gruppo di {found} dove serve un gruppo di {expected}.',
    groupKinds: { people: 'persone', vehicles: 'veicoli', buildings: 'edifici', animals: 'animali' },
    placeMoves:
      'Il piano di un giocatore computer o una regola usa un luogo che si sposta dove serve uno fermo.',
    subMapStartsItself: 'Una sottomappa avvia se stessa.',
    subMapCycle: 'Le sottomappe si avviano a vicenda senza fine.',
    thisSeatOutside: 'Una regola indica «questo giocatore» senza essere ripetuta per i giocatori.',
    perSeatOutside: 'La mappa indica qualcosa che ogni giocatore ha per sé dove non è dato alcun giocatore.',
    seatRuleAmbiguous:
      'Una condizione o il piano di un giocatore del computer legge una regola ripetuta per i giocatori che non vale per il suo giocatore.',
    tooManyTributes: 'La mappa ha troppi tributi: contati una volta per giocatore sono più di {max}.',
    missingNames: {
      tribe: {
        one: 'La mappa usa una tribù che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa tribù che questa versione del gioco non ha: {names}.',
      },
      species: {
        one: 'La mappa usa un animale che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa animali che questa versione del gioco non ha: {names}.',
      },
      profession: {
        one: 'La mappa usa una professione che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa professioni che questa versione del gioco non ha: {names}.',
      },
      monster: {
        one: 'La mappa usa un mostro che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa mostri che questa versione del gioco non ha: {names}.',
      },
      hero: {
        one: 'La mappa usa un eroe che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa eroi che questa versione del gioco non ha: {names}.',
      },
      good: {
        one: 'La mappa usa una merce che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa merci che questa versione del gioco non ha: {names}.',
      },
      vehicle: {
        one: 'La mappa usa un veicolo che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa veicoli che questa versione del gioco non ha: {names}.',
      },
      building: {
        one: 'La mappa usa un edificio che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa edifici che questa versione del gioco non ha: {names}.',
      },
      landscape: {
        one: 'La mappa usa un oggetto del paesaggio che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa oggetti del paesaggio che questa versione del gioco non ha: {names}.',
      },
      ground: {
        one: 'La mappa usa un tipo di suolo che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa tipi di suolo che questa versione del gioco non ha: {names}.',
      },
      experienceTrack: {
        one: 'La mappa usa un tipo di esperienza che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa tipi di esperienza che questa versione del gioco non ha: {names}.',
      },
      palette: {
        one: 'La mappa usa un aspetto dei coloni che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa aspetti dei coloni che questa versione del gioco non ha: {names}.',
      },
      buildingSet: {
        one: 'La mappa usa un insieme di edifici che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa insiemi di edifici che questa versione del gioco non ha: {names}.',
      },
    },
    name: '«{name}»',
    moreNames: '{names} e altri {count}',
    buildingNotInSet:
      "La mappa usa l'edificio «{houseType}» dell'insieme «{set}», che in questa versione del gioco non ha un edificio simile.",
    buildingVariantRequired:
      "La mappa usa l'edificio «{houseType}» dell'insieme «{set}» senza dire quale dei suoi aspetti intende.",
    unknownBuildingVariant:
      "La mappa usa l'aspetto «{variant}» dell'edificio «{houseType}» dell'insieme «{set}», che questa versione del gioco non ha.",
    buildingStageOutOfRange:
      "La mappa usa l'edificio «{houseType}» dell'insieme «{set}» alla fase {stage}, e questa versione del gioco ne ha solo {stages} fasi.",
    buildingNotStaged:
      "La mappa usa l'edificio «{houseType}» dell'insieme «{set}» alla fase {stage}, e questa versione del gioco ne ha una sola fase.",
    unfitEquipment:
      "Una persona («{job}») ha «{good}», che non può portare in quel posto dell'equipaggiamento.",
    unfitBody:
      'Un bambino ha punti di salute o una dimensione propri, ma un bambino ha quelli della sua età.',
    itemBase:
      'L’oggetto «{item}» usa «{base}» come base, che non è un equipaggiamento adatto allo slot «{slot}».',
    notEquipment: 'Una regola dà alle persone «{good}», che nessun posto del loro equipaggiamento accetta.',
    notWeapon: "Una regola che sostituisce l'arma delle persone indica «{good}», che non è un'arma.",
    notChest: 'La mappa indica il contenuto di una cassa per «{name}», che non è una cassa.',
    unofferedFigure:
      'La mappa usa «{who}» della tribù «{tribe}», che in questa versione del gioco quella tribù non ha.',
    unofferedIdentity: 'La mappa usa «{who}», che in questa versione del gioco nessuna tribù ha.',
    notAPeople: 'La mappa crea una persona della tribù «{tribe}», che è una tribù di mostri o di animali.',
    noOwnPeople:
      'Il giocatore {seat} gioca con «{tribe}», una tribù di mostri o di animali, e una sua persona non indica la propria tribù.',
    editorNoOwnPeople:
      "Un giocatore (nell'editor: giocatore {seat}) gioca con «{tribe}», una tribù di mostri o di animali, e una sua persona non indica la propria tribù.",
    noSeatTribe:
      "Qualcosa sulla mappa appartiene al giocatore {seat}, che sulla mappa non c'è, e non indica la propria tribù.",
    editorNoSeatTribe:
      "Qualcosa sulla mappa appartiene a un giocatore che sulla mappa non c'è (nell'editor: giocatore {seat}) e non indica la propria tribù.",
    noPeopleNamed: 'Una regola della mappa crea una persona senza indicarne la tribù.',
    offMap: 'Qualcosa sulla mappa si trova oltre il suo bordo.',
    pageTextTooLong: 'Il testo di una pagina del briefing è troppo lungo.',
    lobbyOffMultiplayer:
      'La mappa imposta una lobby, ma non è una mappa multigiocatore oppure è una mappa secondaria.',
    armedProfessionLine:
      "Una regola della mappa indica un'arma per un permesso o una professione, che non ne prevede.",
    assets: "Un'immagine o una registrazione della mappa manca o è danneggiata.",
    noPersonSeat: "Sulla mappa non c'è nessun giocatore che una persona possa controllare.",
    seatWithoutUnit: 'Il giocatore {seat} ({name}) non ha nessuna unità.',
    unnamedSeatWithoutUnit: 'Il giocatore {seat} non ha nessuna unità.',
    editorSeatWithoutUnit: "Il giocatore «{name}» (nell'editor: giocatore {seat}) non ha nessuna unità.",
    unnamedEditorSeatWithoutUnit: "Nell'editor il giocatore {seat} non ha nessuna unità.",
  },
} as const;
