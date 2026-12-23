// Wertung der Darkline Liga: liest iRacing-Ergebnisdateien (eventresult-….json) und berechnet Klassen, Punkte und Tabellen.
// Reine Rechenlogik ohne Seitenbezug: läuft im Browser (window.LigaWertung) und in Node (scripts/liga-auswerten.js, scripts/liga-test.js).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LigaWertung = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Rennsession in der iRacing-Datei (3 = Training, 4 = Qualifying, 6 = Rennen)
  const SESSION_RENNEN = 6;

  // iRacing zählt Positionen ab 0 (der Sieger hat finish_position 0). Innerhalb der Wertung beginnt alles bei 1.
  function leseErgebnis(json) {
    const d = (json && json.data) || json;
    if (!d || !Array.isArray(d.session_results)) throw new Error("Das ist keine iRacing-Ergebnisdatei (session_results fehlt).");
    const rennen = d.session_results.filter((s) => s.simsession_type === SESSION_RENNEN);
    if (!rennen.length) throw new Error("In der Datei ist keine Rennsession enthalten.");
    const warnungen = [];
    if (rennen.length > 1) warnungen.push(`Datei enthält ${rennen.length} Rennsessions, gewertet wird nur das Hauptrennen.`);
    const haupt = rennen.find((s) => s.simsession_number === 0) || rennen[rennen.length - 1];
    const zeilen = (haupt.results || []).filter((r) => !r.ai);
    if (!zeilen.length) throw new Error("Die Rennsession enthält keine Fahrer.");
    if (zeilen.some((r) => !(r.cust_id > 0))) throw new Error("Teamrennen werden noch nicht gewertet (Einträge ohne iRacing-ID).");
    const kleinste = Math.min(...zeilen.map((r) => r.finish_position));
    if (kleinste !== 0) throw new Error(`Unerwartete Platzierungen in der Datei (kleinste finish_position ist ${kleinste}, erwartet wird 0).`);

    const fahrer = zeilen
      .map((r) => ({
        cust: String(r.cust_id),
        name: String(r.display_name || "").trim() || `Fahrer ${r.cust_id}`,
        irating: Number(r.oldi_rating),
        fahrzeugklasseId: r.car_class_id > 0 ? String(r.car_class_id) : "0",
        fahrzeugklasseName: String(r.car_class_short_name || "").trim(),
        // Das konkrete Modell, etwa „BMW M4 GT3“. Damit prüft die Liga, ob jemand das gemeldete Auto gefahren ist.
        fahrzeug: String(r.car_name || "").trim(),
        // Abstand zum Klassensieger in 1/10000 Sekunden. iRacing liefert -1 für alle, die nicht in der Führungsrunde sind.
        klassenAbstand: Number.isFinite(r.class_interval) ? r.class_interval : null,
        gesamt: r.finish_position + 1,
        start: r.starting_position >= 0 ? r.starting_position + 1 : null,
        runden: Number(r.laps_complete) || 0,
        besteRunde: r.best_lap_time > 0 ? r.best_lap_time : null,
        incidents: Number(r.incidents) || 0,
        disqualifiziert: /disq/i.test(String(r.reason_out || "")),
      }))
      .sort((a, b) => a.gesamt - b.gesamt);

    return {
      id: String(d.subsession_id),
      start: d.start_time || "",
      strecke: (d.track && d.track.track_name) || "",
      variante: (d.track && d.track.config_name) || "",
      kategorie: d.license_category || "",
      offiziell: !!d.official_session,
      fahrer,
      warnungen,
    };
  }

  // Bricht ab, wenn die Klassen Lücken oder Überschneidungen haben, damit niemand ohne Klasse bleibt.
  function pruefeRegeln(r) {
    if (!Array.isArray(r.klassen) || !r.klassen.length) throw new Error("Regeln: keine Klassen angegeben.");
    if (new Set(r.klassen.map((k) => k.id)).size !== r.klassen.length) throw new Error("Regeln: Klassen-IDs sind nicht eindeutig.");
    const k = [...r.klassen].sort((a, b) => a.min - b.min);
    if (k[0].min !== 0) throw new Error("Regeln: die unterste Klasse muss bei iRating 0 beginnen.");
    k.forEach((x, i) => {
      if (i === k.length - 1) {
        if (x.max != null) throw new Error("Regeln: die oberste Klasse muss nach oben offen sein (max: null).");
      } else if (x.max == null || x.max + 1 !== k[i + 1].min) {
        throw new Error(`Regeln: zwischen ${x.name} und ${k[i + 1].name} gibt es eine Lücke oder Überschneidung.`);
      }
    });
    if (!Array.isArray(r.punkte) || !r.punkte.length) throw new Error("Regeln: keine Punktetabelle angegeben.");
    if (!(r.gewerteteRennen > 0) || r.gewerteteRennen > r.rennenGesamt) throw new Error("Regeln: gewerteteRennen muss zwischen 1 und rennenGesamt liegen.");
    if (!(r.mindestRundenProzent >= 0 && r.mindestRundenProzent <= 100)) throw new Error("Regeln: mindestRundenProzent muss zwischen 0 und 100 liegen.");
  }

  // Eine leere Obergrenze (im Admin nicht ausgefüllt) bedeutet: nach oben offen.
  const klasseFuer = (irating, klassen) => klassen.find((k) => irating >= k.min && (k.max == null || irating <= k.max));

  // Die Klasse wird beim ersten Auftreten festgelegt und gilt die ganze Saison. Einträge in privat.einstufung haben Vorrang.
  function einstufen(rennenListe, regeln, privat, warnungen) {
    const unterste = [...regeln.klassen].sort((a, b) => a.min - b.min)[0];
    // Ohne Klassen zählt keine frühere Einstufung, sie könnte auf eine Klasse zeigen, die es nicht mehr gibt.
    const fest = (!regeln.ohneKlassen && privat && privat.einstufung) || {};
    const map = new Map();
    for (const rennen of rennenListe) {
      for (const f of rennen.fahrer) {
        if (map.has(f.cust)) continue;
        if (fest[f.cust]) {
          const k = regeln.klassen.find((x) => x.id === fest[f.cust]);
          if (!k) throw new Error(`Einstufung: unbekannte Klasse „${fest[f.cust]}“.`);
          map.set(f.cust, { klasse: k.id, irating: f.irating });
        } else if (f.irating > 0) {
          map.set(f.cust, { klasse: klasseFuer(f.irating, regeln.klassen).id, irating: f.irating });
        } else {
          if (!regeln.ohneKlassen) warnungen.push(`${f.name} hat kein iRating in der Datei und wurde vorläufig in ${unterste.name} eingestuft.`);
          map.set(f.cust, { klasse: unterste.id, irating: null });
        }
      }
    }
    return map;
  }

  const punkteFuer = (platz, regeln) => regeln.punkte[platz - 1] ?? (regeln.punkteDanach || 0);

  // Schalter je Season (nachReglement): Wertung nach Reglement 1.3.1, Kapitel 4. Ohne ihn gilt die frühere Rechnung unverändert weiter.
  // Events kennen keine Punkte und bleiben immer bei der früheren Rechnung.
  const istReglement = (regeln) => !!regeln.nachReglement && regeln.typ !== "event";

  // Rennen ohne Punktevergabe. Reglement 4.4: unter 25 % der Renndauer oder zu wenige gemeldete Teilnehmer (Zahl beim Einlesen gemerkt),
  // die Zahl der Starter spielt dort keine Rolle. In der früheren Rechnung zählen die Starter.
  function ohnePunkte(rennen, regeln) {
    if (rennen.ohnePunkte) return true;
    if (!(regeln.mindestStarter > 0)) return false;
    return istReglement(regeln) ? Number.isInteger(rennen.gemeldet) && rennen.gemeldet < regeln.mindestStarter : rennen.fahrer.length < regeln.mindestStarter;
  }

  // Wertet ein Rennen getrennt je Fahrzeugklasse und iRating-Klasse aus. Ergebnis: Map iRacing-ID → Rennwertung.
  function werteRennen(rennen, einstufung, regeln) {
    const ergebnis = new Map();
    const reglement = istReglement(regeln);
    const keinePunkte = ohnePunkte(rennen, regeln);
    // Reglement 4.4: Bei halben Punkten wird nicht gerundet und es gibt keinen Bonus.
    const gerundet = (p) => (reglement ? Math.round(p * 100) / 100 : Math.round(p));
    const mitBonus = !(reglement && rennen.verkuerzt);
    const distanzFaktor = rennen.verkuerzt ? (regeln.punkteVerkuerztProzent ?? 50) / 100 : 1;
    const gruppen = [...new Set(rennen.fahrer.map((f) => f.fahrzeugklasseId))].flatMap((fz) => regeln.klassen.map((klasse) => ({ fz, klasse })));
    for (const { fz, klasse } of gruppen) {
      const starter = rennen.fahrer.filter((f) => f.fahrzeugklasseId === fz && einstufung.get(f.cust).klasse === klasse.id);
      const sieger = starter.find((f) => !f.disqualifiziert);
      // Reglement 4.4: Maßstab für die Mindestrunden ist der Beste der ganzen Fahrzeugklasse, nicht der eigenen Wertungsklasse.
      const massstab = reglement ? rennen.fahrer.find((f) => f.fahrzeugklasseId === fz && !f.disqualifiziert) : sieger;
      const siegerRunden = massstab ? massstab.runden : 0;
      const gewertet = (f) => !f.disqualifiziert && siegerRunden > 0 && f.runden * 100 >= siegerRunden * regeln.mindestRundenProzent;
      const startPlaetze = starter.filter((f) => f.start !== null);
      const pole = startPlaetze.length ? startPlaetze.reduce((a, b) => (b.start < a.start ? b : a)) : null;
      const mitRunde = starter.filter((f) => f.besteRunde !== null);
      const schnellste = mitRunde.length ? mitRunde.reduce((a, b) => (b.besteRunde < a.besteRunde ? b : a)) : null;

      let platz = 0;
      for (const f of starter) {
        const ok = gewertet(f);
        if (ok) platz++;
        // Bonuspunkte gibt es nur für gewertete Fahrer. Fällt der Halter aus, verfällt der Bonus.
        const hatPole = ok && f === pole;
        const hatRunde = ok && f === schnellste;
        const basis = ok ? gerundet(punkteFuer(platz, regeln) * distanzFaktor) : 0;
        ergebnis.set(f.cust, {
          klasse: klasse.id,
          fahrzeugklasse: fz,
          platz: ok ? platz : null,
          status: f.disqualifiziert ? "DSQ" : ok ? "OK" : "DNF",
          punkte: keinePunkte ? 0 : basis + (hatPole && mitBonus ? regeln.bonusPole || 0 : 0) + (hatRunde && mitBonus ? regeln.bonusSchnellsteRunde || 0 : 0),
          pole: hatPole,
          schnellsteRunde: hatRunde,
          runden: f.runden,
          incidents: f.incidents,
          zeitstrafe: f.zeitstrafe || 0,
        });
      }
    }
    return ergebnis;
  }

  // Wendet Disqualifikationen und Zeitstrafen der Rennleitung auf eine Kopie des Rennens an.
  // Zeitstrafen verschieben Fahrer innerhalb ihrer Fahrzeugklasse. Überrundete haben keinen Zeitabstand und bleiben, wo sie sind.
  function wendeEntscheidungenAn(rennen, privat, warnungen) {
    const zuRennen = (liste) => ((privat && liste) || []).filter((x) => String(x.rennen) === rennen.id);
    const dsq = new Set(zuRennen(privat && privat.disqualifikationen).map((x) => String(x.cust)));
    const zeiten = new Map();
    zuRennen(privat && privat.zeitstrafen).forEach((x) => zeiten.set(String(x.cust), (zeiten.get(String(x.cust)) || 0) + Math.abs(Number(x.sekunden) || 0)));
    if (!dsq.size && !zeiten.size) return rennen;
    const fahrer = rennen.fahrer.map((f) => ({ ...f, disqualifiziert: f.disqualifiziert || dsq.has(f.cust) }));
    for (const fz of new Set(fahrer.map((f) => f.fahrzeugklasseId))) {
      const gruppe = fahrer.filter((f) => f.fahrzeugklasseId === fz);
      if (!gruppe.some((f) => zeiten.has(f.cust))) continue;
      const wertbar = gruppe.filter((f) => f.klassenAbstand !== null && f.klassenAbstand >= 0);
      gruppe.filter((f) => zeiten.has(f.cust) && !wertbar.includes(f)).forEach((f) => warnungen.push(`Zeitstrafe für ${f.name} wurde nicht angewendet, weil der Fahrer nicht in der Führungsrunde war. Bitte stattdessen Strafpunkte vergeben.`));
      const plaetze = wertbar.map((f) => f.gesamt);
      const effektiv = (f) => f.klassenAbstand + (zeiten.get(f.cust) || 0) * 10000;
      wertbar.forEach((f) => { if (zeiten.has(f.cust)) f.zeitstrafe = zeiten.get(f.cust); });
      [...wertbar].sort((a, b) => effektiv(a) - effektiv(b) || a.gesamt - b.gesamt).forEach((f, i) => { f.gesamt = plaetze[i]; });
    }
    return { ...rennen, fahrer: fahrer.sort((a, b) => a.gesamt - b.gesamt) };
  }

  /* ---------- Fahrerkarte, Rennbericht und Titelkampf: alles wird aus den Ergebnisdateien abgeleitet ---------- */

  // Ab so vielen Rennen ist das Gesamtrating aussagekräftig genug, um es zu zeigen.
  const RATING_MIN_RENNEN = 3;
  const skala = (w) => Math.round(Math.min(99, Math.max(40, w)));
  const schnitt = (l) => l.reduce((t, x) => t + x, 0) / l.length;

  // Vergleichswerte eines Rennens innerhalb der Fahrzeugklasse. Map iRacing-ID → Kennzahlen.
  function rennKennzahlen(rennen) {
    const map = new Map();
    for (const fz of new Set(rennen.fahrer.map((f) => f.fahrzeugklasseId))) {
      const feld = rennen.fahrer.filter((f) => f.fahrzeugklasseId === fz);
      const zielListe = [...feld.filter((f) => !f.disqualifiziert), ...feld.filter((f) => f.disqualifiziert)];
      const startListe = feld.filter((f) => f.start !== null).sort((a, b) => a.start - b.start);
      const mitRunde = feld.filter((f) => !f.disqualifiziert && f.besteRunde !== null);
      // Ohne zweite Rundenzeit gibt es nichts zu vergleichen.
      const bestzeit = mitRunde.length > 1 ? Math.min(...mitRunde.map((f) => f.besteRunde)) : null;
      zielListe.forEach((f, ziel) => {
        const start = startListe.indexOf(f);
        map.set(f.cust, {
          startRang: start >= 0 ? start + 1 : null,
          zielRang: ziel + 1,
          aufgeholt: start >= 0 ? start - ziel : null,
          startAnteil: start >= 0 && startListe.length > 1 ? start / (startListe.length - 1) : null,
          zielAnteil: feld.length > 1 ? ziel / (feld.length - 1) : null,
          speedAbstand: bestzeit !== null && f.besteRunde !== null ? (f.besteRunde / bestzeit - 1) * 100 : null,
        });
      });
    }
    return map;
  }

  // Automatischer Rennbericht je Fahrzeugklasse
  function rennBericht(rennen, wertung, kennzahlen, fahrzeugklassen) {
    return fahrzeugklassen.map((fz) => {
      const feld = rennen.fahrer.filter((f) => f.fahrzeugklasseId === fz.id);
      const gewertet = feld.filter((f) => wertung.get(f.cust).status === "OK");
      if (!gewertet.length) return null;
      // reduce behält bei Gleichstand den Fahrer, der weiter vorn angekommen ist.
      const gewinne = gewertet.filter((f) => kennzahlen.get(f.cust).aufgeholt > 0);
      const aufholer = gewinne.length ? gewinne.reduce((a, b) => (kennzahlen.get(b.cust).aufgeholt > kennzahlen.get(a.cust).aufgeholt ? b : a)) : null;
      const mitRunde = feld.filter((f) => !f.disqualifiziert && f.besteRunde !== null);
      const schnellste = mitRunde.length ? mitRunde.reduce((a, b) => (b.besteRunde < a.besteRunde ? b : a)) : null;
      const sauberster = gewertet.reduce((a, b) => (b.incidents < a.incidents ? b : a));
      return {
        fahrzeugklasse: fz.name,
        starter: feld.length,
        podium: gewertet.slice(0, 3).map((f) => f.name),
        aufholer: aufholer ? { name: aufholer.name, plaetze: kennzahlen.get(aufholer.cust).aufgeholt } : null,
        schnellste: schnellste ? { name: schnellste.name, zeit: schnellste.besteRunde } : null,
        sauberster: { name: sauberster.name, incidents: sauberster.incidents },
      };
    }).filter(Boolean);
  }

  // Vollständiges Ergebnis eines Rennens je Fahrzeugklasse, mit Wertung in der eigenen Klasse und in der Gesamtwertung.
  function rennErgebnis(rennen, wertung, wertungGesamt, kennzahlen, fahrzeugklassen, klassenPlatz, strafeVon, gaeste, klassenId) {
    const ohneWertung = { platz: null, status: "GAST", punkte: 0, pole: false, schnellsteRunde: false };
    return fahrzeugklassen.filter((fz) => [...rennen.fahrer, ...gaeste].some((f) => f.fahrzeugklasseId === fz.id)).map((fz) => {
      const feld = rennen.fahrer.filter((f) => f.fahrzeugklasseId === fz.id);
      // Der Abstand gilt nach Zeitstrafen und bezieht sich auf den Sieger nach Entscheidung der Rennleitung.
      const effektiv = (f) => (!f.disqualifiziert && f.klassenAbstand !== null && f.klassenAbstand >= 0 ? f.klassenAbstand + (f.zeitstrafe || 0) * 10000 : null);
      const werte = feld.map(effektiv).filter((w) => w !== null);
      const basis = werte.length ? Math.min(...werte) : 0;
      const kurz = (w) => ({ platz: w.platz, status: w.status, punkte: w.punkte, pole: w.pole, schnellsteRunde: w.schnellsteRunde });
      const zeilen = feld.map((f) => {
        const z = kennzahlen.get(f.cust);
        const platz = klassenPlatz.get(`${fz.id}:${f.cust}`);
        return {
          name: f.name,
          ...(platz.pid ? { pid: platz.pid } : {}),
          klasse: platz.id,
          klassenPos: platz.pos,
          start: z.startRang,
          ziel: z.zielRang,
          abstand: effektiv(f) === null ? null : effektiv(f) - basis,
          runden: f.runden,
          besteRunde: f.besteRunde,
          incidents: f.incidents,
          gesamt: kurz(wertungGesamt.get(f.cust)),
          wertung: kurz(wertung.get(f.cust)),
          strafe: strafeVon(f.cust),
          zeitstrafe: f.zeitstrafe || 0,
        };
      }).sort((a, b) => a.ziel - b.ziel);
      // Gäste stehen am Ende, ohne Platz und ohne Punkte.
      gaeste.filter((f) => f.fahrzeugklasseId === fz.id).forEach((f) => zeilen.push({ name: f.name, gast: true, klasse: klassenId(fz.id, f.cust), start: null, ziel: null, abstand: null, runden: f.runden, besteRunde: f.besteRunde, incidents: f.incidents, gesamt: ohneWertung, wertung: ohneWertung, strafe: 0, zeitstrafe: 0 }));
      return { fahrzeugId: fz.id, fahrzeugklasse: fz.name, zeilen };
    });
  }

  // Längste Folge von Rennen, die die Bedingung erfüllen. Ein ausgelassenes Rennen beendet die Folge.
  function laengsteFolge(rennen, bedingung) {
    let beste = 0;
    let aktuell = 0;
    for (const r of rennen) {
      aktuell = r && bedingung(r) ? aktuell + 1 : 0;
      beste = Math.max(beste, aktuell);
    }
    return beste;
  }

  function fahrerKarte(rennen, kennzahlen, strafpunkte) {
    const gefahren = rennen.map((r, i) => r && { r, z: kennzahlen[i].get(r.cust) }).filter(Boolean);
    const abstaende = gefahren.map((x) => x.z.speedAbstand).filter((x) => x !== null);
    const runden = gefahren.reduce((t, x) => t + x.r.runden, 0);
    const incidents = gefahren.reduce((t, x) => t + x.r.incidents, 0);
    const dsq = gefahren.filter((x) => x.r.status === "DSQ").length;
    const zeitstrafen = gefahren.filter((x) => x.r.zeitstrafe).length;
    // Entscheidungen der Rennleitung kosten Sauberkeit, auch wenn die Incidents niedrig waren.
    const abzug = Math.min(25, strafpunkte + dsq * 5 + zeitstrafen * 2);
    const racecraftWerte = gefahren.filter((x) => x.z.startAnteil !== null && x.z.zielAnteil !== null).map(({ z }) => skala(52 + 55 * (z.startAnteil - z.zielAnteil) + 40 * (1 - z.zielAnteil)));
    // Ein Ausfall zählt wie der letzte Platz.
    const zielWerte = gefahren.filter((x) => x.z.zielAnteil !== null).map((x) => (x.r.status === "OK" ? x.z.zielAnteil : 1));
    const mittel = zielWerte.length ? schnitt(zielWerte) : 0;

    const speed = abstaende.length ? skala(99 - 13 * schnitt(abstaende)) : null;
    const sauberkeit = runden > 0 ? skala(99 - 120 * (incidents / runden) - abzug) : null;
    const racecraft = racecraftWerte.length ? skala(schnitt(racecraftWerte)) : null;
    const konstanz = zielWerte.length >= 2 ? skala(99 - 200 * Math.sqrt(schnitt(zielWerte.map((w) => (w - mittel) ** 2)))) : null;
    const vollstaendig = gefahren.length >= RATING_MIN_RENNEN && [speed, sauberkeit, racecraft, konstanz].every((w) => w !== null);

    const abzeichen = [];
    const hattricks = gefahren.filter((x) => x.r.platz === 1 && x.r.pole && x.r.schnellsteRunde).length;
    if (hattricks) abzeichen.push({ art: "hattrick", text: hattricks > 1 ? `${hattricks}× Hattrick` : "Hattrick" });
    const siegesserie = laengsteFolge(rennen, (r) => r.platz === 1);
    if (siegesserie >= 3) abzeichen.push({ art: "siege", text: `${siegesserie} Siege in Folge` });
    const podeste = laengsteFolge(rennen, (r) => r.platz !== null && r.platz <= 3);
    if (podeste >= 3 && podeste > siegesserie) abzeichen.push({ art: "podest", text: `${podeste}× Podest in Folge` });
    const sauber = gefahren.filter((x) => x.r.status === "OK" && x.r.incidents === 0).length;
    if (sauber >= 2) abzeichen.push({ art: "sauber", text: `${sauber}× sauber` });
    const comeback = Math.max(0, ...gefahren.filter((x) => x.r.status === "OK").map((x) => x.z.aufgeholt || 0));
    if (comeback >= 5) abzeichen.push({ art: "comeback", text: `Comeback +${comeback}` });
    if (gefahren.length >= RATING_MIN_RENNEN && gefahren.length === rennen.length && gefahren.every((x) => x.r.status === "OK")) abzeichen.push({ art: "ziel", text: "Immer im Ziel" });

    return {
      rating: vollstaendig ? Math.round(0.35 * speed + 0.25 * sauberkeit + 0.25 * racecraft + 0.15 * konstanz) : null,
      speed, sauberkeit, racecraft, konstanz,
      rennen: gefahren.length,
      podien: gefahren.filter((x) => x.r.platz !== null && x.r.platz <= 3).length,
      ausfaelle: gefahren.filter((x) => x.r.status !== "OK").length,
      abzeichen,
    };
  }

  // Titelkampf einer Wertung. Jede Aussage gilt nach aktuellem Stand mathematisch, auch mit Streichergebnissen.
  // Ein neu einsteigender Fahrer wird mitgerechnet, damit niemand zu früh zum Meister erklärt wird.
  // bilanzen: nur bei Wertung nach Reglement, je Tabellenzeile die gewerteten Rennen (auch verpasste) mit Punkten und Streichverbot.
  function titelStand(fahrer, regeln, rest, bilanzen) {
    if (!fahrer.length) return;
    const nachReglement = (f, neu) => {
      const kuenftig = [...neu, ...Array.from({ length: Math.max(0, rest - neu.length) }, () => 0)].map((punkte) => ({ punkte }));
      const alle = [...(bilanzen.get(f) || bilanzen.leer), ...kuenftig];
      const weg = alle.filter((x) => !x.fest).map((x) => x.punkte).sort((a, b) => a - b).slice(0, streicherZahl(regeln));
      return alle.reduce((t, x) => t + x.punkte, 0) - weg.reduce((t, p) => t + p, 0);
    };
    const punkteAus = (f, neu) => bilanzen ? nachReglement(f, neu) : [...f.rennen.filter(Boolean).map((r) => r.punkte), ...neu].sort((a, b) => b - a).slice(0, regeln.gewerteteRennen).reduce((t, p) => t + p, 0) - f.strafpunkte;
    const mal = (n, wert) => Array.from({ length: Math.max(0, n) }, () => wert);
    const bonus = (regeln.bonusPole || 0) + (regeln.bonusSchnellsteRunde || 0);
    const sieg = punkteFuer(1, regeln);
    const zweiter = punkteFuer(2, regeln);
    const maximal = sieg + bonus;
    const anzahl = fahrer.length;
    const tabellenplaetze = regeln.punkte.length;
    const erster = fahrer[0];
    const neuling = { rennen: [], strafpunkte: 0 };
    const rivalen = (f) => [...fahrer.filter((x) => x !== f), neuling];
    fahrer.forEach((f) => { f.titel = { status: "", text: "", maxEnde: punkteAus(f, mal(rest, maximal)) }; });

    if (rest <= 0) {
      // Reglement 4.6: Bei völligem Gleichstand teilen sich Fahrer den Platz, dann auch den Titel.
      fahrer.filter((f) => f.pos === 1).forEach((f) => { f.titel = { ...f.titel, status: "meister", text: "Meister" }; });
      return;
    }
    // Wer alle restlichen Rennen ohne Bonus gewinnt, darf von niemandem mehr eingeholt werden, der immer Zweiter mit vollem Bonus wird.
    const inEigenerHand = (f) => {
      const eigene = punkteAus(f, mal(rest, sieg));
      return rivalen(f).every((r) => eigene > punkteAus(r, mal(rest, zweiter + bonus)));
    };

    fahrer.forEach((f) => {
      if (f === erster) {
        if (rivalen(f).every((r) => punkteAus(r, mal(rest, maximal)) < punkteAus(f, []))) { f.titel.status = "meister"; f.titel.text = "Meister"; return; }
        // Matchball: der schlechteste Platz im nächsten Rennen, mit dem kein Rivale mehr vorbeikommt, ohne Bonus für den Führenden.
        for (let platz = tabellenplaetze; platz >= 1; platz--) {
          const eigene = punkteAus(f, [punkteFuer(platz, regeln)]);
          const naechstes = platz === 1 ? zweiter + bonus : maximal;
          if (rivalen(f).every((r) => eigene > punkteAus(r, [naechstes, ...mal(rest - 1, maximal)]))) {
            const noetig = Math.min(platz, anzahl);
            f.titel.status = "matchball";
            f.titel.text = noetig === 1 ? "Titel mit einem Sieg sicher" : `Titel mit P${noetig} sicher`;
            return;
          }
        }
        if (inEigenerHand(f)) { f.titel.status = "eigen"; f.titel.text = "Titel in eigener Hand"; return; }
        f.titel.status = "fuehrt"; f.titel.text = "Führt die Wertung an";
        return;
      }
      if (f.titel.maxEnde < erster.punkte) { f.titel.status = "raus"; f.titel.text = "Titel nicht mehr möglich"; return; }
      if (inEigenerHand(f)) { f.titel.status = "eigen"; f.titel.text = rest === 1 ? "Mit einem Sieg Meister" : "Titel in eigener Hand"; return; }
      f.titel.status = "hilfe";
      // Der schlechteste Platz im nächsten Rennen, mit dem der Titel überhaupt noch erreichbar bleibt.
      let platz = tabellenplaetze;
      while (platz > 1 && punkteAus(f, [punkteFuer(platz, regeln) + bonus, ...mal(rest - 1, maximal)]) < erster.punkte) platz--;
      f.titel.text = platz === 1 ? "Braucht einen Sieg" : platz < Math.min(tabellenplaetze, anzahl) ? `Braucht mindestens P${platz}` : "Noch im Titelrennen";
    });
  }

  const streicherZahl = (regeln) => Math.max(0, regeln.rennenGesamt - regeln.gewerteteRennen);

  // Reglement 4.6: mehr erste Plätze, zweite Plätze usw. ohne Streichergebnisse, dann der Platz im letzten gewerteten Rennen
  // (auch wenn es gestrichen ist). Ist auch das gleich, ergibt sich 0: beide belegen denselben Platz.
  function vergleicheReglement(a, b, letztes) {
    if (b.punkte !== a.punkte) return b.punkte - a.punkte;
    const anzahl = (s, p) => s.rennen.filter((r) => r && r.platz === p && !r.gestrichen && !r.ohneWertung).length;
    const maxPlatz = Math.max(1, ...[a, b].flatMap((s) => s.rennen.map((r) => (r && r.platz) || 0)));
    for (let p = 1; p <= maxPlatz; p++) {
      const d = anzahl(b, p) - anzahl(a, p);
      if (d) return d;
    }
    const wert = (s) => (letztes >= 0 && s.rennen[letztes] && s.rennen[letztes].platz) || 9999;
    return wert(a) - wert(b);
  }

  // Reihenfolge bei Punktgleichheit: mehr Siege, mehr zweite Plätze usw., dann das bessere jüngste Rennen.
  function vergleiche(a, b, anzahlRennen) {
    if (b.punkte !== a.punkte) return b.punkte - a.punkte;
    const anzahl = (s, p) => s.rennen.filter((r) => r && r.platz === p).length;
    const maxPlatz = Math.max(1, ...[a, b].flatMap((s) => s.rennen.map((r) => (r && r.platz) || 0)));
    for (let p = 1; p <= maxPlatz; p++) {
      const d = anzahl(b, p) - anzahl(a, p);
      if (d) return d;
    }
    const wert = (s, i) => (s.rennen[i] && s.rennen[i].platz) || Infinity;
    for (let i = anzahlRennen - 1; i >= 0; i--) {
      if (wert(a, i) !== wert(b, i)) return wert(a, i) < wert(b, i) ? -1 : 1;
    }
    return a.name.localeCompare(b.name, "de");
  }

  // Berechnet die Tabellen. Die Rückgabe enthält keine iRacing-IDs und kann öffentlich gespeichert werden.
  function berechneTabelle(rennenEingabe, regeln, privat) {
    pruefeRegeln(regeln);
    const warnungen = rennenEingabe.flatMap((r) => r.warnungen || []);
    const ids = rennenEingabe.map((r) => r.id);
    if (new Set(ids).size !== ids.length) throw new Error("Ein Rennen wurde doppelt angegeben.");
    if (rennenEingabe.length > regeln.rennenGesamt) warnungen.push(`Es sind mehr Rennen angegeben (${rennenEingabe.length}) als die Saison vorsieht (${regeln.rennenGesamt}).`);
    for (const r of rennenEingabe) {
      if (r.offiziell) warnungen.push(`Rennen ${r.id} ist ein offizielles iRacing-Rennen und keine Ligasession.`);
      if (!regeln.ohneKlassen && regeln.kategorie && r.kategorie !== regeln.kategorie) warnungen.push(`Rennen ${r.id} hat die Kategorie ${r.kategorie || "unbekannt"} statt ${regeln.kategorie}, das iRating stammt also aus einer anderen Wertung.`);
    }
    const rennenListe = [...rennenEingabe].sort((a, b) => String(a.start).localeCompare(String(b.start))).map((r) => wendeEntscheidungenAn(r, privat, warnungen));
    const einstufung = einstufen(rennenListe, regeln, privat, warnungen);
    // Gäste bleiben im Rennergebnis sichtbar, gewertet wird aber so, als wären sie nicht gefahren.
    const wertbar = rennenListe.map((r) => ({ ...r, fahrer: r.fahrer.filter((f) => !f.gast) }));
    const wertungen = wertbar.map((r) => werteRennen(r, einstufung, regeln));
    const reglement = istReglement(regeln);
    const zaehlt = wertbar.map((r) => !reglement || !ohnePunkte(r, regeln));
    const rest = Math.max(0, regeln.rennenGesamt - rennenListe.length);
    // Gestrichen wird erst am Saisonende (Reglement 4.5). Fallen Rennen aus, beendet der Status der Season sie.
    const saisonEnde = rest === 0 || regeln.status === "beendet";
    const restRennen = reglement && saisonEnde ? 0 : rest;
    const kennzahlen = wertbar.map(rennKennzahlen);

    const strafen = new Map();
    for (const s of (privat && privat.strafen) || []) {
      const idx = rennenListe.findIndex((r) => r.id === String(s.rennen));
      if (idx < 0 || !wertungen[idx].has(String(s.cust))) { warnungen.push(`Strafe für Rennen ${s.rennen} konnte keinem Fahrer zugeordnet werden.`); continue; }
      const key = `${idx}:${s.cust}`;
      strafen.set(key, (strafen.get(key) || 0) + Math.abs(Number(s.punkte) || 0));
    }

    // Rennen, in denen ein Fahrer wegen Rennsperre oder offenem Pflichtgespräch nicht starten durfte. Sie sind kein Streichergebnis.
    const nichtStartberechtigt = new Set(((privat && privat.rennsperren) || []).map((s) => `${rennenListe.findIndex((r) => r.id === String(s.rennen))}:${s.cust}`));

    const namen = new Map();
    rennenListe.forEach((r) => r.fahrer.forEach((f) => namen.set(f.cust, f.name)));

    // Fahrzeugklassen in der Reihenfolge ihres ersten Auftretens. Da der Zieleinlauf sortiert ist, steht die schnellere vorn.
    const fahrzeugklassen = [];
    const fahrzeugeJeFahrer = new Map();
    rennenListe.forEach((r) => r.fahrer.forEach((f) => {
      if (!fahrzeugklassen.some((x) => x.id === f.fahrzeugklasseId)) {
        fahrzeugklassen.push({ id: f.fahrzeugklasseId, name: (regeln.fahrzeugklassenNamen || {})[f.fahrzeugklasseName] || f.fahrzeugklasseName || f.fahrzeugklasseId });
      }
      if (!fahrzeugeJeFahrer.has(f.cust)) fahrzeugeJeFahrer.set(f.cust, new Set());
      fahrzeugeJeFahrer.get(f.cust).add(f.fahrzeugklasseId);
    }));
    fahrzeugeJeFahrer.forEach((set, cust) => {
      if (set.size > 1) warnungen.push(reglement ? `${namen.get(cust)} ist in ${set.size} Fahrzeugklassen gestartet. Gewertet wird die zuletzt gefahrene, die Punkte aus der früheren verfallen (Reglement 6.4).` : `${namen.get(cust)} ist in ${set.size} Fahrzeugklassen gestartet und wird in jeder getrennt gewertet.`);
    });
    // Reglement 6.4: Nach einem Wechsel zählt nur noch die Fahrzeugklasse des letzten Starts.
    const aktuelleFz = new Map();
    wertbar.forEach((r) => r.fahrer.forEach((f) => aktuelleFz.set(f.cust, f.fahrzeugklasseId)));
    const inWertung = (cust, fzId) => !reglement || aktuelleFz.get(cust) === fzId;
    const mehrere = fahrzeugklassen.length > 1;

    // Eine Saisonzeile eines Fahrers in einer Wertung
    const saisonZeile = (cust, irating, alleWertungen, fzId) => {
      const rennen = alleWertungen.map((w, i) => {
        const r = w.get(cust);
        if (!r || r.fahrzeugklasse !== fzId) return null;
        return { cust, platz: r.platz, status: r.status, punkte: r.punkte, pole: r.pole, schnellsteRunde: r.schnellsteRunde, strafe: strafen.get(`${i}:${cust}`) || 0, gestrichen: false, runden: r.runden, incidents: r.incidents, zeitstrafe: r.zeitstrafe };
      });
      const strafSumme = () => rennen.reduce((t, r) => t + (r ? r.strafe : 0), 0);
      let bilanz = null;
      let summe;
      if (reglement) {
        rennen.forEach((r, i) => { if (r && !zaehlt[i]) r.ohneWertung = true; });
        // Verpasste Rennen zählen mit null Punkten. Disqualifikation und Rennsperre lassen sich nicht streichen.
        bilanz = alleWertungen.map((w, i) => ({ i, r: rennen[i], punkte: rennen[i] ? rennen[i].punkte : 0, fest: (!!w.get(cust) && w.get(cust).status === "DSQ") || nichtStartberechtigt.has(`${i}:${cust}`) })).filter((x) => zaehlt[x.i]);
        // Reglement 4.5 bei gleichen Punkten: erst ein verpasstes Rennen, dann die schlechtere Platzierung, dann das frühere.
        const weg = !saisonEnde ? [] : bilanz.filter((x) => !x.fest).sort((a, b) => a.punkte - b.punkte || !!a.r - !!b.r || ((b.r && b.r.platz) || 9999) - ((a.r && a.r.platz) || 9999) || a.i - b.i).slice(0, streicherZahl(regeln));
        weg.forEach((x) => { if (x.r) x.r.gestrichen = true; });
        summe = bilanz.reduce((t, x) => t + x.punkte, 0) - weg.reduce((t, x) => t + x.punkte, 0);
      } else {
      // Beste Rennen zählen. Bei gleichen Punkten bleibt das jüngere Rennen in der Wertung.
      const gefahren = rennen.map((r, i) => ({ r, i })).filter((x) => x.r).sort((a, b) => b.r.punkte - a.r.punkte || b.i - a.i);
      gefahren.slice(regeln.gewerteteRennen).forEach((x) => { x.r.gestrichen = true; });
      summe = gefahren.slice(0, regeln.gewerteteRennen).reduce((t, x) => t + x.r.punkte, 0);
      }
      // Frühere Rechnung: Strafpunkte werden immer abgezogen, auch wenn das Rennen gestrichen wurde.
      // Reglement 8.5: Sie stehen nur auf dem Strafpunktekonto und ändern die Meisterschaftspunkte nicht.
      const strafpunkte = rennen.reduce((t, r) => t + (r ? r.strafe : 0), 0);
      const runden = rennen.reduce((t, r) => t + (r ? r.runden : 0), 0);
      const incidents = rennen.reduce((t, r) => t + (r ? r.incidents : 0), 0);
      return {
        zeile: {
          name: namen.get(cust),
          // Anonyme Kennung für die öffentliche Profilseite, die der Server mitgibt. Die iRacing-ID selbst bleibt privat.
          ...(privat && privat.pid ? { pid: privat.pid(cust) } : {}),
          irating,
          rennen: rennen.map((r) => r && { platz: r.platz, status: r.status, punkte: r.punkte, pole: r.pole, schnellsteRunde: r.schnellsteRunde, strafe: r.strafe, gestrichen: r.gestrichen, zeitstrafe: r.zeitstrafe, ...(r.ohneWertung ? { ohneWertung: true } : {}) }),
          siege: rennen.filter((r) => r && r.platz === 1 && !r.ohneWertung).length,
          strafpunkte,
          punkte: reglement ? summe : summe - strafpunkte,
          incidentsProRunde: runden > 0 ? Math.round((incidents / runden) * 100) / 100 : null,
        },
        rennen,
        bilanz,
      };
    };
    // Sortiert die Zeilen einer Wertung und vergibt die Plätze, nach Reglement bei völligem Gleichstand denselben.
    const letztesGewertete = zaehlt.lastIndexOf(true);
    const platzieren = (reihen) => {
      const vgl = (a, b) => (reglement ? vergleicheReglement(a, b, letztesGewertete) : vergleiche(a, b, rennenListe.length));
      reihen.sort((a, b) => vgl(a.zeile, b.zeile) || a.zeile.name.localeCompare(b.zeile.name, "de"));
      reihen.forEach((x, i) => { x.zeile.pos = reglement && i && vgl(reihen[i - 1].zeile, x.zeile) === 0 ? reihen[i - 1].zeile.pos : i + 1; });
    };

    // Platz jedes Fahrers in seiner Klasse, damit Gesamtwertung und Rennergebnis auf die richtige Fahrerkarte zeigen
    const klassenPlatz = new Map();
    const klassen = fahrzeugklassen.flatMap((fz) => regeln.klassen.map((k) => {
      const id = mehrere ? `${fz.id}-${k.id}` : k.id;
      // Ohne iRating-Klassen heißt die Wertung einfach wie die Fahrzeugklasse.
      const name = regeln.ohneKlassen ? fz.name : mehrere ? `${fz.name} ${k.name}` : k.name;
      const inGruppe = (r) => r && r.fahrzeugklasse === fz.id;
      const reihen = [...einstufung.entries()].filter(([cust, e]) => e.klasse === k.id && inWertung(cust, fz.id) && wertungen.some((w) => inGruppe(w.get(cust)))).map(([cust, e]) => {
        const { zeile, rennen, bilanz } = saisonZeile(cust, e.irating, wertungen, fz.id);
        zeile.karte = fahrerKarte(rennen, kennzahlen, zeile.strafpunkte);
        return { cust, zeile, bilanz };
      });
      platzieren(reihen);
      reihen.forEach((x) => klassenPlatz.set(`${fz.id}:${x.cust}`, { id, name, pos: x.zeile.pos, pid: x.zeile.pid }));
      const fahrer = reihen.map((x) => x.zeile);
      let bilanzen = null;
      if (reglement) {
        bilanzen = new Map(reihen.map((x) => [x.zeile, x.bilanz]));
        bilanzen.leer = zaehlt.filter(Boolean).map(() => ({ punkte: 0 }));
      }
      titelStand(fahrer, regeln, restRennen, bilanzen);
      return { id, name, ...(regeln.ohneKlassen ? { offen: true } : {}), ...(k.farbe ? { farbe: k.farbe } : {}), fahrzeugId: fz.id, fahrzeugklasse: fz.name, min: k.min, max: k.max, fahrer };
    }));

    // Nach einem Klassenwechsel fehlt der Fahrer in der alten Tabelle, im Rennergebnis von damals bleibt er in seiner Klasse sichtbar.
    if (reglement) wertbar.forEach((r) => r.fahrer.forEach((f) => {
      const key = `${f.fahrzeugklasseId}:${f.cust}`;
      if (klassenPlatz.has(key)) return;
      const k = regeln.klassen.find((x) => x.id === einstufung.get(f.cust).klasse);
      klassenPlatz.set(key, { id: mehrere ? `${f.fahrzeugklasseId}-${k.id}` : k.id, name: k.name, pos: null, ...(privat && privat.pid ? { pid: privat.pid(f.cust) } : {}) });
    }));

    // Gesamtwertung: eigene Punkte nach dem Zieleinlauf der ganzen Fahrzeugklasse, weil jede Fahrerklasse sonst ihre eigenen Siegpunkte vergibt.
    // Reglement 4.2 und 4.3: eigene Punktetabelle und kein Bonus.
    const regelnGesamt = { ...regeln, klassen: [{ id: "gesamt", name: "Gesamt", min: 0, max: null }], ...(reglement ? { punkte: (regeln.punkteGesamt || []).length ? regeln.punkteGesamt : regeln.punkte, punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0 } : {}) };
    const einstufungGesamt = new Map([...einstufung].map(([cust, e]) => [cust, { ...e, klasse: "gesamt" }]));
    const wertungenGesamt = wertbar.map((r) => werteRennen(r, einstufungGesamt, regelnGesamt));
    const klassenId = (fz, cust) => (mehrere ? `${fz}-${einstufung.get(cust).klasse}` : einstufung.get(cust).klasse);
    const gesamt = regeln.klassen.length < 2 ? [] : fahrzeugklassen.map((fz) => {
      const reihen = [...einstufung.entries()].filter(([cust]) => inWertung(cust, fz.id) && wertungenGesamt.some((w) => w.get(cust) && w.get(cust).fahrzeugklasse === fz.id)).map(([cust, e]) => ({ cust, zeile: saisonZeile(cust, e.irating, wertungenGesamt, fz.id).zeile }));
      platzieren(reihen);
      const fahrer = reihen.map((x) => {
        const platz = klassenPlatz.get(`${fz.id}:${x.cust}`);
        return { ...x.zeile, klasse: { id: platz.id, name: platz.name }, klassenPos: platz.pos };
      });
      return { id: `gesamt-${fz.id}`, name: mehrere ? `${fz.name} Gesamt` : "Gesamt", gesamt: true, fahrzeugId: fz.id, fahrzeugklasse: fz.name, fahrer };
    });

    return {
      saison: regeln.saison,
      rennenGesamt: regeln.rennenGesamt,
      gewerteteRennen: regeln.gewerteteRennen,
      ...(reglement ? { reglement: true } : {}),
      restRennen,
      maxProRennen: punkteFuer(1, regeln) + (regeln.bonusPole || 0) + (regeln.bonusSchnellsteRunde || 0),
      rennen: rennenListe.map((r, i) => ({ nr: i + 1, strecke: r.strecke, variante: r.variante, start: r.start, ...(reglement && !zaehlt[i] ? { wertung: "keine" } : reglement && r.verkuerzt ? { wertung: "halb" } : {}), bericht: rennBericht(wertbar[i], wertungen[i], kennzahlen[i], fahrzeugklassen), ergebnisse: rennErgebnis(wertbar[i], wertungen[i], wertungenGesamt[i], kennzahlen[i], fahrzeugklassen, klassenPlatz, (cust) => strafen.get(`${i}:${cust}`) || 0, r.fahrer.filter((f) => f.gast), klassenId) })),
      klassen,
      gesamt,
      warnungen,
    };
  }

  return { leseErgebnis, pruefeRegeln, klasseFuer, berechneTabelle };
});
