import { CONFIG } from './config';
import { kaderVon, staerkeRanking } from './league';
import { freieSpielerSortiert, haltWert } from './pool';
import { Rng, mischeSeed } from './rng';
import { teamName } from './teams';
import type { Liga, Offseason, Spieler, SpielDaten } from './types';
import { begrenze } from './player';
import {
  capStatus,
  entlasseMitRestgehalt,
  finanzWerte,
  forderung,
  gehaltsliste,
  kannVerpflichten,
  planSaison,
  unterschreibe,
} from './vertraege';

/**
 * Re-Signing, Free Agency und Kaderpflege der KI (Meilenstein 5b).
 *
 * Re-Signing: Jeder Spieler mit auslaufendem Vertrag nennt eine feste Forderung. Der Spieler (du) sagt Ja oder lässt ziehen;
 * manche wollen von sich aus den Markt testen. KI-Teams entscheiden selbst.
 *
 * Free Agency: 10 Tage. Gebote werden jeden Tag neu geprüft. Ein Spieler nimmt das beste Gebot an, das seine
 * (um Rolle, Siegchance, Markt und Loyalität gesenkte) Forderung erreicht. Die Forderung sinkt mit jedem Tag.
 */

const FA = CONFIG.freeAgency;
const V = CONFIG.vertraege;
const O = CONFIG.offseason;

const name = (s: Spieler) => `${s.vorname} ${s.nachname}`;
const auf10k = (x: number) => Math.round(x / 10_000) * 10_000;
export const mio = (x: number) => `${(x / 1_000_000).toFixed(1).replace('.', ',')} Mio. $`;

function offseasonOder(spiel: SpielDaten): Offseason {
  const o = spiel.liga.offseason;
  if (!o) throw new Error('Die Offseason hat noch nicht begonnen.');
  return o;
}

// ---------- Forderung und Entscheidung ----------

interface Ctx {
  saison: number;
  /** Vergangene Tage der Free Agency (bestimmt, wie weit die Forderungen gesunken sind) */
  tag: number;
  rang: Map<number, number>;
}

function neuerCtx(spiel: SpielDaten, tag: number): Ctx {
  return {
    saison: planSaison(spiel),
    tag,
    rang: new Map(staerkeRanking(spiel.liga).map((e) => [e.teamId, e.rang])),
  };
}

/** Wie viele Tage der Free Agency sind schon vergangen? Außerhalb der Free Agency: alle (die Forderungen sind am niedrigsten). */
function faTagVon(liga: Liga): number {
  const fa = liga.offseason?.fa;
  return fa && liga.offseason?.phase === 'freeagency' ? fa.tag : FA.tage;
}

/** Aktuelle Forderung eines Free Agents: sinkt mit jedem Tag bis zu einem Mindestanteil. */
function aktuelleForderung(spiel: SpielDaten, s: Spieler, ctx: Ctx): { gehalt: number; jahre: number } {
  const basis = forderung(spiel, s, ctx.saison);
  const w = finanzWerte(ctx.saison);
  if (basis.gehalt <= w.mindest) return basis;
  const anteil = Math.max(FA.forderungMinAnteil, 1 - FA.forderungSinktProTag * ctx.tag);
  return { gehalt: Math.max(w.mindest, auf10k(basis.gehalt * anteil)), jahre: basis.jahre };
}

/** Wie gut gefällt dem Spieler das Team abseits vom Geld? 0 bis 1. */
function komfort(spiel: SpielDaten, s: Spieler, teamId: number, ctx: Ctx): number {
  const { liga } = spiel;
  const team = liga.teams[teamId];
  if (!team) return 0.5;
  const mein = haltWert(s);
  const besser = team.kader.filter((id) => id !== s.id && haltWert(liga.spieler[id] as Spieler) > mein).length;
  const rolle = begrenze(1 - besser / 9, 0, 1);
  const sieg = 1 - ((ctx.rang.get(teamId) ?? 15) - 1) / 29;
  const markt = team.markt === 'gross' ? 1 : team.markt === 'mittel' ? 0.5 : 0;
  const wR = FA.gewichtRolle * (0.4 + s.persoenlichkeit.ego / 100);
  const wS = FA.gewichtSieg * (s.alter >= 30 ? 1.4 : 1);
  const wM = FA.gewichtMarkt;
  const wL = s.rechte === teamId ? FA.gewichtLoyal * (s.persoenlichkeit.loyalitaet / 100) * 2 : 0;
  return (wR * rolle + wS * sieg + wM * markt + wL) / (wR + wS + wM + wL);
}

export interface Preis {
  /** Normale Forderung dieses Tages */
  ask: { gehalt: number; jahre: number };
  /** Mindestens so viel muss dieses Team bieten (Rolle, Siegchance, Markt, Loyalität eingerechnet) */
  eff: number;
}

/** Was ein Spieler von diesem Team für diese Laufzeit mindestens verlangt. */
function preisFuer(spiel: SpielDaten, s: Spieler, teamId: number, jahre: number, ctx: Ctx): Preis {
  const w = finanzWerte(ctx.saison);
  const ask = aktuelleForderung(spiel, s, ctx);
  if (ask.gehalt <= w.mindest) return { ask, eff: w.mindest };
  const gier = (s.persoenlichkeit.geldgier - 50) / 50;
  const faktor = 1 + FA.komfortEinfluss * (0.5 - komfort(spiel, s, teamId, ctx)) * (1 - gier * 0.5);
  const jahreFaktor = 1 + 0.025 * Math.abs(jahre - ask.jahre);
  return { ask, eff: Math.max(w.mindest, ask.gehalt * faktor * jahreFaktor) };
}

/** Für die Oberfläche: Preis für dein Team (mit der Wunschlaufzeit des Spielers). */
export function preisFuerDich(spiel: SpielDaten, s: Spieler, jahre?: number): Preis {
  const ctx = neuerCtx(spiel, faTagVon(spiel.liga));
  const wunsch = aktuelleForderung(spiel, s, ctx).jahre;
  return preisFuer(spiel, s, spiel.userTeamId, jahre ?? wunsch, ctx);
}

/** Preise für viele Spieler auf einmal (Free-Agent-Liste). */
export function preiseFuerDich(spiel: SpielDaten, spieler: Spieler[]): Map<number, Preis> {
  const ctx = neuerCtx(spiel, faTagVon(spiel.liga));
  const m = new Map<number, Preis>();
  for (const s of spieler) {
    const wunsch = aktuelleForderung(spiel, s, ctx).jahre;
    m.set(s.id, preisFuer(spiel, s, spiel.userTeamId, wunsch, ctx));
  }
  return m;
}

/** Darf der Spieler jetzt verpflichtet werden (ohne Free-Agency-Phase)? Gibt einen Grund zurück, wenn nicht. */
export function sofortVerpflichtenGrund(spiel: SpielDaten): string | null {
  const o = spiel.liga.offseason;
  const nachFinals = spiel.liga.postseason?.phase === 'beendet';
  if (!nachFinals) return null;
  if (!o) return 'Die Offseason hat noch nicht begonnen.';
  if (o.phase === 'kader') return null;
  if (o.phase === 'freeagency') return 'Während der Free Agency gibst du Gebote ab.';
  return 'Free Agents kannst du erst ab der Free Agency verpflichten.';
}

// ---------- Kaderpflege ----------

/** Verpflichtet den besten günstigen freien Spieler (zum Mindestgehalt oder knapp darüber). */
export function verpflichteBestenFreien(spiel: SpielDaten, teamId: number): Spieler | null {
  const { liga } = spiel;
  const ctx = neuerCtx(spiel, FA.tage);
  const w = finanzWerte(ctx.saison);
  const pool = freieSpielerSortiert(liga);
  if (pool.length === 0) return null;
  const guenstig = pool.find((p) => aktuelleForderung(spiel, p, ctx).gehalt <= w.mindest * 1.6) ?? (pool[0] as Spieler);
  const gehalt = Math.min(aktuelleForderung(spiel, guenstig, ctx).gehalt, auf10k(w.mindest * 1.6));
  unterschreibe(liga, guenstig, teamId, Math.max(w.mindest, gehalt), 1, CONFIG.moral.start);
  return guenstig;
}

/** KI-Teams: auf höchstens 15 Spieler zurück (die Schwächsten werden entlassen), nur bei Bedarf auf 13 auffüllen. */
export function kiKaderTrimmen(spiel: SpielDaten): void {
  const { liga } = spiel;
  for (const t of liga.teams) {
    if (t.id === spiel.userTeamId) continue;
    while (t.kader.length > O.kader.max) {
      const schwaechster = kaderVon(liga, t.id).sort((a, b) => haltWert(a) - haltWert(b) || b.id - a.id)[0] as Spieler;
      entlasseMitRestgehalt(liga, schwaechster.id, CONFIG.moral.start);
    }
  }
}

export function kiKaderAuffuellen(spiel: SpielDaten): void {
  const { liga } = spiel;
  for (const t of liga.teams) {
    if (t.id === spiel.userTeamId) continue;
    while (t.kader.length < O.kader.min) {
      if (!verpflichteBestenFreien(spiel, t.id)) break;
    }
  }
}

// ---------- Re-Signing ----------

/** Will der Spieler bleiben? Moral und Loyalität entscheiden, dazwischen wird gewürfelt. */
function willBleiben(s: Spieler, rng: Rng): boolean {
  const R = V.resign;
  const gier = (s.persoenlichkeit.geldgier - 50) / 100;
  const treu = (s.persoenlichkeit.loyalitaet - 50) / 100;
  if (rng.chance(begrenze(R.marktChance + gier * R.marktGeldgier - treu * R.marktLoyal, 0.02, 0.6))) return false;
  const zufrieden = s.moral * R.moralGewicht + s.persoenlichkeit.loyalitaet * (1 - R.moralGewicht);
  if (zufrieden >= R.zufriedenheitSicher) return true;
  if (zufrieden < R.zufriedenheitMin) return false;
  return rng.chance((zufrieden - R.zufriedenheitMin) / (R.zufriedenheitSicher - R.zufriedenheitMin));
}

/**
 * Beginn des Re-Signings: Vertragsjahre zählen herunter (frisch Gedraftete ausgenommen).
 * Die KI entscheidet sofort, dein Team bekommt eine Liste mit Forderungen.
 */
export function starteResigning(spiel: SpielDaten): void {
  const { liga } = spiel;
  const o = offseasonOder(spiel);
  const saison = planSaison(spiel);
  const w = finanzWerte(saison);
  const rng = new Rng(mischeSeed(liga.seed, spiel.saison, 0x7e51));

  for (const t of liga.teams) {
    t.restgehalt = (t.restgehalt ?? []).map((r) => ({ ...r, jahre: r.jahre - 1 })).filter((r) => r.jahre > 0);
  }

  o.resign = [];
  o.vertraege = [];
  o.fa = null;

  for (const t of liga.teams) {
    const auslaufend: Spieler[] = [];
    for (const s of kaderVon(liga, t.id)) {
      if (s.draft?.saison === spiel.saison) continue; // frisch gedraftet: der Vertrag beginnt erst jetzt
      s.vertrag.jahre -= 1;
      if (s.vertrag.jahre <= 0) auslaufend.push(s);
    }

    if (t.id === spiel.userTeamId) {
      for (const s of auslaufend.sort((a, b) => haltWert(b) - haltWert(a) || a.id - b.id)) {
        const f = forderung(spiel, s, saison);
        o.resign.push({ spielerId: s.id, gehalt: f.gehalt, jahre: f.jahre, status: willBleiben(s, rng) ? 'offen' : 'markt' });
      }
      continue;
    }

    // KI-Team: die Besten zuerst, nicht über die Steuergrenze hinaus
    const rang = new Map(kaderVon(liga, t.id).sort((a, b) => haltWert(b) - haltWert(a) || a.id - b.id).map((s, i) => [s.id, i]));
    for (const s of auslaufend.sort((a, b) => haltWert(b) - haltWert(a) || a.id - b.id)) {
      const f = forderung(spiel, s, saison);
      const wertvoll = haltWert(s) >= V.resign.kiHaltWertMin || (rang.get(s.id) ?? 99) < V.resign.kiBesteImKader;
      const platz = gehaltsliste(liga, t.id) + f.gehalt <= w.steuerGrenze * V.resign.kiSteuerAnteil || f.gehalt <= w.mindest;
      if (wertvoll && platz && willBleiben(s, rng)) {
        s.vertrag = { gehalt: f.gehalt, jahre: f.jahre };
      } else {
        entlasseMitRestgehalt(liga, s.id, CONFIG.moral.start);
        s.rechte = t.id;
      }
    }
  }
}

function resignZeile(spiel: SpielDaten, spielerId: number) {
  const o = offseasonOder(spiel);
  if (o.phase !== 'resigning') throw new Error('Re-Signing ist gerade nicht möglich.');
  const z = o.resign.find((r) => r.spielerId === spielerId);
  if (!z) throw new Error('Dieser Spieler steht nicht auf deiner Liste.');
  return { o, z };
}

/** Du verlängerst zur genannten Forderung. Eigene Spieler dürfen über den Cap hinaus gehalten werden. */
export function resigneSpieler(spiel: SpielDaten, spielerId: number): void {
  const { o, z } = resignZeile(spiel, spielerId);
  if (z.status !== 'offen') throw new Error(z.status === 'markt' ? 'Dieser Spieler will den Markt testen.' : 'Darüber ist schon entschieden.');
  const s = spiel.liga.spieler[spielerId] as Spieler;
  const alt = s.vertrag.gehalt;
  s.vertrag = { gehalt: z.gehalt, jahre: z.jahre };
  z.status = 'verlaengert';
  o.vertraege.push({ spielerId, gehaltAlt: alt, gehaltNeu: z.gehalt, jahre: z.jahre });
}

export function lasseZiehen(spiel: SpielDaten, spielerId: number): void {
  const { z } = resignZeile(spiel, spielerId);
  if (z.status === 'verlaengert') throw new Error('Der Spieler ist schon verlängert.');
  z.status = 'gegangen';
}

/** Re-Signing beenden: alle nicht verlängerten Spieler werden Free Agents (du behältst die Rechte), die Free Agency beginnt. */
export function beendeResigning(spiel: SpielDaten): void {
  const { liga } = spiel;
  const o = offseasonOder(spiel);
  if (o.phase !== 'resigning') throw new Error('Das Re-Signing ist schon beendet.');
  for (const z of o.resign) {
    if (z.status === 'verlaengert') continue;
    const s = liga.spieler[z.spielerId] as Spieler;
    if (s.teamId === spiel.userTeamId) {
      entlasseMitRestgehalt(liga, s.id, CONFIG.moral.start);
      s.rechte = spiel.userTeamId;
    }
    if (z.status === 'offen') z.status = 'gegangen';
  }
  kiKaderTrimmen(spiel);
  o.fa = { tag: 0, tage: FA.tage, gebote: [], meldungen: [{ tag: 0, text: 'Die Free Agency beginnt.', eigene: false }] };
  o.phase = 'freeagency';
}

// ---------- Free Agency ----------

interface Bid {
  teamId: number;
  gehalt: number;
  jahre: number;
}

function faOder(spiel: SpielDaten) {
  const o = offseasonOder(spiel);
  if (o.phase !== 'freeagency' || !o.fa) throw new Error('Die Free Agency läuft gerade nicht.');
  return { o, fa: o.fa };
}

/** Dein Gebot. Es bleibt bestehen und wird jeden Tag neu geprüft, bis der Spieler zusagt oder woanders unterschreibt. */
export function gibGebot(spiel: SpielDaten, spielerId: number, gehalt: number, jahre: number): void {
  const { fa } = faOder(spiel);
  const s = spiel.liga.spieler[spielerId];
  if (!s || s.teamId !== null || s.ruhestand !== undefined) throw new Error('Dieser Spieler ist nicht frei.');
  if (jahre < 1 || jahre > V.maxJahre) throw new Error(`Die Laufzeit muss zwischen 1 und ${V.maxJahre} Jahren liegen.`);
  const saison = planSaison(spiel);
  // Der Kader darf beim Bieten noch voll sein: Du kannst vor der Unterschrift noch jemanden entlassen.
  const pruefung = kannVerpflichten(spiel, spiel.userTeamId, s, gehalt, saison, false);
  if (!pruefung.ok) throw new Error(pruefung.grund);
  const bisher = fa.gebote.findIndex((g) => g.spielerId === spielerId);
  if (bisher < 0 && fa.gebote.length >= FA.maxGebote) throw new Error(`Du kannst höchstens ${FA.maxGebote} Gebote gleichzeitig abgeben.`);
  const neu = { spielerId, gehalt, jahre };
  if (bisher >= 0) fa.gebote[bisher] = neu;
  else fa.gebote.push(neu);
}

export function ziehGebotZurueck(spiel: SpielDaten, spielerId: number): void {
  const { fa } = faOder(spiel);
  fa.gebote = fa.gebote.filter((g) => g.spielerId !== spielerId);
}

function meldung(fa: { meldungen: { tag: number; text: string; eigene: boolean }[] }, tag: number, text: string, eigene: boolean): void {
  fa.meldungen.unshift({ tag, text, eigene });
  if (fa.meldungen.length > FA.meldungenMax) fa.meldungen.length = FA.meldungenMax;
}

/** Ein Tag Free Agency: Gebote sammeln (deine und die der KI), Spieler entscheiden, Forderungen sinken. */
export function simuliereFaTag(spiel: SpielDaten): void {
  const { liga } = spiel;
  const { fa } = faOder(spiel);
  if (fa.tag >= fa.tage) throw new Error('Die Free Agency ist vorbei.');
  const rng = new Rng(mischeSeed(liga.seed, spiel.saison, fa.tag, 0xfa11));
  const ctx = neuerCtx(spiel, fa.tag);
  const w = finanzWerte(ctx.saison);
  const pool = freieSpielerSortiert(liga);
  const bids = new Map<number, Bid[]>();
  const add = (spielerId: number, b: Bid) => {
    const l = bids.get(spielerId);
    if (l) l.push(b);
    else bids.set(spielerId, [b]);
  };

  // Deine Gebote
  for (const g of fa.gebote) add(g.spielerId, { teamId: spiel.userTeamId, gehalt: g.gehalt, jahre: g.jahre });

  // KI-Gebote
  const teamIds = rng.shuffle(liga.teams.map((t) => t.id).filter((id) => id !== spiel.userTeamId));
  for (const tid of teamIds) {
    const team = liga.teams[tid];
    if (!team || team.kader.length >= O.kader.max) continue;
    const liste = gehaltsliste(liga, tid);
    const schwach = team.kader.length ? Math.min(...team.kader.map((id) => haltWert(liga.spieler[id] as Spieler))) : 0;
    let anzahl = 0;
    for (const p of pool.slice(0, FA.kiPruefeTop)) {
      if (anzahl >= FA.kiBietetProTag) break;
      const brauchtEr = team.kader.length < O.kader.min || haltWert(p) >= schwach + FA.kiVerbesserung;
      if (!brauchtEr) continue;
      const ask = aktuelleForderung(spiel, p, ctx);
      let gehalt = begrenze(auf10k(ask.gehalt * rng.range(FA.kiAufschlag.min, FA.kiAufschlag.max)), w.mindest, w.maximal);
      const platz = liste + gehalt <= w.cap && liste + gehalt <= w.steuerGrenze * FA.kiSteuerAnteil;
      if (!platz) {
        if (ask.gehalt <= w.mindest) gehalt = w.mindest;
        else continue;
      }
      add(p.id, { teamId: tid, gehalt, jahre: ask.jahre });
      anzahl++;
    }
  }

  // Entscheidung, die Besten zuerst
  const eigeneGebote = new Set(fa.gebote.map((g) => g.spielerId));
  for (const p of pool) {
    const list = bids.get(p.id);
    if (!list || p.teamId !== null) continue;
    let bester: { b: Bid; verhaeltnis: number } | null = null;
    let userGrund: string | null = null;
    for (const b of list) {
      const team = liga.teams[b.teamId];
      if (!team) continue;
      let grund: string | null = null;
      if (team.kader.length >= O.kader.max) grund = 'Dein Kader ist voll. Entlasse zuerst jemanden.';
      else {
        const pr = kannVerpflichten(spiel, b.teamId, p, b.gehalt, ctx.saison);
        if (!pr.ok) grund = pr.grund ?? 'Nicht möglich.';
      }
      const preis = preisFuer(spiel, p, b.teamId, b.jahre, ctx);
      if (!grund && b.gehalt < preis.eff) grund = `${name(p)} verlangt von dir aktuell mindestens ${mio(auf10k(preis.eff))}.`;
      if (grund) {
        if (b.teamId === spiel.userTeamId) userGrund = grund;
        continue;
      }
      const verhaeltnis = b.gehalt / preis.eff;
      if (!bester || verhaeltnis > bester.verhaeltnis || (verhaeltnis === bester.verhaeltnis && b.teamId < bester.b.teamId)) bester = { b, verhaeltnis };
    }
    const hatteGebot = eigeneGebote.has(p.id);
    if (bester) {
      const b = bester.b;
      const team = liga.teams[b.teamId];
      unterschreibe(liga, p, b.teamId, b.gehalt, b.jahre, CONFIG.moral.start);
      const meins = b.teamId === spiel.userTeamId;
      if (team && (meins || hatteGebot || p.ovr >= FA.meldungOvrMin)) {
        meldung(
          fa,
          fa.tag + 1,
          meins
            ? `${name(p)} unterschreibt bei dir: ${mio(b.gehalt)} für ${b.jahre} ${b.jahre === 1 ? 'Jahr' : 'Jahre'}.`
            : `${name(p)} (OVR ${p.ovr}) unterschreibt bei ${teamName(team)}: ${mio(b.gehalt)}, ${b.jahre} ${b.jahre === 1 ? 'Jahr' : 'Jahre'}.${hatteGebot ? ' Dein Gebot reichte nicht.' : ''}`,
          meins || hatteGebot,
        );
      }
      if (hatteGebot) fa.gebote = fa.gebote.filter((g) => g.spielerId !== p.id);
    } else if (hatteGebot && userGrund) {
      const kaderVoll = userGrund.startsWith('Dein Kader ist voll');
      const nurZuWenig = userGrund.includes('verlangt von dir');
      meldung(fa, fa.tag + 1, userGrund, true);
      // Ein zu niedriges Gebot bleibt stehen (die Forderung sinkt), alles andere wird gestrichen.
      if (!nurZuWenig && !kaderVoll) fa.gebote = fa.gebote.filter((g) => g.spielerId !== p.id);
    }
  }

  // Gebote für Spieler, die weg sind, fallen weg
  const frei = new Set(freieSpielerSortiert(liga).map((s) => s.id));
  fa.gebote = fa.gebote.filter((g) => frei.has(g.spielerId));
  fa.tag += 1;
}

export function simuliereFaRest(spiel: SpielDaten): void {
  const { fa } = faOder(spiel);
  while (fa.tag < fa.tage) simuliereFaTag(spiel);
}

/** Free Agency beenden: restliche Tage laufen, Rechte verfallen, KI-Teams füllen ihre Kader auf. */
export function beendeFreeAgency(spiel: SpielDaten): void {
  const { liga } = spiel;
  const o = offseasonOder(spiel);
  if (o.phase !== 'freeagency') throw new Error('Die Free Agency läuft gerade nicht.');
  simuliereFaRest(spiel);
  for (const s of liga.spieler) delete s.rechte;
  kiKaderTrimmen(spiel);
  kiKaderAuffuellen(spiel);
  o.phase = 'kader';
}

// ---------- Verpflichten und Entlassen (Saison und Kader-Phase) ----------

/** Außerhalb der Free Agency: Free Agents sofort verpflichten (während der Saison oder in der Kader-Phase). */
export function verpflichteSofort(spiel: SpielDaten, spielerId: number, gehalt: number, jahre: number): void {
  const { liga } = spiel;
  const o = liga.offseason;
  const nachFinals = liga.postseason?.phase === 'beendet';
  if (nachFinals && o?.phase !== 'kader') throw new Error('Gerade läuft die Offseason. Free Agents kannst du in der Free-Agency-Phase oder danach verpflichten.');
  const s = liga.spieler[spielerId];
  if (!s || s.teamId !== null || s.ruhestand !== undefined) throw new Error('Dieser Spieler ist nicht frei.');
  if (jahre < 1 || jahre > V.maxJahre) throw new Error(`Die Laufzeit muss zwischen 1 und ${V.maxJahre} Jahren liegen.`);
  const ctx = neuerCtx(spiel, FA.tage);
  const pr = kannVerpflichten(spiel, spiel.userTeamId, s, gehalt, ctx.saison);
  if (!pr.ok) throw new Error(pr.grund);
  const preis = preisFuer(spiel, s, spiel.userTeamId, jahre, ctx);
  if (gehalt < preis.eff) throw new Error(`${name(s)} verlangt von dir mindestens ${mio(auf10k(preis.eff))}.`);
  unterschreibe(liga, s, spiel.userTeamId, gehalt, jahre, CONFIG.moral.start);
}

/** Für Anzeigen: Cap-Status deines Teams (kurz). */
export function meinCap(spiel: SpielDaten) {
  return capStatus(spiel, spiel.userTeamId);
}
