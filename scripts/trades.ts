/**
 * Messung (Meilenstein 6a): Wie oft handeln KI-Teams, wie oft gibt es Angebote, und bleibt die Liga stabil?
 * Aufruf:  npm run trades [-- Saisons Länge Seed]
 */
import { sichereDraftDaten } from '../src/engine/draft';
import { sichereSaisonZiele } from '../src/engine/karriere';
import { generiereLiga } from '../src/engine/league';
import { starteOffseason, wechsleSaisonAutomatisch } from '../src/engine/offseason';
import { hauptrundeVorbei, simuliereBis, deadlineTag, simuliereZiel } from '../src/engine/season';
import { bewerteTrade, lehneAngebotAb, nimmAngebotAn } from '../src/engine/tradeai';
import { neuesSpiel } from '../src/engine/types';

const saisons = Number(process.argv[2] ?? 6);
const laenge = Number(process.argv[3] ?? 82);
const seed = Number(process.argv[4] ?? 99);
void starteOffseason;
void bewerteTrade;

const sp = neuesSpiel('Trades', 40, seed, generiereLiga(seed, laenge), 0);
sichereSaisonZiele(sp);
sichereDraftDaten(sp);
sp.einstellungen.pbp = false;
const fehler: string[] = [];
let angebote = 0;
let angenommen = 0;

for (let i = 1; i <= saisons; i++) {
  const vorTrades = sp.transaktionen.length;
  // Bis zur Deadline: Angebote nehmen wir abwechselnd an und lehnen sie ab.
  for (let n = 0; n < 2000 && sp.liga.tag < deadlineTag(sp.liga); n++) {
    simuliereBis(sp, Math.min(sp.liga.tag + 1, deadlineTag(sp.liga)));
    for (const o of [...sp.tradeAngebote]) {
      angebote++;
      try {
        if (angebote % 2 === 0) {
          nimmAngebotAn(sp, o.id);
          angenommen++;
        } else lehneAngebotAb(sp, o.id);
      } catch (e) {
        fehler.push(`Angebot nicht ausführbar: ${(e as Error).message}`);
      }
    }
  }
  for (let n = 0; n < 2000 && !hauptrundeVorbei(sp.liga); n++) simuliereZiel(sp, 'saisonende');
  for (let n = 0; n < 2000 && sp.liga.postseason?.phase !== 'beendet'; n++) simuliereZiel(sp, 'playoffsEnde');
  const neue = sp.transaktionen.slice(vorTrades);
  console.log(`Saison ${sp.saison}: ${neue.length} Trades (${neue.filter((t) => t.eigen).length} mit dir), Angebote bisher ${angebote}, angenommen ${angenommen}`);
  for (const t of sp.liga.teams) {
    if (t.kader.length < 13 || t.kader.length > 15) fehler.push(`Saison ${sp.saison}: ${t.kuerzel} hat ${t.kader.length} Spieler`);
    for (const id of t.kader) if (sp.liga.spieler[id]?.teamId !== t.id) fehler.push(`${t.kuerzel}: Zuordnung ${id} falsch`);
  }
  const keys = new Set(sp.liga.picks.map((p) => `${p.saison}-${p.runde}-${p.ursprung}`));
  if (keys.size !== sp.liga.picks.length) fehler.push('Doppelte Picks');
  wechsleSaisonAutomatisch(sp);
}
console.log(`\nInsgesamt ${sp.transaktionen.length} Trades im Verlauf (letzte ${sp.transaktionen.length}), ${angebote} Angebote, ${angenommen} angenommen.`);
if (fehler.length) {
  console.log(`\n${fehler.length} Fehler:`);
  for (const f of fehler.slice(0, 20)) console.log('  !!! ' + f);
  process.exit(1);
}
console.log('Alle Prüfungen bestanden.');
