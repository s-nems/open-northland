export const first = {
  subtitle: { none: 'Nie masz jeszcze żadnej mapy. Od czego zaczniesz?', some: 'Od czego zaczniesz?' },
  blank: {
    title: 'Pusta mapa',
    text: 'Wybierasz rodzaj, rozmiar i podłoże, a resztę malujesz po swojemu.',
    players:
      'Zanim da się na niej zagrać, nowa mapa potrzebuje graczy i ich startów: dodasz je w etapie „Gracze”.',
    start: 'Zacznij od pustej mapy',
  },
  copy: {
    title: 'Kopia mapy z gry',
    text: 'Otwierasz gotową mapę i zmieniasz, co chcesz. Oryginał w grze zostaje nietknięty.',
    all: 'Wszystkie mapy z gry',
  },
  library: 'Moje mapy ({count})',
  libraryTip: 'Twoje zapisane mapy, z wyszukiwaniem i koszem',
  newMap: {
    title: 'Nowa mapa',
    subtitle: 'Wszystko to zmienisz później.',
    kind: 'Rodzaj mapy',
    kinds: {
      skirmish: {
        name: 'Potyczka',
        note: 'O tym, kto gra którym graczem, decyduje się przed startem gry. Wygrywa ten, kto pokona wszystkich rywali. Reguł nie potrzebujesz.',
      },
      scenario: {
        name: 'Scenariusz',
        note: 'Mapa z fabułą: z góry wiadomo, którym graczem gra człowiek. Odprawy, cele i reguły prowadzą rozgrywkę.',
      },
    },
    size: 'Rozmiar',
    sizes: { small: 'Mała', medium: 'Średnia', large: 'Duża', custom: 'Własny rozmiar' },
    cells: '{width} x {height} pól',
    customNote: 'od {least} do {most} pól na bok',
    width: 'Szerokość w polach',
    height: 'Wysokość w polach',
    ground: 'Podłoże na start',
    groundTip: '{ground}: tym podłożem zaczyna się cała mapa',
    name: 'Nazwa mapy',
    cancel: 'Anuluj',
    create: 'Utwórz mapę',
    terrain: 'Teren na start',
    terrains: {
      plain: { name: 'Jedno podłoże', note: 'Rozmiar i podłoże wybierasz poniżej.' },
      picture: {
        name: 'Własny obraz',
        note: 'Plan z programu graficznego, rozciągnięty na rozmiar mapy. Edytor doda wzgórza.',
      },
    },
    picture: {
      choose: 'Wybierz obraz…',
      chooseTip: 'Obraz PCX albo PNG z dysku; możesz go też upuścić na podgląd',
      drop: 'Upuść tu obraz PCX albo PNG',
      none: 'Nie wybrano obrazu',
      hint: 'Maluj kolorami z legendy. Obraz od {least} do {most} pikseli na bok rozciąga się na rozmiar mapy wybrany wyżej.',
      reading: 'Wczytuję obraz…',
      picture: 'Obraz',
      map: 'Mapa',
      size: 'Obraz {width} x {height} pikseli',
      template: 'Pobierz wzór',
      templateTip:
        'Obraz PCX {side} x {side} pikseli: sama łąka i paleta z kolorami legendy, do malowania w programie graficznym',
      templateFile: 'wzor-mapy.pcx',
      legend: 'Legenda: kolor i podłoże',
      colourTip: '{ground}: kolor {hex}, w palecie wzoru numer {index}',
      strange:
        '{share} obrazu ma kolory spoza legendy. Te pola dostaną podłoże „{ground}”; na podglądzie mapy są różowe.',
      strangeTip: 'Kolor spoza legendy: {hex}',
      refusals: {
        fileSize: 'Ten plik ma {size} MB, a obraz mapy może mieć najwyżej {most} MB.',
        format: 'To nie jest obraz PCX ani PNG.',
        pcxColours:
          'Ten PCX nie ma 256 kolorów z paletą. Zapisz go jako obraz 8-bitowy (256 kolorów) albo jako PNG.',
        pcxLayout: 'Tego PCX nie da się odczytać. Zapisz go ponownie albo jako PNG.',
        broken: 'Nie da się odczytać tego obrazu: plik jest uszkodzony albo niepełny.',
        side: 'Obraz ma {width} x {height} pikseli, a może mieć od {least} do {most} pikseli na bok.',
        noLegendColour:
          'Żaden piksel tego obrazu nie ma koloru z legendy. Maluj kolorami z legendy albo z palety wzoru.',
      },
    },
  },
  gameMaps: {
    title: 'Otwórz kopię mapy z gry',
    subtitle: 'Kopia trafia do „Moich map” pod nową nazwą. Mapa z gry się nie zmienia.',
    search: {
      placeholder: 'Szukaj mapy…',
      label: 'Szukaj mapy z gry',
      tip: 'Szuka w nazwach map, w każdym ich języku',
    },
    open: 'Otwórz kopię',
    openTip: 'Otwiera kopię mapy „{name}”',
    campaign: 'misja kampanii',
    players: { one: '{count} gracz', few: '{count} graczy', many: '{count} graczy' },
    none: 'Nic nie pasuje do tego wyszukiwania.',
    unavailable: 'Nie udało się odczytać listy map z gry.',
    close: 'Zamknij',
  },
  refused: {
    firstScreen: 'Pierwszy ekran edytora',
    title: 'Nie da się utworzyć takiej nowej mapy.',
    kind: 'Adres nie podaje rodzaju mapy, który edytor zna.',
    ground: 'Adres podaje podłoże, od którego nowa mapa nie może się zaczynać.',
    picture:
      'Obraz, z którego miała powstać ta mapa, nie jest już wczytany, na przykład po odświeżeniu strony. Wróć do pierwszego ekranu i wybierz go jeszcze raz.',
  },
} as const;
