import type { Liga, Spieler } from './types';

/** Spieler ohne Team, die nicht aufgehört haben und nicht zur Draft-Klasse gehören (Free Agents). */
export function freieSpieler(liga: Liga): Spieler[] {
  const klasse = new Set(liga.draftKlasse);
  return liga.spieler.filter((s) => s.teamId === null && s.ruhestand === undefined && !klasse.has(s.id));
}

/** Wert eines Spielers zum Auswählen oder Entlassen (junge Spieler zählen mit Potenzial). */
export function haltWert(s: Spieler): number {
  return s.ovr + (s.alter <= 23 ? (s.pot - s.ovr) * 0.5 : 0);
}

/** Free Agents, beste zuerst. */
export function freieSpielerSortiert(liga: Liga): Spieler[] {
  return freieSpieler(liga).sort((a, b) => haltWert(b) - haltWert(a) || a.id - b.id);
}
