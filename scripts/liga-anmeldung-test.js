// Prüft Anmeldung, Warteliste, Fristen und die Trennung der Logins. Aufruf: node scripts/liga-anmeldung-test.js
const assert = require("assert");
process.env.SESSION_SECRET = "test-geheimnis-mit-mindestens-32-zeichen!";
const A = require("../api/_lib/liga-anmeldung");
const S = require("../api/_lib/session");
const D = require("../api/_lib/liga-daten");
const Strafkonto = require("../api/_lib/liga-strafkonto");
const KATALOG = require("../api/_lib/liga-regeln").STANDARD;
const REGL = { id: "s", name: "S", nachReglement: true, strafpunkteGrenze: 12 };
const R = require("../api/_lib/liga-reports");
const REPORT = { id: "r1", von: { discordId: "1", name: "Melder" }, gegen: { discordId: "2", name: "Gemeldet" }, stelle: "Runde 3", beschreibung: "Berührung", status: "offen", notizen: "intern geheim", urteil: null };
const ENTSCHIEDEN = { ...REPORT, status: "entschieden", urteil: { art: "strafpunkte", punkte: 4, begruendung: "Klar", zeit: iso0(1000), von: "Rennleiter" } };
function iso0(t) { return new Date(t).toISOString(); }

const iso = (t) => new Date(t).toISOString();
const eintrag = (rennen, id, ms, name = `F${id}`, fz = "") => A.leseEintrag({ pathname: A.anmeldungPfad(rennen, id, fz, name), uploadedAt: iso(ms) });
const RENNEN = { id: "r1", titel: "Test", datum: "2026-12-10", startzeit: "20:00", strecke: "Spa", plaetze: 2 };
const START = Date.UTC(2026, 11, 10, 19, 0);
const OPT = { schlussMinuten: 60, discordId: "2", jetzt: START - 864e5 };
const SERIENRENNEN = { ...RENNEN, id: "s1r", serie: "gt3" };
const mitglied = (serie, id, ms) => A.leseEintrag({ pathname: A.mitgliedPfad(serie, id, "", `M${id}`), uploadedAt: iso(ms) });
const baue = (e, o) => A.baueRennen([RENNEN], e, { ...OPT, ...o })[0];

// Antwort-Attrappe, die das Cookie einsammelt
function res() { const h = {}; return { h, getHeader: (k) => h[k], setHeader: (k, v) => { h[k] = v; } }; }
const wert = (r) => [].concat(r.h["Set-Cookie"])[0].split(";")[0].split("=")[1];
const anfrage = (name, v) => ({ headers: { cookie: `${name}=${v}` } });

const teilen = require("../api/_lib/liga-teilen");
const TEILEN_SERIE = { id: "gt3", name: "GT3 Sprint", bildVersion: 0 };
const TEILEN_GRUPPE = { id: "pro", name: "Pro" };
const teilenFahrer = (karte) => ({ name: "Lena Beispiel", pos: 2, punkte: 77, karte: { rating: 88, speed: 90, sauberkeit: 80, racecraft: 85, konstanz: null, abzeichen: [{ art: "hattrick", text: "Hattrick" }], ...karte } });

const P = require("../api/_lib/liga-profil");
const zeile = (rennen, zusatz) => ({ name: "Lena", pid: "aaaaaaaaaaaaaaaa", pos: 1, punkte: 50, rennen, karte: { rating: 90 }, ...zusatz });
const akteDaten = () => {
  const r = (platz, extra) => ({ platz, status: "OK", punkte: 30, pole: false, schnellsteRunde: false, strafe: 0, gestrichen: false, zeitstrafe: 0, ...extra });
  return new Map([
    ["a", { rennenGesamt: 8, rennen: [{ nr: 1, strecke: "Spa", start: "2026-10-01T18:00:00Z" }, { nr: 2, strecke: "Monza", start: "2026-10-08T18:00:00Z" }, { nr: 3, strecke: "Imola", start: "2026-10-15T18:00:00Z" }], klassen: [{ id: "pro", name: "Pro", min: 2500, max: null, fahrer: [zeile([r(1, { pole: true, schnellsteRunde: true }), null, r(3)]), { name: "Tom", pid: "bbbbbbbbbbbbbbbb", pos: 2, punkte: 10, rennen: [r(2)], karte: { rating: null } }] }] }],
    ["b", { rennenGesamt: 1, rennen: [{ nr: 1, strecke: "Nordschleife", start: "2026-11-01T12:00:00Z" }], klassen: [{ id: "am", name: "Am", min: 0, max: 1499, fahrer: [zeile([{ platz: null, status: "DNF", punkte: 0, pole: false, schnellsteRunde: false, strafe: 0, gestrichen: false, zeitstrafe: 0 }])] }] }],
    ["c", null],
  ]);
};
const akteSerien = [{ id: "a", name: "Serie A" }, { id: "b", name: "Serie B", typ: "event" }, { id: "c", name: "Leer" }];

const kartenTabelle = () => new Map([["gt3", { rennenGesamt: 8, klassen: [{ id: "pro", name: "Pro", min: 2500, max: null, fahrer: [{ name: "Lena Beispiel", pos: 1, punkte: 50, rennen: [], irating: 3000, karte: { rating: 90 } }, { name: "Tom Muster", pos: 2, punkte: 40, rennen: [], karte: null }] }] }], ["leer", null]]);

const G = require("../api/_lib/liga-strecken");
// Der Einspruch ist abgeschaltet. Seine Regeln bleiben getestet, damit er sich gefahrlos wieder einschalten lässt.
function mitEinspruch(fn) {
  process.env.LIGA_EINSPRUCH = "1";
  try { return fn(); } finally { delete process.env.LIGA_EINSPRUCH; }
}
const gpsRunde = (n, r = 0.01) => Array.from({ length: n }, (_, i) => { const w = (i / n) * 2 * Math.PI; return { d: i / (n - 1) * 0.999, lat: 50 + r * Math.sin(w), lon: 6 + r * Math.cos(w) }; });

// Supabase-Attrappe: versteht die Filter, die der Speicher verwendet
function supabaseAttrappe(seite = 1000) {
  const zeilen = new Map();
  const anfragen = [];
  const alt = { fetch: global.fetch, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY };
  process.env.SUPABASE_URL = "https://projekt.supabase.co/";
  process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
  global.fetch = async (url, o = {}) => {
    const u = new URL(url);
    anfragen.push({ url: u, o });
    const m = o.method || "GET";
    const pfad = u.searchParams.get("pfad") || "";
    const auswahl = (liste) => { const sp = (u.searchParams.get("select") || "pfad").split(","); return liste.map((z) => Object.fromEntries(sp.map((s) => [s, z[s]]))); };
    if (m === "POST" && String(o.headers.prefer).includes("ignore-duplicates")) {
      const neu = JSON.parse(o.body).filter((z) => !zeilen.has(z.pfad));
      neu.forEach((z) => zeilen.set(z.pfad, z));
      return { ok: true, status: 201, json: async () => auswahl(neu) };
    }
    if (m === "POST") { for (const z of JSON.parse(o.body)) zeilen.set(z.pfad, z); return { ok: true }; }
    if (m === "PATCH") {
      const z = zeilen.get(pfad.slice(3));
      const passt = z && "eq." + z.geaendert === u.searchParams.get("geaendert");
      if (passt) zeilen.set(z.pfad, { ...z, ...JSON.parse(o.body) });
      return { ok: true, status: 200, json: async () => auswahl(passt ? [zeilen.get(z.pfad)] : []) };
    }
    if (m === "DELETE") { [...pfad.slice(4, -1).matchAll(/"((?:[^"\\]|\\.)*)"/g)].forEach((x) => zeilen.delete(x[1].replace(/\\(.)/g, "$1"))); return { ok: true }; }
    let treffer = [...zeilen.values()].sort((a, b) => a.pfad.localeCompare(b.pfad));
    if (pfad.startsWith("eq.")) treffer = treffer.filter((z) => z.pfad === pfad.slice(3));
    if (pfad.startsWith("like.")) { const vorn = pfad.slice(5, -1).replace(/\\(.)/g, "$1"); treffer = treffer.filter((z) => z.pfad.startsWith(vorn)); }
    const start = Number(u.searchParams.get("offset") || 0);
    const stueck = treffer.slice(start, start + Math.min(seite, Number(u.searchParams.get("limit") || seite)));
    const spalten = u.searchParams.get("select").split(",");
    return { ok: true, status: 200, json: async () => stueck.map((z) => Object.fromEntries(spalten.map((s) => [s, z[s]]))) };
  };
  return { zeilen, anfragen, ende: () => { global.fetch = alt.fetch; for (const [k, v] of [["SUPABASE_URL", alt.url], ["SUPABASE_SECRET_KEY", alt.key]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } } };
}
const B = require("../api/_lib/blob");
const T = require("../api/_lib/liga-renntag");
const K = require("../api/_lib/liga-regeln");

const tests = {
  "Eventreihe: Siegerliste, und die Bestenliste zählt nur endgültige Ergebnisse": () => {
    const E = require("../api/_lib/liga-events");
    const zeile = (name, pid, platz, status = "OK") => ({ name, pid, gesamt: { platz, status } });
    const tab = (start, namen) => ({ rennen: [{ start, ergebnisse: [{ fahrzeugklasse: "GT3", zeilen: namen }] }] });
    const a = [zeile("Anna", "a", 1), zeile("Ben", "b", 2), zeile("Cem", "c", 3), zeile("Dia", "d", 4)];
    const b = [zeile("Ben", "b", 1), zeile("Anna", "a", 2), zeile("Eva", "e", null, "DNF")];
    const serien = [{ id: "e25", name: "6h 2025" }, { id: "e26", name: "6h 2026" }, { id: "e27", name: "6h 2027" }];
    const tabellen = new Map([["e25", tab("2025-05-01T18:00:00Z", a)], ["e26", tab("2026-05-01T18:00:00Z", b)], ["e27", tab("2027-05-01T18:00:00Z", b)]]);
    const r = E.eventReihe("6h", serien, tabellen, (s) => s.id === "e27");
    assert.deepStrictEqual(r.ausgaben.map((x) => [x.jahr, x.vorlaeufig]), [["2027", true], ["2026", false], ["2025", false]]);
    assert.deepStrictEqual(r.bestenliste.map((f) => [f.name, f.p1, f.p2, f.p3]), [["Anna", 1, 1, 0], ["Ben", 1, 1, 0], ["Cem", 0, 0, 1]]);
    assert.strictEqual(r.ausgaben[2].klassen[0].podium.length, 3);
  },
  "Eventreihe: Erfolge fürs Profil und Tabellen ohne Ergebnis": () => {
    const E = require("../api/_lib/liga-events");
    const zeile = (pid, platz) => ({ name: pid, pid, gesamt: { platz, status: "OK" } });
    const tab = { rennen: [{ start: "2026-05-01T18:00:00Z", ergebnisse: [{ fahrzeugklasse: "GT3", zeilen: [zeile("a", 1), zeile("b", 2)] }] }] };
    const serien = [{ id: "e", name: "Einmal", typ: "event", eventReihe: "6h Spa" }, { id: "l", name: "Liga", typ: "liga" }];
    assert.deepStrictEqual(E.eventErfolge(serien, new Map([["e", tab], ["l", tab]]), "b").map((x) => [x.titel, x.platz]), [["6h Spa 2026", 2]]);
    assert.strictEqual(E.podienVon(null), null);
    assert.deepStrictEqual(E.eventReihe("x", [{ id: "e" }], new Map(), () => false), { name: "x", ausgaben: [], bestenliste: [] });
  },
  "Sortierung: Nummern stehen an der richtigen Stelle": () => {
    const F = require("../assets/liga-reglement-format.js");
    assert.deepStrictEqual(["5.10", "4.3", "", "5.8", "04.0", "5"].sort(F.nummerVergleich), ["04.0", "4.3", "5", "5.8", "5.10", ""]);
    const zeile = (nr) => ({ nr, vergehen: "A", erklaerung: "b", min: "5 Sek." });
    assert.deepStrictEqual(K.pruefeKatalog({ fassung: K.STANDARD.fassung, eintraege: [zeile("5.8"), zeile("4.3"), zeile("01.0")], strafpunkte: [{ strafe: "DT", punkte: 3 }] }).eintraege.map((x) => x.nr), ["01.0", "4.3", "5.8"]);
  },
  "Reglement: Text und Blöcke lassen sich verlustfrei umwandeln": () => {
    const F = require("../assets/liga-reglement-format.js");
    const bloecke = [{ art: "p", text: "Ein **Satz**." }, { art: "ul", items: ["a", "b"] }, { art: "zeilen", items: ["x", "y"] }, { art: "tabelle", kopf: ["A", "B"], zeilen: [["1", "2"]] }, { art: "bild", src: "img/regeln/rennstart.png", text: "Titel", alt: "Beschreibung" }];
    assert.deepStrictEqual(F.textZuBloecke(F.bloeckeZuText(bloecke)), bloecke);
    assert.strictEqual(F.textZuBloecke("[bild https://boese.example/x.png | a | b]")[0].art, "p");
  },
  "Reglement: wird geprüft und nach Nummern sortiert": () => {
    const u = (nr) => ({ nr, titel: "T", text: "x" });
    const r = K.pruefeReglement({ titel: "R", version: "1.2", abschnitte: [{ nr: "5", titel: "B", unter: [u("5.10"), u("5.8")] }, { nr: "4", titel: "A", unter: [u("4.3")] }] }, new Date(Date.UTC(2026, 10, 10)));
    assert.deepStrictEqual(r.abschnitte.map((h) => h.nr), ["4", "5"]);
    assert.deepStrictEqual(r.abschnitte[1].unter.map((x) => x.nr), ["5.8", "5.10"]);
    assert.strictEqual(r.stand, "10.11.2026");
    const verschoben = K.pruefeReglement({ version: "1", abschnitte: [{ nr: "4", titel: "A", unter: [u("4.5")] }, { nr: "5", titel: "B", unter: [u("4.3"), u("5.1")] }] });
    assert.deepStrictEqual(verschoben.abschnitte.map((h) => h.unter.map((x) => x.nr)), [["4.3", "4.5"], ["5.1"]]);
    assert.strictEqual(verschoben.abschnitte[0].offen, undefined);
    assert.throws(() => K.pruefeReglement({ version: "1", abschnitte: [{ nr: "5", titel: "B", unter: [u("5.8"), u("5.8")] }] }), /mehrfach/);
    assert.throws(() => K.pruefeReglement({ version: "", abschnitte: [{ nr: "5", titel: "B", unter: [] }] }), /Version/);
    assert.throws(() => K.pruefeReglement({ version: "1", abschnitte: [] }), /Abschnitt/);
  },
  "Strafenkatalog: PDF-Stand ist vollständig und gültig": () => {
    const k = K.pruefeKatalog(K.STANDARD, new Date(Date.UTC(2026, 10, 10)));
    assert.strictEqual(k.eintraege.length, 56);
    assert.strictEqual(new Set(k.eintraege.map((x) => x.nr)).size, 56);
    // Die Anleitung für die Rennleitung bleibt aus den öffentlichen Hinweisen heraus
    assert.ok(K.STANDARD.intern.punkte.length === 6 && !JSON.stringify(K.STANDARD.hinweise).includes("So findet"));
    // Beim Speichern darf kein Text abgeschnitten werden
    assert.deepStrictEqual(k.eintraege, K.STANDARD.eintraege);
    // Die SP jeder Zeile passen zur Punktetabelle
    const sp = (t) => /^Verw/.test(t) ? "0*" : /^\d+ Sek/.test(t) ? String(Strafkonto.punkteAusKatalog(K.STANDARD, "zeit", parseInt(t, 10))) : String(K.STANDARD.strafpunkte.find((p) => p.strafe === t).punkte);
    k.eintraege.filter((x) => x.sp && !/^17/.test(x.nr)).forEach((x) => assert.strictEqual(x.sp, [x.min, x.max].filter(Boolean).map(sp).join(" oder "), x.nr));
    assert.ok(k.eintraege.every((x) => K.STANDARD.gruppen[x.nr.split(".")[0]]));
    assert.deepStrictEqual(k.strafpunkte.find((p) => p.strafe === "DQ"), { strafe: "DQ", punkte: 5 });
    assert.strictEqual(k.stand, "2026-11-10");
  },
  "Anlage C: PDF-Stand ist gültig, Eingaben werden geprüft": () => {
    const f = K.pruefeFlaggen(K.FLAGGEN_STANDARD, new Date(Date.UTC(2026, 11, 17)));
    assert.strictEqual(f.flaggen.length, 8);
    assert.strictEqual(f.stand, "2026-12-17");
    assert.ok(f.allgemein && f.missachtung);
    const gelb = { art: "gelb", titel: "Gelbe Flagge", text: "Langsam." };
    assert.throws(() => K.pruefeFlaggen({ flaggen: [] }), /mindestens eine/);
    assert.throws(() => K.pruefeFlaggen({ flaggen: [{ ...gelb, art: "lila" }] }), /Flaggenbild/);
    assert.throws(() => K.pruefeFlaggen({ flaggen: [{ ...gelb, text: " " }] }), /Titel und eine Erklärung/);
  },
  "Regelwerk: kein Full Course Yellow, Safety-Car-Vergehen verweisen auf den richtigen Abschnitt": () => {
    const reglement = require("../assets/liga-reglement.js");
    assert.ok(!/FCY|Full.Course/i.test(JSON.stringify([K.STANDARD, K.FLAGGEN_STANDARD, reglement])));
    const sc = reglement.abschnitte.flatMap((h) => h.unter).find((u) => /Safety Car/.test(u.titel)).nr;
    const vergehen = K.STANDARD.eintraege.filter((x) => x.nr.startsWith("14."));
    assert.ok(vergehen.length === 7 && vergehen.every((x) => x.abschnitt.split(" / ")[0] === sc));
    // Urteile merken sich die id: Sie bleibt trotz nachgerückter Nummer
    assert.deepStrictEqual(["16.0", "19.4"].map((id) => K.STANDARD.eintraege.find((x) => x.id === id).nr), ["15.0", "18.4"]);
    assert.strictEqual(new Set(K.STANDARD.eintraege.map((x) => x.id)).size, 56);
  },
  "Strafenkatalog: gelöschte Gruppe, die folgenden rücken nach": () => {
    const F = require("../assets/liga-reglement-format.js");
    // Texte mit Nummernpaaren und einem zweistelligen Reglement-Abschnitt
    const paare = JSON.parse(JSON.stringify(K.STANDARD).replace("zuerst 14,", "zuerst 14 bzw. 15,").replace("14 · Positionswechsel", "14 / 15 · Positionswechsel").replace("nach 14.3 ahnden", "nach 14.3 bzw. 15.1 ahnden").replace("5.9 · Restart", "5.10 · Restart"));
    const ohne = (g) => F.katalogNachruecken({ ...paare, eintraege: paare.eintraege.filter((x) => !x.nr.startsWith(g)) });
    const k = ohne("15.");
    const alt = (id) => k.eintraege.find((x) => x.id === id);
    assert.deepStrictEqual(["14.6", "17.0", "19.4"].map((id) => alt(id).nr), ["14.6", "15.0", "17.4"]);
    assert.deepStrictEqual([k.gruppen["15"], k.gruppen["17"], k.gruppen["18"]], ["Track Limits", "Sicherheit und Anweisungen", undefined]);
    assert.deepStrictEqual(F.katalogLuecken(k.eintraege), []);
    const alles = JSON.stringify([k.hinweise, k.intern]);
    assert.ok(alles.includes("14 · Positionswechsel") && alles.includes("nach 14.3 ahnden") && alles.includes("zuerst 14, bei lokalem Gelb 07"));
    // Sekunden, Strafpunkte, Minuten und Abschnitte des Reglements bleiben unberührt
    assert.ok(alles.includes("Die 15 Sekunden") && alles.includes("von 15, 20 und 25") && alles.includes("5.10 · Restart") && alles.includes("Safety Car · 5.9"));
    const l = ohne("07.");
    assert.strictEqual(l.eintraege.find((x) => x.id === "08.1").erklaerung.slice(0, 40), "Nach einer Entscheidung nach 07.0 oder 0");
    assert.ok(/gilt 11\.0\. .* unter 11\.2\./.test(l.eintraege.find((x) => x.id === "16.0").erklaerung));
    assert.ok(l.intern.punkte[2][1].includes("Gelb (gestrichen) prüfen") && l.intern.punkte[2][1].includes("zuerst 13 bzw. 14"));
    // Ohne Lücke ändert sich nichts, Gespeichertes bleibt nach dem Prüfen gleich
    assert.deepStrictEqual(F.katalogNachruecken(K.STANDARD), { ...K.STANDARD });
    const g = K.pruefeKatalog(k);
    assert.deepStrictEqual([g.eintraege, g.gruppen, g.hinweise, g.intern || K.STANDARD.intern], [k.eintraege, k.gruppen, k.hinweise, k.intern]);
    assert.strictEqual(K.pruefeKatalog(K.STANDARD).hinweise, undefined);
  },
  "Strafenkatalog als PDF: vollständig, Text bleibt in den Spalten, ohne interne Anleitung": () => {
    const P = require("../api/_lib/liga-strafen-pdf.js"), zlib = require("zlib");
    const lesen = (pdf) => {
      const teile = [], s = pdf.toString("latin1"), re = /\/FlateDecode \/Length (\d+) >>\nstream\n/g;
      for (let m; (m = re.exec(s));) teile.push(zlib.inflateSync(pdf.subarray(re.lastIndex, re.lastIndex + Number(m[1]))).toString("latin1"));
      return teile;
    };
    const texte = (seite) => [...seite.matchAll(/ ([\d.]+) ([\d.]+) Td <([0-9a-f]*)>/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), t: Buffer.from(m[3], "hex").toString("latin1") }));
    const pdf = P.strafenPdf(K.STANDARD), seiten = lesen(pdf);
    assert.ok(pdf.subarray(0, 5).toString() === "%PDF-" && seiten.length > 3);
    // Jedes Objekt steht dort, wo das Verzeichnis es angibt
    const s = pdf.toString("latin1"), ab = Number(/startxref\n(\d+)/.exec(s)[1]);
    assert.strictEqual(s.slice(ab, ab + 4), "xref");
    [...s.slice(ab).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, Number(m[1]))));
    const alle = seiten.flatMap(texte);
    K.STANDARD.eintraege.forEach((x) => assert.ok(alle.some((a) => a.t === x.nr), x.nr));
    assert.ok(alle.every((a) => a.x >= 40 && a.x < 802 && a.y >= 24 && a.y < 560));
    assert.ok(!alle.some((a) => /\?./.test(a.t)), "nicht darstellbares Zeichen");
    const wort = (t) => t.replace(/[^\x20-\x7e]/g, "").replace(/\s/g, "");
    const inhalt = wort(alle.map((a) => a.t).join(""));
    K.STANDARD.eintraege.forEach((x) => P.umbrechen(x.erklaerung, 218, 8.5).forEach((z) => assert.ok(inhalt.includes(wort(z)), z)));
    assert.ok(!inhalt.includes(wort(K.STANDARD.intern.titel)));
    assert.ok(P.umbrechen("Donaudampfschifffahrtsgesellschaft " + "x".repeat(200), 60, 8.5).every((z) => P.breite(z, 8.5) <= 60));
    // Leere Felder und fremde Zeichen dürfen nichts abbrechen
    assert.ok(P.strafenPdf({ stand: "", eintraege: [{ nr: "1", vergehen: "🏁 Test → ≥ 3", erklaerung: "" }], strafpunkte: [], gruppen: {} }).length > 1000);
  },
  "Strafenkatalog: Eingaben werden geprüft": () => {
    const zeile = { nr: "1", vergehen: "A", erklaerung: "b", min: "5 Sek.", max: "", hinweis: "", kommentar: "" };
    const p = [{ strafe: "DT", punkte: "3" }];
    assert.strictEqual(K.pruefeKatalog({ fassung: K.STANDARD.fassung, eintraege: [zeile], strafpunkte: p }).strafpunkte[0].punkte, 3);
    assert.throws(() => K.pruefeKatalog({ fassung: K.STANDARD.fassung, eintraege: [], strafpunkte: p }), /mindestens einen/);
    assert.throws(() => K.pruefeKatalog({ fassung: K.STANDARD.fassung, eintraege: [zeile], strafpunkte: p, fassung: "alt" }), /inzwischen erneuert/);
    assert.throws(() => K.pruefeKatalog({ fassung: K.STANDARD.fassung, eintraege: [zeile, zeile], strafpunkte: p }), /mehrfach/);
    assert.throws(() => K.pruefeKatalog({ fassung: K.STANDARD.fassung, eintraege: [{ ...zeile, nr: "" }], strafpunkte: p }), /Nummer/);
    assert.throws(() => K.pruefeKatalog({ fassung: K.STANDARD.fassung, eintraege: [zeile], strafpunkte: [{ strafe: "DT", punkte: "" }] }), /ganze Zahl/);
    assert.throws(() => K.pruefeKatalog({ fassung: K.STANDARD.fassung, eintraege: [zeile], strafpunkte: [{ strafe: "", punkte: 1 }] }), /Namen/);
  },
  "Zugang: nur Events und Serien mit ein oder zwei Rennen brauchen Zugangsdaten": () => {
    const stand = (serie) => A.baueRennen([SERIENRENNEN], [], { ...OPT, serien: { gt3: { name: "GT3", ...serie } } })[0].zugangNoetig;
    assert.strictEqual(stand({ typ: "liga", rennenGesamt: 8 }), false);
    assert.strictEqual(stand({ typ: "liga", rennenGesamt: 3 }), false);
    assert.strictEqual(stand({ typ: "liga", rennenGesamt: 2 }), true);
    assert.strictEqual(stand({ typ: "event", rennenGesamt: 8 }), true);
    const basis = { id: "r1", titel: "Runde 1", serieName: "GT3", start: iso(START), ende: iso(START + 36e5), status: "geplant", ich: { status: "starter", platz: 1 } };
    assert.ok(T.kalenderIcs([{ ...basis, zugangNoetig: false }], START).includes("bei unserer Liga"));
    assert.ok(T.kalenderIcs([{ ...basis, zugangNoetig: true }], START).replace(/\r\n /g, "").includes("Server und Passwort"));
  },
  "Ergebnis: vorläufig bis die Fristen abgelaufen sind": () => {
    const start = Date.UTC(2026, 10, 10, 19);
    const ctx = (o) => ({ serie: { id: "gt3", reportStunden: 24, einspruchStunden: 48 }, rennen: [{ serie: "gt3", datum: "2026-11-10", startzeit: "20:00", renndauer: "60 min" }], reports: [], privat: {}, jetzt: start + 36e5, ...o });
    const s = iso(start);
    assert.strictEqual(R.ergebnisStand(s, ctx()), "vorlaeufig");
    assert.strictEqual(R.ergebnisStand(s, ctx({ jetzt: start + 73 * 36e5 })), "vorlaeufig");
    assert.strictEqual(R.ergebnisStand(s, ctx({ jetzt: start + 73 * 36e5 + 1 })), "endgueltig");
  },
  "Ergebnis: offene Reports und Einsprüche halten es vorläufig, auch nach einer Freigabe": () => {
    const start = Date.UTC(2026, 10, 10, 19);
    const s = iso(start);
    const spaet = start + 30 * 864e5;
    const basis = { serie: { id: "gt3", reportStunden: 24, einspruchStunden: 48 }, rennen: [], privat: { endgueltig: [s] }, jetzt: spaet };
    const report = (o) => ({ serie: "gt3", start: s, einsprueche: [], ...o });
    assert.strictEqual(R.ergebnisStand(s, { ...basis, reports: [report({ urteil: null })] }), "vorlaeufig");
    assert.strictEqual(R.ergebnisStand(s, { ...basis, reports: [report({ urteil: { zeit: s }, einsprueche: [{}] })] }), "vorlaeufig");
    assert.strictEqual(R.ergebnisStand(s, { ...basis, reports: [report({ urteil: { zeit: s }, einsprueche: [{}], endgueltig: true })] }), "endgueltig");
    assert.strictEqual(R.ergebnisStand(s, { ...basis, reports: [report({ serie: "andere", urteil: null })] }), "endgueltig");
  },
  "Einspruch: ist abgeschaltet und verlängert keine Frist": () => {
    assert.strictEqual(R.sichtFahrer(ENTSCHIEDEN, [], "2", 2000, {}).kannEinspruch, false);
    const start = Date.UTC(2026, 10, 10, 19);
    const s = iso(start);
    const stand = R.ergebnisStand(s, { serie: { id: "gt3", reportStunden: 24, einspruchStunden: 48 }, rennen: [], reports: [{ serie: "gt3", start: s, einsprueche: [], urteil: { zeit: iso(start + 20 * 36e5) } }], privat: {}, jetzt: start + 75 * 36e5 });
    assert.strictEqual(stand, "endgueltig");
  },
  "Ergebnis: Freigabe von Hand und Einspruchsfrist nach einem Urteil": () => mitEinspruch(() => {
    const start = Date.UTC(2026, 10, 10, 19);
    const s = iso(start);
    const urteilZeit = start + 20 * 36e5;
    const basis = { serie: { id: "gt3", reportStunden: 24, einspruchStunden: 48 }, rennen: [], reports: [{ serie: "gt3", start: s, einsprueche: [], urteil: { zeit: iso(urteilZeit) } }], privat: {} };
    assert.strictEqual(R.ergebnisStand(s, { ...basis, jetzt: start + 40 * 36e5 }), "vorlaeufig");
    assert.strictEqual(R.ergebnisStand(s, { ...basis, jetzt: start + 75 * 36e5 }), "endgueltig");
    assert.strictEqual(R.ergebnisStand(s, { ...basis, privat: { endgueltig: [s] }, jetzt: start + 36e5 }), "endgueltig");
    const t = { rennen: [{ start: s, strecke: "Spa" }] };
    R.staendeSetzen(t, { ...basis, jetzt: start + 36e5 });
    assert.strictEqual(t.rennen[0].vorlaeufig, true);
  }),
  "Urteile: gehen nur in den eigenen Kanal und nur bei einer Strafe": async () => {
    const alt = { fetch: global.fetch, liga: process.env.LIGA_DISCORD_WEBHOOK, urteile: process.env.LIGA_DISCORD_WEBHOOK_URTEILE };
    const aufrufe = [];
    global.fetch = async (url, o) => { aufrufe.push([url, JSON.parse(o.body)]); return { ok: true }; };
    const report = { serieName: "DSRS", rennenTitel: "Runde 3", gegen: { name: "Tom Muster" } };
    try {
      process.env.LIGA_DISCORD_WEBHOOK = "https://discord.example/liga";
      delete process.env.LIGA_DISCORD_WEBHOOK_URTEILE;
      await R.discordMelden(report, { art: "strafpunkte", punkte: 6 });
      assert.strictEqual(aufrufe.length, 0);
      process.env.LIGA_DISCORD_WEBHOOK_URTEILE = "https://discord.example/urteile";
      await R.discordMelden(report, { art: "verwarnung" });
      await R.discordMelden(report, { art: "kein-vergehen" });
      assert.strictEqual(aufrufe.length, 0);
      await R.discordMelden(report, { art: "strafpunkte", punkte: 6 });
      assert.strictEqual(aufrufe.length, 1);
      assert.strictEqual(aufrufe[0][0], "https://discord.example/urteile");
      const karte = aufrufe[0][1].embeds[0];
      assert.strictEqual(karte.title, "Urteil · DSRS · Runde 3");
      assert.deepStrictEqual(karte.fields.map((f) => f.value), ["Tom Muster", "6 Strafpunkte"]);
      assert.deepStrictEqual(aufrufe[0][1].allowed_mentions, { parse: [] });
    } finally {
      global.fetch = alt.fetch;
      for (const [k, v] of [["LIGA_DISCORD_WEBHOOK", alt.liga], ["LIGA_DISCORD_WEBHOOK_URTEILE", alt.urteile]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  },
  "Kalender: Link ist signiert, fremde oder veränderte Links gelten nicht": () => {
    const k = S.kalenderSchluessel("123456789");
    assert.strictEqual(S.kalenderPruefen(k), "123456789");
    assert.strictEqual(S.kalenderPruefen(k.replace("123456789", "123456780")), null);
    assert.strictEqual(S.kalenderPruefen("123456789-abc"), null);
    assert.strictEqual(S.kalenderPruefen(""), null);
  },
  "Kalender: enthält nur eigene Rennen und kein Passwort, Absagen sind markiert": () => {
    const basis = { id: "r1", titel: "Runde 1, Spa; Test", serieName: "GT3", strecke: "Spa", start: iso(START), ende: iso(START + 36e5), status: "geplant", passwort: "geheim123", ich: { status: "starter", platz: 1 } };
    const ics = T.kalenderIcs([basis, { ...basis, id: "r2", status: "abgesagt" }, { ...basis, id: "r3", ich: null }], START - 1000);
    assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
    assert.ok(ics.includes("UID:r1@") && ics.includes("UID:r2@") && !ics.includes("UID:r3@"));
    assert.ok(ics.includes("SUMMARY:GT3: Runde 1\\, Spa\\; Test"));
    assert.ok(ics.includes("STATUS:CANCELLED"));
    assert.ok(!ics.includes("geheim123"));
    assert.ok(ics.split("\r\n").every((z) => z.length <= 61));
  },
  "Erinnerung: nur heutige Rennen laufender Serien, nie vor dem Morgen und nur einmal": async () => {
    const heute = Date.UTC(2026, 11, 10, 12, 0);
    const r = (id, serie, start, status = "geplant") => ({ id, serie, start: iso(start), status });
    const serien = { a: { status: "laeuft" }, b: { status: "geplant" }, c: { status: "beendet" } };
    assert.deepStrictEqual(T.rennenHeute([r("1", "a", heute + 36e5), r("2", "b", heute), r("3", "c", heute), r("4", "a", heute + 2 * 864e5), r("5", "a", heute, "abgesagt")], serien, heute).map((x) => x.id), ["1"]);
    const k = T.erinnerungKarte({ titel: "Runde 1", serieName: "GT3", strecke: "Spa", start: iso(heute), plaetze: 40, starter: [{}, {}], passwort: "geheim123" });
    assert.ok(!JSON.stringify(k).includes("geheim123"));
    assert.ok(JSON.stringify(k).includes("2 von 40"));
    assert.ok(!JSON.stringify(k).includes("Warteliste") && !k.fields.some((f) => f.name === "Ablauf"));
    const voll = T.erinnerungKarte({ titel: "Runde 1", serieName: "GT3", strecke: "Spa", start: iso(heute), schluss: iso(heute - 36e5), plaetze: 2, starter: [{}, {}], warteliste: [{}], training: "70 Min", renndauer: "65 Min" });
    assert.match(voll.description, /bis \*\*\d\d:\d\d Uhr\*\*.*fahrerbereich/);
    assert.strictEqual(voll.fields.find((f) => f.name === "Gemeldet").value, "2 von 2, 1 auf der Warteliste");
    assert.strictEqual(voll.fields.find((f) => f.name === "Ablauf").value, "Training 70 Min · Rennen 65 Min");
    const alt = process.env.LIGA_DISCORD_WEBHOOK;
    delete process.env.LIGA_DISCORD_WEBHOOK;
    assert.strictEqual(await T.erinnern(heute), false);
    if (alt !== undefined) process.env.LIGA_DISCORD_WEBHOOK = alt;
  },
  "Rennbericht: Rundenzeit und Karte aus dem Bericht": () => {
    assert.strictEqual(T.rundenzeit(1234560), "2:03.456");
    assert.strictEqual(T.rundenzeit(null), "");
    const karte = T.berichtKarte({ serie: "gt3", serieName: "GT3 Sprint", titel: "Runde 2", strecke: "Spa", klassen: [{ fahrzeugklasse: "GT3", podium: ["A", "B", "C"], schnellste: { name: "A", zeit: "2:03.456" }, aufholer: { name: "C", plaetze: 5 } }] }, true);
    assert.strictEqual(karte.description, "🥇 A\n🥈 B\n🥉 C\n⏱️ Schnellste Runde: A, 2:03.456\n📈 Fahrer des Tages: C, 5 Plätze gutgemacht");
    assert.strictEqual(karte.image.url, "attachment://rennbericht.jpg");
    assert.ok(karte.fields.every((f) => f.value.length >= 1));
  },
  "Rennbericht: jede Klasse mit eigener schnellster Runde, Namen als Erwähnung": () => {
    const karte = T.berichtKarte({
      serie: "s", serieName: "Multi", titel: "Runde 1", strecke: "Spa", erwaehnungen: { A: "123456789012345678", D: "kaputt" },
      klassen: [
        { fahrzeugklasse: "GT3", podium: ["A", "B", "C"], schnellste: { name: "B", zeit: "2:03.456" }, aufholer: null },
        { fahrzeugklasse: "GT4", podium: ["D", "E"], schnellste: { name: "E", zeit: "2:20.000" }, aufholer: { name: "D", plaetze: 3 } },
      ],
    }, false);
    const [gt3, gt4] = karte.description.split("\n\n");
    assert.strictEqual(gt3, "**GT3**\n🥇 <@123456789012345678>\n🥈 B\n🥉 C\n⏱️ Schnellste Runde: B, 2:03.456");
    assert.strictEqual(gt4, "**GT4**\n🥇 D\n🥈 E\n⏱️ Schnellste Runde: E, 2:20.000\n📈 Fahrer des Tages: D, 3 Plätze gutgemacht");
    assert.deepStrictEqual(karte.fields.map((f) => f.name), ["Serie", "Strecke"]);
    assert.ok(!karte.image);
  },
  "Prüfung nach dem Rennen: No-Shows und auffällige Incidents": () => {
    const fahrer = (cust, incidents) => ({ cust, name: `F${cust}`, incidents });
    const ruhig = Array.from({ length: 9 }, (_, i) => fahrer(String(i + 1), 1));
    const p = D.pruefungNachRennen({ fahrer: [...ruhig, fahrer("99", 12)] }, [{ name: "F1", cust: "1", discordId: "a" }, { name: "Weg", cust: "50", discordId: "b" }, { name: "Ohne ID", cust: "", discordId: "c" }]);
    assert.deepStrictEqual(p.noShows, [{ name: "Weg", discordId: "b" }]);
    assert.deepStrictEqual(p.incidents.map((f) => f.cust), ["99"]);
    assert.strictEqual(p.erledigt, false);
    assert.strictEqual(D.pruefungNachRennen({ fahrer: ruhig }, [{ name: "F1", cust: "1" }]), null);
  },
  "Strafpunktekonto: ohne Reglement zählen nur eingetragene Punkte": () => {
    const privat = { strafen: [{ cust: "1", name: "A", punkte: 6 }, { cust: "1", name: "A", punkte: 6 }, { cust: "2", name: "B", punkte: 5 }], verwarnungen: [{ cust: "2", name: "B" }, { cust: "2", name: "B" }], zeitstrafen: [{ cust: "2", name: "B", sekunden: 30 }] };
    const lies = (s) => Strafkonto.konten({ id: "s", name: "S", ...s }, privat, [], KATALOG).map((k) => [k.cust, k.punkte, k.faellig]);
    assert.deepStrictEqual(lies({ strafpunkteGrenze: 10 }), [["1", 12, true], ["2", 5, false]]);
    assert.deepStrictEqual(lies({ strafpunkteGrenze: 0 }), [["1", 12, false], ["2", 5, false]]);
    assert.deepStrictEqual(lies({ typ: "event" }), []);
  },
  "Strafpunktekonto: erste Verwarnung frei, jede weitere ein Punkt": () => {
    const reports = [{ id: "r1", serie: "s", gegen: { cust: "1", name: "A" }, urteil: { art: "verwarnung", begruendung: "Erste", zeit: "2027-01-01T10:00:00.000Z" } }, { id: "r2", serie: "andere", gegen: { cust: "1", name: "A" }, urteil: { art: "verwarnung", begruendung: "Andere Season", zeit: "2027-01-02T10:00:00.000Z" } }];
    const hand = (tag) => ({ id: String(Date.parse(tag)), cust: "1", name: "A", grund: "Hand" });
    const [k] = Strafkonto.konten(REGL, { verwarnungen: [hand("2027-01-09T10:00:00Z"), hand("2027-01-05T10:00:00Z")] }, reports, KATALOG);
    assert.deepStrictEqual([k.punkte, k.verwarnungen, k.faellig], [2, 3, false]);
    assert.deepStrictEqual(k.verlauf.map((x) => [x.punkte, !!x.frei, x.ausReport]), [[0, true, true], [1, false, false], [1, false, false]]);
  },
  "Strafpunktekonto: Zeitstrafen und Disqualifikation nach Anlage A": () => {
    assert.deepStrictEqual([5, 7, 10, 15, 30, 60, 90, 3].map((s) => Strafkonto.punkteAusKatalog(KATALOG, "zeit", s)), [1, 1, 2, 2, 3, 4, 4, 0]);
    assert.strictEqual(Strafkonto.punkteAusKatalog(KATALOG, "dsq"), 5);
    assert.strictEqual(Strafkonto.punkteAusKatalog(null, "dsq"), 0);
    const [k] = Strafkonto.konten(REGL, { zeitstrafen: [{ cust: "1", name: "A", sekunden: 10 }], disqualifikationen: [{ cust: "1", name: "A" }], strafen: [{ cust: "1", name: "A", punkte: 2 }] }, [], KATALOG);
    assert.strictEqual(k.punkte, 9);
  },
  "Strafpunktekonto: verbüßte Rennsperre löscht nur die Punkte davor": () => {
    const am = (tag, mehr) => ({ id: String(Date.parse(`2027-01-${tag}T10:00:00Z`)), cust: "1", name: "A", ...mehr });
    const strafen = [am("01", { punkte: 7 }), am("05", { punkte: 6 }), am("07", { punkte: 2 })];
    const stand = (rennsperren, mehr = strafen) => { const [k] = Strafkonto.konten(REGL, { strafen: mehr, rennsperren }, [], KATALOG); return [k.punkte, k.faellig, k.verlauf.filter((x) => x.verfallen).length]; };
    assert.deepStrictEqual(stand([]), [15, true, 0]);
    // Die Punkte vom 07. kamen nach dem Erreichen der Grenze und bleiben
    assert.deepStrictEqual(stand([am("10", { anlass: "sperre" })]), [2, false, 2]);
    // Ein offenes Pflichtgespräch oder eine Sperre vor dem Erreichen der Grenze löscht nichts
    assert.deepStrictEqual(stand([am("10", { anlass: "gespraech" })]), [15, true, 0]);
    assert.deepStrictEqual(stand([am("03", { anlass: "sperre" })]), [15, true, 0]);
    // Danach erneut zwölf Punkte: wieder fällig, die alte Sperre zählt nicht doppelt
    assert.deepStrictEqual(stand([am("10", { anlass: "sperre" })], [...strafen, am("20", { punkte: 10 })]), [12, true, 2]);
  },
  "Strafpunktekonto: der Fahrer sieht nur sein Konto, ohne interne Gründe": () => {
    const reports = [{ id: "r1", serie: "s", gegen: { cust: "1", name: "A" }, urteil: { art: "verwarnung", begruendung: "Aus Urteil", zeit: "2027-01-01T10:00:00.000Z" } }];
    const liste = Strafkonto.konten(REGL, { strafen: [{ cust: "1", name: "A", punkte: 3, grund: "Intern" }, { cust: "2", name: "Berta", punkte: 9 }] }, reports, KATALOG);
    const eigen = Strafkonto.eigenes(liste, "1", REGL);
    assert.strictEqual(eigen.punkte, 3);
    assert.ok(!/Intern|Berta/.test(JSON.stringify(eigen)) && /Aus Urteil/.test(JSON.stringify(eigen)));
    assert.deepStrictEqual([Strafkonto.eigenes(liste, "7", REGL).punkte, Strafkonto.eigenes(liste, "7", REGL).verlauf], [0, []]);
  },
  "Abstimmung: Stimmen bleiben verborgen, bis man selbst abgestimmt hat": () => {
    const r = { von: { discordId: "1" }, gegen: { discordId: "2" } };
    R.stimmeSetzen(r, { id: "10", name: "Anna" }, { art: "strafpunkte", punkte: 3, notiz: "" });
    const fremd = R.stimmenSicht(r, "11");
    assert.deepStrictEqual([fremd.anzahl, fremd.liste, fremd.mehrheit, fremd.eigene], [1, null, null, null]);
    assert.ok(!JSON.stringify(fremd).includes("Anna"));
    R.stimmeSetzen(r, { id: "10", name: "Anna" }, { art: "verwarnung", notiz: "" });
    assert.strictEqual(r.stimmen.length, 1);
    assert.strictEqual(r.stimmen[0].art, "verwarnung");
    R.stimmeSetzen(r, { id: "11", name: "Ben" }, { art: "verwarnung", notiz: "" });
    const eigen = R.stimmenSicht(r, "11");
    assert.strictEqual(eigen.liste.length, 2);
    assert.ok(eigen.liste.every((s) => s.von === undefined));
    assert.strictEqual(eigen.mehrheit.art, "verwarnung");
  },
  "Abstimmung: Mehrheit braucht zwei gleiche Stimmen, bei Gleichstand gibt es keine": () => {
    const s = (art, punkte) => ({ art, punkte });
    assert.strictEqual(R.mehrheit([s("verwarnung")]), null);
    assert.strictEqual(R.mehrheit([s("verwarnung"), s("dsq")]), null);
    assert.strictEqual(R.mehrheit([s("verwarnung"), s("verwarnung"), s("dsq"), s("dsq")]), null);
    const z = (sekunden) => ({ art: "zeitstrafe", sekunden });
    assert.strictEqual(R.mehrheit([z(5), z(10)]), null, "5 und 10 Sekunden sind nicht dieselbe Strafe");
    assert.deepStrictEqual([R.mehrheit([z(5), z(10), z(10)]).sekunden, R.mehrheit([z(5), z(10), z(10)]).anzahl], [10, 2]);
    const m = R.mehrheit([s("strafpunkte", 3), s("strafpunkte", 3), s("strafpunkte", 6), s("dsq")]);
    assert.deepStrictEqual([m.art, m.anzahl, m.punkte], ["strafpunkte", 2, 3]);
  },
  "Abstimmung: Stimme wird wie ein Urteil geprüft": () => {
    assert.throws(() => R.pruefeStimme({ art: "strafpunkte" }), /ganze Zahl/);
    assert.throws(() => R.pruefeStimme({ art: "unsinn" }), /Entscheidung/);
    assert.deepStrictEqual(R.pruefeStimme({ art: "zeitstrafe", sekunden: "5", notiz: " x " }), { art: "zeitstrafe", sekunden: 5, notiz: "x" });
  },
  "Fallakte: Rennkontext aus dem passenden Ergebnis, Vorlage bleibt am Urteil": () => {
    const start = Date.UTC(2026, 10, 10, 19);
    const ergebnis = (id, t) => ({ id, start: iso(t), fahrer: [{ cust: "1", name: "A", start: 3, gesamt: 1, runden: 30, incidents: 2, besteRunde: 1 }, { cust: "2", name: "B", start: 1, gesamt: 2, runden: 30, incidents: 6, besteRunde: 2, klassenAbstand: -1 }] });
    const k = R.rennKontext({ start: iso(start), von: { cust: "1" }, gegen: { cust: "2" } }, [ergebnis("alt", start - 7 * 864e5), ergebnis("neu", start + 6e5)]);
    assert.strictEqual(k.ergebnis, "neu");
    assert.deepStrictEqual([k.von.ziel, k.gegen.incidents], [1, 6]);
    assert.deepStrictEqual([k.von.fuehrungsrunde, k.gegen.fuehrungsrunde], [null, false], "Überrundet nur, wenn die Datei das sagt");
    assert.strictEqual(R.rennKontext({ start: iso(start), von: { cust: "1" }, gegen: { cust: "2" } }, [ergebnis("alt", start - 7 * 864e5)]), null);
    assert.strictEqual(R.pruefeUrteil({ art: "verwarnung", begruendung: "Leichter Kontakt", vergehen: "kontakt-leicht" }).vergehen, "kontakt-leicht");
  },
  "Akte: direkt eingetragene Verwarnungen zählen mit": () => {
    const a = R.fahrerAkte([], [{ serie: "gt3", serieName: "GT3", privat: { strafen: [], verwarnungen: [{ id: "1", cust: "7", grund: "01.0" }, { id: "2", cust: "8" }] } }], { cust: "7", discordId: "" });
    assert.deepStrictEqual([a.summen.verwarnungen, a.summen.strafpunkte, a.strafen.length, a.strafen[0].typ], [1, 0, 1, "verwarnung"]);
  },
  "Geplant: Anmeldung ist zu, ein Termin startet die Serie nicht von selbst": () => {
    assert.strictEqual(D.wirksamerStatus({ id: "gt3", status: "geplant" }, [SERIENRENNEN], START + 1), "geplant");
    const serien = { gt3: { status: "geplant", anmeldungOffen: true, name: "GT3" } };
    const r = A.baueRennen([SERIENRENNEN], [], { ...OPT, serien })[0];
    assert.strictEqual(r.anmeldungZu, true);
    assert.strictEqual(r.anmeldungFolgt, true);
    const [s] = A.baueSerien([{ id: "gt3", name: "GT3", status: "geplant", anmeldungOffen: true, klassen: [] }], [], { discordId: "2", profil: null, klasseFuer: () => null });
    assert.strictEqual(s.status, "geplant");
    assert.strictEqual(s.anmeldungOffen, false);
    const offen = A.baueRennen([SERIENRENNEN], [], { ...OPT, serien: { gt3: { status: "anmeldung", name: "GT3" } } })[0];
    assert.strictEqual(offen.anmeldungZu, false);
    assert.strictEqual(offen.anmeldungFolgt, false);
  },
  "Private Season: Anfrage statt Anmeldung, keine Gäste, Voraussetzungen nur mit Haken": () => {
    const basis = { name: "GT3", rennenGesamt: 8, gewerteteRennen: 8, punkte: "25 18", punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 75, anmeldeschlussMinuten: 60, klassen: [{ name: "Alle", min: 0, max: "" }] };
    assert.deepStrictEqual([D.pruefeSerie(basis).aufAnfrage, D.pruefeSerie(basis).voraussetzungen], [false, ""]);
    assert.deepStrictEqual([D.pruefeSerie({ ...basis, aufAnfrage: true, voraussetzungen: " iRating ab 1500 " }).aufAnfrage, D.pruefeSerie({ ...basis, aufAnfrage: true, voraussetzungen: " iRating ab 1500 " }).voraussetzungen], [true, "iRating ab 1500"]);
    assert.strictEqual(D.pruefeSerie({ ...basis, voraussetzungen: "x" }).voraussetzungen, "", "Ohne Haken keine Voraussetzungen");
    assert.strictEqual(D.pruefeSerie({ ...basis, typ: "event", aufAnfrage: true }).aufAnfrage, false, "Events sind nie privat");
    const serien = { gt3: { status: "anmeldung", name: "GT3", aufAnfrage: true } };
    assert.strictEqual(A.baueRennen([SERIENRENNEN], [], { ...OPT, discordId: "2", serien })[0].nurFreigegeben, true, "Ohne Freigabe kein Gaststart");
    assert.strictEqual(A.baueRennen([SERIENRENNEN], [mitglied("gt3", "2", 100)], { ...OPT, discordId: "2", serien })[0].nurFreigegeben, false, "Freigegebene Fahrer sind normal dabei");
    assert.strictEqual(A.baueRennen([SERIENRENNEN], [], { ...OPT, discordId: "2", serien: { gt3: { status: "anmeldung", name: "GT3" } } })[0].nurFreigegeben, false);
    const liste = [{ id: "gt3", name: "GT3", status: "anmeldung", aufAnfrage: true, voraussetzungen: "Pre-Test", klassen: [] }];
    const [mitAnfrage] = A.baueSerien(liste, [], { discordId: "2", profil: null, klasseFuer: () => null, anfragen: new Set(["gt3"]) });
    assert.deepStrictEqual([mitAnfrage.aufAnfrage, mitAnfrage.voraussetzungen, mitAnfrage.anfrage], [true, "Pre-Test", true]);
    const [dabei] = A.baueSerien(liste, [mitglied("gt3", "2", 100)], { discordId: "2", profil: null, klasseFuer: () => null, anfragen: new Set(["gt3"]) });
    assert.strictEqual(dabei.anfrage, false, "Wer schon dabei ist, hat keine offene Anfrage mehr");
  },
  "Gaststart: einzelnes Rennen einer offenen Season nur per Anfrage": () => {
    const offen = { gt3: { status: "anmeldung", name: "GT3" } };
    const r = (e, o) => A.baueRennen([SERIENRENNEN], e, { ...OPT, discordId: "2", serien: offen, ...o })[0];
    assert.strictEqual(r([]).gastNoetig, true, "Ohne Season braucht es eine Gastanfrage");
    assert.strictEqual(r([mitglied("gt3", "2", 100)]).gastNoetig, false, "Season-Fahrer melden sich normal");
    assert.strictEqual(r([], { gastAnfragen: new Set(["s1r"]) }).gastAnfrage, true, "Offene Anfrage wird angezeigt");
    assert.strictEqual(A.baueRennen([SERIENRENNEN], [], { ...OPT, discordId: "2", serien: { gt3: { status: "anmeldung", name: "GT3", aufAnfrage: true } } })[0].gastNoetig, false, "Private Seasons kennen keine Gäste");
    assert.strictEqual(A.baueRennen([SERIENRENNEN], [], { ...OPT, discordId: "2", serien: { gt3: { status: "anmeldung", name: "GT3", typ: "event" } } })[0].gastNoetig, false, "Events kennen keine Gäste");
    assert.strictEqual(baue([]).gastNoetig, false, "Rennen ohne Season brauchen keine Anfrage");
  },
  "Gaststart: Erinnerungen zur iRacing-Liga vor und nach dem Rennen": () => {
    const G2 = require("../api/_lib/liga-gaeste");
    const rennen = [{ ...SERIENRENNEN }];
    const serien = [{ id: "gt3", name: "GT3", status: "anmeldung", rennenGesamt: 8 }, { id: "gt4", name: "GT4", status: "anmeldung", rennenGesamt: 8 }];
    const gast = (zusatz) => ({ rennen: "s1r", discordId: "9", name: "Gast", custId: "4711", inLiga: false, entfernt: false, ...zusatz });
    const gemeldet = [eintrag("s1r", "9", 100)];
    const vorher = { rennen, alle: gemeldet, serien, jetzt: START - 864e5 };
    assert.deepStrictEqual(G2.ligaHinweise([gast()], vorher).map((h) => [h.schritt, h.custId]), [["aufnehmen", "4711"]]);
    assert.strictEqual(G2.ligaHinweise([gast({ inLiga: "x" })], vorher).length, 0, "Aufgenommen: vor dem Rennen nichts mehr zu tun");
    assert.strictEqual(G2.ligaHinweise([gast()], { ...vorher, alle: [] }).length, 0, "Abgemeldeter Gast, nie aufgenommen: keine Erinnerung");
    const nachher = { ...vorher, jetzt: START + 5 * 3600e3 };
    assert.deepStrictEqual(G2.ligaHinweise([gast({ inLiga: "x" })], nachher).map((h) => h.schritt), ["entfernen"]);
    assert.strictEqual(G2.ligaHinweise([gast({ inLiga: "x", entfernt: "y" })], nachher).length, 0, "Entfernt: erledigt");
    assert.strictEqual(G2.ligaHinweise([gast({ inLiga: "x" })], { ...nachher, jetzt: START + 15 * 864e5 }).length, 0, "Nach zwei Wochen keine Erinnerung mehr");
    assert.strictEqual(G2.ligaHinweise([gast()], { ...vorher, alle: [...gemeldet, mitglied("gt4", "9", 50)] }).length, 0, "Wer in einer anderen Season ist, ist schon in der iRacing-Liga");
    // Pre-Test mit zwei Rennen: eigener Server mit Passwort, keine iRacing-Liga, also nichts aufzunehmen
    assert.strictEqual(G2.ligaHinweise([gast()], { ...vorher, serien: [{ ...serien[0], rennenGesamt: 2 }, serien[1]] }).length, 0, "Kurze Serie ohne iRacing-Liga");
    assert.strictEqual(G2.brauchtLiga({ rennenGesamt: 3 }), true);
    assert.strictEqual(G2.brauchtLiga({ rennenGesamt: 2 }), false);
    assert.strictEqual(G2.brauchtLiga({ rennenGesamt: 10, typ: "event" }), false);
  },
  "Gaststart: Link zur iRacing-Liga und Texte der Direktnachricht": () => {
    const G2 = require("../api/_lib/liga-gaeste");
    assert.strictEqual(G2.ligaLinkPruefen(""), "");
    assert.match(G2.ligaLinkPruefen(" https://members-ng.iracing.com/web/racing/leagues/league?id=1 "), /^https:\/\/members-ng\.iracing\.com\//);
    assert.throws(() => G2.ligaLinkPruefen("https://boese.example/iracing.com"), /iracing\.com/);
    assert.throws(() => G2.ligaLinkPruefen("http://members.iracing.com/x"), /iracing\.com/);
    assert.throws(() => G2.ligaLinkPruefen("kein link"), /https/);
    const serie = { name: "GT3", rennenGesamt: 8 }, r = { titel: "Rennen 2", datum: "2026-12-10", startzeit: "20:00" };
    assert.match(G2.freigabeText(serie, r, "https://members-ng.iracing.com/x"), /members-ng\.iracing\.com\/x/);
    assert.match(G2.freigabeText(serie, r, ""), /nimmt dich die Rennleitung/);
    assert.match(G2.freigabeText(serie, r, ""), /10\.12\.2026, 20:00 Uhr/);
    assert.match(G2.freigabeText(serie, r, ""), /nur für dieses Rennen/);
    const kurz = G2.freigabeText({ name: "Pre-Test", rennenGesamt: 2 }, r, "https://members-ng.iracing.com/x");
    assert.ok(/Server und Passwort/.test(kurz) && !/iRacing-Liga/.test(kurz), "Ohne iRacing-Liga: Hinweis auf Server und Passwort");
    assert.match(G2.ablehnungText(serie, r, "Feld voll"), /Grund: Feld voll/);
  },
  "Gaststart: Anfragen werden je Fahrer und Rennen gespeichert": async () => {
    const G2 = require("../api/_lib/liga-gaeste");
    const db = supabaseAttrappe();
    try {
      await G2.anfrageSpeichern("9", "s1r", { name: "Gast", custId: "4711", nachricht: "Hallo" });
      await G2.anfrageSpeichern("9", "s2r", { name: "Gast" });
      await G2.anfrageSpeichern("8", "s1r", { name: "Zweiter" });
      assert.deepStrictEqual([...(await G2.eigeneAnfragen("9"))].sort(), ["s1r", "s2r"]);
      assert.deepStrictEqual((await G2.alleAnfragen()).map((a) => [a.discordId, a.rennen]).sort(), [["8", "s1r"], ["9", "s1r"], ["9", "s2r"]]);
      assert.strictEqual((await G2.anfrageLesen("9", "s1r")).nachricht, "Hallo");
      await G2.anfragenDesRennens("s1r");
      assert.deepStrictEqual((await G2.alleAnfragen()).map((a) => a.rennen), ["s2r"], "Anfragen eines gelöschten Rennens gehen mit");
      await G2.gastSpeichern("s2r", "9", { name: "Gast", inLiga: false, entfernt: false });
      assert.strictEqual((await G2.gastLesen("s2r", "9")).name, "Gast");
      await G2.gaesteDesRennens("s2r");
      assert.strictEqual(await G2.gastLesen("s2r", "9"), null);
    } finally { db.ende(); }
  },
  "Season: Wer für die Season gemeldet ist, steht in allen Runden": () => {
    const runden = Array.from({ length: 8 }, (_, i) => ({ ...SERIENRENNEN, id: `r${i + 1}`, titel: `Runde ${i + 1}`, datum: `2026-12-${String(10 + i).padStart(2, "0")}`, plaetze: 40 }));
    const stand = A.baueRennen(runden, [mitglied("gt3", "2", 100)], { ...OPT, discordId: "2" });
    assert.strictEqual(stand.length, 8);
    assert.ok(stand.every((r) => r.ich && r.ich.status === "starter" && r.ich.quelle === "serie" && r.starter.length === 1));
  },
  "Season: Eine Einzelmeldung gilt nur für dieses eine Rennen": () => {
    const runden = [{ ...SERIENRENNEN, id: "r1", plaetze: 40 }, { ...SERIENRENNEN, id: "r2", datum: "2026-12-17", plaetze: 40 }];
    const [eins, zwei] = A.baueRennen(runden, [eintrag("r1", "2", 100)], { ...OPT, discordId: "2" });
    assert.strictEqual(eins.ich.quelle, "rennen");
    assert.strictEqual(zwei.ich, null);
  },
  "Speicher: Text und Bilder kommen unverändert zurück, fehlende Dateien sind null": async () => {
    const a = supabaseAttrappe();
    try {
      await B.blobPut("liga/daten/a.json", '{"ä":1}', "application/json");
      const bild = Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2, 255]);
      await B.blobPut("liga/daten/bilder/x", bild, "image/jpeg");
      assert.strictEqual(await B.blobGet("liga/daten/a.json"), '{"ä":1}');
      assert.ok((await B.blobGetBinaer("liga/daten/bilder/x")).equals(bild));
      assert.strictEqual(await B.blobGet("liga/fehlt"), null);
      assert.strictEqual(await B.blobGetBinaer("liga/fehlt"), null);
      const schreiben = a.anfragen.find((x) => x.o.method === "POST");
      assert.strictEqual(schreiben.o.headers.apikey, "sb_secret_test");
      assert.strictEqual(schreiben.o.headers.authorization, undefined);
      assert.strictEqual(schreiben.url.searchParams.get("on_conflict"), "pfad");
      assert.ok(schreiben.o.headers.prefer.includes("merge-duplicates"));
      assert.ok(schreiben.url.href.startsWith("https://projekt.supabase.co/rest/v1/dateien?"));
    } finally { a.ende(); }
  },
  "Speicher: Überschreiben ersetzt die Datei, die Auflistung liefert Pfad und Datum": async () => {
    const a = supabaseAttrappe();
    try {
      await B.blobPut("liga/reports/a.json", "1", "text/plain");
      await B.blobPut("liga/reports/a.json", "2", "text/plain");
      await B.blobPut("liga/reportsx/b.json", "3", "text/plain");
      const liste = await B.blobList("liga/reports/");
      assert.strictEqual(liste.length, 1);
      assert.deepStrictEqual(Object.keys(liste[0]), ["pathname", "uploadedAt"]);
      assert.ok(!Number.isNaN(Date.parse(liste[0].uploadedAt)));
      assert.deepStrictEqual(await B.blobInhalte("liga/reports/"), [["liga/reports/a.json", "2"]]);
    } finally { a.ende(); }
  },
  "Speicher: Auflistung holt alle Seiten über 1.000 Zeilen hinaus": async () => {
    const a = supabaseAttrappe();
    try {
      for (let i = 0; i < 2300; i++) a.zeilen.set("liga/x/" + String(i).padStart(5, "0"), { pfad: "liga/x/" + String(i).padStart(5, "0"), inhalt: "1", binaer: false, geaendert: "2026-11-10T08:00:00+00:00" });
      const liste = await B.blobList("liga/x/");
      assert.strictEqual(liste.length, 2300);
      assert.strictEqual(new Set(liste.map((b) => b.pathname)).size, 2300);
      assert.strictEqual(a.anfragen.length, 3);
      assert.strictEqual(liste[0].uploadedAt, "2026-11-10T08:00:00.000Z");
    } finally { a.ende(); }
  },
  "Speicher: Löschen trifft genau die Pfade, auch viele und mit Sonderzeichen": async () => {
    const a = supabaseAttrappe();
    try {
      const pfade = Array.from({ length: 60 }, (_, i) => "liga/anmeldungen/r1/" + i + "~a_b~c-d");
      for (const p of pfade) await B.blobPut(p, "1", "text/plain");
      await B.blobPut("liga/bleibt", "1", "text/plain");
      await B.blobDelete(pfade);
      await B.blobDelete([]);
      assert.deepStrictEqual([...a.zeilen.keys()], ["liga/bleibt"]);
      assert.strictEqual(a.anfragen.filter((x) => x.o.method === "DELETE").length, 3);
    } finally { a.ende(); }
  },
  "Speicher: Bedingtes Schreiben greift nur beim gelesenen Stand": async () => {
    const a = supabaseAttrappe();
    try {
      assert.strictEqual(await B.blobPutWenn("liga/x.json", "1", "application/json", null), true);
      assert.strictEqual(await B.blobPutWenn("liga/x.json", "2", "application/json", null), false, "Anlegen nur, wenn es die Datei noch nicht gibt");
      const { text, stand } = await B.blobGetMitStand("liga/x.json");
      assert.strictEqual(text, "1");
      assert.strictEqual(await B.blobPutWenn("liga/x.json", "3", "application/json", stand), true);
      assert.strictEqual(await B.blobPutWenn("liga/x.json", "4", "application/json", stand), false, "Alter Stand darf nicht mehr schreiben");
      assert.strictEqual(await B.blobGet("liga/x.json"), "3");
      assert.notStrictEqual((await B.blobGetMitStand("liga/x.json")).stand, stand);
      assert.deepStrictEqual(await B.blobGetMitStand("liga/fehlt"), { text: null, stand: null });
    } finally { a.ende(); }
  },
  "Gleichzeitig: Zwei Strafen in derselben Serie gehen beide nicht verloren": async () => {
    const a = supabaseAttrappe();
    try {
      await Promise.all(["a", "b", "c"].map((id) => D.privatAendern("gt3", (p) => ({ ...p, strafen: [...p.strafen, { id }] }))));
      const p = await D.privatLesen("gt3");
      assert.deepStrictEqual(p.strafen.map((s) => s.id).sort(), ["a", "b", "c"]);
      assert.deepStrictEqual(p.einstufung, {});
      // Eine Prüfung in der Änderung läuft gegen den aktuellen Stand und bricht ab, ohne zu schreiben.
      await assert.rejects(() => D.privatAendern("gt3", () => { throw new D.Hinweis("nein"); }), /nein/);
      assert.strictEqual((await D.privatLesen("gt3")).strafen.length, 3);
    } finally { a.ende(); }
  },
  "Gleichzeitig: Zwei Stewards stimmen ab, beide Stimmen bleiben": async () => {
    const a = supabaseAttrappe();
    try {
      await B.blobPut("liga/daten/reports/r1.json", JSON.stringify({ serie: "gt3", notizen: "x" }), "application/json");
      await Promise.all([{ id: "1", name: "A" }, { id: "2", name: "B" }].map((wer) => R.aendern("r1", (r) => { R.stimmeSetzen(r, wer, { art: "verwarnung" }); })));
      const r = await R.lesen("r1");
      assert.deepStrictEqual(r.stimmen.map((s) => s.von).sort(), ["1", "2"]);
      assert.strictEqual(r.notizen, "x");
      assert.strictEqual(r.id, "r1");
      assert.strictEqual(JSON.parse(a.zeilen.get("liga/daten/reports/r1.json").inhalt).id, undefined, "Die Kennung steht nur im Pfad");
      await assert.rejects(() => R.aendern("fehlt", () => {}), /gibt es nicht/);
    } finally { a.ende(); }
  },
  "Fahrzeug: Liste der Season, Vergleich mit der iRacing-Datei und Prüfung nach dem Rennen": () => {
    const F = require("../api/_lib/liga-fahrzeuge");
    assert.deepStrictEqual(F.pruefeModelle("BMW M4 GT3\n  Porsche 911 GT3 R (992) \n\nbmw m4 gt3"), ["BMW M4 GT3", "Porsche 911 GT3 R (992)"]);
    assert.deepStrictEqual(F.pruefeModelle(""), []);
    assert.strictEqual(F.gleichesModell("BMW M4 GT3", "bmw  m4-gt3"), true);
    assert.strictEqual(F.gleichesModell("BMW M4 GT3", "BMW M4 GT3 EVO"), false, "Ähnlicher Name ist ein anderes Auto");
    const serie = { modelle: ["BMW M4 GT3", "Ferrari 296 GT3"] };
    assert.strictEqual(F.modellPruefen(serie, "Ferrari 296 GT3"), "Ferrari 296 GT3");
    assert.strictEqual(F.modellPruefen(serie, "ferrari 296 gt3"), "Ferrari 296 GT3", "Schreibweise aus der Datei wird erkannt");
    assert.throws(() => F.modellPruefen(serie, ""), /Fahrzeug/);
    assert.strictEqual(F.modellPruefen({ modelle: [] }, ""), "", "Ohne Liste keine Wahl");
    const ergebnis = { fahrer: [{ cust: "1", name: "Anna", fahrzeug: "BMW M4 GT3" }, { cust: "2", name: "Ben", fahrzeug: "Ferrari 296 GT3" }, { cust: "3", name: "Cem", fahrzeug: "" }, { cust: "4", name: "Gast", fahrzeug: "Audi R8 LMS EVO II GT3" }] };
    const discord = new Map([["1", "d1"], ["2", "d2"], ["3", "d3"]]);
    const fahrzeuge = new Map([["d1", { modell: "BMW M4 GT3" }], ["d2", { modell: "BMW M4 GT3" }], ["d3", { modell: "BMW M4 GT3" }]]);
    assert.deepStrictEqual(F.abweichungen(ergebnis, discord, fahrzeuge), [{ name: "Ben", cust: "2", discordId: "d2", gemeldet: "BMW M4 GT3", gefahren: "Ferrari 296 GT3" }], "Ohne Fahrzeug in der Datei und ohne Meldung keine Abweichung");
    const p = D.pruefungNachRennen({ fahrer: [{ cust: "1", name: "A", incidents: 0 }] }, [], [{ name: "Ben" }]);
    assert.strictEqual(p.fahrzeuge.length, 1);
    assert.strictEqual(D.pruefungNachRennen({ fahrer: [{ cust: "1", name: "A", incidents: 0 }] }, []), null);
    const basis = { name: "GT3", rennenGesamt: 8, gewerteteRennen: 8, punkte: "25 18", punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 75, anmeldeschlussMinuten: 60, klassen: [{ name: "Alle", min: 0, max: "" }] };
    assert.deepStrictEqual([D.pruefeSerie(basis).modelle, D.pruefeSerie(basis).freieWechsel], [[], 0]);
    assert.deepStrictEqual([D.pruefeSerie({ ...basis, modelle: "BMW M4 GT3", freieWechsel: "1" }).modelle, D.pruefeSerie({ ...basis, freieWechsel: "1" }).freieWechsel], [["BMW M4 GT3"], 1]);
  },
  "Fahrzeug: ein freier Wechsel, danach nur per Antrag, Rennleitung entscheidet": async () => {
    const F = require("../api/_lib/liga-fahrzeuge");
    const a = supabaseAttrappe();
    try {
      const serie = { id: "gt3", modelle: ["BMW M4 GT3", "Ferrari 296 GT3", "Porsche 911 GT3 R (992)"], freieWechsel: 1 };
      await assert.rejects(() => F.wechseln(serie, "11", "Ferrari 296 GT3"), /nicht angemeldet/);
      await F.waehlen(serie, "11", "BMW M4 GT3", "Anna");
      await F.waehlen(serie, "11", "Ferrari 296 GT3", "Anna");
      assert.strictEqual((await F.lesen("gt3", "11")).modell, "BMW M4 GT3", "Die erste Wahl bleibt, eine zweite Anmeldung ändert nichts");
      assert.strictEqual((await F.wechseln(serie, "11", "BMW M4 GT3")).art, "gleich");
      const frei = await F.wechseln(serie, "11", "Ferrari 296 GT3");
      assert.deepStrictEqual([frei.art, frei.eintrag.modell, F.freiUebrig(serie, frei.eintrag)], ["frei", "Ferrari 296 GT3", 0]);
      await assert.rejects(() => F.wechseln(serie, "11", "Porsche 911 GT3 R (992)", "  ok "), /Begründung/);
      assert.strictEqual((await F.lesen("gt3", "11")).antrag, null, "Ohne Begründung entsteht kein Antrag");
      const antrag = await F.wechseln(serie, "11", "Porsche 911 GT3 R (992)", " Liegt mir\n besser ");
      assert.strictEqual(antrag.eintrag.antrag.grund, "Liegt mir besser");
      assert.deepStrictEqual([antrag.art, antrag.eintrag.modell, antrag.eintrag.antrag.nach], ["antrag", "Ferrari 296 GT3", "Porsche 911 GT3 R (992)"]);
      assert.deepStrictEqual((await F.offeneAntraege()).map((x) => [x.serie, x.discordId, x.name]), [["gt3", "11", "Anna"]]);
      assert.strictEqual((await F.wechseln(serie, "11", "Ferrari 296 GT3")).art, "zurueck", "Zurück zum eigenen Auto zieht den Antrag zurück");
      assert.strictEqual((await F.lesen("gt3", "11")).antrag, null);
      await F.wechseln(serie, "11", "Porsche 911 GT3 R (992)", "Liegt mir besser");
      await F.entscheiden(serie, "11", false);
      assert.deepStrictEqual([(await F.lesen("gt3", "11")).modell, (await F.lesen("gt3", "11")).antrag], ["Ferrari 296 GT3", null]);
      await F.wechseln(serie, "11", "Porsche 911 GT3 R (992)", "Liegt mir besser");
      const ja = await F.entscheiden(serie, "11", true);
      assert.deepStrictEqual([ja.modell, ja.wechsel.map((w) => w.art)], ["Porsche 911 GT3 R (992)", ["frei", "genehmigt"]]);
      await assert.rejects(() => F.entscheiden(serie, "11", true), /nicht mehr vor/);
      const gesetzt = await F.setzen(serie, "11", "bmw m4 gt3");
      assert.deepStrictEqual([gesetzt.modell, gesetzt.wechsel.slice(-1)[0].art], ["BMW M4 GT3", "rennleitung"]);
      assert.strictEqual((await F.derSerie("gt3")).get("11").modell, "BMW M4 GT3");
      await F.loeschen("gt3", "11");
      assert.strictEqual(await F.lesen("gt3", "11"), null);
    } finally { a.ende(); }
  },
  "Reports: nächstes Meldefenster für die Anzeige": () => {
    const R = require("../api/_lib/liga-reports");
    const start = Date.UTC(2026, 11, 20, 19, 0), ende = start + 45 * 6e4;
    const rennen = (zusatz) => ({ id: "x", titel: "Runde 1 · Spa", serie: "pt", serieName: "Pre-Test", status: "geplant", start: new Date(start).toISOString(), ende: new Date(ende).toISOString(), ich: { status: "starter" }, starter: [], ...zusatz });
    const serien = { pt: { reportStunden: 24 } };
    const n = R.naechstesFenster([rennen()], start - 864e5, serien);
    assert.deepStrictEqual([n.titel, n.ab, n.bis, n.stunden, n.laeuft], ["Runde 1 · Spa", new Date(ende + 30 * 6e4).toISOString(), new Date(ende + 24 * 3600e3).toISOString(), 24, false]);
    assert.strictEqual(R.naechstesFenster([rennen()], ende + 10 * 6e4, serien).laeuft, true, "Während der Cooldownphase");
    assert.strictEqual(R.naechstesFenster([rennen()], ende + 31 * 6e4, serien), null, "Fenster schon offen");
    assert.strictEqual(R.naechstesFenster([rennen({ ich: { status: "warteliste" } })], start - 864e5, serien), null, "Nur mit Startplatz");
    const [m] = R.meldbareRennen([rennen()], ende + 60 * 6e4, { pt: { reportStunden: 12 } });
    assert.deepStrictEqual([m.stunden, m.frist], [12, new Date(ende + 12 * 3600e3).toISOString()], "Frist der Season");
  },
  "Garage 61: Austritt nach Beitritt ist keine offene Anfrage": () => {
    const S = require("../api/_lib/liga-sichtung");
    const anfrage = "2026-12-01T10:00:00.000Z", drin = "2026-12-02T10:00:00.000Z", spaeter = "2026-12-05T10:00:00.000Z";
    assert.strictEqual(S.g61Status({ g61Anfrage: anfrage }, false), "gemeldet", "Angefragt, noch nie im Team");
    assert.strictEqual(S.g61Status({ g61Anfrage: anfrage }, true), "team");
    assert.strictEqual(S.g61Status({ g61Anfrage: anfrage, g61Drin: drin }, false), "ausgetreten", "War drin, ist raus");
    assert.strictEqual(S.g61Status({ g61Drin: drin }, false), "ausgetreten");
    assert.strictEqual(S.g61Status({ g61Anfrage: spaeter, g61Drin: drin }, false), "gemeldet", "Nach dem Austritt neu angefragt");
    assert.strictEqual(S.g61Status({}, false), "");
    assert.strictEqual(S.g61Status({ g61Anfrage: anfrage }, null), "gemeldet", "Garage 61 antwortet nicht, Anfrage bleibt sichtbar");
    assert.strictEqual(S.g61Status({}, null), "unbekannt");
    // Vermerkt wird nur, wenn noch nichts da ist oder eine neuere Anfrage vorliegt
    assert.deepStrictEqual([S.g61DrinNoetig({}), S.g61DrinNoetig({ g61Drin: drin }), S.g61DrinNoetig({ g61Drin: drin, g61Anfrage: spaeter }), S.g61DrinNoetig(null)], [true, false, true, false]);
  },
  "Sichtung: Season wählt iRating oder Sichtung, Pace-Grenzen werden geprüft": () => {
    const basis = { name: "GT3", rennenGesamt: 8, gewerteteRennen: 8, punkte: "25 18", punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 75, anmeldeschlussMinuten: 60, klassen: [{ name: "Pro", min: 2500, max: "" }, { name: "Pro-Am", min: 1500, max: 2499 }, { name: "Am", min: 0, max: 1499 }] };
    assert.deepStrictEqual(D.pruefeSerie(basis).einstufungArt, "irating");
    assert.strictEqual(D.pruefeSerie(basis).sichtungGrenzen, undefined);
    assert.deepStrictEqual(D.pruefeSerie({ ...basis, einstufungArt: "sichtung" }).sichtungGrenzen, [101.5, 103], "Leer heißt Standardwerte");
    assert.deepStrictEqual(D.pruefeSerie({ ...basis, einstufungArt: "sichtung", sichtungGrenzen: "101,2 / 102,8" }).sichtungGrenzen, [101.2, 102.8]);
    assert.deepStrictEqual(D.pruefeSerie({ ...basis, einstufungArt: "sichtung", sichtungGrenzen: "101.2, 103" }).sichtungGrenzen, [101.2, 103]);
    assert.throws(() => D.pruefeSerie({ ...basis, einstufungArt: "sichtung", sichtungGrenzen: "102" }), /2 Pace-Grenzen/);
    assert.throws(() => D.pruefeSerie({ ...basis, einstufungArt: "sichtung", sichtungGrenzen: "103 / 101" }), /steigen/);
    assert.strictEqual(D.pruefeSerie({ ...basis, einstufungArt: "sichtung", ohneKlassen: true }).einstufungArt, "irating", "Ohne Klassen gibt es nichts einzustufen");
  },
  "Sichtung: Einrichtung mit Zeitraum, Strecken, Runden, Wertung, Temperatur und Steckbrief": () => {
    const basis = { name: "GT3", rennenGesamt: 8, gewerteteRennen: 8, punkte: "25 18", punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 75, anmeldeschlussMinuten: 60, klassen: [{ name: "Pro", min: 2500, max: "" }, { name: "Am", min: 0, max: 2499 }], einstufungArt: "sichtung" };
    const leer = D.pruefeSerie(basis);
    assert.deepStrictEqual([leer.sichtungRunden, leer.sichtungWertung, leer.sichtungStrecken, leer.sichtungVon, leer.sichtungTempMin], [7, "beste", [], "", null], "Standardwerte");
    const s = D.pruefeSerie({ ...basis, sichtungVon: "2026-12-01", sichtungBis: "2026-12-14", sichtungRunden: "5", sichtungWertung: "schnitt", sichtungTempMin: "20", sichtungTempMax: "35",
      sichtungStrecken: [{ bib: "spa-gp", name: "Spa", g61: "12" }, { name: "Monza", iracing: "239" }, { name: "", g61: "" }], sichtungSteckbrief: { uhrzeit: "14:00", wetter: "Klar", unsinn: "weg" } });
    assert.deepStrictEqual(s.sichtungStrecken, [{ key: "spa-gp", bib: "spa-gp", name: "Spa", g61: 12, iracing: null }, { key: "ir-239", bib: "", name: "Monza", g61: null, iracing: 239 }], "Leere Zeilen fallen weg");
    assert.deepStrictEqual([s.sichtungRunden, s.sichtungWertung, s.sichtungTempMin, s.sichtungTempMax], [5, "schnitt", 20, 35]);
    assert.deepStrictEqual(s.sichtungSteckbrief, { uhrzeit: "14:00", wetter: "Klar", zustand: "", setup: "", temperatur: "" });
    assert.throws(() => D.pruefeSerie({ ...basis, sichtungVon: "2026-12-10", sichtungBis: "2026-12-01" }), /vor ihrem Beginn/);
    assert.throws(() => D.pruefeSerie({ ...basis, sichtungStrecken: [{ name: "Spa" }] }), /iRacing-Strecken-ID/);
    assert.throws(() => D.pruefeSerie({ ...basis, sichtungStrecken: [{ name: "Spa", iracing: 1 }, { name: "Spa 2", iracing: 1 }] }), /nur einmal/);
    assert.throws(() => D.pruefeSerie({ ...basis, sichtungTempMin: 40, sichtungTempMax: 20 }), /größer/);
    assert.throws(() => D.pruefeSerie({ ...basis, sichtungRunden: 0 }), /Saubere Runden/);
  },
  "Sichtung: Rundenserie, nur N saubere Runden am Stück in derselben Session und demselben Run": () => {
    const S = require("../api/_lib/liga-sichtung");
    const r = (lapNumber, lapTime, ok = true, extra) => ({ lapNumber, lapTime, ok, session: 1, run: 1, event: "e1", ...extra });
    // Runde 3 hat einen Fehler: 1–2 und 4–6 sind zu kurz für 3 am Stück, 4–7 reicht
    const runden = [r(1, 100), r(2, 99), r(3, 90, false), r(4, 101), r(5, 100.5), r(6, 100.2), r(7, 100.4)];
    assert.deepStrictEqual(S.besterVersuch(runden, 3, "beste"), { wert: 100.2, beste: 100.2, schnitt: 100.367, runden: [100.5, 100.2, 100.4], event: "e1", zeit: null }, "Bei gleicher bester Runde gewinnt der bessere Schnitt");
    assert.strictEqual(S.besterVersuch(runden, 3, "schnitt").wert, 100.367);
    assert.strictEqual(S.besterVersuch(runden, 5, "beste"), null, "Zu wenig Runden am Stück");
    // Lücke in den Rundennummern unterbricht die Serie, ebenso ein anderer Run
    assert.strictEqual(S.besterVersuch([r(1, 100), r(2, 100), r(4, 100)], 3, "beste"), null);
    assert.strictEqual(S.besterVersuch([r(1, 100), r(2, 100), r(3, 100, true, { run: 2 })], 3, "beste"), null);
    assert.strictEqual(S.besterVersuch([r(3, 100), r(1, 100), r(2, 99)], 3, "beste").wert, 99, "Reihenfolge der Lieferung egal");
    // Saubere Runde: In- und Outlap, Offtrack und unvollständige zählen nicht
    const l = { clean: true, lapTime: 100 };
    assert.strictEqual(S.sauber(l), true);
    ["pitIn", "pitOut", "offtrack", "incomplete"].forEach((k) => assert.strictEqual(S.sauber({ ...l, [k]: true }), false, k));
    assert.strictEqual(S.sauber({ ...l, clean: false }), false);
    const serie = { sichtungTempMin: 20, sichtungTempMax: 30 };
    assert.strictEqual(S.bedingungenOk({ trackTemp: 25, precipitation: 0, trackWetness: 1 }, serie), true);
    assert.strictEqual(S.bedingungenOk({ trackTemp: 31 }, serie), false, "Zu heiß");
    assert.strictEqual(S.bedingungenOk({ trackTemp: 25, precipitation: 0.2 }, serie), false, "Regen");
    assert.strictEqual(S.bedingungenOk({ trackTemp: 25, trackWetness: 3 }, serie), false, "Nasse Strecke");
    // Lufttemperatur aus den Vorgaben, ein Grad Spielraum
    const vorgabe = { ...serie, sichtungSteckbrief: { zustand: "60 %", temperatur: "22 °C" } };
    assert.strictEqual(S.bedingungenOk({ trackTemp: 25, airTemp: 22.4 }, vorgabe), true);
    assert.strictEqual(S.bedingungenOk({ trackTemp: 25, airTemp: 21.1 }, vorgabe), true);
    assert.strictEqual(S.bedingungenOk({ trackTemp: 25, airTemp: 25 }, vorgabe), false, "Zu warme Luft");
    assert.strictEqual(S.bedingungenOk({ trackTemp: 25, airTemp: 30 }, serie), true, "Ohne Vorgabe keine Prüfung");
  },
  "Sichtung: Auswertung aus Garage 61 nach Strecke, Zeitraum, Auto und Name": () => {
    const S = require("../api/_lib/liga-sichtung");
    const serie = { id: "gt4", modelle: ["BMW M4 GT4", "Porsche 718 Cayman GT4"], sichtungVon: "2026-12-01", sichtungBis: "2026-12-07", sichtungRunden: 3, sichtungWertung: "beste",
      sichtungStrecken: [{ key: "spa", name: "Spa", g61: 12, iracing: null }, { key: "ir-239", name: "Monza", g61: null, iracing: 239 }] };
    const fahrer = [{ discordId: "1", name: "Anna Weber", modell: "BMW M4 GT4" }, { discordId: "2", name: "Ben Ott", modell: "Porsche 718 Cayman GT4" }, { discordId: "3", name: "Max Muster", modell: "BMW M4 GT4" }, { discordId: "4", name: "Max Muster", modell: "BMW M4 GT4" }];
    const runde = (driver, n, t, track, car = "BMW M4 GT4", extra) => ({ driver, lapNumber: n, lapTime: t, clean: true, session: 1, run: 1, track, car: { name: car }, trackTemp: 25, ...extra });
    const anna = { slug: "anna-weber", firstName: "Anna", lastName: "Weber" };
    const ben = { slug: "ben-ott", firstName: "Ben", lastName: "Ott" };
    const max = { slug: "max-muster", firstName: "Max", lastName: "Muster" };
    const spa = { id: 12, platform_id: 163 };
    const monza = { id: 99, platform_id: 239 };
    const events = [
      { id: "a", startedAt: "2026-12-02T18:00:00Z", laps: [1, 2, 3].map((n) => runde(anna, n, 140 - n, spa)).concat([1, 2, 3, 4].map((n) => runde(ben, n, 139, spa, "BMW M4 GT4"))) },
      { id: "b", startedAt: "2026-12-03T18:00:00Z", laps: [1, 2, 3].map((n) => runde(anna, n, 108, monza)).concat([1, 2, 3].map((n) => runde(max, n, 107, monza))) },
      // Außerhalb des Zeitraums (8.12. 0 Uhr Berliner Zeit ist schon vorbei) und auf einer fremden Strecke
      { id: "c", startedAt: "2026-12-07T23:30:00Z", laps: [1, 2, 3].map((n) => runde(anna, n, 130, spa)) },
      { id: "d", startedAt: "2026-12-04T18:00:00Z", laps: [1, 2, 3].map((n) => runde(anna, n, 90, { id: 5, platform_id: 5 })) },
    ];
    const { versuche, unbekannt } = S.auswerten(serie, events, fahrer, {});
    const temp = { bedingungen: { strecke: [25, 25] } };
    assert.deepStrictEqual(versuche.get("1"), { spa: { wert: 137, beste: 137, schnitt: 138, runden: [139, 138, 137], event: "a", zeit: "2026-12-02T18:00:00Z", ...temp }, "ir-239": { wert: 108, beste: 108, schnitt: 108, runden: [108, 108, 108], event: "b", zeit: "2026-12-03T18:00:00Z", ...temp } });
    // Gemessene Bedingungen wie Garage 61 sie liefert: Gummi als Prozent
    const mitWerten = [1, 2, 3].map((n) => runde(anna, n, 130, spa, "BMW M4 GT4", { trackTemp: 20.55 + n, airTemp: 18.889, trackUsage: 55 + n }));
    assert.deepStrictEqual(S.auswerten(serie, [{ id: "w", startedAt: "2026-12-05T18:00:00Z", laps: mitWerten }], fahrer, {}).versuche.get("1").spa.bedingungen, { strecke: [21.6, 23.6], luft: [18.9, 18.9], gummi: [56, 58], gummiStart: [56, 56] });
    assert.deepStrictEqual(versuche.get("2"), {}, "Ben fuhr den BMW statt seines gemeldeten Porsche");
    assert.deepStrictEqual(unbekannt, [{ slug: "max-muster", name: "Max Muster", runden: 3 }], "Doppelter Name in der Season: nicht eindeutig");
    // Von Hand zugeordnet zählt es
    assert.strictEqual(S.auswerten(serie, events, fahrer, { "max-muster": "4" }).versuche.get("4")["ir-239"].wert, 107);
    // Mindest-Tank: zählt der Stand der Outlap, also des Stint-Starts
    const tankRunden = (start, run) => [0, 1, 2, 3].map((n) => runde(anna, n, n ? 131 + run : 200, spa, "BMW M4 GT4", { run, pitOut: n === 0, fuelLevel: start - n * 3 }));
    const tankSerie = { ...serie, sichtungTankMin: 40 };
    const tankAus = S.auswerten(tankSerie, [{ id: "t", startedAt: "2026-12-05T18:00:00Z", laps: [...tankRunden(30, 1), ...tankRunden(50, 2)] }], fahrer, {}).versuche.get("1").spa;
    assert.deepStrictEqual([tankAus.wert, tankAus.bedingungen.tank], [133, [50, 50]], "Der schnellere Stint mit 30 Litern zählt nicht");
    assert.strictEqual(S.auswerten(serie, [{ id: "t", startedAt: "2026-12-05T18:00:00Z", laps: tankRunden(30, 1) }], fahrer, {}).versuche.get("1").spa.wert, 132, "Ohne Vorgabe zählt jeder Tank");
    assert.strictEqual(D.pruefeSerie({ name: "GT4", rennenGesamt: 1, gewerteteRennen: 1, punkte: "1", punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 0, anmeldeschlussMinuten: 0, klassen: [{ name: "Pro", min: 2500, max: "" }, { name: "Am", min: 0, max: 2499 }], einstufungArt: "sichtung", sichtungTankMin: "60" }).sichtungTankMin, 60);
    // Streckenzustand: Gummi beim Start der Session ±3 % zur Vorgabe, danach darf er steigen
    const gummiRunden = (session, start) => [0, 1, 2, 3].map((n) => runde(anna, n, n ? 129 + session : 200, spa, "BMW M4 GT4", { session, pitOut: n === 0, trackUsage: start + n * 4, startTime: `2026-12-05T18:0${n}:00Z` }));
    const gummiSerie = { ...serie, sichtungSteckbrief: { zustand: "60 %" } };
    const gummiAus = S.auswerten(gummiSerie, [{ id: "g", startedAt: "2026-12-05T18:00:00Z", laps: [...gummiRunden(1, 45), ...gummiRunden(2, 58)] }], fahrer, {}).versuche.get("1").spa;
    assert.deepStrictEqual([gummiAus.wert, gummiAus.bedingungen.gummiStart], [130, [45, 45]], "Gummi wird nur gemessen, nicht geprüft: die schnellere Session mit 45 % zählt");
    // Ohne gültigen Versuch sagt die Auswertung warum
    const kurz = [0, 1, 2, 3, 4].map((n) => runde(ben, n, 140, spa, "BMW M4 GT4", { pitOut: n === 0, offtrack: n === 2, airTemp: 25 }));
    const diag = S.auswerten({ ...serie, sichtungRunden: 3, sichtungSteckbrief: { temperatur: "22 °C" } }, [{ id: "k", startedAt: "2026-12-05T18:00:00Z", laps: kurz }], fahrer, {}).hinweise.get("2").spa;
    assert.deepStrictEqual([diag.runden, diag.laengste, Object.keys(diag.gruende)], [4, 0, ["auto"]], "Ben fuhr den BMW, Auto ist der erste Grund");
    const texte = S.hinweisTexte(diag, { ...serie, sichtungRunden: 3 });
    assert.ok(texte[0].includes("4 Runden gefunden") && texte[0].includes("0 von 3"), texte[0]);
    assert.ok(texte[1].includes("anderen Auto") && texte[1].includes("BMW M4 GT4"), texte[1]);
    const anna2 = [0, 1, 2, 3, 4].map((n) => runde(anna, n, 140, spa, "BMW M4 GT4", { pitOut: n === 0, offtrack: n === 2, airTemp: n === 4 ? 25 : 22 }));
    const t2 = S.hinweisTexte(S.auswerten({ ...serie, sichtungRunden: 3, sichtungSteckbrief: { temperatur: "22 °C" } }, [{ id: "k", startedAt: "2026-12-05T18:00:00Z", laps: anna2 }], fahrer, {}).hinweise.get("1").spa, { ...serie, sichtungRunden: 3, sichtungSteckbrief: { temperatur: "22 °C" } });
    assert.deepStrictEqual(t2, ["4 Runden gefunden, längste gültige Folge: 1 von 3 am Stück.", "1 Runde mit falscher Lufttemperatur (25 °C), vorgegeben ist 22 °C.", "1 Runde mit Zwischenfall (Offtrack, Incident oder unvollständig)."]);
    assert.ok(S.hinweisTexte(undefined, serie)[0].includes("keine Runden"));
    // Ohne Fahrzeugliste in der Season zählt jedes Auto
    assert.strictEqual(S.auswerten({ ...serie, modelle: [] }, events, fahrer, {}).versuche.get("2").spa.wert, 139);
  },
  "Sichtung: Klassenvorschlag aus den Abgaben, nur mit allen Strecken": () => {
    const serie = { id: "gt3", klassen: [{ id: "am", name: "Am", min: 0, max: 1499 }, { id: "pro", name: "Pro", min: 2500, max: null }, { id: "proam", name: "Pro-Am", min: 1500, max: 2499 }], sichtungGrenzen: [101.5, 103], sichtungRunden: 7,
      sichtungStrecken: [{ key: "spa", name: "Spa" }, { key: "monza", name: "Monza" }, { key: "imola", name: "Imola" }] };
    const e = (cust, irating, spa, monza, imola) => ({ cust, discordId: `d${cust}`, name: `Fahrer ${cust}`, irating, werte: { spa, monza, imola } });
    // Spa ~2:17, Monza ~1:47, Imola ~1:41: absolute Zeiten sind nicht vergleichbar, nur der Abstand je Strecke.
    const v = D.sichtungVorschlag(serie, [e("a", 1200, 137.0, 107.5, 101.0), e("b", 3000, 138.4, 107.0, 102.0), e("c", 2000, 141.0, 110.0, 103.0), e("d", 1800, 137.5, 107.1, undefined), e("e", 0)], { b: "proam" });
    const je = Object.fromEntries(v.fahrer.map((x) => [x.cust, x]));
    assert.deepStrictEqual(v.strecken, ["Spa", "Monza", "Imola"]);
    assert.deepStrictEqual(v.klassen.map((k) => k.id), ["pro", "proam", "am"], "Stärkste Klasse zuerst");
    assert.deepStrictEqual(je.a.zeiten.map((z) => z.prozent), [100, 100.5, 100]);
    assert.deepStrictEqual([je.a.prozent, je.a.vorschlag, je.a.nachIrating, je.a.vollstaendig], [100.2, "pro", "am", true], "Schnell trotz niedrigem iRating: Pro");
    assert.deepStrictEqual([je.b.prozent, je.b.vorschlag, je.b.fest], [100.7, "pro", "proam"]);
    assert.deepStrictEqual([je.c.prozent, je.c.vorschlag], [102.6, "proam"]);
    assert.deepStrictEqual([je.d.gewertet, je.d.vollstaendig, je.d.vorschlag, je.d.zeiten[2], je.d.nachIrating], [2, false, "", null, "proam"], "Fehlende Strecke: kein Vorschlag, dann gilt iRating");
    assert.deepStrictEqual([je.e.prozent, je.e.vorschlag, je.e.nachIrating], [null, "", ""]);
    assert.deepStrictEqual(v.fahrer.map((x) => x.cust), ["a", "b", "c", "d", "e"], "Vollständige zuerst, nach Schnitt");
    // Zwei Fahrzeugklassen: GT4 misst sich nur an GT4, nicht an den schnelleren GT3
    const S = require("../api/_lib/liga-sichtung");
    const multi = { ...serie, sichtungStrecken: [{ key: "spa", name: "Spa" }], fahrzeugklassen: ["GT3", "GT4"] };
    const fahrer = [["g3a", "GT3"], ["g3b", "GT3"], ["g4a", "GT4"], ["g4b", "GT4"]].map(([id, fahrzeugklasse]) => ({ discordId: id, cust: id, name: id, irating: 2000, modell: "", fahrzeugklasse }));
    const zeiten = { g3a: 137, g3b: 143, g4a: 150, g4b: 152 };
    const stand = S.standZusammen(multi, fahrer, new Map(Object.entries(zeiten).map(([id, wert]) => [id, { abgaben: { spa: { wert } } }])), null, null);
    assert.deepStrictEqual(Object.fromEntries(stand.fahrer.map((x) => [x.cust, [x.fahrzeugklasse, x.prozent, x.vorschlag]])), { g3a: ["GT3", 100, "pro"], g3b: ["GT3", 104.4, "am"], g4a: ["GT4", 100, "pro"], g4b: ["GT4", 101.3, "pro"] });
  },
  "Sichtung: Abgabe friert den Wert ein, nur im Zeitraum, Zurücksetzen durch die Rennleitung": async () => {
    const a = supabaseAttrappe();
    try {
      const S = require("../api/_lib/liga-sichtung");
      const serie = { id: "gt3", name: "GT3", sichtungVon: "2026-12-01", sichtungBis: "2026-12-07", sichtungRunden: 7, sichtungWertung: "beste", sichtungStrecken: [{ key: "spa", name: "Spa" }, { key: "monza", name: "Monza" }] };
      const mitte = Date.UTC(2026, 11, 3, 12);
      const versuch = { wert: 137.5, beste: 137.5, schnitt: 138, runden: [138, 137.5], event: "e1", zeit: "2026-12-02T18:00:00Z" };
      await assert.rejects(() => S.abgeben(serie, "11", "spa", versuch, "Anna", Date.UTC(2026, 10, 30, 12)), /noch nicht begonnen/);
      await assert.rejects(() => S.abgeben(serie, "11", "spa", versuch, "Anna", Date.UTC(2026, 11, 7, 23, 30)), /vorbei/, "Ende des letzten Tages ist Mitternacht Berliner Zeit");
      await assert.rejects(() => S.abgeben(serie, "11", "spa", null, "Anna", mitte), /7 sauberen Runden/);
      await assert.rejects(() => S.abgeben(serie, "11", "nurburgring", versuch, "Anna", mitte), /gehört nicht/);
      const gespeichert = await S.abgeben(serie, "11", "spa", versuch, "Anna", mitte);
      assert.deepStrictEqual(gespeichert.abgaben.spa, { ...versuch, wertung: "beste", abgegeben: new Date(mitte).toISOString() });
      // Ein schnellerer Versuch später ändert nichts mehr
      await assert.rejects(() => S.abgeben(serie, "11", "spa", { ...versuch, wert: 130 }, "Anna", mitte + 1000), /schon abgegeben/);
      await S.abgeben(serie, "11", "monza", { ...versuch, wert: 107 }, "Anna", mitte);
      const alle = await S.lesenAlle("gt3");
      assert.deepStrictEqual(Object.keys(alle.get("11").abgaben).sort(), ["monza", "spa"]);
      assert.strictEqual(alle.get("11").abgaben.spa.wert, 137.5, "Eingefroren");
      // Fortschritt fürs Cockpit
      const meldung = (id) => A.leseEintrag({ pathname: A.mitgliedPfad("gt3", id, "", `M${id}`), uploadedAt: iso(0) });
      const fs = await S.fortschritt(serie, [meldung("11"), meldung("12")], mitte);
      assert.deepStrictEqual([fs.fahrer, fs.komplett, fs.teil, fs.laeuft, fs.eingerichtet], [2, 1, 0, true, true]);
      // Rennleitung setzt zurück, danach ist eine neue Abgabe möglich
      await S.zuruecksetzen("gt3", "11", "spa");
      await assert.rejects(() => S.zuruecksetzen("gt3", "11", "spa"), /gibt es nicht mehr/);
      assert.strictEqual((await S.abgeben(serie, "11", "spa", { ...versuch, wert: 130 }, "Anna", mitte)).abgaben.spa.wert, 130);
      // Vorschlag nur aus Abgaben
      const v = S.vorschlag({ ...serie, klassen: [{ id: "pro", name: "Pro", min: 2500, max: null }, { id: "am", name: "Am", min: 0, max: 2499 }], sichtungGrenzen: [102] }, [{ discordId: "11", cust: "501", name: "Anna", irating: 1000 }, { discordId: "12", cust: "502", name: "Ben", irating: 3000 }], await S.lesenAlle("gt3"));
      assert.deepStrictEqual(v.fahrer.map((f) => [f.cust, f.vorschlag, f.nachIrating]), [["501", "pro", "am"], ["502", "", "pro"]]);
      assert.deepStrictEqual(S.teamAnfrageKarte(serie, "Anna").fields.map((f) => f.value), ["Anna", "GT3", "Anna"]);
      await S.derSerieLoeschen("gt3");
      assert.strictEqual((await S.lesenAlle("gt3")).size, 0);
    } finally { a.ende(); }
  },
  "Sichtung: Direktnachricht nennt Team-Link, Strecken, Auto und Steckbrief": () => {
    const S = require("../api/_lib/liga-sichtung");
    const t = S.einladungText({ name: "GT4 Cup", sichtungVon: "2026-12-01", sichtungBis: "2026-12-07", sichtungRunden: 7, sichtungWertung: "schnitt", sichtungStrecken: [{ name: "Spa" }, { name: "Monza" }], sichtungSteckbrief: { uhrzeit: "14:00", wetter: "Klar" }, sichtungTempMin: 20, sichtungTempMax: 30 }, "BMW M4 GT4");
    ["vom 01.12.2026 bis 07.12.2026", "garage61.net/app/teams/darkline-simracing-series", "7 saubere Runden am Stück mit deinem **BMW M4 GT4**", "Durchschnitt der sauberen Runden", "**Strecken:** Spa, Monza", "**Uhrzeit:** 14:00", "**Temperatur:** 20 bis 30 °C Strecke"].forEach((teil) => assert.ok(t.includes(teil), teil));
    assert.ok(!t.includes("\n\n\n"));
  },
  "Gleichzeitig: Formular erkennt fremde Änderungen, Reihenfolge und Nebenfelder zählen nicht": () => {
    const s = { id: "gt3", name: "GT3", punkte: [25, 18], bildVersion: 1 };
    assert.strictEqual(D.nochAktuell({ punkte: [25, 18], name: "GT3", id: "gt3" }, s, ["bildVersion"]), true);
    assert.strictEqual(D.nochAktuell({ ...s, bildVersion: 9 }, s, ["bildVersion"]), true);
    assert.strictEqual(D.nochAktuell({ ...s, name: "GT3 alt" }, s, ["bildVersion"]), false);
    assert.strictEqual(D.nochAktuell(undefined, s), true, "Ältere Seiten ohne Stand werden nicht blockiert");
    assert.throws(() => D.nichtUeberschreiben({ ...s, name: "x" }, s, [], "Diese Serie"), (e) => e.konflikt === true && /jemand anderes/.test(e.message));
  },
  "Speicher: Unterstriche im Pfad wirken nicht als Platzhalter": async () => {
    const a = supabaseAttrappe();
    try {
      await B.blobList("liga/a_b/");
      assert.strictEqual(a.anfragen[0].url.searchParams.get("pfad"), "like.liga/a\\_b/*");
    } finally { a.ende(); }
  },
  "Speicher: ohne Zugangsdaten gibt es eine klare Fehlermeldung": async () => {
    const a = supabaseAttrappe();
    a.ende();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    await assert.rejects(() => B.blobGet("x"), /SUPABASE_URL/);
  },
  "Streckenimport: Kennungen sind eindeutig, ungültige Einträge fehlen": () => {
    const liste = G.importListe(new Map([[1, { name: "Spa", variant: "Grand Prix" }], [2, { name: "Spa", variant: "Grand-Prix" }], [3, { name: "x", variant: "" }], [4, { name: "Nürburgring", variant: "" }]]));
    assert.deepStrictEqual(liste.map((s) => s.id), ["spa-grand-prix", "spa-grand-prix-2", "nuerburgring"]);
    assert.strictEqual(liste[0].g61, 1);
  },
  "Streckenimport: eigene Strecken haben Vorrang vor der Importliste": () => {
    const eigene = [{ id: "spa-grand-prix", name: "Spa", variante: "Grand Prix", kartenVersion: 5 }, { id: "imola-von-hand", name: "Imola", variante: "" }];
    const s = D.streckenZusammen(eigene, [{ id: "spa-grand-prix", name: "Spa", variante: "Grand Prix", g61: 1 }, { id: "imola-kopie", name: "imola", variante: "", g61: 2 }, { id: "monza", name: "Monza", variante: "", g61: 3 }]);
    assert.deepStrictEqual(s.map((x) => x.id), ["spa-grand-prix", "imola-von-hand", "monza"]);
    assert.strictEqual(s[0].kartenVersion, 5);
    assert.strictEqual(s[0].importiert, undefined);
    assert.strictEqual(s[2].importiert, true);
    assert.strictEqual(s[2].notiz, "");
  },
  "Streckenkarte: Zuordnung und Rundenwahl": () => {
    const g = new Map([[7, { name: "Spa", variant: "Grand Prix" }]]);
    assert.strictEqual(G.zuordnung({ name: "SPA", variante: "grand prix" }, g), 7);
    assert.strictEqual(G.zuordnung({ name: "Spa", variante: "" }, g), null);
    const runden = G.besteRunden([{ id: "a", lapTime: 90, canViewTelemetry: true }, { id: "b", lapTime: 80, canViewTelemetry: false }, { id: "c", lapTime: 95, clean: true, canViewTelemetry: true }, { id: "d", lapTime: 0, canViewTelemetry: true }]);
    assert.deepStrictEqual(runden.map((r) => r.id), ["c", "a"]);
  },
  "Streckenkarte: CSV liefert nur die eine Runde": () => {
    const csv = "Speed,LapDistPct,Lat,Lon\n1,0.99,50,6\n1,0.001,50.1,6.1\n1,0.5,50.2,6.2\n1,0.5,50.3,6.3\n1,0.6,0,0\n1,0.999,50.4,6.4\n1,0.002,50.5,6.5";
    assert.deepStrictEqual(G.gpsAusCsv(csv), [{ d: 0.001, lat: 50.1, lon: 6.1 }, { d: 0.5, lat: 50.2, lon: 6.2 }, { d: 0.999, lat: 50.4, lon: 6.4 }]);
    assert.deepStrictEqual(G.gpsAusCsv("a,b\n1,2"), []);
  },
  "Streckenkarte: Linie ist begrenzt, passt in 0 bis 1000 und erkennt Rundkurse": () => {
    const u = G.umriss(gpsRunde(6000));
    assert.ok(u.punkte.length <= 1201);
    assert.ok(u.punkte.every(([x, y]) => x >= 0 && x <= 1000 && y >= 0 && y <= 1000));
    assert.strictEqual(u.geschlossen, true);
    const gerade = Array.from({ length: 500 }, (_, i) => ({ d: i / 499, lat: 50 + i * 0.0001, lon: 6 }));
    assert.strictEqual(G.umriss(gerade).geschlossen, false);
  },
  "Streckenkarte: unvollständige und springende Runden ergeben keine Karte": () => {
    assert.strictEqual(G.umriss([]), null);
    assert.strictEqual(G.umriss(gpsRunde(1000).slice(0, 800)), null);
    const sprung = gpsRunde(1000);
    sprung[500] = { ...sprung[500], lat: 51 };
    assert.strictEqual(G.umriss(sprung), null);
  },

  "Kennung: stabil, je iRacing-ID verschieden und ohne die ID selbst": () => {
    const a = S.fahrerKennung("123456");
    assert.ok(/^[0-9a-f]{16}$/.test(a));
    assert.strictEqual(a, S.fahrerKennung("123456"));
    assert.notStrictEqual(a, S.fahrerKennung("123457"));
    assert.ok(!a.includes("123456"));
  },
  "Eigene Karten: Kennung schlägt den Namen": () => {
    const t = new Map([["gt3", { klassen: [{ id: "pro", name: "Pro", fahrer: [{ name: "Lena", pid: "aaaa", pos: 1, punkte: 5, rennen: [], karte: { rating: 90 } }] }] }]]);
    const serien = [{ id: "gt3", name: "GT3" }];
    assert.strictEqual(A.eigeneKarten(serien, t, "Lena", "bbbb").length, 0);
    assert.strictEqual(A.eigeneKarten(serien, t, "Falscher Name", "aaaa").length, 1);
  },
  "Extras: leere Felder sind erlaubt": () => {
    assert.deepStrictEqual(A.pruefeExtras({}), { nummer: null, land: "", team: "", kanal: "", zeigeBild: false, uebersicht: false });
  },
  "Extras: Fahrerübersicht nur mit ausdrücklichem Haken": () => {
    assert.strictEqual(A.pruefeExtras({ uebersicht: true }).uebersicht, true);
    assert.strictEqual(A.pruefeExtras({ uebersicht: "true" }).uebersicht, false);
    assert.strictEqual(A.pruefeExtras({ uebersicht: 1 }).uebersicht, false);
  },
  "Öffentliches Profil: Name nur mit Zustimmung zur Fahrerübersicht": () => {
    const P = require("../api/_lib/liga-profil");
    assert.strictEqual(P.oeffentlich({ n: 7, o: "x" }).name, undefined);
    assert.strictEqual(P.oeffentlich({ n: 7, m: "Lena", o: "x" }).name, undefined);
    // Starterliste: Nummer und Land bei allen, der Link nur nach Zustimmung
    assert.deepStrictEqual(P.starterAngaben({ pid: "abc", n: 7, l: "DE", t: "Team", k: "https://x", v: 1, m: "Lena", o: "x" }), { pid: "abc", nummer: 7, land: "DE" });
    assert.deepStrictEqual(P.starterAngaben({ pid: "abc", n: 7, l: "DE", o: "x" }), { nummer: 7, land: "DE" });
    assert.deepStrictEqual(P.starterAngaben(undefined), {});
    assert.deepStrictEqual(P.oeffentlich({ n: 7, v: 1, m: "Lena", o: "x" }), { nummer: 7, land: "", team: "", kanal: "", bild: "", uebersicht: true, name: "Lena" });
    assert.strictEqual(P.oeffentlich({ n: 7, v: 1, m: "Lena", o: "x" }).o, undefined);
  },
  "Fahrerübersicht: Fahrer mit Ergebnissen und registrierte mit Zustimmung, sonst niemand": () => {
    const P = require("../api/_lib/liga-profil");
    const a = "a".repeat(16), b = "b".repeat(16), c = "c".repeat(16), d = "d".repeat(16);
    const serien = [{ id: "s1", name: "GT3 Cup", status: "laeuft", farbe: "blau" }, { id: "s0", name: "Alt", status: "beendet" }];
    const tabellen = new Map([
      ["s1", { klassen: [{ fahrer: [{ pid: a, name: "Anna Racer", karte: {}, rennen: [{ platz: 1 }, null, { platz: 4 }] }, { pid: "kaputt", name: "X", karte: {}, rennen: [] }] }] }],
      ["s0", { klassen: [{ fahrer: [{ pid: a, name: "Anna Racer", karte: {}, rennen: [{ platz: 3 }] }] }] }],
    ]);
    const profile = [
      { pid: a, o: "x", n: 12, l: "DE", b: "v1" },
      { pid: b, o: "y", n: 7, v: 1, m: "Ben Neu" },
      { pid: c, o: "z", n: 3, m: "Ohne Zustimmung" },
      { pid: d, o: "w", n: 99 },
    ];
    const liste = P.fahrerListe(serien, tabellen, profile);
    assert.deepStrictEqual(liste.map((f) => f.name), ["Ben Neu", "Anna Racer"]);
    const anna = liste[1];
    assert.deepStrictEqual([anna.nummer, anna.land, anna.bild, anna.starts, anna.siege, anna.podien], [12, "DE", "v1", 3, 1, 2]);
    assert.deepStrictEqual(anna.serien.map((s) => s.id), ["s1"], "Beendete Serien erscheinen nicht als aktiv");
    assert.strictEqual(liste[0].starts, 0);
    assert.ok(!JSON.stringify(liste).includes('"o"'), "Der Besitzer-Prüfwert wird nie ausgeliefert");
  },
  "Hall of Fame: Champions erst nach Season-Ende, ohne Testlauf, Preise wie bei den Abzeichen": () => {
    const H = require("../api/_lib/liga-ruhmeshalle");
    const Abz = require("../api/_lib/liga-abzeichen");
    const [a, b, c, d] = ["a", "b", "c", "d"].map((x) => x.repeat(16));
    const f = (pid, name, pos, plaetze, inc) => ({ pid, name, pos, punkte: 100 - pos, incidentsProRunde: inc, rennen: plaetze.map((platz) => (platz ? { platz, status: "OK", punkte: 10, pole: platz === 1 } : null)) });
    const tab = (start, klassen) => ({ rennen: [{ nr: 1, start: `${start}-01T19:00:00Z` }, { nr: 2, start: `${start}-08T19:00:00Z` }], klassen });
    const tabellen = new Map([
      ["test", tab("2026-11", [{ name: "PRO", fahrer: [f(d, "Dora", 1, [1, 1], 0)] }])],
      ["s1", tab("2027-01", [{ name: "GT3 PRO", fahrer: [f(a, "Anna", 1, [1, 2], 0.2), f(b, "Ben", 2, [2, 1], 0.1)] }, { name: "GT3 AM", fahrer: [f(c, "Carla", 1, [1, 1], 0.1)] }])],
      ["s2", tab("2027-04", [{ name: "PRO", fahrer: [f(b, "Ben", 1, [1, 1], 0.3), f(a, "Anna", 2, [2, null], 0.2), f(d, "Dora", 3, [3, 2], 0.4)] }])],
      ["s3", tab("2027-07", [{ name: "PRO", fahrer: [f(c, "Carla", 1, [1, 1], 0)] }])],
      ["leer", null],
    ]);
    const serien = [{ id: "test", name: "Pre-Test", status: "beendet", testlauf: true }, { id: "s1", name: "Season 1", status: "beendet" }, { id: "s2", name: "Season 2", status: "beendet" }, { id: "s3", name: "Season 3", status: "laeuft" }, { id: "leer", name: "Leer", status: "beendet" }];
    const h = H.berechne({ serien, tabellen, profilVon: (pid) => (pid === a ? { nummer: 12, land: "DE", bild: "v1" } : null) });
    assert.deepStrictEqual(h.seasons.map((s) => s.name), ["Season 2", "Season 1"], "Neueste zuerst, ohne Testlauf und laufende Season");
    assert.deepStrictEqual(h.seasons[1].klassen.map((k) => [k.name, k.podium.map((x) => x.name)]), [["GT3 PRO", ["Anna", "Ben"]], ["GT3 AM", ["Carla"]]]);
    assert.deepStrictEqual([h.seasons[1].klassen[0].podium[0].nummer, h.seasons[1].klassen[0].podium[1].nummer], [12, null]);
    assert.deepStrictEqual(h.seasons[1].rookies, [], "In der ersten Season gibt es keinen Rookie");
    assert.deepStrictEqual(h.seasons[0].rookies.map((x) => x.name), ["Dora"], "Ein Testlauf macht niemanden zum alten Hasen");
    assert.deepStrictEqual(h.seasons[1].fairplay.map((x) => x.name), ["Ben", "Carla"], "Gleichstand: beide");
    // Die Abzeichen nennen dieselben Sieger
    const hat = (pid, id) => Abz.berechne({ serien, tabellen, pid }).erhalten.some((x) => x.id === id);
    assert.deepStrictEqual([a, b, c, d].map((p) => hat(p, "fairplay")), [true, true, true, false]);
    assert.deepStrictEqual([a, b, c, d].map((p) => hat(p, "rookie")), [false, false, false, true]);
    // Bestenliste: auch laufende Seasons, gleicher Wert gleicher Platz
    const siege = h.rekorde.find((r) => r.id === "siege").liste;
    assert.deepStrictEqual(siege.map((x) => [x.platz, x.name, x.wert]), [[1, "Carla", 4], [2, "Ben", 3], [3, "Anna", 1]]);
    const viele = new Map([["v", tab("2027-01", [{ name: "PRO", fahrer: Array.from({ length: 12 }, (_, i) => f(String(i).padStart(16, "0"), `F${i}`, i + 1, i ? [i + 1, null] : [1, 1], 0.1)) }])]]);
    assert.deepStrictEqual(H.berechne({ serien: [{ id: "v", name: "V", status: "laeuft" }], tabellen: viele }).rekorde.find((r) => r.id === "starts").liste.map((x) => x.name), ["F0"], "Elf Punktgleiche passen nicht mehr hinein und entfallen gemeinsam");
    assert.strictEqual(H.hatInhalt(serien, tabellen), true);
    assert.strictEqual(H.hatInhalt(serien.filter((s) => ["test", "s3"].includes(s.id)), tabellen), false, "Ohne beendete Season bleibt der Reiter weg");
  },
  "Stewards: der Server lässt nur Reports, Wechselanträge anderer und das Eintragen von Strafen zu und sperrt Protokoll und Teams": async () => {
    const S = require("../api/_lib/session");
    const Admin = require("../api/_lib/liga-admin");
    const alt = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = "x".repeat(40);
    try {
      // Sitzungs-Cookie wie beim Login erzeugen
      const cookieFuer = (nutzer) => { let c = ""; S.createLigaAdminSession({ getHeader: () => null, setHeader: (k, v) => { c = String(v).split(";")[0]; } }, nutzer); return c; };
      const antwort = () => { const r = { code: 0, body: null, headers: {} }; return Object.assign(r, { setHeader: (k, v) => { r.headers[k] = v; }, status: (c) => { r.code = c; return r; }, json: (b) => { r.body = b; return r; } }); };
      const anfrage = (cookie, method, extra) => ({ method, headers: { cookie, origin: "https://darklineperformance.de", host: "darklineperformance.de" }, query: {}, ...extra });
      const steward = cookieFuer({ id: "111111", name: "Steward", rolle: "steward" });
      assert.strictEqual(Admin.istSteward(S.getLigaAdminSession({ headers: { cookie: steward } })), true);
      assert.strictEqual(Admin.istSteward(S.getLigaAdminSession({ headers: { cookie: cookieFuer({ id: "1", name: "Alt" }) } })), false, "Alte Sitzungen ohne Rolle sind volle Rennleitung");
      for (const aktion of ["serie-loeschen", "profil-bearbeiten", "ergebnis-veroeffentlichen", "team-admin-loeschen", "reglement-speichern", "strafe-loeschen", "ergebnis-loeschen"]) {
        const r = antwort();
        await Admin(anfrage(steward, "POST", { body: { aktion } }), r);
        assert.strictEqual(r.code, 403, `${aktion} muss für Stewards gesperrt sein`);
      }
      for (const nur of ["protokoll", "fahrerprotokoll", "teams"]) {
        const r = antwort();
        await Admin(anfrage(steward, "GET", { query: { nur } }), r);
        assert.strictEqual(r.code, 403, `nur=${nur} muss für Stewards gesperrt sein`);
      }
      for (const aktion of ["fahrzeug-entscheiden", "nummer-bestaetigen", "nummer-ablehnen"]) {
        const r = antwort();
        await Admin(anfrage(steward, "POST", { body: { aktion, discordId: "111111", serie: "s1" } }), r);
        assert.deepStrictEqual([r.code, /eigenen Antrag/.test(r.body.error)], [403, true], `${aktion}: nicht beim eigenen Antrag`);
      }
      assert.deepStrictEqual([...Admin.STEWARD_AKTIONEN].sort(), ["fahrzeug-entscheiden", "nummer-ablehnen", "nummer-bestaetigen", "report-notiz", "report-status", "report-stimme", "report-uebernehmen", "report-urteil", "strafe-hinzufuegen", "vorfall-entfernen", "vorfall-notiz", "vorfall-stimme", "vorfall-urteil"]);
    } finally {
      if (alt === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = alt;
    }
  },
  "Stewards: werden nur bei Reports und Einsprüchen im internen Kanal gepingt": async () => {
    const R = require("../api/_lib/liga-reports");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { LIGA_DISCORD_WEBHOOK_TEAM: "https://discord.example/hook", LIGA_ADMIN_ROLE_IDS: "100", LIGA_STEWARD_ROLE_IDS: "200" });
    const gesendet = [];
    global.fetch = async (url, init) => { gesendet.push(JSON.parse(init.body)); return { ok: true }; };
    try {
      await R.teamMelden({ title: "Nummernwunsch" });
      await R.teamMelden({ title: "Report" }, { stewards: true });
      assert.deepStrictEqual(gesendet[0].allowed_mentions.roles, ["100"]);
      assert.deepStrictEqual(gesendet[1].allowed_mentions.roles, ["100", "200"]);
      assert.strictEqual(gesendet[1].content, "<@&100> <@&200>");
    } finally {
      global.fetch = alt.fetch;
      for (const k of ["LIGA_DISCORD_WEBHOOK_TEAM", "LIGA_ADMIN_ROLE_IDS", "LIGA_STEWARD_ROLE_IDS"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Admin: Liste aller registrierten Fahrer, auch ohne Season": async () => {
    const Admin = require("../api/_lib/liga-admin");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { SUPABASE_URL: "https://speicher.example", SUPABASE_SECRET_KEY: "k" });
    const jetzt = "2026-11-14T10:00:00.000Z";
    const zeilenJe = {
      "liga/fahrer/": [
        { pfad: "liga/fahrer/111111.json", inhalt: JSON.stringify({ iracingName: "Anna Racer", custId: "11", irating: 2100, nummer: 12, uebersicht: true, g61Anfrage: jetzt, discord: { i: true, f: true, n: "#12 Anna Racer" } }), binaer: false },
        { pfad: "liga/fahrer/222222.json", inhalt: JSON.stringify({ iracingName: "Ben Neu", custId: "22", irating: 1500, nummer: 7 }), binaer: false },
        { pfad: "liga/fahrer/kaputt.json", inhalt: "{", binaer: false },
      ],
      "liga/": [{ pfad: `liga/serien/s1/111111~~Anna`, geaendert: jetzt }, { pfad: `liga/serien/s0/222222~~Ben`, geaendert: jetzt }],
    };
    global.fetch = async (url) => {
      const u = new URL(String(url));
      if (u.hostname !== "speicher.example") return { ok: false, status: 503, json: async () => ({}), text: async () => "" };
      const prefix = (u.searchParams.get("pfad") || "").replace(/^like\./, "").replace(/\*$/, "");
      return { ok: true, json: async () => zeilenJe[prefix] || [] };
    };
    const warn = console.warn; const fehler = console.error;
    console.warn = () => {}; console.error = () => {};
    try {
      const kat = { serien: [{ id: "s1", name: "GT3 Cup", status: "laeuft" }, { id: "s0", name: "Alt", status: "beendet" }] };
      const liste = await Admin.alleFahrer(kat);
      assert.deepStrictEqual(liste.map((f) => f.name), ["Ben Neu", "Anna Racer"], "Sortiert nach Startnummer, kaputte Einträge fehlen");
      const [ben, anna] = liste;
      assert.strictEqual(ben.uebersicht, null, "Ältere Profile: noch nicht gefragt");
      assert.deepStrictEqual(ben.serien.map((s) => [s.id, s.beendet]), [["s0", true]]);
      assert.strictEqual(anna.uebersicht, true);
      assert.strictEqual(anna.g61, "gemeldet");
      assert.deepStrictEqual(anna.discord, { rolle: true, fahrerRolle: true, name: "#12 Anna Racer" });
      assert.strictEqual(anna.discordId, "111111");
    } finally {
      console.warn = warn; console.error = fehler;
      global.fetch = alt.fetch;
      for (const k of ["SUPABASE_URL", "SUPABASE_SECRET_KEY"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Teams: Eingaben werden geprüft, Name und Kürzel sind eindeutig": () => {
    const T = require("../api/_lib/liga-teams");
    const teams = [{ id: "aaaaaaaa", name: "Night Racers", kuerzel: "NR", farbe: "rot" }];
    assert.deepStrictEqual(T.pruefe({ name: "  Blue   Line ", kuerzel: "bl1", farbe: "blau" }, teams), { name: "Blue Line", kuerzel: "BL1", farbe: "blau" });
    assert.throws(() => T.pruefe({ name: "night racers", kuerzel: "XX" }, teams), /gibt es schon/);
    assert.throws(() => T.pruefe({ name: "Neu", kuerzel: "nr" }, teams), /vergeben/);
    assert.doesNotThrow(() => T.pruefe({ name: "Night Racers", kuerzel: "NR" }, teams, "aaaaaaaa"), "Das eigene Team zählt nicht als Doppel");
    assert.throws(() => T.pruefe({ name: "X", kuerzel: "AB" }, []), /2 bis 40/);
    assert.throws(() => T.pruefe({ name: "Gut", kuerzel: "A" }, []), /Kürzel/);
    assert.throws(() => T.pruefe({ name: "Gut", kuerzel: "AB", farbe: "pink" }, []), /Teamfarbe/);
  },
  "Teams: öffentliche Sicht ohne Discord-IDs, Einladung nur für den Teamchef": () => {
    const T = require("../api/_lib/liga-teams");
    const team = { id: "aaaaaaaa", name: "NR", kuerzel: "NR", farbe: "rot", chef: "111111", einladung: "f".repeat(16), anfragen: [{ discordId: "333333", name: "C" }], mitglieder: [{ discordId: "222222", pid: "b".repeat(16), name: "Ben", nummer: 7 }, { discordId: "111111", pid: "a".repeat(16), name: "Anna", nummer: 12 }] };
    const o = T.oeffentlich(team, { ["a".repeat(16)]: { land: "DE", bild: "v1" } });
    const text = JSON.stringify(o);
    assert.ok(!text.includes("111111") && !text.includes("ffff") && !text.includes("333333"), "Keine Discord-IDs, kein Code, keine Anfragen");
    assert.deepStrictEqual(o.mitglieder.map((m) => [m.name, m.chef, m.land]), [["Anna", true, "DE"], ["Ben", false, ""]]);
    assert.strictEqual(T.eigeneSicht(team, "111111").einladung, "f".repeat(16));
    assert.strictEqual(T.eigeneSicht(team, "222222").einladung, undefined);
    assert.strictEqual(T.eigeneSicht(team, "222222").anfragen, undefined);
    assert.deepStrictEqual(T.teamKurz(T.nachPid([team]).get("b".repeat(16))), { id: "aaaaaaaa", name: "NR", kuerzel: "NR", farbe: "rot", logo: "" });
  },
  "Teams: gründen, Link, Anfrage, Chefwechsel, verlassen": async () => {
    const T = require("../api/_lib/liga-teams");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { SUPABASE_URL: "https://speicher.example", SUPABASE_SECRET_KEY: "k" });
    // Kleiner Speicher im Arbeitsspeicher, der die Abfragen der Supabase-Schnittstelle nachbildet
    const db = new Map();
    let uhr = 0;
    global.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      const p = u.searchParams.get("pfad") || "";
      const antwort = (daten) => ({ ok: true, json: async () => daten, text: async () => "" });
      if (!init.method || init.method === "GET") {
        if (p.startsWith("like.")) { const pre = p.slice(5).replace(/\*$/, "").replace(/\\(.)/g, "$1"); return antwort([...db].filter(([k]) => k.startsWith(pre)).map(([pfad, z]) => ({ pfad, ...z }))); }
        const z = db.get(p.slice(3)); return antwort(z ? [z] : []);
      }
      if (init.method === "POST") { const [z] = JSON.parse(init.body); if (db.has(z.pfad)) return antwort([]); db.set(z.pfad, { inhalt: z.inhalt, binaer: false, geaendert: new Date(++uhr * 1000).toISOString() }); return antwort([{ pfad: z.pfad }]); }
      if (init.method === "PATCH") { const pfad = p.slice(3); const z = db.get(pfad); if (!z || `eq.${z.geaendert}` !== u.searchParams.get("geaendert")) return antwort([]); db.set(pfad, { ...z, ...JSON.parse(init.body), geaendert: new Date(++uhr * 1000).toISOString() }); return antwort([{ pfad }]); }
      if (init.method === "DELETE") { for (const k of [...db.keys()]) if (p.includes(`"${k}"`)) db.delete(k); return antwort([]); }
      throw new Error("unerwartet");
    };
    const profil = (name, nummer, cust) => ({ iracingName: name, nummer, custId: cust });
    try {
      await assert.rejects(T.aktion("team-gruenden", "111111", null, { name: "Night Racers", kuerzel: "NR" }), /registriere dich/);
      await T.aktion("team-gruenden", "111111", profil("Anna", 12, "11"), { name: "Night Racers", kuerzel: "nr", farbe: "blau" });
      let [team] = await T.alle(true);
      assert.deepStrictEqual([team.name, team.kuerzel, team.chef, team.mitglieder.length], ["Night Racers", "NR", "111111", 1]);
      await assert.rejects(T.aktion("team-gruenden", "111111", profil("Anna", 12, "11"), { name: "Zweites", kuerzel: "ZW" }), /schon im Team/);
      // Beitritt per Link, Nachricht an den Chef
      await assert.rejects(T.aktion("team-beitreten", "222222", profil("Ben", 7, "22"), { code: "0".repeat(16) }), /ungültig/);
      const n = await T.aktion("team-beitreten", "222222", profil("Ben", 7, "22"), { code: team.einladung });
      assert.strictEqual(n.an, "111111");
      // Anfrage: nur der Chef entscheidet
      await T.aktion("team-anfragen", "333333", profil("Carla", 21, "33"), { team: team.id });
      await assert.rejects(T.aktion("team-anfrage-entscheiden", "222222", profil("Ben", 7, "22"), { fahrer: "333333", ja: true }), /nur der Teamchef/);
      const ok = await T.aktion("team-anfrage-entscheiden", "111111", profil("Anna", 12, "11"), { fahrer: "333333", ja: true });
      assert.strictEqual(ok.an, "333333");
      [team] = await T.alle(true);
      assert.deepStrictEqual(team.mitglieder.map((m) => m.name), ["Anna", "Ben", "Carla"]);
      assert.strictEqual(team.anfragen.length, 0);
      // Chef kann nicht einfach gehen, nach der Übergabe schon
      await assert.rejects(T.aktion("team-verlassen", "111111", profil("Anna", 12, "11")), /übergib zuerst/);
      await T.aktion("team-chef", "111111", profil("Anna", 12, "11"), { fahrer: "222222" });
      await T.aktion("team-verlassen", "111111", profil("Anna", 12, "11"));
      // Neuer Link: der alte gilt nicht mehr
      const alterCode = (await T.alle(true))[0].einladung;
      await T.aktion("team-link-neu", "222222", profil("Ben", 7, "22"));
      await assert.rejects(T.aktion("team-beitreten", "111111", profil("Anna", 12, "11"), { code: alterCode }), /ungültig/);
      // Namensänderung wird im Team nachgezogen
      await T.mitgliedAktualisieren("333333", profil("Carla Neu", 22, "33"));
      [team] = await T.alle(true);
      assert.deepStrictEqual(team.mitglieder.map((m) => [m.name, m.nummer]), [["Ben", 7], ["Carla Neu", 22]]);
      // Teamlogo: nur der Teamchef, nur echte Bilder, Entfernen räumt das Bild weg
      const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 "), Buffer.alloc(24)]);
      const logoDaten = `data:image/webp;base64,${webp.toString("base64")}`;
      const logoDa = () => [...db.keys()].some((k) => k.includes(`team-${team.id}`));
      await assert.rejects(T.aktion("team-logo", "333333", profil("Carla Neu", 22, "33"), { daten: logoDaten }), /nur der Teamchef/);
      await assert.rejects(T.aktion("team-logo", "222222", profil("Ben", 7, "22"), { daten: "data:image/webp;base64,AAAA" }), /kein gültiges Bild/);
      await T.aktion("team-logo", "222222", profil("Ben", 7, "22"), { daten: logoDaten });
      [team] = await T.alle(true);
      assert.ok(/^[0-9a-f]{6}$/.test(team.logo) && logoDa());
      assert.strictEqual(T.oeffentlich(team).logo, team.logo);
      await T.aktion("team-logo-weg", "222222", profil("Ben", 7, "22"));
      [team] = await T.alle(true);
      assert.ok(!team.logo && !logoDa());
      // Auflösen löscht das Team samt Logo
      await T.aktion("team-logo", "222222", profil("Ben", 7, "22"), { daten: logoDaten });
      await T.aktion("team-aufloesen", "222222", profil("Ben", 7, "22"));
      assert.strictEqual((await T.alle(true)).length, 0);
      assert.ok(!logoDa(), "Das Logo verschwindet mit dem Team");
    } finally {
      global.fetch = alt.fetch;
      for (const k of ["SUPABASE_URL", "SUPABASE_SECRET_KEY"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Community-Rennen: Eingaben prüfen und Überschneidungen finden": () => {
    const C = require("../api/_lib/liga-community");
    const jetzt = Date.UTC(2026, 10, 14, 12, 0);
    const gut = { titel: "Spa Night Sprint", datum: "2026-11-25", uhrzeit: "20:00", strecke: "Spa", fahrzeugklasse: "GT3", dauer: 45, beschreibung: "Lockerer Sprint am Abend für alle Klassen." };
    const a = C.pruefe(gut, jetzt);
    assert.strictEqual(a.start, "2026-11-25T19:00:00.000Z");
    assert.deepStrictEqual([a.art, a.zugang, a.quali], ["einzel", "offen", false]);
    assert.throws(() => C.pruefe({ ...gut, datum: "2026-11-17" }, jetzt), /mindestens 5 Tage/);
    assert.throws(() => C.pruefe({ ...gut, datum: "2027-12-01" }, jetzt), /nächsten 180 Tagen/);
    assert.throws(() => C.pruefe({ ...gut, titel: "X" }, jetzt), /Titel/);
    assert.throws(() => C.pruefe({ ...gut, dauer: 5 }, jetzt), /Renndauer/);
    assert.throws(() => C.pruefe({ ...gut, beschreibung: "kurz" }, jetzt), /beschreibe/);
    // Überschneidung: Liga-Rennen 20:30 überschneidet sich, 21:00 (nach 45 Minuten) und abgesagte nicht
    const rennen = [
      { serie: "gt3", titel: "R1", datum: "2026-11-25", startzeit: "20:30", renndauer: "60 min" },
      { serie: "gt3", titel: "R2", datum: "2026-11-25", startzeit: "21:00", renndauer: "60 min" },
      { serie: "gt3", titel: "R3", datum: "2026-11-25", startzeit: "20:00", status: "abgesagt" },
    ];
    assert.deepStrictEqual(C.kollisionen(a, rennen, [{ id: "gt3", name: "GT3 Sprint" }]), ["GT3 Sprint: R1"]);
  },
  "Community-Rennen: beantragen, ein offener Antrag, zurückziehen, entscheiden": async () => {
    const C = require("../api/_lib/liga-community");
    const Admin = require("../api/_lib/liga-admin");
    assert.ok(!Admin.STEWARD_AKTIONEN.has("community-entscheiden"), "Stewards entscheiden nicht über Community-Rennen");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { SUPABASE_URL: "https://speicher.example", SUPABASE_SECRET_KEY: "k" });
    const db = new Map();
    let uhr = 0;
    global.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      const p = u.searchParams.get("pfad") || "";
      const antwort = (daten) => ({ ok: true, json: async () => daten, text: async () => "" });
      if (!init.method || init.method === "GET") {
        if (p.startsWith("like.")) { const pre = p.slice(5).replace(/\*$/, "").replace(/\\(.)/g, "$1"); return antwort([...db].filter(([k]) => k.startsWith(pre)).map(([pfad, z]) => ({ pfad, ...z }))); }
        const z = db.get(p.slice(3)); return antwort(z ? [z] : []);
      }
      if (init.method === "POST") { const [z] = JSON.parse(init.body); if (db.has(z.pfad)) return antwort([]); db.set(z.pfad, { inhalt: z.inhalt, binaer: false, geaendert: new Date(++uhr * 1000).toISOString() }); return antwort([{ pfad: z.pfad }]); }
      if (init.method === "PATCH") { const pfad = p.slice(3); const z = db.get(pfad); if (!z || `eq.${z.geaendert}` !== u.searchParams.get("geaendert")) return antwort([]); db.set(pfad, { ...z, ...JSON.parse(init.body), geaendert: new Date(++uhr * 1000).toISOString() }); return antwort([{ pfad }]); }
      if (init.method === "DELETE") { for (const k of [...db.keys()]) if (p.includes(`"${k}"`)) db.delete(k); return antwort([]); }
      throw new Error("unerwartet");
    };
    const tag = new Date(Date.now() + 10 * 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    const eingabe = { titel: "Nordschleife Fun Race", datum: tag, uhrzeit: "19:30", strecke: "Nordschleife", fahrzeugklasse: "Mazda MX-5", dauer: 60, art: "team", quali: true, beschreibung: "Teamrennen über eine Stunde, offen für alle." };
    const anna = { iracingName: "Anna", nummer: 12, custId: "11" };
    const kat = { rennen: [], serien: [] };
    try {
      await assert.rejects(C.aktion("community-beantragen", "111111", null, eingabe, kat), /registriere dich/);
      const { karte } = await C.aktion("community-beantragen", "111111", anna, eingabe, kat);
      assert.strictEqual(karte.title, "Community-Rennen beantragt");
      await assert.rejects(C.aktion("community-beantragen", "111111", anna, eingabe, kat), /schon einen offenen Antrag/);
      let [antrag] = await C.alle(true);
      assert.deepStrictEqual([antrag.status, antrag.art, antrag.quali, antrag.name], ["offen", "team", true, "Anna"]);
      // Der Fahrer sieht seinen Antrag ohne Discord-ID, andere sehen ihn nicht
      const sicht = C.eigene(await C.alle(true), "111111");
      assert.strictEqual(sicht.length, 1);
      assert.ok(!("discordId" in sicht[0]));
      assert.strictEqual(C.eigene(await C.alle(true), "222222").length, 0);
      // Nur der eigene Antrag lässt sich zurückziehen
      await C.aktion("community-zurueck", "222222", null, { id: antrag.id });
      assert.strictEqual((await C.alle(true)).length, 1);
      await C.aktion("community-zurueck", "111111", anna, { id: antrag.id });
      assert.strictEqual((await C.alle(true)).length, 0);
      // Freigabe braucht eine Stewarding-Wahl, danach kein Zurückziehen und keine zweite Entscheidung
      await C.aktion("community-beantragen", "111111", anna, eingabe, kat);
      [antrag] = await C.alle(true);
      await assert.rejects(C.entscheiden(antrag.id, { ja: true, stewarding: "" }, "Leitung"), /Stewarding/);
      const frei = await C.entscheiden(antrag.id, { ja: true, stewarding: "darkline", sponsored: true }, "Leitung");
      assert.deepStrictEqual([frei.status, frei.entscheid.stewarding, frei.entscheid.sponsored], ["freigegeben", "darkline", true]);
      assert.ok(/Stewarding durch Darkline/.test(C.freigabeText(frei)) && /Darkline Sponsored/.test(C.freigabeText(frei)));
      await assert.rejects(C.aktion("community-zurueck", "111111", anna, { id: antrag.id }), /schon entschieden/);
      await assert.rejects(C.entscheiden(antrag.id, { ja: false }, "Leitung"), /nicht mehr vor/);
      assert.strictEqual(C.offeneFuerCockpit(await C.alle(true), kat).length, 0);
      // Nach der Freigabe ist ein neuer Antrag möglich, Ablehnung mit Grund
      await C.aktion("community-beantragen", "111111", anna, { ...eingabe, titel: "Zweites Rennen" }, kat);
      const offen = C.offeneFuerCockpit(await C.alle(true), kat);
      assert.deepStrictEqual(offen.map((x) => x.titel), ["Zweites Rennen"]);
      const nein = await C.entscheiden(offen[0].id, { ja: false, grund: "Termin passt nicht" }, "Leitung");
      assert.strictEqual(nein.status, "abgelehnt");
      assert.ok(/Grund: Termin passt nicht/.test(C.ablehnungText(nein, nein.entscheid.grund)));
      assert.deepStrictEqual(C.eigene(await C.alle(true), "111111").map((x) => x.status), ["freigegeben", "abgelehnt"]);

      // Banner: nur echte Bilder, beim Antrag oder danach, nach der Freigabe mit Meldung, nicht bei abgelehnten Anträgen
      const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 "), Buffer.alloc(24)]);
      const bild = `data:image/webp;base64,${webp.toString("base64")}`;
      const bannerDa = (id) => [...db.keys()].some((k) => k.includes(`community-${id}`));
      await assert.rejects(C.aktion("community-beantragen", "222222", { iracingName: "Ben", nummer: 7 }, { ...eingabe, banner: "data:image/webp;base64,AAAA" }, kat), /kein gültiges Bild/);
      assert.ok(!(await C.alle(true)).some((x) => x.name === "Ben"), "Ein ungültiger Banner hinterlässt keinen Antrag");
      await C.aktion("community-beantragen", "222222", { iracingName: "Ben", nummer: 7 }, { ...eingabe, banner: bild }, kat);
      const ben = (await C.alle(true)).find((x) => x.name === "Ben");
      assert.ok(/^[0-9a-f]{6}$/.test(ben.banner) && bannerDa(ben.id));
      assert.ok(C.meldungKarte(ben).image.url.includes(`community-${ben.id}`));
      await assert.rejects(C.aktion("community-banner", "111111", anna, { id: ben.id, daten: bild }), /gibt es nicht/);
      // Zurückziehen räumt den Banner mit weg
      await C.aktion("community-zurueck", "222222", null, { id: ben.id });
      assert.ok(!bannerDa(ben.id));
      // Nach der Freigabe: Banner ändern meldet an die Rennleitung, die ihn entfernen kann
      const ohne = await C.aktion("community-banner", "111111", anna, { id: frei.id, daten: bild });
      assert.strictEqual(ohne.karte.title, "Community-Rennen: neuer Banner");
      assert.deepStrictEqual(C.kommendeMitBanner(await C.alle(true)).map((x) => x.id), [frei.id]);
      const weg = await C.adminBannerWeg(frei.id);
      assert.ok(!weg.banner && !bannerDa(frei.id));
      assert.ok(/entfernt/.test(C.bannerEntferntText(weg)));
      await assert.rejects(C.adminBannerWeg(frei.id), /schon entfernt/);
      await assert.rejects(C.aktion("community-banner", "111111", anna, { id: nein.id, daten: bild }), /nur bis zum Start/);
      assert.strictEqual(C.bannerAenderbar({ status: "freigegeben", start: new Date(Date.now() - 1000).toISOString() }), false);
    } finally {
      global.fetch = alt.fetch;
      for (const k of ["SUPABASE_URL", "SUPABASE_SECRET_KEY"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Community-Rennen: Teilnahme, Startplätze und öffentliche Sicht": () => {
    const C = require("../api/_lib/liga-community");
    const jetzt = Date.UTC(2026, 10, 14, 12, 0);
    const basis = { titel: "Spa Night Sprint", datum: "2026-11-25", uhrzeit: "20:00", strecke: "Spa", fahrzeugklasse: "GT3", dauer: 45, beschreibung: "Lockerer Sprint am Abend für alle Klassen." };
    // Startplätze und iRating-Grenzen
    assert.deepStrictEqual(C.pruefeRahmen({ plaetze: "24", iratingMin: "1500", iratingMax: "" }), { plaetze: 24, iratingMin: 1500, iratingMax: null });
    assert.throws(() => C.pruefeRahmen({ plaetze: 1 }), /2 bis 100/);
    assert.throws(() => C.pruefeRahmen({ iratingMin: 3000, iratingMax: 2000 }), /größer/);
    assert.strictEqual(C.pruefe({ ...basis, zugang: "einladung" }, jetzt).zugang, "freigabe", "Alte Anträge mit Einladung gelten als Freigabe");
    // Teilnahme: iRating aus dem Profil, Teamrennen nur mit Liga-Team
    const a = { id: "abcd0001", discordId: "9", status: "freigegeben", start: new Date(Date.now() + 864e5).toISOString(), art: "team", zugang: "offen", iratingMin: 1500, iratingMax: 2500 };
    const fahrer = (ir) => ({ iracingName: "Lena", nummer: 4, irating: ir });
    assert.throws(() => C.teilnahmePruefen(a, fahrer(1200), { kuerzel: "NR" }), /mindestens 1500/);
    assert.throws(() => C.teilnahmePruefen(a, fahrer(3000), { kuerzel: "NR" }), /bis 2500/);
    assert.throws(() => C.teilnahmePruefen(a, fahrer(null), { kuerzel: "NR" }), /iRating in deinem Profil/);
    assert.throws(() => C.teilnahmePruefen(a, fahrer(2000), null), /Liga-Team/);
    C.teilnahmePruefen(a, fahrer(2000), { kuerzel: "NR" });
    assert.throws(() => C.teilnahmePruefen({ ...a, status: "abgesagt" }, fahrer(2000), { kuerzel: "NR" }), /abgesagt/);
    // Bei Freigabe meldet sich nur der Veranstalter direkt an
    assert.throws(() => C.direktAnmeldenPruefen({ ...a, art: "einzel", zugang: "freigabe" }, "1", fahrer(2000), null), /Teilnahme-Anfrage/);
    C.direktAnmeldenPruefen({ ...a, art: "einzel", zugang: "freigabe" }, "9", fahrer(2000), null);
    // Im Fahrerbereich: Rennen mit Startplätzen und Warteliste, ohne Gäste, mit Zugangsdaten nur für Starter
    const frei = { ...a, art: "einzel", datum: "2030-06-01", uhrzeit: "20:00", start: "2030-06-01T18:00:00.000Z", titel: "Community Test", strecke: "Monza", fahrzeugklasse: "GT4", dauer: 30, plaetze: 2, beschreibung: "Testrennen", session: { name: "DSRS Test", passwort: "geheim" } };
    const kat = C.alsKatalog([frei, { ...frei, id: "abcd0002", status: "offen" }]);
    assert.deepStrictEqual(kat.rennen.map((r) => r.id), ["c-abcd0001"], "Offene Anträge erscheinen nicht als Rennen");
    const ein = (id, ms) => A.leseEintrag({ pathname: A.anmeldungPfad("c-abcd0001", id, "", `F${id}`), uploadedAt: iso(ms) });
    const serien = Object.fromEntries(kat.serien.map((s) => [s.id, s]));
    const [r1] = A.baueRennen(kat.rennen, [ein("1", 1), ein("2", 2), ein("3", 3)], { jetzt: Date.UTC(2030, 4, 1), schlussMinuten: 60, discordId: "2", serien });
    // Einen Monat vorher: Passwort eingetragen, aber noch nicht sichtbar
    assert.deepStrictEqual([r1.starter.length, r1.warteliste.length, r1.starter.some((f) => f.gast), r1.zugangNoetig, r1.passwort, !!r1.passwortAb, r1.server], [2, 1, false, true, "", true, "DSRS Test"]);
    const [kurzVor] = A.baueRennen(kat.rennen, [ein("1", 1), ein("2", 2), ein("3", 3)], { jetzt: Date.parse(frei.start) - 30 * 6e4, schlussMinuten: 60, discordId: "2", serien });
    assert.deepStrictEqual([kurzVor.passwort, kurzVor.passwortAb], ["geheim", ""], "30 Minuten vor dem Start ist es sichtbar");
    const [r3] = A.baueRennen(kat.rennen, [ein("1", 1), ein("2", 2), ein("3", 3)], { jetzt: Date.UTC(2030, 4, 1), schlussMinuten: 60, discordId: "3", serien });
    assert.strictEqual(r3.passwort, "", "Auf der Warteliste gibt es kein Passwort");
    assert.strictEqual(C.idAusRennen("c-abcd0001"), "abcd0001");
    assert.strictEqual(C.idAusRennen("r1"), null);
    // Öffentlich: ohne Discord-ID, Anfragen und Zugangsdaten
    const [o] = C.oeffentlich([{ ...frei, name: "Anna", anfragen: [{ discordId: "5" }] }], Date.UTC(2030, 4, 1));
    assert.ok(!("discordId" in o) && !("session" in o) && !("anfragen" in o));
    assert.deepStrictEqual([o.rennen, o.veranstalter, o.plaetze], ["c-abcd0001", "Anna", 2]);
  },
  "Community-Rennen: Anfragen, Bearbeiten, Änderung und Absage": async () => {
    const C = require("../api/_lib/liga-community");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { SUPABASE_URL: "https://speicher.example", SUPABASE_SECRET_KEY: "k" });
    const db = new Map();
    let uhr = 0;
    global.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      const p = u.searchParams.get("pfad") || "";
      const antwort = (daten) => ({ ok: true, json: async () => daten, text: async () => "" });
      if (!init.method || init.method === "GET") {
        if (p.startsWith("like.")) { const pre = p.slice(5).replace(/\*$/, "").replace(/\\(.)/g, "$1"); return antwort([...db].filter(([k]) => k.startsWith(pre)).map(([pfad, z]) => ({ pfad, ...z }))); }
        const z = db.get(p.slice(3)); return antwort(z ? [z] : []);
      }
      if (init.method === "POST") { for (const z of JSON.parse(init.body)) { if (!db.has(z.pfad) || !String(init.headers && init.headers.prefer).includes("ignore-duplicates")) db.set(z.pfad, { inhalt: z.inhalt, binaer: false, geaendert: new Date(++uhr * 1000).toISOString() }); } return antwort([{ pfad: JSON.parse(init.body)[0].pfad }]); }
      if (init.method === "PATCH") { const pfad = p.slice(3); const z = db.get(pfad); if (!z || `eq.${z.geaendert}` !== u.searchParams.get("geaendert")) return antwort([]); db.set(pfad, { ...z, ...JSON.parse(init.body), geaendert: new Date(++uhr * 1000).toISOString() }); return antwort([{ pfad }]); }
      if (init.method === "DELETE") { for (const k of [...db.keys()]) if (p.includes(`"${k}"`)) db.delete(k); return antwort([]); }
      throw new Error("unerwartet");
    };
    const tag = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    const anna = { iracingName: "Anna", nummer: 12, irating: 2000 };
    const ben = { iracingName: "Ben", nummer: 7, irating: 1800 };
    const eingabe = { titel: "Freigabe-Rennen", datum: tag(10), uhrzeit: "20:00", strecke: "Spa", fahrzeugklasse: "GT3", dauer: 45, zugang: "freigabe", plaetze: 20, iratingMin: 1000, beschreibung: "Rennen mit Freigabe durch den Veranstalter." };
    try {
      await C.aktion("community-beantragen", "111111", anna, eingabe);
      let [a] = await C.alle(true);
      // Vor der Freigabe gibt es weder Anfragen noch Verwaltung
      await assert.rejects(C.aktion("community-teilnahme-anfragen", "222222", ben, { id: a.id }), /gibt es nicht/);
      await assert.rejects(C.aktion("community-bearbeiten", "111111", anna, { id: a.id, plaetze: 10, beschreibung: "Neue Beschreibung des Rennens." }), /wartet noch/);
      await C.entscheiden(a.id, { ja: true, stewarding: "eigene" }, "Leitung");
      // Anfrage: Nachricht an den Veranstalter, nur der Veranstalter entscheidet
      const anfrage = await C.aktion("community-teilnahme-anfragen", "222222", ben, { id: a.id }, { eintraege: [] });
      assert.strictEqual(anfrage.nachrichten[0].an, "111111");
      await assert.rejects(C.aktion("community-teilnahme-entscheiden", "222222", ben, { id: a.id, fahrer: "222222", ja: true }), /gibt es nicht/);
      const ok = await C.aktion("community-teilnahme-entscheiden", "111111", anna, { id: a.id, fahrer: "222222", ja: true });
      assert.ok(ok.eintrag.startsWith(`liga/anmeldungen/c-${a.id}/222222~`) && db.has(ok.eintrag));
      assert.strictEqual(ok.nachrichten[0].an, "222222");
      [a] = await C.alle(true);
      assert.strictEqual(a.anfragen.length, 0);
      // Bearbeiten: Startplätze, Grenzen, Session-Daten und Beschreibung
      await C.aktion("community-bearbeiten", "111111", anna, { id: a.id, plaetze: "16", iratingMin: "", iratingMax: "3000", sessionName: "DSRS Spa", passwort: "pw", beschreibung: "Neue Beschreibung des Rennens." });
      [a] = await C.alle(true);
      assert.deepStrictEqual([a.plaetze, a.iratingMin, a.iratingMax, a.session.name, a.session.passwort], [16, null, 3000, "DSRS Spa", "pw"]);
      const sicht = C.eigene(await C.alle(true), "111111", [A.leseEintrag({ pathname: ok.eintrag, uploadedAt: iso(1) })])[0];
      assert.deepStrictEqual([sicht.bearbeitbar, sicht.gemeldet, sicht.session.passwort], [true, 1, "pw"]);
      // Änderung: Antrag, Freigabe durch die Rennleitung übernimmt Termin und Strecke
      await assert.rejects(C.aktion("community-aenderung", "111111", anna, { id: a.id, datum: tag(1), uhrzeit: "20:00", strecke: "Monza", fahrzeugklasse: "GT3", dauer: 45 }), /mindestens 2 Tage/);
      const karte = await C.aktion("community-aenderung", "111111", anna, { id: a.id, datum: tag(12), uhrzeit: "21:00", strecke: "Monza", fahrzeugklasse: "GT3", dauer: 60 });
      assert.strictEqual(karte.karte.title, "Community-Rennen: Änderung beantragt");
      assert.strictEqual(C.aenderungenFuerCockpit(await C.alle(true), { rennen: [], serien: [] }).length, 1);
      await assert.rejects(C.aktion("community-aenderung", "111111", anna, { id: a.id, datum: tag(13), uhrzeit: "21:00", strecke: "Monza", fahrzeugklasse: "GT3", dauer: 60 }), /schon eine Änderung/);
      const { nachher } = await C.aenderungEntscheiden(a.id, true);
      assert.deepStrictEqual([nachher.strecke, nachher.dauer, nachher.uhrzeit, nachher.aenderung], ["Monza", 60, "21:00", null]);
      assert.ok(/Monza/.test(C.neuerTerminText(nachher)));
      // Kommende Rennen im Cockpit mit Anzahl der Meldungen
      const [k] = C.kommendeFuerCockpit(await C.alle(true), [A.leseEintrag({ pathname: ok.eintrag, uploadedAt: iso(1) })]);
      assert.deepStrictEqual([k.gemeldet, k.plaetze], [1, 16]);
      // Absage: Nachricht an alle Gemeldeten, danach ist nichts mehr änderbar
      const absage = await C.aktion("community-absagen", "111111", anna, { id: a.id, grund: "Server kaputt" }, { eintraege: [A.leseEintrag({ pathname: ok.eintrag, uploadedAt: iso(1) })] });
      assert.deepStrictEqual(absage.nachrichten.map((n) => n.an), ["222222"]);
      assert.ok(/abgesagt/.test(absage.nachrichten[0].text) && /Server kaputt/.test(absage.nachrichten[0].text));
      [a] = await C.alle(true);
      assert.strictEqual(a.status, "abgesagt");
      await assert.rejects(C.aktion("community-bearbeiten", "111111", anna, { id: a.id, plaetze: 10, beschreibung: "Neue Beschreibung des Rennens." }), /erledigt/);
      await assert.rejects(C.adminAbsagen(a.id, "", "Leitung"), /nicht \(mehr\) freigegeben/);
    } finally {
      global.fetch = alt.fetch;
      for (const k of ["SUPABASE_URL", "SUPABASE_SECRET_KEY"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Community-Rennen: Training und Qualifying mit Dauer": () => {
    const C = require("../api/_lib/liga-community");
    const jetzt = Date.UTC(2026, 10, 14, 12, 0);
    const basis = { titel: "Spa Night Sprint", datum: "2026-11-25", uhrzeit: "20:00", strecke: "Spa", fahrzeugklasse: "GT3", dauer: 45, beschreibung: "Lockerer Sprint am Abend für alle Klassen." };
    const a = C.pruefe({ ...basis, training: "30", qualiDauer: "10" }, jetzt);
    assert.deepStrictEqual([a.training, a.qualiDauer, a.quali], [30, 10, true]);
    assert.deepStrictEqual([C.pruefe(basis, jetzt).training, C.pruefe(basis, jetzt).qualiDauer, C.pruefe(basis, jetzt).quali], [0, 0, false], "Leer heißt: kein Training, kein Qualifying");
    assert.strictEqual(C.pruefe({ ...basis, quali: true }, jetzt).qualiDauer, 10, "Ältere Anträge mit Haken bekommen 10 Minuten");
    assert.throws(() => C.pruefe({ ...basis, training: 500 }, jetzt), /Training/);
    // Im Fahrerbereich erscheinen die Zeiten wie bei Liga-Rennen
    const [r] = C.alsKatalog([{ ...a, id: "abcd0001", status: "freigegeben" }]).rennen;
    assert.deepStrictEqual([r.training, r.qualifying, r.renndauer], ["30 min", "10 min", "45 min"]);
    const [alt] = C.alsKatalog([{ ...basis, id: "abcd0002", status: "freigegeben", quali: true }]).rennen;
    assert.deepStrictEqual([alt.training, alt.qualifying], ["", "Ja"], "Ältere Rennen ohne Dauer zeigen weiter „Ja“");
  },
  "Formula: Kategorie bei Community-Rennen und in der Rennliste": () => {
    const C = require("../api/_lib/liga-community");
    const jetzt = Date.UTC(2026, 10, 14, 12, 0);
    const basis = { titel: "F4 Sprint", datum: "2026-11-25", uhrzeit: "20:00", strecke: "Spa", fahrzeugklasse: "F4", dauer: 30, beschreibung: "Formula-Sprint am Abend für alle." };
    assert.strictEqual(C.pruefe({ ...basis, kategorie: "Formula" }, jetzt).kategorie, "Formula");
    assert.strictEqual(C.pruefe({ ...basis, kategorie: "Quatsch" }, jetzt).kategorie, "Sports_Car", "Unbekannt heißt Sports Car");
    // Die iRating-Grenze prüft das iRating der Kategorie
    const a = { status: "freigegeben", start: new Date(Date.now() + 864e5).toISOString(), art: "einzel", zugang: "offen", iratingMin: null, iratingMax: 2000, kategorie: "Formula" };
    const profil = { iracingName: "Lena", nummer: 4, irating: 1500 };
    assert.throws(() => C.teilnahmePruefen(a, profil, null), /Formula-iRating in deinem Profil/);
    assert.throws(() => C.teilnahmePruefen(a, { ...profil, iratingFormula: 2500 }, null), /bis 2000/);
    C.teilnahmePruefen(a, { ...profil, iratingFormula: 1800 }, null);
    C.teilnahmePruefen({ ...a, kategorie: "Sports_Car" }, profil, null);
    // Kategorie in Rennliste und Serien: ältere Serien ohne Angabe gelten als Sports Car
    const [r] = A.baueRennen([{ ...SERIENRENNEN }], [], { ...OPT, serien: { gt3: { id: "gt3", kategorie: "Formula" } } });
    assert.strictEqual(r.serieKategorie, "Formula");
    const [r2] = A.baueRennen([{ ...SERIENRENNEN }], [], { ...OPT, serien: { gt3: { id: "gt3" } } });
    assert.strictEqual(r2.serieKategorie, "Sports_Car");
    assert.strictEqual(C.alsKatalog([{ ...basis, id: "abcd0001", status: "freigegeben", kategorie: "Formula" }]).serien[0].kategorie, "Formula");
  },
  "Fahrzeuge: Rennen zeigt die Season, außer es weicht ab": () => {
    const bau = (rennen, serie) => A.baueRennen([{ ...SERIENRENNEN, ...rennen }], [], { ...OPT, serien: { gt3: { id: "gt3", ...serie } } })[0].fahrzeuge;
    assert.strictEqual(bau({}, { fahrzeugklassen: ["GT3", "GT4"] }), "GT3, GT4", "Fahrzeugklassen der Season");
    assert.strictEqual(bau({}, { modelle: ["BMW M4 GT3", "Porsche 992", "Ferrari 296", "Audi R8", "McLaren 720S"] }), "BMW M4 GT3, Porsche 992, Ferrari 296 + 2 weitere", "Sonst die erlaubten Modelle, gekürzt");
    assert.strictEqual(bau({ fahrzeuge: "Mazda MX-5" }, { fahrzeugklassen: ["GT3"] }), "Mazda MX-5", "Eine Abweichung am Rennen geht vor");
    assert.strictEqual(bau({}, {}), "", "Ohne Angabe bleibt es leer");
  },
  "Community-Rennen: Ergebnisse lesen, abgleichen und werten": () => {
    const C = require("../api/_lib/liga-community");
    const start = "2026-11-20T19:00:00Z";
    const zeile = (cust, name, pos, runden, abstand, extra) => ({ cust_id: cust, display_name: name, finish_position: pos, starting_position: pos, laps_complete: runden, interval: abstand, best_lap_time: 1234567, incidents: 2, car_class_short_name: "GT3", car_name: "BMW M4 GT3", reason_out: "Running", ...extra });
    const einzel = { data: { subsession_id: 555, start_time: start, track: { track_name: "Spa" }, session_results: [{ simsession_type: 6, simsession_number: 0, results: [zeile(11, "Anna", 0, 20, 0), zeile(22, "Ben", 1, 20, 30000), zeile(33, "Fremd", 2, 20, 50000), zeile(44, "Carla", 3, 19, -1)] }] } };
    const datei = C.leseErgebnisDatei(einzel);
    assert.deepStrictEqual([datei.team, datei.zeilen.length, datei.zeilen[1].abstand, datei.zeilen[3].abstand], [false, 4, 30000, null]);
    assert.throws(() => C.leseErgebnisDatei({ foo: 1 }), /keine iRacing-Ergebnisdatei/);
    // Nur gemeldete Fahrer bleiben drin, mit anonymer Kennung statt iRacing-ID nach außen
    const gemeldet = new Map([["11", { discordId: "1" }], ["22", { discordId: "2" }], ["44", { discordId: "4" }]]);
    const ab = C.ergebnisAbgleichen(datei, gemeldet);
    assert.deepStrictEqual(ab.zeilen.map((z) => z.name), ["Anna", "Ben", "Carla"]);
    assert.ok(/^[0-9a-f]{16}$/.test(ab.zeilen[0].fahrer[0].pid));
    assert.throws(() => C.ergebnisAbgleichen(datei, new Map()), /Keiner der Fahrer/);
    // Wertung: 5 Sekunden Zeitstrafe schieben Anna hinter Ben, DSQ geht ans Ende
    const a = { id: "abcd0001", status: "freigegeben", titel: "Test", start, dauer: 45, art: "einzel", entscheid: { stewarding: "darkline" }, ergebnis: ab, strafen: { zeitstrafen: [{ reportId: "r1", key: "11", sekunden: 5 }], disqualifikationen: [] } };
    assert.deepStrictEqual(C.wertung(a).map((z) => [z.name, z.platz]), [["Ben", 1], ["Anna", 2], ["Carla", 3]]);
    assert.deepStrictEqual(C.wertung({ ...a, strafen: { zeitstrafen: [], disqualifikationen: [{ reportId: "r2", key: "22" }] } }).map((z) => [z.name, z.platz]), [["Anna", 1], ["Carla", 2], ["Ben", null]]);
    // Stand: bei Darkline-Stewarding vorläufig bis Fristende und solange ein Fall offen ist, sonst sofort endgültig
    const kurzDanach = Date.parse(start) + 3600e3;
    assert.strictEqual(C.ergebnisStand(a, [], kurzDanach), "vorlaeufig");
    assert.strictEqual(C.ergebnisStand(a, [], Date.parse(start) + 80 * 3600e3), "endgueltig");
    assert.strictEqual(C.ergebnisStand(a, [{ serie: "c-abcd0001", urteil: null }], Date.parse(start) + 80 * 3600e3), "vorlaeufig");
    assert.strictEqual(C.ergebnisStand({ ...a, entscheid: { stewarding: "eigene" } }, [], kurzDanach), "endgueltig");
    // Profil und öffentliche Sicht ohne iRacing- und Discord-IDs
    const pidAnna = ab.zeilen[0].fahrer[0].pid;
    const bilanz = C.fahrerBilanz([a], pidAnna, [], kurzDanach);
    assert.deepStrictEqual([bilanz.starts, bilanz.siege, bilanz.podien, bilanz.rennen[0].platz, bilanz.rennen[0].vorlaeufig], [1, 0, 1, 2, true]);
    const [oe] = C.oeffentlicheErgebnisse([a], [], kurzDanach);
    const json = JSON.stringify(oe);
    assert.ok(!json.includes('"cust"') && !json.includes("discordId"));
    assert.strictEqual(C.alsLigaErgebnis(a).fahrer.find((f) => f.cust === "22").gesamt, 2);

    // Teamrennen mit geteiltem Auto: Teamzeilen ohne iRacing-ID, Fahrer in driver_results
    const teamZeile = (id, name, pos, fahrer, abstand) => ({ cust_id: -id, team_id: id, display_name: name, finish_position: pos, starting_position: pos, laps_complete: 100, interval: abstand, best_lap_time: 1300000, incidents: 4, car_class_short_name: "GT3", reason_out: "Running", driver_results: fahrer.map(([c, n]) => ({ cust_id: c, display_name: n, laps_complete: 50, incidents: 2, best_lap_time: 1300000 })) });
    const team = C.leseErgebnisDatei({ data: { subsession_id: 777, start_time: start, track: { track_name: "Nordschleife" }, session_results: [{ simsession_type: 6, simsession_number: 0, results: [teamZeile(9, "iRacing-Team A", 0, [[11, "Anna"], [99, "Gast"]], 0), teamZeile(8, "iRacing-Team B", 1, [[22, "Ben"], [44, "Carla"]], 120000)] }] } });
    assert.strictEqual(team.team, true);
    const ligaTeams = { 1: { id: "aaaaaaaa", name: "Night Racers", kuerzel: "NR" }, 2: { id: "bbbbbbbb", name: "Iberia", kuerzel: "IBS" }, 4: { id: "bbbbbbbb", name: "Iberia", kuerzel: "IBS" } };
    const tab = C.ergebnisAbgleichen(team, gemeldet, (id) => ligaTeams[id] || null);
    assert.deepStrictEqual(tab.zeilen.map((z) => [z.ligaTeam.name, z.fahrer.length, z.weitere]), [["Night Racers", 1, 1], ["Iberia", 2, 0]]);
    const ta = { ...a, art: "team", ergebnis: tab, strafen: {}, entscheid: { stewarding: "eigene" } };
    const je = C.teamErgebnisse([ta, a], [], kurzDanach);
    assert.deepStrictEqual([je.get("aaaaaaaa")[0].platz, je.get("bbbbbbbb")[0].platz, je.get("bbbbbbbb")[0].fahrer], [1, 2, ["Ben", "Carla"]]);
    assert.ok(!je.has(undefined), "Einzelrennen zählen nicht für Teams");
    // Strafe im Teamrennen trifft das ganze Auto
    assert.deepStrictEqual(C.wertung({ ...ta, strafen: { disqualifikationen: [{ key: "t9" }] } }).map((z) => z.ligaTeam.kuerzel), ["IBS", "NR"]);
  },
  "Community-Rennen: Ergebnis hochladen, Urteil anwenden, entfernen": async () => {
    const C = require("../api/_lib/liga-community");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { SUPABASE_URL: "https://speicher.example", SUPABASE_SECRET_KEY: "k" });
    const db = new Map();
    let uhr = 0;
    global.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      const p = u.searchParams.get("pfad") || "";
      const antwort = (daten) => ({ ok: true, json: async () => daten, text: async () => "" });
      if (!init.method || init.method === "GET") {
        if (p.startsWith("like.")) { const pre = p.slice(5).replace(/\*$/, "").replace(/\\(.)/g, "$1"); return antwort([...db].filter(([k]) => k.startsWith(pre)).map(([pfad, z]) => ({ pfad, ...z }))); }
        const z = db.get(p.slice(3)); return antwort(z ? [z] : []);
      }
      if (init.method === "POST") { for (const z of JSON.parse(init.body)) { if (!db.has(z.pfad) || !String(init.headers && init.headers.prefer).includes("ignore-duplicates")) db.set(z.pfad, { inhalt: z.inhalt, binaer: false, geaendert: new Date(++uhr * 1000).toISOString() }); } return antwort([{ pfad: JSON.parse(init.body)[0].pfad }]); }
      if (init.method === "PATCH") { const pfad = p.slice(3); const z = db.get(pfad); if (!z || `eq.${z.geaendert}` !== u.searchParams.get("geaendert")) return antwort([]); db.set(pfad, { ...z, ...JSON.parse(init.body), geaendert: new Date(++uhr * 1000).toISOString() }); return antwort([{ pfad }]); }
      if (init.method === "DELETE") { for (const k of [...db.keys()]) if (p.includes(`"${k}"`)) db.delete(k); return antwort([]); }
      throw new Error("unerwartet");
    };
    const B2 = require("../api/_lib/blob");
    const vorEinerStunde = new Date(Date.now() - 3600e3).toISOString();
    const anna = { iracingName: "Anna", nummer: 12 };
    try {
      await B2.blobPut("liga/fahrer/111111.json", JSON.stringify({ iracingName: "Anna", custId: "11", nummer: 12 }), "application/json");
      await B2.blobPut("liga/fahrer/222222.json", JSON.stringify({ iracingName: "Ben", custId: "22", nummer: 7 }), "application/json");
      await B2.blobPut("liga/community/abcd0009.json", JSON.stringify({ id: "abcd0009", discordId: "111111", name: "Anna", status: "freigegeben", titel: "Ergebnis-Test", start: vorEinerStunde, datum: "2026-01-01", uhrzeit: "20:00", dauer: 30, art: "einzel", zugang: "offen", plaetze: 10, entscheid: { stewarding: "darkline" }, anfragen: [], session: {} }), "application/json");
      const eintraege = ["111111", "222222"].map((id, i) => A.leseEintrag({ pathname: A.anmeldungPfad("c-abcd0009", id, "", `F${id}`), uploadedAt: iso(i) }));
      const datei = { subsession_id: 1, start_time: vorEinerStunde, track: { track_name: "Spa" }, session_results: [{ simsession_type: 6, simsession_number: 0, results: [{ cust_id: 22, display_name: "Ben", finish_position: 0, laps_complete: 10, interval: 0, incidents: 0 }, { cust_id: 11, display_name: "Anna", finish_position: 1, laps_complete: 10, interval: 20000, incidents: 1 }, { cust_id: 77, display_name: "Fremd", finish_position: 2, laps_complete: 10, interval: 40000, incidents: 0 }] }] };
      // Nur der Veranstalter lädt hoch, nicht passende Termine werden abgelehnt
      await assert.rejects(C.aktion("community-ergebnis", "222222", { iracingName: "Ben", nummer: 7 }, { id: "abcd0009", datei }, { eintraege }), /gibt es nicht/);
      await assert.rejects(C.aktion("community-ergebnis", "111111", anna, { id: "abcd0009", datei: { ...datei, start_time: "2020-01-01T00:00:00Z" } }, { eintraege }), /passt nicht zum Termin/);
      const { karte } = await C.aktion("community-ergebnis", "111111", anna, { id: "abcd0009", datei }, { eintraege });
      assert.ok(/Ergebnis hochgeladen/.test(karte.title) && /Reports sind jetzt möglich/.test(karte.description));
      let [a] = await C.alle(true);
      assert.deepStrictEqual(C.wertung(a).map((z) => z.name), ["Ben", "Anna"], "Nicht gemeldete Fahrer fehlen");
      // Urteil: 30 Sekunden für Ben, ein neues Urteil zum selben Report ersetzt das alte
      await C.urteilAnwenden("abcd0009", "rep1", { art: "zeitstrafe", sekunden: 30 }, { cust: "22" });
      [a] = await C.alle(true);
      assert.deepStrictEqual(C.wertung(a).map((z) => z.name), ["Anna", "Ben"]);
      await C.urteilAnwenden("abcd0009", "rep1", { art: "verwarnung" }, null);
      [a] = await C.alle(true);
      assert.deepStrictEqual(C.wertung(a).map((z) => z.name), ["Ben", "Anna"]);
      // Die eigene Sicht zeigt nur die Kurzfassung, ohne Discord-IDs
      const sicht = C.eigene(await C.alle(true), "111111", eintraege)[0];
      assert.ok(sicht.ergebnisMoeglich && sicht.ergebnis.anzahl === 2 && !JSON.stringify(sicht).includes("222222"));
      // Entfernen räumt Ergebnis und Strafen weg
      await C.aktion("community-ergebnis-loeschen", "111111", anna, { id: "abcd0009" }, { eintraege });
      [a] = await C.alle(true);
      assert.strictEqual(a.ergebnis, null);
      await assert.rejects(C.urteilAnwenden("abcd0009", "rep2", { art: "dsq" }, { cust: "22" }), /zuerst das Ergebnis/);
    } finally {
      global.fetch = alt.fetch;
      for (const k of ["SUPABASE_URL", "SUPABASE_SECRET_KEY"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Klassenfarben: wählbar, ungültige fallen weg, Tabelle und Karten übernehmen sie": () => {
    const serie = D.pruefeSerie({ name: "Farbtest", rennenGesamt: 8, gewerteteRennen: 7, anmeldeschlussMinuten: 60, punkte: [25, 18], punkteDanach: 1, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 60, klassen: [{ name: "Pro", min: 2000, max: "", farbe: "blau" }, { name: "Am", min: 0, max: 1999, farbe: "quatsch" }] });
    assert.deepStrictEqual(serie.klassen.map((k) => k.farbe), ["blau", undefined]);
    // Ältere Tabellen ohne Farbe: die Karte holt sie aus der Serie, auch bei mehreren Fahrzeugklassen (Kennung fz-klasse)
    assert.strictEqual(A.klassenFarbeAus(serie, { id: "pro" }), "blau");
    assert.strictEqual(A.klassenFarbeAus(serie, { id: "4074-pro" }), "blau");
    assert.strictEqual(A.klassenFarbeAus(serie, { id: "am" }), "");
    const karten = A.eigeneKarten([{ ...serie, id: "farb" }], new Map([["farb", { rennenGesamt: 8, klassen: [{ id: "pro", name: "Pro", min: 2000, max: null, fahrer: [{ name: "Lena", pid: "p", pos: 1, punkte: 25, rennen: [], karte: { rating: 80 } }] }] }]]), "Lena", "p");
    assert.strictEqual(karten[0].farbe, "blau");
    // Die Wertung gibt die Farbe an ihre Klassen weiter
    const W = require("../assets/liga-wertung.js");
    const regeln = { ...serie, klassen: serie.klassen, punkte: [25, 18], rennenGesamt: 8, gewerteteRennen: 7, mindestRundenProzent: 0 };
    const rennen = [{ id: "1", start: "2026-11-01T18:00:00Z", strecke: "Spa", fahrer: [{ cust: "1", name: "Lena", irating: 2500, fahrzeugklasseId: "0", fahrzeugklasseName: "", gesamt: 1, start: 1, runden: 10, besteRunde: 1, incidents: 0, klassenAbstand: 0 }] }];
    const tabelle = W.berechneTabelle(rennen, regeln, {});
    assert.strictEqual(tabelle.klassen.find((k) => k.id === "pro").farbe, "blau");
    assert.ok(!("farbe" in tabelle.klassen.find((k) => k.id === "am")));
  },
  "Kalender: Community-Rennen für Gemeldete und den Veranstalter": async () => {
    const T2 = require("../api/_lib/liga-renntag");
    const sb = supabaseAttrappe();
    try {
      const B3 = require("../api/_lib/blob");
      const start = new Date(Date.now() + 3 * 864e5);
      const tag = start.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
      await B3.blobPut("liga/community/abcd0007.json", JSON.stringify({ id: "abcd0007", discordId: "111111", name: "Anna", status: "freigegeben", titel: "Kalender-Rennen", datum: tag, uhrzeit: "20:00", start: start.toISOString(), strecke: "Spa", fahrzeugklasse: "GT3", dauer: 45, plaetze: 10, beschreibung: "x", session: {}, anfragen: [] }), "application/json");
      await B3.blobPut(A.anmeldungPfad("c-abcd0007", "222222", "", "Ben"), "1", "text/plain");
      // Der Kalender liest die Liste aus dem kurzen Zwischenspeicher, der hier noch den Stand früherer Tests hätte.
      await require("../api/_lib/liga-community").alle(true);
      const abruf = async (id) => { let text = ""; const r = { statusCode: 0, setHeader() {}, status(c) { this.statusCode = c; return this; }, json() { return this; }, end(t) { text = t; } }; await T2.kalender({ query: { k: S.kalenderSchluessel(id) } }, r); return text; };
      const ben = await abruf("222222");
      assert.ok(/SUMMARY:Community-Rennen: Kalender-Rennen/.test(ben.replace(/\r\n /g, "")) && /UID:c-abcd0007@/.test(ben));
      const anna = await abruf("111111");
      assert.ok(/Du veranstaltest dieses Community-Rennen/.test(anna.replace(/\r\n /g, "")), "Der Veranstalter hat sein Rennen auch ohne Anmeldung im Kalender");
      const carla = await abruf("333333");
      assert.ok(!/abcd0007/.test(carla), "Wer nicht gemeldet ist, hat es nicht im Kalender");
    } finally {
      sb.ende();
    }
  },
  "Fahrerübersicht: Teammitglieder erscheinen mit Team, auch ohne Rennen": () => {
    const P = require("../api/_lib/liga-profil");
    const T = require("../api/_lib/liga-teams");
    const team = { id: "aaaaaaaa", name: "NR", kuerzel: "NR", farbe: "rot", mitglieder: [{ discordId: "1", pid: "e".repeat(16), name: "Eva", nummer: 5 }] };
    const liste = P.fahrerListe([], new Map(), [], T.nachPid([team]));
    assert.deepStrictEqual(liste.map((f) => [f.name, f.ligaTeam]), [["Eva", { id: "aaaaaaaa", name: "NR", kuerzel: "NR", farbe: "rot", logo: "" }]]);
  },
  "Sichtung: Garage-61-Beitritt aus dem Profil nennt Name und Startnummer": () => {
    const S = require("../api/_lib/liga-sichtung");
    const k = S.teamBeitrittKarte("Lena Test", 46);
    assert.ok(k.fields.some((f) => f.value === "#46"));
    assert.ok(k.fields.some((f) => f.value === "Lena Test"));
  },
  "Extras: gültige Angaben werden übernommen": () => {
    assert.deepStrictEqual(A.pruefeExtras({ nummer: " 46 ", land: "DE", team: " Team X ", kanal: "https://www.twitch.tv/test", zeigeBild: true }), { nummer: 46, land: "DE", team: "Team X", kanal: "https://www.twitch.tv/test", zeigeBild: true, uebersicht: false });
    assert.strictEqual(A.pruefeExtras({ kanal: "https://youtu.be/abc" }).kanal, "https://youtu.be/abc");
  },
  "Länder: alle ISO-Länder mit deutschem Namen und vorhandener Flagge": () => {
    const F = require("../assets/liga-flaggen.js");
    const fs = require("fs");
    const path = require("path");
    assert.ok(F.LAENDER.length > 240);
    assert.deepStrictEqual(F.LAENDER.slice(0, 3).map(([c]) => c), ["DE", "AT", "CH"]);
    assert.strictEqual(F.name("BR"), "Brasilien");
    assert.strictEqual(F.name("PT"), "Portugal");
    assert.strictEqual(F.quelle("XX"), "");
    for (const [code, name] of F.LAENDER) {
      assert.ok(name && name !== code, `Name fehlt: ${code}`);
      assert.ok(fs.existsSync(path.join(__dirname, "..", F.quelle(code))), `Flagge fehlt: ${code}`);
    }
    assert.strictEqual(A.pruefeExtras({ land: "BR" }).land, "BR");
  },
  "Extras: ungültige Angaben werden abgelehnt": () => {
    for (const n of ["0", "1000", "4a", "-1"]) assert.throws(() => A.pruefeExtras({ nummer: n }), /Startnummer/);
    assert.throws(() => A.pruefeExtras({ land: "XX" }), /Land/);
    assert.throws(() => A.pruefeExtras({ land: "__proto__" }), /Land/);
    for (const k of ["http://twitch.tv/a", "https://boese.de/twitch.tv", "javascript:alert(1)", "https://twitch.tv.boese.de/a", "nur text"]) assert.throws(() => A.pruefeExtras({ kanal: k }), /Twitch/);
  },
  "Profil: Angaben kommen unversehrt aus dem Dateinamen zurück, der Besitzer bleibt intern": () => {
    const pfad = P.profilPfad("0123456789abcdef", { o: "geheim", n: 46, l: "DE", t: "Äöü Team", k: "", b: "abc" });
    const p = P.leseProfil({ pathname: pfad });
    assert.deepStrictEqual([p.pid, p.n, p.l, p.t], ["0123456789abcdef", 46, "DE", "Äöü Team"]);
    assert.ok(!JSON.stringify(P.oeffentlich(p)).includes("geheim"));
    assert.strictEqual(P.leseProfil({ pathname: "liga/fahrerprofile/kaputt" }), null);
  },
  "Profil: fremde iRacing-ID und vergebene Startnummer werden abgelehnt": () => {
    const alle = [{ pid: "p1", o: "x", n: 46 }];
    assert.throws(() => P.pruefeKonflikte(alle, "p1", "y", null), /iRacing-ID/);
    assert.throws(() => P.pruefeKonflikte(alle, "p2", "y", 46), /Startnummer 46/);
    assert.doesNotThrow(() => P.pruefeKonflikte(alle, "p1", "x", 46));
    assert.doesNotThrow(() => P.pruefeKonflikte(alle, "p2", "y", 7));
  },
  "Urteile: Korrektur und Aufhebung werden als solche gemeldet": () => {
    const report = { serieName: "DSRS", rennenTitel: "Runde 3", gegen: { name: "Tom Muster" } };
    const punkte = { art: "strafpunkte", punkte: 6 };
    const zeit = { art: "zeitstrafe", sekunden: 5 };
    const korrigiert = R.urteilKarte(report, zeit, punkte);
    assert.strictEqual(korrigiert.title, "Korrigiert: Urteil · DSRS · Runde 3");
    assert.deepStrictEqual(korrigiert.fields.map((f) => [f.name, f.value]), [["Fahrer", "Tom Muster"], ["Strafe", "5 Sekunden Zeitstrafe"], ["Bisher", "6 Strafpunkte"]]);
    const aufgehoben = R.urteilKarte(report, { art: "kein-vergehen" }, punkte);
    assert.strictEqual(aufgehoben.title, "Strafe aufgehoben · DSRS · Runde 3");
    assert.deepStrictEqual(aufgehoben.fields.map((f) => f.name), ["Fahrer", "Bisher"]);
    assert.strictEqual(R.urteilKarte(report, { art: "strafpunkte", punkte: 2 }, { art: "verwarnung" }).title, "Urteil · DSRS · Runde 3");
    assert.strictEqual(R.urteilKarte(report, { art: "kein-vergehen" }, { art: "verwarnung" }), null);
    assert.strictEqual(R.urteilKarte({ rennenTitel: "Runde 3", gegen: { name: "X" } }, { art: "dsq" }).title, "Urteil · Runde 3");
    assert.strictEqual(R.urteilKarte({ rennenTitel: "R", gegen: { name: "X", discordId: "123456789012345678" } }, { art: "dsq" }).fields[0].value, "<@123456789012345678>");
    assert.strictEqual(R.urteilKarte({ rennenTitel: "R", gegen: { name: "X", discordId: "<@&1>" } }, { art: "dsq" }).fields[0].value, "X");
  },
  "Eigener Anfragen-Kanal: Reports und Einsprüche bleiben im Report-Kanal, alles andere geht dorthin": async () => {
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { LIGA_DISCORD_WEBHOOK_TEAM: "https://hook.example/reports", LIGA_DISCORD_WEBHOOK_ANFRAGEN: "https://hook.example/anfragen", LIGA_ADMIN_ROLE_IDS: "100", LIGA_STEWARD_ROLE_IDS: "200" });
    const gesendet = [];
    global.fetch = async (url, init) => { gesendet.push([url, JSON.parse(init.body)]); return { ok: true }; };
    try {
      await R.teamMelden({ title: "Report" }, { stewards: true });
      await R.teamMelden({ title: "Nummernwunsch" });
      assert.deepStrictEqual(gesendet.map(([u, b]) => [u, b.embeds[0].title, b.content]), [["https://hook.example/reports", "Report", "<@&100> <@&200>"], ["https://hook.example/anfragen", "Nummernwunsch", "<@&100>"]]);
      gesendet.length = 0;
      const ergebnis = await R.webhooksTesten("Leitung", { Reports: { title: "Beispiel Report" }, Anfragen: { title: "Beispiel Nummer" } });
      assert.deepStrictEqual(ergebnis.slice(0, 2), [{ kanal: "Reports", stand: "ok" }, { kanal: "Anfragen", stand: "ok" }]);
      assert.deepStrictEqual(gesendet.slice(0, 2).map(([u, b]) => [u, b.embeds[0].title]), [["https://hook.example/reports", "Beispiel Report"], ["https://hook.example/anfragen", "Beispiel Nummer"]]);
    } finally {
      global.fetch = alt.fetch;
      for (const k of ["LIGA_DISCORD_WEBHOOK_TEAM", "LIGA_DISCORD_WEBHOOK_ANFRAGEN", "LIGA_DISCORD_WEBHOOK", "LIGA_DISCORD_WEBHOOK_URTEILE", "LIGA_ADMIN_ROLE_IDS", "LIGA_STEWARD_ROLE_IDS"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Discord testen: jeder Webhook meldet ok, fehlt oder fehler": async () => {
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { LIGA_DISCORD_WEBHOOK_TEAM: "https://hook.example/team", LIGA_DISCORD_WEBHOOK: "https://hook.example/renntag" });
    delete process.env.LIGA_DISCORD_WEBHOOK_URTEILE;
    const gesendet = [];
    global.fetch = async (url, init) => { gesendet.push([url, JSON.parse(init.body)]); return { ok: !String(url).endsWith("renntag"), status: 404 }; };
    const fehler = console.error;
    console.error = () => {};
    try {
      const ergebnis = await R.webhooksTesten("Leitung", { Reports: { title: "Beispiel" }, Renntag: [{ title: "Heute Renntag: Runde 3", fields: [], footer: { text: "Session in iRacing" } }, { title: "Ergebnis: Runde 3" }] });
      assert.deepStrictEqual(ergebnis, [{ kanal: "Reports und Anfragen", stand: "ok" }, { kanal: "Renntag", stand: "fehler" }, { kanal: "Urteile", stand: "fehlt" }]);
      assert.strictEqual(gesendet.length, 2);
      assert.deepStrictEqual(gesendet[1][1].embeds.map((k) => k.title), ["Test · Heute Renntag: Runde 3", "Test · Ergebnis: Runde 3"]);
      assert.match(gesendet[1][1].embeds[0].footer.text, /^Session in iRacing\n.*Leitung/);
      assert.match(gesendet[1][1].embeds[1].footer.text, /Leitung/);
      assert.deepStrictEqual(gesendet[1][1].allowed_mentions, { parse: [] });
    } finally {
      console.error = fehler;
      global.fetch = alt.fetch;
      for (const k of ["LIGA_DISCORD_WEBHOOK_TEAM", "LIGA_DISCORD_WEBHOOK", "LIGA_DISCORD_WEBHOOK_URTEILE"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Profil: Entscheidung zur Startnummer nennt Nummer und Grund": () => {
    assert.match(P.nummerEntscheid("bestaetigt", 42).text, /auf #42 geändert/);
    const ab = P.nummerEntscheid("abgelehnt", 42, 31, "Nummer ist reserviert");
    assert.strictEqual(ab.art, "abgelehnt");
    assert.match(ab.text, /#42 abgelehnt\. Du fährst weiter mit #31\. Grund: Nummer ist reserviert/);
    assert.ok(!P.nummerEntscheid("abgelehnt", 42, 31, "").text.includes("Grund"));
  },
  "Discord: Direktnachricht geht an den Fahrer, ohne Erwähnungen und ohne Absturz": async () => {
    const Dc = require("../api/_lib/liga-discord");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { DISCORD_BOT_TOKEN: "t", DISCORD_GUILD_ID: "100", LIGA_ROLLE_INTERESSENT: "1", LIGA_ROLLE_FAHRER: "2" });
    const aufrufe = [];
    let gesperrt = false;
    global.fetch = async (url, init) => {
      aufrufe.push([String(url).replace("https://discord.com/api/v10", ""), JSON.parse(init.body)]);
      if (String(url).endsWith("/users/@me/channels")) return { ok: true, status: 200, json: async () => ({ id: "555" }) };
      return { ok: !gesperrt, status: gesperrt ? 403 : 200 };
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.strictEqual(await Dc.nachricht("9", "Hallo @everyone"), true);
      assert.deepStrictEqual(aufrufe, [["/users/@me/channels", { recipient_id: "9" }], ["/channels/555/messages", { content: "Hallo @everyone", allowed_mentions: { parse: [] } }]]);
      gesperrt = true;
      assert.strictEqual(await Dc.nachricht("9", "x"), false);
      global.fetch = async () => { throw new Error("weg"); };
      assert.strictEqual(await Dc.nachricht("9", "x"), false);
    } finally {
      console.warn = warn;
      global.fetch = alt.fetch;
      for (const k of ["DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "LIGA_ROLLE_INTERESSENT", "LIGA_ROLLE_FAHRER"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Profil: Startnummer ist Pflicht": () => {
    assert.throws(() => A.nummerPflicht(A.pruefeExtras({})), /Startnummer/);
    assert.doesNotThrow(() => A.nummerPflicht(A.pruefeExtras({ nummer: "31" })));
  },
  "Profil: beantragte Startnummer ist für andere reserviert": () => {
    const wuensche = [{ discordId: "1", nach: 42 }];
    assert.strictEqual(P.istBeantragt(wuensche, 42, "2"), true);
    assert.strictEqual(P.istBeantragt(wuensche, 42, "1"), false);
    assert.strictEqual(P.istBeantragt(wuensche, 7, "2"), false);
  },
  "Startnummern sperren: Eingabe und Bereiche": () => {
    const N = require("../api/_lib/liga-nummern");
    assert.deepStrictEqual(N.pruefe("1, #88 100-110;200 bis 210, 88"), [{ von: 1, bis: 1 }, { von: 88, bis: 88 }, { von: 100, bis: 110 }, { von: 200, bis: 210 }]);
    assert.deepStrictEqual(N.pruefe("5 – 9"), [{ von: 5, bis: 9 }]);
    for (const falsch of ["", " , ", "0", "1000", "abc", "10-", "20-10", "1.5"]) assert.throws(() => N.pruefe(falsch), D.Hinweis, falsch);
    const liste = [{ von: 1, bis: 1 }, { von: 100, bis: 110 }];
    assert.deepStrictEqual([1, 2, 99, 100, 110, 111, null].map((n) => N.istGesperrt(liste, n)), [true, false, false, true, true, false, false]);
  },
  "Discord: Rollen und Name folgen Profil und Liga-Anmeldung": () => {
    const Dc = require("../api/_lib/liga-discord");
    const profil = { iracingName: "Max Mustermann", custId: "1", nummer: 31 };
    const serien = [{ id: "l", typ: "liga", status: "laeuft" }, { id: "e", typ: "event", status: "laeuft" }, { id: "alt", typ: "liga", status: "beendet" }];
    const inSerie = (serieId) => [{ typ: "serie", discordId: "9", serieId }];
    assert.deepStrictEqual(Dc.soll("9", { iracingName: "A", custId: "1", nummer: null }, [], serien), { i: false, f: false, n: "" });
    assert.deepStrictEqual(Dc.soll("9", profil, [], serien), { i: true, f: false, n: "Max Mustermann" });
    assert.strictEqual(Dc.soll("9", profil, inSerie("e"), serien).n, "Max Mustermann");
    assert.ok(Dc.soll("9", { ...profil, iracingName: "Y".repeat(40) }, [], serien).n.length <= 32);
    assert.deepStrictEqual(Dc.soll("9", profil, inSerie("l"), serien), { i: true, f: true, n: "#31 Max Mustermann" });
    for (const id of ["e", "alt"]) assert.strictEqual(Dc.soll("9", profil, inSerie(id), serien).f, false);
    assert.strictEqual(Dc.soll("9", profil, [{ typ: "serie", discordId: "8", serieId: "l" }], serien).f, false);
    assert.ok(Dc.servername(999, "X".repeat(40)).length <= 32);
  },
  "Discord: nur nötige Schritte, ohne Liga verschwindet die Nummer": () => {
    const Dc = require("../api/_lib/liga-discord");
    const arten = (l) => l.map((s) => s.art);
    assert.deepStrictEqual(arten(Dc.schritte({}, { i: true, f: false, n: "Max" })), ["interessent", "name"]);
    assert.deepStrictEqual(Dc.schritte({ i: true, n: "Max" }, { i: true, f: false, n: "Max" }), []);
    assert.deepStrictEqual(arten(Dc.schritte({ i: true, n: "Max" }, { i: true, f: true, n: "#31 Max" })), ["fahrer", "name"]);
    assert.deepStrictEqual(Dc.schritte({ i: true, f: true, n: "#31 Max" }, { i: true, f: true, n: "#31 Max" }), []);
    assert.deepStrictEqual(arten(Dc.schritte({ i: true, f: true, n: "#31 Max" }, { i: true, f: true, n: "#7 Max" })), ["name"]);
    const raus = Dc.schritte({ i: true, f: true, n: "#31 Max" }, { i: true, f: false, n: "Max" });
    assert.deepStrictEqual(raus.map((s) => [s.art, s.weg, s.wert]), [["fahrer", true, undefined], ["name", undefined, "Max"]]);
    assert.deepStrictEqual(Dc.schritte({ i: true, f: false, n: "Max" }, { i: false, f: false, n: "" }), []);
  },
  "Discord: Abgleich ruft die richtigen Adressen und speichert nur Erfolge": async () => {
    const Dc = require("../api/_lib/liga-discord");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { DISCORD_BOT_TOKEN: "t", DISCORD_GUILD_ID: "100", LIGA_ROLLE_INTERESSENT: "1", LIGA_ROLLE_FAHRER: "2", SUPABASE_URL: "https://speicher.example", SUPABASE_SECRET_KEY: "k" });
    const aufrufe = [];
    const gespeichert = [];
    let lehneNameAb = true;
    // Gespeichertes Profil. Das Team hat der Fahrer inzwischen geändert, der Abgleich darf es nicht zurückdrehen.
    let zeile = { inhalt: JSON.stringify({ iracingName: "Max Mustermann", custId: "1", nummer: 31, team: "Neu" }), binaer: false, geaendert: "2026-11-10T10:00:00.000Z" };
    global.fetch = async (url, init = {}) => {
      if (String(url).startsWith("https://speicher.example")) {
        if (init.method === "PATCH") { zeile = { ...zeile, ...JSON.parse(init.body) }; gespeichert.push(JSON.parse(zeile.inhalt)); return { ok: true, json: async () => [{ pfad: "x" }] }; }
        return { ok: true, json: async () => [zeile] };
      }
      aufrufe.push(`${init.method} ${url}${init.body ? ` ${init.body}` : ""}`);
      return { ok: !(lehneNameAb && init.method === "PATCH"), status: 403 };
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      const profil = { iracingName: "Max Mustermann", custId: "1", nummer: 31 };
      const alle = [{ typ: "serie", discordId: "9", serieId: "l" }];
      const serien = [{ id: "l", typ: "liga", status: "laeuft" }];
      const erst = await Dc.abgleichen("9", profil, alle, serien);
      assert.deepStrictEqual(aufrufe, [
        "PUT https://discord.com/api/v10/guilds/100/members/9/roles/1",
        "PUT https://discord.com/api/v10/guilds/100/members/9/roles/2",
        'PATCH https://discord.com/api/v10/guilds/100/members/9 {"nick":"#31 Max Mustermann"}',
      ]);
      assert.deepStrictEqual(erst.discord, { i: true, f: true });
      assert.deepStrictEqual(gespeichert[0].discord, { i: true, f: true });
      assert.strictEqual(gespeichert[0].team, "Neu", "Eine Änderung während des Abgleichs bleibt erhalten");
      aufrufe.length = 0;
      lehneNameAb = false;
      const zweit = await Dc.abgleichen("9", erst, alle, serien);
      assert.deepStrictEqual(aufrufe.map((a) => a.split(" ")[0]), ["PATCH"]);
      assert.strictEqual(zweit.discord.n, "#31 Max Mustermann");
      aufrufe.length = 0;
      await Dc.abgleichen("9", zweit, alle, serien);
      assert.deepStrictEqual(aufrufe, []);
    } finally {
      console.warn = warn;
      global.fetch = alt.fetch;
      for (const k of ["DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "LIGA_ROLLE_INTERESSENT", "LIGA_ROLLE_FAHRER", "SUPABASE_URL", "SUPABASE_SECRET_KEY"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Discord: Wer den Server verlassen hat und zurückkommt, bekommt Rolle und Namen wieder": async () => {
    const Dc = require("../api/_lib/liga-discord");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { DISCORD_BOT_TOKEN: "t", DISCORD_GUILD_ID: "100", LIGA_ROLLE_INTERESSENT: "1", LIGA_ROLLE_FAHRER: "2", SUPABASE_URL: "https://speicher.example", SUPABASE_SECRET_KEY: "k" });
    const aufrufe = [];
    let seit = "2026-11-14T10:00:00.000000+00:00";
    let nick = "";
    let mitglied = true;
    let zeile = { inhalt: JSON.stringify({ iracingName: "Max Mustermann", custId: "1", nummer: 31 }), binaer: false, geaendert: "2026-11-10T10:00:00.000Z" };
    global.fetch = async (url, init = {}) => {
      if (String(url).startsWith("https://speicher.example")) {
        if (init.method === "PATCH") { zeile = { ...zeile, ...JSON.parse(init.body) }; return { ok: true, json: async () => [{ pfad: "x" }] }; }
        return { ok: true, json: async () => [zeile] };
      }
      aufrufe.push(`${init.method || "GET"} ${url}${init.body ? ` ${init.body}` : ""}`);
      if (!init.method) return mitglied ? { ok: true, status: 200, json: async () => ({ joined_at: seit, nick, roles: ["1"] }) } : { ok: false, status: 404 };
      return { ok: true, status: 204 };
    };
    const NAME = 'PATCH https://discord.com/api/v10/guilds/100/members/77 {"nick":"Max Mustermann"}';
    try {
      const alt = { iracingName: "Max Mustermann", custId: "1", nummer: 31, discord: { i: true, f: false, n: "Max Mustermann" } };
      // Nicht auf dem Server: nur die Prüfung, nichts wird gesetzt
      mitglied = false;
      assert.strictEqual(await Dc.abgleichen("77", alt, [], [], { sofort: true }), alt);
      assert.deepStrictEqual(aufrufe, ["GET https://discord.com/api/v10/guilds/100/members/77"]);
      // Älteres Profil ohne Datum, der Name passt: nur das Beitrittsdatum wird gemerkt
      aufrufe.length = 0;
      mitglied = true;
      nick = "Max Mustermann";
      const gemerkt = await Dc.abgleichen("77", alt, [], [], { sofort: true });
      assert.deepStrictEqual(aufrufe.length, 1);
      assert.deepStrictEqual(gemerkt.discord, { i: true, f: false, n: "Max Mustermann", seit });
      // Gleiches Datum: nichts zu tun, auch ein eigener Spitzname bleibt unangetastet
      aufrufe.length = 0;
      nick = "Maxi";
      assert.strictEqual(await Dc.abgleichen("77", gemerkt, [], [], { sofort: true }), gemerkt);
      assert.deepStrictEqual(aufrufe.length, 1);
      // Server verlassen und wieder beigetreten (das Onboarding hat die Rolle schon vergeben): neues Datum, alles neu gesetzt
      aufrufe.length = 0;
      seit = "2026-11-15T18:00:00.000000+00:00";
      nick = "";
      const danach = await Dc.abgleichen("77", gemerkt, [], [], { sofort: true });
      assert.deepStrictEqual(aufrufe.slice(1), ["PUT https://discord.com/api/v10/guilds/100/members/77/roles/1", NAME]);
      assert.deepStrictEqual(danach.discord, { seit, i: true, n: "Max Mustermann" });
      // Ohne "sofort" fragt der Seitenaufruf höchstens alle 10 Minuten
      aufrufe.length = 0;
      await Dc.abgleichen("77", danach, [], []);
      assert.deepStrictEqual(aufrufe, []);
    } finally {
      global.fetch = alt.fetch;
      for (const k of ["DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "LIGA_ROLLE_INTERESSENT", "LIGA_ROLLE_FAHRER", "SUPABASE_URL", "SUPABASE_SECRET_KEY"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Discord: Season-Rolle folgt der Season-Anmeldung": () => {
    const Dc = require("../api/_lib/liga-discord");
    const profil = { iracingName: "Max", custId: "1", nummer: 31 };
    const serien = [{ id: "gt", typ: "liga", status: "laeuft", discordRolle: "70001" }, { id: "gtp", typ: "liga", status: "laeuft", discordRolle: "70002" }, { id: "alt", typ: "liga", status: "beendet", discordRolle: "70003" }, { id: "ohne", typ: "liga", status: "laeuft" }, { id: "entwurf", typ: "liga", status: "laeuft", entwurf: true, discordRolle: "70004" }];
    const in_ = (...ids) => ids.map((serieId) => ({ typ: "serie", discordId: "9", serieId }));
    assert.deepStrictEqual(Dc.soll("9", profil, in_("gtp", "gt"), serien).r, ["70001", "70002"]);
    assert.deepStrictEqual(Dc.soll("9", profil, in_("alt"), serien).r, ["70003"], "Nach dem Saisonende bleibt die Rolle");
    assert.ok(!("r" in Dc.soll("9", profil, in_("ohne", "entwurf"), serien)));
    assert.ok(!("r" in Dc.soll("8", profil, in_("gt"), serien)), "Fremde Anmeldungen zählen nicht");
    const steht = { i: true, f: true, n: "#31 Max" };
    assert.deepStrictEqual(Dc.schritte(steht, { ...steht, r: ["70001"] }), [{ art: "saison", rolle: "70001", weg: false }]);
    assert.deepStrictEqual(Dc.schritte({ ...steht, r: ["70001", "70002"] }, { ...steht, r: ["70002"] }), [{ art: "saison", rolle: "70001", weg: true }]);
    assert.deepStrictEqual(Dc.schritte({ ...steht, r: ["70001"] }, { ...steht, r: ["70001"] }), []);
    assert.deepStrictEqual(Dc.nachSchritt({ i: true, r: ["70002"] }, { art: "saison", rolle: "70001", weg: false }), { i: true, r: ["70001", "70002"] });
    assert.deepStrictEqual(Dc.nachSchritt({ i: true, r: ["70002"] }, { art: "saison", rolle: "70002", weg: true }), { i: true });
  },
  "Discord: Season-Rolle kann nur eine Rolle ohne Zugriff sein": () => {
    const Dc = require("../api/_lib/liga-discord");
    const r = (id, o = {}) => ({ id, name: `R${id}`, position: 3, permissions: "1024", ...o });
    const rollen = [r("100", { name: "@everyone" }), r("1"), r("2", { permissions: "8" }), r("3", { managed: true }), r("4", { hoist: true }), r("5", { position: 20 }), r("6"), r("7"), r("8", { permissions: "0" })];
    const kanaele = [{ permission_overwrites: [{ id: "6", allow: "1024" }, { id: "8", allow: "0" }] }, {}];
    assert.deepStrictEqual(Dc.harmloseRollen(rollen, kanaele, { server: "100", botPosition: 10, gesperrt: ["7"] }).map((x) => x.id), ["1", "8"]);
  },
  "Discord: Season-Rolle anlegen, prüfen und in der Season speichern": async () => {
    const Dc = require("../api/_lib/liga-discord");
    const alt = { fetch: global.fetch, env: { ...process.env } };
    Object.assign(process.env, { DISCORD_BOT_TOKEN: "t", DISCORD_GUILD_ID: "100", LIGA_ROLLE_INTERESSENT: "1", LIGA_ROLLE_FAHRER: "2", LIGA_ADMIN_ROLE_IDS: "3" });
    const angelegt = [];
    let kaputt = false;
    global.fetch = async (url, init = {}) => {
      const pfad = String(url).replace("https://discord.com/api/v10", "");
      if (kaputt) return { ok: false, status: 500 };
      if (init.method === "POST") { angelegt.push([pfad, JSON.parse(init.body)]); return { ok: true, json: async () => ({ id: "70009" }) }; }
      if (pfad.endsWith("/roles")) return { ok: true, json: async () => [{ id: "100", name: "@everyone", position: 0, permissions: "1024" }, { id: "3", name: "Leitung", position: 2, permissions: "0" }, { id: "70001", name: "GT S1", position: 1, permissions: "0" }, { id: "50", name: "Bot", position: 9, permissions: "8", managed: true }] };
      if (pfad.endsWith("/channels")) return { ok: true, json: async () => [] };
      if (pfad === "/users/@me") return { ok: true, json: async () => ({ id: "77" }) };
      return { ok: true, json: async () => ({ roles: ["50"] }) };
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.deepStrictEqual((await Dc.saisonRollen()).rollen, [{ id: "70001", name: "GT S1" }]);
      assert.strictEqual(await Dc.rolleAnlegen(" @GTP  S1 "), "70009");
      assert.deepStrictEqual(angelegt, [["/guilds/100/roles", { name: "GTP S1", permissions: "0", color: 0, hoist: false, mentionable: false }]]);
      await assert.rejects(() => Dc.rolleAnlegen("gt s1"), /gibt es schon/);
      await assert.rejects(() => Dc.rolleAnlegen(""), /Namen/);
      await Dc.rollePruefen("70001");
      await assert.rejects(() => Dc.rollePruefen("3"), /Season-Rolle/);
      kaputt = true;
      assert.deepStrictEqual(await Dc.saisonRollen(), { fehler: true });
      await assert.rejects(() => Dc.rolleAnlegen("Neu S1"), /antwortet gerade nicht/);
      assert.strictEqual(angelegt.length, 1);
    } finally {
      console.warn = warn;
      global.fetch = alt.fetch;
      for (const k of ["DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "LIGA_ROLLE_INTERESSENT", "LIGA_ROLLE_FAHRER", "LIGA_ADMIN_ROLE_IDS"]) { if (alt.env[k] === undefined) delete process.env[k]; else process.env[k] = alt.env[k]; }
    }
  },
  "Profil: Bild wird nur bei eigenem Eintrag und neuer Version nachgezogen": () => {
    assert.strictEqual(P.bildVeraltet({ o: "ich", b: "" }, "ich", "abcd1234"), true);
    assert.strictEqual(P.bildVeraltet({ o: "ich", b: "alt" }, "ich", "abcd1234"), true);
    assert.strictEqual(P.bildVeraltet({ o: "ich", b: "abcd1234" }, "ich", "abcd1234"), false);
    assert.strictEqual(P.bildVeraltet({ o: "fremd", b: "" }, "ich", "abcd1234"), false);
    assert.strictEqual(P.bildVeraltet(undefined, "ich", "abcd1234"), false);
    assert.strictEqual(P.bildVeraltet({ o: "ich", b: "" }, "ich", ""), false);
  },
  "Profil: Discord-Bild nur mit gültigen Werten": () => {
    assert.strictEqual(P.avatarUrl("123456789012", "0123456789abcdef0123456789abcdef"), "https://cdn.discordapp.com/avatars/123456789012/0123456789abcdef0123456789abcdef.webp?size=256");
    assert.strictEqual(P.avatarUrl("1/../x", "0123456789abcdef0123456789abcdef"), null);
    assert.strictEqual(P.avatarUrl("123456789012", "../boese"), null);
  },
  "Akte: Bilanz und Verlauf über alle Serien, neuestes Rennen zuerst": () => {
    const a = P.fahrerAkte(akteSerien, akteDaten(), "aaaaaaaaaaaaaaaa");
    assert.deepStrictEqual(a.bilanz, { starts: 3, siege: 1, podien: 2, poles: 1, schnellste: 1, ausfaelle: 1 });
    assert.deepStrictEqual(a.verlauf.map((r) => r.strecke), ["Nordschleife", "Imola", "Spa"]);
    assert.strictEqual(a.karten.length, 2);
    assert.strictEqual(a.verlauf[0].platz, null);
  },
  "Akte: unbekannte Kennung ergibt nichts, fremde Fahrer zählen nicht": () => {
    assert.strictEqual(P.fahrerAkte(akteSerien, akteDaten(), "cccccccccccccccc"), null);
    assert.strictEqual(P.fahrerAkte(akteSerien, akteDaten(), "bbbbbbbbbbbbbbbb").bilanz.starts, 1);
  },
  "Eigene Karten: Treffer unabhängig von Groß- und Kleinschreibung, ohne iRating": () => {
    const [k, ...rest] = A.eigeneKarten([{ id: "gt3", name: "GT3" }, { id: "leer", name: "Leer" }], kartenTabelle(), " lena beispiel ");
    assert.strictEqual(rest.length, 0);
    assert.deepStrictEqual([k.serie, k.klasseId, k.pos, k.punkte, k.karte.rating], ["gt3", "pro", 1, 50, 90]);
    assert.strictEqual(k.irating, undefined);
  },
  "Eigene Karten: kein Treffer ohne Namen, ohne Karte oder bei fremdem Namen": () => {
    const serien = [{ id: "gt3", name: "GT3" }];
    assert.deepStrictEqual(A.eigeneKarten(serien, kartenTabelle(), ""), []);
    assert.deepStrictEqual(A.eigeneKarten(serien, kartenTabelle(), "Tom Muster"), []);
    assert.deepStrictEqual(A.eigeneKarten(serien, kartenTabelle(), "Niemand"), []);
  },
  "Datum: rechnet über Monats- und Jahresgrenzen": () => {
    assert.strictEqual(D.datumPlus("2026-12-28", 7), "2027-01-04");
    assert.strictEqual(D.datumPlus("2026-03-01", -1), "2026-02-28");
    assert.throws(() => D.datumPlus("kaputt", 1), /Datum/);
  },
  "Ergebnis fehlt: nur gefahrene Rennen ohne passendes Ergebnis": () => {
    const R1 = { id: "a", titel: "A", serie: "s", datum: "2026-10-01", startzeit: "20:00", renndauer: "60 min" };
    const jetzt = Date.UTC(2026, 9, 1, 18, 30); // 20:30 deutscher Zeit, das Rennen läuft bis 21:00
    assert.deepStrictEqual(D.rennenOhneErgebnis([R1], new Map(), jetzt).length, 0, "läuft noch");
    const spaeter = jetzt + 3600e3 * 2;
    assert.deepStrictEqual(D.rennenOhneErgebnis([R1], new Map(), spaeter).map((r) => r.id), ["a"]);
    assert.strictEqual(D.rennenOhneErgebnis([{ ...R1, status: "abgesagt" }], new Map(), spaeter).length, 0);
    assert.strictEqual(D.rennenOhneErgebnis([R1], new Map([["s", [{ start: "2026-10-01T17:30:00Z" }]]]), spaeter).length, 0, "Ergebnis passt");
    assert.strictEqual(D.rennenOhneErgebnis([R1], new Map([["s", [{ start: "2026-10-08T18:00:00Z" }]]]), spaeter).length, 1, "anderes Rennen");
  },
  "Akte: Fälle, Strafen und Summen gehören nur zu diesem Fahrer": () => {
    const rep = (id, von, gegen, urteil) => ({ id, rennenTitel: "R", serieName: "S", erstellt: "2026-10-01", status: urteil ? "entschieden" : "offen", von, gegen, urteil });
    const ich = { name: "Ich", cust: "1", discordId: "d1" };
    const du = { name: "Du", cust: "2", discordId: "d2" };
    const reports = [rep("a", du, ich, { art: "verwarnung" }), rep("b", ich, du, null), rep("c", du, { name: "X", cust: "3", discordId: "d3" }, null)];
    const privat = [{ serieName: "S", privat: { strafen: [{ cust: "1", punkte: 5, grund: "x" }, { cust: "2", punkte: 9 }], zeitstrafen: [{ cust: "1", sekunden: 10, reportId: "a" }], disqualifikationen: [{ cust: "1" }] } }];
    const a = R.fahrerAkte(reports, privat, { cust: "1", discordId: "d1" });
    assert.deepStrictEqual(a.faelle.map((f) => [f.id, f.rolle]), [["a", "gemeldet"], ["b", "melder"]]);
    assert.deepStrictEqual(a.summen, { gemeldet: 1, selbstGemeldet: 1, verwarnungen: 1, strafpunkte: 5, zeitstrafen: 1, disqualifikationen: 1 });
    assert.strictEqual(a.strafen.length, 3);
    assert.strictEqual(R.fahrerAkte(reports, privat, { cust: "", discordId: "" }).faelle.length, 0);
  },
  "Fahrer-Protokoll: Nur echte Änderungen, mit altem und neuem Wert": () => {
    const V = require("../api/_lib/liga-verlauf");
    const kat = { serien: [{ id: "s", name: "Pre-Test" }], rennen: [{ id: "r", titel: "Spa", serie: "s" }] };
    const alle = [{ typ: "serie", serieId: "s", discordId: "5" }];
    const text = (b, vor, nach) => { const e = V.eintragFuer(b, "5", { alle, ...vor }, { alle, kat, ...nach }); return e && e.text; };
    const p = { iracingName: "Max", custId: "1", irating: 2000, nummer: 21, zeigeBild: true };
    assert.strictEqual(text({ aktion: "serie-abmelden", serie: "s" }, {}, { alle: [] }), "Von der Season abgemeldet: Pre-Test");
    assert.strictEqual(text({ aktion: "serie-abmelden", serie: "s" }, { alle: [] }, { alle: [] }), null, "Wer nicht drin war, hat sich nicht abgemeldet");
    assert.strictEqual(text({ aktion: "abmelden", rennen: "r" }, {}, { alle: [] }), "Vom Rennen abgemeldet: Spa (Pre-Test)");
    assert.strictEqual(text({ aktion: "anmelden", rennen: "r" }), null, "Schon angemeldet: kein Eintrag");
    assert.strictEqual(text({ aktion: "serie-anmelden", serie: "s", fahrzeugklasse: "GT3" }, {}, { alle: [] }), "Für die Season angemeldet: Pre-Test · GT3");
    assert.strictEqual(text({ aktion: "profil" }, { profil: null }, { profil: p }), "Neu registriert: #21, iRating 2000, iRacing-ID 1");
    assert.strictEqual(text({ aktion: "profil" }, { profil: p }, { profil: { ...p } }), null);
    assert.strictEqual(text({ aktion: "profil" }, { profil: p }, { profil: { ...p, irating: 2100, land: "DE" }, ergebnis: { wunsch: 31 } }), "Profil geändert: iRating 2000 → 2100, Land leer → DE, Startnummer-Wechsel beantragt 21 → 31");
    assert.match(text({ aktion: "profil" }, { profil: p }, { profil: p, ergebnis: { wunsch: 31, grund: "Glückszahl" } }), /21 → 31 \(„Glückszahl“\)/);
    assert.strictEqual(text({ aktion: "fahrzeug-wechseln", serie: "s" }, {}, { ergebnis: { art: "gleich", eintrag: {} } }), null);
    assert.strictEqual(text({ aktion: "team-verlassen" }, { teams: [{ name: "Night", mitglieder: [{ discordId: "5" }, { discordId: "6" }] }] }), "Team verlassen: Night");
    assert.ok(!text({ aktion: "report-melden", rennen: "r", beschreibung: "geheim", gegen: "Ben" }).match(/geheim|Ben/), "Reports ohne Inhalt");
    assert.strictEqual(text({ aktion: "nummer-gelesen" }), null);
  },
  "Fahrer-Protokoll: kennt jede Aktion aus dem Fahrerbereich": () => {
    const quelle = (n) => require("fs").readFileSync(require("path").join(__dirname, "../api/_lib", n), "utf8");
    const fahrer = quelle("liga-fahrer.js");
    const aktionen = new Set([...fahrer.matchAll(/body\.aktion === "([a-z0-9-]+)"/g)].map((m) => m[1]));
    for (const name of ["COMMUNITY_AKTIONEN", "TEAM_AKTIONEN"]) [...new RegExp(`const ${name} = new Set\\(\\[(.*?)\\]`).exec(fahrer)[1].matchAll(/"([^"]+)"/g)].forEach((m) => aktionen.add(m[1]));
    const ohne = new Set(["logout", "nummer-gelesen"]); // ändert nichts
    const verlauf = quelle("liga-verlauf.js");
    const fehlt = [...aktionen].filter((a) => !ohne.has(a) && !verlauf.includes(`"${a}": `));
    assert.deepStrictEqual(fehlt, []);
  },
  "Fahrer-Protokoll: speichert, sortiert, löscht nach 90 Tagen und je Fahrer": async () => {
    const V = require("../api/_lib/liga-verlauf");
    const a = supabaseAttrappe();
    try {
      const kat = { serien: [{ id: "s", name: "Pre-Test" }], rennen: [] };
      const ab = (id, zeit) => V.merken({ id, name: `F${id}` }, { aktion: "serie-abmelden", serie: "s" }, { alle: [{ typ: "serie", serieId: "s", discordId: id }] }, { alle: [], kat }, zeit);
      const jetzt = Date.UTC(2026, 11, 18, 12);
      await ab("5", jetzt - 91 * 864e5);
      await ab("5", jetzt - 5000);
      await ab("6", jetzt - 1000);
      assert.deepStrictEqual((await V.lesen(jetzt)).map((e) => [e.id, e.wer, e.art]), [["6", "F6", "meldung"], ["5", "F5", "meldung"]]);
      assert.strictEqual(await V.aufraeumen(jetzt), 1);
      assert.strictEqual(a.zeilen.size, 2);
      assert.strictEqual(await V.fahrerLoeschen("5"), 1);
      assert.deepStrictEqual((await V.lesen(jetzt)).map((e) => e.id), ["6"]);
    } finally { a.ende(); }
  },
  "Protokoll: Eintrag kommt unversehrt aus dem Dateinamen zurück": () => {
    const Adm = require("../api/_lib/liga-admin");
    const p = Adm.protokollPfad(1794260000000, "ab12cd", { wer: "Äöü", text: "Rennen gelöscht: Spa · Runde 1" });
    const e = Adm.leseProtokoll({ pathname: p });
    assert.deepStrictEqual([e.wer, e.text, e.zeit], ["Äöü", "Rennen gelöscht: Spa · Runde 1", new Date(1794260000000).toISOString()]);
    assert.strictEqual(Adm.leseProtokoll({ pathname: "liga-protokoll/kaputt" }), null);
  },
  "Protokoll: Texte nennen Namen statt Kennungen": async () => {
    const Adm = require("../api/_lib/liga-admin");
    const kat = { serien: [{ id: "s", name: "GT3 Sprint" }], rennen: [{ id: "r", titel: "Runde 1" }], strecken: [] };
    assert.strictEqual(await Adm.protokollText({ aktion: "rennen-loeschen", id: "r" }, kat), "Rennen gelöscht: Runde 1");
    assert.strictEqual(await Adm.protokollText({ aktion: "passwort-setzen", serie: "s" }, kat), "Passwort für alle kommenden Rennen gesetzt: GT3 Sprint");
    assert.strictEqual(await Adm.protokollText({ aktion: "ergebnis-vorschau" }, kat), "");
  },
  "Discord: ohne Webhook keine Meldung, mit Webhook Ping nur der Rolle": async () => {
    const original = global.fetch;
    const aufrufe = [];
    global.fetch = async (url, o) => { aufrufe.push([url, JSON.parse(o.body)]); return { ok: true }; };
    delete process.env.LIGA_DISCORD_WEBHOOK_TEAM;
    assert.strictEqual(await R.teamMelden(R.einspruchKarte({ text: "x" })), false);
    assert.strictEqual(aufrufe.length, 0);
    process.env.LIGA_DISCORD_WEBHOOK_TEAM = "https://discord.example/hook";
    process.env.LIGA_ADMIN_ROLE_IDS = "123,456";
    assert.strictEqual(await R.teamMelden(R.reportKarte({ von: "@everyone", gegen: "B" })), true);
    delete process.env.LIGA_DISCORD_WEBHOOK_TEAM;
    delete process.env.LIGA_ADMIN_ROLE_IDS;
    global.fetch = original;
    const [url, body] = aufrufe[0];
    assert.strictEqual(url, "https://discord.example/hook");
    assert.strictEqual(body.content, "<@&123>");
    assert.strictEqual(body.embeds.length, 1);
    assert.deepStrictEqual(body.allowed_mentions, { roles: ["123"] });
  },
  "Discord-Karte: Report mit allen Feldern, Beispiel klar gekennzeichnet": () => {
    const d = { serie: "GT3", rennen: "R3", stelle: "Runde 5", von: "A", gegen: "B", beschreibung: "Text", clip: "https://x.test/1" };
    const k = R.reportKarte(d);
    assert.strictEqual(k.title, "Neuer Report");
    assert.strictEqual(k.footer, undefined);
    assert.deepStrictEqual(k.fields.map((f) => [f.name, f.value]), [["Serie", "GT3"], ["Rennen", "R3"], ["Stelle", "Runde 5"], ["Melder", "A"], ["Gemeldet", "B"], ["Clip", "https://x.test/1"]]);
    const b = R.reportKarte(d, true);
    assert.ok(b.title.startsWith("Beispiel"));
    assert.ok(b.footer.text.includes("kein echter Report"));
  },
  "Discord-Karte: hält die Grenzen von Discord ein": () => {
    const k = R.reportKarte({ von: "x".repeat(2000), beschreibung: "y".repeat(5000) });
    assert.ok(k.description.length <= 500 && k.description.endsWith("…"));
    assert.ok(k.fields.every((f) => f.value.length >= 1 && f.value.length <= 1024));
    assert.strictEqual(k.fields.find((f) => f.name === "Serie").value, "–");
    assert.ok(!k.fields.some((f) => f.name === "Clip"));
    assert.strictEqual(R.einspruchKarte({ text: "Bitte prüfen", gegen: "B" }).title, "Neuer Einspruch");
  },
  "Ohne Klassen: Formular legt genau eine offene Klasse an und ignoriert Klassen-Eingaben": () => {
    const eingabe = { name: "Offen", typ: "event", ohneKlassen: true, klassen: [{ name: "kaputt", min: "x", max: "y" }], punkte: "30, 26", rennenGesamt: 1, gewerteteRennen: 1, anmeldeschlussMinuten: 60, punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 75 };
    const s = D.pruefeSerie(eingabe);
    assert.deepStrictEqual(s.klassen, [{ id: "offen", name: "Offen", min: 0, max: null }]);
    assert.strictEqual(s.ohneKlassen, true);
    assert.strictEqual(D.pruefeSerie({ ...eingabe, ohneKlassen: false, klassen: [{ name: "Alle", min: 0, max: "" }] }).ohneKlassen, false);
  },
  "Serie: Übertragung nur als Twitch- oder YouTube-Link": () => {
    const eingabe = { name: "Offen", typ: "event", ohneKlassen: true, punkte: "30", rennenGesamt: 1, gewerteteRennen: 1, anmeldeschlussMinuten: 60, punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 75 };
    assert.strictEqual(D.pruefeSerie(eingabe).uebertragung, "");
    assert.strictEqual(D.pruefeSerie({ ...eingabe, uebertragung: " https://www.twitch.tv/darkline " }).uebertragung, "https://www.twitch.tv/darkline");
    assert.strictEqual(D.pruefeSerie({ ...eingabe, uebertragung: "https://youtu.be/abc" }).uebertragung, "https://youtu.be/abc");
    for (const link of ["http://twitch.tv/a", "https://twitch.tv.boese.de/a", "javascript:alert(1)", "nur text"]) assert.throws(() => D.pruefeSerie({ ...eingabe, uebertragung: link }), /Übertragung/);
  },
  "Ohne Klassen: Fahrerbereich nennt keine iRating-Klasse": () => {
    const { klasseFuer } = require("../assets/liga-wertung.js");
    const [s] = A.baueSerien([{ id: "e", name: "E", kategorie: "Formula", ohneKlassen: true, klassen: [{ id: "offen", name: "Offen", min: 0, max: null }] }], [], { discordId: "2", profil: { irating: 2000 }, klasseFuer });
    assert.deepStrictEqual([s.klasse, s.einstufungDurchRennleitung], ["", false]);
  },
  "Gast: nicht in der Season gemeldet ist Gast, Season-Fahrer nicht": () => {
    const f = (c) => ({ cust: c, name: `F${c}`, gesamt: 1 });
    const { ergebnis } = D.abgleichen({ fahrer: [f("1"), f("2"), f("3")] }, new Map([["1", "A"], ["2", "B"]]), ["3"], new Set(["1"]));
    assert.deepStrictEqual(ergebnis.fahrer.map((x) => !!x.gast), [false, true, true]);
  },
  "Gast: bei Events gibt es keine Gäste": () => {
    const { ergebnis } = D.abgleichen({ fahrer: [{ cust: "1", name: "A", gesamt: 1 }] }, new Map([["1", "A"]]), [], null);
    assert.strictEqual(ergebnis.fahrer[0].gast, undefined);
    const serien = { gt3: { name: "E", typ: "event" } };
    assert.strictEqual(A.baueRennen([SERIENRENNEN], [eintrag("s1r", "5", 100)], { ...OPT, serien })[0].starter[0].gast, false);
  },
  "Gast: Einzelmeldung ist in der Starterliste Gast, ein Season-Rückkehrer nicht": () => {
    const serien = { gt3: { name: "S", typ: "liga" } };
    const liste = [mitglied("gt3", "1", 100), A.leseEintrag({ pathname: A.abmeldungPfad("s1r", "1"), uploadedAt: iso(200) }), eintrag("s1r", "1", 300, "M1"), eintrag("s1r", "5", 250)];
    const r = A.baueRennen([SERIENRENNEN], liste, { ...OPT, serien })[0];
    assert.deepStrictEqual(r.starter.map((f) => [f.name, f.gast]), [["F5", true], ["M1", false]]);
  },
  "Rückkehrer: reiht sich hinter alle bereits Gemeldeten ein": () => {
    const serien = { gt3: { name: "S", typ: "liga" } };
    const voll = { ...SERIENRENNEN, plaetze: 1 };
    const zurueck = A.baueRennen([voll], [mitglied("gt3", "2", 100), mitglied("gt3", "1", 200), A.leseEintrag({ pathname: A.abmeldungPfad("s1r", "2"), uploadedAt: iso(300) }), eintrag("s1r", "2", 400, "M2")], { ...OPT, discordId: "2", serien })[0];
    assert.deepStrictEqual(zurueck.starter.map((f) => f.name), ["M1"]);
    assert.deepStrictEqual(zurueck.warteliste.map((f) => f.name), ["M2"]);
    assert.strictEqual(zurueck.ich.status, "warteliste");
  },
  "Status: vor dem ersten Start bleibt die Serie in der Anmeldung": () => {
    assert.strictEqual(D.wirksamerStatus({ id: "gt3", status: "anmeldung" }, [SERIENRENNEN], START - 1), "anmeldung");
    assert.strictEqual(D.wirksamerStatus({ id: "gt3", status: "anmeldung" }, [], START), "anmeldung");
  },
  "Status: mit dem ersten Start läuft die Serie": () => {
    assert.strictEqual(D.wirksamerStatus({ id: "gt3", status: "anmeldung" }, [SERIENRENNEN], START), "laeuft");
  },
  "Status: abgesagte Rennen und Rennen anderer Serien zählen nicht": () => {
    assert.strictEqual(D.wirksamerStatus({ id: "gt3", status: "anmeldung" }, [{ ...SERIENRENNEN, status: "abgesagt" }], START + 1), "anmeldung");
    assert.strictEqual(D.wirksamerStatus({ id: "andere", status: "anmeldung" }, [SERIENRENNEN], START + 1), "anmeldung");
  },
  "Fahrzeugliste: höchstens 17 je Rennen, neue Fahrzeuge warten": async () => {
    const F = require("../api/_lib/liga-fahrzeuge");
    const gt3 = (n) => Array.from({ length: n }, (_, i) => `Auto ${String(i + 10)} GT3`);
    const basis = { modelleKlassen: ["GT3"], modelleZusatz: [], modelleAusschluss: [] };
    // Erste Berechnung: die ganze Klasse, mit Warnung
    const erst = await F.automatisch(basis, gt3(23), true);
    assert.strictEqual(erst.modelle.length, 23);
    assert.match(F.grenzHinweis(erst), /23 Fahrzeuge.*Bitte 6 sperren/);
    // Was schon erlaubt ist, wird nie still entfernt, Neues wartet
    const mehr = await F.automatisch(erst, gt3(24), true);
    assert.deepStrictEqual([mehr.modelle.length, mehr.modelleWartend, mehr.modelleStand], [23, ["Auto 33 GT3"], erst.modelleStand]);
    assert.strictEqual(await F.automatisch(mehr, gt3(24), true), mehr, "Ohne Änderung wird nicht gespeichert");
    // Auffüllen bis zur Grenze
    const s16 = await F.automatisch(basis, gt3(16), true);
    const voll = await F.automatisch(s16, gt3(18), true);
    assert.deepStrictEqual([voll.modelle.length, voll.modelleWartend, F.grenzHinweis(voll)], [17, ["Auto 27 GT3"], ""]);
    // Wird ein Fahrzeug gesperrt, rückt das wartende nach
    const nach = await F.automatisch({ ...voll, modelleAusschluss: ["Auto 10 GT3"] }, gt3(18), true);
    assert.deepStrictEqual([nach.modelle.length, nach.modelle.includes("Auto 27 GT3"), nach.modelleWartend], [17, true, undefined]);
    // Von Hand eingetragene zählen mit und gelten immer
    const hand = await F.automatisch({ ...s16, modelleZusatz: ["Mazda MX-5"] }, gt3(17), true);
    assert.deepStrictEqual([hand.modelle.length, hand.modelle.includes("Mazda MX-5"), hand.modelleWartend], [17, true, ["Auto 26 GT3"]]);
  },
  "Fahrzeugliste: Auswahl aus den Kacheln geht wartenden Fahrzeugen vor": async () => {
    const F = require("../api/_lib/liga-fahrzeuge");
    const namen = Array.from({ length: 19 }, (_, i) => `Auto ${i + 10} GT3`);
    // 10 bis 26 waren erlaubt, 27 wartet. Im Cockpit: 10 aus, 28 an. Das wartende 27 darf 28 nicht verdrängen.
    const wahl = [...namen.slice(1, 17), "Auto 28 GT3"];
    const neu = await F.automatisch({ modelleKlassen: ["GT3"], modelleZusatz: [], modelleAusschluss: ["Auto 10 GT3"], modelle: wahl, modelleWartend: ["Auto 27 GT3"], modelleStand: "wahl" }, namen, true);
    assert.deepStrictEqual([neu.modelle, neu.modelleWartend], [wahl, ["Auto 27 GT3"]]);
    const K = require("../api/_lib/fahrzeugklassen");
    assert.deepStrictEqual(K.passende(["GT3"], ["Ferrari 488 GT3 Evo 2020", "Lamborghini Huracán GT3 EVO", "Ferrari 296 GT3"]), ["Ferrari 296 GT3"]);
  },
  "Status: Beendet wird nie automatisch verändert": () => {
    assert.strictEqual(D.wirksamerStatus({ id: "gt3", status: "beendet" }, [SERIENRENNEN], START + 1), "beendet");
    assert.strictEqual(D.wirksamerStatus({ id: "gt3", status: "laeuft" }, [], 0), "laeuft");
  },
  "Strecke: gültige Angaben werden vereinheitlicht": () => {
    assert.deepStrictEqual(D.pruefeStrecke({ name: " Spa ", variante: "GP", land: "BE", laengeKm: "7,004", kurven: "20", notiz: "", hinweise: " **Track Limits** " }), { name: "Spa", variante: "GP", land: "BE", laengeKm: 7.004, kurven: 20, notiz: "", hinweise: "**Track Limits**" });
    assert.deepStrictEqual(D.pruefeStrecke({ name: "Monza" }), { name: "Monza", variante: "", land: "", laengeKm: null, kurven: null, notiz: "", hinweise: "" });
  },
  "Strecke: ungültige Angaben werden abgelehnt": () => {
    assert.throws(() => D.pruefeStrecke({ name: "x" }), /Namen/);
    assert.throws(() => D.pruefeStrecke({ name: "Spa", land: "XX" }), /Land/);
    assert.throws(() => D.pruefeStrecke({ name: "Spa", laengeKm: "viel" }), /Kilometern/);
    assert.throws(() => D.pruefeStrecke({ name: "Spa", laengeKm: "0" }), /Kilometern/);
    assert.throws(() => D.pruefeStrecke({ name: "Spa", kurven: "0" }), /Kurven/);
  },
  "Rennen: Streckenkarte und gültige Strecken-Kennung werden übernommen": () => {
    const basis = { titel: "Runde 1", serie: "gt3", datum: "2026-12-10", startzeit: "20:00", plaetze: 30 };
    assert.strictEqual(D.pruefeRennen({ ...basis, streckeId: "spa-gp" }, ["gt3"]).streckeId, "spa-gp");
    assert.strictEqual(D.pruefeRennen({ ...basis, streckeId: "../boese" }, ["gt3"]).streckeId, "");
    const r = A.baueRennen([{ ...SERIENRENNEN, streckenBild: { k: "strecke-spa", v: 5 } }], [], OPT)[0];
    assert.deepStrictEqual(r.streckenBild, { k: "strecke-spa", v: 5 });
    assert.strictEqual(A.baueRennen([SERIENRENNEN], [], OPT)[0].streckenBild, null);
  },
  "Anmeldung: in einer beendeten Serie ist kein Rennen mehr offen": () => {
    const r = A.baueRennen([SERIENRENNEN], [], { ...OPT, serien: { gt3: { name: "GT3", status: "beendet" } } })[0];
    assert.strictEqual(r.offen, false);
  },
  "Anmeldung: läuft die Serie, bleibt das Rennen offen": () => {
    for (const status of ["anmeldung", "laeuft"]) assert.strictEqual(A.baueRennen([SERIENRENNEN], [], { ...OPT, serien: { gt3: { name: "GT3", status } } })[0].offen, true);
  },
  "Anmeldung: ist nur die Anmeldung der Serie zu, bleibt die Abmeldung möglich": () => {
    const r = A.baueRennen([SERIENRENNEN], [], { ...OPT, serien: { gt3: { name: "GT3", status: "laeuft", anmeldungOffen: false } } })[0];
    assert.deepStrictEqual([r.offen, r.anmeldungZu], [true, true]);
    assert.strictEqual(A.baueRennen([SERIENRENNEN], [], { ...OPT, serien: { gt3: { name: "GT3", status: "laeuft" } } })[0].anmeldungZu, false);
  },
  "Teilen: Vorschau enthält Rating, Platz, Werte und Abzeichen": () => {
    const html = teilen.baueSeite(TEILEN_SERIE, TEILEN_GRUPPE, teilenFahrer());
    assert.ok(html.includes('og:title" content="Lena Beispiel · Darkline Rating 88"'));
    assert.ok(html.includes("GT3 Sprint · Pro · P2 · 77 Punkte"));
    assert.ok(html.includes("Speed 90 · Sauberkeit 80 · Racecraft 85"));
    assert.ok(!html.includes("Konstanz"));
    assert.ok(html.includes("Hattrick"));
    assert.ok(html.includes('content="#ffd966"'));
  },
  "Teilen: ohne Rating steht nur der Name im Titel": () => {
    const html = teilen.baueSeite(TEILEN_SERIE, TEILEN_GRUPPE, teilenFahrer({ rating: null }));
    assert.ok(html.includes("<title>Lena Beispiel</title>"));
  },
  "Teilen: Bild und Weiterleitung passen zur Serie": () => {
    const eigen = teilen.baueSeite({ ...TEILEN_SERIE, bildVersion: 5 }, TEILEN_GRUPPE, teilenFahrer());
    assert.ok(eigen.includes("/api/liga?r=bild&amp;k=serie-gt3&amp;v=5"));
    assert.ok(eigen.includes('url=/liga?serie=gt3#fahrer/pro/Lena%20Beispiel"'));
    // Ohne eigenes Bild das Banner zur Art der Season
    assert.ok(/img\/liga\/banner-[a-z0-9-]+\.webp/.test(teilen.baueSeite(TEILEN_SERIE, TEILEN_GRUPPE, teilenFahrer())));
  },
  "Teilen: Namen werden sicher ausgegeben": () => {
    const html = teilen.baueSeite(TEILEN_SERIE, TEILEN_GRUPPE, { ...teilenFahrer(), name: '<script>"x"' });
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("&lt;script&gt;&quot;x&quot;"));
  },
  "Dateiname enthält alle Angaben, auch Umlaute": () => {
    const e = eintrag("2026-12-spa", "123", 5000, "Jörg Müller~/", "GT3");
    assert.deepStrictEqual([e.rennenId, e.discordId, e.name, e.fahrzeugklasse, e.zeit], ["2026-12-spa", "123", "Jörg Müller~/", "GT3", 5000]);
  },
  "Fremde Dateien werden ignoriert": () => {
    assert.strictEqual(A.leseEintrag({ pathname: "liga/fahrer/1.json", uploadedAt: iso(0) }), null);
  },
  "Deutsche Zeit im Sommer und Winter": () => {
    assert.strictEqual(iso(A.berlinNachUtc("2026-07-01", "20:00")), "2026-07-01T18:00:00.000Z");
    assert.strictEqual(iso(A.berlinNachUtc("2026-12-01", "20:00")), "2026-12-01T19:00:00.000Z");
  },
  "Zeitumstellung": () => {
    assert.strictEqual(iso(A.berlinNachUtc("2026-10-25", "12:00")), "2026-10-25T11:00:00.000Z");
    assert.strictEqual(iso(A.berlinNachUtc("2026-03-29", "12:00")), "2026-03-29T10:00:00.000Z");
  },
  "Ungültige Termine ergeben null": () => {
    assert.strictEqual(A.berlinNachUtc("", "20:00"), null);
    assert.strictEqual(A.berlinNachUtc("2026-12-01", ""), null);
  },
  "Wer zuerst kommt, startet, der Rest wartet": () => {
    const r = baue([eintrag("r1", "3", 300), eintrag("r1", "1", 100), eintrag("r1", "2", 200)]);
    assert.deepStrictEqual(r.starter.map((x) => x.name), ["F1", "F2"]);
    assert.deepStrictEqual(r.warteliste.map((x) => x.name), ["F3"]);
    assert.deepStrictEqual(r.ich, { status: "starter", platz: 2, fahrzeugklasse: "", quelle: "rennen" });
  },
  "Warteliste rückt beim Abmelden nach": () => {
    const r = baue([eintrag("r1", "3", 300), eintrag("r1", "2", 200)], { discordId: "3" });
    assert.strictEqual(r.ich.status, "starter");
    assert.strictEqual(r.warteliste.length, 0);
  },
  "Gleiche Uhrzeit ergibt immer dieselbe Reihenfolge": () => {
    const a = A.ordne([eintrag("r1", "9", 100), eintrag("r1", "5", 100)], 1);
    const b = A.ordne([eintrag("r1", "5", 100), eintrag("r1", "9", 100)], 1);
    assert.strictEqual(a.starter[0].discordId, b.starter[0].discordId);
  },
  "Plätze je Klasse: volle Klasse kommt auf die Warteliste, andere Klasse nicht": () => {
    const { starter, warteliste } = A.ordne([eintrag("r1", "1", 100, "A", "GT4"), eintrag("r1", "2", 200, "B", "GT4"), eintrag("r1", "3", 300, "C", "GT3")], 0, { GT4: 1 });
    assert.deepStrictEqual(starter.map((e) => e.discordId), ["1", "3"]);
    assert.deepStrictEqual(warteliste.map((e) => e.discordId), ["2"]);
    assert.strictEqual(A.wartePlatz(warteliste, warteliste[0], { GT4: 1 }), 1);
  },
  "Season-Warteliste je Klasse und Nachrücken nach Austritt": () => {
    const m = (id, ms, fz) => A.leseEintrag({ pathname: A.mitgliedPfad("s1", id, fz, `F${id}`), uploadedAt: iso(ms) });
    // Plätze je Klasse gelten nur bei Multiclass, mit einer Klasse zählen allein die Startplätze
    const serie = { id: "s1", fahrzeugklassen: ["GT3", "GT4"], klassenPlaetze: { GT3: 2 } };
    assert.strictEqual(A.serienWarteliste({ ...serie, fahrzeugklassen: ["GT3"] }, [m("1", 100, "GT3"), m("2", 200, "GT3"), m("3", 300, "GT3")]).size, 0);
    const alle = [m("1", 100, "GT3"), m("2", 200, "GT3"), m("3", 300, "GT3"), m("4", 400, "GT3"), m("5", 150, "GT4")];
    assert.deepStrictEqual([...A.serienWarteliste(serie, alle)], [["3", 1], ["4", 2]]);
    assert.deepStrictEqual([...A.serienWarteliste(serie, alle.filter((e) => e.discordId !== "1"))], [["4", 1]]);
    assert.deepStrictEqual(A.klassenBelegung(serie, { GT3: 4, GT4: 1 }), { GT3: { plaetze: 2, belegt: 2, warteliste: 2 } });
  },
  "Startplätze der Season über alle Klassen: Reihenfolge der Anmeldung, Warteliste und Nachrücken": () => {
    const m = (id, ms, fz) => A.leseEintrag({ pathname: A.mitgliedPfad("s1", id, fz, `F${id}`), uploadedAt: iso(ms) });
    const serie = { id: "s1", fahrzeugklassen: ["GT3", "GT4"], startplaetze: 3, klassenPlaetze: {} };
    const alle = [m("1", 100, "GT3"), m("2", 200, "GT3"), m("3", 300, "GT3"), m("4", 400, "GT4"), m("5", 500, "GT3")];
    assert.deepStrictEqual([...A.serienWarteliste(serie, alle)], [["4", 1], ["5", 2]], "Die Klasse spielt keine Rolle");
    assert.deepStrictEqual([...A.serienWarteliste(serie, alle.filter((e) => e.discordId !== "1"))], [["5", 1]], "Der GT4-Fahrer rückt auf den GT3-Platz nach");
    assert.strictEqual(A.serienWarteliste({ ...serie, startplaetze: 0 }, alle).size, 0);
    assert.deepStrictEqual(A.seasonBelegung(serie, 5), { plaetze: 3, belegt: 3, warteliste: 2 });
    assert.strictEqual(A.seasonBelegung({ id: "s1" }, 5), null);
    // Je Rennen: Meldet sich ein Stammfahrer ab, startet der Erste der Warteliste
    const rennen = { ...RENNEN, serie: "s1", plaetze: 3 }, opt = { ...OPT, serien: { s1: serie }, mitIds: true };
    const vorher = A.baueRennen([rennen], alle, opt)[0];
    assert.deepStrictEqual([vorher.starter.map((f) => f.discordId), vorher.warteliste.map((f) => f.discordId)], [["1", "2", "3"], ["4", "5"]]);
    const gross = A.baueRennen([{ ...rennen, plaetze: 40 }], alle, opt)[0];
    assert.deepStrictEqual([gross.plaetze, gross.starter.length], [3, 3], "Ein größeres Rennen hebt die Season-Grenze nicht auf");
    const ab = A.leseEintrag({ pathname: A.abmeldungPfad(rennen.id, "2"), uploadedAt: iso(600) });
    assert.deepStrictEqual(A.baueRennen([rennen], [...alle, ab], opt)[0].starter.map((f) => f.discordId), ["1", "3", "4"]);
    const basis = { name: "GT", fahrzeugklassen: ["GT3", "GT4"], klassenPlaetze: { GT3: 30 }, rennenGesamt: 8, gewerteteRennen: 8, punkte: "25 18", punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 75, anmeldeschlussMinuten: 60, klassen: [{ name: "PRO", min: 2500, max: "" }, { name: "AM", min: 0, max: 2499 }] };
    const g = D.pruefeSerie({ ...basis, startplaetze: "60" });
    assert.deepStrictEqual([g.startplaetze, g.klassenPlaetze], [60, {}], "Gemeinsame Zahl ersetzt die Plätze je Klasse");
    const k = D.pruefeSerie(basis);
    assert.deepStrictEqual([k.startplaetze, k.klassenPlaetze], [0, { GT3: 30 }], "Ohne Zahl bleibt alles wie bisher");
    assert.throws(() => D.pruefeSerie({ ...basis, startplaetze: 500 }), /Startplätze der Season/);
  },
  "iRating-Grenze der Season: Sperre bei der Anmeldung, Hinweis nur beim ersten Rennen": () => {
    const basis = { name: "GT", fahrzeugklassen: ["GT3"], rennenGesamt: 8, gewerteteRennen: 8, punkte: "25 18", punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 75, anmeldeschlussMinuten: 60, klassen: [{ name: "PRO", min: 2500, max: "" }, { name: "AM", min: 0, max: 2499 }] };
    assert.strictEqual(D.pruefeSerie(basis).iratingGrenze, 0, "Ohne Angabe keine Grenze");
    assert.strictEqual(D.pruefeSerie({ ...basis, iratingGrenze: "" }).iratingGrenze, 0);
    assert.strictEqual(D.pruefeSerie({ ...basis, iratingGrenze: "5500" }).iratingGrenze, 5500);
    assert.strictEqual(D.pruefeSerie({ ...basis, kategorie: "Oval", iratingGrenze: "5500" }).iratingGrenze, 0, "Oval hat kein iRating im Profil");
    assert.throws(() => D.pruefeSerie({ ...basis, iratingGrenze: -5 }), /iRating höchstens/);
    const s = { id: "s1", name: "GT", iratingGrenze: 5500, kategorie: "Sports_Car", klassen: [] };
    assert.strictEqual(A.iratingSperre(s, { irating: 5500 }), "", "Genau an der Grenze ist erlaubt");
    assert.match(A.iratingSperre(s, { irating: 5501 }), /bis 5\.500 iRating.*5\.501/);
    assert.strictEqual(A.iratingSperre({ ...s, iratingGrenze: 0 }, { irating: 9000 }), "");
    assert.strictEqual(A.iratingSperre(s, null), "", "Ohne Profil entscheidet das Profilformular");
    const formel = { ...s, kategorie: "Formula" };
    assert.match(A.iratingSperre(formel, { irating: 1000 }), /Formula-iRating/);
    assert.strictEqual(A.iratingSperre(formel, { irating: 9000, iratingFormula: 3000 }), "", "Bei Formula zählt nur das Formula-iRating");
    const m = A.leseEintrag({ pathname: A.mitgliedPfad("s1", "1", "GT3", "F1"), uploadedAt: iso(100) });
    const fuer = (id) => A.baueSerien([s], [m], { discordId: id, profil: { irating: 6000 }, klasseFuer: () => null })[0].iratingSperre;
    assert.strictEqual(fuer("1"), "", "Wer schon dabei ist, bleibt dabei");
    assert.match(fuer("2"), /5\.500/);
    const f = (cust, irating, gast) => ({ cust, name: `F${cust}`, irating, incidents: 0, ...(gast ? { gast } : {}) });
    const erstes = { id: "a", start: "2027-01-01", fahrer: [f("1", 5400), f("2", 5600)] };
    const zweites = { id: "b", start: "2027-01-08", fahrer: [f("1", 5600), f("2", 5700), f("3", 5800), f("4", 6000, true)] };
    assert.deepStrictEqual(D.ueberGrenze(s, erstes, [], new Set(["1", "2"])).map((x) => x.cust), ["2"]);
    assert.deepStrictEqual(D.ueberGrenze(s, zweites, [erstes], new Set(["1", "2", "3"])).map((x) => x.cust), ["3"], "Aufsteiger und Gäste lösen keinen Hinweis aus");
    assert.deepStrictEqual(D.ueberGrenze({ ...s, iratingGrenze: 0 }, erstes, [], null), []);
    const p = D.pruefungNachRennen({ fahrer: [f("2", 5600)] }, [], [], D.ueberGrenze(s, erstes, [], null));
    assert.deepStrictEqual(p.iratings, [{ name: "F2", cust: "2", irating: 5600, grenze: 5500 }]);
  },
  "Doppelte Anmeldung zählt nur einmal": () => {
    assert.strictEqual(A.ordne([eintrag("r1", "1", 100), eintrag("r1", "1", 500)], 5).starter.length, 1);
  },
  "Partner: Prüfung, öffentliche Daten und Zuordnung an Serie und Rennen": () => {
    const p = D.pruefePartner({ name: "  Nordwerk  ", link: "nordwerk.de", rolle: "titel", startseite: "on", text: "Rigs" });
    assert.deepStrictEqual(p, { name: "Nordwerk", link: "https://nordwerk.de/", text: "Rigs", rolle: "titel", startseite: true, kopf: false, aktiv: true });
    assert.strictEqual(D.pruefePartner({ name: "X2", rolle: "quatsch" }).rolle, "partner");
    assert.strictEqual(p.kopf, false, "Hauptsponsor steht nicht automatisch oben im Kopf");
    assert.strictEqual(D.oeffentlichePartner([{ id: "k", ...D.pruefePartner({ name: "Kopf", kopf: true }) }])[0].kopf, true);
    assert.throws(() => D.pruefePartner({ name: "X" }), /Namen/);
    assert.throws(() => D.pruefePartner({ name: "Firma", link: "javascript:alert(1)" }), /Webadresse/);
    const oeff = D.oeffentlichePartner([{ id: "a", name: "A", link: "", text: "", rolle: "partner", startseite: true, aktiv: true, logoVersion: 5 }, { id: "b", name: "B", aktiv: false }]);
    assert.deepStrictEqual(oeff.map((x) => x.id), ["a"], "Inaktive bleiben intern");
    assert.deepStrictEqual(oeff[0].logo, { k: "partner-a", v: 5 });
    const basis = { name: "GT3", rennenGesamt: 8, gewerteteRennen: 8, punkte: "25 18", punkteDanach: 0, bonusPole: 0, bonusSchnellsteRunde: 0, mindestRundenProzent: 75, anmeldeschlussMinuten: 60, klassen: [{ name: "Pro", min: 2000, max: "" }, { name: "Pro-Am", min: 0, max: 1999 }] };
    const serie = D.pruefeSerie({ ...basis, partnerTitel: "nordwerk", partnerKlassen: { Pro: "apex", "Pro-Am": "velo", Gibtsnicht: "x", Am: "<b>" } });
    assert.strictEqual(serie.partnerTitel, "nordwerk");
    assert.deepStrictEqual(serie.partnerKlassen, { pro: "apex", "pro-am": "velo" }, "Nach Klassenname oder Kennung, nur bestehende Klassen");
    assert.deepStrictEqual(D.pruefeSerie({ ...serie, partnerTitel: "../x" }).partnerKlassen, { pro: "apex", "pro-am": "velo" }, "Gespeicherte Kennungen bleiben beim erneuten Prüfen");
    assert.strictEqual(D.pruefeSerie({ ...basis, partnerTitel: "../x" }).partnerTitel, "");
    assert.deepStrictEqual(D.pruefeSerie({ ...basis, ohneKlassen: true, partnerKlassen: { Offen: "apex" } }).partnerKlassen, {});
    assert.strictEqual(D.pruefeRennen({ ...RENNEN, serie: "gt3", partnerRennen: "kartell" }, ["gt3"]).partnerRennen, "kartell");
    assert.strictEqual(D.pruefeRennen({ ...RENNEN, serie: "gt3" }, ["gt3"]).partnerRennen, "");
  },
  "Anmeldeschluss eine Stunde vor dem Start": () => {
    assert.strictEqual(baue([], { jetzt: START - 3600e3 - 1 }).offen, true);
    assert.strictEqual(baue([], { jetzt: START - 3600e3 }).offen, false);
  },
  "Abgesagte Rennen sind geschlossen": () => {
    const r = A.baueRennen([{ ...RENNEN, status: "abgesagt" }], [], OPT)[0];
    assert.strictEqual(r.offen, false);
    assert.strictEqual(r.status, "abgesagt");
  },
  "Passwort nur mit Startplatz": () => {
    const e = [eintrag("r1", "1", 100), eintrag("r1", "2", 200), eintrag("r1", "3", 300)];
    const mitPasswort = (id, jetzt = START - 30 * 6e4) => A.baueRennen([{ ...RENNEN, passwort: "x" }], e, { ...OPT, jetzt, discordId: id })[0];
    assert.strictEqual(mitPasswort("1").passwort, "x");
    assert.strictEqual(mitPasswort("3").passwort, "");
    assert.strictEqual(mitPasswort("99").passwort, "");
    // Erst ab 1 Stunde vor dem Start, vorher nur der Zeitpunkt (und den nur für Starter)
    assert.deepStrictEqual([mitPasswort("1", START - 61 * 6e4).passwort, mitPasswort("1", START - 61 * 6e4).passwortAb], ["", new Date(START - 36e5).toISOString()]);
    assert.strictEqual(mitPasswort("1", START - 60 * 6e4).passwort, "x", "Genau eine Stunde vorher sichtbar");
    assert.strictEqual(mitPasswort("3", START - 864e5).passwortAb, "", "Warteliste erfährt nichts");
  },
  "Andere Fahrer sehen keine IDs": () => {
    assert.ok(!JSON.stringify(baue([eintrag("r1", "777888999", 100, "Anna")], { discordId: "1" })).includes("777888999"));
  },
  "Vergangene Rennen verschwinden": () => {
    assert.strictEqual(A.baueRennen([RENNEN], [], { ...OPT, jetzt: START + 3 * 3600e3 + 1 }).length, 0);
  },
  "Profil wird geprüft": () => {
    assert.deepStrictEqual(A.pruefeProfil({ iracingName: " Max Muster ", custId: "123456", irating: "1850" }), { iracingName: "Max Muster", custId: "123456", irating: 1850, iratingFormula: null });
    assert.strictEqual(A.pruefeProfil({ iracingName: "Max", custId: "12", irating: "1850", iratingFormula: "2200" }).iratingFormula, 2200);
    assert.throws(() => A.pruefeProfil({ iracingName: "Max", custId: "12", irating: "1850", iratingFormula: "viel" }), /Formula-iRating/);
    assert.throws(() => A.pruefeProfil({ iracingName: "M", custId: "1", irating: "1" }), /Namen/);
    assert.throws(() => A.pruefeProfil({ iracingName: "Max", custId: "12a", irating: "1" }), /iRacing-ID/);
    assert.throws(() => A.pruefeProfil({ iracingName: "Max", custId: "12", irating: "viel" }), /iRating/);
  },
  "Renndauer wird erkannt": () => {
    assert.deepStrictEqual(["60 min", "6h", "2:40h", "1h30", ""].map(A.dauerMinuten), [60, 360, 160, 90, 120]);
  },
  "Serienfahrer stehen automatisch auf der Liste und gehen vor": () => {
    const r = A.baueRennen([SERIENRENNEN], [eintrag("s1r", "1", 100), mitglied("gt3", "2", 500)], { ...OPT, discordId: "2" })[0];
    assert.deepStrictEqual(r.starter.map((x) => x.name), ["M2", "F1"]);
    assert.strictEqual(r.ich.quelle, "serie");
  },
  "Serienfahrer kann ein einzelnes Rennen auslassen": () => {
    const e = A.leseEintrag({ pathname: A.abmeldungPfad("s1r", "2"), uploadedAt: iso(600) });
    const r = A.baueRennen([SERIENRENNEN], [mitglied("gt3", "2", 500), e], { ...OPT, discordId: "2" })[0];
    assert.strictEqual(r.ich, null);
    assert.strictEqual(r.starter.length, 0);
  },
  "Beitritt nach dem Anmeldeschluss zählt erst fürs nächste Rennen": () => {
    const schluss = START - 3600e3;
    const r = A.baueRennen([SERIENRENNEN], [mitglied("gt3", "2", schluss + 1)], { ...OPT, jetzt: schluss - 1 })[0];
    assert.strictEqual(r.starter.length, 0);
  },
  "Die Startzeit ist der Serverstart: Training und Quali zählen bis zum Rennende mit": () => {
    const R = require("../api/_lib/liga-reports");
    const min = (training, qualifying, renndauer) => A.sessionMinuten({ training, qualifying, renndauer });
    assert.deepStrictEqual([min("30 min", "15 min", "45 min"), min("70 Min", "40", "1:05h"), min("", "Ja", "60 min"), min("19:30", "19:50", "60 min"), min("1h", "0:30h", "6h")], [90, 175, 60, 60, 450]);
    // Pre-Test: 20:00 Serverstart, 21:30 Rennende, ab 22:00 melden
    const pre = { ...RENNEN, training: "30 min", qualifying: "15 min", renndauer: "45 min" };
    const [r] = A.baueRennen([pre], [eintrag("r1", "2", 100)].map((e) => ({ ...e, rennenId: pre.id })), OPT);
    const start = new Date(r.start).getTime();
    assert.strictEqual(new Date(r.ende).getTime() - start, 90 * 6e4);
    const meins = { ...r, ich: { status: "starter", discordId: "2" } };
    const fenster = R.naechstesFenster([meins], start - 1, {});
    assert.strictEqual(new Date(fenster.ab).getTime() - start, 120 * 6e4);
    assert.strictEqual(R.meldbareRennen([meins], start + 119 * 6e4, {}).length, 0);
    assert.strictEqual(R.meldbareRennen([meins], start + 120 * 6e4, {}).length, 1);
    // Ein Rennen, das ins Ende der Session fällt, überschneidet sich
    const danach = { ...RENNEN, id: "danach", titel: "Danach", startzeit: "21:00", renndauer: "60 min" };
    assert.deepStrictEqual(A.kollisionen([pre, danach], "danach", [eintrag(pre.id, "2", 100)], OPT), [pre.titel]);
  },
  "Überschneidung wird erkannt": () => {
    const a = { ...RENNEN, id: "a", renndauer: "60 min" };
    const b = { ...RENNEN, id: "b", titel: "Parallel", startzeit: "20:30", renndauer: "60 min" };
    const c = { ...RENNEN, id: "c", titel: "Danach", startzeit: "21:00", renndauer: "60 min" };
    const e = [eintrag("a", "2", 100), eintrag("b", "2", 200), eintrag("c", "2", 300)];
    const r = A.baueRennen([a, b, c], e, OPT);
    assert.deepStrictEqual(r[0].konflikt, ["Parallel"]);
    assert.deepStrictEqual(r[2].konflikt, ["Parallel"]);
    assert.deepStrictEqual(A.kollisionen([a, b, c], "b", [eintrag("a", "2", 100)], OPT), ["Test"]);
    assert.deepStrictEqual(A.kollisionen([a, b, c], "c", [eintrag("a", "2", 100)], OPT), []);
  },
  "Serienstatus zeigt Mitgliedschaft und Klasse": () => {
    const { klasseFuer } = require("../assets/liga-wertung.js");
    const klassen = [{ id: "am", name: "Am", min: 0, max: 1499 }, { id: "pro", name: "Pro", min: 1500, max: null }];
    const serien = [{ id: "gt3", name: "GT3", klassen }, { id: "f", name: "Formel", kategorie: "Formula", klassen }, { id: "o", name: "Oval", kategorie: "Oval", klassen }];
    const [gt3, formel, oval] = A.baueSerien(serien, [mitglied("gt3", "2", 100)], { discordId: "2", profil: { irating: 2000 }, klasseFuer });
    assert.deepStrictEqual([gt3.ich, gt3.klasse, gt3.fahrer, gt3.kategorie], [true, "Pro", 1, "Sports_Car"]);
    // Formula: ohne Formula-iRating keine Klasse und ein Hinweis, mit Formula-iRating die passende Klasse
    assert.deepStrictEqual([formel.ich, formel.klasse, formel.einstufungDurchRennleitung, formel.formulaIratingFehlt], [false, "", false, true]);
    const [, formel2] = A.baueSerien(serien, [], { discordId: "2", profil: { irating: 2000, iratingFormula: 1200 }, klasseFuer });
    assert.deepStrictEqual([formel2.klasse, formel2.formulaIratingFehlt], ["Am", false]);
    // Oval und Dirt stuft weiter die Rennleitung ein
    assert.strictEqual(oval.einstufungDurchRennleitung, true);
    assert.strictEqual(A.formulaIratingNoetig({ kategorie: "Formula", ohneKlassen: true }), false, "Ohne Klassen braucht es kein Formula-iRating");
  },
  "Liga-Cookie öffnet nicht den Teambereich": () => {
    const r = res();
    S.createLigaSession(r, { id: "1", name: "A" });
    const v = wert(r);
    assert.strictEqual(S.getLigaSession(anfrage("dpm_liga", v)).id, "1");
    assert.strictEqual(S.getSession(anfrage("dpm_liga", v)), null);
    assert.strictEqual(S.getSession(anfrage("dpm_team", v)), null); // auch umbenannt nicht
  },
  "Team-Cookie gilt nicht als Liga-Anmeldung": () => {
    const r = res();
    S.createSession(r, { id: "1", name: "A" });
    const v = wert(r);
    assert.strictEqual(S.getSession(anfrage("dpm_team", v)).id, "1");
    assert.strictEqual(S.getLigaSession(anfrage("dpm_liga", v)), null);
  },
  "Admin-Cookie gilt nur im Liga-Admin": () => {
    const r = res();
    S.createLigaAdminSession(r, { id: "1", name: "A" });
    const v = wert(r);
    assert.strictEqual(S.getLigaAdminSession(anfrage("dpm_liga_admin", v)).id, "1");
    assert.strictEqual(S.getSession(anfrage("dpm_team", v)), null);
    assert.strictEqual(S.getLigaSession(anfrage("dpm_liga", v)), null);
  },
  "Fahrer- und Team-Cookie öffnen den Liga-Admin nicht": () => {
    const a = res();
    S.createLigaSession(a, { id: "1", name: "A" });
    const b = res();
    S.createSession(b, { id: "1", name: "A" });
    assert.strictEqual(S.getLigaAdminSession(anfrage("dpm_liga_admin", wert(a))), null);
    assert.strictEqual(S.getLigaAdminSession(anfrage("dpm_liga_admin", wert(b))), null);
  },
  "Serie wird geprüft und vereinheitlicht": () => {
    const eingabe = { name: "GT3 Sprint", rennenGesamt: "8", gewerteteRennen: "7", anmeldeschlussMinuten: "60", punkte: "30, 26 23", punkteDanach: "1", bonusPole: "1", bonusSchnellsteRunde: "1", mindestRundenProzent: "75", fahrzeugklassen: "GTP, GT3", klassen: [{ name: "Am", min: "0", max: "1499" }, { name: "Pro", min: "1500", max: "" }] };
    const s = D.pruefeSerie(eingabe);
    assert.deepStrictEqual(s.punkte, [30, 26, 23]);
    assert.deepStrictEqual(s.fahrzeugklassen, ["GTP", "GT3"]);
    assert.deepStrictEqual(s.klassen.map((k) => [k.id, k.max]), [["pro", null], ["am", 1499]]);
    assert.throws(() => D.pruefeSerie({ ...eingabe, klassen: [{ name: "Am", min: 0, max: 1000 }, { name: "Pro", min: 1500, max: "" }] }), /Lücke/);
    assert.throws(() => D.pruefeSerie({ ...eingabe, name: "" }), /Namen/);
  },
  "Rennen wird geprüft, das Passwort bleibt intern": () => {
    const e = { titel: "Runde 1", serie: "gt3", datum: "2026-12-10", startzeit: "20:00", plaetze: "30", passwort: "geheim", briefing: "B", server: "S" };
    const r = D.pruefeRennen(e, ["gt3"]);
    assert.strictEqual(r.plaetze, 30);
    assert.throws(() => D.pruefeRennen({ ...e, serie: "x" }, ["gt3"]), /Serie/);
    assert.throws(() => D.pruefeRennen({ ...e, startzeit: "abends" }, ["gt3"]), /Startzeit/);
    const o = D.oeffentlichesRennen(r);
    assert.deepStrictEqual([o.passwort, o.briefing, o.server, o.titel], [undefined, undefined, undefined, "Rennen 1"]);
  },
  "Termin folgt: Rennen ohne Datum ist erlaubt, ohne Anmeldung und ohne Discord-Event": () => {
    const e = { titel: "Runde 2", serie: "gt3", datum: "", startzeit: "", plaetze: "30", strecke: "Spa", terminOffen: true };
    const r = D.pruefeRennen(e, ["gt3"]);
    assert.deepStrictEqual([r.terminOffen, r.datum, r.startzeit], [true, "", ""]);
    assert.strictEqual(D.pruefeRennen({ ...e, datum: "2026-12-24" }, ["gt3"]).datum, "", "Datum wird bei „Termin folgt“ verworfen");
    assert.throws(() => D.pruefeRennen({ ...e, terminOffen: false }, ["gt3"]), /Datum/);
    assert.ok(/^termin-folgt-rennen-2-/.test(D.neueRennenId(r)));
    const stand = A.baueRennen([{ id: "x", ...r }], [], { jetzt: Date.now(), schlussMinuten: 60, discordId: "1", serien: { gt3: { id: "gt3" } } });
    assert.strictEqual(stand.length, 0);
  },
  "Streckenhinweise hängen am passenden Rennen": () => {
    const strecken = [
      { id: "spa-gp", name: "Circuit de Spa-Francorchamps", variante: "Grand Prix", hinweise: "Track Limits Eau Rouge" },
      { id: "nring-gp", name: "Nürburgring", variante: "Grand Prix", hinweise: "GP-Hinweis" },
      { id: "nring-nos", name: "Nürburgring", variante: "Nordschleife", hinweise: "NOS-Hinweis" },
      { id: "monza", name: "Autodromo Nazionale Monza", variante: "Grand Prix", hinweise: "" },
    ];
    const [mitId, freiSpa, freiNring, ohneHinweis, fremd, falscheId] = D.hinweiseAnhaengen([
      { id: "a", streckeId: "spa-gp", strecke: "egal" }, { id: "b", strecke: "Spa-Francorchamps" }, { id: "c", strecke: "Nürburgring" },
      { id: "d", streckeId: "monza", strecke: "Monza" }, { id: "e", strecke: "Suzuka" }, { id: "f", streckeId: "monza", strecke: "Spa-Francorchamps" },
    ], strecken);
    assert.deepStrictEqual(mitId.streckenHinweise, { name: "Circuit de Spa-Francorchamps · Grand Prix", text: "Track Limits Eau Rouge" });
    assert.strictEqual(freiSpa.streckenHinweise.text, "Track Limits Eau Rouge", "Frei getippter Name findet die eine passende Strecke");
    assert.strictEqual(freiNring.streckenHinweise, undefined, "Zwei Varianten passen: lieber nichts als die falschen Hinweise");
    assert.strictEqual(ohneHinweis.streckenHinweise, undefined);
    assert.strictEqual(fremd.streckenHinweise, undefined);
    assert.strictEqual(falscheId.streckenHinweise, undefined, "Mit Strecken-ID zählt nur die ID, nicht der Name");
    assert.strictEqual(D.pruefeStrecke({ name: "Spa", hinweise: "x".repeat(5000) }).hinweise.length, 4000);
  },
  "Renntag-Erinnerung zeigt Streckenhinweise": () => {
    const T = require("../api/_lib/liga-renntag");
    const basis = { titel: "Rennen 1", serieName: "GT3", strecke: "Spa", start: iso(START), plaetze: 40, starter: [] };
    const k = T.erinnerungKarte({ ...basis, streckenHinweise: { name: "Spa · GP", text: "Track Limits Eau Rouge" } });
    const f = k.fields.find((x) => x.name === "Streckenhinweise (Eventnotes) · Spa · GP");
    assert.strictEqual(f.value, "Track Limits Eau Rouge");
    const lang = T.erinnerungKarte({ ...basis, streckenHinweise: { name: "Spa", text: "a".repeat(2000) } }).fields.find((x) => x.name.startsWith("Streckenhinweise"));
    assert.ok(lang.value.length <= 1024 && lang.value.includes("weiterlesen"));
    assert.ok(!T.erinnerungKarte(basis).fields.some((x) => x.name.startsWith("Streckenhinweise")));
  },
  "Kennungen können keine Pfade verlassen": () => {
    assert.strictEqual(D.istId("../geheim"), false);
    assert.strictEqual(D.istId("gt3-sprint"), true);
    assert.throws(() => D.brauchtId("a/b"), /Ungültige/);
  },
  "Fahrer sehen keine IDs, die Rennleitung schon": () => {
    assert.strictEqual(baue([eintrag("r1", "5", 100, "Anna")], { discordId: "1" }).starter[0].discordId, undefined);
    assert.strictEqual(baue([eintrag("r1", "5", 100, "Anna")], { discordId: "", mitIds: true }).starter[0].discordId, "5");
  },
  "Import: nur gemeldete Fahrer werden übernommen": () => {
    const e = { id: "1", fahrer: [{ cust: "1", name: "A", gesamt: 1 }, { cust: "2", name: "B", gesamt: 2 }, { cust: "3", name: "C", gesamt: 3 }] };
    const r = D.abgleichen(e, new Map([["1", "A"], ["3", "C"], ["9", "Fehlt"]]));
    assert.deepStrictEqual(r.ergebnis.fahrer.map((f) => f.name), ["A", "C"]);
    assert.deepStrictEqual(r.fremde.map((f) => f.name), ["B"]);
    assert.deepStrictEqual(r.fehlend, ["Fehlt"]);
    assert.strictEqual(e.fahrer.length, 3);
  },
  "Import: Gäste werden nur auf Wunsch gewertet": () => {
    const e = { id: "1", fahrer: [{ cust: "1", name: "A", gesamt: 1 }, { cust: "2", name: "B", gesamt: 2 }] };
    const r = D.abgleichen(e, new Map([["1", "A"]]), ["2"]);
    assert.strictEqual(r.ergebnis.fahrer.length, 2);
    assert.strictEqual(r.fremde[0].gast, true);
  },
  "Import: ohne Anmeldungen bleibt niemand übrig": () => {
    assert.strictEqual(D.abgleichen({ id: "1", fahrer: [{ cust: "1", name: "A", gesamt: 1 }] }, new Map()).ergebnis.fahrer.length, 0);
  },
  "Bild: echte JPEG- und WebP-Dateien werden angenommen": () => {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
    const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(20)]);
    assert.strictEqual(D.bildTyp(D.pruefeBild(`data:image/jpeg;base64,${jpg.toString("base64")}`)), "image/jpeg");
    assert.strictEqual(D.bildTyp(D.pruefeBild(`data:image/webp;base64,${webp.toString("base64")}`)), "image/webp");
  },
  "Bild: falscher Inhalt wird abgelehnt, auch wenn das Format behauptet wird": () => {
    const html = Buffer.from("<script>alert(1)</script><svg></svg>");
    assert.throws(() => D.pruefeBild(`data:image/jpeg;base64,${html.toString("base64")}`), /kein gültiges Bild/);
    assert.throws(() => D.pruefeBild(`data:image/svg+xml;base64,${html.toString("base64")}`), /JPG, PNG oder WebP/);
    assert.throws(() => D.pruefeBild(""), /JPG, PNG oder WebP/);
  },
  "Bild: zu große Dateien werden abgelehnt": () => {
    const gross = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3 * 1024 * 1024)]);
    assert.throws(() => D.pruefeBild(`data:image/jpeg;base64,${gross.toString("base64")}`), /zu groß/);
  },
  "Report wird geprüft": () => {
    const m = { session: "rennen", zeitstempel: "12:34", stelle: "Runde 5, T3", beschreibung: "Er hat mich gedreht." };
    assert.deepStrictEqual(R.pruefeMeldung({ ...m, clip: "" }), { ...m, clip: "" }, "Clip ist freiwillig");
    assert.strictEqual(R.pruefeMeldung({ ...m, session: "qualifying", zeitstempel: "1.12.34" }).zeitstempel, "1:12:34", "Punkt statt Doppelpunkt geht auch");
    assert.throws(() => R.pruefeMeldung({ ...m, session: "" }), /Training, im Qualifying oder im Rennen/);
    assert.throws(() => R.pruefeMeldung({ ...m, zeitstempel: "" }), /Zeit im Replay/);
    assert.throws(() => R.pruefeMeldung({ ...m, zeitstempel: "Runde 5" }), /Zeit im Replay/);
    assert.throws(() => R.pruefeMeldung({ ...m, stelle: "" }), /wo es passiert/);
    assert.throws(() => R.pruefeMeldung({ ...m, beschreibung: "kurz" }), /Satz/);
    assert.throws(() => R.pruefeMeldung({ ...m, clip: "javascript:alert(1)" }), /https/);
    assert.strictEqual(R.vorfallOrt({ ...m }), "Rennen · Replay 12:34 · Runde 5, T3");
    assert.strictEqual(R.vorfallOrt({ stelle: "Runde 5" }), "Runde 5", "Ältere Reports ohne Session");
    assert.deepStrictEqual(R.reportKarte({ serie: "GT3", rennen: "R1", ...m, von: "A", gegen: "B" }).fields.map((f) => f.name), ["Serie", "Rennen", "Session", "Zeit im Replay", "Stelle", "Melder", "Gemeldet"]);
  },
  "Urteil wird geprüft": () => {
    assert.strictEqual(R.pruefeUrteil({ art: "zeitstrafe", sekunden: "5", begruendung: "Kollision" }).sekunden, 5);
    assert.throws(() => R.pruefeUrteil({ art: "zeitstrafe", sekunden: "x", begruendung: "Kollision" }), /Sekunden/);
    assert.throws(() => R.pruefeUrteil({ art: "gibtsnicht", begruendung: "Kollision" }), /Entscheidung/);
    assert.throws(() => R.pruefeUrteil({ art: "verwarnung", begruendung: "" }), /begründe/);
  },
  "Neues Urteil ersetzt die Wirkung des alten": () => {
    const ziel = { rennen: "9", cust: "7", name: "A" };
    const p = { strafen: [{ id: "m", punkte: 2 }], zeitstrafen: [], disqualifikationen: [] };
    R.urteilAnwenden(p, "r1", { art: "strafpunkte", punkte: 4, begruendung: "x" }, ziel);
    assert.strictEqual(p.strafen.length, 2);
    R.urteilAnwenden(p, "r1", { art: "zeitstrafe", sekunden: 5, begruendung: "x" }, ziel);
    assert.deepStrictEqual([p.strafen.length, p.zeitstrafen.length], [1, 1]);
    R.urteilAnwenden(p, "r1", { art: "kein-vergehen", begruendung: "x" }, null);
    assert.deepStrictEqual([p.strafen.map((s) => s.id), p.zeitstrafen.length], [["m"], 0]);
  },
  "Zugriff auf die Rennleitung: Rollen werden richtig zugeordnet": () => {
    const Dc = require("../api/_lib/liga-discord");
    const m = (id, name, roles, nick) => ({ user: { id, username: name, global_name: name, avatar: "abc" }, nick: nick || null, roles });
    const namen = new Map([["10", "Rennleitung"], ["11", "Steward"]]);
    const liste = Dc.zugangZuordnen([m("1", "Zoe", ["10"]), m("2", "Anna", ["10", "11"], "Anna (RL)"), m("3", "Ben", ["11"]), m("4", "Carl", ["12"]), { roles: ["10"] }], ["10"], ["11"], namen);
    assert.deepStrictEqual(liste.map((x) => [x.name, x.art, x.rollen.join()]), [["Anna (RL)", "leitung", "Rennleitung"], ["Ben", "steward", "Steward"], ["Zoe", "leitung", "Rennleitung"]]);
  },
  "Report übernehmen: Name nur intern, Fahrer sehen keinen Bearbeiter": () => {
    const r = JSON.parse(JSON.stringify(REPORT));
    R.uebernehmen(r, { id: "9", name: "Steward Geheim" }, "", false);
    assert.deepStrictEqual([r.status, r.bearbeiter.name], ["pruefung", "Steward Geheim"]);
    for (const wer of ["1", "2", "3"]) {
      const sicht = JSON.stringify(R.sichtFahrer(r, [], wer, 5000, {}));
      assert.ok(!sicht.includes("Steward Geheim") && !sicht.includes("bearbeiter"), `sichtbar für ${wer}`);
    }
    // Wer inzwischen übernommen hat, wird nicht still überschrieben
    assert.throws(() => R.uebernehmen(r, { id: "8", name: "Andere" }, "", false), /Steward Geheim/);
    R.uebernehmen(r, { id: "8", name: "Andere" }, "9", false);
    assert.strictEqual(r.bearbeiter.id, "8");
    R.uebernehmen(r, { id: "8", name: "Andere" }, "8", true);
    assert.deepStrictEqual([r.status, r.bearbeiter], ["offen", undefined]);
    assert.throws(() => R.uebernehmen({ ...r, urteil: { art: "verwarnung" } }, { id: "8", name: "x" }, "", false), /entschieden/);
  },
  "Fahrer sehen keine internen Notizen und keine IDs": () => {
    const s = JSON.stringify(R.sichtFahrer(REPORT, [], "1", 5000, {}));
    assert.ok(!s.includes("intern geheim"));
    assert.ok(!s.includes("discordId"));
    assert.strictEqual(R.sichtFahrer(REPORT, [], "1", 5000, {}).rolle, "melder");
    assert.strictEqual(R.sichtFahrer(REPORT, [], "2", 5000, {}).rolle, "gemeldet");
    assert.strictEqual(R.sichtFahrer(REPORT, [], "3", 5000, {}).beteiligt, false);
  },
  "Einspruch nur für Beteiligte, einmal und innerhalb der Frist": () => mitEinspruch(() => {
    const in48h = 1000 + 48 * 3600e3;
    assert.strictEqual(R.sichtFahrer(ENTSCHIEDEN, [], "2", in48h, {}).kannEinspruch, true);
    assert.strictEqual(R.sichtFahrer(ENTSCHIEDEN, [], "2", in48h + 1, {}).kannEinspruch, false);
    assert.strictEqual(R.sichtFahrer(ENTSCHIEDEN, [], "3", 2000, {}).kannEinspruch, false);
    assert.strictEqual(R.sichtFahrer(ENTSCHIEDEN, [{ discordId: "2", text: "x" }], "2", 2000, {}).kannEinspruch, false);
    assert.strictEqual(R.sichtFahrer({ ...ENTSCHIEDEN, endgueltig: true }, [], "2", 2000, {}).kannEinspruch, false);
    assert.strictEqual(R.sichtFahrer(ENTSCHIEDEN, [], "2", 2 * 3600e3 + 1, { einspruchStunden: 1 }).kannEinspruch, false);
  }),
  "Beteiligte erkennt das System": () => {
    assert.ok(R.beteiligt(REPORT, "1") && R.beteiligt(REPORT, "2") && !R.beteiligt(REPORT, "3"));
  },
  "Melden nur als Starter und innerhalb der Frist": () => {
    const start = 100 * 3600e3;
    const ende = start + 3600e3;
    const r = (o) => ({ id: "x", titel: "T", status: "geplant", serie: "s", start: iso(start), ende: iso(ende), ich: { status: "starter", discordId: "1" }, starter: [{ name: "Ich", discordId: "1" }, { name: "Du", discordId: "2" }], ...o });
    assert.strictEqual(R.meldbareRennen([r()], ende + 30 * 6e4 - 1, {}).length, 0);
    assert.deepStrictEqual(R.meldbareRennen([r()], ende + 30 * 6e4, {})[0].fahrer, ["Du"]);
    assert.strictEqual(R.cooldownBis([r()], ende), iso(ende + 30 * 6e4));
    assert.strictEqual(R.cooldownBis([r()], start - 1), null);
    assert.strictEqual(R.cooldownBis([r()], ende + 30 * 6e4), null);
    assert.strictEqual(R.meldbareRennen([r()], ende + 24 * 3600e3, {}).length, 1);
    assert.strictEqual(R.meldbareRennen([r()], ende + 24 * 3600e3 + 1, {}).length, 0);
    assert.strictEqual(R.meldbareRennen([r()], start - 1, {}).length, 0);
    assert.strictEqual(R.meldbareRennen([r({ ich: { status: "warteliste", discordId: "1" } })], ende + 36e5, {}).length, 0);
    assert.strictEqual(R.meldbareRennen([r({ status: "abgesagt" })], ende + 36e5, {}).length, 0);
  },
  "Discord-Anfragen: einmal gemeldet, Status per Webhook, Abschluss nach Cockpit-Aktion": async () => {
    const db = supabaseAttrappe();
    const dbFetch = global.fetch;
    const env = { ...process.env };
    const discord = [];
    global.fetch = async (url, o = {}) => {
      if (!String(url).startsWith("https://hook.test")) return dbFetch(url, o);
      discord.push([o.method, String(url), JSON.parse(o.body)]);
      return { ok: true, status: 200, json: async () => ({ id: "m1" }) };
    };
    delete process.env.LIGA_BOT_TOKEN;
    process.env.LIGA_DISCORD_WEBHOOK_ANFRAGEN = "https://hook.test/api/webhooks/1/abc";
    process.env.LIGA_ADMIN_ROLE_IDS = "10";
    try {
      const Meld = require("../api/_lib/liga-meldungen");
      const karte = { title: "Gaststart angefragt", color: 0xd3121b };
      assert.strictEqual(await R.teamMelden(karte, { schluessel: "gast:r1:7" }), true);
      assert.strictEqual(await R.teamMelden(karte, { schluessel: "gast:r1:7" }), true);
      assert.strictEqual(discord.length, 1, "Dieselbe offene Anfrage wird nur einmal gepostet");
      assert.ok(discord[0][1].endsWith("?wait=true"));
      assert.strictEqual(discord[0][2].content, "<@&10>");
      assert.ok(!discord[0][2].components, "Webhooks bekommen keine Knöpfe");
      await Meld.nachAktion({ aktion: "gast-entscheiden", rennen: "r1", discordId: "7", ja: true }, "Paul");
      assert.deepStrictEqual(discord[1].slice(0, 2), ["PATCH", "https://hook.test/api/webhooks/1/abc/messages/m1"]);
      assert.match(discord[1][2].embeds[0].author.name, /^✅ Freigegeben · Paul · /);
      assert.strictEqual(discord[1][2].content, "", "Erledigt: kein Ping mehr");
      assert.strictEqual(await Meld.abschliessen("gast:r1:7", "nein"), null, "Schon erledigt");
      await R.teamMelden(karte, { schluessel: "gast:r1:7" });
      assert.strictEqual(discord.length, 3, "Nach dem Abschluss darf dieselbe Anfrage neu kommen");
      assert.strictEqual(await Meld.abschliessen("gibts:nicht", "ja"), null);
    } finally {
      db.ende();
      for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
      Object.assign(process.env, env);
    }
  },
  "Discord-Anfragen: Knöpfe mit Bot, Rolle, Archiv und Garage 61": async () => {
    const db = supabaseAttrappe();
    const dbFetch = global.fetch;
    const env = { ...process.env };
    const discord = [];
    let nr = 0;
    global.fetch = async (url, o = {}) => {
      if (!String(url).startsWith("https://discord.com")) return dbFetch(url, o);
      discord.push([o.method, String(url).replace("https://discord.com/api/v10", ""), o.body ? JSON.parse(o.body) : null]);
      return { ok: true, status: o.method === "DELETE" ? 204 : 200, json: async () => ({ id: `n${++nr}` }) };
    };
    Object.assign(process.env, { LIGA_BOT_TOKEN: "bot", LIGA_DISCORD_KANAL_ANFRAGEN: "100", LIGA_DISCORD_KANAL_ARCHIV: "200", LIGA_ADMIN_ROLE_IDS: "10", DISCORD_BOT_TOKEN: "bot", DISCORD_GUILD_ID: "1", LIGA_ROLLE_INTERESSENT: "11", LIGA_ROLLE_FAHRER: "12" });
    try {
      const Meld = require("../api/_lib/liga-meldungen");
      await R.teamMelden({ title: "Garage 61: Beitritt" }, { schluessel: "g61:7", extra: { name: "Lena Beispiel", link: "https://garage61.net/x", linkText: "In Garage 61 öffnen" } });
      assert.strictEqual(discord[0][1], "/channels/100/messages");
      const knoepfe = discord[0][2].components[0].components;
      assert.deepStrictEqual(knoepfe.map((k) => k.label), ["Ich kümmere mich", "Erledigt", "Keine Anfrage da", "In Garage 61 öffnen"]);
      const id = knoepfe[0].custom_id.split(":")[2];
      const klick = (was, member) => Meld.knopf({ type: 3, data: { custom_id: `m:${was}:${id}` }, member });
      const paul = { roles: ["10"], nick: "Paul" };
      assert.strictEqual((await klick("n", { roles: ["99"], user: { username: "x" } })).data.flags, 64, "Ohne Rolle nur ein Hinweis");
      const genommen = await klick("n", paul);
      assert.strictEqual(genommen.type, 7);
      assert.strictEqual(genommen.data.embeds[0].author.name, "🟡 In Bearbeitung: Paul");
      assert.strictEqual(genommen.data.components[0].components[0].label, "Übernehmen");
      // Garage 61 meldet ihn im Team: Erledigt zeigt das, die Nachricht wandert ins Archiv
      const abgleich = await Meld.g61Abgleichen(async () => [{ name: "Lena Beispiel" }]);
      assert.deepStrictEqual(abgleich, ["g61:7"]);
      const archiv = discord.find(([m, u]) => m === "POST" && u === "/channels/200/messages");
      assert.match(archiv[2].embeds[0].author.name, /^✅ Im Garage-61-Team · Garage 61 · /);
      assert.deepStrictEqual(archiv[2].components[0].components.map((k) => k.label), ["In Garage 61 öffnen"]);
      assert.ok(discord.some(([m, u]) => m === "DELETE" && u === "/channels/100/messages/n1"));
      assert.strictEqual((await klick("f", paul)).type, 7, "Schon erledigt: nur der aktuelle Stand");
      // „Keine Anfrage da“: Status zurück, Direktnachricht mit Anleitung, danach kann neu gemeldet werden
      const pfad = A.profilPfad("70001");
      const lies = async () => JSON.parse(await require("../api/_lib/blob").blobGet(pfad));
      for (const [was, text, dm] of [["k", /^↩️ Keine Anfrage in Garage 61, Fahrer ist informiert · Paul · /, 1], ["f", /^✅ Erledigt · Paul · /, 0]]) {
        await D.jsonAendern(pfad, () => ({ iracingName: "Nils Test", g61Anfrage: "2026-12-21T10:00:00.000Z" }));
        assert.strictEqual(await R.teamMelden({ title: "Garage 61: Beitritt" }, { schluessel: "g61:70001", extra: { name: "Nils Test" } }).then(() => true), true);
        const kennung = discord[discord.length - 1][2].components[0].components[0].custom_id.split(":")[2];
        const vorher = discord.length;
        assert.strictEqual((await Meld.knopf({ type: 3, data: { custom_id: `m:${was}:${kennung}` }, member: { roles: ["99"] } })).data.flags, 64, "Nur die Rennleitung");
        assert.strictEqual((await Meld.knopf({ type: 3, data: { custom_id: `m:${was}:${kennung}` }, member: paul })).type, 6);
        const neu = discord.slice(vorher);
        const dms = neu.filter(([, , b]) => b && /keine Anfrage von dir angekommen/.test(b.content || ""));
        assert.strictEqual(dms.length, dm);
        assert.match(neu.find(([m, u]) => m === "POST" && u === "/channels/200/messages")[2].embeds[0].author.name, text);
        // Ohne Antwort von Garage 61 setzt „Erledigt“ nichts zurück, „Keine Anfrage da“ schon
        assert.strictEqual("g61Anfrage" in (await lies()), was === "f");
      }
      // Andere Anfrage: Erledigt per Knopf, Archiv → Discord bekommt nur die Bestätigung
      await R.teamMelden({ title: "Startnummer" }, { schluessel: "nummer:8" });
      const id2 = discord[discord.length - 1][2].components[0].components[0].custom_id.split(":")[2];
      assert.strictEqual((await Meld.knopf({ type: 3, data: { custom_id: `m:f:${id2}` }, member: { roles: [], permissions: "8", user: { global_name: "Admin" } } })).type, 6);
      assert.match(discord[discord.length - 2][2].embeds[0].author.name, /^✅ Erledigt · Admin · /);
    } finally {
      db.ende();
      for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
      Object.assign(process.env, env);
    }
  },
  "Cockpit: Knöpfe testen postet nur in den Anfragen-Kanal, ohne Ping": async () => {
    const db = supabaseAttrappe();
    const dbFetch = global.fetch;
    const env = { ...process.env };
    const discord = [];
    global.fetch = async (url, o = {}) => {
      if (!/discord\.com|hook\.test/.test(String(url))) return dbFetch(url, o);
      discord.push([String(url), JSON.parse(o.body)]);
      return { ok: true, status: 200, json: async () => ({ id: "k1" }) };
    };
    Object.assign(process.env, { LIGA_BOT_TOKEN: "bot", LIGA_DISCORD_KANAL_ANFRAGEN: "100", LIGA_ADMIN_ROLE_IDS: "10", LIGA_DISCORD_WEBHOOK: "https://hook.test/renntag" });
    try {
      const Admin = require("../api/_lib/liga-admin");
      const aktionen = Admin.aktionen || null;
      const Meld = require("../api/_lib/liga-meldungen");
      // Direkt wie die Aktion: Beispiel ohne Rollen über den Bot
      assert.strictEqual(await Meld.melden(`test:${Date.now()}`, { title: "Test" }, [], { linkText: "Cockpit öffnen" }), true);
      assert.strictEqual(discord.length, 1);
      assert.ok(discord[0][0].endsWith("/channels/100/messages"));
      assert.strictEqual(discord[0][1].content, "");
      assert.deepStrictEqual(discord[0][1].allowed_mentions, { parse: [] });
      assert.ok(aktionen === null || typeof aktionen["discord-knopf-test"] === "function");
    } finally {
      db.ende();
      for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
      Object.assign(process.env, env);
    }
  },
  "Reports im Discord: Übernehmen per Knopf, Stimmen, Urteil ins Archiv, Erinnerung nach 24 Stunden": async () => {
    const db = supabaseAttrappe();
    const dbFetch = global.fetch;
    const env = { ...process.env };
    const discord = [];
    let nr = 0;
    global.fetch = async (url, o = {}) => {
      if (!String(url).startsWith("https://discord.com")) return dbFetch(url, o);
      discord.push([o.method, String(url).replace("https://discord.com/api/v10", ""), o.body ? JSON.parse(o.body) : null]);
      return { ok: true, status: o.method === "DELETE" ? 204 : 200, json: async () => ({ id: `d${++nr}` }) };
    };
    Object.assign(process.env, { LIGA_BOT_TOKEN: "bot", LIGA_DISCORD_KANAL_REPORTS: "300", LIGA_DISCORD_KANAL_REPORT_ARCHIV: "400", LIGA_ADMIN_ROLE_IDS: "10", LIGA_STEWARD_ROLE_IDS: "11" });
    try {
      const Meld = require("../api/_lib/liga-meldungen");
      const id = R.neueId();
      await R.speichern({ id, serie: "s1", rennen: "r1", rennenTitel: "Spa", start: iso(0), erstellt: iso(0), von: { discordId: "1", name: "Melder" }, gegen: { discordId: "2", name: "Tom Muster" }, stelle: "T1", beschreibung: "x", status: "offen", notizen: "", urteil: null, endgueltig: false });
      await R.teamMelden({ title: "Neuer Report" }, { stewards: true, schluessel: `report:${id}`, extra: { typ: "report", link: "https://darklineperformance.de/liga-admin#reports" } });
      const [m, u, body] = discord[0];
      assert.deepStrictEqual([m, u], ["POST", "/channels/300/messages"]);
      assert.strictEqual(body.content, "<@&10> <@&11>");
      assert.deepStrictEqual(body.components[0].components.map((k) => k.label), ["Ich übernehme", "Im Cockpit öffnen"], "Kein Erledigt: entschieden wird im Cockpit");
      const knopfId = body.components[0].components[0].custom_id;
      const klick = (member) => Meld.knopf({ type: 3, data: { custom_id: knopfId }, member });
      assert.strictEqual((await klick({ roles: ["99"], user: { id: "5" } })).data.flags, 64, "Ohne Rolle nur ein Hinweis");
      assert.match((await klick({ roles: ["11"], user: { id: "2", username: "Tom" } })).data.content, /beteiligt/, "Beteiligte dürfen nicht übernehmen");
      const genommen = await klick({ roles: ["11"], nick: "Sam", user: { id: "7" } });
      assert.strictEqual(genommen.data.embeds[0].author.name, "🟡 Übernommen von Sam");
      assert.deepStrictEqual((await R.lesen(id)).bearbeiter.name, "Sam", "Im Cockpit derselbe Bearbeiter");
      // Abgeben: nur Sam selbst, danach wieder offen (Cockpit und Discord)
      const abgebenId = genommen.data.components[0].components.find((k) => k.label === "Abgeben").custom_id;
      const abgeben = (member) => Meld.knopf({ type: 3, data: { custom_id: abgebenId }, member });
      assert.match((await abgeben({ roles: ["11"], nick: "Lea", user: { id: "8" } })).data.content, /hat gerade Sam/, "Andere können nicht abgeben");
      const frei = await abgeben({ roles: ["11"], nick: "Sam", user: { id: "7" } });
      assert.strictEqual(frei.data.embeds[0].author, undefined, "Wieder offen, ohne Statuszeile");
      assert.deepStrictEqual(frei.data.components[0].components.map((k) => k.label), ["Ich übernehme", "Im Cockpit öffnen"]);
      assert.strictEqual((await R.lesen(id)).bearbeiter, undefined, "Im Cockpit ebenfalls frei");
      await klick({ roles: ["11"], nick: "Sam", user: { id: "7" } });
      // Wechselanträge: Stewards dürfen, nur nicht beim eigenen. Andere Anfragen bleiben der Rennleitung.
      process.env.LIGA_DISCORD_KANAL_ANFRAGEN = "500";
      const anfrageKlick = async (schluessel, member) => {
        await Meld.melden(schluessel, { title: "Antrag" }, []);
        const e = Object.values((await Meld.lesen()).eintraege).find((x) => x.schluessel === schluessel);
        return (await Meld.knopf({ type: 3, data: { custom_id: `m:n:${e.nr}` }, member })).data;
      };
      const sam = { roles: ["11"], nick: "Sam", user: { id: "7" } };
      assert.match((await anfrageKlick("fahrzeug:s1:7", sam)).content, /eigenen Antrag/);
      assert.match((await anfrageKlick("nummer:7", sam)).content, /eigenen Antrag/);
      assert.match((await anfrageKlick("gast:r1:9", sam)).content, /nur die Rennleitung/);
      assert.match((await anfrageKlick("nummer:9", sam)).embeds[0].author.name, /Sam/);
      assert.match((await anfrageKlick("nummer:10", { roles: ["10"], nick: "Chef", user: { id: "10" } })).embeds[0].author.name, /Chef/, "Die volle Rennleitung darf auch beim eigenen");
      delete process.env.LIGA_DISCORD_KANAL_ANFRAGEN;
      // Stimme im Cockpit: die Nachricht zeigt die Anzahl
      await R.aendern(id, (r) => R.stimmeSetzen(r, { id: "8", name: "Lea" }, { art: "verwarnung" }));
      await Meld.nachAktion({ aktion: "report-stimme", id }, "Lea");
      assert.strictEqual(discord[discord.length - 1][2].embeds[0].author.name, "🟡 Übernommen von Sam · 🗳️ 1 Stimme, für eine Mehrheit braucht es 2 gleiche");
      // Urteil im Cockpit: ins Report-Archiv, mit Strafe und Namen
      await R.aendern(id, (r) => { r.urteil = { art: "strafpunkte", punkte: 3, von: "Sam", zeit: iso(5000) }; r.status = "entschieden"; });
      await Meld.nachAktion({ aktion: "report-urteil", id }, "Sam");
      const archiv = discord.find(([mm, uu]) => mm === "POST" && uu === "/channels/400/messages");
      assert.match(archiv[2].embeds[0].author.name, /^⚖️ Entschieden: 3 Strafpunkte gegen Tom Muster · Sam · /);
      assert.strictEqual(archiv[2].embeds[0].color, 0xd3121b);
      assert.deepStrictEqual(archiv[2].components[0].components.map((k) => k.label), ["Im Cockpit öffnen"]);
      // Erinnerung: nur offene Reports ohne Bearbeiter, nach 24 Stunden, einmal
      const id2 = R.neueId();
      await R.speichern({ id: id2, serie: "s1", rennen: "r1", rennenTitel: "Spa", start: iso(0), erstellt: iso(0), von: { discordId: "1", name: "Melder" }, gegen: { discordId: "3", name: "Max" }, stelle: "T2", beschreibung: "y", status: "offen", notizen: "", urteil: null, endgueltig: false });
      await R.teamMelden({ title: "Report Max" }, { stewards: true, schluessel: `report:${id2}`, extra: { typ: "report" } });
      const morgen = Date.now() + 24 * 3600e3 + 1000;
      assert.deepStrictEqual(await Meld.erinnern(Date.now()), [], "Noch keine 24 Stunden");
      assert.deepStrictEqual(await Meld.erinnern(morgen), [`report:${id2}`], "Der entschiedene Report erinnert nicht");
      const erinnerung = discord[discord.length - 1];
      assert.strictEqual(erinnerung[1], "/channels/300/messages");
      assert.ok(erinnerung[2].message_reference.message_id);
      assert.match(erinnerung[2].content, /^<@&10> <@&11> ⏰ .*24 Stunden ohne Bearbeiter/);
      assert.deepStrictEqual(await Meld.erinnern(morgen + 3600e3), [], "Nur einmal");
      // Test-Report aus dem Cockpit: Knopf ändert nur die Nachricht, keine Erinnerung
      await Meld.melden("test-report:1", { title: "Test" }, [], { typ: "report", bereich: "reports" });
      const test = discord[discord.length - 1];
      assert.strictEqual(test[2].content, "", "Ohne Ping");
      const testKlick = await Meld.knopf({ type: 3, data: { custom_id: test[2].components[0].components[0].custom_id }, member: { roles: ["11"], nick: "Sam", user: { id: "7" } } });
      assert.strictEqual(testKlick.data.embeds[0].author.name, "🟡 Übernommen von Sam");
      assert.deepStrictEqual(await Meld.erinnern(morgen + 7200e3), [], "Test-Reports erinnern nicht");
    } finally {
      db.ende();
      for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
      Object.assign(process.env, env);
    }
  },
  "Discord-Knöpfe: Signatur wird geprüft": () => {
    const Meld = require("../api/_lib/liga-meldungen");
    const { publicKey, privateKey } = require("crypto").generateKeyPairSync("ed25519");
    const roh = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
    const body = '{"type":1}', zeit = "1700000000";
    const sig = require("crypto").sign(null, Buffer.from(zeit + body), privateKey).toString("hex");
    assert.strictEqual(Meld.signaturOk(body, sig, zeit, roh), true);
    assert.strictEqual(Meld.signaturOk(body.replace("1", "2"), sig, zeit, roh), false);
    assert.strictEqual(Meld.signaturOk(body, sig, zeit, ""), false);
  },
  "Discord-Knöpfe: Endpunkt liest den Rohtext und antwortet auf PING": async () => {
    const Meld = require("../api/_lib/liga-meldungen");
    const c = require("crypto");
    const { publicKey, privateKey } = c.generateKeyPairSync("ed25519");
    const alt = process.env.LIGA_BOT_PUBLIC_KEY;
    process.env.LIGA_BOT_PUBLIC_KEY = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
    const anfrage = (body, sig) => Object.assign(require("stream").Readable.from([Buffer.from(body)]), { method: "POST", headers: { "x-signature-ed25519": sig, "x-signature-timestamp": "1" } });
    const antwort = () => { const r = { code: 0, json(x) { r.body = x; return r; }, status(n) { r.code = n; return r; } }; return r; };
    try {
      const body = '{"type":1,"id":"ä"}';
      const r1 = antwort();
      await Meld.interaktion(anfrage(body, c.sign(null, Buffer.from("1" + body), privateKey).toString("hex")), r1);
      assert.deepStrictEqual([r1.code, r1.body], [200, { type: 1 }]);
      const r2 = antwort();
      await Meld.interaktion(anfrage(body, "00"), r2);
      assert.strictEqual(r2.code, 401);
    } finally {
      if (alt === undefined) delete process.env.LIGA_BOT_PUBLIC_KEY; else process.env.LIGA_BOT_PUBLIC_KEY = alt;
    }
  },
  "Renntitel heißen „Rennen 1“, nie „Runde 1“": () => {
    assert.strictEqual(D.rennenTitel("Runde 1 · Spa-Francorchamps"), "Rennen 1 · Spa-Francorchamps");
    assert.strictEqual(D.rennenTitel("runde 2"), "Rennen 2");
    for (const t of ["Rennen 3 · Spa", "Rundenjagd Monza", "Letzte Runde 24h", ""]) assert.strictEqual(D.rennenTitel(t), t);
    assert.strictEqual(D.pruefeRennen({ titel: "Runde 4 · Monza", serie: "gt3", datum: "2026-11-27", startzeit: "20:00", strecke: "Monza", plaetze: 30 }, ["gt3"]).titel, "Rennen 4 · Monza");
  },
  "Briefing: Pflicht, Gültigkeit nach Änderungen und Stufen der Erinnerung": () => {
    const Br = require("../api/_lib/liga-briefing");
    const start = iso(START), vor = (h) => START - h * 3600e3;
    assert.deepStrictEqual([25, 24, 2.1, 2, 0.5, 0].map((h) => Br.stufe(start, vor(h))), [null, "24", "24", "2", "2", null]);
    assert.strictEqual(Br.gueltig("", "", start), false);
    assert.strictEqual(Br.gueltig(iso(vor(50)), "", start), true);
    assert.strictEqual(Br.gueltig(iso(vor(50)), iso(vor(30)), start), false, "Änderung vor der ersten Erinnerung: neu bestätigen");
    assert.strictEqual(Br.gueltig(iso(vor(50)), iso(vor(3)), start), true, "Späte Änderung macht niemanden ungültig");
    assert.strictEqual(Br.gueltig(iso(vor(50)), iso(vor(3)), start, iso(vor(3))), false, "Erst kurz vorher endgültig: Alte Bestätigungen zählen trotzdem nicht");
    assert.strictEqual(Br.gueltig(iso(vor(2)), iso(vor(3)), start, iso(vor(3))), true);
    const r = { id: "r", briefing: "Text", status: "geplant", serieTyp: "liga", start, ich: { status: "starter" } };
    assert.strictEqual(Br.fuerFahrer({ ...r, briefingVorlaeufig: true }, iso(vor(50))).briefingPflicht, false, "Vorläufig: nichts zu bestätigen");
    assert.strictEqual(Br.pflicht(r), true);
    for (const x of [{ briefing: " " }, { status: "abgesagt" }, { serieTyp: "community" }, { briefingVorlaeufig: true }]) assert.strictEqual(Br.pflicht({ ...r, ...x }), false);
    assert.strictEqual(Br.fuerFahrer({ ...r, ich: null }, "").briefingPflicht, false);
    assert.strictEqual(Br.fuerFahrer({ ...r, briefingGeaendert: iso(vor(3)) }, iso(vor(50))).briefingNeu, true);
    assert.match(Br.erinnerungText(r, "2", vor(2)), /bis \*\*19:00 Uhr\*\*.*ausgeschlossen/s);
    assert.match(Br.erinnerungText(r, "2", vor(0.5)), /sofort/);
    assert.match(Br.erinnerungText(r, "24", vor(24)), /fahrerbereich\?briefing=r/);
    // Nach einer Änderung sagt jede Erinnerung, warum der Fahrer noch einmal bestätigen muss
    for (const art of ["24", "2", "hand"]) {
      const neu = Br.erinnerungText(r, art, vor(art === "24" ? 24 : 2), true);
      assert.match(neu, /Briefing geändert, bitte neu bestätigen.*nach deiner Bestätigung geändert.*neue Fassung/s);
      assert.doesNotMatch(neu, /noch nicht bestätigt/);
      assert.doesNotMatch(Br.erinnerungText(r, art, vor(2)), /geändert/);
    }
  },
  "Briefing: Erinnerungen einmal je Stufe, dann Liste an die Rennleitung": async () => {
    const sb = supabaseAttrappe();
    const Br = require("../api/_lib/liga-briefing");
    const namen = ["DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "LIGA_ROLLE_INTERESSENT", "LIGA_ROLLE_FAHRER", "LIGA_BOT_TOKEN", "LIGA_DISCORD_KANAL_ANFRAGEN", "LIGA_DISCORD_KANAL_BRIEFING", "LIGA_ADMIN_ROLE_IDS", "LIGA_STEWARD_ROLE_IDS", "LIGA_DISCORD_KANAL_ARCHIV"];
    const alt = Object.fromEntries(namen.map((k) => [k, process.env[k]]));
    delete process.env.LIGA_DISCORD_KANAL_ARCHIV;
    Object.assign(process.env, { DISCORD_BOT_TOKEN: "t", DISCORD_GUILD_ID: "100", LIGA_ROLLE_INTERESSENT: "1", LIGA_ROLLE_FAHRER: "2", LIGA_BOT_TOKEN: "b", LIGA_DISCORD_KANAL_ANFRAGEN: "700", LIGA_DISCORD_KANAL_BRIEFING: "701", LIGA_ADMIN_ROLE_IDS: "10", LIGA_STEWARD_ROLE_IDS: "11" });
    const speicher = global.fetch;
    const dms = [], kanal = [], archiv = [];
    let ausfall = false, archivZu = true;
    global.fetch = async (url, o = {}) => {
      const u = new URL(url);
      if (u.hostname !== "discord.com") return speicher(url, o);
      const body = o.body ? JSON.parse(o.body) : {};
      if (u.pathname.endsWith("/users/@me/channels")) return { ok: true, status: 200, json: async () => ({ id: `9${body.recipient_id}` }) };
      const ziel = u.pathname.split("/")[4];
      if (ziel === "701") { kanal.push([o.method, body]); return { ok: true, status: 200, json: async () => ({ id: "m1" }) }; }
      if (ziel === "702") { if (archivZu) return { ok: false, status: 403, text: async () => "" }; archiv.push([o.method, body]); return { ok: true, status: 200, json: async () => ({ id: "m2" }) }; }
      if (ausfall) return { ok: false, status: 500 };
      if (ziel === "93") return { ok: false, status: 403 };
      dms.push([ziel.slice(1), body.content]);
      return { ok: true, status: 200, json: async () => ({}) };
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
      const vor = (h) => START - h * 3600e3;
      D.katalogVerwerfen();
      await D.serieSpeichern("gt3", { name: "GT3", typ: "liga", status: "laeuft" });
      await D.rennenSpeichern("r1", { titel: "Spa", serie: "gt3", status: "geplant", datum: "2026-12-10", startzeit: "20:00", plaetze: 30, briefing: "Lies mich" });
      for (const id of ["1", "2", "3"]) sb.zeilen.set(A.mitgliedPfad("gt3", id, "GT3", `F${id}`), { pfad: A.mitgliedPfad("gt3", id, "GT3", `F${id}`), inhalt: "1", geaendert: iso(vor(200)) });
      const rennenFuer = async (id) => { const kat = await D.katalog(true); return A.baueRennen(kat.rennen, [...sb.zeilen.values()].map((z) => A.leseEintrag({ pathname: z.pfad, uploadedAt: z.geaendert })).filter(Boolean), { ...OPT, jetzt: vor(30), discordId: id, serien: { gt3: kat.serien[0] } })[0]; };
      await Br.lauf(vor(25));
      assert.strictEqual(dms.length, 0, "Vor 24 Stunden passiert nichts");
      await assert.rejects(async () => Br.bestaetigen("1", await rennenFuer("1"), "alt", vor(30)), /neu und lies/);
      assert.strictEqual(await Br.bestaetigen("1", await rennenFuer("1"), "", vor(30)), true);
      assert.strictEqual(await Br.bestaetigen("1", await rennenFuer("1"), "", vor(29)), false, "Doppelt zählt nicht");
      await assert.rejects(async () => Br.bestaetigen("8", await rennenFuer("8"), "", vor(30)), /nicht gemeldet/);
      // Von Hand und Test: Fahrer 1 hat bestätigt, 3 lässt keine Direktnachrichten zu
      const kat0 = await D.katalog(true);
      assert.deepStrictEqual(await Br.test(kat0, "r1", "77", vor(30)), { dm: "ok", kanal: "bot" });
      assert.deepStrictEqual(dms.map(([id]) => id), ["77", "77"], "Der Test geht an keinen Fahrer");
      assert.match(kanal[0][1].embeds[0].title, /TEST.*2 von 3/);
      assert.deepStrictEqual((kanal[0][1].allowed_mentions || {}).roles || [], [], "Der Test pingt niemanden");
      assert.strictEqual((await Br.fuerCockpit(kat0, vor(30))).briefings[0].offen[0].post, "", "Der Test hinterlässt keine Spur");
      dms.length = 0; kanal.length = 0;
      assert.deepStrictEqual(await Br.vonHand(kat0, "r1", vor(29)), { offen: 2, gesendet: 1, zu: 1, fehler: 0, gerade: 0 });
      assert.strictEqual((await Br.vonHand(kat0, "r1", vor(28.9))).gerade, 1, "Nicht zweimal in 30 Minuten");
      assert.deepStrictEqual(dms.map(([id]) => id), ["2"]);
      assert.match(dms[0][1], /Rennleitung.*am Renntag/s);
      assert.match((await Br.fuerCockpit(kat0, vor(28))).briefings[0].offen[0].post, /von Hand erinnert/);
      await assert.rejects(Br.vonHand(kat0, "r1", vor(-1)), /schon begonnen/);
      // Fahrer 2 bestätigt, danach ändert die Rennleitung den Text: Er bekommt den Hinweis auf die Änderung
      dms.length = 0;
      await Br.bestaetigen("2", await rennenFuer("2"), "", vor(28));
      const katNeu = { ...kat0, rennen: kat0.rennen.map((x) => ({ ...x, briefingGeaendert: iso(vor(27)) })) };
      await Br.vonHand(katNeu, "r1", vor(26));
      assert.match(dms.find(([id]) => id === "2")[1], /Briefing geändert, bitte neu bestätigen/);
      sb.zeilen.delete(Br.jaPfad("r1", "2"));
      // Vorläufig: keine Erinnerung, keine Liste, kein Bestätigen, auch nicht kurz vor dem Start
      const { id: _, ...daten1 } = kat0.rennen[0];
      dms.length = 0;
      await D.rennenSpeichern("r1", { ...daten1, briefingVorlaeufig: true });
      // 48 Stunden vorher warnt der Bot die Rennleitung, genau einmal
      await Br.lauf(vor(49));
      assert.strictEqual(kanal.length, 0);
      await Promise.all([Br.lauf(vor(47.9)), Br.lauf(vor(47.9))]);
      for (const h of [24, 2, 1]) assert.deepStrictEqual(await Br.lauf(vor(h)), { erinnert: 0, gemeldet: 0 });
      assert.strictEqual(kanal.length, 1, "Die Warnung kommt einmal");
      assert.match(kanal[0][1].embeds[0].title, /noch vorläufig/);
      assert.match(kanal[0][1].embeds[0].description, /Spa.*bis \*\*Mi\., 09\.12\., 20:00 Uhr\*\* endgültig/s);
      assert.deepStrictEqual(kanal[0][1].allowed_mentions, { roles: ["10"] }, "Nur die Rennleitung");
      const rv = await rennenFuer("2");
      await assert.rejects(Br.bestaetigen("2", rv, "", vor(28)), /noch vorläufig/);
      await assert.rejects(Br.vonHand(await D.katalog(true), "r1", vor(28)), /noch vorläufig/);
      const cv = (await Br.fuerCockpit(await D.katalog(true), vor(28))).briefings[0];
      assert.deepStrictEqual([cv.vorlaeufig, cv.fehlt, cv.bestaetigt], [true, false, 0]);
      assert.deepStrictEqual([dms.length, kanal.length], [0, 1]);
      assert.strictEqual("briefingVorlaeufig" in D.oeffentlichesRennen({ briefingVorlaeufig: true }), false);
      await D.rennenSpeichern("r1", daten1);
      // Endgültig: Die Warnung wird grün. Wieder vorläufig: neue Warnung, kurz vor dem Start mit „sofort“
      await Br.lauf(vor(30));
      assert.deepStrictEqual([kanal.length, kanal[1][0]], [2, "PATCH"]);
      assert.match(kanal[1][1].embeds[0].author.name, /Briefing ist endgültig/);
      await Br.lauf(vor(29));
      assert.strictEqual(kanal.length, 2);
      await D.rennenSpeichern("r1", { ...daten1, briefingVorlaeufig: true });
      await Br.lauf(vor(20));
      assert.match(kanal[2][1].embeds[0].description, /\*\*sofort\*\* endgültig/);
      await D.rennenSpeichern("r1", daten1);
      await Br.lauf(vor(25));
      kanal.length = 0;
      dms.length = 0;
      ausfall = true;
      await Br.lauf(vor(24));
      ausfall = false;
      await Br.lauf(vor(23.8));
      await Promise.all([Br.lauf(vor(23)), Br.lauf(vor(23))]);
      assert.deepStrictEqual(dms.map(([id]) => id), ["2"], "Nach einem Ausfall noch einmal, wer bestätigt hat bekommt nichts");
      await Promise.all([Br.lauf(vor(2)), Br.lauf(vor(2))]);
      assert.deepStrictEqual(dms.map(([id]) => id), ["2", "2"]);
      assert.match(dms[1][1], /ausgeschlossen/);
      assert.strictEqual(kanal.length, 0);
      await Promise.all([Br.lauf(vor(1)), Br.lauf(vor(1))]);
      await Br.lauf(vor(0.8));
      assert.strictEqual(kanal.length, 1, "Die Liste kommt genau einmal");
      const karte = kanal[0][1];
      assert.match(karte.embeds[0].title, /2 von 3/);
      assert.match(karte.embeds[0].description, /<@2> F2.*erinnert um 18:00.*<@3> F3.*nicht zustellbar/s);
      assert.ok(!karte.embeds[0].description.includes("F1"));
      assert.deepStrictEqual(karte.allowed_mentions, { roles: ["10", "11"] });
      const cockpit = await Br.fuerCockpit(await D.katalog(true), vor(0.9));
      assert.deepStrictEqual([cockpit.briefings[0].bestaetigt, cockpit.briefings[0].offen.map((f) => f.name)], [1, ["F2", "F3"]]);
      // Archivieren: erst ohne Kanal, dann ohne Rechte, dann richtig. Die Liste zieht auch im Archiv noch nach.
      const Meld = require("../api/_lib/liga-meldungen");
      const knopfe = karte.components[0].components;
      assert.deepStrictEqual(knopfe.map((k) => k.label), ["Ich kümmere mich", "Archivieren", "Im Cockpit öffnen"]);
      const archivieren = (rolle) => Meld.knopf({ type: 3, data: { custom_id: knopfe[1].custom_id }, member: { roles: [rolle], nick: "Sam", user: { id: "7" } } });
      assert.match((await archivieren("99")).data.content, /nur Rennleitung/);
      assert.match((await archivieren("10")).data.content, /kein Archiv-Kanal/);
      process.env.LIGA_DISCORD_KANAL_ARCHIV = "702";
      assert.match((await archivieren("10")).data.content, /nicht geklappt/);
      assert.strictEqual((await Meld.lesen()).eintraege[Object.keys((await Meld.lesen()).eintraege).find((k) => k.startsWith("briefing:"))].status, "offen", "Bleibt offen, wenn das Archiv nicht geht");
      for (const id of ["2", "3"]) await Br.bestaetigen(id, await rennenFuer(id), "", vor(0.5));
      await Br.listeAktualisieren("r1", vor(0.5));
      const letzte = kanal[kanal.length - 1];
      assert.strictEqual(letzte[0], "PATCH");
      assert.match(letzte[1].embeds[0].title, /alle 3/);
      assert.match(letzte[1].embeds[0].author.name, /Alle haben bestätigt/);
      assert.deepStrictEqual(letzte[1].components[0].components.map((k) => k.label), ["Archivieren", "Im Cockpit öffnen"], "Auch eine fertige Liste lässt sich archivieren");
      archivZu = false;
      const beide = await Promise.all([archivieren("11"), archivieren("11")]);
      assert.deepStrictEqual(beide.map((x) => x.type).sort(), [4, 6], "Doppelter Klick archiviert einmal");
      assert.strictEqual(archiv.length, 1);
      assert.strictEqual(kanal[kanal.length - 1][0], "DELETE");
      assert.match(archiv[0][1].embeds[0].author.name, /📦 Archiviert · Sam/);
      assert.match(archiv[0][1].embeds[0].description, /10\.12\./);
      assert.deepStrictEqual(archiv[0][1].components[0].components.map((k) => k.label), ["Im Cockpit öffnen"]);
      await Br.fahrerLoeschen("2");
      assert.ok(![...sb.zeilen.keys()].some((p) => p.startsWith("liga-briefing/") && p.endsWith("/2")));
    } finally {
      console.warn = warn;
      sb.ende();
      D.katalogVerwerfen();
      for (const k of namen) { if (alt[k] === undefined) delete process.env[k]; else process.env[k] = alt[k]; }
    }
  },
  "Tippspiel: Öffnen und Schließen, Wertungen, Punkte und Rangliste": () => {
    const Tp = require("../api/_lib/liga-tippspiel");
    const tag = 24 * 3600e3, r = (id, tage, zusatz) => ({ id, startMs: START + tage * tag, ...zusatz });
    const rennen = [r("a", 0), r("b", 7), r("c", 14, { status: "abgesagt" }), r("d", 21)], serie = { status: "laeuft" };
    const st = (jetzt, tabelle) => [...Tp.staende(rennen, serie, tabelle, jetzt).values()].map((x) => x.status);
    assert.deepStrictEqual(st(START - 8 * tag), ["spaeter", "spaeter", "abgesagt", "spaeter"]);
    assert.deepStrictEqual(st(START - 6 * tag), ["offen", "spaeter", "abgesagt", "spaeter"]);
    assert.deepStrictEqual(st(START), ["laeuft", "spaeter", "abgesagt", "spaeter"], "Beim Serverstart ist zu");
    assert.deepStrictEqual(st(START + tag), ["wartet", "spaeter", "abgesagt", "spaeter"]);
    assert.deepStrictEqual(st(START + tag, { rennen: [{ start: iso(START + 36e5) }] }), ["ausgewertet", "offen", "abgesagt", "spaeter"]);
    assert.deepStrictEqual(st(START + 5 * tag), ["wartet", "offen", "abgesagt", "spaeter"], "Ohne Ergebnis spätestens drei Tage vorher");
    // Das abgesagte Rennen hält das folgende nicht auf
    assert.strictEqual(st(START + 8 * tag, { rennen: [{ start: iso(START) }, { start: iso(START + 7 * tag) }] })[3], "offen");
    for (const [s, soll] of [[{}, true], [{ testlauf: true }, true], [{ ohneTippspiel: true }, false], [{ entwurf: true }, false], [{ typ: "event" }, false]]) assert.strictEqual(Tp.aktiv({ typ: "liga", status: "laeuft", ...s }), soll);

    const f = (pid, fz, klasse) => ({ pid, name: pid.toUpperCase(), fz, klasse });
    const starter = [..."abcdef"].map((x) => f(x, "GT3", "pro")).concat([..."gh"].map((x) => f(x, "GT3", "am")), f("i", "GT4", "am"));
    const feld = Tp.feldBauen({ fahrzeugklassen: ["GT3", "GT4"], klassen: [{ id: "pro", name: "PRO" }, { id: "am", name: "AM" }] }, starter);
    assert.deepStrictEqual(feld.gruppen.map((g) => [g.key, g.name, g.plaetze]), [["gt3.pro", "GT3 PRO", 3], ["gt3.am", "GT3 AM", 1]]);
    assert.deepStrictEqual(feld.runden.map((x) => x.key), ["gt3"]);

    const z = (pid, klasse, platz, besteRunde, zusatz) => ({ pid, name: pid, klasse, besteRunde, wertung: { platz, status: platz ? "OK" : "DSQ" }, ...zusatz });
    const zeilen = (fz) => [z("a", `${fz}pro`, 1, 100), z("b", `${fz}pro`, 2, 99), z("c", `${fz}pro`, 3, 101), z("g", `${fz}am`, 1, 105), z("h", `${fz}am`, null, 90), z("x", "", null, 80, { gast: true })];
    for (const fz of ["", "2523-"]) {
      const erg = Tp.auswertung({ ergebnisse: [{ fahrzeugId: 2523, zeilen: zeilen(fz) }] }, feld);
      assert.deepStrictEqual([erg.podien, erg.runden], [{ "gt3.pro": ["a", "b", "c"], "gt3.am": ["g"] }, { gt3: "b" }], "Gast und Disqualifizierte zählen nicht");
      assert.strictEqual(Tp.punkteFuer({ p: { "gt3.pro": ["a", "b", "c"], "gt3.am": ["g"] }, r: { gt3: "b" } }, feld, erg).summe, 28);
      assert.strictEqual(Tp.punkteFuer({ p: { "gt3.pro": ["b", "a", "f"] }, r: {}, joker: true }, feld, erg).summe, 8, "Zweimal falscher Podiumsplatz, Joker doppelt");
      assert.strictEqual(Tp.punkteFuer({ p: { "gt3.am": ["h"] }, r: { gt3: "a" } }, feld, erg).summe, 0);
    }
    assert.throws(() => Tp.pruefeTipp({ p: { "gt3.pro": ["a", "a", null] } }, feld), /doppelt/);
    assert.throws(() => Tp.pruefeTipp({ p: { "gt3.am": ["a"] } }, feld), /startet nicht mehr/);
    assert.throws(() => Tp.pruefeTipp({ r: { gt3: "i" } }, feld), /startet nicht mehr/);
    assert.deepStrictEqual(Tp.pruefeTipp({ p: { "gt3.pro": [null, "b"], boese: ["a"] }, r: "x" }, feld), { p: { "gt3.pro": [null, "b", null] }, r: {}, namen: { b: "B" }, leer: false });
    assert.strictEqual(Tp.pruefeTipp({}, feld).leer, true);
    assert.deepStrictEqual(Tp.rangliste([{ name: "A", punkte: 5, genau: 1 }, { name: "B", punkte: 9, genau: 0 }, { name: "C", punkte: 5, genau: 1 }, { name: "D", punkte: 5, genau: 0 }]).map((e) => [e.name, e.platz]), [["B", 1], ["A", 2], ["C", 2], ["D", 4]]);
  },
  "Tippspiel: tippen, sperren, Abmeldung melden, auswerten und löschen": async () => {
    const sb = supabaseAttrappe();
    const Tp = require("../api/_lib/liga-tippspiel");
    const env = { DISCORD_BOT_TOKEN: "t", DISCORD_GUILD_ID: "100", LIGA_ROLLE_INTERESSENT: "1", LIGA_ROLLE_FAHRER: "2" };
    const alt = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env);
    const speicher = global.fetch, dms = [];
    let code = 500;
    global.fetch = async (url, o = {}) => {
      const u = new URL(url);
      if (u.hostname !== "discord.com") return speicher(url, o);
      const body = JSON.parse(o.body);
      if (u.pathname.endsWith("/users/@me/channels")) return { ok: true, status: 200, json: async () => ({ id: body.recipient_id }) };
      dms.push([u.pathname.split("/")[4], body.content]);
      return { ok: code === 200, status: code, json: async () => ({}) };
    };
    const warn = console.warn;
    console.warn = () => {};
    const vor = (h) => START - h * 3600e3;
    const pid = (i) => S.fahrerKennung(String(1000 + i));
    const legen = (pfad, inhalt) => sb.zeilen.set(pfad, { pfad, inhalt: JSON.stringify(inhalt), geaendert: iso(vor(400)) });
    const lies = (id, jetzt, q = {}) => Tp.lesen({ query: q }, id ? { id, name: `T${id}` } : null, jetzt);
    try {
      D.katalogVerwerfen();
      await D.serieSpeichern("gt3", { name: "GT3", typ: "liga", status: "laeuft", ohneKlassen: true, fahrzeugklassen: ["GT3"] });
      await D.rennenSpeichern("r1", { titel: "Spa", serie: "gt3", status: "geplant", datum: "2026-12-10", startzeit: "20:00", plaetze: 30 });
      await D.rennenSpeichern("r2", { titel: "Monza", serie: "gt3", status: "geplant", datum: "2026-12-17", startzeit: "20:00", plaetze: 30 });
      for (let i = 1; i <= 7; i++) {
        legen(A.mitgliedPfad("gt3", String(i), "GT3", `F${i}`), 1);
        legen(`liga/fahrer/${i}.json`, { custId: String(1000 + i), iracingName: `Fahrer ${i}`, nummer: i });
      }
      const tipp = (a, b, c, runde, joker) => ({ rennen: "r1", p: { "gt3.offen": [a, b, c].map(pid) }, r: { gt3: pid(runde) }, joker });
      const leute = [{ id: "81", name: "Tom" }, { id: "82", name: "Uli" }];
      await assert.rejects(() => Tp.tippen(leute[0], tipp(1, 2, 3, 1), vor(24 * 8)), /noch nicht tippen/);
      await Tp.tippen(leute[0], tipp(1, 2, 7, 7, true), vor(48));
      // Vor dem eigenen Tipp verrät die Antwort nichts über die anderen
      const fremd = await lies("82", vor(47)), gast = await lies(null, vor(47));
      assert.strictEqual(fremd.rennen.id, "r1");
      assert.ok(!fremd.trend && !fremd.mein && !gast.tabelle && !gast.trend);
      assert.ok(!/"81"|Tom/.test(JSON.stringify(gast) + JSON.stringify(fremd)));
      await Tp.tippen(leute[1], tipp(2, 1, 3, 2), vor(46));
      assert.deepStrictEqual((await lies("82", vor(45))).trend["gt3.offen"].map((x) => x.prozent), [50, 50]);
      await assert.rejects(() => Tp.tippen(leute[0], { ...tipp(1, 2, 3, 1, true), rennen: "r2" }, vor(-24 * 5)), /Joker.*Spa/);

      assert.strictEqual((await Tp.lauf(vor(40))).benachrichtigt, 0);
      assert.strictEqual(dms.length, 0, "Ohne Abmeldung keine Nachricht");
      sb.zeilen.delete(A.mitgliedPfad("gt3", "7", "GT3", "F7"));
      await Tp.lauf(vor(30));
      code = 200;
      assert.strictEqual((await Tp.lauf(vor(29))).benachrichtigt, 1, "Nach einem Fehler noch einmal");
      await Tp.lauf(vor(28));
      assert.deepStrictEqual(dms.map(([id]) => id), ["81", "81"], "Danach nie wieder, und nur wer betroffen ist");
      assert.match(dms[1][1], /Fahrer 7.*P3.*Fahrer 7.*schnellste Runde.*tippspiel\?serie=gt3&rennen=r1/s);
      assert.strictEqual((await lies("81", vor(27))).mein.fehlt.length, 2);
      await assert.rejects(() => Tp.tippen(leute[0], tipp(1, 2, 7, 1), vor(26)), /startet nicht mehr/);
      await Tp.tippen(leute[0], tipp(1, 2, 3, 1, true), vor(25));

      await assert.rejects(() => Tp.tippen(leute[0], tipp(1, 2, 3, 1), START), /gesperrt/);
      await Tp.lauf(START + 60e3);
      sb.zeilen.delete(A.mitgliedPfad("gt3", "1", "GT3", "F1"));
      const gesperrt = await lies("81", START + 36e5);
      assert.ok(gesperrt.rennen.status === "laeuft" && gesperrt.rennen.gruppen[0].fahrer.some((f) => f.pid === pid(1)), "Nach dem Start bleibt das Feld stehen");

      const zeile = (i, platz, besteRunde) => ({ pid: pid(i), name: `Fahrer ${i}`, klasse: "offen", besteRunde, wertung: { platz, status: "OK" } });
      legen("liga/daten/tabellen/gt3.json", { rennen: [{ start: iso(START), ergebnisse: [{ fahrzeugId: 1, zeilen: [zeile(1, 1, 100), zeile(2, 2, 101), zeile(3, 3, 102)] }] }], klassen: [] });
      const fertig = await lies("81", START + 48 * 36e5, { rennen: "r1" });
      assert.strictEqual(fertig.rennen.status, "ausgewertet");
      assert.deepStrictEqual(fertig.tabelle.map((e) => [e.name, e.punkte, e.platz, e.ich]), [["Tom", 46, 1, true], ["Uli", 9, 2, false]]);
      assert.ok(!/"8[12]"/.test(JSON.stringify(fertig)), "Keine Discord-IDs in der Antwort");

      await D.rennenSpeichern("r1", { titel: "Spa", serie: "gt3", status: "abgesagt", datum: "2026-12-10", startzeit: "20:00", plaetze: 30 });
      const ohne = await lies("81", START + 48 * 36e5);
      assert.deepStrictEqual([ohne.tabelle.length, ohne.jokerBei], [0, ""], "Abgesagt: Punkte weg, Joker frei");

      await Tp.fahrerLoeschen("81");
      assert.deepStrictEqual([...sb.zeilen.keys()].filter((p) => p.startsWith("liga-tipps/") && p.endsWith("/81")), []);
      await Tp.rennenLoeschen("r1");
      assert.deepStrictEqual([...sb.zeilen.keys()].filter((p) => p.startsWith("liga-tipps/")), []);

      const post = async (headers, body) => { let c = 0; const r = { setHeader() {}, status(x) { c = x; return this; }, json() { return this; } }; await Tp({ method: "POST", headers, body }, r); return c; };
      assert.strictEqual(await post({ host: "a.de", origin: "https://b.de" }, {}), 403);
      assert.strictEqual(await post({ host: "a.de", origin: "https://a.de" }, { aktion: "tippen" }), 401);
    } finally {
      console.warn = warn;
      global.fetch = speicher;
      sb.ende();
      D.katalogVerwerfen();
      for (const k of Object.keys(env)) { if (alt[k] === undefined) delete process.env[k]; else process.env[k] = alt[k]; }
    }
  },
  "Tippkönig: nach dem Ende der Season festhalten, Rolle vergeben, nachziehen und löschen": async () => {
    const sb = supabaseAttrappe();
    const Tp = require("../api/_lib/liga-tippspiel");
    const env = { DISCORD_BOT_TOKEN: "t", DISCORD_GUILD_ID: "100", LIGA_ROLLE_INTERESSENT: "1", LIGA_ROLLE_FAHRER: "2" };
    const alt = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env);
    const speicher = global.fetch, rollen = [{ id: "100", name: "@everyone", permissions: "0", position: 0 }, { id: "50", name: "Bot", permissions: "8", position: 9, managed: true }], log = [];
    global.fetch = async (url, o = {}) => {
      const u = new URL(url);
      if (u.hostname !== "discord.com") return speicher(url, o);
      const p = u.pathname.replace("/api/v10", ""), m = o.method || "GET", ok = (x) => ({ ok: true, status: 200, json: async () => x });
      if (m === "GET") return ok(p === "/users/@me" ? { id: "77" } : p.endsWith("/roles") ? rollen : p.endsWith("/channels") ? [] : { roles: ["50"] });
      if (m === "POST" && p === "/guilds/100/roles") { const r = { id: "900", position: 1, ...JSON.parse(o.body) }; rollen.push(r); log.push(`neu ${r.name}`); return ok(r); }
      log.push(`${m} ${p}`);
      return ok({});
    };
    const pid = (i) => S.fahrerKennung(String(1000 + i));
    const legen = (pfad, inhalt, wann = START - 400 * 3600e3) => sb.zeilen.set(pfad, { pfad, inhalt: JSON.stringify(inhalt), geaendert: iso(wann) });
    const tabelle = (reihe) => legen("liga/daten/tabellen/gt3.json", { rennen: [{ start: iso(START), ergebnisse: [{ fahrzeugId: 1, zeilen: reihe.map((i, n) => ({ pid: pid(i), name: `F${i}`, klasse: "offen", besteRunde: 100 + n, wertung: { platz: n + 1, status: "OK" } })) }] }], klassen: [] });
    const serie = (zusatz) => D.serieSpeichern("gt3", { name: "GT3 Cup", typ: "liga", status: "beendet", ohneKlassen: true, fahrzeugklassen: ["GT3"], ...zusatz });
    const h = 3600e3;
    try {
      D.katalogVerwerfen();
      await D.rennenSpeichern("r1", { titel: "Spa", serie: "gt3", status: "geplant", datum: "2026-12-10", startzeit: "20:00", plaetze: 30 });
      for (let i = 1; i <= 7; i++) { legen(A.mitgliedPfad("gt3", String(i), "GT3", `F${i}`), 1); legen(`liga/fahrer/${i}.json`, { custId: String(1000 + i), iracingName: `F${i}`, nummer: i }); }
      const tipp = (id, reihe) => legen(Tp.tippPfad("gt3", "r1", id), { name: `T${id}`, p: { "gt3.offen": reihe.map(pid) }, r: {}, joker: false });
      tipp("81", [1, 2, 3]); tipp("82", [2, 1, 3]); tipp("83", [5, 6, 7]);
      tabelle([1, 2, 3, 4, 5, 6, 7]);
      for (const zusatz of [{ status: "laeuft" }, { testlauf: true }, { ohneTippspiel: true }]) { await serie(zusatz); await Tp.lauf(START + 48 * h); }
      assert.deepStrictEqual([log, (await Tp.koenige()).size], [[], 0], "Laufend, Testlauf oder abgeschaltet: kein Tippkönig");
      await serie();
      await Tp.lauf(START + 48 * h);
      assert.deepStrictEqual((await Tp.koenige()).get("gt3"), [{ name: "T81", platz: 1, punkte: 20, genau: 3 }, { name: "T82", platz: 2, punkte: 9, genau: 1 }], "Ohne Punkte kein Platz, keine Discord-IDs");
      const mitglied = (id) => `/guilds/100/members/${id}/roles/900`;
      assert.deepStrictEqual(log.splice(0), ["neu Tippkönig GT3 Cup", `PUT ${mitglied("81")}`]);
      await Tp.lauf(START + 60 * h);
      assert.deepStrictEqual(log, [], "Die Rolle kommt nur einmal");
      assert.deepStrictEqual([...await Tp.titel()], [["81", ["gt3"]]]);
      // Abzeichen im Profil und Symbol in der Tabelle der nächsten Season
      legen("liga/fahrer/81.json", { custId: "1081", iracingName: "Tina Tipp", nummer: 81 });
      const kat = await D.katalog(true);
      const Abz = require("../api/_lib/liga-abzeichen");
      const tabellen = new Map([["gt3", { rennen: [{ start: iso(START) }], klassen: [] }]]);
      const abz = (tippTitel, serien = kat.serien) => Abz.berechne({ serien, tabellen, pid: pid(81), tippTitel }).erhalten.map((e) => [e.id, e.anzahl, e.details]);
      assert.deepStrictEqual(abz(new Set(["gt3"])), [["tippkoenig", 1, ["GT3 Cup"]]], "Auch ohne eigenes Rennen");
      assert.deepStrictEqual(abz(new Set()), []);
      assert.deepStrictEqual(abz(new Set(["gt3"]), kat.serien.map((x) => ({ ...x, ohneTippspiel: true }))), []);
      await D.serieSpeichern("s2", { name: "S2", typ: "liga", status: "laeuft", ohneKlassen: true, fahrzeugklassen: ["GT3"] });
      await D.rennenSpeichern("s2r1", { titel: "Imola", serie: "s2", status: "geplant", datum: "2026-12-10", startzeit: "20:00", plaetze: 30 });
      sb.zeilen.set("liga/daten/tabellen/s2.json", { ...sb.zeilen.get("liga/daten/tabellen/gt3.json"), pfad: "liga/daten/tabellen/s2.json" });
      for (let i = 1; i <= 7; i++) legen(A.mitgliedPfad("s2", String(i), "GT3", `F${i}`), 1);
      for (const id of ["81", "82"]) legen(Tp.tippPfad("s2", "s2r1", id), { name: `T${id}`, p: { "gt3.offen": [pid(1)] }, r: {} });
      const zweite = await Tp.lesen({ query: { serie: "s2" } }, { id: "82", name: "T82" }, START + 48 * h);
      assert.deepStrictEqual(zweite.tabelle.map((e) => [e.name, e.titel]), [["T81", ["GT3 Cup"]], ["T82", []]]);
      const erste = await Tp.lesen({ query: { serie: "gt3" } }, { id: "82", name: "T82" }, START + 48 * h);
      assert.ok(erste.tabelle.every((e) => !e.titel.length), "Der Titel der gezeigten Season steht nicht doppelt da");
      await Tp.rennenLoeschen("s2r1");
      // Ein Urteil dreht das Ergebnis: Die Rolle wandert mit
      tabelle([2, 1, 3, 4, 5, 6, 7]);
      await Tp.lauf(START + 70 * h);
      assert.deepStrictEqual(log.splice(0), [`PUT ${mitglied("82")}`, `DELETE ${mitglied("81")}`]);
      assert.strictEqual((await Tp.koenige()).get("gt3")[0].name, "T82");
      // Alte Tipps verfallen, die Hall of Fame bleibt
      await Tp.aufraeumen(START + 500 * 24 * h);
      assert.strictEqual([...sb.zeilen.keys()].filter((p) => p.startsWith("liga-tipps/tipp/")).length, 0);
      await Tp.lauf(START + 500 * 24 * h);
      assert.strictEqual((await Tp.koenige()).get("gt3").length, 2);
      await Tp.fahrerLoeschen("82");
      assert.deepStrictEqual((await Tp.koenige()).get("gt3").map((e) => e.name), ["T81"]);
      await Tp.serieLoeschen("gt3");
      assert.strictEqual((await Tp.koenige()).size, 0);
    } finally {
      global.fetch = speicher;
      sb.ende();
      D.katalogVerwerfen();
      for (const k of Object.keys(env)) { if (alt[k] === undefined) delete process.env[k]; else process.env[k] = alt[k]; }
    }
  },
  "Manipuliertes Cookie wird abgelehnt": () => {
    const r = res();
    S.createLigaSession(r, { id: "1", name: "A" });
    const [p, s] = wert(r).split(".");
    const falsch = Buffer.from(JSON.stringify({ id: "2", exp: 9e9 })).toString("base64url");
    assert.strictEqual(S.getLigaSession(anfrage("dpm_liga", `${falsch}.${s}`)), null);
    assert.ok(p);
  },
};

(async () => {
  let fehler = 0;
  for (const [name, fn] of Object.entries(tests)) {
    try { await fn(); console.log(`ok    ${name}`); } catch (e) { fehler++; console.log(`FEHLER ${name}\n      ${e.message}`); }
  }
  console.log(`\n${Object.keys(tests).length - fehler} von ${Object.keys(tests).length} Tests bestanden`);
  process.exit(fehler ? 1 : 0);
})();
