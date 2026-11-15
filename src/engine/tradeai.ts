import { CONFIG } from './config';
import { teamStaerke } from './league';
import { Rng, mischeSeed } from './rng';
import { teamName } from './teams';
import {
  assetGleich,
  assetText,
  fuehreTauschAus,
  gehaltDerPosten,
  nurSpieler,
  pickAsset,
  pickVon,
  pruefeSeiten,
  pruefeTrade,
  tauschbarePicks,
  tauschbareSpieler,
  tradeFenster,
  type Seite,
} from './trades';
import type { DraftPick, Spieler, SpielDaten, Team, TradeAngebot, TradeAsset, TradeVorschlag } from './types';
import { finanzWerte, gehaltsliste, marktGehalt, planSaison } from './vertraege';
import { neueNachricht } from './zustand';
import { deadlineTag } from './season';

/**
 * Wie die KI Trades bewertet (Meilenstein 6a): Wert aus Leistung, Alter, Potenzial, Vertrag und Teamsituation,
 * Antworten für den Spieler, Angebote der KI und Trades zwischen KI-Teams.
 */

const T = CONFIG.trades;

export type Situation = 'contender' | 'mittel' | 'rebuild';

interface Kontext {
  /** Rang der Teamstärke je Team (1 = stärkstes) */
  rang: number[];
  /** Saison, für die Gehälter und Cap gelten */
  saison: number;
}

function kontext(spiel: SpielDaten): Kontext {
  const { liga } = spiel;
  const reihe = liga.teams.map((t) => ({ id: t.id, st: teamStaerke(liga, t.id) })).sort((a, b) => b.st - a.st || a.id - b.id);
  const rang: number[] = [];
  reihe.forEach((e, i) => (rang[e.id] = i + 1));
  return { rang, saison: planSaison(spiel) };
}

export function situation(ctx: Kontext, teamId: number): Situation {
  const r = ctx.rang[teamId] ?? 15;
  if (r <= T.contenderRang) return 'contender';
  if (r >= T.rebuildRang) return 'rebuild';
  return 'mittel';
}

function potAnteil(alter: number): number {
  for (const [bis, anteil] of T.potAnteilNachAlter) if (alter <= bis) return anteil;
  return 0;
}

const FAKTOR = {
  contender: { pot: T.contenderPotFaktor, abbau: T.contenderAbbauFaktor, pick: T.contenderPickFaktor },
  mittel: { pot: 1, abbau: 1, pick: 1 },
  rebuild: { pot: T.rebuildPotFaktor, abbau: T.rebuildAbbauFaktor, pick: T.rebuildPickFaktor },
} as const;

const punkte = (eff: number) => Math.pow(2, (eff - T.ovrBasis) / T.ovrProVerdopplung);

/** Wert eines Spielers (aus Sicht eines Teams mit dieser Situation): Wert über Ersatzniveau, angepasst an Alter, Potenzial und Vertrag. */
export function spielerWert(ctx: Kontext, s: Spieler, sicht: Situation): number {
  const f = FAKTOR[sicht];
  let eff = s.ovr + Math.max(0, s.pot - s.ovr) * potAnteil(s.alter) * f.pot;
  if (s.alter >= T.abbauAb) eff -= (s.alter - T.abbauAb + 1) * T.abbauProJahr * f.abbau;
  const roh = punkte(Math.max(20, eff)) - punkte(T.ersatzOvr) * 0.9;
  const markt = marktGehalt(Math.round(Math.max(s.ovr, 40)), ctx.saison);
  const r = Math.max(-1, Math.min(0.6, (markt - s.vertrag.gehalt) / markt));
  const vertrag = Math.max(T.vertragMin, Math.min(T.vertragMax, 1 + (r * T.vertragEinfluss * Math.min(s.vertrag.jahre, 3)) / 2));
  return Math.max(0.1, roh * vertrag);
}

/** Wert eines Draft-Picks aus Sicht eines Teams. Die Position ergibt sich aus der erwarteten Stärke des Ursprungsteams. */
export function pickWert(ctx: Kontext, spiel: SpielDaten, p: DraftPick, sicht: Situation): number {
  const f = FAKTOR[sicht];
  const jahre = Math.max(0, p.saison - spiel.saison);
  const zukunft = Math.max(0.3, 1 - T.pickZukunftAbzug * jahre);
  if (p.runde === 2) return T.pick2Wert * zukunft * f.pick;
  let nr: number;
  if (p.nr !== null) nr = p.nr;
  else {
    const erwartet = 31 - (ctx.rang[p.ursprung] ?? 15);
    const naehe = Math.min(1, T.pickZukunftMitte * jahre);
    nr = 15.5 + (erwartet - 15.5) * (1 - naehe);
  }
  const wert = T.pickSockel + (T.pickStart - T.pickSockel) * Math.exp(-T.pickAbfall * (Math.max(1, nr) - 1));
  return wert * zukunft * f.pick;
}

function assetWert(ctx: Kontext, spiel: SpielDaten, a: TradeAsset, sicht: Situation): { wert: number; spieler: boolean } {
  if (a.typ === 'spieler') return { wert: spielerWert(ctx, spiel.liga.spieler[a.id] as Spieler, sicht), spieler: true };
  const p = pickVon(spiel.liga, a);
  return { wert: p ? pickWert(ctx, spiel, p, sicht) : 0, spieler: false };
}

/** Wert eines Pakets, das ein Team erhält: der beste Spieler zählt voll, weitere weniger (Kaderplätze sind knapp); Picks voll. */
function paketWert(ctx: Kontext, spiel: SpielDaten, posten: TradeAsset[], sicht: Situation): number {
  const werte = posten.map((a) => assetWert(ctx, spiel, a, sicht));
  const spieler = werte.filter((w) => w.spieler).map((w) => w.wert).sort((a, b) => b - a);
  const picks = werte.filter((w) => !w.spieler).reduce((s, w) => s + w.wert, 0);
  const g = T.paketGewichte;
  return spieler.reduce((s, w, i) => s + w * (g[Math.min(i, g.length - 1)] as number), 0) + picks;
}

/** Wert dessen, was ein Team abgibt (volle Gewichte). */
function abgabeWert(ctx: Kontext, spiel: SpielDaten, posten: TradeAsset[], sicht: Situation): number {
  return posten.reduce((s, a) => s + assetWert(ctx, spiel, a, sicht).wert, 0);
}

/** Würde das KI-Team durch den Trade in die Luxussteuer rutschen (und dabei mehr Gehalt aufnehmen)? */
function steuerProblem(spiel: SpielDaten, ctx: Kontext, teamId: number, raus: TradeAsset[], rein: TradeAsset[]): boolean {
  const w = finanzWerte(ctx.saison);
  const aus = gehaltDerPosten(spiel.liga, raus);
  const ein = gehaltDerPosten(spiel.liga, rein);
  const nach = gehaltsliste(spiel.liga, teamId) - aus + ein;
  return ein > aus && nach > w.steuerGrenze * T.kiSteuerAnteil;
}

// ---------- Antwort für den Spieler ----------

export type TradeStatus = 'ungueltig' | 'abgelehnt' | 'zuWenig' | 'fast' | 'akzeptiert';

export interface TradeAntwort {
  status: TradeStatus;
  /** Warum der Trade nicht geht (bei 'ungueltig' und 'abgelehnt') */
  gruende: string[];
  /** Bei 'fast': was ungefähr noch fehlt */
  hinweis?: string;
}

/** Bewertet einen Vorschlag des Spielers. Verändert nichts. */
export function bewerteTrade(spiel: SpielDaten, v: TradeVorschlag): TradeAntwort {
  const p = pruefeTrade(spiel, v);
  if (!p.ok) return { status: 'ungueltig', gruende: p.gruende };
  const ctx = kontext(spiel);
  const sicht = situation(ctx, v.partner);
  if (steuerProblem(spiel, ctx, v.partner, v.bekommst, v.gibst)) {
    return { status: 'abgelehnt', gruende: [`${teamName(spiel.liga.teams[v.partner] as Team)} will nicht noch mehr Gehalt aufnehmen (Luxussteuer).`] };
  }
  const ein = paketWert(ctx, spiel, v.gibst, sicht);
  const aus = abgabeWert(ctx, spiel, v.bekommst, sicht);
  const verhaeltnis = aus <= 0 ? Infinity : ein / aus;
  if (verhaeltnis >= T.akzeptiertAb) return { status: 'akzeptiert', gruende: [] };
  if (verhaeltnis < T.fastAb) return { status: 'zuWenig', gruende: [] };
  return { status: 'fast', gruende: [], hinweis: hinweisFuer(spiel, ctx, v, sicht, aus * T.akzeptiertAb - ein) };
}

/** Was könnte der Spieler noch dazulegen? Das kleinste passende Angebot aus seinem Kader und seinen Picks. */
function hinweisFuer(spiel: SpielDaten, ctx: Kontext, v: TradeVorschlag, sicht: Situation, fehlt: number): string {
  const kandidaten: { a: TradeAsset; zusatz: number }[] = [];
  const nSpieler = nurSpieler(v.gibst).length;
  const g = T.paketGewichte[Math.min(nSpieler, T.paketGewichte.length - 1)] as number;
  for (const s of tauschbareSpieler(spiel, spiel.userTeamId)) {
    const a: TradeAsset = { typ: 'spieler', id: s.id };
    if (v.gibst.some((x) => assetGleich(x, a))) continue;
    kandidaten.push({ a, zusatz: spielerWert(ctx, s, sicht) * g });
  }
  for (const p of tauschbarePicks(spiel, spiel.userTeamId)) {
    const a = pickAsset(p);
    if (v.gibst.some((x) => assetGleich(x, a))) continue;
    kandidaten.push({ a, zusatz: pickWert(ctx, spiel, p, sicht) });
  }
  kandidaten.sort((x, y) => x.zusatz - y.zusatz);
  for (const k of kandidaten) {
    if (k.zusatz < fehlt) continue;
    if (!pruefeTrade(spiel, { ...v, gibst: [...v.gibst, k.a] }).ok) continue;
    return `Es fehlt noch etwas. Zum Beispiel würde ${assetText(spiel.liga, k.a)} reichen.`;
  }
  return 'Es fehlt noch etwas, mehr als ein einzelner Posten aus deinem Kader. Versuche ein besseres Angebot oder verlange weniger.';
}

/** Führt einen Trade des Spielers aus, wenn die Regeln stimmen und die KI akzeptiert. */
export function fuehreTradeAus(spiel: SpielDaten, v: TradeVorschlag): void {
  const antwort = bewerteTrade(spiel, v);
  if (antwort.status !== 'akzeptiert') throw new Error(antwort.gruende[0] ?? 'Das Team lehnt diesen Trade ab.');
  fuehreTauschAus(spiel, { team: spiel.userTeamId, gibt: v.gibst }, { team: v.partner, gibt: v.bekommst });
  // Offene Angebote, die einen der Beteiligten betreffen, sind damit hinfällig.
  bereinigeAngebote(spiel);
  neueNachricht(spiel, 'trade', `Trade mit ${teamName(spiel.liga.teams[v.partner] as Team)} abgeschlossen.`, false);
}

// ---------- Angebote der KI ----------

function posteingangText(spiel: SpielDaten, von: number, gibst: TradeAsset[], bekommst: TradeAsset[]): string {
  const liste = (l: TradeAsset[]) => l.map((a) => assetText(spiel.liga, a)).join(', ');
  return `${teamName(spiel.liga.teams[von] as Team)} bietet dir ${liste(bekommst)} für ${liste(gibst)}. Siehe Büro, Trades.`;
}

/** Entfernt Angebote, die nicht mehr gelten (abgelaufen, Spieler weg, Regeln verletzt, Deadline vorbei). */
export function bereinigeAngebote(spiel: SpielDaten): void {
  const fenster = tradeFenster(spiel).ok;
  spiel.tradeAngebote = spiel.tradeAngebote.filter((o) => {
    if (!fenster || spiel.liga.tag >= o.bisTag || o.saison !== spiel.saison) return false;
    return pruefeSeiten(spiel, { team: spiel.userTeamId, gibt: o.gibst }, { team: o.von, gibt: o.bekommst }).length === 0;
  });
}

export function nimmAngebotAn(spiel: SpielDaten, id: number): void {
  bereinigeAngebote(spiel);
  const o = spiel.tradeAngebote.find((x) => x.id === id);
  if (!o) throw new Error('Dieses Angebot gilt nicht mehr.');
  const gruende = pruefeSeiten(spiel, { team: spiel.userTeamId, gibt: o.gibst }, { team: o.von, gibt: o.bekommst });
  if (gruende.length > 0) throw new Error(gruende[0]);
  fuehreTauschAus(spiel, { team: spiel.userTeamId, gibt: o.gibst }, { team: o.von, gibt: o.bekommst });
  spiel.tradeAngebote = spiel.tradeAngebote.filter((x) => x.id !== id);
  bereinigeAngebote(spiel);
  neueNachricht(spiel, 'trade', `Trade mit ${teamName(spiel.liga.teams[o.von] as Team)} abgeschlossen.`, false);
}

export function lehneAngebotAb(spiel: SpielDaten, id: number): void {
  spiel.tradeAngebote = spiel.tradeAngebote.filter((x) => x.id !== id);
}

function mischen<A>(rng: Rng, liste: A[]): A[] {
  const l = [...liste];
  for (let i = l.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [l[i], l[j]] = [l[j] as A, l[i] as A];
  }
  return l;
}

/** Wählt aus den Posten eines Teams ein Paket, dessen Wert (aus Sicht `sicht`) etwa `ziel` beträgt. Picks und schwächere Spieler zuerst. */
function stelleZusammen(
  rng: Rng,
  spiel: SpielDaten,
  ctx: Kontext,
  teamId: number,
  ziel: number,
  sicht: Situation,
  ausser: Set<number>,
): TradeAsset[] {
  const spieler = tauschbareSpieler(spiel, teamId)
    .filter((s) => !ausser.has(s.id))
    .map((s) => ({ a: { typ: 'spieler', id: s.id } as TradeAsset, w: spielerWert(ctx, s, sicht) }));
  const picks = tauschbarePicks(spiel, teamId).map((p) => ({ a: pickAsset(p), w: pickWert(ctx, spiel, p, sicht) }));
  const kandidaten = mischen(rng, [...spieler, ...picks]).filter((k) => k.w <= ziel * 1.02);
  const paket: TradeAsset[] = [];
  let summe = 0;
  for (const k of kandidaten) {
    if (summe + k.w > ziel * 1.02) continue;
    paket.push(k.a);
    summe += k.w;
    if (paket.length >= 3 || summe >= ziel * 0.85) break;
  }
  return summe >= ziel * 0.6 ? paket : [];
}

/** Versucht, dem Spieler ein Angebot zu machen. Liefert es oder null. */
function versucheAngebot(spiel: SpielDaten, ctx: Kontext, rng: Rng): TradeAngebot | null {
  const { liga } = spiel;
  const kis = liga.teams.filter((t) => t.id !== spiel.userTeamId);
  const ki = rng.pick(kis);
  const sicht = situation(ctx, ki.id);
  // Wunschspieler: einer der besten Tauschbaren des Spielers (aus Sicht der KI)
  const meine = tauschbareSpieler(spiel, spiel.userTeamId)
    .map((s) => ({ s, w: spielerWert(ctx, s, sicht) }))
    .sort((a, b) => b.w - a.w)
    .slice(0, 5);
  if (meine.length === 0) return null;
  const wahl = meine[rng.gewichtet(meine.map((m) => m.w))] as { s: Spieler; w: number };
  if (wahl.s.ovr < 52) return null;
  const gibst: TradeAsset[] = [{ typ: 'spieler', id: wahl.s.id }];
  // Die KI bietet kein Team-Gerüst: ihre zwei wertvollsten Spieler bleiben.
  const besten = tauschbareSpieler(spiel, ki.id)
    .sort((a, b) => spielerWert(ctx, b, sicht) - spielerWert(ctx, a, sicht))
    .slice(0, 2)
    .map((s) => s.id);
  const [lo, hi] = T.angebotAnteil;
  const ziel = paketWert(ctx, spiel, gibst, sicht) * rng.range(lo, hi);
  const bekommst = stelleZusammen(rng, spiel, ctx, ki.id, ziel, sicht, new Set(besten));
  if (bekommst.length === 0) return null;
  if (pruefeSeiten(spiel, { team: spiel.userTeamId, gibt: gibst }, { team: ki.id, gibt: bekommst }).length > 0) return null;
  if (steuerProblem(spiel, ctx, ki.id, bekommst, gibst)) return null;
  const ein = paketWert(ctx, spiel, gibst, sicht);
  const aus = abgabeWert(ctx, spiel, bekommst, sicht);
  if (aus <= 0 || ein / aus < T.akzeptiertAb) return null;
  const id = spiel.tradeAngebote.reduce((m, o) => Math.max(m, o.id), 0) + 1;
  return { id, von: ki.id, gibst, bekommst, saison: spiel.saison, tag: liga.tag, bisTag: Math.min(liga.tag + T.angebotTage, deadlineTag(liga)) };
}

// ---------- Trades zwischen KI-Teams ----------

function versucheKiTrade(spiel: SpielDaten, ctx: Kontext, rng: Rng): boolean {
  const { liga } = spiel;
  const kis = liga.teams.filter((t) => t.id !== spiel.userTeamId);
  const kaeufer = rng.pick(kis.filter((t) => (ctx.rang[t.id] ?? 15) <= 16));
  const verkaeufer = rng.pick(kis.filter((t) => t.id !== kaeufer.id && (ctx.rang[t.id] ?? 15) > 10));
  const sA = situation(ctx, kaeufer.id);
  const sB = situation(ctx, verkaeufer.id);
  // Ziel: ein Spieler, den der Käufer deutlich höher bewertet als der Verkäufer (zum Beispiel ein Routinier bei einem Rebuild-Team)
  const ziele = tauschbareSpieler(spiel, verkaeufer.id)
    .map((s) => ({ s, w: spielerWert(ctx, s, sA), wB: spielerWert(ctx, s, sB) }))
    .filter((z) => z.s.ovr >= 54 && z.w >= z.wB * 1.05)
    .sort((a, b) => b.w - a.w)
    .slice(0, 4);
  if (ziele.length === 0) return false;
  const ziel = ziele[rng.gewichtet(ziele.map((z) => z.w))] as { s: Spieler; w: number };
  const gibtB: TradeAsset[] = [{ typ: 'spieler', id: ziel.s.id }];
  const braucht = abgabeWert(ctx, spiel, gibtB, sB) * T.akzeptiertAb;
  // Der Käufer gibt einen Spieler (aber nicht seine zwei besten) und legt bei Bedarf Picks dazu.
  const eigene = tauschbareSpieler(spiel, kaeufer.id)
    .sort((a, b) => b.ovr - a.ovr)
    .slice(2)
    .map((s) => ({ s, rel: spielerWert(ctx, s, sB) / spielerWert(ctx, s, sA) }))
    .sort((a, b) => b.rel - a.rel)
    .slice(0, 8)
    .map((e) => e.s);
  const picks = tauschbarePicks(spiel, kaeufer.id)
    .map((p) => ({ a: pickAsset(p), w: pickWert(ctx, spiel, p, sB) }))
    .sort((a, b) => a.w - b.w);
  for (const gegen of eigene) {
    const gibtA: TradeAsset[] = [{ typ: 'spieler', id: gegen.id }];
    let hat = paketWert(ctx, spiel, gibtA, sB);
    if (hat < braucht) {
      const luecke = braucht - hat;
      const eins = picks.find((p) => p.w >= luecke);
      if (eins) {
        gibtA.push(eins.a);
        hat += eins.w;
      } else {
        const zwei = [...picks].reverse().slice(0, 2);
        for (const p of zwei) {
          gibtA.push(p.a);
          hat += p.w;
        }
      }
    }
    if (hat < braucht) continue;
    if (paketWert(ctx, spiel, gibtB, sA) < abgabeWert(ctx, spiel, gibtA, sA) * T.akzeptiertAb) continue;
    if (steuerProblem(spiel, ctx, kaeufer.id, gibtA, gibtB) || steuerProblem(spiel, ctx, verkaeufer.id, gibtB, gibtA)) continue;
    const seiteA: Seite = { team: kaeufer.id, gibt: gibtA };
    const seiteB: Seite = { team: verkaeufer.id, gibt: gibtB };
    if (pruefeSeiten(spiel, seiteA, seiteB).length > 0) continue;
    fuehreTauschAus(spiel, seiteA, seiteB);
    return true;
  }
  return false;
}

// ---------- Täglicher Takt ----------

/**
 * Wird nach jedem Spieltag der Hauptrunde aufgerufen: KI-Teams handeln selten untereinander und machen dem Spieler
 * gelegentlich ein Angebot (wichtige Meldung, hält die Simulation an). Nach der Deadline passiert nichts mehr.
 */
export function tickTrades(spiel: SpielDaten): void {
  const { liga } = spiel;
  if (spiel.tradeAngebote.length > 0) bereinigeAngebote(spiel);
  const rng = new Rng(mischeSeed(liga.seed, spiel.saison, liga.tag, 0x7ade));
  const kiTrade = rng.chance(T.kiTradeProTag);
  const angebot = spiel.tradeAngebote.length < T.angeboteMax && rng.chance(T.angebotProTag);
  if (!kiTrade && !angebot) return;
  if (!tradeFenster(spiel).ok) return;
  const ctx = kontext(spiel);
  if (kiTrade) {
    for (let i = 0; i < 8; i++) if (versucheKiTrade(spiel, ctx, rng)) break;
  }
  if (angebot) {
    for (let i = 0; i < 6; i++) {
      const o = versucheAngebot(spiel, ctx, rng);
      if (!o) continue;
      spiel.tradeAngebote.push(o);
      neueNachricht(spiel, 'trade', posteingangText(spiel, o.von, o.gibst, o.bekommst), true);
      break;
    }
  }
}

/** Für die Anzeige: Rang und Situation (Contender, Mittelfeld, Rebuild) jedes Teams, nach Team-ID. */
export function teamSituationen(spiel: SpielDaten): { rang: number; situation: Situation }[] {
  const ctx = kontext(spiel);
  return spiel.liga.teams.map((t) => ({ rang: ctx.rang[t.id] ?? 15, situation: situation(ctx, t.id) }));
}
