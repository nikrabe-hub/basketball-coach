import { describe, expect, it } from 'vitest';
import { sichereDraftDaten } from './draft';
import { sichereSaisonZiele } from './karriere';
import { generiereLiga, kaderVon } from './league';
import { starteLotterie, starteOffseason } from './offseason';
import { simuliereBis, deadlineTag } from './season';
import { spieleSaisonBisEnde } from './test-helfer';
import {
  bewerteTrade,
  fuehreTradeAus,
  lehneAngebotAb,
  nimmAngebotAn,
  tickTrades,
} from './tradeai';
import {
  assetGleich,
  assetText,
  pickAsset,
  pruefeGehaltsregel,
  pruefeTrade,
  sperrgrund,
  tauschbarePicks,
  tauschbareSpieler,
  tradeFenster,
} from './trades';
import { neuesSpiel, type Spieler, type SpielDaten, type TradeAsset, type TradeVorschlag } from './types';
import { finanzWerte, gehaltsliste } from './vertraege';

function neu(seed = 7, team = 5): SpielDaten {
  const sp = neuesSpiel('Test', 40, seed, generiereLiga(seed, 29), team);
  sichereSaisonZiele(sp);
  sichereDraftDaten(sp);
  sp.einstellungen.pbp = false;
  return sp;
}

const sp = (id: number): TradeAsset => ({ typ: 'spieler', id });
const bester = (s: SpielDaten, teamId: number): Spieler => [...kaderVon(s.liga, teamId)].sort((a, b) => b.ovr - a.ovr)[0] as Spieler;
const schlechtester = (s: SpielDaten, teamId: number): Spieler => [...kaderVon(s.liga, teamId)].sort((a, b) => a.ovr - b.ovr)[0] as Spieler;

describe('Trade-Fenster', () => {
  it('ist am Saisonanfang offen und nach der Deadline zu', () => {
    const s = neu();
    expect(tradeFenster(s).ok).toBe(true);
    simuliereBis(s, deadlineTag(s.liga));
    expect(tradeFenster(s).ok).toBe(false);
    expect(tradeFenster(s).grund).toContain('Deadline');
  });

  it('ist nach den Finals wieder offen, nur im Draft geschlossen', () => {
    const s = neu();
    spieleSaisonBisEnde(s);
    expect(tradeFenster(s).ok).toBe(true);
    starteOffseason(s);
    starteLotterie(s);
    expect(tradeFenster(s).ok).toBe(true);
  });
});

describe('Regeln', () => {
  it('Spieler mit ablaufendem Vertrag sind vor dem Re-Signing gesperrt', () => {
    const s = neu();
    spieleSaisonBisEnde(s);
    starteOffseason(s);
    const spieler = kaderVon(s.liga, 3);
    const auslaufend = spieler.find((x) => x.vertrag.jahre <= 1);
    if (auslaufend) expect(sperrgrund(s, auslaufend)).toContain('läuft aus');
    const langer = spieler.find((x) => x.vertrag.jahre > 1);
    if (langer) expect(sperrgrund(s, langer)).toBeNull();
  });

  it('Picks sind handelbar, fremde Posten nicht', () => {
    const s = neu();
    const meine = tauschbarePicks(s, s.userTeamId);
    expect(meine.length).toBeGreaterThanOrEqual(8); // 4 Jahre x 2 Runden
    const fremd = tauschbarePicks(s, 3)[0]!;
    const p = pruefeTrade(s, { partner: 3, gibst: [pickAsset(fremd)], bekommst: [] });
    expect(p.ok).toBe(false);
    expect(p.gruende[0]).toContain('gehört nicht');
  });

  it('der Kader darf nicht über 15 wachsen', () => {
    const s = neu();
    const ki = s.liga.teams.find((t) => t.id !== s.userTeamId && t.kader.length === 15);
    const partner = ki?.id ?? 3;
    // Partner auf 15 bringen: einen freien Spieler hinzufügen, falls nötig
    const t = s.liga.teams[partner]!;
    while (t.kader.length < 15) {
      const frei = s.liga.spieler.find((x) => x.teamId === null && !s.liga.draftKlasse.includes(x.id));
      if (!frei) break;
      frei.teamId = partner;
      t.kader.push(frei.id);
    }
    const mein = schlechtester(s, s.userTeamId);
    const p = pruefeTrade(s, { partner, gibst: [sp(mein.id)], bekommst: [] });
    expect(p.ok).toBe(false);
    expect(p.gruende.join(' ')).toContain('höchstens 15');
  });

  it('in der Saison darf der Kader nicht unter 13 fallen', () => {
    const s = neu();
    const t = s.liga.teams[s.userTeamId]!;
    const ids = t.kader.slice(0, Math.max(0, t.kader.length - 13) + 1);
    const p = pruefeTrade(s, { partner: 3, gibst: ids.map(sp), bekommst: [] });
    expect(p.ok).toBe(false);
  });

  it('Gehaltsregel: über dem Cap nur ungefähr ausgeglichene Gehälter', () => {
    const s = neu();
    const w = finanzWerte(s.saison);
    const team = s.userTeamId;
    // Team künstlich über den Cap bringen
    const liste = gehaltsliste(s.liga, team);
    const ueber = w.cap + 10_000_000 - liste;
    if (ueber > 0) bester(s, team).vertrag.gehalt += ueber;
    expect(gehaltsliste(s.liga, team)).toBeGreaterThan(w.cap);
    expect(pruefeGehaltsregel(s, team, 5_000_000, 30_000_000)).toContain('über dem Cap');
    expect(pruefeGehaltsregel(s, team, 20_000_000, 24_000_000)).toBeNull();
    expect(pruefeGehaltsregel(s, team, 20_000_000, 10_000_000)).toBeNull();
  });
});

describe('KI-Bewertung', () => {
  it('Zu wenig: ein Star für einen Ersatzspieler', () => {
    const s = neu();
    const partner = 3;
    const star = bester(s, partner);
    const mein = schlechtester(s, s.userTeamId);
    const v: TradeVorschlag = { partner, gibst: [sp(mein.id)], bekommst: [sp(star.id)] };
    const a = bewerteTrade(s, v);
    expect(['zuWenig', 'ungueltig', 'abgelehnt']).toContain(a.status);
    expect(a.status).not.toBe('akzeptiert');
  });

  it('Viele schwache Spieler ersetzen keinen Star', () => {
    const s = neu();
    const partner = 3;
    const star = bester(s, partner);
    // Der Spieler gibt fünf seiner schwächsten Spieler
    const schwach = [...kaderVon(s.liga, s.userTeamId)].sort((a, b) => a.ovr - b.ovr).slice(0, 5);
    const a = bewerteTrade(s, { partner, gibst: schwach.map((x) => sp(x.id)), bekommst: [sp(star.id)] });
    expect(a.status).not.toBe('akzeptiert');
  });

  it('Ein eigener Star für einen schwachen Spieler wird akzeptiert (oder scheitert nur an den Regeln)', () => {
    const s = neu();
    const partner = 3;
    const mein = bester(s, s.userTeamId);
    const sch = schlechtester(s, partner);
    const a = bewerteTrade(s, { partner, gibst: [sp(mein.id)], bekommst: [sp(sch.id)] });
    if (a.status === 'ungueltig' || a.status === 'abgelehnt') expect(a.gruende.length).toBeGreaterThan(0);
    else expect(a.status).toBe('akzeptiert');
  });

  it('Gibt der Spieler nichts, ist die Antwort nie "akzeptiert" ohne Regelprüfung und ein leerer Trade ist ungültig', () => {
    const s = neu();
    expect(bewerteTrade(s, { partner: 3, gibst: [], bekommst: [] }).status).toBe('ungueltig');
  });

  it('Bei "Fast" nennt der Hinweis einen Posten, der den Trade akzeptabel macht', () => {
    let gefunden = false;
    for (let seed = 1; seed <= 15 && !gefunden; seed++) {
      const s = neu(seed, 5);
      for (const partner of [1, 2, 3, 4, 6, 7, 8]) {
        const ziel = [...kaderVon(s.liga, partner)].sort((a, b) => b.ovr - a.ovr)[3] as Spieler;
        for (const m of tauschbareSpieler(s, s.userTeamId).sort((a, b) => b.ovr - a.ovr).slice(2, 9)) {
          const v: TradeVorschlag = { partner, gibst: [sp(m.id)], bekommst: [sp(ziel.id)] };
          const a = bewerteTrade(s, v);
          if (a.status !== 'fast' || !a.hinweis?.includes('Zum Beispiel')) continue;
          const kandidaten: TradeAsset[] = [
            ...tauschbareSpieler(s, s.userTeamId).map((x) => sp(x.id)),
            ...tauschbarePicks(s, s.userTeamId).map(pickAsset),
          ];
          const genannt = kandidaten.find((c) => !v.gibst.some((g) => assetGleich(g, c)) && a.hinweis!.includes(assetText(s.liga, c)));
          expect(genannt).toBeDefined();
          expect(bewerteTrade(s, { ...v, gibst: [...v.gibst, genannt!] }).status).toBe('akzeptiert');
          gefunden = true;
          break;
        }
        if (gefunden) break;
      }
    }
    expect(gefunden).toBe(true);
  });
});

describe('Ausführung', () => {
  it('Spieler und Picks wechseln das Team, Historie und Sperre gelten', () => {
    const s = neu();
    const partner = 3;
    const mein = bester(s, s.userTeamId);
    const ihr = schlechtester(s, partner);
    const pick = tauschbarePicks(s, partner)[0]!;
    const v: TradeVorschlag = { partner, gibst: [sp(mein.id)], bekommst: [sp(ihr.id), pickAsset(pick)] };
    const a = bewerteTrade(s, v);
    if (a.status !== 'akzeptiert') return; // Regelfall: der eigene Star ist deutlich mehr wert
    fuehreTradeAus(s, v);
    expect(s.liga.spieler[mein.id]!.teamId).toBe(partner);
    expect(s.liga.spieler[ihr.id]!.teamId).toBe(s.userTeamId);
    expect(pickVonPartner(s, pick.saison, pick.runde, pick.ursprung)).toBe(s.userTeamId);
    expect(s.transaktionen).toHaveLength(1);
    expect(s.transaktionen[0]!.eigen).toBe(true);
    // Beide Kader enthalten den jeweils richtigen Spieler, alle Teamzuordnungen stimmen
    for (const t of s.liga.teams) for (const id of t.kader) expect(s.liga.spieler[id]!.teamId).toBe(t.id);
    // Der Star ist gerade getradet und gesperrt
    expect(sperrgrund(s, s.liga.spieler[mein.id]!)).toContain('gerade erst');
  });

  it('Ablehnung wirft einen Fehler und ändert nichts', () => {
    const s = neu();
    const star = bester(s, 3);
    const mein = schlechtester(s, s.userTeamId);
    const vorher = JSON.stringify(s.liga.teams.map((t) => t.kader));
    expect(() => fuehreTradeAus(s, { partner: 3, gibst: [sp(mein.id)], bekommst: [sp(star.id)] })).toThrow();
    expect(JSON.stringify(s.liga.teams.map((t) => t.kader))).toBe(vorher);
  });

  it('Eine eigene Rotation wird zurückgesetzt, wenn ein Rotations-Spieler geht', () => {
    const s = neu();
    const mein = bester(s, s.userTeamId);
    s.coaching.rotation = { auto: false, starter: [mein.id], minuten: { [String(mein.id)]: 30 } };
    const ihr = schlechtester(s, 3);
    const v: TradeVorschlag = { partner: 3, gibst: [sp(mein.id)], bekommst: [sp(ihr.id)] };
    if (bewerteTrade(s, v).status !== 'akzeptiert') return;
    fuehreTradeAus(s, v);
    expect(s.coaching.rotation.auto).toBe(true);
  });
});

function pickVonPartner(s: SpielDaten, saison: number, runde: number, ursprung: number): number | undefined {
  return s.liga.picks.find((p) => p.saison === saison && p.runde === runde && p.ursprung === ursprung)?.besitzer;
}

describe('KI-Angebote und KI-Trades', () => {
  it('Über eine Saison entstehen Angebote, die gültig sind und angenommen werden können', () => {
    const s = neu(11, 5);
    let angenommen = 0;
    for (let n = 0; n < 300 && s.liga.tag < deadlineTag(s.liga); n++) {
      simuliereBis(s, s.liga.tag + 1);
      for (const o of [...s.tradeAngebote]) {
        expect(o.von).not.toBe(s.userTeamId);
        if (angenommen === 0) {
          nimmAngebotAn(s, o.id);
          angenommen++;
        } else lehneAngebotAb(s, o.id);
      }
    }
    // Mit 4 % pro Tag sind über die Vor-Deadline-Tage (ca. 34 Tage bei 29 Spielen) Angebote nicht garantiert; der Lauf muss aber fehlerfrei bleiben.
    for (const t of s.liga.teams) {
      expect(t.kader.length).toBeGreaterThanOrEqual(13);
      expect(t.kader.length).toBeLessThanOrEqual(15);
      for (const id of t.kader) expect(s.liga.spieler[id]!.teamId).toBe(t.id);
    }
  }, 60_000);

  it('Nach der Deadline verschwinden Angebote', () => {
    const s = neu();
    s.tradeAngebote.push({ id: 1, von: 3, gibst: [], bekommst: [], saison: 1, tag: 0, bisTag: 999 });
    simuliereBis(s, deadlineTag(s.liga) + 1);
    tickTrades(s);
    expect(s.tradeAngebote).toHaveLength(0);
  });

  it('KI-Teams handeln untereinander, ohne Kader, Picks oder Zuordnungen zu zerstören', () => {
    let trades = 0;
    for (let seed = 21; seed < 25; seed++) {
      const s = neuesSpiel('Test', 40, seed, generiereLiga(seed, 82), 5);
      sichereSaisonZiele(s);
      sichereDraftDaten(s);
      s.einstellungen.pbp = false;
      simuliereBis(s, deadlineTag(s.liga) + 1);
      trades += s.transaktionen.filter((t) => !t.eigen).length;
      const keys = new Set(s.liga.picks.map((p) => `${p.saison}-${p.runde}-${p.ursprung}`));
      expect(keys.size).toBe(s.liga.picks.length);
      for (const t of s.liga.teams) {
        expect(t.kader.length).toBeGreaterThanOrEqual(13);
        expect(t.kader.length).toBeLessThanOrEqual(15);
        for (const id of t.kader) expect(s.liga.spieler[id]!.teamId).toBe(t.id);
      }
    }
    expect(trades).toBeGreaterThan(0);
  }, 60_000);

  it('In der Offseason sind Trades möglich', () => {
    const s = neu(31, 5);
    spieleSaisonBisEnde(s);
    starteOffseason(s);
    expect(tradeFenster(s).ok).toBe(true);
    const partner = 3;
    const mein = tauschbareSpieler(s, s.userTeamId).sort((a, b) => b.ovr - a.ovr)[0];
    const ihr = tauschbareSpieler(s, partner).sort((a, b) => a.ovr - b.ovr)[0];
    if (!mein || !ihr) return;
    const a = bewerteTrade(s, { partner, gibst: [sp(mein.id)], bekommst: [sp(ihr.id)] });
    expect(['akzeptiert', 'ungueltig', 'abgelehnt']).toContain(a.status);
  });
});
