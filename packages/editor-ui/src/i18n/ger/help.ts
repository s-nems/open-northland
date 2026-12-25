import type { EditorMessages } from '../eng/index.js';

export const help = {
  groups: {
    view: 'Kartenansicht',
    tools: 'Werkzeuge',
    terrain: 'Werkzeuge: Gelände',
    objects: 'Werkzeuge: Objekte',
    selection: 'Auswahl',
    lists: 'Listen und Tabellen',
    editing: 'Bearbeiten',
    saving: 'Speichern und spielen',
  },
  inputs: {
    arrows: 'Pfeiltasten',
    edge: 'Mauszeiger am Rand',
    drag: 'Ziehen',
    click: 'Klick',
    doubleClick: 'Doppelklick',
    openTab: 'Klick auf den Reiter des offenen Arbeitsschritts',
  },
  scoped: '{does} ({scope})',
  does: {
    zoom: 'hinein-, herauszoomen ({least}-{most} %); mit eingeschaltetem Mausrad-Schalter: Alt + Mausrad',
    grab: 'packt und verschiebt die Karte',
    pan: 'verschiebt die Ansicht',
    zoomKeys: 'hinein-, herauszoomen',
    actualSize: 'Maßstab 100 %',
    fit: 'zeigt die ganze Auswahl, ohne Auswahl die ganze Karte',
    flat: 'flache Bodenansicht',
    seeThrough:
      'Gebäude und Bäume werden wie im Spiel durchsichtig (außer in einem Feld, einer Liste oder einem Fenster)',
    grid: 'Raster ein, aus',
    foldPanel:
      'klappt das Panel des Arbeitsschritts ein, damit die Karte die ganze Breite nutzt; ein zweiter Klick zeigt es wieder',
    cleanView:
      'saubere Ansicht für einen Screenshot: blendet die ganze Oberfläche und die Markierungen auf der Karte aus; {key} oder Esc kehrt zurück',
    putDown: 'bricht ab, legt das Werkzeug weg; ohne Werkzeug öffnet es das Menü',
    opposite:
      'das Gegenteil der linken: senkt, entfernt Weg oder Objekte (Setzen: nur desselben Unterbereichs); bricht Einfügen, Aufnehmen von der Karte und Ziehen ab',
    wheelBrush: 'Pinselgröße; mit eingeschaltetem Mausrad-Schalter: das Mausrad allein',
    pick: 'nimmt von der Karte, was gemalt wird',
    brush: 'kleinerer, größerer Pinsel, Wegbreite, Radierer',
    place: 'Setzen: einzeln, mit dem Pinsel',
    squad: 'Setzen mit einer Person: ein Trupp in Reihen',
    run: 'Setzen mit einer Palisade: eine ganze Linie',
    variant: 'nächste, vorige Variante; mit einem Set: neu losen, vorige',
    frame: 'wählt ein Rechteck, verschiebt die Auswahl',
    addRemove: 'fügt zur Auswahl hinzu oder nimmt heraus',
    selectRun: 'wählt eine ganze Palisadenlinie mit ihren Toren aus',
    all: 'wählt die ganze Karte',
    clipboard: 'kopieren, ausschneiden, einfügen',
    duplicate: 'dupliziert, eingefügt, wo du klickst',
    move: 'verschiebt ein Geländestück',
    mirror: 'spiegelt waagerecht, senkrecht',
    turn: 'dreht um 180°, um 90°',
    remove: 'löscht die gewählten Objekte',
    allRules: 'wählt alle Regeln der Liste',
    duplicateRules: 'dupliziert die Regel oder die Auswahl, die Kopien stehen unter den Originalen',
    pickRules: 'wählt mehrere Regeln, einen Bereich davon',
    stepRules: 'nimmt die überquerten Regeln in die Auswahl auf',
    dragRules:
      'verschiebt die Regel oder die Auswahl zwischen zwei Zeilen oder ans Ende des Ordners, auf dessen Überschrift du sie fallen lässt',
    shiftRules:
      'verschiebt die Regel oder die Auswahl um einen Platz nach oben oder unten, auch in den Nachbarordner',
    removeRule: 'löscht die Regel oder den Ordner',
    renameFolder: 'benennt den Ordner um',
    nextCell: 'nächste, vorige Zelle',
    enterCell:
      'speichert und geht nach unten, nach oben; in einer Beschreibung oder Einleitung bricht Umschalt + Enter die Zeile um',
    moveCell: 'wechselt zwischen den Zellen, auch zu „Wo“',
    undo: 'rückgängig',
    redo: 'wiederholen',
    stage: 'öffnet einen Arbeitsschritt, {first} bis {last}',
    search: 'springt ins Suchfeld des offenen Arbeitsschritts',
    save: 'speichert sofort',
    play: 'prüft die Karte, speichert sie nach deiner Bestätigung und öffnet das Spiel',
    problems: 'nächstes, voriges Problem',
    walkPlayers: 'wählt einen Spieler in der Liste',
    intoPlayer: 'öffnet, was in der Liste gewählt ist',
    backToPlayers: 'kehrt zur Spielerliste zurück',
    shiftPlanLine: 'verschiebt eine Bedingung oder Aufgabe des Computerplans',
    shiftRuleLine: 'verschiebt eine Bedingung oder Aktion der geöffneten Regel um eine Stelle',
    followSlot:
      'öffnet die Regel, den Ort, die Gruppe, den Tribut, die Einleitungsseite oder den Text, den ein Feld der Zeile nennt; im Computerplan die Bedingung',
    dragRuleLine:
      'ordnet eine Bedingung oder Aktion der geöffneten Regel an ihrem Griff um; auf eine Regel der Liste gezogen, wandert sie ans Ende von deren Bedingungen oder Aktionen, eine Bedingung vor deren Pause',
  },
  goodToKnow: 'Gut zu wissen',
  search: 'Kürzel suchen: auswählen, rückgängig, Raster',
  searchLabel: 'Hilfe durchsuchen',
  noMatch: 'Nichts passt zu dieser Suche.',
  notes: {
    saved:
      'Eine Karte in „{library}“ steht in der Kartenliste des Spiels und speichert sich selbst, solange beim Speicherstand in der oberen Leiste „Automatisch speichern“ angehakt ist.',
    firstSave: 'Eine neue Karte oder die Kopie einer Spielkarte kommt dort beim ersten {save} hin.',
    versions:
      'Die Versionsschaltfläche neben dem Kartennamen in der oberen Leiste öffnet „{versions}“: benannte Kopien der ganzen Karte, zu denen du zurückkehren kannst; der Editor bewahrt außerdem selbst bis zu {kept} der letzten automatischen Versionen auf. „{versions}“ auf der Karte einer Karte in „{library}“ öffnet dasselbe, ohne die Karte zu öffnen.',
    mapsFolder:
      'Die Karten aus „{library}“ liegen im Kartenordner, den „{showFolder}“ in „{library}“ öffnet. Das Spiel lädt auch ZIP-Dateien und Kartenordner, die du dort ablegst, und die JSON-Dateien einer Karte kannst du in einem Texteditor ändern. Änderungen erscheinen, wenn sich eine Kartenliste das nächste Mal öffnet.',
    seats: 'Spieler werden ab 0 gezählt, wie im Skript; in der Spiellobby ab {lobby}.',
    rules:
      'Das Spiel prüft aktive Regeln alle {seconds} s, von oben nach unten. Ob ein Spieler keine Soldaten mehr hat, fragt „Spieler … hat mindestens 1 Soldaten“, auf das Gegenteil „weniger als 1 Soldaten“ umgeschaltet; Helden sind keine Soldaten.',
    once: 'Eine Regel löst einmal aus. Erneut, wenn etwas sie einschaltet: „{repeat}“ oder eine andere Regel. Für eine genaue Belohnung je 5 Tötungen setzt eine wiederholte Regel einen Zähler auf die Anzahl der vom Spieler getöteten Menschen und zieht einen Zähler der schon bezahlten Tötungen ab; eine zweite zahlt, solange er mindestens 5 ist, und addiert 5 zu den bezahlten.',
    clock:
      'Die Uhr einer Regel zählt ab ihrem Einschalten, nicht ab Spielbeginn. Sie zählt Spielsekunden, die bei Spieltempo ×1 echte Sekunden sind.',
    balance:
      'Die Stärke von Einheiten und Gebäuden und das Können des Computers ändern sich zwischen Spielversionen. Stimme eine Karte nicht auf die genaue Stärke der Truppen ab.',
    items:
      'Eigene Items einer Karte gelten nur auf dieser Karte. Jedes kopiert Funktion und Werte eines Inhalts-Items; eigene Werte ersetzen die kopierten. Der Computer nutzt neue Items nicht von selbst.',
    films:
      'Videos fügst du unter „Texte und Dateien“ → „Dateien“ hinzu; sie laufen auf einer Einleitungsseite oder durch eine Regel. Sie haben neben den anderen Dateien eigene {filmSpace} MiB; wer die Karte von einem Mehrspielerraum erhält, bekommt sie unter Umständen ohne ein großes Video.',
    clipboard: 'Die Zwischenablage bleibt, wenn du eine andere Karte öffnest.',
    mac: 'Auf dem Mac Cmd statt Ctrl drücken.',
  },
} as const satisfies EditorMessages['help'];
