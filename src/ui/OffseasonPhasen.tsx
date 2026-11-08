import { useState } from 'react';
import { CONFIG } from '../engine/config';
import { beendeFreeAgency, beendeResigning, lasseZiehen, resigneSpieler, simuliereFaRest, simuliereFaTag } from '../engine/freeagency';
import { kaderVon } from '../engine/league';
import type { Offseason, Spieler, SpielDaten } from '../engine/types';
import { capStatus } from '../engine/vertraege';
import { fmtGeld, wertKlasse } from './format';

type AktionFn = (f: (k: SpielDaten) => void) => Promise<void>;

interface Props {
  spiel: SpielDaten;
  o: Offseason;
  beschaeftigt: boolean;
  aktion: AktionFn;
  onSpieler: (id: number) => void;
  onTab: (t: 'liga' | 'team' | 'buero') => void;
}

const name = (s: Spieler) => `${s.vorname} ${s.nachname}`;
const jahreText = (j: number) => `${j} ${j === 1 ? 'Jahr' : 'Jahre'}`;

/** Cap-Zeile: Gehaltsliste, Platz und Luxussteuer deines Teams. */
export function CapZeile({ spiel }: { spiel: SpielDaten }) {
  const cap = capStatus(spiel, spiel.userTeamId);
  return (
    <div className="fakten">
      <span>Gehaltsliste</span>
      <span>
        {fmtGeld(cap.liste)} (Cap {fmtGeld(cap.cap)})
      </span>
      <span>{cap.platz >= 0 ? 'Cap-Platz' : 'Über dem Cap'}</span>
      <span className={cap.platz >= 0 ? 'w-gut' : ''}>{fmtGeld(Math.abs(cap.platz))}</span>
      {cap.restgehalt > 0 && (
        <>
          <span>Restgehälter</span>
          <span>{fmtGeld(cap.restgehalt)}</span>
        </>
      )}
      <span>Luxussteuer ab</span>
      <span className={cap.ueberSteuer > 0 ? 'w-schwach' : ''}>
        {fmtGeld(cap.steuerGrenze)}
        {cap.steuer > 0 ? ` · fällig: ${fmtGeld(cap.steuer)}` : ''}
      </span>
    </div>
  );
}

/** Re-Signing: deine auslaufenden Spieler. */
export function ResigningPhase({ spiel, o, beschaeftigt, aktion, onSpieler }: Props) {
  const { liga } = spiel;
  const [sicher, setSicher] = useState(false);
  const offen = o.resign.filter((z) => z.status === 'offen').length;
  return (
    <>
      <p>
        Verträge laufen aus. Wer verlängert wird, bleibt zur genannten Forderung. Eigene Spieler darfst du auch über dem Cap halten. Alle anderen werden
        Free Agents, du darfst aber weiter mitbieten.
      </p>
      <CapZeile spiel={spiel} />
      {o.resign.length === 0 && <p className="hinweis">Bei dir läuft kein Vertrag aus.</p>}
      <div className="resignliste">
        {o.resign.map((z) => {
          const s = liga.spieler[z.spielerId] as Spieler;
          return (
            <div className="resignzeile" key={z.spielerId}>
              <div className="resign-kopf">
                <button className="textknopf" onClick={() => onSpieler(s.id)}>
                  {name(s)}
                </button>
                <span className="pos-klein">
                  {s.position} · {s.alter} J.
                </span>
                <span className={wertKlasse(s.ovr)}>
                  {s.ovr}/{s.pot}
                </span>
              </div>
              {z.status === 'offen' && (
                <div className="resign-aktion">
                  <span>
                    {fmtGeld(z.gehalt)} · {jahreText(z.jahre)}
                  </span>
                  <button className="knopf klein" disabled={beschaeftigt} onClick={() => void aktion((k) => resigneSpieler(k, s.id))}>
                    Verlängern
                  </button>
                  <button className="knopf zweit klein" disabled={beschaeftigt} onClick={() => void aktion((k) => lasseZiehen(k, s.id))}>
                    Ziehen lassen
                  </button>
                </div>
              )}
              {z.status === 'markt' && <p className="hinweis">Will den Markt testen. Du kannst in der Free Agency mitbieten.</p>}
              {z.status === 'verlaengert' && (
                <p className="w-gut">
                  Verlängert: {fmtGeld(z.gehalt)} · {jahreText(z.jahre)}
                </p>
              )}
              {z.status === 'gegangen' && <p className="hinweis">Du lässt ihn ziehen.</p>}
            </div>
          );
        })}
      </div>
      <button
        className="knopf abstand"
        disabled={beschaeftigt}
        onClick={() => {
          if (offen > 0 && !sicher) {
            setSicher(true);
            return;
          }
          void aktion(beendeResigning);
        }}
      >
        {offen > 0 && sicher ? `${offen} noch offen: trotzdem zur Free Agency?` : 'Weiter zur Free Agency'}
      </button>
      {offen > 0 && !sicher && <p className="hinweis">Noch offene Spieler werden Free Agents.</p>}
    </>
  );
}

/** Free Agency: Tage simulieren, Gebote und Verlauf ansehen. */
export function FreeAgencyPhase({ spiel, o, beschaeftigt, aktion, onSpieler, onTab }: Props) {
  const { liga } = spiel;
  const fa = o.fa;
  if (!fa) return null;
  const kader = kaderVon(liga, spiel.userTeamId).length;
  const vorbei = fa.tag >= fa.tage;
  return (
    <>
      <p>
        <strong>
          Tag {fa.tag} von {fa.tage}.
        </strong>{' '}
        Gib Gebote ab (über die Spielerkarte oder die Liste im Büro). Jeden Tag entscheiden sich Spieler für das beste Angebot, die Forderungen sinken
        und KI-Teams bieten mit.
      </p>
      <CapZeile spiel={spiel} />
      <p className="hinweis">
        Kader: {kader} von {CONFIG.offseason.kader.max}. Gebote werden nur angenommen, wenn dein Kader nicht voll ist.
      </p>
      <div className="knopfreihe">
        <button className="knopf" disabled={beschaeftigt || vorbei} onClick={() => void aktion(simuliereFaTag)}>
          Tag simulieren
        </button>
        <button className="knopf zweit" disabled={beschaeftigt || vorbei} onClick={() => void aktion(simuliereFaRest)}>
          Rest simulieren
        </button>
      </div>
      <button className="knopf zweit abstand" onClick={() => onTab('buero')}>
        Free Agents ansehen
      </button>

      <h3 className="klein-titel zwischen">Deine Gebote ({fa.gebote.length})</h3>
      {fa.gebote.length === 0 && <p className="hinweis">Keine Gebote.</p>}
      {fa.gebote.map((g) => {
        const s = liga.spieler[g.spielerId] as Spieler;
        return (
          <div className="entw-zeile" key={g.spielerId}>
            <button className="textknopf" onClick={() => onSpieler(s.id)}>
              {name(s)}
            </button>
            <span className="pos-klein">
              {s.position} · {s.alter} J.
            </span>
            <span className={wertKlasse(s.ovr)}>{s.ovr}</span>
            <span className="pos-klein">
              {fmtGeld(g.gehalt)} · {g.jahre} J.
            </span>
          </div>
        );
      })}

      <h3 className="klein-titel zwischen">Verlauf</h3>
      <ul className="fa-meldungen">
        {fa.meldungen.slice(0, 14).map((m, i) => (
          <li key={i} className={m.eigene ? 'eigene' : ''}>
            <span className="pos-klein">Tag {m.tag}</span> {m.text}
          </li>
        ))}
      </ul>

      <button className="knopf abstand" disabled={beschaeftigt} onClick={() => void aktion(beendeFreeAgency)}>
        {vorbei ? 'Weiter zur Kaderplanung' : 'Free Agency beenden (restliche Tage laufen)'}
      </button>
    </>
  );
}
