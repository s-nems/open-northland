import type { EditorMessages } from '../eng/index.js';

export const help = {
  pagesLabel: 'Seiten der Hilfe',
  pages: {
    controls: 'Maus und Tasten',
    stages: 'Arbeitsschritte',
    maps: 'Karten und Spiel',
    rules: 'Wie Regeln wirken',
  },
  mouse: 'Maus',
  keys: 'Tasten',
  note: 'Die untere Leiste sagt immer, was die Maus gerade tut.',
  rows: {
    left: {
      keys: 'Linke Maustaste',
      does: 'benutzt das Werkzeug des Arbeitsschritts: malt, setzt, wählt aus, zeigt',
    },
    place: {
      keys: 'Klick mit „Setzen“ einzeln',
      does: 'setzt das Objekt unter dem Mauszeiger genau dorthin; geht es nicht, sagt es den Grund am Mauszeiger und nach dem Klick',
    },
    cancel: {
      keys: 'Rechte Maustaste, Esc',
      does: 'bricht ab, was gerade läuft: einen Pinselstrich (er hinterlässt keinen Schritt zum Rückgängigmachen), das Einfügen, das Verschieben, das Zeigen auf die Karte; läuft nichts, legt es das Werkzeug weg und kehrt zum Zeiger zurück',
    },
    drag: {
      keys: 'Mittlere Maustaste + ziehen, Leertaste + ziehen',
      does: 'zieht die Ansicht mit: Der Punkt unter dem Mauszeiger bleibt unter dem Mauszeiger',
    },
    edge: {
      keys: 'Mauszeiger am Bildschirmrand',
      does: 'verschiebt die Ansicht wie im Spiel, nach der Einstellung für das Scrollen am Rand',
    },
    wheel: {
      keys: 'Mausrad, zwei Finger auf dem Touchpad',
      does: 'zoomt dort, wo der Mauszeiger steht, von {least}% bis {most}%',
    },
    selectDrag: {
      keys: 'Ziehen',
      does: 'mit dem Zeiger in Objekte und „Auswählen“ in Gelände von einer leeren Stelle aus: wählt ein Rechteck aus; Ziehen ausgewählter Objekte verschiebt sie',
    },
    shiftClick: {
      keys: 'Umschalt + Klick, Umschalt + Ziehen',
      does: 'fügt bei den Objekten ein Objekt oder ein Rechteck zur Auswahl hinzu; Umschalt + Klick auf ein ausgewähltes Objekt nimmt es heraus',
    },
    jump: {
      keys: 'Klick auf ein Objekt',
      does: 'öffnet in Spieler, Regeln, Texte und Dateien oder Prüfung und in Gelände mit dem Zeiger den Arbeitsschritt Objekte, mit diesem Objekt ausgewählt',
    },
    pick: {
      keys: 'Alt + Klick',
      does: 'nimmt von der Karte, womit das Werkzeug malt: einen Boden, eine Höhe, eine Tönung oder eine Objektart',
    },
    minimap: { keys: 'Klick auf die Minikarte, Ziehen darauf', does: 'bringt die Ansicht dorthin' },
    undo: {
      keys: 'Strg + Z, Strg + Umschalt + Z, Strg + Y',
      does: 'rückgängig, wiederholen (auf dem Mac Cmd)',
    },
    save: { keys: 'Strg + S', does: 'speichert die Karte sofort' },
    clipboard: {
      keys: 'Strg + C, Strg + X, Strg + V',
      does: 'im Gelände: den mit „Auswählen“ gewählten Kartenteil kopieren, ausschneiden und einfügen; bei den Objekten: die ausgewählten Objekte kopieren und einfügen. Die Zwischenablage bleibt, wenn eine andere Karte geöffnet wird',
    },
    remove: { keys: 'Entf, Rücktaste', does: 'entfernt die ausgewählten Objekte (Objekte)' },
    brush: { keys: '[, ]', does: 'kleinerer und größerer Pinsel (Gelände, Objekte)' },
    letters: {
      keys: 'Buchstaben',
      does: 'wählen die Werkzeuge des Arbeitsschritts: den Buchstaben nennt der Tooltip des Werkzeugs',
    },
    pointer: {
      keys: 'Q',
      does: 'der Zeiger, der normale Mauszeiger (Gelände, Objekte)',
    },
    placing: {
      keys: 'P, B',
      does: '„Setzen“ in Objekte: einzeln oder mit dem Pinsel',
    },
    variant: {
      keys: 'R, Umschalt + R',
      does: 'nächste und vorige Variante des einzeln gesetzten Objekts',
    },
    arrows: {
      keys: 'Pfeiltasten',
      does: 'verschieben immer die Ansicht, auch wenn im Spiel andere Tasten belegt sind. Nur in einer mit Tab erreichten Reiterzeile wechseln sie die Reiter',
    },
    zoom: {
      keys: 'Strg + Plus, Strg + Minus, Strg + 0',
      does: 'heranzoomen, herauszoomen, zurück auf 100%. Mit den Tasten hält der Zoom unterwegs immer bei 100% an',
    },
    flat: { keys: 'V', does: 'die flache Ansicht „Bodenarten“' },
    pane: {
      keys: 'M',
      does: 'Karte im breiten Layout zeigen oder ausblenden: in Regeln, in Texte und Dateien und neben den Tabellen in Spieler',
    },
    help: { keys: 'F1', does: 'diese Hilfe' },
    play: {
      keys: 'F5',
      does: 'Spielen: prüft die Karte und öffnet das Fenster „Auf dieser Karte spielen“. Erst „Speichern und spielen“ speichert die Karte',
    },
    problems: { keys: 'F8, Umschalt + F8', does: 'nächstes und vorheriges Problem der Prüfliste' },
    escape: {
      keys: 'Esc',
      does: 'macht pro Druck eine Sache rückgängig, die nächste zuerst: schließt ein Fenster oder das Menü, bricht einen Strich oder ein Ziehen ab, legt das Werkzeug für den Zeiger weg, hebt die Auswahl auf; läuft nichts davon, öffnet es das Menü des Editors. Verlässt nie den Editor',
    },
  },
  stagesIntro:
    'Eine Karte entsteht in sechs Arbeitsschritten, in der Reihenfolge der Reiter. Das Zeichen auf einem Reiter sagt, ob der Arbeitsschritt Hinweise hat oder das Spiel verhindert.',
  stages: {
    terrain:
      'Boden, Wasser, Tönungen und Straßen malen. „Anheben“, „Absenken“, „Glätten“ und „Höhe setzen“ formen das Gelände, „Wettergebiet“ zeichnet das Wetter, mit dem die Karte beginnt; „Aufrauen“ hebt und senkt das Gelände nach einem Muster, das du siehst und änderst: Das Muster legt die Form fest, und jeder Strich fügt es noch einmal hinzu. Ufer und Übergänge zwischen Böden entstehen von selbst; „Feld korrigieren“ ändert sie von Hand in einem Feld. „Auswählen“ nimmt ein Rechteck der Karte: kopieren, ausschneiden, verschieben (D) und einfügen, auch waagerecht (X) oder senkrecht (Y) gespiegelt, um 180° (O) oder um 90° (Umschalt + O) gedreht. Eine Vierteldrehung streckt die Form, weil das Raster der Karte nicht quadratisch ist, und schräge Mauern und Straßen zerfallen in Stücke: Die Leiste links sagt es vor dem Einfügen. Ein kopierter Teil bleibt, wenn du im selben Fenster eine andere Karte öffnest, und lässt sich dort einfügen; Einheiten, Mauern und Tore gehen an die Spieler mit denselben Nummern. „Größe“ in der unteren Leiste ändert die Größe der Karte. Unter den Knöpfen von „Auswählen“ füllst du die Auswahl mit einem Boden oder einer Höhe, und „Boden ersetzen…“ tauscht einen Boden gegen einen anderen in der Auswahl oder, ohne Auswahl, auf der ganzen Karte.',
    objects:
      '„Setzen“ setzt Objekte auf zwei Arten. Einzeln (P) steht das Objekt unter dem Mauszeiger genau dort, wo du klickst; R wechselt seine Variante, etwa das Bild eines Baums. Mit dem Pinsel (B) verstreut ein Strich Objekte so, wie sie in der Natur wachsen. Solange du die Weise nicht selbst wählst, setzt sich eine Art einzeln, eine Mischung wie „Wald“ oder „Goldader“ mit dem Pinsel; eine mit dem Schalter „Wie es setzt“ gewählte Weise bleibt für die nächsten Wahlen. Einzeln setzt du ein Tier, Herden verstreut der Pinsel. Gebäude, Leute und Fahrzeuge der Spieler setzt du nur einzeln. Der Zeiger wählt Objekte aus: ein Klick nimmt eines, Umschalt + Klick fügt hinzu oder nimmt heraus, und ein Rechteck nimmt alles, was es umfasst, von dem, was unter „Rechteck wählt“ eingestellt ist. Die Auswahl ziehst du an eine andere Stelle, kopierst und fügst sie ein, auch auf einer anderen Karte, oder entfernst sie. Ein Objekt zeigt seine Eigenschaften: Art, Besitzer, Stufe oder Beruf, Position, Gruppen und die Regeln, die es nutzen; mehrere zeigen eine Übersicht und einen gemeinsamen Besitzer. „Radierer“ nimmt Objekte unter dem Pinsel weg. „Auf der Karte finden…“ führt zu jedem Objekt einer Art.',
    players:
      'Wer spielt, mit welchem Stamm und welcher Farbe, und wo jeder Spieler beginnt. Ein Start kommt mit seinen Gebäuden, Leuten und Vorräten auf die Karte. Hier auch: Teams und Verhältnisse, die Raumeinstellungen und der Computerplan. „Starts vergleichen“ zeigt nebeneinander, womit jeder Spieler beginnt und was um seinen Start liegt.',
    rules:
      'Was während des Spiels geschieht und wie es endet. Eine Regel hat Bedingungen und Aktionen: Sind die Bedingungen erfüllt, führt das Spiel die Aktionen aus. „Fertige Regeln“ legen mehrere Regeln auf einmal an, etwa Angriffswellen oder ein Ziel mit Belohnung. Orte und Gruppen zeigst du auf der Karte. Die Seite „Wie Regeln wirken“ sagt, wann das Spiel sie prüft.',
    texts:
      'Name und Beschreibung der Karte, die Texte von Regeln und Zielen, die Seiten der Einleitung, Bilder und Aufnahmen. Jeder Text kann mehrere Sprachen haben; der Editor zeigt, welche Übersetzungen fehlen.',
    check:
      'Was das Spiel verhindert und was zu prüfen ist. Jede Zeile führt dorthin, wo du es behebst; F8 geht zur nächsten. Ein Hinweis, der bleiben soll, wird als „So gewollt“ markiert. Unten steht „In Datei speichern“.',
  },
  maps: {
    library: {
      title: 'Meine Karten',
      text: 'Alle deine Karten. Sie stehen auch in der Kartenliste des Spiels. Hier öffnest und duplizierst du Karten, speicherst sie in eine Datei und entfernst sie (eine entfernte wartet im Papierkorb), beginnst eine neue Karte oder eine Kopie einer Karte aus dem Spiel und kehrst ins Menü zurück.',
    },
    saving: {
      title: 'Speichern',
      text: 'Eine Karte aus „Meine Karten“ speichert sich kurz nach jeder Änderung selbst; ob sie gespeichert ist, steht neben dem Kartennamen in der oberen Leiste. Eine Kopie einer Karte aus dem Spiel und eine neue Karte kommen beim ersten Speichern (Strg + S) zu „Meine Karten“.',
    },
    files: {
      title: 'Dateien',
      text: '„In Datei speichern“ schreibt die ganze Karte in eine ZIP-Datei, zum Verschicken oder Aufbewahren. „Aus Datei laden“ und „Ordner laden“ in „Meine Karten“ und auf dem ersten Bildschirm des Editors lesen eine solche Datei oder eine Karte des alten Spiels (ZIP, RAR, C2M, EXE-Installer, Ordner mit map.dat) als neue Karte ein.',
    },
    subMaps: {
      title: 'Unterkarten',
      text: 'Eine Karte kann andere Karten enthalten, etwa eine Höhle. Jede hat ihr eigenes Gelände, ihre Objekte, Spieler, Regeln, Texte und Seiten der Einleitung; Bilder und Aufnahmen teilen sie sich. Unterkarten fügst du bei den Regeln im Reiter „Zusätze“ unter der Liste der Zusätze hinzu und benennst, beschreibst und löschst sie dort. Hat die Karte Unterkarten, wählt der Umschalter in der oberen Leiste, welche du bearbeitest, „Hauptkarte“ oder eine von ihnen; dort steht auch „Unterkarte hinzufügen“. Eine Regel bringt den Spieler mit der Aktion „wechsle zur Unterkarte“ dorthin und mit „kehre zur Hauptkarte zurück“ wieder zurück. Unterkarten funktionieren nur im Einzelspiel, und „Wie das Spiel endet“ und die „Raumeinstellungen“ legt die Hauptkarte fest. Ein Verlauf zum Rückgängigmachen umfasst alle Karten: Machst du einen Schritt einer anderen Karte rückgängig, zeigt der Editor diese Karte.',
    },
    play: {
      title: 'Spielen',
      text: '„Spielen“ (F5) prüft die Karte zuerst. Würde das Spiel sie nicht laden, lehnt der Editor ab und speichert nichts: Das Fenster nennt die Probleme, jedes mit dem Weg zur Behebung, und führt zur Prüfung. Ist die Karte bereit, sagt das Fenster „Auf dieser Karte spielen“, was geschieht, und erst „Speichern und spielen“ speichert die Karte und öffnet einen gewöhnlichen Spielstart, ohne Testmodus. Zurück: im Spiel Esc drücken und „Zurück zum Editor“ wählen. Der Editor öffnet sich im selben Arbeitsschritt, mit der Karte, wie sie vor dem Spiel gespeichert wurde, und mit einem neuen Verlauf zum Rückgängigmachen.',
    },
    menu: {
      title: 'Menü und Einstellungen',
      text: 'Das Zahnrad am rechten Ende der oberen Leiste und Esc, wenn sonst nichts läuft, öffnen das Menü des Editors: die Einstellungen des Spiels (Grafik, Skalierung der Oberfläche, Sprache, Kamera), diese Hilfe und den Weg zurück ins Menü des Spiels. Skalierung und Grafik ändern sich sofort. Sprache, Renderskalierung und Ähnliches übernimmt der Editor, wenn du die Einstellungen schließt, und baut dazu die Kartenansicht neu auf; deine Änderungen an der Karte bleiben.',
    },
  },
  rules: {
    checks: {
      one: 'Im Abstand von {count} Sekunde prüft das Spiel jede eingeschaltete Regel, von oben nach unten in der Liste. Einmal prüft es auch gleich beim Öffnen der Karte, sodass eine Einleitung zum Start sofort erscheint.',
      few: 'Alle {count} Sekunden prüft das Spiel jede eingeschaltete Regel, von oben nach unten in der Liste. Einmal prüft es auch gleich beim Öffnen der Karte, sodass eine Einleitung zum Start sofort erscheint.',
      many: 'Alle {count} Sekunden prüft das Spiel jede eingeschaltete Regel, von oben nach unten in der Liste. Einmal prüft es auch gleich beim Öffnen der Karte, sodass eine Einleitung zum Start sofort erscheint.',
    },
    fires:
      'Eine Regel greift, wenn so viele ihrer Bedingungen erfüllt sind, wie sie verlangt: alle zugleich, irgendeine, mindestens die Hälfte oder keine. Dann schaltet sie sich aus und führt ihre Aktionen der Reihe nach aus.',
    once: 'Eine Regel greift einmal. Damit sie wieder greift, muss etwas sie wieder einschalten: sie selbst („Wiederholen“) oder eine andere Regel.',
    clock:
      'Die Uhr einer Regel läuft ab dem Einschalten. „10 Minuten sind vergangen“ in einer Regel, die in Minute 20 eingeschaltet wurde, gilt ab Minute 30.',
    levels:
      'Das Spiel merkt sich keine Bedingung: Es liest jede bei jeder Prüfung neu. „Spieler 3 hat mindestens 50 Einwohner“ gilt genau bei den Prüfungen, bei denen es stimmt. Ebenso eine Bedingung, dass eine Einheit in einem Gebiet steht: Sobald sie es verlässt, gilt die Bedingung nicht mehr.',
    tryOut:
      'Eine Regel probierst du mit „Spielen“ aus: Das ist ein gewöhnliches Spiel ohne Testmodus, daher sagt der Editor nie voraus, wann eine Regel greift.',
  },
  openKnowledge: 'Wissen öffnen',
} as const satisfies EditorMessages['help'];
