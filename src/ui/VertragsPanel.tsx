import { useState } from 'react';
import { CONFIG } from '../engine/config';
import {
  gibGebot,
  lasseZiehen,
  preisFuerDich,
  resigneSpieler,
  sofortVerpflichtenGrund,
  verpflichteSofort,
  ziehGebotZurueck,
} from '../engine/freeagency';
import { entlasseSpieler, offseasonStatus } from '../engine/offseason';
import type { Spieler, SpielDaten } from '../engine/types';
import { sperrgrund, tradeFenster } from '../engine/trades';
import { capStatus, darfEntlassen, entlassKosten } from '../engine/vertraege';
import { fuehreAus } from './aktion';
import { fmtGeld } from './format';

interface Props {
  spiel: SpielDaten;
  spielerId: number;
  onAendern: (neu: SpielDaten) => Promise<void>;
  onSchliessen: () => void;
  /** Trade mit diesem Spieler beginnen (wechselt ins Büro) */
  onTrade: (spielerId: number) => void;
}

const jahreText = (j: number) => `${j} ${j === 1 ? 'Jahr' : 'Jahre'}`;

/**
 * Aktionen zum Vertrag, über der Spielerkarte:
 * eigener Spieler: Verlängern / Ziehen lassen (Re-Signing) oder Entlassen;
 * Free Agent: Gebot abgeben (Free Agency) oder direkt verpflichten (Saison, Kader-Phase).
 */
export function VertragsPanel({ spiel, spielerId, onAendern, onSchliessen, onTrade }: Props) {
  const s = spiel.liga.spieler[spielerId];
  if (!s || s.ruhestand !== undefined) return null;
  if (s.teamId === spiel.userTeamId) {
    return (
      <>
        <EigenerSpieler spiel={spiel} s={s} onAendern={onAendern} onSchliessen={onSchliessen} />
        <TradeKnopf spiel={spiel} s={s} onTrade={onTrade} />
      </>
    );
  }
  if (s.teamId === null && !spiel.liga.draftKlasse.includes(s.id)) return <FreierSpieler spiel={spiel} s={s} onAendern={onAendern} onSchliessen={onSchliessen} />;
  if (s.teamId !== null) return <TradeKnopf spiel={spiel} s={s} onTrade={onTrade} />;
  return null;
}

/** Trade beginnen: beim eigenen Spieler als "Du gibst", bei einem fremden Spieler als "Du bekommst". */
function TradeKnopf({ spiel, s, onTrade }: { spiel: SpielDaten; s: Spieler; onTrade: (id: number) => void }) {
  const fenster = tradeFenster(spiel);
  const grund = fenster.ok ? sperrgrund(spiel, s) : fenster.grund;
  const eigen = s.teamId === spiel.userTeamId;
  return (
    <section className="karte vertrag-panel">
      <h2>Trade</h2>
      {grund ? (
        <p className="hinweis">{grund}</p>
      ) : (
        <button className="knopf zweit" onClick={() => onTrade(s.id)}>
          {eigen ? 'Diesen Spieler anbieten' : 'Trade für diesen Spieler starten'}
        </button>
      )}
    </section>
  );
}

function EigenerSpieler({ spiel, s, onAendern, onSchliessen }: { spiel: SpielDaten; s: Spieler; onAendern: Props['onAendern']; onSchliessen: () => void }) {
  const [fehler, setFehler] = useState<string | null>(null);
  const [sicher, setSicher] = useState(false);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const status = offseasonStatus(spiel);
  const zeile = status === 'resigning' ? spiel.liga.offseason?.resign.find((z) => z.spielerId === s.id) : undefined;

  const aktion = async (f: (k: SpielDaten) => void, danachSchliessen = false) => {
    setBeschaeftigt(true);
    const fe = await fuehreAus(spiel, onAendern, f);
    setBeschaeftigt(false);
    setFehler(fe);
    if (!fe && danachSchliessen) onSchliessen();
  };

  if (zeile) {
    return (
      <section className="karte vertrag-panel">
        <h2>Vertrag läuft aus</h2>
        {zeile.status === 'offen' && (
          <>
            <p>
              Er verlangt <strong>{fmtGeld(zeile.gehalt)}</strong> pro Jahr für <strong>{jahreText(zeile.jahre)}</strong>. Eigene Spieler darfst du auch über dem Cap halten.
            </p>
            <div className="knopfreihe">
              <button className="knopf" disabled={beschaeftigt} onClick={() => void aktion((k) => resigneSpieler(k, s.id), true)}>
                Verlängern
              </button>
              <button className="knopf zweit" disabled={beschaeftigt} onClick={() => void aktion((k) => lasseZiehen(k, s.id), true)}>
                Ziehen lassen
              </button>
            </div>
          </>
        )}
        {zeile.status === 'markt' && (
          <p>
            {s.vorname} will den Markt testen und verlängert nicht. In der Free Agency darfst du trotzdem mitbieten, auch über dem Cap.
          </p>
        )}
        {zeile.status === 'verlaengert' && <p>Verlängert: {fmtGeld(zeile.gehalt)} für {jahreText(zeile.jahre)}.</p>}
        {zeile.status === 'gegangen' && <p>Du lässt ihn ziehen. In der Free Agency darfst du noch mitbieten.</p>}
        {fehler && <p className="fehler">{fehler}</p>}
      </section>
    );
  }

  const k = entlassKosten(s);
  const p = darfEntlassen(spiel, s.teamId as number);
  return (
    <section className="karte vertrag-panel">
      <h2>Entlassen</h2>
      {k.betrag > 0 ? (
        <p>
          Das Restgehalt von {fmtGeld(k.betrag)} zählt noch {jahreText(k.jahre)} gegen deine Gehaltsobergrenze.
        </p>
      ) : (
        <p>Der Vertrag läuft aus, es bleibt kein Restgehalt.</p>
      )}
      {!p.ok && p.grund && <p className="hinweis">{p.grund}</p>}
      <button
        className={sicher ? 'knopf gefahr' : 'knopf zweit'}
        disabled={beschaeftigt || !p.ok}
        onClick={() => {
          if (!sicher) setSicher(true);
          else void aktion((kop) => entlasseSpieler(kop, s.id), true);
        }}
      >
        {sicher ? `Wirklich entlassen? (${fmtGeld(k.betrag)} bleiben)` : 'Spieler entlassen'}
      </button>
      {fehler && <p className="fehler">{fehler}</p>}
    </section>
  );
}

function FreierSpieler({ spiel, s, onAendern, onSchliessen }: { spiel: SpielDaten; s: Spieler; onAendern: Props['onAendern']; onSchliessen: () => void }) {
  const status = offseasonStatus(spiel);
  const imFa = status === 'freeagency';
  const preis = preisFuerDich(spiel, s);
  const cap = capStatus(spiel, spiel.userTeamId);
  const gebot = spiel.liga.offseason?.fa?.gebote.find((g) => g.spielerId === s.id);
  const kaderVoll = (spiel.liga.teams[spiel.userTeamId]?.kader.length ?? 0) >= CONFIG.offseason.kader.max;
  const sofortGrund = imFa
    ? null
    : (sofortVerpflichtenGrund(spiel) ??
      (kaderVoll ? `Dein Kader ist voll (${CONFIG.offseason.kader.max} Spieler). Entlasse zuerst einen Spieler über seine Spielerkarte.` : null));

  const aufrunden = (x: number) => Math.ceil(x / 10_000) * 10_000;
  const [mio, setMio] = useState(((gebot?.gehalt ?? aufrunden(preis.eff)) / 1_000_000).toFixed(2).replace('.', ','));
  const [jahre, setJahre] = useState(gebot?.jahre ?? preis.ask.jahre);
  const [fehler, setFehler] = useState<string | null>(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);

  const gehalt = Math.round((parseFloat(mio.replace(',', '.')) || 0) * 100) * 10_000;
  const rechte = s.rechte === spiel.userTeamId;

  const aktion = async (f: (k: SpielDaten) => void, danachSchliessen = false) => {
    setBeschaeftigt(true);
    const fe = await fuehreAus(spiel, onAendern, f);
    setBeschaeftigt(false);
    setFehler(fe);
    if (!fe && danachSchliessen) onSchliessen();
  };

  return (
    <section className="karte vertrag-panel">
      <h2>Free Agent</h2>
      <p>
        Normale Forderung: <strong>{fmtGeld(preis.ask.gehalt)}</strong> für {jahreText(preis.ask.jahre)}. Von dir verlangt er mindestens{' '}
        <strong>{fmtGeld(aufrunden(preis.eff))}</strong> (je nach Rolle, Siegchancen, Markt und Loyalität). Die Forderung sinkt mit jedem Tag der Free Agency.
      </p>
      <p className="hinweis">
        Cap-Platz: {fmtGeld(Math.max(0, cap.platz))}.{' '}
        {rechte ? 'Du hast die Rechte an ihm und darfst über dem Cap bieten.' : 'Über dem Cap geht nur das Mindestgehalt.'}
      </p>
      <div className="gebot-felder">
        <label>
          Gehalt (Mio. $)
          <input type="text" inputMode="decimal" value={mio} onChange={(e) => setMio(e.target.value)} />
        </label>
        <div className="jahre-wahl" role="radiogroup" aria-label="Laufzeit">
          {Array.from({ length: CONFIG.vertraege.maxJahre }, (_, i) => i + 1).map((j) => (
            <button key={j} role="radio" aria-checked={jahre === j} className={jahre === j ? 'wahl aktiv' : 'wahl'} onClick={() => setJahre(j)}>
              {j} J.
            </button>
          ))}
        </div>
      </div>

      {imFa && (
        <div className="knopfreihe">
          <button className="knopf" disabled={beschaeftigt} onClick={() => void aktion((k) => gibGebot(k, s.id, gehalt, jahre))}>
            {gebot ? 'Gebot ändern' : 'Gebot abgeben'}
          </button>
          {gebot && (
            <button className="knopf zweit" disabled={beschaeftigt} onClick={() => void aktion((k) => ziehGebotZurueck(k, s.id))}>
              Zurückziehen
            </button>
          )}
        </div>
      )}
      {imFa && gebot && (
        <p className="hinweis">
          Dein Gebot: {fmtGeld(gebot.gehalt)} für {jahreText(gebot.jahre)}. Es wird jeden Tag neu geprüft.
        </p>
      )}
      {!imFa && !sofortGrund && (
        <button className="knopf abstand" disabled={beschaeftigt} onClick={() => void aktion((k) => verpflichteSofort(k, s.id, gehalt, jahre), true)}>
          Jetzt verpflichten
        </button>
      )}
      {!imFa && sofortGrund && <p className="hinweis">{sofortGrund}</p>}
      {fehler && <p className="fehler">{fehler}</p>}
    </section>
  );
}
