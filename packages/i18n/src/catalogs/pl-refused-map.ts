export const plRefusedMap = {
  draftTag: 'wersja robocza',
  newerTag: 'z nowszej wersji gry',
  title: 'Gra nie wczyta tej mapy.',
  newerTitle: 'Tej mapy nie da się teraz zagrać.',
  draftNote: 'To wersja robocza z edytora map: popraw ją tam, a wróci na listę jako zwykła mapa.',
  openInEditor: 'Otwórz w edytorze',
  cannotPlay: 'Gra nie wczyta tej mapy',
  reasons: {
    assetTooLarge: 'Jeden z obrazów albo nagrań mapy jest za duży.',
    tooLarge: 'Mapa jest za duża, żeby gra ją wczytała.',
    missingFiles: 'Brakuje części plików mapy.',
    damaged: 'Pliki mapy są uszkodzone.',
    tooManySubMaps: 'Mapa ma więcej map podrzędnych, niż gra wczytuje ({max}).',
    newer: 'Zrobiona w wersji {release}. Zaktualizuj grę, żeby na niej zagrać.',
    newerUnnamed: 'Zrobiona w nowszej wersji gry. Zaktualizuj grę, żeby na niej zagrać.',
    mixedFormats: 'Pliki mapy pochodzą z różnych wersji gry.',
    unliftable: 'Mapa pochodzi ze starszej wersji gry i nie dało się jej przenieść do tej.',
    emptyField: 'W regułach mapy zostało niewypełnione pole.',
    dangling: 'Mapa wskazuje coś, czego już w niej nie ma.',
    wrongGroupKind: 'Reguła mapy wskazuje grupę {found} tam, gdzie przyjmuje grupę {expected}.',
    groupKinds: { people: 'ludzi', vehicles: 'wehikułów', buildings: 'budynków', animals: 'zwierząt' },
    placeMoves:
      'Plan gracza komputerowego albo reguła używa miejsca, które się przesuwa, tam, gdzie potrzebne jest stałe.',
    subMapStartsItself: 'Mapa podrzędna uruchamia samą siebie.',
    subMapCycle: 'Mapy podrzędne uruchamiają się nawzajem bez końca.',
    thisSeatOutside: 'Reguła używa „tego gracza”, a nie jest powtarzana dla graczy.',
    perSeatOutside:
      'Mapa używa czegoś, co każdy gracz ma osobno, tam, gdzie nie wiadomo, o którego gracza chodzi.',
    seatRuleAmbiguous:
      'Warunek albo plan gracza komputerowego czyta regułę powtarzaną dla graczy, która nie działa dla jego gracza.',
    tooManyTributes: 'Mapa ma za dużo trybutów: liczonych osobno dla każdego gracza jest ponad {max}.',
    missingNames: {
      tribe: {
        one: 'Mapa używa plemienia, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa plemion, których nie ma w tej wersji gry: {names}.',
      },
      species: {
        one: 'Mapa używa zwierzęcia, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa zwierząt, których nie ma w tej wersji gry: {names}.',
      },
      profession: {
        one: 'Mapa używa zawodu, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa zawodów, których nie ma w tej wersji gry: {names}.',
      },
      monster: {
        one: 'Mapa używa potwora, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa potworów, których nie ma w tej wersji gry: {names}.',
      },
      hero: {
        one: 'Mapa używa bohatera, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa bohaterów, których nie ma w tej wersji gry: {names}.',
      },
      good: {
        one: 'Mapa używa towaru, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa towarów, których nie ma w tej wersji gry: {names}.',
      },
      vehicle: {
        one: 'Mapa używa pojazdu, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa pojazdów, których nie ma w tej wersji gry: {names}.',
      },
      building: {
        one: 'Mapa używa budynku, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa budynków, których nie ma w tej wersji gry: {names}.',
      },
      landscape: {
        one: 'Mapa używa obiektu krajobrazu, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa obiektów krajobrazu, których nie ma w tej wersji gry: {names}.',
      },
      ground: {
        one: 'Mapa używa rodzaju podłoża, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa rodzajów podłoża, których nie ma w tej wersji gry: {names}.',
      },
      experienceTrack: {
        one: 'Mapa używa rodzaju doświadczenia, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa rodzajów doświadczenia, których nie ma w tej wersji gry: {names}.',
      },
      palette: {
        one: 'Mapa używa wyglądu osadników, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa wyglądów osadników, których nie ma w tej wersji gry: {names}.',
      },
      buildingSet: {
        one: 'Mapa używa zestawu budynków, którego nie ma w tej wersji gry: {names}.',
        many: 'Mapa używa zestawów budynków, których nie ma w tej wersji gry: {names}.',
      },
    },
    name: '„{name}”',
    moreNames: '{names} i jeszcze {count}',
    buildingNotInSet:
      'Mapa używa budynku „{houseType}” z zestawu „{set}”, a w tej wersji gry ten zestaw takiego budynku nie ma.',
    buildingVariantRequired:
      'Mapa używa budynku „{houseType}” z zestawu „{set}” i nie mówi, o który jego wygląd chodzi.',
    unknownBuildingVariant:
      'Mapa używa wyglądu „{variant}” budynku „{houseType}” z zestawu „{set}”, którego nie ma w tej wersji gry.',
    buildingStageOutOfRange:
      'Mapa używa budynku „{houseType}” z zestawu „{set}” w etapie {stage}, a w tej wersji gry liczba jego etapów to {stages}.',
    buildingNotStaged:
      'Mapa używa budynku „{houseType}” z zestawu „{set}” w etapie {stage}, a w tej wersji gry ma on tylko jeden etap.',
    unfitEquipment: 'Osoba („{job}”) ma przedmiot „{good}”, którego nie może nosić w tym miejscu.',
    unfitBody: 'Dziecko ma własne punkty życia albo rozmiar, a dziecko ma takie jak każde w jego wieku.',
    itemBase: 'Przedmiot „{item}” ma bazę „{base}”, która nie pasuje jako ekwipunek do miejsca „{slot}”.',
    notEquipment: 'Reguła daje ludziom „{good}”, czego nie da się nosić w żadnym miejscu ekwipunku.',
    notWeapon: 'Reguła wymiany broni ludzi podaje „{good}”, a to nie jest broń.',
    notChest: 'Mapa podaje zawartość skrzyni dla „{name}”, a to nie jest skrzynia.',
    unofferedFigure:
      'Mapa używa postaci „{who}” z plemienia „{tribe}”, a w tej wersji gry to plemię takiej nie ma.',
    unofferedIdentity: 'Mapa używa postaci „{who}”, której w tej wersji gry nie ma żadne plemię.',
    notAPeople: 'Mapa tworzy osobę z plemienia „{tribe}”, a to plemię potworów albo zwierząt.',
    noOwnPeople:
      'Gracz {seat} gra plemieniem „{tribe}”, czyli potworami albo zwierzętami, a jego osoba nie ma podanego plemienia.',
    editorNoOwnPeople:
      'Gracz (w edytorze: gracz {seat}) gra plemieniem „{tribe}”, czyli potworami albo zwierzętami, a jego osoba nie ma podanego plemienia.',
    noSeatTribe:
      'Coś na mapie należy do gracza {seat}, którego na mapie nie ma, i nie ma podanego plemienia.',
    editorNoSeatTribe:
      'Coś na mapie należy do gracza, którego na mapie nie ma (w edytorze: gracz {seat}), i nie ma podanego plemienia.',
    noPeopleNamed: 'Reguła mapy tworzy osobę bez podanego plemienia.',
    offMap: 'Coś na mapie stoi poza jej brzegiem.',
    pageTextTooLong: 'Tekst strony odprawy jest za długi.',
    lobbyOffMultiplayer:
      'Mapa ma ustawienia lobby, choć nie jest mapą wieloosobową albo jest mapą podrzędną.',
    armedProfessionLine:
      'Reguła mapy podaje broń przy pozwoleniu albo zawodzie, a ta linia broni nie przyjmuje.',
    assets: 'Brakuje obrazu albo nagrania mapy albo plik jest uszkodzony.',
    noPersonSeat: 'Na mapie nie ma gracza, którym może grać człowiek.',
    seatWithoutUnit: 'Gracz {seat} ({name}) nie ma żadnej jednostki.',
    unnamedSeatWithoutUnit: 'Gracz {seat} nie ma żadnej jednostki.',
    editorSeatWithoutUnit: 'Gracz „{name}” (w edytorze: gracz {seat}) nie ma żadnej jednostki.',
    unnamedEditorSeatWithoutUnit: 'W edytorze gracz {seat} nie ma żadnej jednostki.',
  },
} as const;
