import { useEffect, useMemo, useState } from 'react';
import { CONFIG } from '../engine/config';
import { preiseFuerDich, sofortVerpflichtenGrund } from '../engine/freeagency';
import { kaderVon } from '../engine/league';
import { offseasonStatus } from '../engine/offseason';
import { freieSpieler, haltWert } from '../engine/pool';
import type { Spieler, SpielDaten } from '../engine/types';
import { capStatus } from '../engine/vertraege';
import { fmtGeld, fmtGeldKurz, wertKlasse } from './format';
import { kurzName } from './KaderTabelle';
import { CapZeile } from './OffseasonPhasen';
import { SortTable, type Spalte } from './SortTable';
import { TradeView } from './TradeView';

type Ansicht = 'finanzen' | 'freeagents' | 'trades';

const ANSICHTEN: { id: Ansicht; label: string }[] = [
  { id: 'finanzen', label: 'Finanzen' },
  { id: 'freeagents', label: 'Free Agents' },
  { id: 'trades', label: 'Trades' },
];

interface Props {
  spiel: SpielDaten;
  onSpieler: (id: number) => void;
}

interface BueroProps extends Props {
  onAendern: (neu: SpielDaten) => Promise<void>;
  /** Spieler, mit dem ein Trade gestartet werden soll (von der Spielerkarte) */
  tradeWunsch: number | null;
  onTradeWunschErledigt: () => void;
}

/** Büro: Gehaltsobergrenze und Verträge, Free Agents, Trades. */
export function BueroTab({ spiel, onSpieler, onAendern, tradeWunsch, onTradeWunschErledigt }: BueroProps) {
  const status = offseasonStatus(spiel);
  const [ansicht, setAnsicht] = useState<Ansicht>(
    tradeWunsch !== null || spiel.tradeAngebote.length > 0 ? 'trades' : status === 'freeagency' ? 'freeagents' : 'finanzen',
  );
  useEffect(() => {
    if (tradeWunsch !== null) setAnsicht('trades');
  }, [tradeWunsch]);
  return (
    <>
      <h1>Büro</h1>
      <div className="auswahl" role="tablist" aria-label="Büro-Ansicht">
        {ANSICHTEN.map((a) => (
          <button key={a.id} role="tab" aria-selected={ansicht === a.id} className={ansicht === a.id ? 'wahl aktiv' : 'wahl'} onClick={() => setAnsicht(a.id)}>
            {a.label}
          </button>
        ))}
      </div>
      {ansicht === 'finanzen' && <Finanzen spiel={spiel} onSpieler={onSpieler} />}
      {ansicht === 'freeagents' && <FreeAgents spiel={spiel} onSpieler={onSpieler} />}
      {ansicht === 'trades' && (
        <TradeView spiel={spiel} onAendern={onAendern} onSpieler={onSpieler} wunsch={tradeWunsch} onWunschErledigt={onTradeWunschErledigt} />
      )}
      <p className="hinweis">Coach-Profil und Karriere kommen in Meilenstein 6b.</p>
    </>
  );
}

const name = (s: Spieler) => `${s.vorname} ${s.nachname}`;

function Finanzen({ spiel, onSpieler }: Props) {
  const { liga } = spiel;
  const team = liga.teams[spiel.userTeamId];
  const cap = capStatus(spiel, spiel.userTeamId);
  const kader = kaderVon(liga, spiel.userTeamId);
  const enden = kader.filter((s) => s.vertrag.jahre <= 1).sort((a, b) => haltWert(b) - haltWert(a));
  const rest = team?.restgehalt ?? [];
  return (
    <>
      <section className="karte">
        <h2>Gehälter in Saison {cap.saison}</h2>
        <CapZeile spiel={spiel} />
        <p className="hinweis">
          Weicher Cap: Über dem Cap darfst du nur Mindestverträge anbieten, eigene Spieler aber halten. Über der Luxussteuer-Grenze zahlt der Besitzer{' '}
          {CONFIG.finanzen.luxussteuerSatz.toString().replace('.', ',')} Dollar Steuer pro Dollar, und deine Jobsicherheit sinkt.
        </p>
        <div className="fakten">
          <span>Mindestgehalt</span>
          <span>{fmtGeld(cap.mindest)}</span>
          <span>Höchstgehalt</span>
          <span>{fmtGeld(cap.maximal)}</span>
        </div>
      </section>

      <section className="karte">
        <h2>Verträge, die bald enden</h2>
        {enden.length === 0 && <p className="hinweis">Kein Vertrag läuft nach dieser Saison aus.</p>}
        <div className="buero-liste">
          {enden.map((s) => (
            <div className="restgehalt-zeile" key={s.id}>
              <button className="textknopf" onClick={() => onSpieler(s.id)}>
                {name(s)}
              </button>
              <span className={wertKlasse(s.ovr)}>
                {s.ovr}/{s.pot}
              </span>
              <span className="pos-klein">{fmtGeld(s.vertrag.gehalt)}</span>
            </div>
          ))}
        </div>
        <p className="hinweis">Beim Re-Signing nach dem Draft kannst du sie verlängern. Sonst werden sie Free Agents.</p>
      </section>

      <section className="karte">
        <h2>Restgehälter (entlassene Spieler)</h2>
        {rest.length === 0 && <p className="hinweis">Keine.</p>}
        <div className="buero-liste">
          {rest.map((r, i) => {
            const s = liga.spieler[r.spielerId];
            return (
              <div className="restgehalt-zeile" key={i}>
                <span>{s ? name(s) : 'Unbekannt'}</span>
                <span>{fmtGeld(r.betrag)}</span>
                <span className="pos-klein">noch {r.jahre} J.</span>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

interface FaZeile {
  s: Spieler;
  eff: number;
  ask: number;
  jahre: number;
}

function FreeAgents({ spiel, onSpieler }: Props) {
  const { liga } = spiel;
  const status = offseasonStatus(spiel);
  const cap = capStatus(spiel, spiel.userTeamId);
  const kader = kaderVon(liga, spiel.userTeamId).length;
  const grund = status === 'freeagency' ? null : sofortVerpflichtenGrund(spiel);
  const zeilen = useMemo<FaZeile[]>(() => {
    const pool = freieSpieler(liga).sort((a, b) => haltWert(b) - haltWert(a) || a.id - b.id);
    const preise = preiseFuerDich(spiel, pool);
    return pool.map((s) => {
      const p = preise.get(s.id)!;
      return { s, eff: Math.ceil(p.eff / 10_000) * 10_000, ask: p.ask.gehalt, jahre: p.ask.jahre };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spiel]);

  const spalten: Spalte<FaZeile>[] = [
    { key: 'name', label: 'Name', wert: (z) => z.s.nachname, anzeige: (z) => `${kurzName(z.s)}${z.s.rechte === spiel.userTeamId ? ' ★' : ''}` },
    { key: 'pos', label: 'Pos', wert: (z) => z.s.position },
    { key: 'alter', label: 'Alter', wert: (z) => z.s.alter, zahl: true },
    { key: 'ovr', label: 'OVR', wert: (z) => z.s.ovr, klasse: (z) => `fett ${wertKlasse(z.s.ovr)}`, zahl: true },
    { key: 'pot', label: 'POT', wert: (z) => z.s.pot, klasse: (z) => wertKlasse(z.s.pot), zahl: true },
    { key: 'eff', label: 'Preis für dich', wert: (z) => z.eff, anzeige: (z) => fmtGeldKurz(z.eff), zahl: true },
    { key: 'jahre', label: 'Jahre', wert: (z) => z.jahre, zahl: true },
  ];

  return (
    <>
      <section className="karte">
        <h2>Free Agents ({zeilen.length})</h2>
        <div className="fakten">
          <span>Dein Cap-Platz</span>
          <span>{fmtGeld(Math.max(0, cap.platz))}</span>
          <span>Kader</span>
          <span>
            {kader} von {CONFIG.offseason.kader.max}
          </span>
        </div>
        <p className="hinweis">
          Tippe einen Spieler an, um zu bieten oder ihn zu verpflichten. ★ = du hast die Rechte an ihm. Der Preis ist das, was er von deinem Team mindestens verlangt.
        </p>
        {status === 'freeagency' && <p>Die Free Agency läuft: Gebote werden mit jedem Tag geprüft.</p>}
        {grund && <p className="hinweis">{grund}</p>}
        {zeilen.length === 0 && <p className="hinweis">Gerade gibt es keine Free Agents. Nach der Saison werden auslaufende Verträge frei.</p>}
      </section>
      <SortTable spalten={spalten} zeilen={zeilen} zeilenKey={(z) => z.s.id} onZeile={(z) => onSpieler(z.s.id)} start={{ key: 'ovr', absteigend: true }} />
    </>
  );
}
