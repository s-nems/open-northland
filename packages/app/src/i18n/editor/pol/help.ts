import type { EditorMessages } from '../eng/index.js';

export const help = {
  pagesLabel: 'Strony pomocy',
  pages: { controls: 'Mysz i klawisze', stages: 'Etapy', maps: 'Mapy i gra', rules: 'Jak działają reguły' },
  mouse: 'Mysz',
  keys: 'Klawisze',
  note: 'Dolny pasek zawsze mówi, co teraz robi mysz.',
  rows: {
    left: { keys: 'Lewy przycisk', does: 'używa narzędzia etapu: maluje, stawia, zaznacza, wskazuje' },
    place: {
      keys: 'Klik z „Postaw” pojedynczo',
      does: 'stawia obiekt widoczny pod kursorem dokładnie w tym miejscu; gdy nie może, mówi dlaczego przy kursorze i po kliknięciu',
    },
    cancel: {
      keys: 'Prawy przycisk, Esc',
      does: 'przerywa to, co trwa: pociągnięcie pędzla (nie zostawia kroku cofania), wklejanie, przenoszenie, wskazywanie na mapie; gdy nic nie trwa, odkłada narzędzie i wraca do wskaźnika',
    },
    drag: {
      keys: 'Środkowy przycisk + przeciągnij, Spacja + przeciągnij',
      does: 'przesuwa widok chwytem: punkt pod kursorem zostaje pod kursorem',
    },
    edge: {
      keys: 'Kursor przy krawędzi ekranu',
      does: 'przesuwa widok jak w grze, według ustawienia przewijania krawędzią',
    },
    wheel: {
      keys: 'Kółko, dwa palce na gładziku',
      does: 'przybliża i oddala w miejscu kursora, od {least}% do {most}%',
    },
    selectDrag: {
      keys: 'Przeciągnięcie',
      does: 'wskaźnikiem w Obiektach i „Zaznacz” w Terenie od pustego miejsca zaznacza prostokąt; przeciągnięcie zaznaczonych obiektów przenosi je',
    },
    shiftClick: {
      keys: 'Shift + klik, Shift + przeciągnięcie',
      does: 'dodaje obiekt albo prostokąt do zaznaczenia w Obiektach; Shift + klik w zaznaczony obiekt go odejmuje',
    },
    jump: {
      keys: 'Klik w obiekt',
      does: 'w Graczach, Regułach, Tekstach i Sprawdzeniu, a w Terenie ze wskaźnikiem, otwiera Obiekty z tym obiektem zaznaczonym',
    },
    pick: {
      keys: 'Alt + klik',
      does: 'pobiera z mapy to, czym maluje narzędzie: podłoże, wysokość, barwę albo rodzaj obiektu',
    },
    minimap: { keys: 'Klik na minimapie, przeciągnięcie po niej', does: 'przenosi widok w to miejsce' },
    undo: { keys: 'Ctrl + Z, Ctrl + Shift + Z, Ctrl + Y', does: 'cofnij, ponów (na Macu Cmd)' },
    save: { keys: 'Ctrl + S', does: 'zapisuje mapę od razu' },
    clipboard: {
      keys: 'Ctrl + C, Ctrl + X, Ctrl + V',
      does: 'w Terenie kopiuje, wycina i wkleja fragment mapy zaznaczony narzędziem „Zaznacz”, w Obiektach kopiuje i wkleja zaznaczone obiekty. Schowek zostaje po otwarciu innej mapy',
    },
    remove: { keys: 'Delete, Backspace', does: 'usuwa zaznaczone obiekty (Obiekty)' },
    brush: { keys: '[, ]', does: 'mniejszy i większy pędzel (Teren, Obiekty)' },
    letters: { keys: 'Litery', does: 'wybierają narzędzia etapu: literę narzędzia podaje jego podpowiedź' },
    pointer: {
      keys: 'Q',
      does: 'wskaźnik, czyli zwykły kursor (Teren, Obiekty)',
    },
    placing: {
      keys: 'P, B',
      does: '„Postaw” w Obiektach: pojedynczo albo pędzlem',
    },
    variant: {
      keys: 'R, Shift + R',
      does: 'następny i poprzedni wariant obiektu stawianego pojedynczo',
    },
    arrows: {
      keys: 'Strzałki',
      does: 'zawsze przesuwają widok, choćby w grze ustawiono inne klawisze. Tylko rząd zakładek, do którego doszedłeś klawiszem Tab, chodzi nimi po zakładkach',
    },
    zoom: {
      keys: 'Ctrl + plus, Ctrl + minus, Ctrl + 0',
      does: 'przybliża, oddala, wraca do 100%. Przybliżanie i oddalanie klawiszami zawsze zatrzymuje się na 100%',
    },
    flat: { keys: 'V', does: 'płaski widok „Rodzaje podłoża”' },
    pane: {
      keys: 'M',
      does: 'pokaż lub schowaj mapę w szerokim układzie: w Regułach, w Tekstach i plikach i przy tabelach etapu Gracze',
    },
    help: { keys: 'F1', does: 'ta pomoc' },
    play: {
      keys: 'F5',
      does: 'Zagraj: sprawdza mapę i otwiera okienko „Zagraj na tej mapie”. Mapę zapisuje dopiero „Zapisz i zagraj”',
    },
    problems: { keys: 'F8, Shift + F8', does: 'następny i poprzedni problem z listy Sprawdzenia' },
    escape: {
      keys: 'Esc',
      does: 'cofa jedną rzecz naraz, od najbliższej: zamyka okienko albo menu, przerywa pociągnięcie lub przeciąganie, odkłada narzędzie i wraca do wskaźnika, odznacza; gdy nic z tego nie trwa, otwiera menu edytora. Nigdy nie wychodzi z edytora',
    },
  },
  stagesIntro:
    'Mapę robi się w sześciu etapach, w kolejności zakładek. Znak na zakładce mówi, czy etap ma uwagi albo blokuje grę.',
  stages: {
    terrain:
      'Malujesz podłoże, wodę, barwy i drogi. „Podnieś”, „Obniż”, „Wygładź” i „Ustaw wysokość” rzeźbią teren, a „Obszar pogody” rysuje pogodę, z którą mapa zaczyna; „Nierówności” podnoszą i obniżają teren według wzoru, który widzisz i zmieniasz: wzór ustala kształt, a każde pociągnięcie dodaje go jeszcze raz. Brzegi i styki podłoży układają się same; „Popraw pole” zmienia je ręcznie w jednym polu. „Zaznacz” bierze prostokąt mapy: kopiujesz go, wycinasz, przenosisz (D) i wklejasz, także odbity w poziomie (X) albo w pionie (Y), obrócony o 180° (O) albo o 90° (Shift + O). Ćwierć obrotu rozciąga kształt, bo siatka mapy nie jest kwadratowa, a mury i drogi po skosie rozpadają się na kawałki: panel mówi o tym przed wklejeniem. Skopiowany fragment zostaje po otwarciu innej mapy w tym samym oknie, więc wkleisz go i tam; jednostki, mury i bramy trafiają do graczy o tych samych numerach. Rozmiar mapy zmienia „Rozmiar” na dolnym pasku. Pod przyciskami „Zaznacz” wypełnisz zaznaczenie jednym podłożem albo jedną wysokością, a „Zamień podłoże…” zamienia jedno podłoże na drugie w zaznaczeniu albo, bez niego, na całej mapie.',
    objects:
      '„Postaw” stawia obiekty na dwa sposoby. Pojedynczo (P) obiekt widoczny pod kursorem staje dokładnie tam, gdzie klikniesz; R zmienia wariant, na przykład obraz drzewa. Pędzlem (B) jedno pociągnięcie rozsiewa obiekty tak, jak rosną w naturze. Dopóki nie wybierzesz sposobu sam, rodzaj stawia się pojedynczo, a mieszanka, jak „Las” albo „Żyła złota”, pędzlem; sposób wybrany przełącznikiem „Jak stawia” zostaje przy kolejnych wyborach. Pojedynczo stawiasz jedno zwierzę, stado rozsiewa pędzel. Budynki, ludzi i wehikuły graczy stawiasz tylko pojedynczo. Wskaźnik zaznacza obiekty: klik jeden, Shift + klik dodaje albo odejmuje, a prostokąt bierze wszystko, co obejmie, z tego, co wybierasz w „Zaznaczaj”. Zaznaczone przeciągasz w inne miejsce, kopiujesz i wklejasz, także na innej mapie, albo usuwasz. Jeden obiekt pokazuje swoje właściwości: rodzaj, właściciela, poziom albo zawód, pozycję, grupy i reguły, które go używają; kilka pokazuje podsumowanie i wspólnego właściciela. „Gumka” zdejmuje obiekty spod pędzla. „Znajdź na mapie…” prowadzi do każdego obiektu danego rodzaju.',
    players:
      'Kto gra, jakim plemieniem i kolorem, i gdzie zaczyna. Start stawiasz na mapie razem z jego budynkami, ludźmi i zapasami. Tu są też drużyny i stosunki, ustawienia pokoju i plan komputera. „Porównanie startów” pokazuje obok siebie, z czym każdy gracz zaczyna i co ma wokół startu.',
    rules:
      'Co dzieje się w trakcie gry i jak się ona kończy. Reguła ma warunki i skutki: gdy warunki są spełnione, gra wykonuje skutki. „Gotowe reguły” robią całe zestawy, na przykład fale ataków albo cel z nagrodą. Miejsca i grupy wskazujesz na mapie. Strona „Jak działają reguły” mówi, kiedy gra je sprawdza.',
    texts:
      'Nazwa i opis mapy, teksty reguł i celów, strony odprawy, obrazy i nagrania. Każdy tekst może mieć kilka języków; edytor pokazuje, których tłumaczeń brakuje.',
    check:
      'Co blokuje grę i co warto sprawdzić. Każdy wiersz prowadzi tam, gdzie poprawisz problem; F8 przechodzi do następnego. Uwagę, która ma zostać, oznaczasz „Tak ma być”. Na dole jest „Zapisz do pliku”.',
  },
  maps: {
    library: {
      title: 'Moje mapy',
      text: 'Wszystkie twoje mapy. Są też na liście map w grze. Tu otwierasz, powielasz, zapisujesz do pliku i usuwasz mapy (usunięta czeka w koszu), zaczynasz nową mapę albo kopię mapy z gry i wracasz do menu.',
    },
    saving: {
      title: 'Zapisywanie',
      text: 'Mapa z „Moich map” zapisuje się sama chwilę po każdej zmianie; czy jest zapisana, widać obok nazwy mapy na górnym pasku. Kopia mapy z gry i nowa mapa trafiają do „Moich map” przy pierwszym zapisie (Ctrl + S).',
    },
    files: {
      title: 'Pliki',
      text: '„Zapisz do pliku” zapisuje całą mapę w jednym pliku ZIP, do wysłania albo na kopię. „Wczytaj z pliku” i „Wczytaj folder” w „Moich mapach” i na pierwszym ekranie edytora wczytują taki plik albo mapę starej gry (ZIP, RAR, C2M, instalator EXE, folder z plikiem map.dat) jako nową mapę.',
    },
    subMaps: {
      title: 'Mapy podrzędne',
      text: 'Mapa może mieć w sobie inne mapy, na przykład jaskinię. Każda ma własny teren, obiekty, graczy, reguły, teksty i strony odprawy; obrazy i nagrania są wspólne. Mapy podrzędne dodajesz, nazywasz, opisujesz i usuwasz w Regułach, na karcie „Dodatki” pod listą dodatków. Gdy mapa ma mapy podrzędne, przełącznik na górnym pasku wybiera, którą edytujesz: „Mapa główna” albo jedną z nich, i ma też „Dodaj mapę podrzędną”. Reguła przenosi gracza na mapę podrzędną skutkiem „przejdź na mapę podrzędną”, a z powrotem skutkiem „wróć na mapę główną”. Mapy podrzędne grają tylko w grze jednoosobowej, a „Jak kończy się gra” i „Ustawienia pokoju” ustala mapa główna. Jedna historia cofania obejmuje wszystkie mapy: cofnięcie kroku innej mapy pokazuje tę mapę.',
    },
    play: {
      title: 'Zagraj',
      text: '„Zagraj” (F5) najpierw sprawdza mapę. Gdy gra by jej nie wczytała, edytor odmawia i niczego nie zapisuje: okienko wymienia problemy, każdy z drogą do poprawki, i prowadzi do Sprawdzenia. Gdy mapa jest gotowa, okienko „Zagraj na tej mapie” mówi, co się stanie, a dopiero „Zapisz i zagraj” zapisuje mapę i otwiera zwykły start gry, bez trybu testowego. Powrót: w grze naciśnij Esc i wybierz „Wróć do edytora”. Edytor otworzy się na tym samym etapie, z mapą taką, jak ją zapisano przed grą, i z nową historią cofania.',
    },
    menu: {
      title: 'Menu i ustawienia',
      text: 'Koło zębate na prawym końcu górnego paska, a także Esc, gdy nic innego nie trwa, otwierają menu edytora: ustawienia gry (grafika, skala interfejsu, język, kamera), tę pomoc i powrót do menu gry. Skala interfejsu i grafika zmieniają się od razu. Język, skalę renderowania i podobne edytor stosuje po zamknięciu ustawień, budując widok mapy na nowo; zmiany na mapie zostają.',
    },
  },
  rules: {
    checks: {
      one: 'Co {count} sekundę gra sprawdza każdą włączoną regułę, od góry listy w dół. Sprawdza też raz zaraz po otwarciu mapy, więc odprawa na start pokazuje się od razu.',
      few: 'Co {count} sekundy gra sprawdza każdą włączoną regułę, od góry listy w dół. Sprawdza też raz zaraz po otwarciu mapy, więc odprawa na start pokazuje się od razu.',
      many: 'Co {count} sekund gra sprawdza każdą włączoną regułę, od góry listy w dół. Sprawdza też raz zaraz po otwarciu mapy, więc odprawa na start pokazuje się od razu.',
    },
    fires:
      'Reguła działa, gdy spełniona jest wymagana liczba jej warunków: wszystkie naraz, którykolwiek, co najmniej połowa albo żaden. Wtedy reguła się wyłącza i wykonuje swoje skutki po kolei.',
    once: 'Reguła działa raz. Żeby zadziałała znowu, coś musi ją z powrotem włączyć: ona sama („Powtarzaj”) albo inna reguła.',
    clock:
      'Zegar reguły rusza, gdy reguła się włącza. Warunek „minęło 10 minut” w regule włączonej w 20. minucie gry jest spełniony dopiero od 30. minuty.',
    levels:
      'Gra nie pamięta warunków: przy każdym sprawdzeniu czyta je od nowa. Warunek „gracz 3 ma co najmniej 50 mieszkańców” jest spełniony przy tych sprawdzeniach, przy których to prawda. Tak samo warunek, że jednostka stoi w obszarze: gdy z niego wyjdzie, warunek przestaje być spełniony.',
    tryOut:
      'Regułę wypróbujesz przez „Zagraj”: to zwykła gra, bez trybu testowego, więc edytor nie przewiduje, kiedy reguła zadziała.',
  },
  openKnowledge: 'Otwórz Wiedzę',
} as const satisfies EditorMessages['help'];
