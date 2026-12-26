import type { ArticleGroup } from '../article.js';

export const WORLD: ArticleGroup = {
  group: 'Welt',
  items: [
    {
      id: 'goals',
      name: 'Missionsziele und Spielende',
      lead: 'Du verlierst, wenn du keinen erwachsenen Mann mehr hast. Ein Held zählt mit, Frauen, Cyra und Kinder nicht.',
      blocks: [
        {
          h: 'Wie eine Karte endet',
        },
        {
          table: {
            head: ['Karte', 'Sieg', 'Niederlage'],
            rows: [
              [
                'Mehrspielerkarte, auch allein gespielt',
                'Ziele der Karte, Tabelle unten',
                'Kein erwachsener Mann oder eine von der Mission verkündete Niederlage',
              ],
              [
                'Kampagnenmission',
                'Verkündet die Mission',
                'Verkündet die Mission, oder kein erwachsener Mann',
              ],
              ['Karte ohne Mission', 'Letzter auf der Karte', 'Kein erwachsener Mann'],
              [
                'Ranglistenspiel',
                'Ziel der Karte oder Sieg über den Gegner',
                'Kein erwachsener Mann oder Sieg des Gegners',
              ],
            ],
          },
        },
        {
          h: 'Ziele auf Mehrspielerkarten',
        },
        {
          table: {
            head: ['Ziel', 'Was zählt', 'Ergebnis'],
            rows: [
              [
                'Waren',
                'Vorrat in Gebäuden. Haufen am Boden, Frachträume und Ware in den Händen zählen nicht',
                'Sieg, wenn du alle Mengen hast',
              ],
              ['„Einwohner“', 'Jeder Mensch des Spielers, auch Kinder', 'Sieg bei der geforderten Zahl'],
              [
                '„Soldaten“',
                'Erwachsene Männer im Soldatenberuf, ohne Helden',
                'Sieg bei der geforderten Zahl',
              ],
              [
                'Verkündung der Mission',
                'Die Mission verkündet Sieg oder Niederlage des Spielers',
                'Sieg oder Niederlage',
              ],
              [
                'Letzter auf der Karte',
                'Mindestens ein Spieler ist ausgeschieden, und die Übrigen sind gegenseitig freundlich: [[article:diplomacy|Diplomatie]]',
                'Sieg aller Übrigen',
              ],
            ],
            foot: 'Den Fortschritt bei Waren, „Einwohnern“ und „Soldaten“ zeigt das Spiel als aktuell/gefordert. Letzter auf der Karte gilt nur, wenn die Karte keine Ziele für Waren oder Leute hat und die Mission keinen Sieg verkündet. Wem die Mission eine Niederlage verkündet, der scheidet aus.',
          },
        },
        {
          list: [
            'In den ersten {{match.graceSeconds}} s Spielzeit bedeutet es keine Niederlage, wenn du keine Männer hast.',
            'Das Ergebnis steht einmal und endgültig fest. Wer gewonnen hat, verliert nicht mehr, auch wenn er danach seine Leute verliert.',
            'Der Sieg eines Spielers beendet das Spiel für die anderen nicht, außer in einem Ranglistenspiel: [[article:ranked|Ranglistenspiele]].',
            'In einem Netzwerkspiel kannst du im Spielmenü aufgeben. Dein Stamm verliert, als wäre sein letzter Mann gestorben, und du schaust dem Rest des Spiels zu. Ein Ranglistenspiel ist damit sofort zu Ende.',
          ],
        },
        {
          h: 'Was vom Besiegten bleibt',
        },
        {
          p: 'Auf einer Mehrspielerkarte verschwinden Gebäude, Fahrzeuge und Wegweiser des Besiegten, seine Leute an Land werden zu wilden Hühnern, und seine Tiere verwildern. In Kampagnenmissionen und auf Karten ohne Mission verschwinden nur die Fahrzeuge, und der Computer hört auf zu spielen.',
        },
        {
          h: 'Die Übersicht nach der Partie',
        },
        {
          p: 'Wenn die Partie endet, zeigt das Ergebnisfenster alle Spieler: ein Diagramm über das ganze Spiel und eine Tabelle mit Punkten, Höchststand, Menschen, Verlusten, Getöteten und Gebäuden. Fahre über das Diagramm, um alle Spieler zu dieser Minute abzulesen, und klicke auf eine Zeile, um ihre Linie aus- oder einzublenden. Bild speichern lädt ein Bild der Übersicht herunter. In einem Ranglistenspiel stehen im selben Fenster auch die Punkte und Plätze beider Spieler in der Rangliste.',
        },
        {
          list: [
            'Militär: lebende Soldaten, gewichtet nach Waffen, Rüstung und Erfahrung, dazu die von ihnen getöteten feindlichen Soldaten und zerstörten feindlichen Gebäude.',
            'Wirtschaft: was die Siedlung in den letzten {{match.scoreEconomyMinutes}} Minuten hergestellt hat, jede Ware nach der Arbeit, die in ihr steckt.',
            'Siedlung: Erwachsene, Kinder, stehende Gebäude (mehr wert mit besetzten Arbeitsplätzen) und entdeckte Technologien.',
          ],
        },
        {
          p: 'Punkte entscheiden nichts: Wer gewinnt, bestimmen allein die Ziele der Karte. Die Punkte der Rangliste werden getrennt gezählt.',
        },
      ],
      see: ['article:ranked', 'article:diplomacy', 'article:family', 'article:heroes'],
    },
    {
      id: 'vehicles',
      name: 'Fahrzeuge und Schiffe',
      lead: 'Ohne Kommandant fährt ein Fahrzeug nirgendwohin. Ein Schiff nimmt mehr Leute mit, ein Großes Schiff mehr Ware.',
      blocks: [
        {
          p: 'Laderaum, Passagierplätze, Gesundheit und Kosten jedes Fahrzeugs stehen auf seiner Karte: [[vehicle:handcart|Handkarren]], [[vehicle:oxcart|Ochsenkarren]], [[vehicle:ship_small|Schiff]], [[vehicle:ship_big|Großes Schiff]], [[vehicle:catapult|Katapult]]. Welche Werkstatt was baut, steht auf den Karten von [[building:work_joinery_02|Schreinerei 3]] und [[building:work_joinery_03|4]].',
        },
        {
          table: {
            head: ['Fahrzeug', 'Wer einsteigt'],
            rows: [
              [
                '[[good:handcart|Handkarren]], [[good:oxcart|Ochsenkarren]]',
                '[[job:carrier|Träger]], [[job:trader|Händler]]',
              ],
              ['[[good:ship_small|Schiff]], [[good:ship_big|Großes Schiff]]', 'jeder Erwachsene'],
              ['[[good:catapult|Katapult]]', 'Soldat, Held'],
            ],
          },
        },
        {
          list: [
            'Die Passagierzahl auf der Karte zählt den Kommandanten nicht mit. Der zuerst Zugewiesene wird Kommandant. Geht er, übernimmt der nächste Passagier.',
            'Der [[job:joiner|Schreiner]] baut ein Fahrzeug auf einer Baustelle neben der Werkstatt, ein Schiff auf Wasser in Reichweite der Werkstatt. Fehlt solches Wasser, warnt das Baufenster „Kein Wasser für Schiffe in Reichweite“.',
            'Wer einsteigt, verliert seinen Arbeitsplatz. Nur Träger mit Arbeitsplatz und Händler ziehen den Karren selbst und behalten die Arbeit.',
            'Die Ware laden der Kommandant und jeder erwachsene Mann an Bord, Soldaten, Helden, [[job:scout|Kundschafter]] und [[job:druid|Druiden]] aber nur, wenn sie das Kommando haben. Lädt niemand, erscheint „Kein Träger“.',
          ],
        },
        {
          h: 'Welcher Wagen wofür',
        },
        {
          list: [
            'Der [[good:handcart|Handkarren]] taugt für kurze Wege, das [[good:oxcart|Ochsenkarren]] für lange: Er fasst {{haul.oxcart}} Stück und wird beladen kaum langsamer.',
            'Gib [[job:carrier|Trägern]] Handkarren: Auf kurzen Wegen zwischen Gebäuden schaffen sie in derselben Zeit mehr.',
            'Gib [[job:trader|Händlern]] Ochsenkarren: Auf langen Handelswegen transportieren sie mehr. Ab welcher Weglänge: [[article:trade|Handel]].',
          ],
        },
        {
          h: 'Tempo mit Ladung',
        },
        {
          table: {
            head: ['Fahrzeug', 'Straße: leer', 'Straße: voll'],
            rows: [
              ['[[good:handcart|Handkarren]]', '{{pace.cartRoad}}', '{{pace.handcartRoadFull}}'],
              ['[[good:oxcart|Ochsenkarren]]', '{{pace.cartRoad}}', '{{pace.oxcartRoadFull}}'],
              ['[[good:catapult|Katapult]]', '{{pace.catapultRoad}}', '-'],
            ],
            num: [1, 2],
            foot: 'Hexfelder pro Sekunde. Voll heißt {{haul.handcart}} Stück auf dem Handkarren und {{haul.oxcart}} auf dem Ochsenkarren. Auf Land: Tabelle unten. Welcher Karren für eine Route: [[article:trade|Handel]].',
          },
        },
        {
          h: 'Wie stark Ladung bremst',
        },
        {
          table: {
            head: [
              'Ladung',
              'Handkarren: Tempoverlust',
              'Handkarren: Hexfelder/s auf Land',
              'Ochsenkarren: Tempoverlust',
              'Ochsenkarren: Hexfelder/s auf Land',
            ],
            rows: [
              [
                '{{vehicle.fill.0}}%',
                '{{vehicle.handcartLoss.0}}%',
                '{{pace.handcartLand.0}}',
                '{{vehicle.oxcartLoss.0}}%',
                '{{pace.oxcartLand.0}}',
              ],
              [
                '{{vehicle.fill.25}}%',
                '{{vehicle.handcartLoss.25}}%',
                '{{pace.handcartLand.25}}',
                '{{vehicle.oxcartLoss.25}}%',
                '{{pace.oxcartLand.25}}',
              ],
              [
                '{{vehicle.fill.50}}%',
                '{{vehicle.handcartLoss.50}}%',
                '{{pace.handcartLand.50}}',
                '{{vehicle.oxcartLoss.50}}%',
                '{{pace.oxcartLand.50}}',
              ],
              [
                '{{vehicle.fill.75}}%',
                '{{vehicle.handcartLoss.75}}%',
                '{{pace.handcartLand.75}}',
                '{{vehicle.oxcartLoss.75}}%',
                '{{pace.oxcartLand.75}}',
              ],
              [
                '{{vehicle.fill.100}}%',
                '{{vehicle.handcartLoss.100}}%',
                '{{pace.handcartLand.100}}',
                '{{vehicle.oxcartLoss.100}}%',
                '{{pace.oxcartLand.100}}',
              ],
            ],
            num: [0, 1, 2, 3, 4],
            foot: 'Ladung ist der belegte Anteil des Laderaums. Der Verlust wächst gleichmäßig mit der Ladung: ein voller Handkarren fährt {{vehicle.handcartLoss.100}}% langsamer, ein halb voller {{vehicle.handcartLoss.50}}%. Ein voller Ochsenkarren verliert {{vehicle.oxcartLoss.100}}%. Zum Vergleich: ein Siedler mit Schuhen geht auf Land {{pace.walkerLand}} Hexfelder/s (ein Schritt alle {{step.landBrief}} s).',
          },
        },
        {
          list: [
            'So fährt ein Karren mit Kommandant. Schuhe ändern hier nichts.',
            'Träger und Händler, die den Karren selbst ziehen, gehen ihr eigenes Tempo, mit Schuhen schneller. Die Ladung bremst sie um denselben Prozentsatz: Ein Händler mit Schuhen und vollem Handkarren braucht für einen Schritt auf Land {{step.traderFullCart}} s.',
            'Das [[good:catapult|Katapult]] fährt auf Land {{pace.catapultLand}} Hexfelder/s.',
            'Ein beladenes Schiff wird nicht langsamer und fährt etwa {{pace.ship}} Hexfelder/s.',
          ],
        },
        {
          h: 'Ochse für den Ochsenkarren',
        },
        {
          p: 'Ein fertiger Ochsenkarren wartet auf sein Zugtier und nimmt den nächsten erwachsenen [[good:cattle|Ochsen]] auf derselben Landmasse. Jede Viehzüchterei behält {{draught.kept}} erwachsene Ochsen für sich, ebenso viele bleiben von einer Herde ohne Viehzüchterei. Der Karren bekommt also erst einen Ochsen darüber hinaus.',
        },
        {
          h: 'Schiffe',
        },
        {
          table: {
            head: ['Schiff', 'Plätze für Fahrzeuge', 'Fahrzeuge'],
            rows: [
              ['[[good:ship_small|Schiff]]', '{{vehicle.shipSlots}}', 'Handkarren, Ochsenkarren, Katapult'],
              ['[[good:ship_big|Großes Schiff]]', '{{vehicle.bigShipSlots}}', 'Handkarren, Ochsenkarren'],
            ],
            num: [1],
          },
        },
        {
          list: [
            'Ein Fahrzeug kommt an Bord, wenn seine Besatzung auf das Schiff passt. Ein Schiff, das einer Händlerroute zugewiesen ist, nimmt kein Fahrzeug auf.',
            '„Andocken“: Wähle ein Ufer, das Schiff hält {{vehicle.mooringDistance}} Hexfelder davon entfernt. Ein Hafen ist nicht nötig.',
            'Auf See steigt niemand ein oder aus.',
            'Ctrl/Cmd + Rechtsklick dockt an und setzt alle außer dem Kommandanten ab, sodass das Schiff sofort ablegen kann. Alt + Rechtsklick dockt an und setzt alle ab.',
          ],
        },
        {
          h: 'Frachtraum',
        },
        {
          list: [
            '„Zielmenge“ ist die Stückzahl, die du im Frachtraum haben willst. Die Summe der Zielmengen übersteigt die Kapazität nicht.',
            '„durch den Träger“: Ein Träger zieht den Karren und sucht die Ladung auf jeder Fahrt selbst aus. Zielmengen kannst du dann nicht einstellen.',
            'Wer lädt, trägt je 1 Stück. Er sucht zuerst Ware bis {{vehicle.cargoSearch}} Hexfelder vom Karren, dann überall, wohin Wegweiser reichen.',
            'Die Ware muss auf derselben Landmasse liegen wie der Karren oder das Schiff. Essen aus Wohnhäusern nimmt niemand.',
            'Senkst du die Zielmenge, kommt der Überschuss ins nächste Lagerhaus oder Hauptquartier mit Platz, bis {{vehicle.cargoSearch}} Hexfelder vom Karren. Gibt es keines, landet er am Boden.',
          ],
        },
        {
          h: 'Schiffe im Kampf',
        },
        {
          list: [
            'Vom Deck eines [[vehicle:ship_small|Schiffs]], des Schiffs, das ein Katapult trägt, schießen bis zu {{deck.archers}} Soldaten mit Bogen auf Feinde, die du siehst. Feindliche Schiffe kommen zuerst. Ein Großes Schiff hat keine Bogenschützen an Deck.',
            'Vom Deck reicht ein Bogen {{deck.rangeLoss}} Hexfelder weniger weit als an Land, wartet zwischen den Schüssen {{deck.slowerPct}}% länger und streut breiter: [[article:aim|Treffen und Schießen]].',
            'Ein Stein des Katapults nimmt einem Schiff {{ship.stoneFactor}}-mal so viel wie einem anderen Fahrzeug.',
            'Unter {{ship.firePct}}% Gesundheit brennt ein Schiff und verliert {{ship.fireLoss}} Gesundheit pro Sekunde, bis es sinkt. Bauarbeiter reparieren ein angedocktes Schiff wie ein Gebäude, und das Feuer erlischt, sobald es wieder {{ship.firePct}}% hat.',
          ],
        },
        {
          h: 'Verlust eines Fahrzeugs',
        },
        {
          table: {
            head: ['Fahrzeug', 'Besatzung an Bord', 'Transportiertes Fahrzeug', 'Ladung'],
            rows: [
              [
                'Karren, [[good:catapult|Katapult]]',
                'Steigt daneben aus',
                '-',
                'Verstreut bis {{vehicle.spill}} Hexfelder ringsum',
              ],
              ['Schiff angedockt', 'Geht an Land', 'Steht am Ufer', 'Verloren'],
              ['Schiff auf See', 'Ertrinkt', 'Sinkt samt Besatzung', 'Verloren'],
            ],
            foot: 'Solange das Fahrzeug ganz ist, kann niemand die Besatzung darin treffen.',
          },
        },
      ],
      see: ['article:hauling', 'article:trade', 'article:catapult', 'article:livestock', 'good:handcart'],
    },
    {
      id: 'diplomacy',
      name: 'Diplomatie',
      lead: 'Das Verhältnis gilt in eine Richtung: deines zu ihnen und ihres zu dir sind zwei getrennte Einstellungen.',
      blocks: [
        {
          h: 'Was das Verhältnis bewirkt',
        },
        {
          table: {
            head: ['Aktion', 'Feindlich', 'Neutral', 'Freundlich'],
            rows: [
              ['Du greifst ihre Leute und Gebäude an', 'ja', 'nein', 'nein'],
              ['[[job:scout|Kundschafter]] nimmt ihre Ochsen und Schafe', 'ja', 'nein', 'nein'],
              [
                'Handel des [[job:trader|Händlers]] in ihrem Gebäude mit Angebot',
                'nein',
                'nein',
                'ja, beiderseits',
              ],
              ['Gemeinsame Kartenansicht', 'nein', 'nein', 'ja, beiderseits'],
              ['Gemeinsamer Sieg „Letzter auf der Karte“', 'nein', 'nein', 'ja, beiderseits'],
            ],
            foot: 'Die gemeinsame Ansicht braucht außerdem die Einstellung „Gemeinsame Karte der Verbündeten“ in den Spieleinstellungen und gegenseitigen Kontakt auf der Karte.',
          },
        },
        {
          h: 'Was das Verhältnis ändert',
        },
        {
          table: {
            head: ['Ereignis', 'Folge'],
            rows: [
              [
                'Kartenstart',
                'Die Karte legt die Verhältnisse fest. Wo sie nichts angibt, beginnt ihr neutral',
              ],
              ['Jemand greift dich an', 'Dein Verhältnis zu ihm wird von selbst feindlich'],
              ['Du stellst feindlich gegenüber einem neutralen Computer', 'Der Computer wird auch feindlich'],
              ['Neutraler Computer auf einer Inselkarte', 'Wird von selbst feindlich gegenüber den Spielern'],
              [
                'Du senkst dein Verhältnis zu einem freundlichen Computer',
                'Auch der Computer senkt seines, auf deine Stufe',
              ],
              ['Feindlicher Computer', 'Schließt von selbst keinen Frieden'],
              ['Mission', 'Kann das Verhältnis ändern, auch nach gezahltem Tribut'],
              ['„Verhältnis durch das Szenario vorgegeben“', 'Im Fenster Diplomatie nicht änderbar'],
            ],
          },
        },
        {
          h: 'Friedenszeit',
        },
        {
          list: [
            'Die „Friedenszeit“ stellst du vor dem Spiel ein, in einem Ranglistenspiel legt sie der Server fest. Spieler, für die sie gilt, können nicht gegeneinander kämpfen.',
            'Du schickst niemanden hin und baust nichts bis {{peace.keepOut}} Hexfelder von einem Gebäude dieses Spielers, außer der Ort liegt näher an deinem eigenen Gebäude.',
            'Warnungen kommen {{peace.noticeFirstMinutes}} Min. und {{peace.noticeLastMinutes}} Min. vor dem Ende.',
          ],
        },
        {
          h: 'Erstkontakt',
        },
        {
          p: 'Unter Nebel kommt ein Stamm ins Fenster Diplomatie, wenn du einen seiner Menschen, ein Gebäude oder ein Fahrzeug siehst oder wenn er dich angreift. Danach bleibt er dort.',
        },
        {
          h: 'Tribut',
        },
        {
          p: 'Tribut fordert nur eine Mission. „Zahlen“ im Fenster Diplomatie nimmt die Ware sofort weg, niemand trägt sie, und das „Lagerminimum“ schützt sie nicht.',
        },
        {
          p: 'Die Ware kommt aus [[building:headquarters|Hauptquartieren]], Lagerhäusern und Werkstätten, aus einer Werkstatt nur ihre eigenen Produkte. Wohnhäuser, Türme, [[building:barracks|Kaserne]], [[building:school|Schule]] und Haufen am Boden zahlen nicht.',
        },
      ],
      see: ['article:trade', 'article:fog', 'article:walls'],
    },
    {
      id: 'fog',
      name: 'Nebel und Sicht',
      lead: 'Der Kundschafter sieht {{vision.scout}} Hexfelder weit, das Hauptquartier {{vision.headquarters}}. Eine Baustelle sieht nichts.',
      blocks: [
        {
          h: 'Kartenmodi',
        },
        {
          table: {
            head: ['Einstellung', 'Start', 'Gelände außer Sicht'],
            rows: [
              ['Aufgedeckt', 'alles sichtbar', 'kein Nebel'],
              ['Klassisch', 'schwarze Karte', 'einmal erkundet, bleibt es sichtbar'],
              ['Klassisch + Kriegsnebel', 'schwarze Karte', 'graues Gelände, ohne Menschen und Tiere'],
              ['Erkundet', 'graues Gelände, ohne Menschen und Tiere', 'einmal erkundet, bleibt es sichtbar'],
              [
                'Erkundet + Kriegsnebel',
                'graues Gelände, ohne Menschen und Tiere',
                'graues Gelände, ohne Menschen und Tiere',
              ],
            ],
          },
        },
        {
          p: 'Graues Gelände zeigt Gebäude, Waren, Rohstoffe und Fahrzeuge so, wie du sie zuletzt gesehen hast. Menschen und Tiere sieht man dort nicht.',
        },
        {
          h: 'Sichtweite',
        },
        {
          figure: {
            id: 'vision',
            caption: 'Sichtweite',
          },
        },
        {
          table: {
            head: ['Wer', 'Sichtweite, Hexfelder'],
            rows: [
              ['[[job:scout|Kundschafter]]', '{{vision.scout}}'],
              ['[[building:headquarters|Hauptquartier]]', '{{vision.headquarters}}'],
              ['Held', '{{vision.hero}}'],
              ['[[good:ship_small|Schiff]], [[good:ship_big|Großes Schiff]]', '{{vision.ship}}'],
              ['Soldat', '{{vision.soldier}}'],
              ['Jedes andere Gebäude', '{{vision.building}}'],
              ['[[good:handcart|Handkarren]], [[good:oxcart|Ochsenkarren]]', '{{vision.cart}}'],
              ['[[good:catapult|Katapult]]', '{{vision.siege}}'],
              ['Übrige Erwachsene, deine Tiere', '{{vision.adult}}'],
              ['Kind', '{{vision.child}}'],
              ['Baustelle', '0'],
            ],
            num: [1],
            foot: 'Palisaden, Straßen und Wegweiser decken nichts auf. Soldaten und [[job:hunter|Jäger]] finden ihr Ziel auch im Nebel, das [[good:catapult|Katapult]] schießt von selbst aber nur auf das, was es sieht.',
          },
        },
      ],
      see: ['article:scout', 'article:stances', 'article:catapult', 'article:diplomacy', 'job:scout'],
    },
    {
      id: 'scout',
      name: 'Kundschafter',
      lead: 'Ein Kundschafter hat keinen Arbeitsplatz und tut ohne Befehl nichts.',
      blocks: [
        {
          p: 'Er setzt [[article:roads|Wegweiser]] ohne Material und übernimmt wilde Ochsen und Schafe im Vorbeigehen: [[article:livestock|Viehzucht]]. Er kann über die ganze Karte gehen, Wegweiser schränken ihn nicht ein.',
        },
        {
          h: '„Kläre Gegend auf“',
        },
        {
          list: [
            'Er erkundet das Land immer weiter um den Ort, den du zeigst.',
            'Er verlässt seine Landmasse nicht. Auf eine andere muss ihn ein [[article:vehicles|Schiff]] bringen.',
            'Er lässt schmale Streifen an Ufern und Kartenrändern aus, kleine Flecken können also unerkundet bleiben.',
          ],
        },
        {
          h: 'Wann er aufhört',
        },
        {
          table: {
            head: ['Ereignis', 'Folge'],
            rows: [
              ['Nichts mehr zu erkunden', 'Meldung „Land erkundet“, der Kundschafter wartet'],
              [
                'Mehr als {{explore.maxFailedLegs}} Mal in Folge kam er nicht ans Ziel',
                'Der Rest gilt als unerreichbar, „Land erkundet“',
              ],
              ['Neuer Befehl oder Berufswechsel', 'Die Erkundung endet'],
              ['Befehl mit Shift', 'Führt er nach dem Ende der Erkundung aus'],
            ],
          },
        },
      ],
      see: ['article:roads', 'article:livestock', 'article:fog', 'job:scout'],
    },
    {
      id: 'wildlife',
      name: 'Wildtiere und Jagd',
      lead: 'Eine aggressive Herde stürzt sich auf Menschen bis {{wild.aggro}} Hexfelder um ihren Weideplatz. Sie jagt höchstens {{wild.giveUp}} Hexfelder weit und kehrt dann um.',
      blocks: [
        {
          p: 'Gesundheit, Herdengröße und ob sich ein Tier zähmen lässt, stehen auf seiner Karte in der Enzyklopädie.',
        },
        {
          h: 'Aggression',
        },
        {
          table: {
            head: ['Gruppe', 'Tiere', 'Verhalten'],
            rows: [
              ['Aggressiv', 'Wolf, Löwe, Löwin, Eisbär', 'Greifen von selbst an'],
              [
                'Wehren sich, wenn sie getroffen werden',
                'Bär, Elefant',
                'Gefährlich für {{wild.angrySeconds}} s ab dem letzten Treffer. Ein begonnener Angriff dauert, bis das Ziel tot ist oder sich versteckt',
              ],
              [
                'Scheu',
                'Alle übrigen',
                'Ein getroffenes Leittier flieht bis {{wild.flight}} Hexfelder, die Herde hinterher',
              ],
            ],
            foot: 'Die Wildziege greift weder an, noch flieht sie.',
          },
        },
        {
          list: [
            'Triffst du ein Tier, reagieren auch andere derselben Art bis {{wild.kinAlarm}} Hexfelder.',
            'Gebäude und Fahrzeuge greifen Tiere nicht an.',
          ],
        },
        {
          h: 'Herdenwachstum',
        },
        {
          p: 'Nur etwa 1 von {{wild.breedingShare}} Herden wächst. So eine Herde gewinnt alle {{wild.growthMinutes}} Min. 1 erwachsenes Tier, wenn sie mindestens 2 Tiere und weniger hat, als „Herde“ auf der Karte des Tiers angibt.',
        },
        {
          h: 'Was der Jäger jagt',
        },
        {
          list: [
            'Das Jagdgebiet reicht {{flag.hunter}} Hexfelder um Arbeitsfahne oder Arbeitsplatz. Bei der Verfolgung geht der Jäger höchstens {{wild.huntChase}} Hexfelder darüber hinaus.',
            'Er jagt zuerst das schwächste Tier, auch wenn es weit weg ist.',
            'Ein Schuss des Jägers nimmt dem Tier {{wild.hunterShot}} Gesundheit und reicht {{hunterBow.min}} bis {{hunterBow.max}} Hexfelder weit.',
            'Erwachsene Wildziegen jagt er nicht von selbst, ihre Jungtiere schon.',
            'Tiere, die jemandem gehören, und Tiere auf einer anderen Landmasse jagt er nicht.',
            '„Jäger: von selbst“ auf der Karte des Tiers heißt Wild, das er von sich aus jagt, und „auf Befehl“ Wild, das er nur auf deinen Befehl angreift.',
          ],
        },
        {
          h: 'Beute',
        },
        {
          p: 'Was ein erwachsenes Tier hinterlässt, steht auf seiner Karte. Ein vom Jäger erlegtes Jungtier bringt die Hälfte davon, ein Fohlen nur 1 [[good:leather|Leder]]. Ein Jungtier, das jemand anderes tötet, hinterlässt nichts.',
        },
      ],
      see: ['article:damage', 'article:gathering', 'article:livestock', 'job:hunter'],
    },
    {
      id: 'livestock',
      name: 'Viehzucht',
      lead: 'Der Viehzüchter züchtet nur, wenn er genau {{livestock.pair}} erwachsene Tiere einer Art hat. Ein drittes schlachtet er zuerst.',
      blocks: [
        {
          figure: {
            id: 'livestock-cycle',
            caption: 'Der Zuchtkreislauf',
          },
        },
        {
          h: 'Woher die Tiere kommen',
        },
        {
          table: {
            head: ['Wer', 'Was er tut', 'Reichweite, Hexfelder'],
            rows: [
              [
                '[[job:scout|Kundschafter]]',
                'Im Vorbeigehen übernimmt er wilde Ochsen und Schafe und die Tiere eines Feindes. Die etwas weiter entfernten laufen auseinander',
                'Übernahme {{livestock.captureRange}}, Auseinanderlaufen {{livestock.scatterRange}}',
              ],
              [
                '[[job:breeder|Viehzüchter]]',
                'Holt dein nächstes Tier, das in keiner Viehzüchterei steht, zu sich. Fehlt ihm ein Paar, nimmt er auch den Überschuss aus einer anderen deiner Viehzüchtereien',
                'gleiche Landmasse',
              ],
            ],
            foot: 'Ein stehender Kundschafter übernimmt nichts.',
          },
        },
        {
          h: 'Schlachtung',
        },
        {
          table: {
            head: ['Tier', 'Schlachtung bringt'],
            rows: [
              [
                '[[good:sheep|Schaf]]',
                '{{livestock.sheepWool}} [[good:wool|Wolle]], {{livestock.sheepMeat}} [[good:meat|Fleisch]]',
              ],
              [
                '[[good:cattle|Ochse]]',
                '{{livestock.cattleLeather}} [[good:leather|Leder]], {{livestock.cattleMeat}} [[good:meat|Fleisch]]',
              ],
            ],
            foot: 'Die Art wählst du in der Produktion des Viehzüchters. Was ein Jungtier kostet, wie lange es dauert und wie viel Ware die Viehzüchterei fasst, steht auf der Karte der [[building:work_animal_farm|Viehzüchterei]].',
          },
        },
        {
          list: [
            'Die [[building:work_animal_farm|Viehzüchterei]] fasst insgesamt {{livestock.farmHerd}} Tiere, beide Arten und Jungtiere unterwegs eingerechnet.',
            'Ein Jungtier wächst {{livestock.growMinutes}} Min. und zählt bis dahin nicht zum Paar.',
          ],
        },
        {
          h: 'Status der Viehzüchterei',
        },
        {
          table: {
            head: ['Meldung', 'Bedeutung'],
            rows: [
              ['„Keine Tiere“', 'Kein einziges Tier, ein Kundschafter muss her'],
              ['„Nur ein Tier“', 'Ein zweites Tier wird gebraucht'],
              ['„Jungtiere wachsen heran“', 'Die Zucht geht weiter, wenn das Paar erwachsen ist'],
              ['„Herde voll“', 'Der Viehzüchter wartet auf erwachsene Jungtiere'],
            ],
          },
        },
      ],
      see: ['article:vehicles', 'article:wildlife', 'article:food', 'building:work_animal_farm'],
    },
    {
      id: 'religion',
      name: 'Religion und Tempel',
      lead: 'Religion sinkt nur bei der Herstellung von Waffen und Rüstungen. Bei 0% stellt ein Handwerker keine Waffen und Rüstungen her.',
      blocks: [
        {
          h: 'Was ein Stück an Religion kostet',
        },
        {
          table: {
            head: [
              'Beruf',
              'Kostet {{piety.lowPct}}% Religion pro Stück',
              'Kostet {{piety.highPct}}% Religion pro Stück',
            ],
            rows: [
              [
                '[[job:armorer|Waffenbauer]]',
                '[[good:bow_short|Kurzbogen]], [[good:spear_wooden|Holzspeer]]',
                '[[good:bow_long|Langbogen]]',
              ],
              [
                '[[job:smith|Schmied]]',
                '[[good:spear_iron|Eisenspeer]], [[good:sword_short|Kurzschwert]]',
                '[[good:sword_long|Langschwert]], [[good:armor_chain|Kettenhemd]], [[good:armor_plate|Plattenrüstung]]',
              ],
              [
                '[[job:sewer|Näher]]',
                '[[good:armor_wool|Waffenrock]], [[good:armor_leather|Lederrüstung]]',
                '-',
              ],
            ],
            foot: 'Bei allen Stämmen gleich. Andere Produkte dieser Berufe kosten keine Religion.',
          },
        },
        {
          list: [
            'Unter {{need.drivePct}}% gehen Waffenbauer, Schmied und Näher von selbst beten. Finden sie keinen Ort dafür, kommt bei {{need.criticalPct}}% die Meldung „Will beten“.',
            'Ein begonnenes Stück beenden sie auch bei 0%.',
          ],
        },
        {
          h: 'Wo man betet',
        },
        {
          table: {
            head: ['Ort', 'Bedingung'],
            rows: [
              ['Wohnhaus', 'Wenn darin Heiliges Feuer brennt. Dann betet der Siedler zuerst zu Hause'],
              [
                '[[building:work_temple|Tempel]], [[building:headquarters|Hauptquartier]]',
                'Fertig und deine eigenen',
              ],
            ],
            foot: 'Ein Gebet dauert {{pray.seconds}} s und bringt +{{pray.pct}}% Religion.',
          },
        },
        {
          h: 'Heiliges Feuer',
        },
        {
          p: 'Du entzündest es ab Wohnhaus 3. 1 [[good:holy_oil|Öl]] reicht für {{oil.burnTime}}, der volle Vorrat im Haus für {{oil.fullBurnTime}}. Das Feuer brennt auch, wenn niemand betet.',
        },
        {
          h: 'Tempelaura',
        },
        {
          table: {
            head: ['Wirkung', 'Wert'],
            rows: [
              ['Reichweite', '{{aura.range}} Hexfelder'],
              ['Gesundheit', '+{{aura.perSecond}} pro Sekunde, bis {{aura.ceiling}}'],
              ['Religion', '+{{aura.pietyPct}}% pro Sekunde, wenn der Balken bis {{need.satedPct}}% steht'],
              [
                'Für wen',
                'Deine Leute und die deiner [[article:diplomacy|Verbündeten]], Kinder nur Gesundheit',
              ],
              ['Bedingung', 'Tempel fertig, unbeschädigt und mit brennendem [[good:holy_oil|Öl]]'],
              [
                'Öl',
                '1 reicht für {{aura.oilBurnTime}}, der volle Vorrat von {{aura.oilUnits}} für {{aura.oilFullBurnTime}}',
              ],
              ['Mehrere Tempel', 'Auren addieren sich nicht'],
            ],
            foot: 'Gesundheit über {{health.human}} bleibt, bis Wunden sie nehmen.',
          },
        },
        {
          p: '[[job:druid|Druiden]] bringen das Öl selbst zu den Tempeln im Bereich ihrer [[article:roads|Wegweiser]], außer zu einem mit zugeteiltem [[job:carrier|Träger]]: dort bringt er das Öl. Auch ein [[job:trader|Händler]] kann es bringen. Ein neuer Tempel beginnt mit dem Öl aus seinen Baukosten. Ohne Öl oder beschädigt erlöschen sein Schein und sein Feuer. Du kannst das Feuer im Fenster des Tempels auch selbst löschen: er behält dann sein Öl und segnet niemanden, bis du es wieder entzündest.',
        },
      ],
      see: ['article:needs', 'article:health', 'building:work_temple', 'good:holy_oil'],
    },
    {
      id: 'chests',
      name: 'Kisten und Briefe',
      lead: 'Briefe aus Kisten setzen ein Gebäude sofort, ohne Bau, Material und nötige Entdeckungen.',
      blocks: [
        {
          p: 'Eine Kiste öffnet jeder Erwachsene, eine Magische Kiste nur [[job:druid|Druide]] und Held. Der Befehl heißt „Kiste öffnen“. Der Siedler muss zu ihr hingehen können.',
        },
        {
          h: 'Inhalt',
        },
        {
          table: {
            head: ['Belohnung', 'Kiste', 'Magische'],
            rows: [
              ['Trank oder Amulett', '{{chest.singleWooden}}', '{{chest.singleMagical}}'],
              ['Große Tränke, 1 Art', '{{chest.bulkWooden}}', '{{chest.bulkMagical}}'],
              [
                '[[good:armor_chain|Kettenhemd]], [[good:armor_plate|Plattenrüstung]] oder [[good:shoes|Schuhe]]',
                '{{chest.wearWooden}}',
                '{{chest.wearMagical}}',
              ],
              ['[[good:bread|Nahrung]]', '{{chest.foodWooden}}', '{{chest.foodMagical}}'],
              ['[[good:catapult|Katapult]]', '1', '1'],
              [
                'Zivilisten, Frauen, Langschwertkämpfer oder Langbogenschützen',
                '{{chest.settlers}}',
                '{{chest.settlers}}',
              ],
              [
                'Wölfe oder Löwen. Sie kommen wild heraus und greifen sofort an',
                '{{chest.wolves}} oder {{chest.lions}}',
                '{{chest.wolves}} oder {{chest.lions}}',
              ],
            ],
            num: [1, 2],
            foot: 'Den Inhalt jeder Kiste legt die Karte fest, nicht der Zufall.',
          },
        },
        {
          h: 'Briefe',
        },
        {
          table: {
            head: ['Brief', 'Wirkung'],
            rows: [
              ['Ein Haus deiner Wahl setzen', 'Beliebiges Gebäude aus der Bauliste, steht sofort'],
              ["'Name' setzen", 'Das genannte Gebäude, steht sofort'],
              [
                "'Name' setzen und dessen Lager füllen",
                'Das genannte Gebäude mit vollem Vorrat an allem, was es verbraucht',
              ],
            ],
            foot: 'Ein Brief verschwindet nach Gebrauch, außer der Ort passt nicht. Deine Briefe findest du im Baufenster unter „Briefe“. Bei einem Gebäude mit mehreren Ansichten, wie dem [[building:headquarters|Hauptquartier]], wählst du, welche entsteht.',
          },
        },
        {
          h: 'Briefe mit Werkstatt',
        },
        {
          table: {
            head: ['Gebäude mit Vorrat', 'Siedler', 'Entdeckt dauerhaft'],
            rows: [
              [
                '[[building:work_smithy_01|Schmiede 2]]',
                '1 [[job:smith|Schmied]]',
                '[[good:sword_long|Langschwert]]',
              ],
              [
                '[[building:work_armory_00|Waffenhütte 1]]',
                '1 [[job:armorer|Waffenbauer]]',
                '[[good:bow_short|Kurzbogen]]',
              ],
              [
                '[[building:work_coin_mint|Münzpräge]]',
                '1 [[job:coin_maker|Münzmacher]]',
                '[[good:coin|Münze]]',
              ],
              [
                '[[building:work_druid_00|Alchemistenhütte 1]]',
                '1 [[job:druid|Druide]]',
                '[[good:holy_oil|Öl]]',
              ],
              [
                '[[building:work_druid_01|Alchemistenhütte 2]]',
                '1 [[job:druid|Druide]]',
                '[[good:holy_oil|Öl]], kleine Tränke',
              ],
            ],
            foot: 'So eine Kiste gibt auch einen Siedler in diesem Beruf und schaltet den Beruf frei.',
          },
        },
        {
          p: 'Die erweiterte Einstellung „Briefe“, vor Spielbeginn gewählt, kann sie abschalten. Dann bekommt niemand Briefe aus Kisten oder von der Karte; eine Kiste mit Werkstatt gibt ihren Siedler und die Entdeckungen ohne den Brief. Ein Spieler behält nur den Brief für das [[building:headquarters|Hauptquartier]], mit dem ihn die Karte beginnen lässt.',
        },
      ],
      see: ['article:construction', 'article:trades', 'article:draughts'],
    },
    {
      id: 'match-rules',
      name: 'Spielregeln',
      lead: 'Vor Spielbeginn kann der Gastgeber die folgenden Regeln in den erweiterten Einstellungen ändern. In Ranglistenspielen gilt immer das Standardspiel. Die Zahlen an anderer Stelle im Wissen beschreiben das Standardspiel.',
      blocks: [
        {
          table: {
            head: ['Einstellung', 'Was sie ändert'],
            rows: [
              [
                'KI-Schaden',
                'Der Schaden von Schlägen und Schüssen der Einheiten von Computerspielern und der KI der Karte.',
              ],
              ['Spielerschaden', 'Der Schaden von Schlägen und Schüssen der Einheiten menschlicher Spieler.'],
              ['Gebäudehaltbarkeit', 'Die Lebenspunkte von Gebäuden, Mauern und Toren.'],
              [
                'KI-Lebenspunkte',
                'Die Lebenspunkte der Einheiten von Computerspielern und der KI der Karte.',
              ],
              ['Spieler-Lebenspunkte', 'Die Lebenspunkte der Einheiten menschlicher Spieler.'],
              [
                'Baukosten',
                'Vervielfacht das Material von Gebäuden, Ausbauten, Mauern, Toren, Straßen und auf Werften gebauten Schiffen und Fahrzeugen. Ein Abriss gibt die Hälfte der vervielfachten Kosten zurück.',
              ],
              [
                'Produktionskosten',
                'Vervielfacht jede Ware, die ein Werkstattrezept verbraucht, Nahrung, Schmelzen und Zucht eingeschlossen. Das Produkt und die Dauer eines Durchgangs bleiben gleich.',
              ],
              [
                'Tempo der Bedürfnisse',
                'Wie schnell Hunger, Müdigkeit und der Wunsch nach Gesellschaft von selbst steigen.',
              ],
              [
                'Verlangsamte Arbeit',
                'Abbau, Fischfang, Werkstattdurchgänge, das Wachsen von Feldern, Bäumen und Pilzen, Brunnen, Bienenstöcke und Nutztiere dauern so viel Mal länger. Gehen, Tragen, Bauen, Kämpfen, Schule und wilde Tiere behalten ihr Tempo.',
              ],
              [
                'Bevölkerungsgrenze',
                'Die meisten Leute, die ein Spieler haben kann, Kinder und laufende Geburten eingeschlossen. An der Grenze kommt kein neues Kind zur Welt.',
              ],
              [
                'Verlangsamtes Lernen',
                'Ein Beruf braucht so viel Mal mehr Erfahrung, und ein Schulkurs dauert so viel Mal länger.',
              ],
              [
                'Nahrung pro Kind',
                'Wie viel Nahrung ein Paar für ein Kind ausgibt, bei jedem Spieler. Das Standardspiel nimmt {{family.childFood}}.',
              ],
              [
                'Aufwachsen der Kinder',
                'Ein Baby und ein Kind brauchen so viel Mal länger zum Aufwachsen. Das angezeigte Alter erreicht trotzdem dieselben Jahre.',
              ],
            ],
            foot: 'Die Lagerkapazität steht in [[article:hauling|Träger und Lager]], Grundrohstoffe und Erzvorkommen in [[article:gathering|Abbau und Anbau]].',
          },
        },
      ],
      see: ['article:ranked', 'article:workshops', 'article:family', 'article:needs'],
    },
    {
      id: 'ranked',
      name: 'Ranglistenspiele',
      lead: 'Eine Partie eins gegen eins um Punkte in der Tabelle der Saison. Gespielt wird auf den offiziellen Servern, und du brauchst dafür ein Konto.',
      blocks: [
        { h: 'So fängst du an' },
        {
          steps: [
            'Öffne den Mehrspielerbereich und melde dich an oder erstelle ein Konto.',
            'Erstelle einen Raum und wähle den Spieltyp „Rangliste“, oder tritt einem Ranglistenraum aus der Liste bei. Spieler aus allen Regionen sehen diese Räume und haben einen gemeinsamen Chat, in dem ihr euch verabreden könnt. Die Liste zeigt die Region, über die gespielt wird, und deinen Ping dorthin: Je niedriger er ist, desto schneller werden deine Befehle ausgeführt.',
            'Im Raum wählt der Ersteller die Karte und das Tempo, und jeder Spieler seine Nation.',
            'Melde dich bereit. Die Partie beginnt, sobald es beide Spieler sind. Eine andere Karte oder ein anderes Tempo hebt die Bereitschaft auf.',
          ],
        },
        {
          p: 'Möchtest du gegen eine bestimmte Person spielen, gib dem Raum ein Passwort und verrate es ihr.',
        },
        { h: 'Karte und Nation' },
        {
          list: [
            '„Karten-Veto“: Jeder streicht heimlich Karten, auf denen er nicht spielen möchte. Sobald ihr beide bereit seid, wird eine der übrigen ausgelost. Im nächsten Raum sind deine Karten schon gestrichen.',
            'Gewählte Karte: Wer den Raum erstellt hat, nimmt eine der Ranglistenkarten, und niemand streicht etwas.',
            'Nation: Wähle eine, oder schalte „Aus mehreren losen“ ein und markiere die, aus denen ausgelost wird. Dein Gegner sieht sie erst beim Start.',
            'Wer wo auf der Karte beginnt, wird immer ausgelost.',
          ],
        },
        { h: 'Was feststeht' },
        {
          list: [
            'Der Server bestimmt die Ranglistenkarten, die Nationen, wie viele Karten du streichen darfst, welche Tempi es gibt und die Länge der „Friedenszeit“. Er kann das auch während einer Saison ändern. Was gerade gilt, zeigt der Raum.',
            'Es ist das Standardspiel ohne geänderte Einstellungen: [[article:match-rules|Spielregeln]].',
            'Es gibt keine Zuschauer und keine Spielstände, und das im Raum gewählte Tempo gilt für die ganze Partie.',
            'Die übrigen Spielerplätze der Karte bleiben leer.',
          ],
        },
        { h: 'So gewinnst du' },
        {
          p: 'Besiege deinen Gegner: Wer keinen erwachsenen Mann mehr hat, verliert. Manche Karten haben auch ein eigenes Ziel, und wer es zuerst erreicht, gewinnt. Das Ziel siehst du vor dem Start und später unter „Missionsziele“.',
        },
        {
          p: 'Die erste Entscheidung beendet die Partie für beide Spieler. Es gibt kein Unentschieden und kein Zeitlimit.',
        },
        { h: 'Pausen' },
        {
          p: 'Jeder Spieler hat {{ranked.pauses}} Pausen pro Partie. Eine Pause dauert, so lange ihr wollt, und jeder von euch kann sie beenden. Das Spiel läuft {{ranked.resumeSeconds}} s später weiter, und bis dahin wirken keine Befehle.',
        },
        { h: 'Verlassen und Verbindungsverlust' },
        {
          table: {
            head: ['Was passiert', 'Folge'],
            rows: [
              [
                'Du gibst auf oder verlässt die Partie',
                'Du verlierst, auch während das Spiel noch lädt oder der Countdown läuft',
              ],
              [
                'Du verlierst die Verbindung',
                'Das Spiel wartet {{ranked.awaySeconds}} s auf dich. Danach kann dein Gegner den Sieg nehmen oder weiter warten',
              ],
              ['Ihr verliert beide zugleich die Verbindung, und keiner kommt zurück', 'Kein Ergebnis'],
              ['Der Server wird während der Partie gestoppt', 'Kein Ergebnis'],
              ['Das Spiel eines Spielers lädt nicht, obwohl er verbunden ist', 'Kein Ergebnis'],
            ],
            foot: 'Das sind echte Minuten und Sekunden, nicht die Zeit auf der Spieluhr.',
          },
        },
        {
          p: 'Kommst du zurück, wartet das Spiel noch, bis du aufgeholt hast, und läuft {{ranked.resumeSeconds}} s später weiter. Bis dahin wirken keine Befehle.',
        },
        {
          p: 'Diese {{ranked.awaySeconds}} s müssen für die ganze Partie reichen. Jede Abwesenheit verbraucht sie, ebenso ein Rechner, der mit dem Spiel gar nicht mitkommt. Solange das Spiel läuft, kommen sie langsam zurück. Wählt dein Gegner nichts, gewinnt er nach {{ranked.claimMinutes}} Min. Solange er den Sieg nicht hat, kannst du zurückkehren und weiterspielen.',
        },
        { h: 'Punkte' },
        {
          list: [
            'Jeder beginnt eine Saison mit {{ranked.startPoints}} Punkten und bekommt mit der ersten beendeten Partie einen Platz in der Tabelle.',
            'Partien jedes Tempos zählen in derselben Tabelle.',
            'Ein Sieg über einen stärkeren Spieler bringt mehr Punkte als einer über einen schwächeren, und eine Niederlage gegen einen schwächeren kostet mehr. Vor der Partie zeigt der Raum, wie viel du gewinnen und verlieren kannst.',
            'Die ersten Partien bewegen dich am meisten. Später sind die Änderungen kleiner.',
            'Ein Sieg in einer voll gezählten Partie bringt mindestens +{{ranked.leastWin}}.',
            'Jede deiner ersten {{ranked.bonusGames}} Partien einer Saison bringt zusätzlich +{{ranked.bonus}}, auch bei einer Niederlage.',
            'Gegen dieselbe Person zählen {{ranked.fullRepeats}} Partien innerhalb einer Woche voll, jede weitere zu {{ranked.repeatPercent}} %.',
            'Wer nicht spielt, verliert keine Punkte.',
          ],
        },
        { h: 'Saisons' },
        {
          p: 'Eine Saison dauert, bis der Betreiber die nächste beginnt. Dann fangen alle wieder mit gleich vielen Punkten an. Eine Partie gehört zu der Saison, in der sie begonnen hat.',
        },
        {
          p: 'Vergangene Saisons bleiben erhalten. Im Fenster „Rangliste“ kannst du eine auswählen und ihre Tabelle und Partien ansehen. Die Besten behalten dafür eine Medaille im Profil.',
        },
        { h: 'Was andere sehen' },
        {
          p: 'Deinen Kontonamen, deine Punkte, deine Plätze und deine Ranglistenspiele können alle sehen. Welche Karten du streichst, sieht niemand.',
        },
        {
          p: 'Kein anderer Spieler kann deine Partien ansehen. Der Server bewahrt zum Prüfen von jeder eine Aufzeichnung auf, samt dem Chat aus dem Raum und dem Spiel, und öffnen kann sie nur der Betreiber.',
        },
        {
          p: 'Löschst du dein Konto, bleiben deine Partien unter dem Namen „Gelöschter Spieler“ stehen, und was du geschrieben hast, wird später aus den Aufzeichnungen entfernt.',
        },
        { h: 'Replays und Meldungen' },
        {
          list: [
            'Auch dein eigenes Spiel zeichnet die Partie auf. „Replay ansehen“ beim Ergebnis spielt sie ab, später findest du sie im Hauptmenü unter „Replays“. Ein Replay läuft nur in der Spielversion, in der die Partie gespielt wurde.',
            'Auf der Seite einer Partie steht „Spieler melden“, für Betrug, ein abgesprochenes Ergebnis, Beleidigungen oder einen anstößigen Namen. Dafür musst du dich anmelden.',
            'Der Betreiber kann eine unfaire Partie annullieren und ihre Punkte zurücknehmen.',
            'Laufen die Spiele der beiden Spieler auseinander, prüft der Server das Ergebnis anhand der Aufzeichnung, und die Punkte folgen später.',
          ],
        },
      ],
      see: ['article:goals', 'article:match-rules', 'article:diplomacy'],
    },
  ],
};
