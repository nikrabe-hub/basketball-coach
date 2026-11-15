import { describe, expect, it } from 'vitest';
import { CONFIG } from './config';
import { sichereDraftDaten } from './draft';
import {
  beendeFreeAgency,
  beendeResigning,
  gibGebot,
  lasseZiehen,
  preisFuerDich,
  resigneSpieler,
  simuliereFaRest,
  simuliereFaTag,
  verpflichteSofort,
  ziehGebotZurueck,
} from './freeagency';
import { sichereSaisonZiele } from './karriere';
import { generiereLiga, kaderVon } from './league';
import {
  draftKomplett,
  entlasseSpieler,
  offseasonStatus,
  starteDraft,
  starteLotterie,
  starteNeueSaison,
  starteOffseason,
  wechsleSaisonAutomatisch,
} from './offseason';
import { freieSpieler, haltWert } from './pool';
import { spieleSaisonBisEnde } from './test-helfer';
import { neuesSpiel, type Spieler, type SpielDaten } from './types';
import {
  capStatus,
  darfEntlassen,
  entlassKosten,
  finanzWerte,
  forderung,
  gehaltsliste,
  kannVerpflichten,
  luxussteuer,
  marktGehalt,
  wunschJahre,
} from './vertraege';

function neu(seed = 7, team = 5): SpielDaten {
  const sp = neuesSpiel('Test', 40, seed, generiereLiga(seed, 29), team);
  sichereSaisonZiele(sp);
  sichereDraftDaten(sp);
  sp.einstellungen.pbp = false;
  return sp;
}

/** Spielt die Saison und führt durch Lotterie und Draft bis zum Re-Signing. */
function bisResigning(sp: SpielDaten): void {
  spieleSaisonBisEnde(sp);
  starteOffseason(sp);
  starteLotterie(sp);
  starteDraft(sp);
  if (offseasonStatus(sp) === 'draft') draftKomplett(sp);
  expect(offseasonStatus(sp)).toBe('resigning');
}

/** Macht Cap-Platz für dein Team: alle laufenden Verträge werden auf das Mindestgehalt gesetzt (nur für Tests). */
function schaffePlatz(sp: SpielDaten): void {
  for (const s of kaderVon(sp.liga, sp.userTeamId)) if (s.vertrag.jahre > 0) s.vertrag.gehalt = finanzWerte(2).mindest;
}

const sumKader = (sp: SpielDaten, teamId: number) => kaderVon(sp.liga, teamId).reduce((s, x) => s + x.vertrag.gehalt, 0);

describe('Gehälter und Obergrenze', () => {
  it('Cap, Steuergrenze, Minimum und Maximum steigen jedes Jahr um den eingestellten Anteil', () => {
    const a = finanzWerte(1);
    const b = finanzWerte(2);
    expect(a.cap).toBe(CONFIG.finanzen.salaryCap);
    expect(a.mindest).toBe(CONFIG.finanzen.mindestGehalt);
    expect(b.cap / a.cap).toBeCloseTo(1 + CONFIG.finanzen.jaehrlicherAnstieg, 2);
    expect(b.steuerGrenze).toBeGreaterThan(a.steuerGrenze);
    expect(b.maximal).toBeGreaterThan(a.maximal);
    expect(marktGehalt(80, 5)).toBeGreaterThan(marktGehalt(80, 1));
    expect(marktGehalt(30, 1)).toBe(a.mindest);
    expect(marktGehalt(99, 1)).toBe(a.maximal);
  });

  it('Gehaltsliste = Verträge plus Restgehälter; Luxussteuer nur über der Grenze', () => {
    const sp = neu();
    const t = 3;
    expect(gehaltsliste(sp.liga, t)).toBe(sumKader(sp, t));
    sp.liga.teams[t]!.restgehalt.push({ spielerId: 999, betrag: 2_000_000, jahre: 2 });
    expect(gehaltsliste(sp.liga, t)).toBe(sumKader(sp, t) + 2_000_000);
    const grenze = finanzWerte(1).steuerGrenze;
    expect(luxussteuer(grenze, 1)).toBe(0);
    expect(luxussteuer(grenze + 10_000_000, 1)).toBe(10_000_000 * CONFIG.finanzen.luxussteuerSatz);
    const st = capStatus(sp, t);
    expect(st.platz).toBe(st.cap - st.liste);
    expect(st.restgehalt).toBe(2_000_000);
  });

  it('Entlassen: Restgehalt zählt bis Vertragsende weiter, auslaufende Verträge kosten nichts', () => {
    const sp = neu();
    const user = sp.userTeamId;
    const s = kaderVon(sp.liga, user).find((x) => x.vertrag.jahre >= 2)!;
    const vorher = gehaltsliste(sp.liga, user);
    entlasseSpieler(sp, s.id);
    expect(sp.liga.spieler[s.id]!.teamId).toBeNull();
    // Gehaltsliste bleibt gleich: der Spieler ist weg, sein Gehalt zählt als Restgehalt
    expect(gehaltsliste(sp.liga, user)).toBe(vorher);
    expect(sp.liga.teams[user]!.restgehalt).toEqual([{ spielerId: s.id, betrag: s.vertrag.gehalt, jahre: s.vertrag.jahre }]);
    expect(entlassKosten({ ...s, vertrag: { gehalt: 5_000_000, jahre: 0 } })).toEqual({ betrag: 0, jahre: 0 });
  });

  it('in der Saison braucht dein Team mindestens 13 Spieler (zuerst verpflichten, dann entlassen)', () => {
    const sp = neu();
    const user = sp.userTeamId;
    while (sp.liga.teams[user]!.kader.length > 13) entlasseSpieler(sp, kaderVon(sp.liga, user).at(-1)!.id);
    expect(darfEntlassen(sp, user).ok).toBe(false);
    expect(() => entlasseSpieler(sp, sp.liga.teams[user]!.kader[0]!)).toThrow(/mindestens 13/);

    const frei = freieSpieler(sp.liga);
    // Es gibt zu Beginn keine Free Agents: einen erzeugen wir, indem ein KI-Spieler entlassen wird
    if (frei.length === 0) entlasseSpieler(sp, sp.liga.teams[0]!.kader.at(-1)!);
    const f = freieSpieler(sp.liga)[0]!;
    const w = finanzWerte(1);
    verpflichteSofort(sp, f.id, preisFuerDich(sp, f).ask.gehalt > w.mindest ? w.mindest : w.mindest, 1);
    expect(sp.liga.teams[user]!.kader).toContain(f.id);
    expect(sp.liga.teams[user]!.kader.length).toBe(14);
    expect(darfEntlassen(sp, user).ok).toBe(true);
  });

  it('kannVerpflichten: Cap-Platz, Mindestvertrag oder eigene Rechte; Kader höchstens 15', () => {
    const sp = neu();
    const user = sp.userTeamId;
    const t = sp.liga.teams[user]!;
    const w = finanzWerte(1);
    const s = { ...(kaderVon(sp.liga, 0)[0] as Spieler) };
    // Am Cap: nur Mindestgehalt
    t.restgehalt.push({ spielerId: 1, betrag: w.cap, jahre: 1 });
    while (t.kader.length > 14) t.kader.pop();
    expect(kannVerpflichten(sp, user, s, w.mindest, 1).ok).toBe(true);
    expect(kannVerpflichten(sp, user, s, w.mindest + 1_000_000, 1).ok).toBe(false);
    expect(kannVerpflichten(sp, user, { ...s, rechte: user }, w.mindest + 1_000_000, 1).ok).toBe(true);
    expect(kannVerpflichten(sp, user, s, w.mindest - 10_000, 1).ok).toBe(false);
    expect(kannVerpflichten(sp, user, s, w.maximal + 10_000, 1).ok).toBe(false);
    while (t.kader.length < 15) t.kader.push(s.id);
    expect(kannVerpflichten(sp, user, s, w.mindest, 1).grund).toMatch(/voll/);
  });
});

describe('Forderungen', () => {
  it('sind pro Spieler und Saison stabil, steigen mit der OVR und halten sich an Minimum und Maximum', () => {
    const sp = neu();
    const kader = kaderVon(sp.liga, 0);
    const w = finanzWerte(3);
    for (const s of kader) {
      const a = forderung(sp, s, 3);
      expect(forderung(sp, s, 3)).toEqual(a);
      expect(a.gehalt).toBeGreaterThanOrEqual(w.mindest);
      expect(a.gehalt).toBeLessThanOrEqual(w.maximal);
      expect(a.jahre).toBeGreaterThanOrEqual(1);
      expect(a.jahre).toBeLessThanOrEqual(CONFIG.vertraege.maxJahre);
    }
    const stark = { ...kader[0]!, ovr: 80, alter: 27 };
    const schwach = { ...kader[0]!, ovr: 50, alter: 27 };
    const unter = { ...kader[0]!, ovr: 40, alter: 27 };
    expect(forderung(sp, stark, 1).gehalt).toBeGreaterThan(forderung(sp, schwach, 1).gehalt);
    expect(forderung(sp, unter, 1)).toEqual({ gehalt: finanzWerte(1).mindest, jahre: 1 });
  });

  it('Junge wollen lange, Alte kurze Verträge', () => {
    expect(wunschJahre(22)).toBeGreaterThan(wunschJahre(33));
    expect(wunschJahre(40)).toBe(1);
  });

  it('Geldgierige Spieler verlangen mehr', () => {
    const sp = neu();
    const s = kaderVon(sp.liga, 0)[0]!;
    const gierig = { ...s, persoenlichkeit: { ...s.persoenlichkeit, geldgier: 99 } };
    const bescheiden = { ...s, persoenlichkeit: { ...s.persoenlichkeit, geldgier: 1 } };
    expect(forderung(sp, gierig, 2).gehalt).toBeGreaterThanOrEqual(forderung(sp, bescheiden, 2).gehalt);
  });
});

describe('Re-Signing', () => {
  it('Nach dem Draft zählen die Verträge herunter; wer ausläuft, steht auf deiner Liste oder bei der KI zur Entscheidung', () => {
    const sp = neu(11);
    const vorher = new Map(sp.liga.spieler.map((s) => [s.id, s.vertrag.jahre]));
    bisResigning(sp);
    const o = sp.liga.offseason!;
    const user = sp.userTeamId;
    // Alle Spieler deiner Liste haben jetzt 0 Jahre und standen zuvor mit 1 Jahr im Vertrag (frisch Gedraftete nie)
    expect(o.resign.length).toBeGreaterThan(0);
    for (const z of o.resign) {
      const s = sp.liga.spieler[z.spielerId]!;
      expect(s.teamId).toBe(user);
      expect(s.vertrag.jahre).toBe(0);
      expect(['offen', 'markt']).toContain(z.status);
      expect(z.gehalt).toBeGreaterThanOrEqual(finanzWerte(2).mindest);
    }
    // KI-Teams: jeder Spieler im Kader hat entweder einen laufenden Vertrag oder ist weg (Free Agent)
    for (const t of sp.liga.teams) {
      if (t.id === user) continue;
      for (const id of t.kader) expect(sp.liga.spieler[id]!.vertrag.jahre).toBeGreaterThan(0);
    }
    // Ausgelaufene KI-Spieler tragen die Rechte ihres alten Teams
    const mitRechten = sp.liga.spieler.filter((s) => s.rechte !== undefined && s.teamId === null);
    expect(mitRechten.length).toBeGreaterThan(0);
    // Gedraftete behalten ihre Rookie-Laufzeit (kein Herunterzählen im Jahr des Drafts)
    const draftees = sp.liga.spieler.filter((s) => s.draft?.saison === 1 && s.teamId !== null);
    expect(draftees.length).toBeGreaterThan(30);
    expect(draftees.every((s) => s.vertrag.jahre === vorher.get(s.id) || s.vertrag.jahre >= 1)).toBe(true);
  });

  it('Verlängern setzt den geforderten Vertrag; Ziehenlassen und Nichtstun machen den Spieler zum Free Agent mit deinen Rechten', () => {
    const sp = neu(12);
    bisResigning(sp);
    const o = sp.liga.offseason!;
    const user = sp.userTeamId;
    const offen = o.resign.filter((z) => z.status === 'offen');
    const markt = o.resign.filter((z) => z.status === 'markt');
    if (markt[0]) expect(() => resigneSpieler(sp, markt[0]!.spielerId)).toThrow(/Markt/);
    if (offen.length >= 2) {
      const a = offen[0]!;
      resigneSpieler(sp, a.spielerId);
      const s = sp.liga.spieler[a.spielerId]!;
      expect(s.vertrag).toEqual({ gehalt: a.gehalt, jahre: a.jahre });
      expect(o.vertraege.some((v) => v.spielerId === a.spielerId && v.gehaltNeu === a.gehalt)).toBe(true);
      expect(() => resigneSpieler(sp, a.spielerId)).toThrow();
      expect(() => lasseZiehen(sp, a.spielerId)).toThrow();
      lasseZiehen(sp, offen[1]!.spielerId);
    }
    expect(() => beendeFreeAgency(sp)).toThrow();
    beendeResigning(sp);
    expect(offseasonStatus(sp)).toBe('freeagency');
    for (const z of o.resign) {
      const s = sp.liga.spieler[z.spielerId]!;
      if (z.status === 'verlaengert') expect(s.teamId).toBe(user);
      else {
        expect(s.teamId).toBeNull();
        expect(s.rechte).toBe(user);
        expect(z.status === 'gegangen' || z.status === 'markt').toBe(true);
      }
    }
    expect(() => beendeResigning(sp)).toThrow();
  });
});

describe('Free Agency', () => {
  it('zehn Tage: die Forderungen sinken, Spieler unterschreiben, kein Kader über 15, Gehälter im Rahmen', () => {
    const sp = neu(13);
    bisResigning(sp);
    for (const z of sp.liga.offseason!.resign) if (z.status === 'offen') resigneSpieler(sp, z.spielerId);
    beendeResigning(sp);
    const fa = sp.liga.offseason!.fa!;
    expect(fa.tag).toBe(0);
    expect(fa.tage).toBe(CONFIG.freeAgency.tage);
    const poolVorher = freieSpieler(sp.liga).length;
    const w = finanzWerte(2);

    simuliereFaTag(sp);
    expect(fa.tag).toBe(1);
    simuliereFaRest(sp);
    expect(fa.tag).toBe(fa.tage);
    expect(() => simuliereFaTag(sp)).toThrow();
    expect(freieSpieler(sp.liga).length).toBeLessThan(poolVorher);
    expect(fa.meldungen.length).toBeGreaterThanOrEqual(1);

    for (const t of sp.liga.teams) {
      if (t.id === sp.userTeamId) continue;
      expect(t.kader.length).toBeLessThanOrEqual(15);
      // Wer über dem Cap liegt, hat nur Mindestverträge dazubekommen: die Liste liegt selten weit über der Steuergrenze
      expect(gehaltsliste(sp.liga, t.id)).toBeLessThan(w.steuerGrenze * 1.15);
    }
    for (const s of sp.liga.spieler) {
      if (s.teamId === null) continue;
      expect(s.vertrag.gehalt).toBeGreaterThanOrEqual(CONFIG.finanzen.mindestGehalt);
      expect(s.vertrag.gehalt).toBeLessThanOrEqual(w.maximal);
    }

    beendeFreeAgency(sp);
    expect(offseasonStatus(sp)).toBe('kader');
    expect(sp.liga.spieler.every((s) => s.rechte === undefined)).toBe(true);
    for (const t of sp.liga.teams) if (t.id !== sp.userTeamId) expect(t.kader.length).toBeGreaterThanOrEqual(13);
  });

  it('dein Gebot: wird geprüft, bleibt stehen, bis der Spieler zusagt; zu niedrige Gebote werden nicht angenommen', () => {
    const sp = neu(14);
    bisResigning(sp);
    for (const z of sp.liga.offseason!.resign) if (z.status === 'offen') resigneSpieler(sp, z.spielerId);
    beendeResigning(sp);
    const o = sp.liga.offseason!;
    const user = sp.userTeamId;
    const w = finanzWerte(2);
    // Platz im Kader und unter dem Cap schaffen
    schaffePlatz(sp);
    while (sp.liga.teams[user]!.kader.length > 12) entlasseSpieler(sp, kaderVon(sp.liga, user).at(-1)!.id);

    const pool = freieSpieler(sp.liga).sort((a, b) => haltWert(b) - haltWert(a));
    const guenstig = pool.find((s) => forderung(sp, s, 2).gehalt <= w.mindest * 1.5 && s.ovr >= 46)!;
    expect(guenstig).toBeDefined();
    expect(() => gibGebot(sp, guenstig.id, w.mindest - 10_000, 1)).toThrow(/Mindestgehalt/);
    expect(() => gibGebot(sp, guenstig.id, w.mindest, 9)).toThrow(/Laufzeit/);
    expect(() => gibGebot(sp, sp.liga.teams[0]!.kader[0]!, w.mindest, 1)).toThrow(/nicht frei/);

    // Zu niedrig (sofern der Spieler mehr als das Minimum verlangt): bleibt als Gebot stehen
    const preis = preisFuerDich(sp, guenstig);
    gibGebot(sp, guenstig.id, Math.max(w.mindest, Math.round(preis.eff / 10_000) * 10_000 + 20_000), preis.ask.jahre);
    expect(o.fa!.gebote).toHaveLength(1);
    ziehGebotZurueck(sp, guenstig.id);
    expect(o.fa!.gebote).toHaveLength(0);

    // Über den Cap: nur das Mindestgehalt (mit Rechten Ausnahme)
    sp.liga.teams[user]!.restgehalt.push({ spielerId: 1, betrag: w.cap, jahre: 1 });
    const teurer = pool.find((s) => s.rechte === undefined && forderung(sp, s, 2).gehalt > w.mindest * 3)!;
    if (teurer) expect(() => gibGebot(sp, teurer.id, forderung(sp, teurer, 2).gehalt, 3)).toThrow(/Cap/);

    // Gebot auf einen Spieler abgeben und die Tage laufen lassen: der Spieler ist danach vergeben (bei dir oder woanders)
    sp.liga.teams[user]!.restgehalt = [];
    const ziel = pool.find((s) => s.teamId === null && forderung(sp, s, 2).gehalt <= w.mindest * 1.5 && s.ovr >= 46 && s.id !== guenstig.id) ?? guenstig;
    const p = preisFuerDich(sp, ziel);
    gibGebot(sp, ziel.id, Math.round((p.eff * 1.3) / 10_000) * 10_000, p.ask.jahre);
    simuliereFaRest(sp);
    expect(sp.liga.spieler[ziel.id]!.teamId).not.toBeNull();
    expect(o.fa!.gebote.some((g) => g.spielerId === ziel.id)).toBe(false);
  });

  it('der Cap wird beim Bieten auch dann geprüft, wenn der Kader gerade voll ist', () => {
    const sp = neu(19);
    bisResigning(sp);
    for (const z of sp.liga.offseason!.resign) if (z.status === 'offen') resigneSpieler(sp, z.spielerId);
    beendeResigning(sp);
    const user = sp.userTeamId;
    const w = finanzWerte(2);
    sp.liga.teams[user]!.restgehalt.push({ spielerId: 1, betrag: w.cap * 2, jahre: 1 });
    const f = freieSpieler(sp.liga).find((s) => s.rechte === undefined)!;
    while (sp.liga.teams[user]!.kader.length < 15) sp.liga.teams[user]!.kader.push(f.id);
    expect(() => gibGebot(sp, f.id, w.mindest * 3, 2)).toThrow(/Cap/);
    expect(() => gibGebot(sp, f.id, w.mindest, 2)).not.toThrow();
  });

  it('Gebote mit freiem Cap-Platz und gutem Preis werden gewonnen', () => {
    const sp = neu(15);
    bisResigning(sp);
    for (const z of sp.liga.offseason!.resign) if (z.status === 'offen') resigneSpieler(sp, z.spielerId);
    beendeResigning(sp);
    const user = sp.userTeamId;
    const w = finanzWerte(2);
    schaffePlatz(sp);
    while (sp.liga.teams[user]!.kader.length > 12) entlasseSpieler(sp, kaderVon(sp.liga, user).at(-1)!.id);
    const ziel = freieSpieler(sp.liga)
      .filter((s) => forderung(sp, s, 2).gehalt <= w.mindest * 1.5 && s.ovr >= 46)
      .sort((a, b) => b.ovr - a.ovr)[0]!;
    const p = preisFuerDich(sp, ziel);
    // Großzügig: 1,5-faches des Mindestpreises schlägt jedes KI-Gebot (die bieten höchstens 1,1x der Forderung)
    gibGebot(sp, ziel.id, Math.min(w.maximal, Math.round((p.eff * 2) / 10_000) * 10_000), p.ask.jahre);
    simuliereFaTag(sp);
    expect(sp.liga.spieler[ziel.id]!.teamId).toBe(user);
    expect(sp.liga.offseason!.fa!.meldungen.some((m) => m.eigene && m.text.includes('unterschreibt bei dir'))).toBe(true);
  });

  it('in der Kader-Phase und in der Saison lassen sich Free Agents direkt verpflichten, in der Free Agency nicht', () => {
    const sp = neu(16);
    bisResigning(sp);
    for (const z of sp.liga.offseason!.resign) if (z.status === 'offen') resigneSpieler(sp, z.spielerId);
    expect(() => verpflichteSofort(sp, freieSpieler(sp.liga)[0]!.id, 1_000_000, 1)).toThrow(/Offseason/);
    beendeResigning(sp);
    expect(() => verpflichteSofort(sp, freieSpieler(sp.liga)[0]!.id, 1_000_000, 1)).toThrow(/Offseason/);
    beendeFreeAgency(sp);
    const user = sp.userTeamId;
    schaffePlatz(sp);
    while (sp.liga.teams[user]!.kader.length > 13) entlasseSpieler(sp, kaderVon(sp.liga, user).at(-1)!.id);
    const w = finanzWerte(2);
    const f = freieSpieler(sp.liga).find((s) => forderung(sp, s, 2).gehalt <= w.mindest * 1.2)!;
    expect(() => verpflichteSofort(sp, f.id, w.mindest - 10_000, 1)).toThrow();
    verpflichteSofort(sp, f.id, w.mindest * 2, 1);
    expect(sp.liga.spieler[f.id]!.teamId).toBe(user);
    expect(starteNeueSaison).toBeDefined();
  });
});

describe('Mehrere Saisons und Luxussteuer', () => {
  it('fünf Saisonwechsel: Kader 13–15, Verträge laufen, Cap steigt, Gehaltslisten bleiben im Rahmen', () => {
    const sp = neu(17);
    for (let i = 0; i < 5; i++) {
      spieleSaisonBisEnde(sp);
      wechsleSaisonAutomatisch(sp);
      const w = finanzWerte(sp.saison);
      for (const t of sp.liga.teams) {
        expect(t.kader.length).toBeGreaterThanOrEqual(13);
        expect(t.kader.length).toBeLessThanOrEqual(15);
        expect(gehaltsliste(sp.liga, t.id)).toBeLessThan(w.cap * 1.5);
        for (const id of t.kader) expect(sp.liga.spieler[id]!.vertrag.jahre).toBeGreaterThanOrEqual(1);
        for (const r of t.restgehalt) expect(r.jahre).toBeGreaterThan(0);
      }
    }
    expect(sp.saison).toBe(6);
  }, 60_000);

  it('Liegt dein Team über der Steuergrenze, entstehen ein Ziel, die Steuer und ein Abzug bei der Jobsicherheit', () => {
    const sp = neu(18);
    const user = sp.userTeamId;
    const w = finanzWerte(1);
    // Gehaltsliste künstlich über die Grenze heben
    sp.liga.teams[user]!.restgehalt.push({ spielerId: 1, betrag: w.steuerGrenze, jahre: 3 });
    sp.karriere.ziele = [];
    sichereSaisonZiele(sp);
    const ziel = sp.karriere.ziele.find((z) => z.typ === 'steuer');
    expect(ziel).toBeDefined();
    expect(ziel!.wert).toBe(w.steuerGrenze);
    const sicherheitVorher = sp.karriere.jobsicherheit;
    spieleSaisonBisEnde(sp);
    const rueck = sp.historie.at(-1)!;
    expect(rueck.steuer).toBeGreaterThan(0);
    expect(rueck.gehaltsliste).toBeGreaterThan(w.steuerGrenze);
    expect(ziel!.erfuellt).toBe(false);
    expect(sp.posteingang.some((n) => n.text.includes('Luxussteuer'))).toBe(true);
    expect(sicherheitVorher).toBeGreaterThan(0);
  });
});
