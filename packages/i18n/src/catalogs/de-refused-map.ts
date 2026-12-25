export const deRefusedMap = {
  draftTag: 'Entwurf',
  newerTag: 'aus einer neueren Spielversion',
  title: 'Das Spiel lädt diese Karte nicht.',
  newerTitle: 'Diese Karte lässt sich noch nicht spielen.',
  draftNote:
    'Es ist ein Entwurf aus dem Karteneditor: Korrigiere ihn dort, dann steht er wieder als normale Karte in der Liste.',
  openInEditor: 'Im Editor öffnen',
  cannotPlay: 'Das Spiel lädt diese Karte nicht',
  reasons: {
    assetTooLarge: 'Eines der Bilder oder eine der Tonaufnahmen der Karte ist zu groß.',
    tooLarge: 'Die Karte ist zu groß, als dass das Spiel sie laden könnte.',
    missingFiles: 'Ein Teil der Kartendateien fehlt.',
    damaged: 'Die Kartendateien sind beschädigt.',
    tooManySubMaps: 'Die Karte hat mehr Unterkarten, als das Spiel lädt ({max}).',
    newer: 'Erstellt mit Version {release}. Aktualisiere das Spiel, um sie zu spielen.',
    newerUnnamed: 'Erstellt mit einer neueren Spielversion. Aktualisiere das Spiel, um sie zu spielen.',
    mixedFormats: 'Die Kartendateien stammen aus verschiedenen Spielversionen.',
    unliftable: 'Die Karte stammt aus einer älteren Spielversion und ließ sich nicht in diese übertragen.',
    emptyField: 'In den Regeln der Karte ist ein Feld nicht ausgefüllt.',
    dangling: 'Die Karte verweist auf etwas, das es in ihr nicht mehr gibt.',
    wrongGroupKind:
      'Eine Regel der Karte nennt eine Gruppe von {found}, wo sie eine Gruppe von {expected} verlangt.',
    groupKinds: { people: 'Menschen', vehicles: 'Fahrzeugen', buildings: 'Gebäuden', animals: 'Tieren' },
    placeMoves:
      'Der Plan eines Computerspielers oder eine Regel nutzt einen wandernden Ort, wo ein fester nötig ist.',
    subMapStartsItself: 'Eine Unterkarte startet sich selbst.',
    subMapCycle: 'Die Unterkarten starten sich gegenseitig ohne Ende.',
    thisSeatOutside: 'Eine Regel nennt „diesen Spieler“, wird aber nicht für Spieler wiederholt.',
    perSeatOutside: 'Die Karte nennt etwas, das jeder Spieler einzeln hat, wo kein Spieler gegeben ist.',
    seatRuleAmbiguous:
      'Eine Bedingung oder der Plan eines Computerspielers liest eine für Spieler wiederholte Regel, die für seinen Spieler nicht läuft.',
    tooManyTributes:
      'Die Karte hat zu viele Tribute: für jeden Spieler einzeln gezählt sind es mehr als {max}.',
    missingNames: {
      tribe: {
        one: 'Die Karte verwendet einen Stamm, den diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Stämme, die diese Spielversion nicht hat: {names}.',
      },
      species: {
        one: 'Die Karte verwendet ein Tier, das diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Tiere, die diese Spielversion nicht hat: {names}.',
      },
      profession: {
        one: 'Die Karte verwendet einen Beruf, den diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Berufe, die diese Spielversion nicht hat: {names}.',
      },
      monster: {
        one: 'Die Karte verwendet ein Monster, das diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Monster, die diese Spielversion nicht hat: {names}.',
      },
      hero: {
        one: 'Die Karte verwendet einen Helden, den diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Helden, die diese Spielversion nicht hat: {names}.',
      },
      good: {
        one: 'Die Karte verwendet eine Ware, die diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Waren, die diese Spielversion nicht hat: {names}.',
      },
      vehicle: {
        one: 'Die Karte verwendet ein Fahrzeug, das diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Fahrzeuge, die diese Spielversion nicht hat: {names}.',
      },
      building: {
        one: 'Die Karte verwendet ein Gebäude, das diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Gebäude, die diese Spielversion nicht hat: {names}.',
      },
      landscape: {
        one: 'Die Karte verwendet ein Landschaftsobjekt, das diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Landschaftsobjekte, die diese Spielversion nicht hat: {names}.',
      },
      ground: {
        one: 'Die Karte verwendet eine Bodenart, die diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Bodenarten, die diese Spielversion nicht hat: {names}.',
      },
      experienceTrack: {
        one: 'Die Karte verwendet eine Erfahrungsart, die diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Erfahrungsarten, die diese Spielversion nicht hat: {names}.',
      },
      palette: {
        one: 'Die Karte verwendet ein Siedleraussehen, das diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Siedleraussehen, die diese Spielversion nicht hat: {names}.',
      },
      buildingSet: {
        one: 'Die Karte verwendet einen Gebäudesatz, den diese Spielversion nicht hat: {names}.',
        many: 'Die Karte verwendet Gebäudesätze, die diese Spielversion nicht hat: {names}.',
      },
    },
    name: '„{name}“',
    moreNames: '{names} und {count} weitere',
    buildingNotInSet:
      'Die Karte verwendet das Gebäude „{houseType}“ aus dem Satz „{set}“, der in dieser Spielversion kein solches Gebäude hat.',
    buildingVariantRequired:
      'Die Karte verwendet das Gebäude „{houseType}“ aus dem Satz „{set}“, ohne zu sagen, welches seiner Aussehen gemeint ist.',
    unknownBuildingVariant:
      'Die Karte verwendet das Aussehen „{variant}“ des Gebäudes „{houseType}“ aus dem Satz „{set}“, das diese Spielversion nicht hat.',
    buildingStageOutOfRange:
      'Die Karte verwendet das Gebäude „{houseType}“ aus dem Satz „{set}“ in Baustufe {stage}, und diese Spielversion hat davon nur {stages} Baustufen.',
    buildingNotStaged:
      'Die Karte verwendet das Gebäude „{houseType}“ aus dem Satz „{set}“ in Baustufe {stage}, und diese Spielversion hat davon nur eine Baustufe.',
    unfitEquipment: 'Eine Person („{job}“) trägt „{good}“, das sie an dieser Stelle nicht tragen kann.',
    unfitBody:
      'Ein Kind hat eigene Lebenspunkte oder eine eigene Größe, aber ein Kind hat die seines Alters.',
    itemBase:
      'Das Item „{item}“ nutzt „{base}“ als Basis, und das passt nicht als Ausrüstung zum Slot „{slot}“.',
    notEquipment: 'Eine Regel gibt Leuten „{good}“, das in keinen Platz ihrer Ausrüstung passt.',
    notWeapon: 'Eine Regel, die die Waffe von Leuten austauscht, nennt „{good}“, und das ist keine Waffe.',
    notChest: 'Die Karte nennt einen Kisteninhalt für „{name}“, das keine Kiste ist.',
    unofferedFigure:
      'Die Karte verwendet „{who}“ vom Stamm „{tribe}“, was es bei diesem Stamm in dieser Spielversion nicht gibt.',
    unofferedIdentity: 'Die Karte verwendet „{who}“, was es in dieser Spielversion bei keinem Stamm gibt.',
    notAPeople:
      'Die Karte erschafft eine Person vom Stamm „{tribe}“, der ein Stamm von Monstern oder Tieren ist.',
    noOwnPeople:
      'Spieler {seat} spielt „{tribe}“, einen Stamm von Monstern oder Tieren, und eine Person dieses Spielers nennt keinen Stamm.',
    editorNoOwnPeople:
      'Ein Spieler (im Editor: Spieler {seat}) spielt „{tribe}“, einen Stamm von Monstern oder Tieren, und eine Person dieses Spielers nennt keinen Stamm.',
    noSeatTribe:
      'Etwas auf der Karte gehört Spieler {seat}, den es auf der Karte nicht gibt, und nennt keinen Stamm.',
    editorNoSeatTribe:
      'Etwas auf der Karte gehört einem Spieler, den es auf der Karte nicht gibt (im Editor: Spieler {seat}), und nennt keinen Stamm.',
    noPeopleNamed: 'Eine Regel der Karte erschafft eine Person, ohne ihren Stamm zu nennen.',
    offMap: 'Etwas auf der Karte steht außerhalb ihres Randes.',
    pageTextTooLong: 'Der Text einer Einleitungsseite ist zu lang.',
    lobbyOffMultiplayer:
      'Die Karte legt eine Lobby fest, obwohl sie keine Mehrspielerkarte oder eine Unterkarte ist.',
    armedProfessionLine:
      'Eine Kartenregel nennt eine Waffe bei einer Erlaubnis oder einem Beruf, wo keine stehen darf.',
    assets: 'Ein Bild oder eine Tonaufnahme der Karte fehlt oder ist beschädigt.',
    noPersonSeat: 'Die Karte hat keinen Spieler, den ein Mensch spielen kann.',
    seatWithoutUnit: 'Spieler {seat} ({name}) hat keine einzige Einheit.',
    unnamedSeatWithoutUnit: 'Spieler {seat} hat keine einzige Einheit.',
    editorSeatWithoutUnit: 'Spieler „{name}“ (im Editor: Spieler {seat}) hat keine einzige Einheit.',
    unnamedEditorSeatWithoutUnit: 'Im Editor hat Spieler {seat} keine einzige Einheit.',
  },
} as const;
