import type { EditorMessages } from '../eng/index.js';

export const check = {
  name: 'Prüfung',
  summary: 'Ob das Spiel die Karte lädt und was sich zu verbessern lohnt.',
  previous: 'Vorheriges',
  next: 'Nächstes',
  previousTip: 'Vorheriges Problem (Umschalt + F4)',
  nextTip: 'Nächstes Problem (F4)',
  at: '{at} von {count}',
  listed: '{count} in der Liste',
  withEach: '{position} · {each}',
  each: '{at} von {count}',
  none: 'keine Probleme',
  sections: {
    blocks: {
      title: 'Verhindert das Spiel',
      note: 'Das Spiel lädt die Karte nicht, bis du das behebst.',
    },
    warning: {
      title: 'Zu prüfen',
      note: 'Das Spiel lädt die Karte. Wenn es so sein soll, markiere den Hinweis als „So gewollt“.',
    },
    todo: {
      title: 'Vor dem ersten Spiel zu tun',
      note: 'Das sind keine Fehler, nur die nächsten Schritte einer neuen Karte.',
    },
    intended: {
      title: 'Gewollt',
      note: 'Sie zählen nicht als Hinweise. Der Vermerk wird in der Karte gespeichert.',
    },
  },
  sectionLabel: '{title}: {count}',
  stage: 'Arbeitsschritt {stage}',
  intended: 'So gewollt',
  intendedAll: 'So gewollt (alle)',
  intendedTip: 'Bleibt abgeblendet in der Liste und zählt nicht mehr als Hinweis',
  intendedAllTip:
    'Markiert alle diese Hinweise auf einmal. Sie bleiben abgeblendet in der Liste und zählen nicht mehr als Hinweise',
  unmark: 'Vermerk aufheben',
  unmarkAll: 'Vermerke aufheben (alle)',
  showEach: 'Alle einzeln zeigen ({count})',
  foldEach: 'Liste einklappen',
  clear: 'Nichts zu beheben. Die Karte ist spielbereit.',
  trail: 'Prüfung {at} von {count}',
  trailFixed: 'Prüfung: behoben, {count} in der Liste',
  trailIntended: 'Prüfung: gewollt, {count} in der Liste',
  jumped: '{at} von {count}: {problem}',
  jumpedNoPlace: '{at} von {count}: {problem} (ohne Ort auf der Karte)',
  backToList: 'Zurück zur Liste',
  nothingToFix: 'Es gibt nichts zu beheben.',
  foot: {
    note: 'Eine Datei mit der Karte, um sie jemandem zu schicken oder als Kopie aufzubewahren. In einem Raum musst du sie nicht schicken: Der Raum gibt die Karte selbst an die Spieler weiter.',
    draftNote: {
      one: 'Das Speichern in eine Datei klappt immer. Jetzt entsteht ein Entwurf: Der Editor öffnet ihn, und das Spiel zeigt ihn in der Liste ausgegraut mit dem Grund, denn {count} Problem verhindert das Spiel.',
      few: 'Das Speichern in eine Datei klappt immer. Jetzt entsteht ein Entwurf: Der Editor öffnet ihn, und das Spiel zeigt ihn in der Liste ausgegraut mit dem Grund, denn {count} Probleme verhindern das Spiel.',
      many: 'Das Speichern in eine Datei klappt immer. Jetzt entsteht ein Entwurf: Der Editor öffnet ihn, und das Spiel zeigt ihn in der Liste ausgegraut mit dem Grund, denn {count} Probleme verhindern das Spiel.',
    },
    save: 'In Datei speichern',
    saveDraft: 'In Datei speichern (Entwurf)',
    tip: 'Eine Datei mit der ganzen Karte: ihren Unterkarten, Bildern und Aufnahmen.',
  },
  steps: {
    intended: 'als „So gewollt“ markiert',
    unmarked: 'Vermerk „So gewollt“ entfernt',
  },
  intendedFull:
    'Die Karte fasst keine weiteren Vermerke „So gewollt“. Entferne einen, um einen neuen zu setzen.',
  moreLinks: 'Und {count} weitere: Geh sie mit F4 oder „Nächstes“ durch.',
  notRun:
    'Die Prüfung, ob das Spiel die Karte lädt, ist nicht gelaufen. Die Liste zeigt, was der Editor selbst geprüft hat; nach der nächsten Änderung versucht er es erneut.',
  omitted:
    'Das Spiel hat nur einen Teil der Hinweise aufgezählt (mindestens {count} ausgelassen). Behebe die in der Liste, dann erscheinen die nächsten.',
  fix: {
    rule: 'Regel #{number} öffnen',
    namedRule: 'Regel #{number} „{label}“ öffnen',
    fill: {
      conditions: 'Regel #{number} ergänzen: Bedingung {index}',
      actions: 'Regel #{number} ergänzen: Aktion {index}',
    },
    line: {
      conditions: 'Regel #{number} öffnen: Bedingung {index}',
      actions: 'Regel #{number} öffnen: Aktion {index}',
    },
    group: 'Gruppe {number} öffnen',
    namedGroup: 'Gruppe „{label}“ öffnen',
    place: 'Ort ({x}, {y}) zeigen',
    namedPlace: 'Ort „{label}“ zeigen',
    seat: 'Spieler {seat} zeigen',
    players: 'Spieler öffnen',
    unit: 'Auf der Karte zeigen',
    text: 'Text zeigen',
    page: 'Einleitungsseite öffnen',
    missingTexts: 'Fehlende Texte zeigen',
    description: 'Beschreibung schreiben',
    file: 'Datei zeigen',
    map: 'Auf der Karte zeigen',
    ending: 'Festlegen, wie das Spiel endet',
    addon: {
      siege: '„Belagerung“ öffnen',
      gearSchedule: '„Ausrüstungslieferungen“ öffnen',
      deathDrops: '„Keine Beute von Gefallenen“ öffnen',
      mode: '„Modus dieser Karte“ öffnen',
    },
    plan: 'Computerplan von Spieler {seat} zeigen',
    fillPlan: 'Computerplan von Spieler {seat} ergänzen',
  },
  problems: {
    players: {
      unlistedSeat:
        'Die Karte nennt Spieler {seat}, den es auf ihr nicht gibt. Das Spiel übergeht alles, was ihn betrifft.',
      addPlayers: 'Spieler hinzufügen: Auf dieser Karte spielt noch niemand.',
      placeStarts: 'Starts der Spieler setzen: wo jeder mit seinem Hauptquartier beginnt.',
      subMapWithoutPlayers: {
        one: '{count} Unterkarte hat noch keine Spieler: Füge die hinzu, die auf ihr spielen sollen.',
        few: '{count} Unterkarten haben noch keine Spieler: Füge die hinzu, die auf ihnen spielen sollen.',
        many: '{count} Unterkarten haben noch keine Spieler: Füge die hinzu, die auf ihnen spielen sollen.',
      },
      computerWithoutUnit: {
        one: '{count} vom Computer gesteuerter Spieler hat keine Einheit, und keine Regel nennt ihn: Er tut im Spiel nichts.',
        few: '{count} vom Computer gesteuerte Spieler haben keine Einheit, und keine Regel nennt sie: Sie tun im Spiel nichts.',
        many: '{count} vom Computer gesteuerte Spieler haben keine Einheit, und keine Regel nennt sie: Sie tun im Spiel nichts.',
      },
      noHeadquarters: {
        one: '{count} Spieler, den ein Mensch nehmen kann, hat im Gefecht Einheiten, aber kein Hauptquartier, mit dem ein Spiel gewöhnlich beginnt.',
        few: '{count} Spieler, die ein Mensch nehmen kann, haben im Gefecht Einheiten, aber kein Hauptquartier, mit dem ein Spiel gewöhnlich beginnt.',
        many: '{count} Spieler, die ein Mensch nehmen kann, haben im Gefecht Einheiten, aber kein Hauptquartier, mit dem ein Spiel gewöhnlich beginnt.',
      },
      closedWithUnits:
        'Spieler {seat} ({seatName}) ist geschlossen, hat aber Einheiten auf der Karte ({units}). Nichts davon erscheint im Spiel.',
      closedNamedByRules:
        'Spieler {seat} ({seatName}) ist geschlossen, aber Regeln nutzen ihn ({rules}). Diese Regeln finden keine seiner Leute oder Gebäude.',
      offerAtNoComputer:
        'Spieler {seat} ({seatName}) hat Handelsangebote, aber das Spiel handelt nur in Gebäuden von Spielern, die der Computer steuert: Diese Angebote wirken nicht.',
      foreignBuildings:
        'Spieler {seat} ({seatName}) besitzt Gebäude eines anderen Stammes ({buildings}). Das Spiel stellt sie auf, und seine Leute arbeiten darin, aber bei eingeschalteter „Berufsentwicklung“, wie standardmäßig, kann der Spieler sie nicht ausbauen.',
      keptLobbyRows: {
        one: '{count} Zeile der Raumeinstellungen kam unverändert aus dem Original: Der Editor zeigt und ändert sie nicht.',
        few: '{count} Zeilen der Raumeinstellungen kamen unverändert aus dem Original: Der Editor zeigt und ändert sie nicht.',
        many: '{count} Zeilen der Raumeinstellungen kamen unverändert aus dem Original: Der Editor zeigt und ändert sie nicht.',
      },
      keptPlanRows: {
        one: 'Im Plan von Spieler {seat} ({seatName}) kam {count} Zeile unverändert aus dem Original: Der Editor zeigt und ändert sie nicht.',
        few: 'Im Plan von Spieler {seat} ({seatName}) kamen {count} Zeilen unverändert aus dem Original: Der Editor zeigt und ändert sie nicht.',
        many: 'Im Plan von Spieler {seat} ({seatName}) kamen {count} Zeilen unverändert aus dem Original: Der Editor zeigt und ändert sie nicht.',
      },
      startApart: {
        one: '{count} Start liegt auf einem anderen Land als die meisten: Seine Leute können die anderen nicht zu Fuß erreichen.',
        few: '{count} Starts liegen auf einem anderen Land als die meisten: Ihre Leute können die anderen nicht zu Fuß erreichen.',
        many: '{count} Starts liegen auf einem anderen Land als die meisten: Ihre Leute können die anderen nicht zu Fuß erreichen.',
      },
      startOnScrap: {
        one: '{count} Start steht auf einem kleinen Stück Land, von dem aus niemand irgendwohin gehen kann.',
        few: '{count} Starts stehen auf kleinen Stücken Land, von denen aus niemand irgendwohin gehen kann.',
        many: '{count} Starts stehen auf kleinen Stücken Land, von denen aus niemand irgendwohin gehen kann.',
      },
    },
    rules: {
      rawCondition: {
        one: '{count} Regelbedingung ist so geschrieben, dass das Spiel sie nicht versteht. Das Spiel hält sie für immer erfüllt.',
        few: '{count} Regelbedingungen sind so geschrieben, dass das Spiel sie nicht versteht. Das Spiel hält sie für immer erfüllt.',
        many: '{count} Regelbedingungen sind so geschrieben, dass das Spiel sie nicht versteht. Das Spiel hält sie für immer erfüllt.',
      },
      rawAction: {
        one: '{count} Regelaktion ist so geschrieben, dass das Spiel sie nicht versteht. Das Spiel tut damit nichts.',
        few: '{count} Regelaktionen sind so geschrieben, dass das Spiel sie nicht versteht. Das Spiel tut damit nichts.',
        many: '{count} Regelaktionen sind so geschrieben, dass das Spiel sie nicht versteht. Das Spiel tut damit nichts.',
      },
      repeatWithoutPause: {
        one: '{count} Regel wiederholt sich ohne eigene Pause und greift daher alle paar Sekunden, solange ihre Bedingungen erfüllt sind.',
        few: '{count} Regeln wiederholen sich ohne eigene Pause und greifen daher alle paar Sekunden, solange ihre Bedingungen erfüllt sind.',
        many: '{count} Regeln wiederholen sich ohne eigene Pause und greifen daher alle paar Sekunden, solange ihre Bedingungen erfüllt sind.',
      },
      wildSeatUnread: {
        one: 'In {count} Regelzeile steht „wild“ dort, wo das Spiel nur die Spieler der Karte liest: Diese Zeile bewirkt nichts.',
        few: 'In {count} Regelzeilen steht „wild“ dort, wo das Spiel nur die Spieler der Karte liest: Diese Zeilen bewirken nichts.',
        many: 'In {count} Regelzeilen steht „wild“ dort, wo das Spiel nur die Spieler der Karte liest: Diese Zeilen bewirken nichts.',
      },
      animalsReadBuildings: {
        one: 'In {count} Regelzeile steht eine Gebäudegruppe dort, wo das Spiel Tiere sucht: Es findet keine.',
        few: 'In {count} Regelzeilen steht eine Gebäudegruppe dort, wo das Spiel Tiere sucht: Es findet keine.',
        many: 'In {count} Regelzeilen steht eine Gebäudegruppe dort, wo das Spiel Tiere sucht: Es findet keine.',
      },
      placeOffMap: {
        one: '{count} Ort liegt außerhalb der Karte: Die Regeln, die ihn nutzen, finden dort nichts.',
        few: '{count} Orte liegen außerhalb der Karte: Die Regeln, die sie nutzen, finden dort nichts.',
        many: '{count} Orte liegen außerhalb der Karte: Die Regeln, die sie nutzen, finden dort nichts.',
      },
      endingFolderGone:
        'Der Regelordner, den der Editor für das Spielende geschrieben hat, ist weg: Die Wahl unter „Wie das Spiel endet“ hat keine eigenen Regeln mehr.',
      noWayToWin:
        'Keine Regel, die das Spiel ausführt, bringt einen Sieg: Das Spiel lädt die Karte, aber niemand kann sie gewinnen.',
      endingWaiting:
        'Das Spielende wartet auf Spieler: Seine Regel entsteht, sobald die Karte einen menschlichen Spieler und einen Gegner hat.',
      endingOutdated:
        'Die Regeln des Spielendes wurden für eine andere Kartenart oder andere Spieler geschrieben, als diese Karte jetzt hat: Wähle das Spielende neu.',
      goalsWithoutLobby:
        'This map is no skirmish yet has goal table rows: the game reads them only in a skirmish, so here the rules alone decide how the match ends.',
      neverSwitchedOn: {
        one: '{count} Regel ist zu Beginn aus, und keine andere Regel schaltet sie ein: Sie greift nie.',
        few: '{count} Regeln sind zu Beginn aus, und keine andere Regel schaltet sie ein: Sie greifen nie.',
        many: '{count} Regeln sind zu Beginn aus, und keine andere Regel schaltet sie ein: Sie greifen nie.',
      },
      anyWithoutConditions: {
        one: '{count} Regel wartet auf „irgendeine der Bedingungen“ und hat keine: Sie greift nie.',
        few: '{count} Regeln warten auf „irgendeine der Bedingungen“ und haben keine: Sie greifen nie.',
        many: '{count} Regeln warten auf „irgendeine der Bedingungen“ und haben keine: Sie greifen nie.',
      },
      pauseUnpaced: {
        one: '{count} Regel wiederholt sich, und ihre letzte Zeitbedingung bremst die Wiederholungen nur, wenn alle Bedingungen gelten müssen: hier nicht.',
        few: '{count} Regeln wiederholen sich, und ihre letzte Zeitbedingung bremst die Wiederholungen nur, wenn alle Bedingungen gelten müssen: hier nicht.',
        many: '{count} Regeln wiederholen sich, und ihre letzte Zeitbedingung bremst die Wiederholungen nur, wenn alle Bedingungen gelten müssen: hier nicht.',
      },
      untaggedGroup: {
        one: 'In {count} Regelzeile ist „alle ohne Gruppe“ gewählt: Das sind fast alle Personen und Gebäude aller Spieler, und das Spielerfeld schränkt es nicht ein.',
        few: 'In {count} Regelzeilen ist „alle ohne Gruppe“ gewählt: Das sind fast alle Personen und Gebäude aller Spieler, und das Spielerfeld schränkt es nicht ein.',
        many: 'In {count} Regelzeilen ist „alle ohne Gruppe“ gewählt: Das sind fast alle Personen und Gebäude aller Spieler, und das Spielerfeld schränkt es nicht ein.',
      },
      emptyGroupDied: {
        one: '{count} Bedingung „niemand lebt mehr“ schaut auf eine Gruppe, in die nichts kommt: Sie gilt vom Spielbeginn an.',
        few: '{count} Bedingungen „niemand lebt mehr“ schauen auf Gruppen, in die nichts kommt: Sie gelten vom Spielbeginn an.',
        many: '{count} Bedingungen „niemand lebt mehr“ schauen auf Gruppen, in die nichts kommt: Sie gelten vom Spielbeginn an.',
      },
      unusedPlace: {
        one: '{count} Ort wird von keiner Regel und keinem Computerplan genutzt: Vielleicht blieb er von einer gelöschten Regel übrig.',
        few: '{count} Orte werden von keiner Regel und keinem Computerplan genutzt: Vielleicht blieben sie von gelöschten Regeln übrig.',
        many: '{count} Orte werden von keiner Regel und keinem Computerplan genutzt: Vielleicht blieben sie von gelöschten Regeln übrig.',
      },
      unusedGroup: {
        one: '{count} Gruppe wird von keiner Regel und keinem Computerplan genutzt: Zu ihr zu gehören ändert im Spiel nichts.',
        few: '{count} Gruppen werden von keiner Regel und keinem Computerplan genutzt: Zu ihnen zu gehören ändert im Spiel nichts.',
        many: '{count} Gruppen werden von keiner Regel und keinem Computerplan genutzt: Zu ihnen zu gehören ändert im Spiel nichts.',
      },
      keptRuleRows: {
        one: '{count} Regel hat Zeilen, die unverändert aus dem Original kamen: Der Editor zeigt und ändert sie nicht.',
        few: '{count} Regeln haben Zeilen, die unverändert aus dem Original kamen: Der Editor zeigt und ändert sie nicht.',
        many: '{count} Regeln haben Zeilen, die unverändert aus dem Original kamen: Der Editor zeigt und ändert sie nicht.',
      },
      keptMapRows: {
        one: '{count} Zeile der Kartendaten kam unverändert aus dem Original: Der Editor zeigt und ändert sie nicht.',
        few: '{count} Zeilen der Kartendaten kamen unverändert aus dem Original: Der Editor zeigt und ändert sie nicht.',
        many: '{count} Zeilen der Kartendaten kamen unverändert aus dem Original: Der Editor zeigt und ändert sie nicht.',
      },
    },
    texts: {
      missingMainLanguage: {
        one: '{count} Text hat keine Fassung in der Sprache der Karte: Der Spieler sieht ihn in einer anderen Sprache oder gar nicht.',
        few: '{count} Texte haben keine Fassung in der Sprache der Karte: Der Spieler sieht sie in einer anderen Sprache oder gar nicht.',
        many: '{count} Texte haben keine Fassung in der Sprache der Karte: Der Spieler sieht sie in einer anderen Sprache oder gar nicht.',
      },
      unusedFile: {
        one: '{count} Datei der Karte wird nirgends genutzt und zählt dennoch zum Dateilimit.',
        few: '{count} Dateien der Karte werden nirgends genutzt und zählen dennoch zum Dateilimit.',
        many: '{count} Dateien der Karte werden nirgends genutzt und zählen dennoch zum Dateilimit.',
      },
      writeDescription: 'Füge eine kurze Beschreibung der Karte für die Kartenliste hinzu.',
      missingTranslations: {
        one: '{count} Text fehlt {language}: Der Spieler sieht ihn {fallback}.',
        few: '{count} Texte fehlen {language}: Der Spieler sieht sie {fallback}.',
        many: '{count} Texte fehlen {language}: Der Spieler sieht sie {fallback}.',
      },
    },
    terrain: {
      unknownMaterial:
        'Die Karte nennt den Boden „{name}“, den diese Spielversion nicht kennt: Der Editor wählt dafür keine Muster und Übergänge.',
      unknownPattern:
        'Die Karte nutzt das Bodenmuster „{name}“, das diese Spielversion nicht kennt: Das Spiel zeigt diese Felder anders, und man läuft darüber wie über gewöhnliches Land.',
      unknownTransition:
        'Die Karte nutzt den Bodenübergang „{name}“, den diese Spielversion nicht kennt: Das Spiel zeichnet ihn nicht.',
    },
    objects: {
      unknownObjectType:
        'Die Karte setzt das Objekt „{name}“, das diese Spielversion nicht kennt: Das Spiel setzt es nicht.',
      fishOffWater: {
        one: '{count} Fischschwarm liegt außerhalb des Wassers: Kein Fischer fängt ihn.',
        few: '{count} Fischschwärme liegen außerhalb des Wassers: Kein Fischer fängt sie.',
        many: '{count} Fischschwärme liegen außerhalb des Wassers: Kein Fischer fängt sie.',
      },
      unitOffLand: {
        one: '{count} Einheit steht auf Wasser oder auf Gelände, das niemand begehen kann: Sie bleibt im Spiel stecken.',
        few: '{count} Einheiten stehen auf Wasser oder auf Gelände, das niemand begehen kann: Sie bleiben im Spiel stecken.',
        many: '{count} Einheiten stehen auf Wasser oder auf Gelände, das niemand begehen kann: Sie bleiben im Spiel stecken.',
      },
      ignoredLink: {
        one: '{count} Person hat ein Zuhause oder einen Arbeitsplatz, die das Spiel ignoriert: anderer Beruf, anderer Spieler, volles oder unbekanntes Gebäude.',
        few: '{count} Personen haben ein Zuhause oder einen Arbeitsplatz, die das Spiel ignoriert: anderer Beruf, anderer Spieler, volles oder unbekanntes Gebäude.',
        many: '{count} Personen haben ein Zuhause oder einen Arbeitsplatz, die das Spiel ignoriert: anderer Beruf, anderer Spieler, volles oder unbekanntes Gebäude.',
      },
      houseInWater: {
        one: '{count} Gebäude steht im Wasser oder hat dort seine Tür: Das Spiel setzt es nicht.',
        few: '{count} Gebäude stehen im Wasser oder haben dort ihre Tür: Das Spiel setzt sie nicht.',
        many: '{count} Gebäude stehen im Wasser oder haben dort ihre Tür: Das Spiel setzt sie nicht.',
      },
    },
    check: {
      staleMark: {
        one: '{count} Vermerk „So gewollt“ betrifft etwas, das es auf der Karte nicht mehr gibt: Er gilt für nichts.',
        few: '{count} Vermerke „So gewollt“ betreffen etwas, das es auf der Karte nicht mehr gibt: Sie gelten für nichts.',
        many: '{count} Vermerke „So gewollt“ betreffen etwas, das es auf der Karte nicht mehr gibt: Sie gelten für nichts.',
      },
    },
    blocks: {
      emptyField: {
        one: 'In den Regeln ist {count} Feld „{field}“ leer (Regeln mit solchen Feldern: {subjects}). Das Spiel lädt die Karte erst, wenn du es ausfüllst.',
        few: 'In den Regeln sind {count} Felder „{field}“ leer (Regeln mit solchen Feldern: {subjects}). Das Spiel lädt die Karte erst, wenn du sie ausfüllst.',
        many: 'In den Regeln sind {count} Felder „{field}“ leer (Regeln mit solchen Feldern: {subjects}). Das Spiel lädt die Karte erst, wenn du sie ausfüllst.',
      },
      emptyPlanField: {
        one: 'Der Computerplan von Spieler {seat} ({seatName}) hat {count} leeres Feld. Das Spiel lädt die Karte erst, wenn du es ausfüllst.',
        few: 'Der Computerplan von Spieler {seat} ({seatName}) hat {count} leere Felder. Das Spiel lädt die Karte erst, wenn du sie ausfüllst.',
        many: 'Der Computerplan von Spieler {seat} ({seatName}) hat {count} leere Felder. Das Spiel lädt die Karte erst, wenn du sie ausfüllst.',
      },
    },
  },
  conversion: {
    noScript: 'Die Karte hat kein Skript: keine Spieler, Gebäude, Leute oder Regeln.',
    noTexts: 'Die Karte hat keine Texte: keine Beschreibung, keine Regeltexte und keine Einleitungsseiten.',
    keptAsText:
      'Als Text gespeicherte Regelzeilen, weil der Editor sie nicht versteht (das Spiel liest sie wie bisher): {count}.',
    unreadRows: 'Ausgelassene Regelzeilen, die das Spiel nie liest: {count}.',
    skippedUnits:
      'Ausgelassene Gebäude, Leute und Tiere, die auch das Spiel auslässt, weil die Spieldaten ihren Namen nicht kennen oder sie außerhalb der Karte oder auf einem belegten Platz stehen: {count}.',
    droppedDetails:
      'Ausgelassene Angaben zu Gebäuden und Leuten, die auch das Spiel auslässt (eine Ware, die das Spiel nicht kennt, oder eine Verbindung zu etwas, das nicht auf der Karte ist): {count}.',
    missingTexts: 'Texte, die die Regeln nennen und die im Kartenordner fehlen, bleiben leer: {count}.',
    missingPages:
      'Einleitungsseiten, die die Regeln öffnen und die im Kartenordner fehlen, bleiben leer: {count}.',
  },
} as const satisfies EditorMessages['check'];
