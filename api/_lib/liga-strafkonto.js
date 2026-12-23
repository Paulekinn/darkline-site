// Strafpunktekonto je Fahrer und Season (Reglement 8.5). Es wird immer aus den gespeicherten Strafen und Urteilen berechnet,
// nichts davon wird extra gespeichert. So stimmt es auch, wenn ein Urteil später geändert oder eine Strafe gelöscht wird.
//   Strafpunkte zählen wie eingetragen, die erste Verwarnung der Season ist frei, jede weitere bringt einen Punkt.
//   Zeitstrafen und Disqualifikationen bringen die Punkte aus der Tabelle in Anlage A.
//   Eine verbüßte Rennsperre löscht alle Punkte bis zu dem Eintrag, mit dem die Grenze erreicht wurde. Spätere Punkte bleiben.
// Seasons ohne „Wertung nach Reglement“ zählen wie früher nur die eingetragenen Strafpunkte.

// Punkte aus Anlage A. Steht die genaue Sekundenzahl nicht in der Tabelle, gilt die nächstkleinere Stufe.
function punkteAusKatalog(katalog, typ, sekunden) {
  const liste = (katalog && katalog.strafpunkte) || [];
  if (typ === "dsq") return Number((liste.find((x) => /^(DQ|DSQ|Disqualifikation)$/i.test(String(x.strafe).trim())) || {}).punkte) || 0;
  const stufen = liste.map((x) => ({ s: Number((/^0*(\d+)\s*(?:s|Sek\.?)\s*Zeitstrafe$/i.exec(String(x.strafe).trim()) || [])[1]), punkte: Number(x.punkte) || 0 })).filter((x) => x.s > 0 && x.s <= sekunden);
  return stufen.length ? stufen.reduce((a, b) => (b.s > a.s ? b : a)).punkte : 0;
}

// ergebnisse: eingelesene Rennen, für Rennen und Datum der Einträge. Rückgabe nur für Fahrer mit Einträgen, höchster Stand zuerst.
function konten(serie, privat, reports, katalog, ergebnisse = []) {
  if (serie.typ === "event") return [];
  const reglement = !!serie.nachReglement;
  const grenze = serie.strafpunkteGrenze > 0 ? serie.strafpunkteGrenze : 0;
  const rennen = new Map(ergebnisse.map((e) => [String(e.id), e]));
  const zuReport = new Map(reports.map((r) => [r.id, r]));
  const p = privat || {};
  const je = new Map();
  const dazu = (typ, s, zeit, extra = {}) => {
    const cust = String(s.cust || "");
    if (!cust) return;
    const e = rennen.get(String(s.rennen));
    // Von Hand eingetragene Strafen tragen den Zeitpunkt in der Kennung
    const wann = zeit || (/^\d{13}$/.test(String(s.id)) ? new Date(Number(s.id)).toISOString() : e ? new Date(e.start).toISOString() : "");
    if (!je.has(cust)) je.set(cust, []);
    je.get(cust).push({ typ, cust, name: s.name || "", zeit: wann, strecke: e ? e.strecke : "", grund: s.grund || "", ausReport: !!s.reportId, ...extra });
  };
  const urteilZeit = (s) => { const r = s.reportId && zuReport.get(s.reportId); return r && r.urteil ? r.urteil.zeit : ""; };
  (p.strafen || []).forEach((s) => dazu("punkte", s, urteilZeit(s), { wert: Number(s.punkte) || 0 }));
  (p.zeitstrafen || []).forEach((s) => dazu("zeit", s, urteilZeit(s), { sekunden: s.sekunden, wert: reglement ? punkteAusKatalog(katalog, "zeit", Number(s.sekunden) || 0) : 0 }));
  (p.disqualifikationen || []).forEach((s) => dazu("dsq", s, urteilZeit(s), { wert: reglement ? punkteAusKatalog(katalog, "dsq") : 0 }));
  (p.verwarnungen || []).forEach((s) => dazu("verwarnung", s, "", { wert: 0 }));
  // Verwarnungen aus Reports ändern kein Ergebnis und stehen deshalb nur am Report
  reports.filter((r) => r.serie === serie.id && r.urteil && r.urteil.art === "verwarnung").forEach((r) => dazu("verwarnung", { cust: r.urteil.cust || r.gegen.cust, name: r.urteil.name || r.gegen.name, reportId: r.id, grund: r.urteil.begruendung }, r.urteil.zeit, { wert: 0, strecke: r.rennenTitel || "" }));
  (p.rennsperren || []).filter((s) => s.anlass !== "gespraech").forEach((s) => dazu("sperre", s, "", { wert: 0 }));

  return [...je.entries()].map(([cust, alle]) => {
    const verlauf = alle.sort((a, b) => a.zeit.localeCompare(b.zeit));
    const sperren = verlauf.filter((x) => x.typ === "sperre").map((x) => x.zeit);
    let stand = 0, verwarnungen = 0, offen = [], seit = "";
    for (const x of verlauf) {
      if (x.typ === "sperre") continue;
      if (x.typ === "verwarnung") { verwarnungen++; x.wert = reglement && verwarnungen > 1 ? 1 : 0; x.frei = reglement && verwarnungen === 1; }
      stand += x.wert;
      if (grenze && stand >= grenze && !seit) seit = x.zeit;
      offen.push(x);
      // Grenze erreicht und danach eine Sperre verbüßt: alles bis hierher verfällt. Eine frühere Sperre aus anderem Grund löscht nichts.
      const verbuesst = reglement && grenze && stand >= grenze ? sperren.findIndex((z) => z >= x.zeit) : -1;
      if (verbuesst >= 0) { sperren.splice(verbuesst, 1); offen.forEach((o) => { if (o.wert) o.verfallen = true; }); offen = []; stand = 0; seit = ""; }
    }
    return {
      cust, name: verlauf[verlauf.length - 1].name, serie: serie.id, serieName: serie.name, punkte: stand, grenze, verwarnungen, faellig: !!grenze && stand >= grenze, ...(seit ? { seit } : {}),
      verlauf: verlauf.map(({ typ, zeit, strecke, grund, ausReport, wert, sekunden, frei, verfallen }) => ({ typ, zeit, strecke, grund, ausReport, punkte: wert, ...(sekunden ? { sekunden } : {}), ...(frei ? { frei: true } : {}), ...(verfallen ? { verfallen: true } : {}) })),
    };
  }).sort((a, b) => b.punkte - a.punkte || b.verwarnungen - a.verwarnungen || a.name.localeCompare(b.name, "de"));
}

// Eigenes Konto für den Fahrerbereich. Gründe von Hand eingetragener Strafen sind nur intern und fehlen hier, ebenso iRacing-ID und Name.
function eigenes(liste, cust, serie) {
  const k = liste.find((x) => x.cust === String(cust));
  return {
    serie: serie.id, serieName: serie.name, farbe: serie.farbe || "rot", punkte: k ? k.punkte : 0, grenze: serie.strafpunkteGrenze || 0, verwarnungen: k ? k.verwarnungen : 0, faellig: !!k && k.faellig,
    verlauf: k ? k.verlauf.map(({ grund, ausReport, ...x }) => ({ ...x, ...(ausReport ? { grund } : {}) })) : [],
  };
}

module.exports = { konten, eigenes, punkteAusKatalog };
