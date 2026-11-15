import { CONFIG } from './config';
import { sortiereKader } from './league';
import { offseasonStatus } from './offseason';
import { deadlineTag, hauptrundeVorbei } from './season';
import { teamName } from './teams';
import type { DraftPick, Liga, Spieler, SpielDaten, Team, TradeAsset, TradeVorschlag } from './types';
import { neueNachricht } from './zustand';
import { finanzWerte, gehaltsliste, planSaison, type Pruefung } from './vertraege';

/**
 * Regeln und Ausführung von Trades (Meilenstein 6a): wann Trades möglich sind, was handelbar ist,
 * Gehaltsregel, Kadergrößen. Die Bewertung durch die KI steht in tradeai.ts.
 */

const T = CONFIG.trades;
const K = CONFIG.offseason.kader;

export const assetGleich = (a: TradeAsset, b: TradeAsset): boolean =>
  a.typ === 'spieler'
    ? b.typ === 'spieler' && a.id === b.id
    : b.typ === 'pick' && a.saison === b.saison && a.runde === b.runde && a.ursprung === b.ursprung;

export const nurSpieler = (l: TradeAsset[]): number[] => l.flatMap((a) => (a.typ === 'spieler' ? [a.id] : []));

/** Ist gerade Trade-Zeit? Während der Hauptrunde bis zur Deadline und in der Offseason (nicht während des Drafts). */
export function tradeFenster(spiel: SpielDaten): Pruefung {
  const status = offseasonStatus(spiel);
  if (status === 'draft') return { ok: false, grund: 'Während des Drafts sind keine Trades möglich.' };
  if (status !== 'keine') return { ok: true };
  if (hauptrundeVorbei(spiel.liga)) return { ok: false, grund: 'Die Trade Deadline ist vorbei. Nach den Finals sind Trades wieder möglich.' };
  if (spiel.liga.tag >= deadlineTag(spiel.liga)) return { ok: false, grund: 'Die Trade Deadline ist vorbei. Nach den Finals sind Trades wieder möglich.' };
  return { ok: true };
}

/** Tage bis zur Deadline (0 = vorbei oder keine Saison). */
export function tageBisDeadline(spiel: SpielDaten): number {
  if (offseasonStatus(spiel) !== 'keine' || hauptrundeVorbei(spiel.liga)) return 0;
  return Math.max(0, deadlineTag(spiel.liga) - spiel.liga.tag);
}

/** Warum kann der Spieler gerade nicht getradet werden? null = er kann. */
export function sperrgrund(spiel: SpielDaten, s: Spieler): string | null {
  if (s.teamId === null || s.ruhestand !== undefined) return 'Er hat kein Team.';
  const status = offseasonStatus(spiel);
  // Vor dem Re-Signing zählen die Vertragsjahre noch nicht herunter: ein Vertrag mit 1 Jahr läuft dann gleich aus.
  const vorTick = status === 'start' || status === 'bericht' || status === 'lotterie';
  if (s.vertrag.jahre <= (vorTick ? 1 : 0)) return 'Sein Vertrag läuft aus. Er kann nur noch verlängert werden.';
  const g = s.getradet;
  if (g && g.saison === spiel.saison) {
    if (status === 'keine' && g.tag >= 0 && spiel.liga.tag - g.tag < T.sperreTage) return 'Er wurde gerade erst getradet.';
    if (status !== 'keine' && g.tag === -1) return 'Er wurde in dieser Offseason schon getradet.';
  }
  return null;
}

export function tauschbareSpieler(spiel: SpielDaten, teamId: number): Spieler[] {
  const team = spiel.liga.teams[teamId];
  if (!team) return [];
  return team.kader.map((id) => spiel.liga.spieler[id] as Spieler).filter((s) => sperrgrund(spiel, s) === null);
}

/** Draft-Picks, die das Team besitzt und noch nicht verbraucht hat. */
export function tauschbarePicks(spiel: SpielDaten, teamId: number): DraftPick[] {
  return spiel.liga.picks
    .filter((p) => p.besitzer === teamId && p.spielerId === null)
    .sort((a, b) => a.saison - b.saison || a.runde - b.runde || a.ursprung - b.ursprung);
}

export function pickVon(liga: Liga, a: Extract<TradeAsset, { typ: 'pick' }>): DraftPick | undefined {
  return liga.picks.find((p) => p.saison === a.saison && p.runde === a.runde && p.ursprung === a.ursprung);
}

export const pickAsset = (p: DraftPick): TradeAsset => ({ typ: 'pick', saison: p.saison, runde: p.runde, ursprung: p.ursprung });

const kurz = (s: Spieler) => `${s.vorname.charAt(0)}. ${s.nachname}`;

/** Text für einen Posten, zum Beispiel "J. Quintero (SF, 28, OVR 62)" oder "Draft Saison 3, Runde 1 (BOS)". */
export function assetText(liga: Liga, a: TradeAsset): string {
  if (a.typ === 'spieler') {
    const s = liga.spieler[a.id];
    return s ? `${kurz(s)} (${s.position}, ${s.alter}, OVR ${s.ovr})` : 'Unbekannt';
  }
  const t = liga.teams[a.ursprung];
  const p = pickVon(liga, a);
  const nr = p?.nr ? `Pick ${p.nr}` : `Runde ${a.runde}`;
  return `Draft Saison ${a.saison}, ${nr} (${t?.kuerzel ?? '?'})`;
}

const mio = (x: number) => `${(x / 1e6).toFixed(1).replace('.', ',')} Mio. $`;

// ---------- Regelprüfung ----------

export interface Seite {
  team: number;
  /** Was dieses Team abgibt */
  gibt: TradeAsset[];
}

function teamTitel(spiel: SpielDaten, teamId: number): string {
  const t = spiel.liga.teams[teamId] as Team;
  return teamId === spiel.userTeamId ? 'Dein Team' : teamName(t);
}

/** Prüft Besitz, Sperren und Doppelte. Liefert die Gründe, warum der Trade nicht geht. */
function pruefePosten(spiel: SpielDaten, s: Seite): string[] {
  const gruende: string[] = [];
  const gesehen: TradeAsset[] = [];
  for (const a of s.gibt) {
    if (gesehen.some((g) => assetGleich(g, a))) {
      gruende.push('Ein Posten steht doppelt im Trade.');
      continue;
    }
    gesehen.push(a);
    if (a.typ === 'spieler') {
      const sp = spiel.liga.spieler[a.id];
      if (!sp || sp.teamId !== s.team) {
        gruende.push(`${sp ? kurz(sp) : 'Ein Spieler'} gehört nicht zu ${teamTitel(spiel, s.team)}.`);
        continue;
      }
      const grund = sperrgrund(spiel, sp);
      if (grund) gruende.push(`${kurz(sp)}: ${grund}`);
    } else {
      const p = pickVon(spiel.liga, a);
      if (!p || p.besitzer !== s.team || p.spielerId !== null) gruende.push(`${assetText(spiel.liga, a)} gehört nicht zu ${teamTitel(spiel, s.team)}.`);
    }
  }
  return gruende;
}

/** Gehaltsregel: Wer nach dem Trade über dem Cap liegt, darf nur ungefähr so viel Gehalt aufnehmen, wie er abgibt. */
export function pruefeGehaltsregel(spiel: SpielDaten, teamId: number, raus: number, rein: number): string | null {
  const w = finanzWerte(planSaison(spiel));
  const nach = gehaltsliste(spiel.liga, teamId) - raus + rein;
  if (nach <= w.cap) return null;
  const erlaubt = raus * T.gehaltFaktor + w.mindest * T.gehaltPauschale;
  if (rein <= erlaubt) return null;
  const eigen = teamId === spiel.userTeamId;
  const wer = eigen ? 'Dein Team läge' : `${teamTitel(spiel, teamId)} läge`;
  const noetig = Math.max(0, (rein - w.mindest * T.gehaltPauschale) / T.gehaltFaktor);
  const tipp = eigen
    ? `Gib Spieler mit zusammen mindestens ${mio(noetig)} Gehalt ab oder verlange weniger Gehalt.`
    : `Verlange vom Partner Spieler mit zusammen mindestens ${mio(noetig)} Gehalt oder biete weniger Gehalt.`;
  return `${wer} nach dem Trade über dem Cap (${mio(nach)}). Dann dürfen höchstens ${mio(erlaubt)} Gehalt hereinkommen, es wären ${mio(rein)}. ${tipp}`;
}

/** Kadergröße: nach dem Trade höchstens 15 und mindestens (in der Saison 13, sonst 5), es sei denn, der Trade verbessert die Lage. */
function pruefeKader(spiel: SpielDaten, teamId: number, raus: number, rein: number): string | null {
  const team = spiel.liga.teams[teamId] as Team;
  const vorher = team.kader.length;
  const nachher = vorher - raus + rein;
  const imSpiel = offseasonStatus(spiel) === 'keine';
  const min = imSpiel ? K.min : K.min - 8;
  const wer = teamId === spiel.userTeamId ? 'Dein Kader' : `Der Kader von ${teamName(team)}`;
  if (nachher > K.max && nachher > vorher) return `${wer} hätte danach ${nachher} Spieler (erlaubt sind höchstens ${K.max}). Nimm weniger Spieler auf oder gib mehr ab.`;
  if (nachher < min && nachher < vorher) return `${wer} hätte danach nur ${nachher} Spieler (mindestens ${min}). Hol einen Spieler mehr oder gib weniger ab.`;
  return null;
}

/** Summe der Gehälter der Spieler in der Liste. */
export function gehaltDerPosten(liga: Liga, posten: TradeAsset[]): number {
  return nurSpieler(posten).reduce((s, id) => s + ((liga.spieler[id] as Spieler).vertrag.gehalt ?? 0), 0);
}

/** Prüft einen Trade zwischen zwei Teams (ohne die Fenster-Regel): Besitz, Sperren, Gehaltsregel, Kadergrößen. */
export function pruefeSeiten(spiel: SpielDaten, a: Seite, b: Seite): string[] {
  const gruende = [...pruefePosten(spiel, a), ...pruefePosten(spiel, b)];
  if (a.gibt.length + b.gibt.length === 0) gruende.push('Wähle mindestens einen Posten aus.');
  if (gruende.length > 0) return gruende;
  const gehaltA = gehaltDerPosten(spiel.liga, a.gibt);
  const gehaltB = gehaltDerPosten(spiel.liga, b.gibt);
  for (const g of [
    pruefeGehaltsregel(spiel, a.team, gehaltA, gehaltB),
    pruefeGehaltsregel(spiel, b.team, gehaltB, gehaltA),
    pruefeKader(spiel, a.team, nurSpieler(a.gibt).length, nurSpieler(b.gibt).length),
    pruefeKader(spiel, b.team, nurSpieler(b.gibt).length, nurSpieler(a.gibt).length),
  ]) {
    if (g) gruende.push(g);
  }
  return gruende;
}

/** Regelprüfung eines Vorschlags des Spielers (inklusive Trade-Fenster). */
export function pruefeTrade(spiel: SpielDaten, v: TradeVorschlag): { ok: boolean; gruende: string[] } {
  const fenster = tradeFenster(spiel);
  if (!fenster.ok) return { ok: false, gruende: [fenster.grund as string] };
  if (v.partner === spiel.userTeamId || !spiel.liga.teams[v.partner]) return { ok: false, gruende: ['Wähle ein anderes Team.'] };
  const gruende = pruefeSeiten(spiel, { team: spiel.userTeamId, gibt: v.gibst }, { team: v.partner, gibt: v.bekommst });
  return { ok: gruende.length === 0, gruende };
}

// ---------- Ausführung ----------

function verschiebe(spiel: SpielDaten, posten: TradeAsset[], von: number, nach: number): void {
  const { liga } = spiel;
  const imSpiel = offseasonStatus(spiel) === 'keine';
  const vonTeam = liga.teams[von] as Team;
  const nachTeam = liga.teams[nach] as Team;
  for (const a of posten) {
    if (a.typ === 'spieler') {
      const s = liga.spieler[a.id] as Spieler;
      vonTeam.kader = vonTeam.kader.filter((id) => id !== s.id);
      nachTeam.kader.push(s.id);
      s.teamId = nach;
      s.moral = CONFIG.moral.start;
      s.getradet = { saison: spiel.saison, tag: imSpiel ? liga.tag : -1 };
    } else {
      const p = pickVon(liga, a) as DraftPick;
      p.besitzer = nach;
    }
  }
  sortiereKader(liga, von);
  sortiereKader(liga, nach);
}

/** Nach einem Trade: Eigene Rotation zurücksetzen, wenn ein Spieler daraus abgegeben wurde. */
function bereinigeRotation(spiel: SpielDaten, abgegeben: TradeAsset[]): void {
  const r = spiel.coaching.rotation;
  if (r.auto) return;
  const ids = nurSpieler(abgegeben);
  if (ids.some((id) => r.starter.includes(id) || String(id) in r.minuten)) {
    spiel.coaching.rotation = { auto: true, starter: [], minuten: {} };
    neueNachricht(spiel, 'info', 'Deine Rotation wurde nach dem Trade auf Automatik zurückgesetzt.', false);
  }
}

/**
 * Führt einen Trade aus (ohne Regel- oder Bewertungsprüfung; dafür sind pruefeSeiten und tradeai.ts da)
 * und trägt ihn in die Trade-Historie ein.
 */
export function fuehreTauschAus(spiel: SpielDaten, a: Seite, b: Seite): void {
  const { liga } = spiel;
  const text1 = a.gibt.map((x) => assetText(liga, x));
  const text2 = b.gibt.map((x) => assetText(liga, x));
  verschiebe(spiel, a.gibt, a.team, b.team);
  verschiebe(spiel, b.gibt, b.team, a.team);
  const eigen = a.team === spiel.userTeamId || b.team === spiel.userTeamId;
  spiel.transaktionen.push({ saison: spiel.saison, tag: liga.tag, team1: a.team, team2: b.team, gibt1: text1, gibt2: text2, eigen });
  if (spiel.transaktionen.length > T.logMax) spiel.transaktionen.splice(0, spiel.transaktionen.length - T.logMax);
  if (a.team === spiel.userTeamId) bereinigeRotation(spiel, a.gibt);
  if (b.team === spiel.userTeamId) bereinigeRotation(spiel, b.gibt);
}
