import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { CONFIG } from '../engine/config';
import { sichereDraftDaten } from '../engine/draft';
import { generiereLiga } from '../engine/league';
import { hauptrundeVorbei, simuliereZiel } from '../engine/season';
import { neuesSpiel, type Liga } from '../engine/types';
import { BasketballDb } from './db';
import { migrate } from './migrations';
import { SaveStore } from './saves';
import type { SaveRecord } from './types';

let zaehler = 0;
let db: BasketballDb;
let store: SaveStore;

// Eine kleine Liga reicht für die Tests (wird nur einmal erzeugt).
const liga = generiereLiga(1, 29);
const spiel = (name: string, alter = 30) => neuesSpiel(name, alter, 1, structuredClone(liga), 4);

beforeEach(() => {
  db = new BasketballDb(`test-db-${zaehler++}`);
  store = new SaveStore(db);
});

describe('SaveStore', () => {
  it('zeigt am Anfang drei leere Speicherplätze', async () => {
    const slots = await store.listeSlots();
    expect(slots).toHaveLength(CONFIG.saveSlots);
    expect(slots.every((s) => s.leer)).toBe(true);
  });

  it('legt einen Spielstand an und lädt ihn wieder (mit Liga und Team)', async () => {
    await store.neu(2, spiel('  Max Muster ', 41));
    const geladen = await store.laden(2);
    expect(geladen?.daten.coach).toEqual({ name: 'Max Muster', alter: 41 });
    expect(geladen?.daten.userTeamId).toBe(4);
    expect(geladen?.daten.liga.teams).toHaveLength(30);
    expect(geladen?.daten.liga.spieler.length).toBeGreaterThan(380);
    expect(geladen?.version).toBe(CONFIG.saveVersion);

    const slots = await store.listeSlots();
    expect(slots[0]?.leer).toBe(true);
    expect(slots[1]).toMatchObject({
      leer: false,
      coachName: 'Max Muster',
      saison: 1,
      teamName: `${liga.teams[4]?.stadt} ${liga.teams[4]?.name}`,
    });
  });

  it('speichert Änderungen (Autosave)', async () => {
    await store.neu(1, spiel('A'));
    const rec = await store.laden(1);
    await store.speichern(1, { ...rec!.daten, saison: 5 });
    expect((await store.laden(1))?.daten.saison).toBe(5);
  });

  it('löscht einen Spielstand', async () => {
    await store.neu(3, spiel('A'));
    await store.loeschen(3);
    expect(await store.laden(3)).toBeUndefined();
  });

  it('lehnt ungültige Speicherplätze ab', async () => {
    await expect(store.neu(0, spiel('A'))).rejects.toThrow();
    await expect(store.laden(CONFIG.saveSlots + 1)).rejects.toThrow();
  });

  it('speichern auf leerem Platz schlägt fehl', async () => {
    await expect(store.speichern(1, spiel('A'))).rejects.toThrow();
  });

  it('hebt einen alten Spielstand (Format 1) beim Laden automatisch auf die aktuelle Version', async () => {
    const alt = {
      slot: 1,
      version: 1,
      erstelltAm: 1,
      geaendertAm: 2,
      daten: { coach: { name: 'Alt', alter: 50 }, seed: 99, saison: 3 },
    };
    await db.saves.put(alt as unknown as SaveRecord);

    // Die Slot-Übersicht darf mit dem alten Format nicht abstürzen.
    const slots = await store.listeSlots();
    expect(slots[0]).toMatchObject({ leer: false, coachName: 'Alt', saison: 3 });

    const geladen = await store.laden(1);
    expect(geladen?.version).toBe(CONFIG.saveVersion);
    expect(geladen?.daten.coach.name).toBe('Alt');
    expect(geladen?.daten.saison).toBe(3);
    expect(geladen?.daten.userTeamId).toBe(0);
    expect(geladen?.daten.liga.teams).toHaveLength(30);

    // Und wurde dauerhaft gespeichert:
    expect((await db.saves.get(1))?.version).toBe(CONFIG.saveVersion);
  });

  it('hebt einen Spielstand aus Meilenstein 2 (Format 2) auf die aktuelle Version: leere Tabellen, Einstellungen, Moral', async () => {
    const m2 = structuredClone(spiel('Zwei')) as unknown as Record<string, unknown>;
    const ligaAlt = structuredClone(liga) as unknown as Record<string, unknown>;
    delete ligaAlt.ergebnisse;
    delete ligaAlt.stand;
    m2.liga = ligaAlt;
    delete m2.einstellungen;
    delete m2.coaching;
    delete m2.posteingang;
    await db.saves.put({ slot: 2, version: 2, erstelltAm: 1, geaendertAm: 2, daten: m2 } as unknown as SaveRecord);

    const geladen = await store.laden(2);
    expect(geladen?.version).toBe(CONFIG.saveVersion);
    expect(geladen?.daten.einstellungen).toEqual({ pbp: true });
    expect(geladen?.daten.liga.ergebnisse).toEqual([]);
    expect(geladen?.daten.liga.stand.teams).toHaveLength(30);
    expect(geladen?.daten.liga.stand.teams[0]?.siege).toBe(0);
    expect(geladen?.daten.liga.teams).toHaveLength(30);
    expect(geladen?.daten.coaching.rotation.auto).toBe(true);
    expect(geladen?.daten.posteingang).toEqual([]);
  });

  it('hebt einen Spielstand aus Meilenstein 3 (Format 3) auf Format 4: Moral, Verletzungen, Coaching, Posteingang', async () => {
    const m3 = structuredClone(spiel('Drei')) as unknown as Record<string, unknown>;
    delete m3.coaching;
    delete m3.posteingang;
    const ligaAlt = structuredClone(liga);
    ligaAlt.spieler.forEach((s) => {
      delete (s as unknown as Record<string, unknown>).moral;
      delete (s as unknown as Record<string, unknown>).verletzung;
    });
    m3.liga = ligaAlt;
    await db.saves.put({ slot: 3, version: 3, erstelltAm: 1, geaendertAm: 2, daten: m3 } as unknown as SaveRecord);

    const geladen = await store.laden(3);
    expect(geladen?.version).toBe(CONFIG.saveVersion);
    expect(geladen?.daten.liga.spieler.every((s) => s.moral === CONFIG.moral.start && s.verletzung === null)).toBe(true);
    expect(geladen?.daten.coaching.taktik.verteidigung).toBe('mann');
    expect(geladen?.daten.coaching.rotation).toEqual({ auto: true, starter: [], minuten: {} });
    expect(geladen?.daten.posteingang).toEqual([]);
  });

  it('hebt einen Spielstand aus Meilenstein 4a (Format 4) auf Format 5: Rookie-Kennzeichen, Ziele, Karriere, Play-In nach der Hauptrunde', async () => {
    const sp = structuredClone(spiel('Vier'));
    // Hauptrunde komplett spielen, dann auf das Format 4 zurückbauen
    simuliereZiel(sp, 'saisonende');
    while (!hauptrundeVorbei(sp.liga)) simuliereZiel(sp, 'saisonende');
    const m4 = structuredClone(sp) as unknown as Record<string, unknown>;
    delete m4.karriere;
    delete m4.historie;
    delete (m4.liga as Record<string, unknown>).postseason;
    (m4.liga as Liga).spieler.forEach((s) => delete (s as unknown as Record<string, unknown>).neuling);
    await db.saves.put({ slot: 3, version: 4, erstelltAm: 1, geaendertAm: 2, daten: m4 } as unknown as SaveRecord);

    const geladen = await store.laden(3);
    expect(geladen?.version).toBe(CONFIG.saveVersion);
    const d = geladen!.daten;
    expect(d.liga.spieler.every((s) => typeof s.neuling === 'boolean')).toBe(true);
    expect(d.karriere.ziele.length).toBeGreaterThan(0);
    expect(d.historie).toEqual([]);
    expect(d.liga.postseason?.phase).toBe('playin');
  });

  it('hebt einen Spielstand aus Meilenstein 4b (Format 5) auf Format 6: Draft-Picks, Kandidaten, Scouting', async () => {
    const sp = structuredClone(spiel('Fuenf'));
    simuliereZiel(sp, 'woche');
    const m5 = structuredClone(sp) as unknown as Record<string, unknown>;
    delete m5.scouting;
    const l = m5.liga as Record<string, unknown>;
    delete l.picks;
    delete l.draftKlasse;
    delete l.drafts;
    await db.saves.put({ slot: 3, version: 5, erstelltAm: 1, geaendertAm: 2, daten: m5 } as unknown as SaveRecord);

    const geladen = await store.laden(3);
    expect(geladen?.version).toBe(CONFIG.saveVersion);
    const d = geladen!.daten;
    expect(d.scouting).toEqual({ punkte: CONFIG.offseason.scouting.punkteProSaison, stufen: {} });
    expect(d.liga.picks).toHaveLength(4 * 60);
    expect(d.liga.draftKlasse).toHaveLength(CONFIG.offseason.draft.kandidaten);
    expect(d.liga.drafts).toEqual([]);
    expect(d.liga.tag).toBe(sp.liga.tag);
    expect(d.liga.teams.every((t) => Array.isArray(t.restgehalt) && t.restgehalt.length === 0)).toBe(true);
  });

  it('hebt einen Spielstand aus Meilenstein 5a (Format 6) auf Format 7: Restgehälter und Re-Signing/Free Agency in der Offseason', async () => {
    const sp = structuredClone(spiel('Sechs'));
    sichereDraftDaten(sp);
    simuliereZiel(sp, 'woche');
    const m6 = structuredClone(sp) as unknown as Record<string, unknown>;
    const l = m6.liga as Record<string, unknown>;
    for (const t of l.teams as unknown as Record<string, unknown>[]) delete t.restgehalt;
    l.offseason = { phase: 'kader', ruhestand: [], entwicklung: [], lotterie: null, draftZeiger: 60, vertraege: [] };
    await db.saves.put({ slot: 2, version: 6, erstelltAm: 1, geaendertAm: 2, daten: m6 } as unknown as SaveRecord);

    const geladen = await store.laden(2);
    expect(geladen?.version).toBe(CONFIG.saveVersion);
    const d = geladen!.daten;
    expect(d.liga.teams.every((t) => t.restgehalt.length === 0)).toBe(true);
    expect(d.liga.offseason?.phase).toBe('kader');
    expect(d.liga.offseason?.resign).toEqual([]);
    expect(d.liga.offseason?.fa).toBeNull();
  });
  it('hebt einen Spielstand aus Meilenstein 5b (Format 7) auf Format 8: Trade-Angebote und Trade-Historie', async () => {
    const sp = structuredClone(spiel('Sieben'));
    sichereDraftDaten(sp);
    simuliereZiel(sp, 'woche');
    const m7 = structuredClone(sp) as unknown as Record<string, unknown>;
    delete m7.tradeAngebote;
    delete m7.transaktionen;
    await db.saves.put({ slot: 1, version: 7, erstelltAm: 1, geaendertAm: 2, daten: m7 } as unknown as SaveRecord);

    const geladen = await store.laden(1);
    expect(geladen?.version).toBe(CONFIG.saveVersion);
    expect(geladen!.daten.tradeAngebote).toEqual([]);
    expect(geladen!.daten.transaktionen).toEqual([]);
    expect(geladen!.daten.liga.tag).toBe(sp.liga.tag);
  });
  it('hebt einen Spielstand aus Meilenstein 6a (Format 8) auf Format 9: Start-Pool freier Spieler wird ergänzt', async () => {
    const sp = structuredClone(spiel('Acht'));
    simuliereZiel(sp, 'woche');
    const m8 = structuredClone(sp) as unknown as Record<string, unknown>;
    const l = m8.liga as { spieler: { id: number; teamId: number | null }[] };
    l.spieler = l.spieler.filter((x) => x.teamId !== null);
    await db.saves.put({ slot: 1, version: 8, erstelltAm: 1, geaendertAm: 2, daten: m8 } as unknown as SaveRecord);

    const geladen = await store.laden(1);
    expect(geladen?.version).toBe(CONFIG.saveVersion);
    const liga = geladen!.daten.liga;
    const frei = liga.spieler.filter((x) => x.teamId === null);
    expect(frei).toHaveLength(CONFIG.generator.startPool.anzahl);
    liga.spieler.forEach((x, i) => expect(x.id).toBe(i));
    expect(liga.tag).toBe(sp.liga.tag);
  });
});

describe('Migrationen', () => {
  const alt: SaveRecord = {
    slot: 1,
    version: 1,
    erstelltAm: 0,
    geaendertAm: 0,
    daten: spiel('A'),
  };

  it('lässt aktuelle Spielstände unverändert', () => {
    expect(migrate(alt, 1)).toBe(alt);
  });

  it('wendet Migrationsschritte nacheinander an', () => {
    const ergebnis = migrate(alt, 3, {
      1: (r) => ({ ...r, version: 2, daten: { ...r.daten, saison: 10 } }),
      2: (r) => ({ ...r, version: 3, daten: { ...r.daten, saison: r.daten.saison + 1 } }),
    });
    expect(ergebnis.version).toBe(3);
    expect(ergebnis.daten.saison).toBe(11);
  });

  it('meldet fehlende Migrationen und zu neue Spielstände', () => {
    expect(() => migrate(alt, 2, {})).toThrow(/Keine Migration/);
    expect(() => migrate({ ...alt, version: 5 }, 2, {})).toThrow(/neueren/);
  });
});
