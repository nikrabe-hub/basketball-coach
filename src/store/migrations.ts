import { CONFIG } from '../engine/config';
import { sichereDraftDaten } from '../engine/draft';
import { sichereSaisonZiele } from '../engine/karriere';
import { ergaenzeStartPool, generiereLiga } from '../engine/league';
import { erzeugePostseason } from '../engine/postseason';
import { hauptrundeVorbei } from '../engine/season';
import { leererStand } from '../engine/stats';
import { standardCoaching, type Coach, type SpielDaten, type Spieler } from '../engine/types';
import type { SaveRecord } from './types';

/**
 * Migrationen für alte Spielstände.
 *
 * Wenn sich das Format eines Spielstands ändert:
 *  1. CONFIG.saveVersion in engine/config.ts um 1 erhöhen,
 *  2. hier unter dem ALTEN Versionsstand eine Funktion eintragen, die den
 *     Spielstand auf die nächste Version hebt.
 * Beispiel (später): 1: (rec) => ({ ...rec, version: 2, daten: { ...rec.daten, neuesFeld: 0 } })
 */
type Migration = (record: SaveRecord) => SaveRecord;

export const MIGRATIONEN: Record<number, Migration> = {
  /**
   * Format 1 -> 2 (Meilenstein 2): Spielstände bekommen eine Liga und ein Team.
   * Alte Test-Spielstände aus Meilenstein 1 hatten nur Coach, Seed und Saison:
   * Die Liga wird aus dem gespeicherten Seed erzeugt, der Coach übernimmt Team 0.
   */
  1: (record) => {
    const alt = record.daten as unknown as { coach: Coach; seed: number; saison: number };
    const liga = generiereLiga(alt.seed, CONFIG.saison.spieleOptionen[0]);
    return {
      ...record,
      version: 2,
      daten: {
        coach: alt.coach,
        seed: alt.seed,
        saison: alt.saison,
        liga,
        userTeamId: 0,
        einstellungen: { pbp: true },
      } as unknown as SpielDaten,
    };
  },

  /**
   * Format 2 -> 3 (Meilenstein 3): Ergebnisse, Tabellen/Statistiken und Einstellungen.
   * Alte Ligen haben noch kein Spiel gespielt (es gab keine Simulation): leere Tabellen.
   */
  2: (record) => {
    const alt = record.daten as unknown as SpielDaten;
    const liga = alt.liga;
    return {
      ...record,
      version: 3,
      daten: {
        ...alt,
        liga: {
          ...liga,
          tag: 0,
          ergebnisse: [],
          stand: leererStand(liga.teams.length),
        },
        einstellungen: { pbp: true },
      },
    };
  },

  /**
   * Format 3 -> 4 (Meilenstein 4): Moral und Verletzungen der Spieler, Rotation/Taktik des
   * eigenen Teams (automatisch, Standard-Taktik) und der Posteingang.
   */
  3: (record) => {
    const alt = record.daten as unknown as SpielDaten;
    const spieler = alt.liga.spieler.map(
      (s): Spieler => ({ ...s, moral: s.moral ?? CONFIG.moral.start, verletzung: s.verletzung ?? null }),
    );
    return {
      ...record,
      version: 4,
      daten: {
        ...alt,
        liga: { ...alt.liga, spieler },
        coaching: alt.coaching ?? standardCoaching(),
        posteingang: alt.posteingang ?? [],
      },
    };
  },

  /**
   * Format 4 -> 5 (Meilenstein 4b): Rookie-Kennzeichen, Besitzer-Ziele, Ruf, Jobsicherheit, Historie.
   * War die Hauptrunde schon gespielt, entstehen Play-In und Playoffs aus der Abschlusstabelle.
   */
  4: (record) => {
    const alt = record.daten as unknown as SpielDaten;
    const spieler = alt.liga.spieler.map(
      (s): Spieler => ({ ...s, neuling: s.neuling ?? s.alter <= CONFIG.generator.rookieAlterBis }),
    );
    const daten: SpielDaten = {
      ...alt,
      liga: { ...alt.liga, spieler },
      karriere: alt.karriere ?? { ruf: 50, jobsicherheit: 60, ziele: [] },
      historie: alt.historie ?? [],
    };
    sichereSaisonZiele(daten);
    if (hauptrundeVorbei(daten.liga) && !daten.liga.postseason) erzeugePostseason(daten);
    return { ...record, version: 5, daten };
  },

  /**
   * Format 5 -> 6 (Meilenstein 5a): Draft-Picks, Draft-Klasse, Scouting.
   * Spielstände mitten in der Saison oder nach den Finals lassen sich normal weiterspielen.
   */
  5: (record) => {
    const daten = record.daten as SpielDaten;
    daten.liga.picks ??= [];
    daten.liga.draftKlasse ??= [];
    daten.liga.drafts ??= [];
    daten.scouting ??= { punkte: CONFIG.offseason.scouting.punkteProSaison, stufen: {} };
    sichereDraftDaten(daten);
    return { ...record, version: 6, daten };
  },

  /**
   * Format 6 -> 7 (Meilenstein 5b): Restgehälter pro Team, Re-Signing und Free Agency in der Offseason.
   * Ein Spielstand mitten in der Offseason (Kader-Phase aus 5a) bleibt in dieser Phase.
   */
  6: (record) => {
    const daten = structuredClone(record.daten) as SpielDaten;
    for (const t of daten.liga.teams) t.restgehalt = t.restgehalt ?? [];
    if (daten.liga.offseason) {
      daten.liga.offseason.resign = daten.liga.offseason.resign ?? [];
      daten.liga.offseason.fa = daten.liga.offseason.fa ?? null;
    }
    return { ...record, version: 7, daten };
  },

  /**
   * Format 7 -> 8 (Meilenstein 6a): Trades. Es gibt noch keine Angebote und keine Trade-Historie.
   */
  7: (record) => {
    const daten = structuredClone(record.daten) as SpielDaten;
    daten.tradeAngebote = daten.tradeAngebote ?? [];
    daten.transaktionen = daten.transaktionen ?? [];
    return { ...record, version: 8, daten };
  },

  /**
   * Format 8 -> 9: Spielstände ohne freie Spieler bekommen den Start-Pool nachträglich,
   * damit es auch in der laufenden ersten Saison Free Agents gibt.
   */
  8: (record) => {
    const daten = structuredClone(record.daten) as SpielDaten;
    ergaenzeStartPool(daten.liga);
    return { ...record, version: 9, daten };
  },
};

/** Hebt einen Spielstand Schritt für Schritt auf die aktuelle Version. */
export function migrate(
  record: SaveRecord,
  zielVersion: number = CONFIG.saveVersion,
  migrationen: Record<number, Migration> = MIGRATIONEN,
): SaveRecord {
  if (record.version > zielVersion) {
    throw new Error(
      `Spielstand stammt aus einer neueren App-Version (${record.version} > ${zielVersion}).`,
    );
  }
  let aktuell = record;
  while (aktuell.version < zielVersion) {
    const schritt = migrationen[aktuell.version];
    if (!schritt) {
      throw new Error(`Keine Migration von Version ${aktuell.version} vorhanden.`);
    }
    const vorher = aktuell.version;
    aktuell = schritt(aktuell);
    if (aktuell.version <= vorher) {
      throw new Error(`Migration von Version ${vorher} hat die Version nicht erhöht.`);
    }
  }
  return aktuell;
}
