/* Reglement als einfacher Text zum Bearbeiten und zurück in Blöcke. Läuft in Browser und Node. */
(function (root, fabrik) {
  const api = fabrik();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LigaReglementFormat = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Sortiert 4.3 vor 5.8 und 5.8 vor 5.10. Eine leere oder ungültige Nummer kommt ans Ende.
  function nummerVergleich(a, b) {
    const teile = (n) => String(n || "").trim().split(".").map((x) => (x === "" || Number.isNaN(Number(x)) ? Infinity : Number(x)));
    const x = teile(a);
    const y = teile(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const p = x[i] ?? -1;
      const q = y[i] ?? -1;
      if (p !== q) return p < q ? -1 : 1;
    }
    return 0;
  }

  function bloeckeZuText(bloecke) {
    return bloecke.map((b) => {
      if (b.art === "ul") return b.items.map((x) => `- ${x}`).join("\n");
      if (b.art === "zeilen") return b.items.join("\n");
      if (b.art === "tabelle") return [b.kopf, ...b.zeilen].map((z) => `| ${z.join(" | ")} |`).join("\n");
      if (b.art === "bild") return `[bild ${b.src} | ${b.text} | ${b.alt}]`;
      return b.text;
    }).join("\n\n");
  }

  function textZuBloecke(text) {
    return String(text || "").replace(/\r/g, "").split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean).map((teil) => {
      const zeilen = teil.split("\n").map((z) => z.trim()).filter(Boolean);
      if (zeilen.every((z) => z.startsWith("- "))) return { art: "ul", items: zeilen.map((z) => z.slice(2).trim()) };
      if (zeilen.every((z) => z.startsWith("|"))) {
        const [kopf, ...rest] = zeilen.map((z) => z.replace(/^\||\|$/g, "").split("|").map((w) => w.trim()));
        return { art: "tabelle", kopf, zeilen: rest };
      }
      // Bilder nur aus dem eigenen Ordner, damit über das Formular keine fremden Adressen eingebunden werden.
      const bild = /^\[bild (img\/regeln\/[\w.-]+) \| (.*?) \| (.*)\]$/.exec(teil);
      if (bild) return { art: "bild", src: bild[1], text: bild[2], alt: bild[3] };
      return zeilen.length > 1 ? { art: "zeilen", items: zeilen } : { art: "p", text: zeilen[0] };
    });
  }

  // Ein Punkt gehört zu dem Abschnitt, auf den seine Nummer zeigt. Aus 5.8 wird mit der Nummer 4.3 also ein Punkt von Abschnitt 4.
  function ordneReglement(r) {
    const nachNummer = new Map(r.abschnitte.map((h) => [String(h.nr), h]));
    r.abschnitte.forEach((h) => {
      const bleiben = [];
      h.unter.forEach((u) => {
        const ziel = nachNummer.get(String(u.nr).split(".")[0].trim());
        if (ziel && ziel !== h) { ziel.unter.push(u); ziel.offen = true; } else bleiben.push(u);
      });
      h.unter = bleiben;
    });
    const nachNr = (a, b) => nummerVergleich(a.nr, b.nr);
    r.abschnitte.sort(nachNr);
    r.abschnitte.forEach((h) => h.unter.sort(nachNr));
    return r;
  }

  // Einheitliche Form zum Bearbeiten und Speichern
  const zuBearbeitung = (r) => ({ titel: r.titel, version: r.version, stand: r.stand, abschnitte: r.abschnitte.map((h) => ({ nr: h.nr, titel: h.titel, unter: h.unter.map((u) => ({ nr: u.nr, titel: u.titel, text: u.text !== undefined ? u.text : bloeckeZuText(u.bloecke) })) })) });
  const zuAnzeige = (r) => ({ ...r, abschnitte: r.abschnitte.map((h) => ({ ...h, unter: h.unter.map((u) => ({ nr: u.nr, titel: u.titel, bloecke: u.bloecke || textZuBloecke(u.text) })) })) });

  /* ---------- Strafenkatalog: Hauptnummern ---------- */
  const katalogGruppe = (nr) => String(nr || "").split(".")[0].trim();
  const zweistellig = (n) => String(n).padStart(2, "0");
  // Fehlende Hauptnummern zwischen 1 und der höchsten
  function katalogLuecken(eintraege) {
    const da = new Set(eintraege.map((x) => Number(katalogGruppe(x.nr))).filter((n) => n > 0));
    return Array.from({ length: Math.max(0, ...da) }, (_, i) => i + 1).filter((n) => !da.has(n)).map(zweistellig);
  }
  // Macht die Hauptnummern lückenlos: Fehlt 15, wird aus 16 die 15. Die Unterpunkte behalten ihre Nummer (16.1 → 15.1).
  // Verweise in den Texten rücken mit. Zeigt einer auf eine gelöschte Nummer, fällt er aus einem Paar heraus („14 bzw. 15“ → „14“), sonst steht dort „(gestrichen)“.
  function katalogNachruecken(k) {
    const alt = [...new Set(k.eintraege.map((x) => Number(katalogGruppe(x.nr))).filter((n) => n > 0))].sort((a, b) => a - b);
    const hoechste = Math.max(0, ...alt, ...Object.keys(k.gruppen || {}).map(Number));
    const neu = new Map(alt.map((n, i) => [n, zweistellig(i + 1)]));
    // Ergebnis: neue Nummer, null = gelöscht, undefined = keine Katalognummer
    const eine = (ref) => { const [g, stufe] = ref.split("."); const n = Number(g); return neu.has(n) ? neu.get(n) + (stufe ? "." + stufe : "") : n > 0 && n <= hoechste ? null : undefined; };
    const nr = "\\d\\d(?:\\.\\d{1,2})?", ende = "(?![\\d]|\\.\\d| ?(?:Sek|Min|SP|Uhr|%))";
    // Paare, einzelne Nummern mit Unterpunkt oder führender Null, „Gruppe 12“ und „Nr. 12“. Reglement-Abschnitte wie 5.10 sind einstellig und bleiben.
    const muster = new RegExp("(?<![\\d.])(" + nr + ")( bzw\\. | / | oder |–)(" + nr + ")" + ende + "|(?<![\\d.])(\\d\\d\\.\\d{1,2}|0[1-9])" + ende + "|((?:Gruppe|Nr\\.) )(\\d\\d)" + ende, "g");
    const text = (t) => String(t || "").replace(muster, (m, a, zwischen, b, einzeln, wort, nummer) => {
      if (a) {
        const x = eine(a), y = eine(b);
        if (x === undefined || y === undefined) return m;
        return x && y ? x + zwischen + y : x || y || "(gestrichen)";
      }
      const x = eine(einzeln || nummer);
      return x === undefined ? m : (wort || "") + (x || "(gestrichen)");
    });
    const block = (h) => ({ ...h, titel: text(h.titel), ...(h.text ? { text: text(h.text) } : {}), punkte: h.punkte.map((p) => p.map(text)) });
    return {
      ...k,
      eintraege: k.eintraege.map((x) => ({ ...x, nr: neu.has(Number(katalogGruppe(x.nr))) ? eine(String(x.nr).trim()) : x.nr, erklaerung: text(x.erklaerung), hinweis: text(x.hinweis) })),
      gruppen: Object.fromEntries(Object.entries(k.gruppen || {}).filter(([g]) => neu.has(Number(g))).map(([g, t]) => [neu.get(Number(g)), t])),
      ...(k.hinweise ? { hinweise: k.hinweise.map(block) } : {}),
      ...(k.intern ? { intern: block(k.intern) } : {}),
    };
  }

  // Nur Verwarnung, Sekunden und DQ lassen sich als Urteil abbilden, alles andere ergibt null.
  function strafeAus(t) {
    const s = String(t || "").trim().toLowerCase(), sekunden = /^(\d+)\s*sek/.exec(s);
    if (s.startsWith("verwarn")) return { art: "verwarnung" };
    if (sekunden) return { art: "zeitstrafe", sekunden: Number(sekunden[1]) };
    if (s.startsWith("dq")) return { art: "dsq" };
    // Nach Rennende wird aus einer Durchfahrtsstrafe eine Zeitstrafe von 30 Sekunden (Anlage A)
    if (s === "dt") return { art: "zeitstrafe", sekunden: 30 };
    return null;
  }
  // Was für ein Vergehen zur Wahl steht: Regelstrafe und erhöhte Strafe. Leer, wenn sich nichts davon abbilden lässt (z. B. Startplätze).
  const strafenZu = (k) => [["Regelstrafe", k.min], ["Erhöhte Strafe", k.max]].map(([stufe, text]) => ({ stufe, text, ...strafeAus(text) })).filter((x) => x.art);

  // Punkte aus Anlage A. Steht die genaue Sekundenzahl nicht in der Tabelle, gilt die nächstkleinere Stufe.
  function punkteAusKatalog(katalog, typ, sekunden) {
    const liste = (katalog && katalog.strafpunkte) || [];
    if (typ === "dsq") return Number((liste.find((x) => /^(DQ|DSQ|Disqualifikation)$/i.test(String(x.strafe).trim())) || {}).punkte) || 0;
    const stufen = liste.map((x) => ({ s: Number((/^0*(\d+)\s*(?:s|Sek\.?)\s*Zeitstrafe$/i.exec(String(x.strafe).trim()) || [])[1]), punkte: Number(x.punkte) || 0 })).filter((x) => x.s > 0 && x.s <= sekunden);
    return stufen.length ? stufen.reduce((a, b) => (b.s > a.s ? b : a)).punkte : 0;
  }

  return { strafeAus, strafenZu, punkteAusKatalog, katalogGruppe, katalogLuecken, katalogNachruecken, nummerVergleich, ordneReglement, bloeckeZuText, textZuBloecke, zuBearbeitung, zuAnzeige };
});
