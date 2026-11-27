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
    cancel: {
      keys: 'Rechte Maustaste, Esc',
      does: 'bricht ab, was gerade läuft: einen Pinselstrich (er hinterlässt keinen Schritt zum Rückgängigmachen), das Einfügen, das Verschieben, das Zeigen auf die Karte',
    },
    drag: {
      keys: 'Mittlere Maustaste + ziehen, Leertaste + ziehen',
      does: 'verschiebt die Ansicht im Griff: der Punkt unter dem Mauszeiger bleibt unter ihm',
    },
    edge: {
      keys: 'Mauszeiger am Bildschirmrand',
      does: 'verschiebt die Ansicht wie im Spiel, nach der Einstellung für das Scrollen am Rand',
    },
    wheel: {
      keys: 'Mausrad, zwei Finger auf dem Touchpad',
      does: 'zoomt dort, wo der Mauszeiger steht, von 20% bis 300%',
    },
    pick: {
      keys: 'Alt + Klick',
      does: 'nimmt von der Karte, womit das Werkzeug malt: einen Untergrund, eine Höhe, eine Tönung oder eine Objektart',
    },
    minimap: { keys: 'Klick auf die Minikarte, Ziehen darauf', does: 'bringt die Ansicht dorthin' },
    undo: {
      keys: 'Strg + Z, Strg + Umschalt + Z, Strg + Y',
      does: 'rückgängig, wiederholen (auf dem Mac Cmd)',
    },
    save: { keys: 'Strg + S', does: 'speichert die Karte sofort' },
    clipboard: {
      keys: 'Strg + C, Strg + X, Strg + V',
      does: 'im Gelände: den mit „Auswählen“ gewählten Kartenteil kopieren, ausschneiden und einfügen',
    },
    brush: { keys: '[, ]', does: 'kleinerer und größerer Pinsel (Gelände, Objekte)' },
    letters: {
      keys: 'Buchstaben',
      does: 'wählen die Werkzeuge des Arbeitsschritts: den Buchstaben nennt der Tooltip des Werkzeugs',
    },
    arrows: {
      keys: 'Pfeiltasten',
      does: 'verschieben die Ansicht, welche Tasten auch immer im Spiel belegt sind',
    },
    zoom: {
      keys: 'Strg + Plus, Strg + Minus, Strg + 0',
      does: 'heranzoomen, herauszoomen, Zoom 100%. Ein Schritt über 100% hält bei 100% an',
    },
    flat: { keys: 'V', does: 'die flache Ansicht „Untergrundarten“' },
    pane: { keys: 'M', does: 'Karte im breiten Aufbau zeigen oder ausblenden (Regeln, Texte und Dateien)' },
    help: { keys: 'F1', does: 'diese Hilfe' },
    play: { keys: 'F5', does: 'Spielen: speichert die Karte und öffnet darauf den Spielstart' },
    problems: { keys: 'F8, Umschalt + F8', does: 'nächstes und vorheriges Problem der Prüfliste' },
    escape: {
      keys: 'Esc',
      does: 'schließt nur, was oben offen ist: ein Fenster, dann das Einfügen oder eine Auswahl. Verlässt nie den Editor',
    },
  },
  stagesIntro:
    'Eine Karte entsteht in sechs Arbeitsschritten, in der Reihenfolge der Reiter. Das Zeichen auf einem Reiter sagt, ob der Schritt Hinweise hat oder das Spiel verhindert.',
  stages: {
    terrain:
      'Untergrund, Wasser, Tönungen und Straßen malen, Gelände anheben und glätten, Wettergebiete zeichnen. Ufer und Übergänge zwischen Untergründen legen sich selbst; „Feld korrigieren“ ändert sie von Hand in einem Feld. „Auswählen“ nimmt ein Rechteck der Karte zum Kopieren, Ausschneiden, Verschieben und Einfügen, auch gespiegelt oder um 180° gedreht. „Größe“ in der unteren Leiste ändert die Größe der Karte.',
    objects:
      '„Streuen“ setzt mit einem Strich eine natürliche Gruppe: einen Wald, eine Lichtung, eine Erzader. „Setzen“ setzt ein Objekt pro Klick, auch Gebäude, Leute und Fahrzeuge der Spieler. „Auswählen“ zeigt ein Gebäude, eine Person oder ein Fahrzeug mit Besitzer, Stufe, Beruf und Vorräten. „Radierer“ nimmt Objekte unter dem Pinsel weg. „Auf der Karte finden…“ führt zu jedem Objekt einer Art.',
    players:
      'Wer spielt, mit welchem Stamm und welcher Farbe, und wo jeder Spieler beginnt. Ein Start kommt mit seinen Gebäuden, Leuten und Vorräten auf die Karte. Hier auch: Teams und Verhältnisse, die Raumeinstellungen und der Computerplan. „Starts vergleichen“ zeigt nebeneinander, womit jeder Spieler beginnt und was um seinen Start liegt.',
    rules:
      'Was während des Spiels geschieht und wie es endet. Eine Regel hat Bedingungen und Aktionen: Sind die Bedingungen erfüllt, führt das Spiel die Aktionen aus. „Fertige Regeln“ legen ganze Sätze an, etwa Angriffswellen oder ein Ziel mit Belohnung. Orte und Gruppen werden auf der Karte gewählt. Die Seite „Wie Regeln wirken“ sagt, wann das Spiel sie prüft.',
    texts:
      'Name und Beschreibung der Karte, die Texte von Regeln und Zielen, die Seiten der Einleitung, Bilder und Aufnahmen. Jeder Text kann mehrere Sprachen haben; der Editor zeigt, welche Übersetzungen fehlen.',
    check:
      'Was das Spiel verhindert und was zu prüfen ist. Jede Zeile führt zu der Stelle, an der es behoben wird; F8 geht zur nächsten. Ein Hinweis, der bleiben soll, wird als „So gewollt“ markiert. Unten steht „In Datei speichern“.',
  },
  maps: {
    library: {
      title: 'Meine Karten',
      text: 'Alle deine Karten. Sie stehen auch in der Kartenliste des Spiels. Hier öffnest, duplizierst, speicherst du Karten in eine Datei und löschst sie (eine gelöschte wartet im Papierkorb), beginnst eine neue Karte oder eine Kopie einer Spielkarte und kehrst ins Menü zurück.',
    },
    saving: {
      title: 'Speichern',
      text: 'Eine Karte aus „Meine Karten“ speichert sich kurz nach jeder Änderung selbst; ob sie gespeichert ist, steht neben dem Kartennamen in der oberen Leiste. Eine Kopie einer Spielkarte und eine neue Karte kommen beim ersten Speichern (Strg + S) zu „Meine Karten“.',
    },
    files: {
      title: 'Dateien',
      text: '„In Datei speichern“ schreibt die ganze Karte in eine ZIP-Datei, zum Verschicken oder Aufbewahren. „Aus Datei laden“ und „Ordner laden“ in „Meine Karten“ und auf dem ersten Bildschirm des Editors lesen eine solche Datei oder eine Karte des alten Spiels (ZIP, RAR, C2M, EXE-Installer, Ordner mit map.dat) als neue Karte ein.',
    },
    play: {
      title: 'Spielen',
      text: '„Spielen“ (F5) speichert die Karte und öffnet darauf einen gewöhnlichen Spielstart. Lädt das Spiel die Karte nicht, zeigt es, was zu beheben ist. Zurück: im Spiel Esc drücken und „Zurück zum Editor“ wählen. Der Editor öffnet sich im selben Arbeitsschritt, mit der Karte, wie sie vor dem Spiel gespeichert wurde, und mit einem neuen Verlauf zum Rückgängigmachen.',
    },
  },
  rules: {
    checks: {
      one: 'Jede {count} Sekunde prüft das Spiel jede eingeschaltete Regel, von oben nach unten in der Liste. Einmal prüft es auch gleich beim Öffnen der Karte, sodass eine Einleitung zum Start sofort erscheint.',
      few: 'Alle {count} Sekunden prüft das Spiel jede eingeschaltete Regel, von oben nach unten in der Liste. Einmal prüft es auch gleich beim Öffnen der Karte, sodass eine Einleitung zum Start sofort erscheint.',
      many: 'Alle {count} Sekunden prüft das Spiel jede eingeschaltete Regel, von oben nach unten in der Liste. Einmal prüft es auch gleich beim Öffnen der Karte, sodass eine Einleitung zum Start sofort erscheint.',
    },
    fires:
      'Eine Regel greift, wenn so viele ihrer Bedingungen erfüllt sind, wie sie verlangt: alle zugleich, irgendeine, mindestens die Hälfte oder keine. Dann schaltet sie sich aus und führt ihre Aktionen der Reihe nach aus.',
    once: 'Eine Regel greift einmal. Damit sie wieder greift, muss etwas sie wieder einschalten: sie selbst („Wiederholen“) oder eine andere Regel.',
    clock:
      'Die Uhr einer Regel läuft ab dem Einschalten. „10 Minuten sind vergangen“ in einer Regel, die in Minute 20 eingeschaltet wurde, gilt ab Minute 30.',
    levels:
      'Das Spiel merkt sich keine Bedingung: Es liest jede bei jeder Prüfung neu. „Spieler 3 hat mindestens 50 Einwohner“ gilt bei jeder Prüfung, solange es stimmt; eine Einheit, die ein Gebiet verlässt, macht ihre Bedingung wieder unwahr.',
    tryOut:
      'Eine Regel probierst du mit „Spielen“ aus: Das ist ein gewöhnliches Spiel ohne Testmodus, daher sagt der Editor nie voraus, wann eine Regel greift.',
  },
  showHints: 'Hinweise der Arbeitsschritte zeigen',
  hintsShown: 'Die Hinweise erscheinen wieder in den Arbeitsschritten {stages}.',
  openKnowledge: 'Wissen öffnen',
  hint: {
    title: 'Hinweis',
    dismiss: 'Verstanden',
    terrain:
      'Wähle links einen Untergrund aus der Palette und ziehe die Maus über die Karte. Ufer und Übergänge zwischen Untergründen entstehen von selbst.',
    objects: 'Wähle „Streuen“ und „Wald“ und ziehe dann über die Karte, wo die Bäume wachsen sollen.',
    players:
      'Jeder Spieler hat hier eine Zeile mit Name, Stamm und Farbe. „Start setzen“ und ein Klick auf die Karte setzen seinen Start, mit Gebäuden, Leuten und Vorräten.',
    check: 'Jede Zeile führt zu der Stelle, an der das Problem behoben wird. F8 geht zur nächsten.',
  },
} as const satisfies EditorMessages['help'];
