import { useEffect, useMemo, useState } from 'react';
import { bewerteTrade, fuehreTradeAus, lehneAngebotAb, nimmAngebotAn, teamSituationen, type TradeAntwort } from '../engine/tradeai';
import {
  assetGleich,
  assetText,
  gehaltDerPosten,
  nurSpieler,
  pickAsset,
  pruefeTrade,
  sperrgrund,
  tageBisDeadline,
  tauschbarePicks,
  tradeFenster,
} from '../engine/trades';
import { teamName } from '../engine/teams';
import type { Spieler, SpielDaten, TradeAsset } from '../engine/types';
import { capStatus } from '../engine/vertraege';
import { fuehreAus } from './aktion';
import { fmtGeld, wertKlasse } from './format';
import { kurzName } from './KaderTabelle';

interface Props {
  spiel: SpielDaten;
  onAendern: (neu: SpielDaten) => Promise<void>;
  onSpieler: (id: number) => void;
  /** Spieler, über den der Nutzer einen Trade starten wollte (von der Spielerkarte) */
  wunsch: number | null;
  onWunschErledigt: () => void;
}

const SITUATION_TEXT = { contender: 'Titelkandidat', mittel: 'Mittelfeld', rebuild: 'Umbau' } as const;
const jahreText = (j: number) => `${j} ${j === 1 ? 'Jahr' : 'Jahre'}`;

const ANTWORT_TITEL: Record<TradeAntwort['status'], string> = {
  akzeptiert: 'Akzeptiert',
  fast: 'Fast',
  zuWenig: 'Zu wenig',
  abgelehnt: 'Abgelehnt',
  ungueltig: 'Geht so nicht',
};

/** Büro, Trades: Angebote der KI, eigener Trade-Vorschlag und die letzten Trades der Liga. */
export function TradeView({ spiel, onAendern, onSpieler, wunsch, onWunschErledigt }: Props) {
  const { liga } = spiel;
  const [partner, setPartner] = useState<number | null>(null);
  const [gibst, setGibst] = useState<TradeAsset[]>([]);
  const [bekommst, setBekommst] = useState<TradeAsset[]>([]);
  const [antwort, setAntwort] = useState<TradeAntwort | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [erfolg, setErfolg] = useState<string | null>(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);

  const fenster = tradeFenster(spiel);
  const tage = tageBisDeadline(spiel);
  const situationen = useMemo(() => teamSituationen(spiel), [spiel]);

  // Start von der Spielerkarte: eigener Spieler -> "Du gibst", fremder Spieler -> Partner und "Du bekommst".
  useEffect(() => {
    if (wunsch === null) return;
    const s = liga.spieler[wunsch];
    if (s && s.teamId !== null) {
      if (s.teamId === spiel.userTeamId) setGibst([{ typ: 'spieler', id: s.id }]);
      else {
        setPartner(s.teamId);
        setBekommst([{ typ: 'spieler', id: s.id }]);
        setGibst([]);
      }
      setAntwort(null);
      setErfolg(null);
    }
    onWunschErledigt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wunsch]);

  const aendere = (f: () => void) => {
    f();
    setAntwort(null);
    setFehler(null);
    setErfolg(null);
  };
  const umschalten = (liste: TradeAsset[], setze: (l: TradeAsset[]) => void, a: TradeAsset) =>
    aendere(() => setze(liste.some((x) => assetGleich(x, a)) ? liste.filter((x) => !assetGleich(x, a)) : [...liste, a]));

  const regeln = partner === null ? null : pruefeTrade(spiel, { partner, gibst, bekommst });
  const leer = gibst.length + bekommst.length === 0;

  const anbieten = () => {
    if (partner === null) return;
    setAntwort(bewerteTrade(spiel, { partner, gibst, bekommst }));
  };

  const abschliessen = async () => {
    if (partner === null) return;
    setBeschaeftigt(true);
    const fe = await fuehreAus(spiel, onAendern, (k) => fuehreTradeAus(k, { partner, gibst, bekommst }));
    setBeschaeftigt(false);
    setFehler(fe);
    if (!fe) {
      setErfolg(`Trade mit ${teamName(liga.teams[partner]!)} abgeschlossen.`);
      setGibst([]);
      setBekommst([]);
      setAntwort(null);
    }
  };

  const angebotAktion = async (id: number, annehmen: boolean) => {
    setBeschaeftigt(true);
    const fe = await fuehreAus(spiel, onAendern, (k) => (annehmen ? nimmAngebotAn(k, id) : lehneAngebotAb(k, id)));
    setBeschaeftigt(false);
    setFehler(fe);
    if (!fe && annehmen) setErfolg('Trade abgeschlossen.');
  };

  const cap = capStatus(spiel, spiel.userTeamId);
  const raus = gehaltDerPosten(liga, gibst);
  const rein = gehaltDerPosten(liga, bekommst);
  const kaderNachher = (liga.teams[spiel.userTeamId]?.kader.length ?? 0) - nurSpieler(gibst).length + nurSpieler(bekommst).length;

  return (
    <>
      <section className="karte">
        <h2>Trades</h2>
        {fenster.ok ? (
          <p className="hinweis">
            {tage > 0 ? `Die Trade Deadline ist in ${tage} Tagen.` : 'Trades sind möglich.'} Die KI sagt dir: "Zu wenig", "Fast" oder "Akzeptiert". Gerade getradete Spieler sind kurz gesperrt.
          </p>
        ) : (
          <p className="hinweis">{fenster.grund}</p>
        )}
        {erfolg && <p className="w-gut">{erfolg}</p>}
        {fehler && <p className="fehler">{fehler}</p>}
      </section>

      {spiel.tradeAngebote.length > 0 && (
        <section className="karte">
          <h2>Angebote ({spiel.tradeAngebote.length})</h2>
          {spiel.tradeAngebote.map((o) => (
            <div className="trade-angebot" key={o.id}>
              <strong>{teamName(liga.teams[o.von]!)}</strong>
              <p>
                <span className="klein-titel">Du bekommst</span>
                <br />
                {o.bekommst.map((a) => assetText(liga, a)).join(', ')}
              </p>
              <p>
                <span className="klein-titel">Du gibst</span>
                <br />
                {o.gibst.map((a) => assetText(liga, a)).join(', ')}
              </p>
              <div className="knopfreihe">
                <button className="knopf" disabled={beschaeftigt} onClick={() => void angebotAktion(o.id, true)}>
                  Annehmen
                </button>
                <button className="knopf zweit" disabled={beschaeftigt} onClick={() => void angebotAktion(o.id, false)}>
                  Ablehnen
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="karte">
        <h2>Neuer Trade</h2>
        <label className="trade-partner">
          Partner
          <select value={partner ?? ''} onChange={(e) => aendere(() => { setPartner(e.target.value === '' ? null : Number(e.target.value)); setBekommst([]); })}>
            <option value="">Team wählen …</option>
            {liga.teams
              .filter((t) => t.id !== spiel.userTeamId)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {teamName(t)} (Rang {situationen[t.id]?.rang}, {SITUATION_TEXT[situationen[t.id]?.situation ?? 'mittel']})
                </option>
              ))}
          </select>
        </label>

        <h3 className="klein-titel zwischen">Du gibst</h3>
        <PostenListe spiel={spiel} teamId={spiel.userTeamId} gewaehlt={gibst} onUm={(a) => umschalten(gibst, setGibst, a)} onSpieler={onSpieler} />

        <h3 className="klein-titel zwischen">Du bekommst</h3>
        {partner === null ? (
          <p className="hinweis">Wähle zuerst ein Team.</p>
        ) : (
          <PostenListe spiel={spiel} teamId={partner} gewaehlt={bekommst} onUm={(a) => umschalten(bekommst, setBekommst, a)} onSpieler={onSpieler} />
        )}

        {!leer && (
          <div className="trade-zusammen">
            <p>
              <span className="klein-titel">Du gibst</span> {gibst.length ? gibst.map((a) => assetText(liga, a)).join('; ') : 'nichts'}
            </p>
            <p>
              <span className="klein-titel">Du bekommst</span> {bekommst.length ? bekommst.map((a) => assetText(liga, a)).join('; ') : 'nichts'}
            </p>
          </div>
        )}

        <div className="fakten abstand">
          <span>Gehalt raus / rein</span>
          <span>
            {fmtGeld(raus)} / {fmtGeld(rein)}
          </span>
          <span>Dein Kader danach</span>
          <span>{kaderNachher} Spieler</span>
          <span>Cap-Platz jetzt</span>
          <span>{cap.platz >= 0 ? fmtGeld(cap.platz) : `${fmtGeld(-cap.platz)} über dem Cap`}</span>
        </div>

        {!leer && regeln && !regeln.ok && (
          <p className="trade-regeln-titel">Das geht so noch nicht:</p>
        )}
        {!leer && regeln && !regeln.ok && (
          <ul className="trade-regeln">
            {regeln.gruende.map((g, i) => (
              <li key={i}>{g}</li>
            ))}
          </ul>
        )}

        <button className="knopf abstand" disabled={beschaeftigt || partner === null || leer} onClick={anbieten}>
          Anbieten
        </button>
        {partner === null && !leer && <p className="hinweis">Wähle oben zuerst ein Team als Partner.</p>}

        {antwort && (
          <div className={`trade-antwort ${antwort.status}`}>
            <strong>{ANTWORT_TITEL[antwort.status]}</strong>
            {antwort.status === 'akzeptiert' && <p>{teamName(liga.teams[partner!]!)} nimmt den Trade an.</p>}
            {antwort.status === 'zuWenig' && <p>Das ist deutlich weniger wert, als du verlangst.</p>}
            {antwort.status === 'fast' && <p>{antwort.hinweis}</p>}
            {antwort.status === 'ungueltig' && <p>Passe den Trade an und biete erneut.</p>}
            {antwort.gruende.map((g, i) => (
              <p key={i}>{g}</p>
            ))}
            {antwort.status === 'akzeptiert' && (
              <button className="knopf" disabled={beschaeftigt} onClick={() => void abschliessen()}>
                Trade abschließen
              </button>
            )}
          </div>
        )}
      </section>

      <section className="karte">
        <h2>Letzte Trades der Liga</h2>
        {spiel.transaktionen.length === 0 && <p className="hinweis">Noch keine Trades.</p>}
        <ul className="fa-meldungen">
          {[...spiel.transaktionen]
            .reverse()
            .slice(0, 12)
            .map((t, i) => (
              <li key={i} className={t.eigen ? 'eigene' : ''}>
                <span className="pos-klein">Saison {t.saison}</span> {liga.teams[t.team1]?.kuerzel}: {t.gibt1.join(', ') || 'nichts'} ↔ {liga.teams[t.team2]?.kuerzel}:{' '}
                {t.gibt2.join(', ') || 'nichts'}
              </li>
            ))}
        </ul>
      </section>
    </>
  );
}

function PostenListe({
  spiel,
  teamId,
  gewaehlt,
  onUm,
  onSpieler,
}: {
  spiel: SpielDaten;
  teamId: number;
  gewaehlt: TradeAsset[];
  onUm: (a: TradeAsset) => void;
  onSpieler: (id: number) => void;
}) {
  const { liga } = spiel;
  const team = liga.teams[teamId]!;
  const spieler = team.kader.map((id) => liga.spieler[id] as Spieler).sort((a, b) => b.ovr - a.ovr || a.id - b.id);
  const picks = tauschbarePicks(spiel, teamId);
  return (
    <div className="trade-liste">
      {spieler.map((s) => {
        const a: TradeAsset = { typ: 'spieler', id: s.id };
        const grund = sperrgrund(spiel, s);
        const an = gewaehlt.some((x) => assetGleich(x, a));
        return (
          <div className="trade-zeile-wrap" key={s.id}>
            <button className={`trade-zeile${an ? ' an' : ''}`} disabled={grund !== null && !an} onClick={() => onUm(a)} aria-pressed={an}>
              <span className="trade-haken" aria-hidden="true">
                {an ? '✓' : ''}
              </span>
              <span className="trade-name">
                {kurzName(s)} <small>{s.position} · {s.alter} J.</small>
              </span>
              <span className={`fett ${wertKlasse(s.ovr)}`}>{s.ovr}</span>
              <span className={wertKlasse(s.pot)}>{s.pot}</span>
              <span className="pos-klein">
                {fmtGeld(s.vertrag.gehalt)} · {jahreText(s.vertrag.jahre)}
              </span>
            </button>
            <button className="trade-info" aria-label={`Spielerkarte ${s.nachname}`} onClick={() => onSpieler(s.id)}>
              i
            </button>
            {grund && <small className="trade-grund">{grund}</small>}
          </div>
        );
      })}
      {picks.length > 0 && (
        <details className="trade-picks" open={picks.some((p) => gewaehlt.some((x) => assetGleich(x, pickAsset(p))))}>
          <summary>Draft-Picks ({picks.length})</summary>
          {picks.map((p) => {
            const a = pickAsset(p);
            const an = gewaehlt.some((x) => assetGleich(x, a));
            return (
              <div className="trade-zeile-wrap" key={`${p.saison}-${p.runde}-${p.ursprung}`}>
                <button className={`trade-zeile${an ? ' an' : ''}`} onClick={() => onUm(a)} aria-pressed={an}>
                  <span className="trade-haken" aria-hidden="true">
                    {an ? '✓' : ''}
                  </span>
                  <span className="trade-name">{assetText(liga, a)}</span>
                </button>
              </div>
            );
          })}
        </details>
      )}
    </div>
  );
}
