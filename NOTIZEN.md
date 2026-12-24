# NOTIZEN

Entscheidungen, offene Punkte und bekannte Bugs. Bei neuen Sitzungen zuerst lesen (zusammen mit `PROJEKT_BRIEF.md`).

## Stand

- **Meilenstein 1 (Grundgerüst): fertig und auf dem Handy abgenommen.**
- **Meilenstein 2 (Liga-Generator): fertig und auf dem Handy abgenommen** (Saisonlänge, Teamwahl, Kader, Tabellen ok).
- **Meilenstein 3 (Spiel-Engine): fertig und auf dem Handy abgenommen.**
- **Meilenstein 4a (Coaching): fertig und auf dem Handy abgenommen** (läuft flüssig bis zum Saisonende).
- **Meilenstein 4b (Play-In, Playoffs, Awards, Ziele): fertig und auf dem Handy abgenommen.**
- **Meilenstein 5a (Entwicklung, Karriereende, Lotterie, Draft mit Scouting, Saisonwechsel): fertig und auf dem Handy abgenommen.**
- **Meilenstein 5b (Verträge, Re-Signing, Free Agency, Gehaltsobergrenze/Luxussteuer): fertig und auf dem Handy abgenommen.** Spielstand-Format 7.
- **Meilenstein 6a (Trades): Code fertig, in der Cloud getestet** (168 Unit-Tests, Browser-Test, 20-Saisons-Lauf, `npm run trades`). Erster Handy-Test hat zwei Lücken gezeigt (kein Spieler anbietbar, keine Free Agents); Korrektur ist drin (siehe "Korrektur nach dem ersten Handy-Test"). Der zweite Handy-Test hat eine Sackgasse am Ende der Hauptrunde gezeigt (siehe "Korrektur: Sackgasse am Ende der Hauptrunde"); behoben, wartet auf den Handy-Test. Spielstand-Format jetzt 9.
- Nächster Schritt: **Meilenstein 6b (Coach-Karriere)**: Entlassung, Jobmarkt, Coach-Vertrag, Fähigkeiten, Karriere-Seite; KI-Trainer einfach (Name, Ruf, Bilanz). Vorher kurzer Plan und OK abwarten.
- Offene Frage: Das GitHub-Repo ist noch öffentlich, obwohl privat gewünscht war (GitHub -> Settings -> Danger Zone -> Change visibility).

## Entscheidungen

- Stack wie im Brief: TypeScript strict, React 19, Vite 8, Vitest 5, Dexie 4, Capacitor 8 (Android). Schlichtes eigenes CSS (kein Tailwind). Dazu `tsx` für das Balancing-Skript.
- App-ID: `de.niklas.basketballcoach`. Hochformat fest eingestellt.
- **Spielstand-Format 4** (seit M4a, vorher 3) (`CONFIG.saveVersion`): `SpielDaten = { coach, seed, saison, liga, userTeamId, einstellungen }`. Die Liga enthält Teams, Spieler, Spielplan, `tag` (nächster ungespielter Kalendertag), `ergebnisse[tag][i]` (Boxscores) und `stand` (Tabellen + Spielerstatistik der laufenden Saison). Migrationen: 1 -> 2 (Liga erzeugen), 2 -> 3 (leere Tabellen, Einstellungen), 3 -> 4 (Moral und Verletzung bei allen Spielern, `coaching`, `posteingang`). Format 4 hat zusätzlich `SpielDaten.coaching` (Taktik + Rotation des eigenen Teams) und `SpielDaten.posteingang` (max. 60 Nachrichten).
- **Boxscores** sind Zahlenlisten (`BoxZeile`, Indizes in `BX`, `stats.ts`). Alle Boxscores der aktuellen Saison bleiben im Spielstand (Entscheidung des Nutzers). Eine volle 82-Spiele-Saison ist ca. 2,1 MB groß. Älter als 2 Saisons zusammenfassen kommt mit der Offseason (Meilenstein 5/7).
- **Play-by-Play** nur für eigene Spiele, die letzten 10 werden behalten, im Menü abschaltbar.
- **Zurück-Taste:** `@capacitor/app`, Handler in `src/ui/nav.ts`. Immer ein Schritt im Verlauf zurück (Dialog zu, vorheriger Tab, Spiel -> Hauptmenü). Nur im Hauptmenü ohne Dialog beendet sie die App.
- Zufall: In der Engine nur `Rng` aus `src/engine/rng.ts` (seedbar). Jedes Spiel bekommt seinen eigenen Seed aus Liga-Seed, Saison, Tag und Spielnummer (`spielSeed`): Ergebnisse sind reproduzierbar und hängen nicht davon ab, in welchen Etappen simuliert wird (getestet). `Math.random()` kommt nur in `neuerSeed()` und beim Knopf "Zufälliges Team" vor.
- **Spielplan (Variante A, NBA-Spieltage):** Kalender mit ca. 2 Tagen pro Spiel (82 Spiele = 164 Tage). Heim/Auswärts auf +-2 ausgeglichen. Kalenderdaten sind nur Anzeige (Saisonstart 22. Oktober).
- **Simulation (`engine/game.ts`):** Ballbesitz für Ballbesitz. Spielzüge (Isolation, Pick & Roll, Post-Up, Spot-Up, Drive & Kick, Fast Break, Putback), Wurfzonen (Ring/Mitteldistanz/Dreier), Trefferchance aus Werfer gegen Verteidiger (Zuordnung nach Position und Größe), Block, Foul mit Freiwürfen (Bonus ab 5 Teamfouls, Ausfoulen bei 6), Turnover/Steal, Rebound (mit Team-Rebounds), Assist, Viertel, Verlängerung, Auswechslungen, Garbage Time.
  - **Rotation (automatisch):** Rotationswert = Rang im Kader (nicht OVR) minus Müdigkeit, damit auch Stars regelmäßig pausieren (Stars ca. 34–37 Min.). Mindestens ein Guard und ein großer Spieler auf dem Feld. Mindesteinsatz 2 Minuten.
  - **`attributWirkung`** (config.ts) ist der Hauptregler für den Abstand zwischen starken und schwachen Teams. Wer *was* macht (Wurf, Rebound, Assist) nutzt die Rohwerte, Trefferchancen die angeglichenen Werte.
  - **`ausgleich`**: Der führende Teams trifft minimal schlechter, der zurückliegende besser. Ohne diesen Regler gab es doppelt so viele Kantersiege wie in der NBA.
- **Simulieren:** Nächstes Spiel (alle Spiele bis einschließlich dem eigenen Spieltag), Eine Woche (7 Kalendertage), Bis Deadline (60 % der Spieltage), Bis Saisonende. Läuft in einem Web Worker (`worker/sim.worker.ts`), mit Fortschrittsanzeige und Abbrechen (Spielstand bleibt dann unverändert). Das Ergebnis wird sofort angezeigt und danach gespeichert (Autosave).
- **Tabellen:** Sortierung nach Siegquote, dann Punktedifferenz. Direkte Tiebreaker-Regeln (Direktvergleich usw.) kommen mit den Playoffs (Meilenstein 4). Markierung Platz 1–6 grün, 7–10 gelb (Play-In).
- Nach der Hauptrunde ist Schluss: Playoffs, Awards (Meilenstein 4) und Offseason (Meilenstein 5) fehlen noch, der Spielstand bleibt am Saisonende stehen.
- Spielerwerte: Attribute 25–99. OVR = positionsabhängiger gewichteter Durchschnitt (`player.ts`). Persönlichkeit wird als Wort angezeigt.
- Teams: 30 erfundene Teams, Logo = Kreis mit Kürzel in Teamfarben. Akzentfarbe der App = Farbe des eigenen Teams.
- Verträge: Gehalt wächst mit OVR, Teamgehälter liegen bei 88–112 % der Gehaltsobergrenze. Alle Zahlen in `src/engine/config.ts`.

## Meilenstein 4a: Coaching (Entscheidungen)

- **Aufteilung:** M4a = Rotation, Taktik, Müdigkeit, Verletzungen, Moral, Endspiel-Taktik, Posteingang. M4b = Tiebreaker, Play-In, Playoffs, Awards, Besitzer-Ziele (eigener Plan, eigene APK).
- **Rotation:** Eine einzige Logik für Automatik und eigene Rotation: Jeder Spieler hat eine Ziel-Spielzeit (Sekunden). Wer hinter seinem Soll liegt, kommt eher aufs Feld (`rotationsWert`). Automatik = Standard-Minuten nach Rang (`CONFIG.spiel.rotation.standardMinuten`, Summe 238, wird auf 240 umgerechnet). Eigene Rotation = Regler 0–40 Minuten pro Spieler plus genau 5 Starter; die Summe muss nicht 240 sein (wird proportional umgerechnet). Müdigkeit, Foulprobleme (6 Fouls) und Garbage Time greifen weiter ein. Mindestens ein Guard und ein großer Spieler stehen immer auf dem Feld. Die KI-Teams nutzen immer Automatik und Standard-Taktik.
- **Müdigkeit** ist in der Rotations-Ansicht nicht als Zahl sichtbar, sondern wirkt über Spielzeit und Leistung (Attribut-Abzug `muedigkeit.attributProPunkt`). Taktik "Tempo schnell" und "Pressing" ermüden stärker.
- **Taktik:** fünf Einstellungen (Tempo, Wurfauswahl, Offensiv-Fokus, Verteidigung, Intensität), alle Zahlen in `CONFIG.spiel.taktik`. Zone und Pressing wirken je nach Verteidiger-Attributen (`eignung`). Gemessen mit `npm run taktik` (800 Spiele je Messung): keine Einzel-Einstellung ändert den Abstand um mehr als ca. 2 Punkte pro Spiel, keine ist für alle drei Teamtypen (stark/Mitte/schwach) dauerhaft besser. Schwäche: Die Passung bei Angriffs-Einstellungen (Dreier, Zone, Innen) zum Kader ist klein (unter 1 Punkt, im Messrauschen); bei Pressing ist sie sichtbar (ca. 1–2 Punkte). Bei Bedarf später verstärken.
- **Verletzungen:** realistisch niedrig, ca. 6 pro Team und Saison (82 Spiele), davon ca. 1,1–1,2 schwere (ab 10 Spielen Ausfall, skaliert mit der Saisonlänge). Anfälligkeit hängt vom Attribut Ausdauer/Gesundheit ab. Verletzte spielen nicht, laufen pro Spiel um 1 herunter. Bei Verletzten im eigenen Team: Nachricht im Posteingang; schwere Verletzungen sind "wichtig" und halten die Simulation an.
- **Moral** (0–100, Start 70): Siege/Niederlagen, Spielzeit gegenüber der Erwartung (Rang im Kader), Ego-Wert. Unter 35 = unzufrieden (wichtige Nachricht, hält die Simulation an). Moral unter 50 / über 80 wirkt leicht auf die Leistung (`moral.malusProPunkt`, `bonusProPunkt`).
- **Endspiel:** Absichtliches Foulen (zurückliegendes Team in den letzten ca. 40 Sekunden), Zeit ablaufen lassen (führendes Team), Dreier zum Ausgleich bei −3. Ergebnis: ca. 4,2–4,4 % Verlängerungen (NBA ca. 6 %). Auszeiten fehlen weiterhin bewusst.
- **Simulation hält an:** `simuliereBis` stoppt nach dem Spieltag, an dem eine neue wichtige Nachricht entstand. Die App zeigt auf dem Start-Tab eine Karte "Simulation angehalten". Der Fortschritt bis dahin wird gespeichert.
- **Oberfläche:** Team-Tab hat drei Ansichten (Kader | Rotation | Taktik). Kader-Tabelle mit Moral- und Status-Spalte, Spielerkarte mit "Zustand", Boxscore listet Verletzungen des Spiels, Start-Tab hat den Posteingang.
- Skripte: `npm run balance` (Gesamt-Balance inkl. Verlängerungen, Verletzungen, Moral), `npm run taktik` (Taktik- und Rotationswirkung; Parameter: Spiele je Messung, Teile "1,2,3").

## Meilenstein 4b: Playoffs und Karriere (Entscheidungen)

- **Kein Saisonwechsel in 4b** (Entscheidung des Nutzers): Neue Saison kommt zusammen mit der Offseason in Meilenstein 5.
- **Tiebreaker** (`stats.ts`, `sortiereTabelle`): Siegquote, dann Direktvergleich in der Gruppe, dann Bilanz gegen Division-Gegner (nur wenn alle aus derselben Division), dann Bilanz gegen die eigene Conference, dann Punktedifferenz, dann Team-ID (fester Ersatz für den Münzwurf). Vereinfachte NBA-Regeln.
- **Play-In**: Plätze 7–10 je Conference. 7 gegen 8 (Sieger = Platz 7), 9 gegen 10, Finale: Verlierer 7/8 gegen Sieger 9/10 (Sieger = Platz 8). Platz 1–6 direkt in die Playoffs.
- **Playoffs**: 16 Teams, Best-of-7, Runde 1 = (1,8) (4,5) (3,6) (2,7), danach feste Bracket-Folge. Heimrecht 2-2-1-1-1 für das bessere Team (Finals nach Hauptrunden-Bilanz). Alle Serien einer Runde laufen im Gleichschritt (ein Spieltag pro Tag), eine Runde ist erst zu Ende, wenn alle Serien fertig sind.
- **Datenmodell**: `liga.postseason` (Phase, Play-In, Serien, Tage, Meister, Awards) entsteht automatisch nach dem letzten Hauptrunden-Tag. Postseason-Tag d hat den Kalender-Tag `spielplan.length + d`; Ergebnisse stehen in `liga.ergebnisse[tag]`. Playoff-Spiele ändern **nicht** Tabelle und Saison-Statistik der Hauptrunde.
- **Rotation in den Playoffs**: Automatik nutzt `standardMinutenPlayoffs` (Stars spielen mehr, ca. 37 statt 34 Min.). Eigene Rotation/Taktik gilt unverändert auch in den Playoffs.
- **Simulationsziele**: Hauptrunde wie bisher; danach "Nächstes Spiel", "Bis Serienende" (bzw. Play-In/Runde), "Bis Ende der Playoffs". Wichtige Meldungen (z. B. schwere Verletzung, Ausscheiden) halten weiterhin an.
- **Awards** (`awards.ts`, nach der Hauptrunde): MVP, Verteidiger, Rookie, Sechster Mann, Most Improved, Trainer des Jahres, All-League 1–3, Finals-MVP nach den Finals. Mindestens 60 % der Spiele nötig (Rookie 40 %). Most Improved braucht `ovrVorjahr` und gibt es deshalb erst ab Saison 2.
- **Besitzer-Ziele und Jobsicherheit** (`karriere.ts`): Erwartung aus Teamstärke-Rang und Besitzer-Typ; Ziel "Siege" und optional "Playoff-Runde". Nach den Finals wird bewertet: Jobsicherheit und Coach-Ruf ändern sich, Eintrag in die Historie, wichtige Nachricht. **Keine Entlassung** vor Meilenstein 6.
- Alle Zahlen in `config.ts` (`awards`, `karriere`, `spiel.rotation.standardMinutenPlayoffs`).

## Teamnamen (nach M4b geändert, Wunsch des Nutzers)

- Statt erfundener Städte jetzt **echte US-Städte** (Boston, New York, ..., Las Vegas). Spitznamen, Kürzel und Farben bleiben **frei erfunden** (keine echten NBA-Namen, z. B. "Boston Harbormen"). Das weicht bewusst vom Brief ab ("Fiktive Städte"), auf Wunsch des Nutzers.
- Conferences/Divisionen folgen grob der Geografie (Ost/West, Nord/Zentral/Süd, je 5 Teams).
- Der **Markt** ist jetzt fest an die Stadtgröße gekoppelt (8 groß, 12 mittel, 10 klein) statt zufällig; `marktGewichte` in `config.ts` entfällt.
- Gilt nur für **neue Spiele**. Bestehende Spielstände behalten ihre alten Namen (Boxscores und Spielstand-Liste speichern Namen als Text).
- Folge: gleicher Seed erzeugt jetzt eine andere Liga als vorher.

## Meilenstein 5a: Offseason, Draft, Entwicklung (Entscheidungen)

- **Ablauf nach den Finals (Start-Tab, Karte "Offseason"):** Offseason starten -> Bericht (Karriereende, Entwicklung) -> Lotterie -> Draft (Liga -> Draft) -> Kader (max. 15) -> Saison N+1 starten. Der Zustand steckt in `liga.offseason`; `offseasonStatus()` leitet ihn ab.
- **Entwicklung:** Alter +1. Junge Spieler (19–26) wachsen um einen Anteil der Lücke OVR -> POT (Tabelle `CONFIG.offseason.entwicklung`), beeinflusst von Arbeitsethik und Spielzeit. Ab 27 baut man ab (Tabelle `abbau`). 6 % Überraschungen. Ziel-OVR höchstens POT + 2.
- **Karriereende:** Chance ab 33, mit 41 sicher. Schwache Free Agents ab 31 hören schneller auf. Der Free-Agent-Pool wird auf 60 begrenzt. Beendete Spieler bleiben in `liga.spieler` (mit `ruhestand`), damit IDs stabil bleiben.
- **Lotterie (NBA-ähnlich):** Die 14 Teams ohne Playoffs losen die Picks 1–4 aus (Chancen nach Bilanz), der Rest folgt nach Bilanz. Die Playoff-Teams folgen nach Erfolg.
- **Draft:** 100 Kandidaten pro Jahr (OVR höchstens 64, Alter 19–23, POT mit steiler Kurve: wenige Stars), 2 Runden x 30 Picks. Rookie-Gehalt nach Pick (10,5 Mio. bei Pick 1 bis 2,3 Mio. bei Pick 30, 3 Jahre; 2. Runde Mindestgehalt, 2 Jahre). KI-Teams wählen nach Wert (OVR/POT, je nach Alter) plus Bedarf plus Zufall. Eigene Picks wählst du von Hand oder mit "Auto-Pick" / "Rest automatisch". Picks sind 4 Jahre im Voraus angelegt (Handel kommt in M6).
- **Scouting:** Kandidaten zeigen nur Spannen (OVR, POT, jedes Attribut). Der wahre Wert liegt immer darin. 100 Scouting-Punkte pro Saison; Stufe 1/2/3 kostet 15/30/50 Punkte (pro Spieler) und macht die Spannen enger (Faktor 0,6/0,3/0,1). Persönlichkeit bleibt bis zur Verpflichtung verborgen.
- **Verträge waren in 5a vorläufig (seit 5b ersetzt):** Nach dem Draft zählen die Vertragsjahre herunter (Draftees dieses Jahres ausgenommen). Auslaufende Verträge werden automatisch zum Marktwert um 1–3 Jahre verlängert. KI-Teams entlassen auf 15 und füllen auf 13 aus dem Free-Agent-Pool zum Mindestgehalt. Du musst selbst auf höchstens 15 Spieler kommen (Entlassen-Knopf, zweimal tippen). Unter 13 füllt das Spiel automatisch auf (mit Nachricht). In 5b ersetzt echte Vertragsverhandlung/Free Agency diese Automatik.
- **Neue Saison:** Neuer Spielplan, Tabelle zurück, Rotation wieder auf Automatik (mit Nachricht, falls sie vorher eigen war), Scouting zurück auf 100 Punkte, neue Draft-Klasse, neue Ziele. Saisonwerte werden in `spieler.verlauf` archiviert (Karriere-Tabelle auf der Spielerkarte).
- **Spielstand-Format 6** (Migration 5 -> 6 legt Picks, Draft-Klasse, Scouting an).
- Neues Skript: `npm run seasons [-- Saisons Länge Seed]` simuliert mehrere Saisons am Stück und prüft Kader, Wertebereiche und Dynastien.

## Meilenstein 5b: Verträge, Re-Signing, Free Agency, Cap (Entscheidungen)

- **Geld (alles in `CONFIG.finanzen`, Funktion `finanzWerte(saison)`):** Cap 140 Mio., Luxussteuer-Grenze 170 Mio., Mindestgehalt 1,1 Mio., Höchstgehalt 45 Mio. in Saison 1; alles steigt um 4 % pro Saison (auf 10 000 $ gerundet). Weicher Cap: Über dem Cap sind nur Mindestverträge erlaubt, eigene Spieler (Re-Signing, `rechte`) dürfen aber gehalten werden.
- **Gehaltsliste** = alle Verträge mit mehr als 0 Restjahren plus Restgehälter entlassener Spieler (`team.restgehalt`). Verträge mit `jahre` = 0 zählen nicht mehr.
- **Luxussteuer:** 1,5 Dollar pro Dollar über der Grenze. Die Steuer wird nur berechnet; der Besitzer reagiert: Saisonziel "Unter die Luxussteuer-Grenze kommen" (wenn die Gehaltsliste zu Saisonbeginn darüber liegt), Nachricht am Saisonende und Abzug bei der Jobsicherheit (max. 12 Punkte, je nach Besitzer-Typ: geduldig 0,7 / ungeduldig 1 / sparsam 1,6 / siegen 0,5). Die KI überschreitet die Grenze nie (Absicht), nur der Nutzer kann.
- **Entlassen:** Das Restgehalt bleibt für die restlichen Vertragsjahre auf der Gehaltsliste (Büro -> Finanzen). In der Saison muss der Kader über 13 bleiben: erst verpflichten, dann entlassen. In der Offseason darf man bis auf 5 runter.
- **Re-Signing (Schritt 4 von 7):** Festes Angebot pro Spieler (keine Verhandlung): Forderung = Marktwert x (1 +/- Geldgier x 0,12) x Zufall +/-5 %, Laufzeit nach Alter. Spieler unter OVR 46 verlangen das Minimum für 1 Jahr. Manche Spieler wollen den Markt testen (Chance 0,2 + Geldgier x 0,3 - Loyalität x 0,3). Sonst entscheidet Zufriedenheit (Moral x 0,6 + Loyalität x 0,4: ab 58 bleibt er, unter 38 geht er). Wer nicht verlängert wird, wird Free Agent, der Nutzer behält die `rechte` (darf über dem Cap bieten). KI-Teams entscheiden sofort (halten wertvolle, willige Spieler unter der Steuergrenze).
- **Free Agency (Schritt 5 von 7, 10 Tage):** Du gibst Gebote ab (Gehalt + Jahre, Spielerkarte oder Büro -> Free Agents). Jeden Tag: Die Forderungen sinken um 4 % (bis 62 %), KI-Teams bieten für bis zu 2 Spieler aus den Top 10 des Pools (nur mit Cap-Platz, sonst Minimum), jeder Spieler nimmt das beste Angebot (Gehalt im Verhältnis zu seinem "Preis für dich"). Dein Preis = Forderung x Komfort-Faktor (Rolle, Siegchancen, Markt, Loyalität nur beim Team mit den Rechten) x Laufzeit-Abweichung. Deine Gebote bleiben stehen und werden täglich neu geprüft. "Tag simulieren", "Rest simulieren", Verlauf mit allen Unterschriften.
- **Nach der Free Agency:** Kader-Phase (Schritt 6) wie in 5a, dann Saison starten (Schritt 7). Während der Saison und in der Kader-Phase kannst du Free Agents sofort verpflichten ("Jetzt verpflichten").
- **Bewusst weggelassen:** Spieler-/Team-Optionen (kein Nutzen ohne Verhandlung), Gegenangebote beim Re-Signing. Trades und Coach-Bewertung kommen in M6.
- **Rookie-Verträge** werden mit dem Finanzfaktor der Saison skaliert.
- **Spielstand-Format 7** (Migration 6 -> 7: `restgehalt` je Team, `offseason.resign`, `offseason.fa`).
- `npm run seasons` gibt jetzt je Saison Finanzzeilen aus und prüft Gehaltsgrenzen und Gehaltsliste <= 1,5 x Cap.

## Meilenstein 6a: Trades (Entscheidungen)

- **Ort:** Büro -> Trades. Außerdem "Diesen Spieler anbieten" (eigener Spieler) und "Trade für diesen Spieler starten" (fremder Spieler) auf der Spielerkarte. Der Ablauf: Partner wählen, Posten antippen (Spieler und Draft-Picks, Picks stehen eingeklappt unter "Draft-Picks"), "Anbieten", Antwort lesen, bei "Akzeptiert" "Trade abschließen".
- **Wann:** In der Hauptrunde bis zur Trade Deadline (nach ca. 60 % der Saison), danach gesperrt bis nach den Finals. In der Offseason offen, außer während des Drafts. Der Start-Tab-Knopf "Bis Deadline" gibt es schon seit 4a.
- **Was handelbar ist:** Spieler mit laufendem Vertrag (vor dem Re-Signing zählt ein 1-Jahres-Vertrag schon als ablaufend und ist gesperrt) und alle noch nicht gezogenen Draft-Picks (4 Jahre voraus). Restgehälter bleiben beim abgebenden Team. Ein gerade getradeter Spieler ist 14 Tage gesperrt (in der Offseason: einmal pro Offseason), damit man nicht endlos weiterreichen kann.
- **Regeln:** Gehaltsregel: Wer nach dem Trade über dem Cap liegt, darf höchstens 125 % des abgegebenen Gehalts plus eine kleine Pauschale (0,5 x Mindestgehalt) aufnehmen. Kader nach dem Trade höchstens 15 und in der Saison mindestens 13 (Offseason: 5), außer der Trade verbessert die Lage. Die Regel-Gründe stehen schon vor dem Anbieten als rote Liste unter dem Trade.
- **KI-Bewertung (tradeai.ts, alle Zahlen in `CONFIG.trades`):** Wert eines Spielers = 2 hoch ((OVR - 45) / 4) minus Ersatzniveau, also sehr steil (ein 70er ist mehr als vier 60er). Potenzial zählt bei jungen Spielern mit (Anteil 0,7 / 0,5 / 0,3 bis Alter 21 / 23 / 25), ab 29 zählt ein erwarteter Abbau. Vertrag: unterbezahlt wertvoller, überbezahlt weniger (Faktor 0,6 bis 1,25, je mehr Restjahre desto stärker). Teamsituation (Rang der Teamstärke): Titelkandidat (Rang 1-10) mag Gegenwart, Umbau (Rang 21-30) mag Jugend, Potenzial und Picks, Abbau zählt dort mehr. Das Paket, das die KI bekommt, wird mit sinkenden Gewichten (1 / 0,9 / 0,75 / 0,6 / 0,5 / 0,4) gerechnet, damit viele schwache Spieler keinen Star ersetzen. Picks: Wert nach erwarteter Pick-Nummer aus der Teamstärke des Ursprungsteams, für spätere Jahre näher an der Mitte und etwas abgezinst.
- **Antworten:** "Akzeptiert" (Verhältnis ab 1,05), "Fast" (ab 0,85, mit Hinweis auf einen konkreten Posten aus deinem Kader oder deinen Picks, der reichen würde, und der Trade mit diesem Posten wäre gültig), "Zu wenig", "Abgelehnt" (KI würde in die Luxussteuer rutschen und nimmt dann kein zusätzliches Gehalt auf) oder "Geht so nicht" (Regelverstoß).
- **KI-Angebote:** Vor der Deadline mit 7 % pro Tag (höchstens 3 offen). Die KI wünscht sich einen deiner besten Spieler und bietet 70-95 % seines Wertes aus ihrer Sicht (ohne ihre zwei besten Spieler), nur wenn alle Regeln stimmen. Das Angebot hält die Simulation an (wichtige Meldung, Knopf "Zu den Trades"), gilt 8 Tage und verschwindet, wenn es ungültig wird oder die Deadline vorbei ist.
- **KI-KI-Trades:** Vor der Deadline mit 6 % pro Tag. Ein Titelkandidat holt einen Spieler, den er höher bewertet als das Umbau-Team, und gibt einen Spieler (Eins-zu-eins, damit die Kader gleich groß bleiben) plus bei Bedarf Picks. Beide Seiten müssen mit Verhältnis >= 1,05 zustimmen. In `scripts/trades.ts` ca. 3-5 Trades pro Saison.
- **Rotation:** Gibst du einen Spieler aus deiner eigenen Rotation ab, wird sie auf Automatik zurückgesetzt.
- **Trade-Historie:** Die letzten 60 Trades der Liga (Büro -> Trades, unten).
- **Nicht gebaut:** Trade-Forderung eines unzufriedenen Stars (der Stopp bei Unzufriedenheit gibt es schon seit 4a, ein eigener Mechanismus "fordert Trade" ist nicht dabei). Gegenvorschläge der KI (Entscheidung: Hinweis statt Vorschlag).
- **Spielstand-Format 8** (jetzt 9, siehe Korrektur; Migration 7 -> 8: `tradeAngebote`, `transaktionen`; Spieler bekommt `getradet`).
- Neues Skript: `npm run trades [-- Saisons Länge Seed]` (6 Saisons à 82 Spiele): nimmt jedes zweite Angebot an und prüft Kader 13-15, Zuordnungen und Picks.

## Korrektur nach dem ersten Handy-Test (6a)

- **Rückmeldung:** "Einen Spieler anbieten kann ich nicht. Free Agents gibt es auch noch nicht."
- **Ursache 1, keine Free Agents:** In Saison 1 gab es keinen einzigen freien Spieler, weil Verträge erst nach der Saison auslaufen. Jetzt startet jede neue Liga mit einem **Start-Pool von 24 Free Agents** (Talent 36-54, Mindestgehalt, `CONFIG.generator.startPool`). Bestehende Spielstände bekommen ihn automatisch (Migration 8 -> 9, deterministisch aus dem Liga-Seed).
- **Ursache 2, Einzel-Angebot ging nicht:** Die meisten Teams liegen zum Start über dem Cap (Gehälter ca. 160 Mio. $ bei 140 Mio. Cap). Wer über dem Cap ist, darf nur ca. 125 % des abgegebenen Gehalts aufnehmen, also muss ein Trade Gehälter ausgleichen. Das ist gewollt (Soft Cap), war aber nicht zu erkennen, weil der Knopf "Anbieten" grau war.
- **Änderungen:** "Anbieten" ist immer anklickbar, sobald ein Partner gewählt ist und mindestens ein Posten ausgewählt wurde; wenn der Trade nicht geht, steht unter "Das geht so noch nicht:" der Grund. Der Gehaltsregel-Text nennt jetzt einen Tipp mit Zahl ("Verlange vom Partner Spieler mit zusammen mindestens X Mio. $ Gehalt oder biete weniger Gehalt"). Leere Free-Agent-Liste erklärt sich selbst. Ist dein Kader voll (15), erklärt der Free-Agent-Knopf, dass erst jemand entlassen werden muss.
- **Spielstand-Format 9.**
- **Geprüft:** 168 Unit-Tests, `npm run seasons`, `npm run trades`, Browser-Test (Free Agents (24) in Saison 1, Verpflichten eines Mindestgehalt-Spielers, Kader-voll-Hinweis, Einzel-Angebot zeigt Gehaltsregel mit Tipp). Keine Konsolenfehler.
- **Handy-Test:** Büro -> Free Agents zeigt "Free Agents (24)". Büro -> Trades: Partner wählen, einen eigenen Spieler antippen, "Anbieten". Es sollte entweder eine Antwort oder der rote Grund kommen. Zum Spaß: Spieler tauschen, die ungefähr gleich viel verdienen.

## Korrektur: Sackgasse am Ende der Hauptrunde

- **Rückmeldung:** Nach dem letzten eigenen Spiel zeigte der Start-Tab nur "Kein Spiel mehr angesetzt." und keinen Knopf zum Weiterspielen.
- **Ursache:** Der Spielplan endet nicht für alle Teams am selben Tag. Gut die Hälfte der Teams ist 1-2 Tage vor dem letzten Spieltag fertig. Wer mit "Nächstes Spiel" (oder "Eine Woche") bis dahin simuliert hat, stand vor dem Ende der Hauptrunde ohne Knopf da. Mit "Bis Saisonende" trat der Fehler nicht auf, deshalb fiel er nicht früher auf. Er steckte schon seit Meilenstein 3 in der App.
- **Änderung:** Der Start-Tab zeigt dann "Deine Hauptrunde ist gespielt" mit dem Knopf "Hauptrunde zu Ende simulieren". Danach geht es normal mit Play-In, Playoffs und Offseason weiter, auch wenn das eigene Team nicht qualifiziert ist. Spielstand-Format unverändert; ein hängender Spielstand läuft nach dem Update weiter.
- **Geprüft:** 169 Unit-Tests (neuer Test: Spiel für Spiel bis zum Ende der Hauptrunde), Browser-Test vom letzten eigenen Spiel über Playoffs, Draft, Re-Signing und Free Agency bis Saison 2.

## Geprüft (Meilenstein 6a, Cloud)

- 167 Unit-Tests grün (u. a. Trade-Fenster, Sperren, Gehaltsregel, Kadergrenzen, "viele schwache Spieler ersetzen keinen Star", "Fast"-Hinweis macht den Trade wirklich akzeptabel, Ausführung, Rotation, Angebote, KI-Trades über mehrere Ligen, Migration 7 -> 8).
- `npm run seasons` (20 Saisons, ca. 29 s): alle Prüfungen bestanden. 66 von 1540 Star-Saisons mit Teamwechsel, Titel breit verteilt, 1 Team-Saison über der Luxussteuer-Grenze (von 600).
- `npm run trades`: keine Fehler, ca. 2 Angebote pro Saison.
- Browser-Test (Handy-Format): Trades-Ansicht, Partnerwahl, Regelhinweise, "Anbieten" bis "Akzeptiert" und "Trade abschließen", Historie, Trade-Knopf auf der Spielerkarte (eigener und fremder Spieler), Sperre nach der Deadline, KI-Angebot (Stopp-Karte, "Zu den Trades", Annehmen). Keine Konsolenfehler.

## Checkliste Handy-Test (Meilenstein 6a)

1. Neue APK über die alte installieren. Ein alter Spielstand (Format 7, auch mitten in der Offseason) muss sich laden lassen.
2. Büro -> Trades. Steht oben, wie viele Tage bis zur Trade Deadline sind?
3. Partner wählen (in der Auswahl stehen Rang und Situation: Titelkandidat/Mittelfeld/Umbau). Spieler antippen: Haken erscheint. Der "i"-Knopf öffnet die Spielerkarte. Draft-Picks sind unter "Draft-Picks" eingeklappt.
4. Rote Regelhinweise: Versuche absichtlich einen Trade, der gegen die Gehaltsregel oder die Kadergröße verstößt. Sind die Texte verständlich?
5. "Anbieten": Teste "Zu wenig" (Star verlangen, Ersatzspieler bieten), "Fast" (Hinweis lesen und befolgen) und "Akzeptiert" -> "Trade abschließen". Danach Team-Tab: Spieler da? Rotation noch plausibel? Büro -> Trades unten: Trade in der Historie?
6. Spielerkarte: "Diesen Spieler anbieten" (eigener) und "Trade für diesen Spieler starten" (fremder, z. B. über Liga -> Tabelle -> Team -> Spieler).
7. Ein gerade getradeter Spieler zeigt "wurde gerade erst getradet".
8. Weiter simulieren: Kommt irgendwann ein KI-Angebot (Simulation stoppt, Knopf "Zu den Trades")? Annehmen oder Ablehnen.
9. "Bis Deadline" simulieren: Danach zeigt Büro -> Trades, dass die Deadline vorbei ist, und Angebote sind weg.
10. Nach den Finals (Offseason): Trades sind wieder möglich, außer während des Drafts. Spieler mit auslaufendem Vertrag sind gesperrt.
11. Fühlt sich die KI fair an? Zu leicht auszunutzen (gute Spieler für Schrott) oder zu stur?

## Geprüft (Meilenstein 5b, Cloud)

- 147 Unit-Tests grün (u. a. Cap-Regeln, Restgehalt, Forderungen, Re-Signing, Gebote, Free-Agency-Tage, Luxussteuer, Migration 6 -> 7).
- `npm run seasons` (20 Saisons, ca. 20 s): keine Fehler. Ø-Gehaltsliste folgt dem Cap (+4 % pro Jahr), keine Team-Saison über der Steuergrenze (KI), Free-Agent-Pool ca. 150, Stars wechseln selten (71 von 1612 Star-Saisons), Titel breit verteilt.
- Browser-Test (Handy-Format): Re-Signing -> Free Agency (Büro -> Free Agents, Gebot mit Cap-Fehlermeldung, Tage simulieren) -> Kader-Phase -> Saison 2 -> Entlassen in der Saison -> Restgehalt im Büro. Keine Konsolenfehler; "Offseason starten" und "Saison 2 starten" je ca. 0,1–0,2 s.
- Beobachtungen: Mindestgehaltsliste einzelner Teams liegt manchmal nur bei 65–80 Mio. (keine Mindest-Gehaltsregel). Pick 1 wird in späteren Saisons etwas besser. Alle Sterne (OVR >= 60) tauchen jedes Jahr im Pool auf und sind in den ersten Tagen weg.

## Checkliste Handy-Test (Meilenstein 5b, erledigt)

1. Neue APK über die alte installieren. Ein alter Spielstand (Format 6, auch mitten in der Offseason) muss sich laden lassen.
2. Spiel bis zum Saisonende simulieren, Offseason starten, Lotterie, Draft wie bisher.
3. Nach dem Draft: **Re-Signing (Schritt 4).** Siehst du deine auslaufenden Spieler mit Forderung und Jahren? "Verlängern" und "Ziehen lassen" ausprobieren. Manche wollen den Markt testen. Ändert sich die Gehaltsliste (Cap-Zeile)?
4. **Free Agency (Schritt 5):** Büro -> Free Agents (oder "Free Agents ansehen"). Einen Spieler antippen: Normale Forderung und "Preis für dich", Gehalt/Jahre einstellen, "Gebot abgeben". Ohne Cap-Platz muss eine verständliche Fehlermeldung kommen. "Tag simulieren": Verlauf mit Unterschriften, dein Gebot wird geprüft. "Rest simulieren".
5. Gebot ändern und zurückziehen. Ein Spieler, bei dem du die Rechte hast (Stern), darf auch über dem Cap geboten werden.
6. Kader-Phase: höchstens 15 Spieler (Entlassen mit Restgehalt, zweimal tippen). Büro -> Finanzen zeigt Restgehälter, auslaufende Verträge, Cap, Steuergrenze.
7. Saison starten (Sekunden notieren). Während der Saison einen Free Agent "Jetzt verpflichten". Entlassen geht nur, wenn danach mehr als 13 Spieler bleiben.
8. Luxussteuer: Wenn du absichtlich über 170 Mio. gehst, solltest du ein Saisonziel und am Saisonende eine Nachricht bekommen.
9. App schließen und neu öffnen mitten in der Free Agency: Zustand bleibt erhalten.
10. Mehrere Saisons durchspielen: Wirken Gehälter, Forderungen und Free Agency plausibel? Zu leicht oder zu schwer, gute Spieler zu halten?

## Geprüft (Meilenstein 5a, Cloud)

- 129 Unit-Tests grün (u. a. Entwicklung, Lotterie, Draft, Scouting-Spannen, Saisonwechsel, Migration).
- `npm run seasons` (20 Saisons à 29 Spiele, ca. 22 s): Liga bleibt stabil, Top-10-OVR steigt in den ersten ca. 10 Saisons um etwa +6 und bleibt dann auf einem Plateau (weil die Ersatzbank am Anfang schwach ist). Punkte/Wurfquoten bleiben stabil. Kader immer 13–15, kein Team über 30 % der Titel.
- Browser-Test (Playwright, Handy-Format): kompletter Ablauf Offseason starten -> Lotterie -> Draft (Scouten, eigener Pick von Hand, Rest automatisch) -> Entlassen -> Saison 2 -> Neuladen. Keine Konsolenfehler.

## Checkliste Handy-Test (Meilenstein 5a, erledigt)

1. Neue APK über die alte installieren. Ein alter Spielstand (auch am Saisonende) muss sich laden lassen.
2. Spiel bis zum Saisonende simulieren. Start-Tab zeigt "Saison beendet" und darunter "Offseason starten".
3. Offseason starten (Sekunden notieren). Bericht: Deine Spieler (alt -> neu), größte Sprünge der Liga, Karriereende. Sind die Veränderungen plausibel? Jung wird besser, alt wird schlechter?
4. "Weiter zur Draft-Lotterie": 14 Teams mit Chancen und gezogenen Picks. Lies dein Ergebnis.
5. "Draft beginnen" -> Liga -> Draft. Kandidaten sortieren (Spaltenkopf), einen antippen: Spannen statt Zahlen. "Genauer ansehen" macht die Spannen enger und kostet Punkte.
6. Wenn du dran bist: Kandidat antippen -> "Diesen Spieler draften". Danach laufen die KI-Picks bis zu deinem nächsten Pick. Alternativ "Auto-Pick" / "Rest automatisch".
7. Liga -> Draft -> "Letzter Draft" zeigt alle 60 Picks.
8. Start-Tab, Kader-Phase: Kaderliste, Entlassen (zweimal tippen). Bei mehr als 15 Spielern ist der Start der neuen Saison gesperrt.
9. "Saison 2 starten" (Sekunden notieren). Neuer Spielplan, Tabelle bei 0–0, Team-Tab mit älteren Spielern, deine Draftees dabei.
10. Spielerkarte: Block "Draft" bei Rookies, "Karriere" mit der Vorsaison.
11. App schließen und neu öffnen mitten in der Offseason (z. B. im Draft): Zustand bleibt erhalten.
12. Mehr als eine Saison durchspielen, wenn möglich: Fühlt sich die Liga stabil an? Gibt es zu viele/zu wenige Stars?

## Geprüft (Meilenstein 4b)

- `npm test`: 114 Tests grün (Tiebreaker, Play-In, Bracket, Heimrecht, Serienende, Ziele, Awards, Migration 4->5, Simulation in Etappen).
- Cloud-Messung (30 Saisons à 82 Spiele, `npm run playoffs`): besseres Team gewinnt Runde 1 73 %, Runde 2 68 %, Conference Finals 68 %, Finals 60 %; Ø 5,5 Spiele pro Serie, 7 Spiele in 24 % der Serien (NBA ca. 20 %); Meister kommt in 77 % aus den Top 3 nach Teamstärke, in 97 % aus den Top 8; Stars spielen 37 Min. in den Playoffs (33,7 in der Hauptrunde). Dauer ca. 2,7 s pro Saison inkl. Playoffs (Node, ohne Handy).
- Browser-Test (Handy-Viewport): Hauptrunde -> Play-In -> Playoffs -> Saisonende, Tableau, Serien-Dialog, Boxscore mit Kontext, Awards, Speichern/Neuladen.

## Geprüft (Meilenstein 3)

- `npm test`: 72 Tests grün (Zufallsgenerator, Liga, Spielplan, Spiel-Simulation inkl. Boxscore-Konsistenz, Saison-Simulation, Etappen-Unabhängigkeit, Play-by-Play, Speichern, Migrationen 1->2->3).
- `npm run balance` (10 Saisons à 82 Spiele, ca. 26 s): alle Zielwerte erreicht, u. a. 110 Punkte, 46,8 % FG, 35,8 % 3P, 98,7 Ballbesitze, 45 Rebounds, 24 Assists, 13 Turnovers, 19 Fouls pro Team; Heimsiegquote 57 %; beste Bilanz ca. 66 Siege, schlechteste ca. 16; Abstand im Spiel Standardabweichung 13,5; Top-Scorer ca. 33 Punkte. Mit `npm run balance -- 4 29` geht es in wenigen Sekunden (4 Saisons à 29 Spiele).
  - Bekannte Abweichung: nur ca. 3 % Verlängerungen (NBA ca. 6 %), weil Endspiel-Taktik (absichtliches Foulen, Auszeiten) fehlt.
- Eine Saison mit 82 Spielen rechnet in ca. 3 s (Desktop), auf dem Handy vermutlich 10–20 s (daher Fortschrittsanzeige).
- Browser-Test mit Handy-Viewport (390x844): Neues Spiel, Teamwahl, Simulieren (Spiel, Woche, Deadline, Saisonende), Boxscore, Spielverlauf, Spielerkarte mit Statistik, alle Liga-Ansichten, Zurück-Kette, Neuladen, Löschen, keine Konsolenfehler.

## Geprüft (Meilenstein 4a)

- `npm test`: 96 Tests grün (zusätzlich: Taktik-Wirkung, Rotation/Starter/Minuten, verletzte Spieler, Verletzungen im Spiel, Endspiel-Foulen, Moral, Nachrichten, Simulations-Stopp, Migration 3->4, Rotations-Hilfen).
- `npm run balance` (10 Saisons à 82 Spiele): alle Zielwerte erreicht. Verlängerungen 4,4 %, Verletzungen 6,0 pro Team und Saison (davon 1,1 schwer), Moral am Saisonende im Mittel 73, Stars ca. 32 Minuten, bester Punkteschnitt ca. 33. Siegquote nach Stärke-Rang: 70 / 58 / 53 / 48 / 40 / 30 %.
- Browser-Test (Handy-Viewport): Rotation (Automatik, eigene Minuten, Starter), Taktik, Moral-/Status-Spalte, Posteingang, Simulations-Stopp bei schwerer Verletzung, Speichern und Neuladen.

## Noch NICHT geprüft

- Mehrere Saisons am Stück auf dem Handy (Balance der Gehälter/Free Agency über Zeit).
- M6a auf dem echten Handy (Checkliste oben), v. a. wie fair die Trade-KI wirkt und ob die Trade-Liste auf dem kleinen Bildschirm bequem zu bedienen ist.

- Verhalten auf dem echten Handy: Geschwindigkeit der Simulation, Web Worker in der APK, Wischen der breiten Tabellen, Zurück-Taste während der Simulation.
- Spielstände aus Meilenstein 2 auf dem Handy: werden beim Laden auf Format 3 gehoben (nur per Unit-Test geprüft).

## Checkliste Handy-Test (Meilenstein 4b, erledigt)

1. Neue APK über die alte installieren. Ein alter Spielstand (Format 4, auch mitten in der Saison oder am Saisonende) muss sich laden lassen. Ist die Hauptrunde schon vorbei, entsteht direkt das Play-In.
2. Start-Tab: "Ziele & Jobsicherheit" zeigt Besitzer-Typ, Ziele (○ offen), Jobsicherheit und Ruf. Sind die Ziele für dein Team realistisch?
3. "Bis Saisonende" (Hauptrunde). Wie lange dauert es? Am Ende kommt eine Meldung, ob du direkt in den Playoffs, im Play-In oder draußen bist.
4. Play-In: Start-Tab zeigt dein Spiel (heim/auswärts), Liga -> Playoffs -> Play-In zeigt die Spiele beider Conferences. Boxscore antippen zeigt "Play-In" im Kontext.
5. Playoffs: "Nächstes Spiel simulieren", "Bis Serienende", "Bis Ende der Playoffs". Liga -> Playoffs: Runden-Tabs, Serienkarten, Serie antippen -> Spiele -> Boxscore. Stimmt das Heimrecht (2-2-1-1-1)? Hält die Simulation bei Meldungen an?
6. Wenn dein Team ausscheidet oder nicht dabei ist: "Runde simulieren" und "Bis Ende der Playoffs" müssen gehen. Wie lange dauern die ganzen Playoffs (Sekunden notieren)?
7. Nach den Finals: Start-Tab "Saison beendet" mit Meister und deinem Ergebnis. Liga -> Awards: MVP, Verteidiger, Rookie, Sechster Mann, Trainer, All-League, Finals-MVP, Historie. Sind die Preisträger plausibel? (Most Improved fehlt in Saison 1, das ist Absicht.)
8. Ziele-Karte nach der Saison: ✔/✖ pro Ziel, Jobsicherheit und Ruf haben sich verändert.
9. App schließen und neu öffnen: Tableau, Awards und Karte bleiben erhalten. Zurück-Taste schließt Serien-Dialog und Boxscore der Reihe nach.
10. Zu viele Überraschungen oder zu wenige? Zu viele 7-Spiele-Serien? Notieren, Zahlen in `config.ts`.

## Checkliste Handy-Test (Meilenstein 4a, erledigt)

1. Neue APK über die alte installieren. Alter Spielstand (Format 3) muss sich laden lassen; alle Spieler haben Moral 70, niemand ist verletzt.
2. Team-Tab -> Rotation: Automatik an/aus. Ohne Automatik: Regler pro Spieler (0–40 Min), Starter-Häkchen (genau 5), "Vorschlag laden". Summe ist 240 oder wird umgerechnet. Läuft das Ziehen der Regler flüssig? Bleiben die Werte nach App-Neustart erhalten?
3. Team-Tab -> Taktik: fünf Gruppen, Erklärung zur gewählten Option, "Auf Standard zurücksetzen". Nach Neustart erhalten?
4. Ein paar Spiele simulieren, Boxscore ansehen: Stimmen die Minuten ungefähr zur Rotation? Hat eine geänderte Taktik sichtbare Folgen (Tempo schnell = mehr Würfe, Pressing = mehr Steals, Zone = mehr Dreier der Gegner)?
5. "Bis Saisonende": Hält die Simulation bei einer schweren Verletzung an (Karte "Simulation angehalten" auf dem Start-Tab)? Weiter simulieren muss danach gehen. Wie lange dauert die ganze Saison (bitte Sekunden notieren)?
6. Posteingang (Start-Tab): Verletzungen, Rückkehr, unzufriedene Spieler; Nachricht antippen öffnet die Spielerkarte; "Alle als gelesen markieren".
7. Kader-Tabelle: Spalten Moral und Status. Spielerkarte: Block "Zustand". Verletzte Spieler stehen in der Rotation ausgegraut und spielen nicht.
8. Zu viel / zu wenig Verletzungen? Moral zu schwankend? Notieren, Zahlen stehen in `config.ts` (`verletzungen`, `moral`).

## Checkliste Handy-Test (Meilenstein 3, erledigt)

1. Neue APK installieren (über die alte drüber). Ein Spielstand aus Meilenstein 2 muss sich laden lassen (Bilanz 0–0). Du kannst auch ein neues Spiel anfangen.
2. Start-Tab: "Nächstes Spiel simulieren" antippen. Es erscheint kurz eine Fortschrittsanzeige. Danach: Bilanz, "Letzte Spiele" mit Text zum Spiel. Antippen öffnet den Boxscore (Viertel, Spieler, Spielverlauf). Spieler antippen -> Spielerkarte mit Saison-Statistik. Zurück-Taste: Spielerkarte -> Boxscore -> Start.
3. "Eine Woche" und "Bis Deadline" ausprobieren. Wie lange dauert "Bis Saisonende" bei 82 Spielen? Bitte die Dauer notieren. Während der Simulation "Abbrechen" testen: Danach muss alles unverändert sein.
4. Liga-Tab: Tabelle (Conference, Division; grün = Plätze 1–6, gelb = 7–10), Ergebnisse (mit ◀ ▶ Tag blättern, Spiel antippen), Statistik (Spalten antippen zum Sortieren), Teams, Spielplan (gespielte Spiele zeigen S/N und Ergebnis).
5. App schließen und neu öffnen: Bilanz, Tabellen und Boxscores müssen erhalten sein.
6. Menü: Schalter "Spielverlauf für eigene Spiele" (an/aus).
7. Wirken die Ergebnisse realistisch? Zum Beispiel Punkte pro Spiel, Stars (Punkte, Minuten), Siege der besten/schlechtesten Teams, zu viele Kantersiege? Notieren, alle Zahlen sind in `config.ts` (Abschnitt `spiel`) einstellbar.
8. Nach dem Saisonende: Start-Tab zeigt "Hauptrunde beendet" (weiter geht es erst mit Meilenstein 4/5).

## Offene Punkte / Ideen

- App-Icon: aktuell das Standard-Icon von Capacitor. Kommt im Feinschliff (Meilenstein 7).
- Helles Design optional (Meilenstein 7).
- Auszeiten (Timeouts) fehlen bewusst; Verlängerungen daher ca. 4,3 % statt NBA ca. 6 %.
- Tiebreaker sind gegenüber der NBA vereinfacht (siehe M4b).
- Play-In-/Playoff-Spiele haben (noch) keine eigene Statistik-Tabelle; Spielerstatistik im Liga-Tab gilt nur für die Hauptrunde.
- Passung der Angriffs-Taktiken zum Kader ist schwach (siehe M4a Entscheidungen); bei Bedarf stärker machen.
- Editor für Team- und Spielernamen (Brief: "optional später").
- Keine Mindest-Gehaltsliste (einzelne KI-Teams ca. 65–80 Mio.). Optionen und Gegenangebote bewusst weggelassen (siehe 5b).
- Ligaentwicklung: Top-10-OVR steigt in den ersten ca. 10 Saisons um ca. +6 und bleibt dann stabil (siehe 5a). Free-Agent-Pool ca. 150 Spieler.
- Dateigröße: nach 20 Saisons ca. 2500 Spieler im Spielstand (beendete Karrieren bleiben gespeichert). Leistung bei 20+ Saisons gehört zu Meilenstein 7.
- Draft-Ansicht und Offseason-Texte sind Platzhalter-Design; Feinschliff in M7.

## Bekannte Bugs

- Keine bekannt.
