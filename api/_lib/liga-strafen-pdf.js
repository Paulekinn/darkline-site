// Strafenkatalog als PDF, bei jedem Aufruf aus dem Stand im Cockpit erzeugt. Ohne Zusatzpaket: Schrift Helvetica bringt jeder PDF-Betrachter mit.
// Die interne Anleitung der Rennleitung kommt hier nie an, katalogLesen() lässt sie weg.
const zlib = require("zlib");
const LOGO = Buffer.from(require("./liga-logo-jpg"), "base64"); // 660 × 165, auf Schwarz

/* ---------- Schrift: Zeichenbreiten in 1/1000 der Schriftgröße, ab dem Leerzeichen ---------- */
const NORMAL = "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584".split(" ").map(Number);
const FETT = "278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584".split(" ").map(Number);
// Zeichen außerhalb von Latin-1: [Byte in WinAnsi, Breite normal, Breite fett]
const SONDER = { "–": [0x96, 556, 556], "—": [0x97, 1000, 1000], "„": [0x84, 333, 500], "“": [0x93, 333, 500], "”": [0x94, 333, 500], "‚": [0x82, 222, 278], "‘": [0x91, 222, 278], "’": [0x92, 222, 278], "…": [0x85, 1000, 1000], "•": [0x95, 350, 350], "€": [0x80, 556, 556] };
const LATIN = { "ß": 611, "·": 278 };
const ERSATZ = { "→": "->", "≥": ">=", "≤": "<=", "−": "-", "\u202f": " ", "\u00a0": " ", "\u00ad": "", "\u200b": "" };
const sauber = (t) => [...String(t ?? "").normalize("NFC").replace(/\s+/g, " ")].map((c) => ERSATZ[c] ?? c).map((c) => (SONDER[c] || [...c].every((x) => x >= " " && x <= "ÿ" && !(x > "~" && x < "¡")) ? c : "?")).join("").trim();
const zeichenBreite = (c, fett) => {
  if (SONDER[c]) return SONDER[c][fett ? 2 : 1];
  if (LATIN[c]) return LATIN[c];
  const grund = c.normalize("NFD")[0];
  return (fett ? FETT : NORMAL)[grund.charCodeAt(0) - 32] || 600;
};
const breite = (t, groesse, fett) => ([...t].reduce((s, c) => s + zeichenBreite(c, fett), 0) * groesse) / 1000;
const pdfText = (t) => `<${Buffer.from([...t].map((c) => (SONDER[c] ? SONDER[c][0] : c.charCodeAt(0)))).toString("hex")}>`;

function umbrechen(text, platz, groesse, fett) {
  const zeilen = [];
  let zeile = "";
  for (let wort of sauber(text).split(" ")) {
    const probe = zeile ? `${zeile} ${wort}` : wort;
    if (breite(probe, groesse, fett) <= platz) { zeile = probe; continue; }
    if (zeile) zeilen.push(zeile);
    // Ein Wort, das allein zu breit ist, wird hart getrennt
    while (breite(wort, groesse, fett) > platz && wort.length > 1) {
      let n = wort.length - 1;
      while (n > 1 && breite(wort.slice(0, n), groesse, fett) > platz) n--;
      zeilen.push(wort.slice(0, n));
      wort = wort.slice(n);
    }
    zeile = wort;
  }
  if (zeile) zeilen.push(zeile);
  return zeilen;
}

/* ---------- Seiten: A4 quer, Maße in Punkt von oben links ---------- */
const B = 842, H = 595, RAND = 40, BREIT = B - 2 * RAND, UNTEN = H - 46;
const SCHWARZ = "0.07 0.07 0.07", GRAU = "0.4 0.4 0.4", ROT = "0.75 0.05 0.1";

function dokument(titel, fuss) {
  const seiten = [];
  let y = RAND;
  const roh = (s) => seiten[seiten.length - 1].push(s);
  const d = {
    seite() { seiten.push([]); y = RAND; },
    get y() { return y; },
    set y(v) { y = v; },
    text(t, x, oben, { groesse = 8.5, fett = false, farbe = SCHWARZ } = {}) { if (t) roh(`BT /${fett ? "F2" : "F1"} ${groesse} Tf ${farbe} rg ${x.toFixed(2)} ${(H - oben - groesse * 0.8).toFixed(2)} Td ${pdfText(t)} Tj ET`); },
    flaeche(x, oben, b, h, farbe) { roh(`${farbe} rg ${x.toFixed(2)} ${(H - oben - h).toFixed(2)} ${b.toFixed(2)} ${h.toFixed(2)} re f`); },
    linie(oben, farbe = "0.8 0.8 0.8") { roh(`${farbe} RG 0.5 w ${RAND} ${(H - oben).toFixed(2)} m ${B - RAND} ${(H - oben).toFixed(2)} l S`); },
    logo(x, oben, b) { const h = b / 4; d.flaeche(x, oben, b + 16, h + 10, "0 0 0"); roh(`q ${b} 0 0 ${h} ${x + 8} ${H - oben - 5 - h} cm /Logo Do Q`); return h + 10; },
    // Neue Seite, wenn h nicht mehr passt
    platz(h) { if (y + h <= UNTEN) return false; d.seite(); return true; },
    fertig() {
      const teile = [];
      const obj = (inhalt) => { teile.push(Buffer.isBuffer(inhalt) ? inhalt : Buffer.from(inhalt, "latin1")); return teile.length; };
      const strom = (kopf, daten) => Buffer.concat([Buffer.from(`<< ${kopf} /Length ${daten.length} >>\nstream\n`, "latin1"), daten, Buffer.from("\nendstream", "latin1")]);
      const wurzel = obj(""), baum = obj("");
      const f1 = obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
      const f2 = obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
      const bild = obj(strom("/Type /XObject /Subtype /Image /Width 660 /Height 165 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", LOGO));
      const kinder = seiten.map((befehle, i) => {
        const nr = `Seite ${i + 1} von ${seiten.length}`;
        const unten = (t, x) => `BT /F1 7.5 Tf ${GRAU} rg ${x.toFixed(2)} 24 Td ${pdfText(t)} Tj ET`;
        const inhalt = obj(strom("/Filter /FlateDecode", zlib.deflateSync(Buffer.from([...befehle, unten(sauber(fuss), RAND), unten(nr, B - RAND - breite(nr, 7.5))].join("\n"), "latin1"))));
        return obj(`<< /Type /Page /Parent ${baum} 0 R /MediaBox [0 0 ${B} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> /XObject << /Logo ${bild} 0 R >> >> /Contents ${inhalt} 0 R >>`);
      });
      teile[wurzel - 1] = Buffer.from(`<< /Type /Catalog /Pages ${baum} 0 R /Lang (de-DE) /ViewerPreferences << /DisplayDocTitle true >> >>`);
      teile[baum - 1] = Buffer.from(`<< /Type /Pages /Kids [${kinder.map((k) => `${k} 0 R`).join(" ")}] /Count ${kinder.length} >>`);
      const info = obj(`<< /Title ${pdfText(sauber(titel))} /Author ${pdfText("Darkline Simracing Series")} >>`);
      const stuecke = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
      let ort = stuecke[0].length;
      const orte = teile.map((t, i) => {
        const s = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), t, Buffer.from("\nendobj\n")]);
        const hier = ort;
        stuecke.push(s);
        ort += s.length;
        return hier;
      });
      stuecke.push(Buffer.from(`xref\n0 ${teile.length + 1}\n0000000000 65535 f \n${orte.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${teile.length + 1} /Root ${wurzel} 0 R /Info ${info} 0 R >>\nstartxref\n${ort}\n%%EOF\n`));
      return Buffer.concat(stuecke);
    },
  };
  d.seite();
  return d;
}

/* ---------- Inhalt ---------- */
const SPALTEN = [["Nr", 32], ["Vergehen", 124], ["Wann liegt ein Verstoß vor?", 226], ["Regelstrafe", 74], ["Erhöhte Strafe", 80], ["SP", 48], ["Wann gilt die erhöhte Strafe?", 178]];
const LEGENDE = [["SP", "Strafpunkte der Meisterschaft"], ["S&H", "Stop-and-Hold-Strafe"], ["S&G", "Stop-and-Go-Strafe"], ["DT", "Durchfahrtsstrafe (Drive-Through)"], ["DQ", "Disqualifikation"], ["SC", "Safety Car"]];
const datum = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? `${m[3]}.${m[2]}.${m[1]}` : ""; };

function strafenPdf(k) {
  const stand = datum(k.stand);
  const d = dokument(`Strafenkatalog DSRS, Stand ${stand}`, `DSRS · Anlage A · Strafenkatalog · Stand ${stand}`);
  const absatz = (t, groesse = 8.5, farbe = SCHWARZ) => umbrechen(t, BREIT, groesse).forEach((z) => { d.platz(groesse * 1.4); d.text(z, RAND, d.y, { groesse, farbe }); d.y += groesse * 1.4; });
  const ueberschrift = (t, danach) => { d.platz(24 + danach); d.y += 8; d.text(sauber(t), RAND, d.y, { groesse: 12, fett: true }); d.y += 18; };

  d.y += d.logo(RAND, d.y, 200) + 14;
  d.text("Anlage A: Strafenkatalog", RAND, d.y, { groesse: 18, fett: true });
  d.y += 24;
  d.text(`Stand ${stand}`, RAND, d.y, { groesse: 10, farbe: GRAU });
  d.y += 20;
  absatz("SP sind die Strafpunkte, die zusätzlich zur Strafe aufs Strafpunktekonto kommen (Reglement 8.5). Sie stehen in derselben Reihenfolge wie die Strafen. 0* bedeutet: ab der zweiten Verwarnung 1 SP. Maßgeblich ist der aktuelle Stand auf darklineperformance.de/regelwerk.", 9);
  d.y += 3;
  absatz(LEGENDE.map(([a, b]) => `${a}: ${b}`).join(" · "), 8.5, GRAU);
  d.y += 8;

  const kopf = () => {
    d.flaeche(RAND, d.y, BREIT, 16, "0.1 0.1 0.1");
    let x = RAND;
    SPALTEN.forEach(([t, b]) => { d.text(t, x + 4, d.y + 4.5, { groesse: 7.5, fett: true, farbe: "1 1 1" }); x += b; });
    d.y += 16;
  };
  const gruppen = [...k.eintraege.reduce((m, x) => { const g = x.nr.split(".")[0]; return m.set(g, [...(m.get(g) || []), x]); }, new Map())];
  kopf();
  gruppen.forEach(([g, liste]) => {
    const name = `${g}  ${sauber((k.gruppen || {})[g] || liste[0].vergehen)}`;
    const titel = (weiter) => { d.flaeche(RAND, d.y, BREIT, 17, "0.91 0.91 0.91"); d.text(weiter ? `${name} (Fortsetzung)` : name, RAND + 4, d.y + 4.5, { groesse: 9.5, fett: true, farbe: ROT }); d.y += 17; };
    liste.forEach((x, i) => {
      const felder = [x.nr, x.vergehen, x.erklaerung, x.min || "–", x.max || "–", x.sp || "–", x.hinweis || "–"].map((t, s) => umbrechen(t, SPALTEN[s][1] - 8, 8.5, s < 2).map((z) => ({ z, fett: s < 2 })));
      if (x.abschnitt) felder[1].push(...umbrechen(`Abschnitt ${x.abschnitt}`, SPALTEN[1][1] - 8, 8.5).map((z) => ({ z, farbe: GRAU })));
      const h = Math.max(...felder.map((f) => f.length)) * 10.5 + 7;
      // Der Titel einer Gruppe steht nie allein unten auf der Seite
      if (d.platz(h + (i ? 0 : 17))) { kopf(); titel(i > 0); } else if (!i) titel(false);
      let links = RAND;
      felder.forEach((f, s) => { f.forEach(({ z, fett, farbe }, n) => d.text(z, links + 4, d.y + 4 + n * 10.5, { fett, farbe })); links += SPALTEN[s][1]; });
      d.y += h;
      d.linie(d.y);
    });
  });

  // Kurze Listen: links der Begriff, rechts die Erklärung
  const liste = (paare, links) => paare.forEach(([t, x]) => {
    const a = umbrechen(t, links - 10, 8.5, true), b = umbrechen(x, BREIT - links, 8.5);
    const h = Math.max(a.length, b.length) * 10.8 + 6;
    d.platz(h);
    a.forEach((z, n) => d.text(z, RAND, d.y + 3 + n * 10.8, { fett: true }));
    b.forEach((z, n) => d.text(z, RAND + links, d.y + 3 + n * 10.8));
    d.y += h;
    d.linie(d.y);
  });
  d.y += 10;
  // Zwei Spalten nebeneinander, bleibt zusammen auf einer Seite
  const reihen = Math.ceil(k.strafpunkte.length / 2);
  ueberschrift("Strafpunkte je Strafe", Math.min(reihen * 16, 400));
  for (let i = 0; i < reihen; i++) {
    d.platz(16);
    [k.strafpunkte[i], k.strafpunkte[i + reihen]].forEach((p, s) => { if (p) { d.text(umbrechen(p.strafe, 300, 8.5, true)[0], RAND + s * 390, d.y + 4, { fett: true }); d.text(sauber(p.punkte), RAND + s * 390 + 310, d.y + 4); } });
    d.y += 16;
    d.linie(d.y);
  }
  (k.hinweise || []).forEach((b) => { d.y += 10; ueberschrift(b.titel, 60); if (b.text) { absatz(b.text); d.y += 4; } liste(b.punkte, 180); });
  return d.fertig();
}

// Adresse: /strafenkatalog.pdf
async function ausliefern(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).json({ error: "Nicht erlaubt" });
  const k = await require("./liga-regeln").katalogLesen();
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="DSRS_Strafenkatalog_${/^\d{4}-\d{2}-\d{2}/.exec(k.stand || "") || "aktuell"}.pdf"`);
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60");
  return res.status(200).send(strafenPdf(k));
}

// Die Bausteine nutzt auch das Flagline-Protokoll (liga-flagline-protokoll.js)
module.exports = { strafenPdf, umbrechen, breite, ausliefern, dokument, SCHWARZ, GRAU, ROT, RAND, BREIT };
