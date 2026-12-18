import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Sprawdzenie',
  summary: 'Czy gra wczyta mapę i co warto poprawić.',
  previous: 'Poprzedni',
  next: 'Następny',
  previousTip: 'Poprzedni problem (Shift + F4)',
  nextTip: 'Następny problem (F4)',
  at: '{at} z {count}',
  listed: '{count} na liście',
  withEach: '{position} · {each}',
  each: '{at} z {count}',
  none: 'brak problemów',
  sections: {
    blocks: { title: 'Blokuje grę', note: 'Gra nie wczyta mapy, dopóki tego nie poprawisz.' },
    warning: {
      title: 'Warto sprawdzić',
      note: 'Gra wczyta mapę. Jeśli tak ma być, oznacz uwagę jako zamierzoną.',
    },
    todo: { title: 'Do zrobienia przed pierwszą grą', note: 'To nie błędy, tylko kolejne kroki nowej mapy.' },
    intended: { title: 'Zamierzone', note: 'Nie liczą się do uwag. Oznaczenie jest zapisane w mapie.' },
  },
  sectionLabel: '{title}: {count}',
  stage: 'etap {stage}',
  intended: 'Tak ma być',
  intendedAll: 'Tak ma być (wszystkie)',
  intendedTip: 'Zostaje na liście przygaszona i nie liczy się do uwag',
  intendedAllTip: 'Oznacza wszystkie te uwagi naraz. Zostają na liście przygaszone i nie liczą się do uwag',
  unmark: 'Cofnij oznaczenie',
  unmarkAll: 'Cofnij oznaczenie (wszystkie)',
  showEach: 'Pokaż każdą ({count})',
  foldEach: 'Zwiń listę',
  clear: 'Nic do poprawy. Mapa jest gotowa do gry.',
  trail: 'Sprawdzenie {at} z {count}',
  trailFixed: 'Sprawdzenie: poprawione, {count} na liście',
  trailIntended: 'Sprawdzenie: zamierzone, {count} na liście',
  jumped: '{at} z {count}: {problem}',
  jumpedNoPlace: '{at} z {count}: {problem} (bez miejsca na mapie)',
  backToList: 'Wróć do listy',
  nothingToFix: 'Nie ma nic do poprawy.',
  foot: {
    note: 'Plik z mapą do wysłania komuś albo na kopię. Grając w pokoju, nie musisz go wysyłać: pokój sam przekaże mapę graczom.',
    draftNote: {
      one: 'Zapis do pliku zawsze działa. Teraz powstanie wersja robocza: edytor ją otworzy, a gra pokaże ją na liście wyszarzoną z powodem, bo {count} problem blokuje grę.',
      few: 'Zapis do pliku zawsze działa. Teraz powstanie wersja robocza: edytor ją otworzy, a gra pokaże ją na liście wyszarzoną z powodem, bo {count} problemy blokują grę.',
      many: 'Zapis do pliku zawsze działa. Teraz powstanie wersja robocza: edytor ją otworzy, a gra pokaże ją na liście wyszarzoną z powodem, bo {count} problemów blokuje grę.',
    },
    save: 'Zapisz do pliku',
    saveDraft: 'Zapisz do pliku (wersja robocza)',
    tip: 'Jeden plik z całą mapą: jej mapami podrzędnymi, obrazami i nagraniami.',
  },
  steps: {
    intended: 'oznaczenie „Tak ma być”',
    unmarked: 'cofnięcie oznaczenia „Tak ma być”',
  },
  intendedFull: 'Mapa nie zmieści więcej oznaczeń „Tak ma być”. Cofnij któreś, żeby oznaczyć nowe.',
  moreLinks: 'I jeszcze {count}: przejdź po nich klawiszem F4 albo przyciskiem „Następny”.',
  notRun:
    'Sprawdzenie, czy gra wczyta mapę, nie ruszyło. Lista pokazuje to, co edytor sprawdził sam; spróbuje znowu po następnej zmianie.',
  omitted:
    'Gra wymieniła tylko część uwag (pominęła co najmniej {count}). Popraw te z listy, a pokażą się kolejne.',
  fix: {
    rule: 'Otwórz regułę #{number}',
    namedRule: 'Otwórz regułę #{number} „{label}”',
    fill: {
      conditions: 'Uzupełnij regułę #{number}: warunek {index}',
      actions: 'Uzupełnij regułę #{number}: skutek {index}',
    },
    line: {
      conditions: 'Otwórz regułę #{number}: warunek {index}',
      actions: 'Otwórz regułę #{number}: skutek {index}',
    },
    group: 'Otwórz grupę {number}',
    namedGroup: 'Otwórz grupę „{label}”',
    place: 'Pokaż miejsce ({x}, {y})',
    namedPlace: 'Pokaż miejsce „{label}”',
    seat: 'Pokaż gracza {seat}',
    players: 'Otwórz graczy',
    unit: 'Pokaż na mapie',
    text: 'Pokaż tekst',
    page: 'Otwórz stronę odprawy',
    missingTexts: 'Pokaż brakujące teksty',
    description: 'Napisz opis',
    mode: 'Otwórz „Tryb innej mapy”',
    file: 'Pokaż plik',
    map: 'Pokaż na mapie',
    ending: 'Ustaw, jak kończy się gra',
    plan: 'Pokaż plan komputera gracza {seat}',
    fillPlan: 'Uzupełnij plan komputera gracza {seat}',
  },
  problems: {
    players: {
      unlistedSeat:
        'Mapa wskazuje gracza {seat}, którego na niej nie ma. Gra pominie wszystko, co go dotyczy.',
      addPlayers: 'Dodaj graczy: na mapie nie ma jeszcze nikogo, kto by na niej grał.',
      placeStarts: 'Postaw starty graczy: miejsce z kwaterą główną, w którym każdy zaczyna.',
      subMapWithoutPlayers: {
        one: '{count} mapa podrzędna nie ma jeszcze graczy: dodaj tych, którzy mają na niej grać.',
        few: '{count} mapy podrzędne nie mają jeszcze graczy: dodaj tych, którzy mają na nich grać.',
        many: '{count} map podrzędnych nie ma jeszcze graczy: dodaj tych, którzy mają na nich grać.',
      },
      computerWithoutUnit: {
        one: '{count} gracz sterowany przez komputer nie ma żadnej jednostki i nie wskazuje go żadna reguła: nic nie zrobi w grze.',
        few: '{count} gracze sterowani przez komputer nie mają żadnej jednostki i nie wskazuje ich żadna reguła: nic nie zrobią w grze.',
        many: '{count} graczy sterowanych przez komputer nie ma żadnej jednostki i nie wskazuje ich żadna reguła: nic nie zrobią w grze.',
      },
      noHeadquarters: {
        one: '{count} gracz, którego może wziąć człowiek, ma w potyczce jednostki, ale nie ma kwatery głównej, od której zwykle zaczyna się grę.',
        few: '{count} gracze, których może wziąć człowiek, mają w potyczce jednostki, ale nie mają kwatery głównej, od której zwykle zaczyna się grę.',
        many: '{count} graczy, których może wziąć człowiek, ma w potyczce jednostki, ale nie ma kwatery głównej, od której zwykle zaczyna się grę.',
      },
      closedWithUnits:
        'Gracz {seat} ({seatName}) jest zamknięty, a ma na mapie jednostki ({units}). Nic z tego nie powstanie w grze.',
      closedNamedByRules:
        'Gracz {seat} ({seatName}) jest zamknięty, a używają go reguły ({rules}). Te reguły nie znajdą jego ludzi ani budynków.',
      defendWithoutCap:
        'W planie gracza {seat} ({seatName}) zadanie {task} broni obszaru co najmniej {min} żołnierzami bez górnej granicy, a takiej obronie gra nie daje nikogo. Ustaw jej najwięcej żołnierzy albo najmniej na 0.',
      bandLeastPastMost:
        'W planie gracza {seat} ({seatName}) zadanie {task} bierze co najmniej {min} żołnierzy, a najwyżej {max}, więc gra nie da mu nikogo. Ustaw najmniej nie wyżej niż najwięcej.',
      offerAtNoComputer:
        'Gracz {seat} ({seatName}) ma oferty handlowe, ale gra handluje tylko w budynkach graczy, którymi steruje komputer: te oferty nie działają.',
      foreignBuildings:
        'Gracz {seat} ({seatName}) ma budynki z zestawu innego plemienia ({buildings}). Gra je stawia i jego ludzie w nich pracują, ale przy włączonym rozwoju zawodów, jak domyślnie, gracz nie rozbuduje ich na wyższy poziom. Zestawy wspólne dla wszystkich plemion się nie liczą.',
      startApart: {
        one: '{count} start leży na innym lądzie niż większość startów: ludzie z niego nie dojdą do pozostałych pieszo.',
        few: '{count} starty leżą na innym lądzie niż większość startów: ludzie z nich nie dojdą do pozostałych pieszo.',
        many: '{count} startów leży na innym lądzie niż większość startów: ludzie z nich nie dojdą do pozostałych pieszo.',
      },
      startOnScrap: {
        one: '{count} start stoi na skrawku lądu, z którego nie da się nigdzie dojść.',
        few: '{count} starty stoją na skrawkach lądu, z których nie da się nigdzie dojść.',
        many: '{count} startów stoi na skrawkach lądu, z których nie da się nigdzie dojść.',
      },
    },
    rules: {
      repeatWithoutPause: {
        one: '{count} reguła powtarza się bez własnej przerwy, więc działa co kilka sekund, dopóki jej warunki są spełnione.',
        few: '{count} reguły powtarzają się bez własnej przerwy, więc działają co kilka sekund, dopóki ich warunki są spełnione.',
        many: '{count} reguł powtarza się bez własnej przerwy, więc działają co kilka sekund, dopóki ich warunki są spełnione.',
      },
      seatRunsAlike: {
        one: '{count} reguła powtarza się dla kilku graczy, ale nie używa „ten gracz” ani niczego, co każdy gracz ma własne, więc zrobi to samo tyle razy, ilu ma graczy.',
        few: '{count} reguły powtarzają się dla kilku graczy, ale nie używają „ten gracz” ani niczego, co każdy gracz ma własne, więc zrobią to samo tyle razy, ilu mają graczy.',
        many: '{count} reguł powtarza się dla kilku graczy, ale nie używa „ten gracz” ani niczego, co każdy gracz ma własne, więc zrobią to samo tyle razy, ilu mają graczy.',
      },
      randomCountPastRules: {
        one: '{count} skutek losuje więcej reguł, niż wymienia: włączy wszystkie wymienione, bez losowania.',
        few: '{count} skutki losują więcej reguł, niż wymieniają: włączą wszystkie wymienione, bez losowania.',
        many: '{count} skutków losuje więcej reguł, niż wymienia: włączą wszystkie wymienione, bez losowania.',
      },
      placeOffMap: {
        one: '{count} miejsce leży poza mapą: reguły, które go używają, nic tam nie znajdą.',
        few: '{count} miejsca leżą poza mapą: reguły, które ich używają, nic tam nie znajdą.',
        many: '{count} miejsc leży poza mapą: reguły, które ich używają, nic tam nie znajdą.',
      },
      chestWithoutContents:
        'Reguła stawia skrzynię „{name}” bez podanej zawartości: otwarta da to, co oznacza numer jej rozmiaru, albo nic.',
      endingFolderGone:
        'Folder reguł, który edytor napisał dla końca gry, zniknął: wybór „Jak kończy się gra” nie ma już swoich reguł.',
      noWayToWin:
        'Żadna reguła, którą gra rozgrywa, nie daje wygranej: gra wczyta mapę, ale nikt jej nie wygra.',
      endingWaiting:
        'Koniec gry czeka na graczy: jego reguła powstanie, gdy na mapie będzie gracz człowiek i ktoś, z kim gra.',
      endingOutdated:
        'Reguły końca gry napisano dla innego rodzaju mapy albo dla innych graczy, niż ta mapa ma teraz: wybierz koniec gry jeszcze raz.',
      victoryOffMultiplayer:
        'Ta mapa nie jest potyczką, a ma wiersze tabeli celów: gra czyta je tylko w potyczce, więc tu o końcu gry decydują same reguły.',
      neverSwitchedOn: {
        one: '{count} reguła jest wyłączona na starcie i żadna inna reguła jej nie włącza: nigdy nie zadziała.',
        few: '{count} reguły są wyłączone na starcie i żadna inna reguła ich nie włącza: nigdy nie zadziałają.',
        many: '{count} reguł jest wyłączonych na starcie i żadna inna reguła ich nie włącza: nigdy nie zadziałają.',
      },
      anyWithoutConditions: {
        one: '{count} reguła czeka na „którykolwiek z warunków”, a nie ma żadnego warunku: nigdy nie zadziała.',
        few: '{count} reguły czekają na „którykolwiek z warunków”, a nie mają żadnego warunku: nigdy nie zadziałają.',
        many: '{count} reguł czeka na „którykolwiek z warunków”, a nie ma żadnego warunku: nigdy nie zadziałają.',
      },
      pauseUnpaced: {
        one: '{count} reguła się powtarza, a jej ostatni warunek czasu wstrzymuje powtórzenia tylko wtedy, gdy muszą być spełnione wszystkie warunki: tu ich nie wstrzymuje.',
        few: '{count} reguły się powtarzają, a ich ostatni warunek czasu wstrzymuje powtórzenia tylko wtedy, gdy muszą być spełnione wszystkie warunki: tu ich nie wstrzymuje.',
        many: '{count} reguł się powtarza, a ich ostatni warunek czasu wstrzymuje powtórzenia tylko wtedy, gdy muszą być spełnione wszystkie warunki: tu ich nie wstrzymuje.',
      },
      untaggedGroup: {
        one: 'W {count} linii reguł akcja działa na jednostki, którym nie nadano grupy: usuwa je, przekazuje, wysyła, przenosi, przebudowuje, przegrupowuje, wyposaża, daje im towary albo zmienia ich zachowanie lub nakładkę. To prawie wszystkie jednostki tego rodzaju u każdego gracza, a pole gracza tego nie zawęża.',
        few: 'W {count} liniach reguł akcja działa na jednostki, którym nie nadano grupy: usuwa je, przekazuje, wysyła, przenosi, przebudowuje, przegrupowuje, wyposaża, daje im towary albo zmienia ich zachowanie lub nakładkę. To prawie wszystkie jednostki tego rodzaju u każdego gracza, a pole gracza tego nie zawęża.',
        many: 'W {count} liniach reguł akcja działa na jednostki, którym nie nadano grupy: usuwa je, przekazuje, wysyła, przenosi, przebudowuje, przegrupowuje, wyposaża, daje im towary albo zmienia ich zachowanie lub nakładkę. To prawie wszystkie jednostki tego rodzaju u każdego gracza, a pole gracza tego nie zawęża.',
      },
      emptyGroupDied: {
        one: '{count} warunek czeka, aż zniknie grupa, do której nic nie trafia: jest spełniony od początku gry.',
        few: '{count} warunki czekają, aż znikną grupy, do których nic nie trafia: są spełnione od początku gry.',
        many: '{count} warunków czeka, aż znikną grupy, do których nic nie trafia: są spełnione od początku gry.',
      },
      tributeWithoutGoods: {
        one: '{count} trybut otwiera się bez towarów: żadna reguła nie żąda za niego towarów po otwarciu, więc od razu liczy się jako zapłacony.',
        few: '{count} trybuty otwierają się bez towarów: żadna reguła nie żąda za nie towarów po otwarciu, więc od razu liczą się jako zapłacone.',
        many: '{count} trybutów otwiera się bez towarów: żadna reguła nie żąda za nie towarów po otwarciu, więc od razu liczą się jako zapłacone.',
      },
      signalUnheard: {
        one: '{count} sygnał trafia do gracza, którego plan komputera na niego nie czeka: gra go pomija.',
        few: '{count} sygnały trafiają do graczy, których plany komputera na nie nie czekają: gra je pomija.',
        many: '{count} sygnałów trafia do graczy, których plany komputera na nie nie czekają: gra je pomija.',
      },
      countUngroups: {
        one: '{count} liczenie wyjmuje policzone ze wszystkich grup, a gracz ma takie jednostki postawione w grupach: wypadną z nich przy sprawdzeniu warunku. „Tylko policz” zostawia grupy.',
        few: '{count} liczenia wyjmują policzone ze wszystkich grup, a gracze mają takie jednostki postawione w grupach: wypadną z nich przy sprawdzeniu warunków. „Tylko policz” zostawia grupy.',
        many: '{count} liczeń wyjmuje policzone ze wszystkich grup, a gracze mają takie jednostki postawione w grupach: wypadną z nich przy sprawdzeniu warunków. „Tylko policz” zostawia grupy.',
      },
      readsItself: {
        one: '{count} reguła czeka, aż sama zajdzie: gra nie umie jej ocenić, więc nigdy nie zadziała.',
        few: '{count} reguły czekają, aż same zajdą: gra nie umie ich ocenić, więc nigdy nie zadziałają.',
        many: '{count} reguł czeka, aż same zajdą: gra nie umie ich ocenić, więc nigdy nie zadziałają.',
      },
      runsInLoop: {
        one: '{count} akcja wykonuje akcje reguły, która prowadzi z powrotem do jej własnej reguły: wykonywanie urywa się tam, gdzie wraca do reguły, której akcje już trwają.',
        few: '{count} akcje wykonują akcje reguł, które prowadzą z powrotem do ich własnych reguł: wykonywanie urywa się tam, gdzie wraca do reguły, której akcje już trwają.',
        many: '{count} akcji wykonuje akcje reguł, które prowadzą z powrotem do ich własnych reguł: wykonywanie urywa się tam, gdzie wraca do reguły, której akcje już trwają.',
      },
      counterNeverChanges: {
        one: '{count} warunek porównuje licznik, którego żadna reguła nie ustawia ani nie zmienia: odpowiedź nigdy się nie zmieni.',
        few: '{count} warunki porównują licznik, którego żadna reguła nie ustawia ani nie zmienia: odpowiedź nigdy się nie zmieni.',
        many: '{count} warunków porównuje licznik, którego żadna reguła nie ustawia ani nie zmienia: odpowiedź nigdy się nie zmieni.',
      },
      sharedOnlyMain: {
        one: '{count} wspólny licznik nazywają tylko reguły mapy głównej: żadna mapa podrzędna go nie czyta ani nie zmienia.',
        few: '{count} wspólne liczniki nazywają tylko reguły mapy głównej: żadna mapa podrzędna ich nie czyta ani nie zmienia.',
        many: '{count} wspólnych liczników nazywają tylko reguły mapy głównej: żadna mapa podrzędna ich nie czyta ani nie zmienia.',
      },
      movedWithinArea: {
        one: '{count} przeniesienie z obszaru kończy się w punkcie wewnątrz tego obszaru: gra nikogo wtedy nie przenosi. Wybierz punkt poza obszarem.',
        few: '{count} przeniesienia z obszaru kończą się w punkcie wewnątrz tego obszaru: gra nikogo wtedy nie przenosi. Wybierz punkty poza obszarami.',
        many: '{count} przeniesień z obszaru kończy się w punkcie wewnątrz tego obszaru: gra nikogo wtedy nie przenosi. Wybierz punkty poza obszarami.',
      },
      travelOnMultiplayer: {
        one: '{count} akcja przenosi na inną mapę, a pokój gry wieloosobowej nie uruchomi takiej mapy. Usuń ją albo zdejmij mapę z listy gry wieloosobowej.',
        few: '{count} akcje przenoszą na inną mapę, a pokój gry wieloosobowej nie uruchomi takiej mapy. Usuń je albo zdejmij mapę z listy gry wieloosobowej.',
        many: '{count} akcji przenosi na inną mapę, a pokój gry wieloosobowej nie uruchomi takiej mapy. Usuń je albo zdejmij mapę z listy gry wieloosobowej.',
      },
      unusedPlace: {
        one: '{count} miejsce nie jest używane przez żadną regułę ani plan komputera: może zostało po usuniętej regule.',
        few: '{count} miejsca nie są używane przez żadną regułę ani plan komputera: może zostały po usuniętych regułach.',
        many: '{count} miejsc nie jest używanych przez żadną regułę ani plan komputera: może zostały po usuniętych regułach.',
      },
      unusedGroup: {
        one: '{count} grupa nie jest używana przez żadną regułę ani plan komputera: przynależność do niej niczego w grze nie zmienia.',
        few: '{count} grupy nie są używane przez żadną regułę ani plan komputera: przynależność do nich niczego w grze nie zmienia.',
        many: '{count} grup nie jest używanych przez żadną regułę ani plan komputera: przynależność do nich niczego w grze nie zmienia.',
      },
    },
    texts: {
      missingMainLanguage: {
        one: '{count} tekst nie ma wersji w języku mapy: gracz zobaczy go w innym języku albo wcale.',
        few: '{count} teksty nie mają wersji w języku mapy: gracz zobaczy je w innym języku albo wcale.',
        many: '{count} tekstów nie ma wersji w języku mapy: gracz zobaczy je w innym języku albo wcale.',
      },
      unusedFile: {
        one: '{count} plik mapy nie jest nigdzie używany, a liczy się do limitu plików.',
        few: '{count} pliki mapy nie są nigdzie używane, a liczą się do limitu plików.',
        many: '{count} plików mapy nie jest nigdzie używanych, a liczą się do limitu plików.',
      },
      writeDescription: 'Dodaj krótki opis mapy na listę map.',
      filmsStayBehind: {
        one: '{count} film nie zmieści się w tym, co pokój gry wieloosobowej może wysłać: gracze, którzy dostaną mapę od pokoju, zagrają bez niego.',
        few: '{count} filmy nie zmieszczą się w tym, co pokój gry wieloosobowej może wysłać: gracze, którzy dostaną mapę od pokoju, zagrają bez nich.',
        many: '{count} filmów nie zmieści się w tym, co pokój gry wieloosobowej może wysłać: gracze, którzy dostaną mapę od pokoju, zagrają bez nich.',
      },
      missingTranslations: {
        one: 'Brakuje {count} tekstu {language}: gracz zobaczy go {fallback}.',
        few: 'Brakuje {count} tekstów {language}: gracz zobaczy je {fallback}.',
        many: 'Brakuje {count} tekstów {language}: gracz zobaczy je {fallback}.',
      },
    },
    terrain: {
      unknownMaterial:
        'Mapa nazywa podłoże „{name}”, którego ta wersja gry nie zna: edytor nie dobierze dla niego wzorów ani styków.',
      unknownPattern:
        'Mapa używa wzoru podłoża „{name}”, którego ta wersja gry nie zna: gra pokaże te pola inaczej, a ludzie chodzą po nich jak po zwykłym lądzie.',
      unknownTransition:
        'Mapa używa styku podłoży „{name}”, którego ta wersja gry nie zna: gra go nie narysuje.',
    },
    objects: {
      unknownObjectType: 'Mapa stawia obiekt „{name}”, którego ta wersja gry nie zna: gra go nie postawi.',
      chestWithoutContents:
        'Skrzynia „{name}” nie ma podanej zawartości: otwarta da to, co oznacza numer jej poziomu, albo nic.',
      fishOffWater: {
        one: '{count} ławica ryb leży poza wodą: żaden rybak jej nie złowi.',
        few: '{count} ławice ryb leżą poza wodą: żaden rybak ich nie złowi.',
        many: '{count} ławic ryb leży poza wodą: żaden rybak ich nie złowi.',
      },
      unitOffLand: {
        one: '{count} jednostka stoi na wodzie albo na ziemi, po której nie da się chodzić: w grze utknie.',
        few: '{count} jednostki stoją na wodzie albo na ziemi, po której nie da się chodzić: w grze utkną.',
        many: '{count} jednostek stoi na wodzie albo na ziemi, po której nie da się chodzić: w grze utkną.',
      },
      ignoredLink: {
        one: '{count} osoba ma dom lub pracę, które gra pominie: dom, który nie jest domem, praca w domu, inny zawód, inny gracz, pełny albo nieznany budynek.',
        few: '{count} osoby mają dom lub pracę, które gra pominie: dom, który nie jest domem, praca w domu, inny zawód, inny gracz, pełny albo nieznany budynek.',
        many: '{count} osób ma dom lub pracę, które gra pominie: dom, który nie jest domem, praca w domu, inny zawód, inny gracz, pełny albo nieznany budynek.',
      },
      houseInWater: {
        one: '{count} budynek stoi w wodzie albo ma w niej drzwi: gra go nie postawi.',
        few: '{count} budynki stoją w wodzie albo mają w niej drzwi: gra ich nie postawi.',
        many: '{count} budynków stoi w wodzie albo ma w niej drzwi: gra ich nie postawi.',
      },
    },
    check: {
      staleMark: {
        one: '{count} oznaczenie „Tak ma być” dotyczy czegoś, czego na mapie już nie ma: nic nie oznacza.',
        few: '{count} oznaczenia „Tak ma być” dotyczą czegoś, czego na mapie już nie ma: nic nie oznaczają.',
        many: '{count} oznaczeń „Tak ma być” dotyczy czegoś, czego na mapie już nie ma: nic nie oznaczają.',
      },
    },
    blocks: {
      emptyField: {
        one: 'W regułach jest {count} puste pole „{field}” (reguł z takimi polami: {subjects}). Gra nie wczyta mapy, dopóki go nie uzupełnisz.',
        few: 'W regułach są {count} puste pola „{field}” (reguł z takimi polami: {subjects}). Gra nie wczyta mapy, dopóki ich nie uzupełnisz.',
        many: 'W regułach jest {count} pustych pól „{field}” (reguł z takimi polami: {subjects}). Gra nie wczyta mapy, dopóki ich nie uzupełnisz.',
      },
      emptyPlanField: {
        one: 'Plan komputera gracza {seat} ({seatName}) ma {count} puste pole. Gra nie wczyta mapy, dopóki go nie uzupełnisz.',
        few: 'Plan komputera gracza {seat} ({seatName}) ma {count} puste pola. Gra nie wczyta mapy, dopóki ich nie uzupełnisz.',
        many: 'Plan komputera gracza {seat} ({seatName}) ma {count} pustych pól. Gra nie wczyta mapy, dopóki ich nie uzupełnisz.',
      },
    },
  },
  conversion: {
    noScript: 'Mapa nie ma skryptu: graczy, budynków, ludzi ani reguł.',
    noTexts: 'Mapa nie ma tekstów: opisu, tekstów reguł ani stron odprawy.',
    lostRows:
      'Wiersze oryginału, których format mapy nie mieści, pominięte; mapa może przez to grać inaczej: {count}.',
    resolvedLines:
      'Linie reguł pominięte albo zastąpione przy konwersji: skutek, którego gra nie może wykonać, pominięto, a warunek, który gra ocenia zawsze tak samo, zapisano jako „od razu” albo „nigdy”: {count}.',
    unreadSeatRows:
      'Pominięte wiersze o graczach, z którymi gra nic nie robi (nazwa lub flaga gracza, którego mapa nie ma, relacja z kimś, kto nie jest graczem, zakaz czegoś, czego gra nie zna, powtórzony warunek komputera): {count}.',
    skippedUnits:
      'Pominięte budynki, ludzie i zwierzęta, które pomija też gra, bo ich nazwy nie ma w danych gry albo stoją poza mapą lub na zajętym miejscu: {count}.',
    droppedDetails:
      'Pominięte szczegóły budynków i ludzi, które pomija też gra (towar, którego gra nie zna, albo powiązanie z czymś, czego nie ma na mapie): {count}.',
    missingTexts:
      'Teksty, które wymieniają reguły, a których nie ma w folderze mapy, zostają puste: {count}.',
    missingPages:
      'Strony odprawy, które otwierają reguły, a których nie ma w folderze mapy, zostają puste: {count}.',
  },
} as const satisfies EditorMessages['check'];
