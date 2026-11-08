import { CONFIG } from './config';
import { gehaltFuerOvr, sortiereKader } from './league';
import { begrenze } from './player';
import { Rng, mischeSeed } from './rng';
import type { Liga, Spieler, SpielDaten } from './types';

/**
 * Gehälter, Obergrenze (weicher Cap), Luxussteuer, Restgehälter und Forderungen (Meilenstein 5b).
 * Alle Zahlen stehen in `CONFIG.finanzen` und `CONFIG.vertraege`; Cap, Steuergrenze, Minimum und Maximum steigen jährlich.
 */

const F = CONFIG.finanzen;
const V = CONFIG.vertraege;

const auf10k = (x: number) => Math.round(x / 10_000) * 10_000;

export interface FinanzWerte {
  /** Wie stark alles gegenüber Saison 1 gestiegen ist */
  faktor: number;
  cap: number;
  steuerGrenze: number;
  mindest: number;
  maximal: number;
}

/** Cap, Steuergrenze, Mindest- und Höchstgehalt einer Saison. */
export function finanzWerte(saison: number): FinanzWerte {
  const faktor = Math.pow(1 + F.jaehrlicherAnstieg, Math.max(0, saison - 1));
  return {
    faktor,
    cap: auf10k(F.salaryCap * faktor),
    steuerGrenze: auf10k(F.luxussteuerGrenze * faktor),
    mindest: auf10k(F.mindestGehalt * faktor),
    maximal: auf10k(F.maximalGehalt * faktor),
  };
}

/** Für welche Saison gelten Verträge und Cap gerade? Nach den Finals schon für die nächste. */
export function planSaison(spiel: SpielDaten): number {
  return spiel.liga.postseason?.phase === 'beendet' ? spiel.saison + 1 : spiel.saison;
}

/** Gehalt, das ein Spieler dieser OVR in der Saison "wert" ist. */
export function marktGehalt(ovr: number, saison: number): number {
  const w = finanzWerte(saison);
  return begrenze(auf10k(gehaltFuerOvr(ovr) * w.faktor), w.mindest, w.maximal);
}

/**
 * Gehaltsliste eines Teams: alle Spieler mit laufendem Vertrag plus die Restgehälter entlassener Spieler.
 * Spieler, deren Vertrag in der Offseason ausgelaufen ist (0 Jahre), zählen nicht mehr.
 */
export function gehaltsliste(liga: Liga, teamId: number): number {
  const team = liga.teams[teamId];
  if (!team) return 0;
  let summe = 0;
  for (const id of team.kader) {
    const s = liga.spieler[id] as Spieler;
    if (s.vertrag.jahre > 0) summe += s.vertrag.gehalt;
  }
  for (const r of team.restgehalt ?? []) summe += r.betrag;
  return summe;
}

/** Fällige Luxussteuer bei dieser Gehaltsliste. */
export function luxussteuer(liste: number, saison: number): number {
  const grenze = finanzWerte(saison).steuerGrenze;
  return liste > grenze ? Math.round((liste - grenze) * F.luxussteuerSatz) : 0;
}

export interface CapStatus extends FinanzWerte {
  saison: number;
  liste: number;
  /** Platz unter dem Cap (negativ = darüber) */
  platz: number;
  /** Dollar über der Steuergrenze (0 = darunter) */
  ueberSteuer: number;
  steuer: number;
  restgehalt: number;
}

export function capStatus(spiel: SpielDaten, teamId: number): CapStatus {
  const saison = planSaison(spiel);
  const w = finanzWerte(saison);
  const liste = gehaltsliste(spiel.liga, teamId);
  const rest = (spiel.liga.teams[teamId]?.restgehalt ?? []).reduce((s, r) => s + r.betrag, 0);
  return {
    ...w,
    saison,
    liste,
    platz: w.cap - liste,
    ueberSteuer: Math.max(0, liste - w.steuerGrenze),
    steuer: luxussteuer(liste, saison),
    restgehalt: rest,
  };
}

/** Gewünschte Vertragslaufzeit nach Alter (junge Spieler wollen lange Verträge, alte kurze). */
export function wunschJahre(alter: number): number {
  for (const [bis, jahre] of V.forderung.jahreNachAlter) if (alter <= bis) return Math.min(jahre, V.maxJahre);
  return 1;
}

/** Was ein Spieler verlangt (am ersten Tag): Marktwert, Geldgier und etwas Zufall. Gleiche Saison, gleicher Spieler: gleiche Zahl. */
export function forderung(spiel: SpielDaten, s: Spieler, saison: number): { gehalt: number; jahre: number } {
  const w = finanzWerte(saison);
  if (s.ovr < V.forderung.ovrMinimum) return { gehalt: w.mindest, jahre: 1 };
  const rng = new Rng(mischeSeed(spiel.liga.seed, saison, s.id, 0xf04d));
  const gier = (s.persoenlichkeit.geldgier - 50) / 50;
  const roh =
    marktGehalt(s.ovr, saison) *
    (1 + gier * V.forderung.geldgierEinfluss) *
    rng.range(1 - V.forderung.streuung, 1 + V.forderung.streuung);
  return { gehalt: begrenze(auf10k(roh), w.mindest, w.maximal), jahre: wunschJahre(s.alter) };
}

export interface Pruefung {
  ok: boolean;
  grund?: string;
}

/** Darf das Team den Spieler zu diesem Gehalt verpflichten? (Cap-Platz, Mindestvertrag oder eigene Rechte; Kader höchstens 15.) */
export function kannVerpflichten(spiel: SpielDaten, teamId: number, s: Spieler, gehalt: number, saison: number, kaderPruefen = true): Pruefung {
  const w = finanzWerte(saison);
  const team = spiel.liga.teams[teamId];
  if (!team) return { ok: false, grund: 'Unbekanntes Team.' };
  if (gehalt < w.mindest) return { ok: false, grund: `Das Mindestgehalt ist ${(w.mindest / 1e6).toFixed(1).replace('.', ',')} Mio. $.` };
  if (gehalt > w.maximal) return { ok: false, grund: `Das Höchstgehalt ist ${(w.maximal / 1e6).toFixed(1).replace('.', ',')} Mio. $.` };
  if (kaderPruefen && team.kader.length >= CONFIG.offseason.kader.max) return { ok: false, grund: `Der Kader ist voll (${CONFIG.offseason.kader.max} Spieler).` };
  const mitCapPlatz = gehaltsliste(spiel.liga, teamId) + gehalt <= w.cap;
  if (!mitCapPlatz && gehalt > w.mindest && s.rechte !== teamId) {
    return { ok: false, grund: 'Kein Cap-Platz: über der Obergrenze geht nur das Mindestgehalt (oder ein eigener Spieler).' };
  }
  return { ok: true };
}

/** Was kostet es, den Spieler zu entlassen? */
export function entlassKosten(s: Spieler): { betrag: number; jahre: number } {
  return s.vertrag.jahre > 0 ? { betrag: s.vertrag.gehalt, jahre: s.vertrag.jahre } : { betrag: 0, jahre: 0 };
}

/** Entlässt einen Spieler (Free Agent) und bucht sein Restgehalt auf das Team. Keine Regelprüfung. */
export function entlasseMitRestgehalt(liga: Liga, spielerId: number, moralNeu: number): void {
  const s = liga.spieler[spielerId];
  if (!s || s.teamId === null) throw new Error('Dieser Spieler hat kein Team.');
  const team = liga.teams[s.teamId];
  if (!team) return;
  const k = entlassKosten(s);
  team.kader = team.kader.filter((id) => id !== s.id);
  if (k.betrag > 0) (team.restgehalt ??= []).push({ spielerId: s.id, betrag: k.betrag, jahre: k.jahre });
  s.teamId = null;
  s.moral = moralNeu;
}

/** Unterschreibt einen Free Agent bei einem Team. Keine Regelprüfung. */
export function unterschreibe(liga: Liga, s: Spieler, teamId: number, gehalt: number, jahre: number, moral: number): void {
  const team = liga.teams[teamId];
  if (!team) return;
  s.teamId = teamId;
  s.vertrag = { gehalt, jahre };
  s.moral = moral;
  delete s.rechte;
  team.kader.push(s.id);
  sortiereKader(liga, teamId);
}

/** Wenn der Spieler entlassen wird: gleiche Regeln für Spieler und KI, nur die Mindestgröße unterscheidet sich. */
export function darfEntlassen(spiel: SpielDaten, teamId: number): Pruefung {
  const team = spiel.liga.teams[teamId];
  if (!team) return { ok: false, grund: 'Unbekanntes Team.' };
  const imSpiel = !spiel.liga.postseason || spiel.liga.postseason.phase !== 'beendet';
  const min = imSpiel ? CONFIG.offseason.kader.min : CONFIG.offseason.kader.min - 8;
  if (team.kader.length <= min) {
    return {
      ok: false,
      grund: imSpiel
        ? `Während der Saison brauchst du mindestens ${CONFIG.offseason.kader.min} Spieler. Verpflichte zuerst einen Ersatz.`
        : 'Dein Kader wäre zu klein.',
    };
  }
  return { ok: true };
}
