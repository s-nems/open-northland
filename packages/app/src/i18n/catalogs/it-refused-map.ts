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
    subMapStartsItself: 'Una sottomappa avvia se stessa.',
    subMapCycle: 'Le sottomappe si avviano a vicenda senza fine.',
    missingNames: {
      tribe: {
        one: 'La mappa usa una tribù che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa tribù che questa versione del gioco non ha: {names}.',
      },
      species: {
        one: 'La mappa usa un animale che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa animali che questa versione del gioco non ha: {names}.',
      },
      job: {
        one: 'La mappa usa una professione che questa versione del gioco non ha: {names}.',
        many: 'La mappa usa professioni che questa versione del gioco non ha: {names}.',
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
      "Una persona con la professione «{job}» ha «{good}», che questa professione non può portare in quel posto dell'equipaggiamento.",
    unfitBody:
      'Un bambino («{job}») ha punti di salute o una dimensione propri, ma un bambino ha quelli della sua età.',
    notEquipment: 'Una regola dà alle persone «{good}», che nessun posto del loro equipaggiamento accetta.',
    notChest: 'La mappa indica il contenuto di una cassa per «{name}», che non è una cassa.',
    offMap: 'Qualcosa sulla mappa si trova oltre il suo bordo.',
    unlistedModuleSeat: "Un'aggiunta della mappa indica il giocatore {seat}, che sulla mappa non c'è.",
    pageTextTooLong: 'Il testo di una pagina del briefing è troppo lungo.',
    assets: "Un'immagine o una registrazione della mappa manca o è danneggiata.",
    noPersonSeat: "Sulla mappa non c'è nessun giocatore che una persona possa controllare.",
    seatWithoutUnit: 'Il giocatore {seat} ({name}) non ha nessuna unità.',
    unnamedSeatWithoutUnit: 'Il giocatore {seat} non ha nessuna unità.',
    editorSeatWithoutUnit: "Il giocatore «{name}» (nell'editor: giocatore {seat}) non ha nessuna unità.",
    unnamedEditorSeatWithoutUnit: "Nell'editor il giocatore {seat} non ha nessuna unità.",
    editorUnlistedModuleSeat:
      "Un'aggiunta della mappa indica un giocatore che sulla mappa non c'è (nell'editor: giocatore {seat}).",
  },
} as const;
