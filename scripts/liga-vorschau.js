// Lokale Liga-Demo zum Testen: echte Liga-Handler aus dem Repo, alle Daten nur im Arbeitsspeicher.
// Supabase und Discord sind abgefangen (Discord-Nachrichten landen im Log). Ein Neustart setzt alles zurück.
//
// Start:   node scripts/liga-vorschau.js        → http://localhost:8146/  (Übersicht aller Demo-Seiten)
// Anmelden als Testnutzer (setzt das Cookie und leitet weiter):
//   /login?als=anna     Stammfahrerin im GT3 Sprint Cup, Report offen, Formula-iRating, bei Garage 61 gemeldet (ohne „Erste Schritte“)
//   /login?als=ben      Fahrer ohne Season, Chef von „Night Racers“, kein Formula-iRating
//   /login?als=carla    Fahrerin im GT3 Sprint Cup und bei Night Racers
//   /login?als=neu      Discord-Konto ohne Fahrerprofil (Registrierung testen)
//   /login?als=steward  Steward im Cockpit
//   /login?als=leitung  Rennleitung im Cockpit
// Alle Namen und Ergebnisse sind erfunden.
//
// Online läuft dieselbe Demo als eigenes Vercel-Projekt (Ordner demo/), getrennt von der echten Liga.
// Dort braucht es den geheimen Link …/?zugang=<DEMO_ZUGANG>; danach merkt sich der Browser den Zugang.
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const WURZEL = path.join(__dirname, "..");
const PORT = Number(process.env.PORT || 8146);

Object.assign(process.env, {
  SESSION_SECRET: "vorschau-geheimnis-mit-mindestens-32-zeichen!!", SUPABASE_URL: "https://projekt.supabase.co/", SUPABASE_SECRET_KEY: "sb_secret_test",
  DISCORD_BOT_TOKEN: "x", GARAGE61_TOKEN: "demo", DISCORD_GUILD_ID: "1", LIGA_ROLLE_INTERESSENT: "2", LIGA_ROLLE_FAHRER: "3", LIGA_DISCORD_WEBHOOK_TEAM: "https://discord.com/api/webhooks/test/team",
  LIGA_ADMIN_ROLE_IDS: "10", LIGA_STEWARD_ROLE_IDS: "11",
});

/* ---------- Supabase-Attrappe wie in den Tests, Discord wird nur mitgeschrieben ---------- */
const zeilen = new Map();
const echterFetch = global.fetch; // nur für das Titelbild der Live-Seite
const demoRollen = [{ id: "10", name: "Rennleitung", position: 8, permissions: "8" }, { id: "11", name: "Steward", position: 7, permissions: "0" }, { id: "12", name: "Community", position: 2, permissions: "0" }, { id: "13", name: "Liga-Bot", position: 9, permissions: "8", managed: true }];
global.fetch = async (url, o = {}) => {
  const u = new URL(url);
  // Garage 61: kleine erfundene Fahrzeugliste für die automatische Fahrzeugwahl
  if (u.hostname === "garage61.net" && u.pathname.endsWith("/cars")) {
    const namen = ["Acura ARX-06 GTP", "Acura NSX GT3 EVO 22", "Aston Martin Valkyrie AMR-LMH", "Aston Martin Vantage GT3 EVO", "Aston Martin Vantage GT4", "Audi R8 LMS EVO II GT3", "Audi R8 LMS GT3", "BMW M Hybrid V8 (Evo)", "BMW M4 G82 GT4 EVO", "BMW M4 GT3 EVO", "Cadillac V-Series.R GTP", "Chevrolet Corvette Z06 GT3.R", "Dallara P217", "Ferrari 296 GT3", "Ferrari 488 GT3", "Ferrari 488 GT3 Evo 2020", "Ferrari 499P", "Ford Mustang GT3", "Ford Mustang GT4", "Lamborghini Huracán GT3 EVO", "Lamborghini Temerario GT3", "Ligier JS P320", "McLaren 570S GT4", "McLaren 720S GT3 EVO", "Mercedes-AMG GT3 2020", "Mercedes-AMG GT4", "Mazda MX-5 Cup", "Porsche 718 Cayman GT4 Clubsport MR", "Porsche 911 GT3 Cup (992)", "Porsche 911 GT3 R (992)", "Porsche 963 GTP"];
    return { ok: true, status: 200, json: async () => ({ items: namen.map((name, i) => ({ id: i + 1, name })) }), text: async () => "" };
  }
  // Discord: Rollen und Mitglieder für die Karte „Zugriff auf die Rennleitung“ (erfundene Namen)
  if (u.hostname === "discord.com" && u.pathname.endsWith("/guilds/1/roles")) {
    if (o.method === "POST") { const r = { ...JSON.parse(o.body), id: String(900000 + demoRollen.length), position: 1 }; demoRollen.push(r); console.log(`[DISCORD] Neue Rolle ${r.name}`); return { ok: true, status: 200, json: async () => r }; }
    return { ok: true, status: 200, json: async () => demoRollen };
  }
  if (u.hostname === "discord.com" && u.pathname.endsWith("/guilds/1/channels")) return { ok: true, status: 200, json: async () => [] };
  if (u.hostname === "discord.com" && u.pathname.endsWith("/users/@me")) return { ok: true, status: 200, json: async () => ({ id: "555555555555555555" }) };
  if (u.hostname === "discord.com" && u.pathname.endsWith("/members/555555555555555555")) return { ok: true, status: 200, json: async () => ({ roles: ["13"], joined_at: "2026-01-01T00:00:00.000Z" }) };
  if (u.hostname === "discord.com" && !o.method && /\/members\/[89]{18}$/.test(u.pathname)) return { ok: true, status: 200, json: async () => ({ roles: [u.pathname.endsWith("8") ? "11" : "10"] }) };
  if (u.hostname === "discord.com" && /\/members\/\d+\/roles\/\d+$/.test(u.pathname)) console.log(`[DISCORD] ${o.method} ${u.pathname.split("/guilds/1")[1]}`);
  if (u.hostname === "discord.com" && u.pathname.endsWith("/guilds/1/members")) {
    const m = (id, name, roles, bot) => ({ user: { id, username: name.toLowerCase().replace(/\s/g, ""), global_name: name, avatar: null, ...(bot ? { bot: true } : {}) }, nick: null, roles });
    return { ok: true, status: 200, json: async () => [m("999999999999999999", "Rennleitung Test", ["10", "12"]), m("777777777777777777", "Lisa Beispiel", ["10", "11"]), m("888888888888888888", "Steward Test", ["11", "12"]), m("666666666666666666", "Tom Muster", ["12"]), m("555555555555555555", "Liga-Bot", ["10"], true)] };
  }
  if (u.hostname !== "projekt.supabase.co") {
    if (o.body) { try { const b = JSON.parse(o.body); if (b.content || b.embeds) console.log(`[DISCORD] ${u.pathname} ${b.content ? `→ ${b.content}` : `→ Karte: ${b.embeds[0].title}`}`); } catch (e) { /* kein JSON */ } }
    return { ok: true, status: 200, json: async () => ({ id: "kanal" }), text: async () => "{}", arrayBuffer: async () => new ArrayBuffer(0) };
  }
  const m = o.method || "GET";
  const pfad = u.searchParams.get("pfad") || "";
  const auswahl = (liste) => { const sp = (u.searchParams.get("select") || "pfad").split(","); return liste.map((z) => Object.fromEntries(sp.map((s) => [s, z[s]]))); };
  const jetzt = () => new Date().toISOString();
  if (m === "POST" && String(o.headers.prefer).includes("ignore-duplicates")) {
    const neu = JSON.parse(o.body).filter((z) => !zeilen.has(z.pfad)).map((z) => ({ geaendert: jetzt(), ...z }));
    neu.forEach((z) => zeilen.set(z.pfad, z));
    return { ok: true, status: 201, json: async () => auswahl(neu) };
  }
  if (m === "POST") { for (const z of JSON.parse(o.body)) zeilen.set(z.pfad, { geaendert: jetzt(), ...z }); return { ok: true, status: 201, json: async () => [] }; }
  if (m === "PATCH") {
    const z = zeilen.get(pfad.slice(3));
    const passt = z && "eq." + z.geaendert === u.searchParams.get("geaendert");
    if (passt) zeilen.set(z.pfad, { ...z, ...JSON.parse(o.body) });
    return { ok: true, status: 200, json: async () => auswahl(passt ? [zeilen.get(z.pfad)] : []) };
  }
  if (m === "DELETE") { [...pfad.slice(4, -1).matchAll(/"((?:[^"\\]|\\.)*)"/g)].forEach((x) => zeilen.delete(x[1].replace(/\\(.)/g, "$1"))); return { ok: true, status: 204, json: async () => [] }; }
  let treffer = [...zeilen.values()].sort((a, b) => a.pfad.localeCompare(b.pfad));
  if (pfad.startsWith("eq.")) treffer = treffer.filter((z) => z.pfad === pfad.slice(3));
  if (pfad.startsWith("like.")) { const vorn = pfad.slice(5, -1).replace(/\\(.)/g, "$1"); treffer = treffer.filter((z) => z.pfad.startsWith(vorn)); }
  const start = Number(u.searchParams.get("offset") || 0);
  const stueck = treffer.slice(start, start + Number(u.searchParams.get("limit") || 1000));
  return { ok: true, status: 200, json: async () => auswahl(stueck) };
};

const liga = require(path.join(WURZEL, "api", "liga.js"));
const S = require(path.join(WURZEL, "api", "_lib", "session.js"));
const B = require(path.join(WURZEL, "api", "_lib", "blob.js"));
const D = require(path.join(WURZEL, "api", "_lib", "liga-daten.js"));
const A = require(path.join(WURZEL, "api", "_lib", "liga-anmeldung.js"));
const P = require(path.join(WURZEL, "api", "_lib", "liga-profil.js"));
const T = require(path.join(WURZEL, "api", "_lib", "liga-teams.js"));
const R = require(path.join(WURZEL, "api", "_lib", "liga-reports.js"));

/* ---------- Testdaten ---------- */
let saat = 31; // fester Zufall: jeder Start ergibt dieselben Ergebnisse
const zufall = () => ((saat = (saat * 16807) % 2147483647) - 1) / 2147483646;
const HEUTE = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const tag = (n) => D.datumPlus(HEUTE, n);
const isoStart = (datum, zeit) => new Date(A.berlinNachUtc(datum, zeit)).toISOString();
const vorTagen = (t) => new Date(Date.now() - t * 864e5).toISOString();
const json = (pfad, d) => B.blobPut(pfad, JSON.stringify(d), "application/json");

// Testnutzer zum Anmelden. Anna, Ben und Carla haben ein Profil, „neu“ nicht.
const NUTZER = {
  // Anna hat sich schon beim Garage-61-Team gemeldet, deshalb sieht sie „Deine ersten Schritte“ nicht mehr
  anna: { id: "111111111111111111", name: "Anna", profil: { iracingName: "Anna Racer", custId: "100001", irating: 2100, iratingFormula: 1900, nummer: 12, land: "DE", g61Anfrage: vorTagen(3) } },
  ben: { id: "222222222222222222", name: "Ben", profil: { iracingName: "Ben Neu", custId: "100002", irating: 1800, iratingFormula: null, nummer: 7, land: "AT" } },
  carla: { id: "333333333333333333", name: "Carla", profil: { iracingName: "Carla Fast", custId: "100003", irating: 3600, iratingFormula: 3100, nummer: 21, land: "CH" } },
  neu: { id: "444444444444444444", name: "Neuling" },
};
const COCKPIT = { steward: { id: "888888888888888888", name: "Steward Test", rolle: "steward" }, leitung: { id: "999999999999999999", name: "Rennleitung Test", rolle: "leitung" } };

// Erfundenes Starterfeld
const FELD = [
  ["Lukas Brandt", 3120, 2400, 77, "de"], ["Jonas Keller", 2890, null, 18, "de"], ["Marco Vitale", 2710, 2600, 27, "it"], ["Tim Hoffmann", 2560, null, 4, "de"],
  ["Niklas Sommer", 2440, 1800, 19, "at"], ["Felix Wagner", 2310, null, 33, "de"], ["Sven Larsen", 2180, 2050, 55, "dk"], ["David Krüger", 2050, null, 8, "de"],
  ["Pieter de Vries", 1920, 1500, 71, "nl"], ["Max Becker", 1810, null, 22, "de"], ["Jan Novak", 1700, 1650, 44, "cz"], ["Paul Richter", 1610, null, 13, "de"],
  ["Leon Schulz", 1480, 1200, 88, "de"], ["Tobias Graf", 1390, null, 61, "ch"], ["Erik Lindqvist", 1300, 1400, 9, "se"], ["Moritz Fuchs", 1210, null, 17, "de"],
].map(([iracingName, irating, iratingFormula, nummer, land], i) => ({ id: `9${910001 + i}`, name: iracingName.split(" ")[0], profil: { iracingName, custId: String(910001 + i), irating, iratingFormula, nummer, land } }));
const FAHRER = [NUTZER.anna, NUTZER.ben, NUTZER.carla, ...FELD];
const staerke = new Map(FAHRER.map((f) => [f.profil.custId, f.profil.irating / 1000 + zufall() * 0.6]));
// Zusätzliche PRO-Fahrer für die Multiclass-Season. Feste Stärke, damit die übrigen Demo-Ergebnisse gleich bleiben.
const FELD_PRO = [["Oskar Reuter", 3480, 23], ["Hannes Vogt", 2740, 41], ["Nico Albers", 3610, 5], ["Milan Horak", 3270, 64], ["Robin Stark", 2980, 91], ["Jakob Thiel", 2840, 36], ["Ole Petersen", 2650, 52], ["Finn Maurer", 2530, 70]]
  .map(([iracingName, irating, nummer], i) => ({ id: `9${910101 + i}`, name: iracingName.split(" ")[0], profil: { iracingName, custId: String(910101 + i), irating, iratingFormula: null, nummer, land: "de" } }));
FELD_PRO.forEach((f) => { FAHRER.push(f); staerke.set(f.profil.custId, f.profil.irating / 1000 + 0.3); });
const nach = (cust) => FAHRER.find((f) => f.profil.custId === cust);
const person = (f) => ({ discordId: f.id, name: f.profil.iracingName, cust: f.profil.custId });

const serie = (e) => D.pruefeSerie({
  kategorie: "Sports_Car", punkte: [30, 26, 23, 21, 19, 17, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2], punkteDanach: 1, bonusPole: 1, bonusSchnellsteRunde: 1,
  mindestRundenProzent: 75, anmeldeschlussMinuten: 60, reportStunden: 24, einspruchStunden: 48, uebertragung: "",
  klassen: [{ name: "Pro", min: 2500, max: "" }, { name: "Pro-Am", min: 1500, max: 2499 }, { name: "Am", min: 0, max: 1499 }], ...e,
});
const SERIEN = {
  "gt3-sprint": serie({ name: "GT3 Sprint Cup", saison: "Saison 1", status: "laeuft", farbe: "rot", fahrzeugklassen: ["GT3"], rennenGesamt: 8, gewerteteRennen: 7, strafpunkteGrenze: 10,
    klassen: [{ name: "Pro", min: 2500, max: "", farbe: "lila" }, { name: "Pro-Am", min: 1500, max: 2499 }, { name: "Am", min: 0, max: 1499 }],
    uebertragung: "https://www.twitch.tv/beispielkanal",
    beschreibung: "Acht Sprintrennen auf den Klassikern Europas, gewertet in Pro, Pro-Am und Am. Läuft gerade, fünf Rennen sind gefahren." }),
  // So ist Season 1 geplant: GT3 und GT4 im selben Rennen, je PRO und AM nach iRating, Punkte nach Reglement 1.3.1, Kapitel 4
  "multiclass-s1": serie({ name: "Multiclass Season 1", saison: "Season 1", status: "laeuft", farbe: "gelb", fahrzeugklassen: ["GT3", "GT4"], rennenGesamt: 8, gewerteteRennen: 7, mindestRundenProzent: 60, mindestStarter: 5, strafpunkteGrenze: 12,
    nachReglement: true, punkte: [30, 27, 24, 22, 20, 18, 16, 14, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], punkteGesamt: Array.from({ length: 20 }, (_, i) => 20 - i), punkteDanach: 0, klassen: [{ name: "PRO", min: 2500, max: "" }, { name: "AM", min: 0, max: 2499 }],
    beschreibung: "Beispiel für die nächste Liga: GT3 und GT4 fahren zusammen, gewertet wird getrennt in PRO und AM nach iRating. Vier Rennen sind gefahren." }),
  "gt4-cup": serie({ name: "GT4 Cup", saison: "Saison 1", status: "anmeldung", farbe: "blau", fahrzeugklassen: ["GT4"], rennenGesamt: 6, gewerteteRennen: 6, freieWechsel: 1,
    modelle: "BMW M4 G82 GT4\nPorsche 718 Cayman GT4 Clubsport MR\nMercedes-AMG GT4\nAston Martin Vantage GT4",
    beschreibung: "Einsteigerserie im GT4 mit Fahrzeugwahl. Die Anmeldung ist offen." }),
  "formula-cup": serie({ name: "Formula Cup", saison: "Saison 1", status: "anmeldung", farbe: "lila", kategorie: "Formula", fahrzeugklassen: ["Formula"], rennenGesamt: 6, gewerteteRennen: 5,
    klassen: [{ name: "Pro", min: 2000, max: "", farbe: "orange" }, { name: "Am", min: 0, max: 1999, farbe: "tuerkis" }],
    beschreibung: "Formelserie, eingestuft nach Formula-iRating. Ohne Formula-iRating im Profil ist keine Anmeldung möglich." }),
  "gt3-pro": serie({ name: "GT3 Pro Invitational", saison: "Saison 1", status: "anmeldung", farbe: "gelb", fahrzeugklassen: ["GT3"], rennenGesamt: 4, gewerteteRennen: 4, ohneKlassen: true,
    aufAnfrage: true, voraussetzungen: "Teilnahme nur auf Einladung, iRating ab 2.500.", beschreibung: "Private Season: Beitritt nur nach Freigabe durch die Rennleitung." }),
  // Beendete Season für Archiv und Hall of Fame
  "herbst-cup": serie({ name: "GT3 Herbst Cup", saison: "Saison 0", status: "beendet", farbe: "tuerkis", fahrzeugklassen: ["GT3"], rennenGesamt: 4, gewerteteRennen: 4,
    beschreibung: "Die erste Season der Liga, abgeschlossen nach vier Rennen." }),
  "6h-nuerburgring": serie({ name: "6h Nürburgring", typ: "event", eventReihe: "6h Nürburgring", status: "anmeldung", farbe: "gruen", fahrzeugklassen: ["GT3", "GT4"], rennenGesamt: 1, gewerteteRennen: 1, ohneKlassen: true,
    beschreibung: "Langstrecken-Event auf der Nordschleifen-Kombination." }),
  "6h-nuerburgring-2025": serie({ name: "6h Nürburgring 2025", typ: "event", eventReihe: "6h Nürburgring", status: "beendet", farbe: "gruen", fahrzeugklassen: ["GT3"], rennenGesamt: 1, gewerteteRennen: 1, ohneKlassen: true,
    beschreibung: "Die erste Ausgabe des Langstrecken-Events." }),
};

const STRECKEN = [["Spa", "Circuit de Spa-Francorchamps", 1373000], ["Monza", "Autodromo Nazionale Monza", 1068000], ["Red Bull Ring", "Red Bull Ring", 885000], ["Zandvoort", "Circuit Zandvoort", 951000],
  ["Imola", "Autodromo Enzo e Dino Ferrari", 1011000], ["Silverstone", "Silverstone Circuit", 1182000], ["Nürburgring", "Nürburgring Grand-Prix-Strecke", 1146000], ["Barcelona", "Circuit de Barcelona-Catalunya", 1052000]];
const HINWEISE = {
  "Circuit de Spa-Francorchamps": "**Track Limits:** Ausgang Raidillon (Eau Rouge) und Bus Stop. Alle vier Räder jenseits der weißen Linie gelten als Verstoß, iRacing zählt mit.\n\n**Boxeneinfahrt:** Die durchgezogene Linie vor der Bus Stop nicht überfahren.\n\n**Start:** Rolling Start, Überholen erst nach der Startlinie.",
  "Autodromo Nazionale Monza": "**Track Limits:** Ausgang Ascari und Parabolica (Alboreto). Die Kerbs innen in der ersten Schikane nicht abkürzen.\n\n**Boxenausfahrt:** Bis Curva Grande rechts der weißen Linie bleiben.\n\n**Erste Runde:** In der ersten Schikane gilt besondere Vorsicht, Kollisionen dort werden strenger bewertet.",
};
const basis = { startzeit: "20:00", plaetze: 30, training: "60 Min", qualifying: "15 Min", renndauer: "45 Min", wetter: "Dynamisch, trocken", fahrzeuge: "GT3", passwort: "demo",
  briefing: "**Ablauf:** Training, Qualifying, Rennen.\n\n**Regeln:** Es gilt das Reglement der Darkline Simracing Series." };
// GT3: fünf Rennen gefahren (wöchentlich, das letzte vor zwei Tagen und damit noch vorläufig), drei folgen
const RENNEN = {
  ...Object.fromEntries(STRECKEN.map(([kurz, strecke], i) => [`gt3-r${i + 1}`, { ...basis, serie: "gt3-sprint", titel: `Rennen ${i + 1} · ${kurz}`, datum: tag(-2 - 7 * (4 - i)), strecke }])),
  ...Object.fromEntries(STRECKEN.map(([kurz, strecke], i) => [`multi-r${i + 1}`, { ...basis, serie: "multiclass-s1", titel: `Rennen ${i + 1} · ${kurz}`, datum: tag(-4 - 7 * (3 - i)), strecke, plaetze: 60, training: "70 Min", qualifying: "40 Min", renndauer: "65 Min", fahrzeuge: "GT3 und GT4" }])),
  ...Object.fromEntries([3, 4, 5, 6, 7, 0].map((s, i) => [`gt4-r${i + 1}`, { ...basis, serie: "gt4-cup", titel: `Rennen ${i + 1} · ${STRECKEN[s][0]}`, datum: tag(18 + 14 * i), strecke: STRECKEN[s][1], startzeit: "19:30", renndauer: "30 Min", fahrzeuge: "GT4" }])),
  ...Object.fromEntries([0, 1, 5, 7, 4, 2].map((s, i) => [`formula-r${i + 1}`, { ...basis, serie: "formula-cup", titel: `Rennen ${i + 1} · ${STRECKEN[s][0]}`, datum: tag(10 + 7 * i), strecke: STRECKEN[s][1], startzeit: "21:00", renndauer: "30 Min", fahrzeuge: "Super Formula Lights" }])),
  ...Object.fromEntries([1, 6, 3, 0].map((s, i) => [`pro-r${i + 1}`, { ...basis, serie: "gt3-pro", titel: `Rennen ${i + 1} · ${STRECKEN[s][0]}`, datum: tag(12 + 14 * i), strecke: STRECKEN[s][1] }])),
  ...Object.fromEntries([2, 3, 4, 6].map((s, i) => [`herbst-r${i + 1}`, { ...basis, serie: "herbst-cup", titel: `Rennen ${i + 1} · ${STRECKEN[s][0]}`, datum: tag(-120 + 7 * i), strecke: STRECKEN[s][1] }])),
  "6h-2026": { ...basis, serie: "6h-nuerburgring", titel: "6h Nürburgring", datum: tag(40), strecke: "Nürburgring Kombination", startzeit: "14:00", plaetze: 60, training: "120 Min", qualifying: "30 Min", renndauer: "6 Std", fahrzeuge: "GT3 und GT4" },
  "6h-2025": { ...basis, serie: "6h-nuerburgring-2025", titel: "6h Nürburgring", datum: tag(-330), strecke: "Nürburgring Kombination", startzeit: "14:00", plaetze: 60, renndauer: "6 Std" },
};

// Übertragung je Rennen: Rennen 6 mit Kommentatoren über den Season-Kanal, Rennen 7 ohne Stream, das 6h-Event auf YouTube
Object.assign(RENNEN["gt3-r6"], { broadcaster: "Lisa & Tom" });
Object.assign(RENNEN["gt3-r7"], { ohneUebertragung: true });
Object.assign(RENNEN["6h-2026"], { uebertragung: "https://www.youtube.com/@beispielkanal", broadcaster: "Darkline Broadcast-Team" });

// Erfundenes Rennergebnis im gespeicherten Format (wie nach dem Einlesen der iRacing-Datei)
function ergebnis(rennen, nr, runden, rundenzeit, feld) {
  const reihe = feld.map((f) => ({ f, tempo: staerke.get(f.profil.custId) + zufall() * 1.4 })).sort((a, b) => b.tempo - a.tempo);
  const start = [...reihe].sort((a, b) => staerke.get(b.f.profil.custId) + zufall() - (staerke.get(a.f.profil.custId) + zufall()));
  const ausfall = new Set(reihe.filter(() => zufall() < 0.07).map((x) => x.f.profil.custId));
  let abstand = 0;
  const liste = reihe.map(({ f }, i) => {
    abstand += i ? Math.round((1.5 + zufall() * 5) * 10000) : 0;
    const raus = ausfall.has(f.profil.custId);
    const gefahren = raus ? Math.floor(runden * (0.2 + zufall() * 0.5)) : runden - (abstand > rundenzeit ? 1 : 0);
    return { f, gefahren, raus, abstand: gefahren === runden ? abstand : -1 };
  }).sort((a, b) => b.gefahren - a.gefahren || (a.abstand < 0) - (b.abstand < 0) || a.abstand - b.abstand);
  return {
    id: String(80000000 + nr), start: isoStart(rennen.datum, rennen.startzeit), strecke: rennen.strecke, variante: "Grand Prix", kategorie: "sports_car", offiziell: false, warnungen: [],
    fahrer: liste.map(({ f, gefahren, raus, abstand: ab }, i) => ({
      cust: f.profil.custId, name: f.profil.iracingName, irating: f.profil.irating, fahrzeugklasseId: "2708", fahrzeugklasseName: "GT3 Class", klassenAbstand: ab,
      gesamt: i + 1, start: start.findIndex((x) => x.f === f) + 1, runden: gefahren, besteRunde: Math.round(rundenzeit * (1 + (3.4 - staerke.get(f.profil.custId)) * 0.006 + zufall() * 0.004)),
      incidents: Math.floor(zufall() * (raus ? 12 : 7)), disqualifiziert: false,
    })),
  };
}

// GT3 und GT4 in einem Rennen: erst alle GT3, dahinter die GT4, jede Klasse mit eigenem Abstand zum Klassensieger
function ergebnisMulti(rennen, nr, rundenzeit, gt3, gt4) {
  const a = ergebnis(rennen, nr, 40, rundenzeit, gt3);
  const b = ergebnis(rennen, nr, 37, Math.round(rundenzeit * 1.09), gt4);
  const hinten = b.fahrer.map((f) => ({ ...f, fahrzeugklasseId: "4048", fahrzeugklasseName: "GT4", gesamt: f.gesamt + a.fahrer.length, start: f.start + a.fahrer.length }));
  return { ...a, fahrer: [...a.fahrer, ...hinten] };
}

async function fuellen() {
  // Fahrerprofile: privat (liga/fahrer) und öffentlich (liga/fahrerprofile) wie beim Speichern im Fahrerbereich
  for (const f of FAHRER) {
    const extras = { nummer: f.profil.nummer, land: f.profil.land, team: "", kanal: "", zeigeBild: false, uebersicht: true };
    const profil = { ...f.profil, ...extras, discordId: f.id, gespeichert: vorTagen(30) };
    await P.speichern({ id: f.id, avatar: "" }, profil, extras);
    await json(A.profilPfad(f.id), profil);
  }

  // Streckenbibliothek: Spa und Monza mit Fahrerhinweisen, die anderen ohne
  const bibliothek = {};
  for (const [, name] of STRECKEN) {
    const id = D.slug(`${name} Grand Prix`);
    await D.streckeSpeichern(id, D.pruefeStrecke({ name, variante: "Grand Prix", hinweise: HINWEISE[name] || "" }));
    bibliothek[name] = id;
  }

  // Titelbild der Übersicht wie auf der Live-Seite, damit Banner und Effekte gleich aussehen. Ohne Netz bleibt das Teamfoto.
  try {
    const live = await echterFetch("https://darklineperformance.de/api/liga?r=oeffentlich", { signal: AbortSignal.timeout(5000) }).then((r) => r.json());
    if (live.kopfbildVersion) {
      const bild = await echterFetch(`https://darklineperformance.de/api/liga?r=bild&k=uebersicht&v=${live.kopfbildVersion}`, { signal: AbortSignal.timeout(10000) });
      if (!bild.ok) throw new Error(`Bild: ${bild.status}`);
      await D.bildSpeichern("uebersicht", Buffer.from(await bild.arrayBuffer()));
      await D.einstellungenSpeichern({ kopfbildVersion: live.kopfbildVersion });
      console.log("Titelbild von der Live-Seite übernommen.");
    }
  } catch (e) { console.log(`Titelbild der Live-Seite nicht geladen (${e.message}), Demo nutzt das Teamfoto.`); }

  // Seasons und Rennen (Rennen auf Bibliotheksstrecken sind verknüpft und bringen deren Hinweise mit)
  for (const [id, s] of Object.entries(SERIEN)) await D.serieSpeichern(id, s);
  for (const [id, r] of Object.entries(RENNEN)) await D.rennenSpeichern(id, { ...D.pruefeRennen(r, Object.keys(SERIEN)), streckeId: bibliothek[r.strecke] || "" });

  // Stammfahrer: GT3 Sprint mit Anna, Carla und 14 aus dem Feld; GT4 schon 6 Meldungen (Ben ist frei zum Testen)
  const melden = (serieId, f, klasse) => B.blobPut(A.mitgliedPfad(serieId, f.id, klasse, f.profil.iracingName), "1", "text/plain");
  const gt3Feld = [NUTZER.anna, NUTZER.carla, ...FELD.slice(0, 14)];
  for (const f of gt3Feld) await melden("gt3-sprint", f, "GT3");
  for (const f of FELD.slice(8, 14)) await melden("gt4-cup", f, "GT4");
  for (const f of FELD.filter((x) => x.profil.iratingFormula).slice(0, 5)) await melden("formula-cup", f, "Formula");
  for (const f of FELD.slice(0, 4)) await melden("gt3-pro", f, "GT3");
  for (const f of [NUTZER.carla, ...FELD.slice(0, 8)]) await B.blobPut(A.anmeldungPfad("6h-2026", f.id, "GT3", f.profil.iracingName), "1", "text/plain");

  // Ergebnisse GT3 (fünf Rennen) und 6h 2025, dazu eine Strafe aus einem Report
  const rennenListe = Object.entries(RENNEN).map(([id, r]) => ({ id, ...r }));
  const gt3Ergebnisse = [0, 1, 2, 3, 4].map((i) => ergebnis(RENNEN[`gt3-r${i + 1}`], i + 1, 24, STRECKEN[i][2], gt3Feld.filter((f, j) => (j + i) % 9 !== 4)));
  for (const e of gt3Ergebnisse) await D.ergebnisSpeichern("gt3-sprint", e);
  const opfer = FELD[5];
  await D.privatSchreiben("gt3-sprint", { einstufung: {}, strafen: [{ id: "s1", reportId: "r3", rennen: gt3Ergebnisse[2].id, cust: opfer.profil.custId, name: opfer.profil.iracingName, punkte: 3, grund: "Vermeidbare Kollision" }] });
  await D.tabelleNeu("gt3-sprint", SERIEN["gt3-sprint"], gt3Ergebnisse, rennenListe);
  const alt = ergebnis(RENNEN["6h-2025"], 9, 142, 1410000, [NUTZER.carla, ...FELD.slice(0, 12)]);
  await D.ergebnisSpeichern("6h-nuerburgring-2025", alt);
  await D.tabelleNeu("6h-nuerburgring-2025", SERIEN["6h-nuerburgring-2025"], [alt], rennenListe);

  // Multiclass Season 1: GT3 und GT4 mit je sechs PRO und sechs AM, vier Rennen gefahren
  const multi = { GT3: [...FELD.slice(0, 4), ...FELD_PRO.slice(0, 2), ...FELD.slice(4, 10)], GT4: [...FELD_PRO.slice(2), ...FELD.slice(10, 16)] };
  for (const [klasse, feld] of Object.entries(multi)) for (const f of feld) await melden("multiclass-s1", f, klasse);
  const multiErgebnisse = [0, 1, 2, 3].map((i) => ergebnisMulti(RENNEN[`multi-r${i + 1}`], 21 + i, STRECKEN[i][2], multi.GT3, multi.GT4));
  // Der Letzte aus GT3 fehlt im vierten Rennen, er hat damit seine Rennsperre abgesessen
  const letzte = multiErgebnisse[3].fahrer.filter((x) => multi.GT3.some((f) => f.profil.custId === x.cust)).sort((a, b) => a.gesamt - b.gesamt).pop();
  multiErgebnisse[3].fahrer = multiErgebnisse[3].fahrer.filter((x) => x !== letzte);
  for (const e of multiErgebnisse) await D.ergebnisSpeichern("multiclass-s1", e);
  // Strafpunktekonten: einer über der Grenze, der das letzte Rennen verpasst hat, dazu zwei mit wenigen Punkten
  {
    const mf = multi.GT3.filter((f) => multiErgebnisse.every((e) => e.fahrer.some((x) => x.cust === f.profil.custId)));
    const fehlt = multi.GT3.find((f) => !multiErgebnisse[3].fahrer.some((x) => x.cust === f.profil.custId));
    const wann = (tage) => String(Date.now() - tage * 864e5);
    const s = (f, i, tage, mehr) => ({ id: wann(tage), rennen: multiErgebnisse[i].id, cust: f.profil.custId, name: f.profil.iracingName, ...mehr });
    await D.privatSchreiben("multiclass-s1", { einstufung: {},
      strafen: [s(fehlt, 0, 24, { punkte: 5, grund: "Auffahrunfall" }), s(fehlt, 1, 17, { punkte: 4, grund: "Unsicheres Zurückfahren" }), s(mf[1], 2, 10, { punkte: 3, grund: "Missachtung Blau" })],
      zeitstrafen: [s(fehlt, 2, 10, { sekunden: 30, grund: "Abdrängen" }), s(mf[0], 1, 17.1, { sekunden: 10, grund: "Abdrängen" })],
      verwarnungen: [s(fehlt, 1, 17.2, { grund: "Funkdisziplin" }), s(fehlt, 2, 10.1, { grund: "Track Limits" }), s(mf[0], 0, 24.1, { grund: "Track Limits" }), s(mf[0], 2, 10.2, { grund: "Track Limits" })] });
  }
  await D.tabelleNeu("multiclass-s1", SERIEN["multiclass-s1"], multiErgebnisse, rennenListe);

  // Tippspiel: erfundene Tipper für die Multiclass-Season, zwei ausgewertete Rennen und das nächste offene. Carla hat mitgetippt, Anna noch nicht.
  const Tippspiel = require(path.join(WURZEL, "api", "_lib", "liga-tippspiel.js"));
  const wertungen = Object.entries(multi).flatMap(([fz, feld]) => [["pro", (f) => f.profil.irating >= 2500], ["am", (f) => f.profil.irating < 2500]].map(([k, passt]) => [`${fz.toLowerCase()}.${k}`, feld.filter(passt)]));
  const tipper = [...["Kerbfresher", "BoxenstoppBernd", "Apex Anni", "SpätbremserTom", "RegenGott", "Slickbert", "Reifenflüsterer"].map((name, i) => ({ id: `66000000000000000${i}`, name })), NUTZER.carla];
  // Die Meldungen sind in der Demo jünger als die gefahrenen Rennen, deshalb ist deren Starterfeld fest hinterlegt.
  const feldFest = Tippspiel.feldBauen(SERIEN["multiclass-s1"], Object.entries(multi).flatMap(([fz, feld]) => feld.map((f) => ({ pid: S.fahrerKennung(f.profil.custId), name: f.profil.iracingName, nummer: f.profil.nummer || null, platz: null, fz, klasse: f.profil.irating >= 2500 ? "pro" : "am" }))));
  for (const id of ["multi-r1", "multi-r2", "multi-r3", "multi-r4"]) await json(`liga-tipps/feld/${id}@${A.berlinNachUtc(RENNEN[id].datum, RENNEN[id].startzeit)}`, { ...feldFest, ohneKlasse: 0 });
  for (const rennenId of ["multi-r3", "multi-r4", "multi-r5"]) for (const [i, t] of tipper.entries()) {
    const wahl = (feld) => [...feld].sort((a, b) => staerke.get(b.profil.custId) + zufall() - staerke.get(a.profil.custId) - zufall()).slice(0, 3);
    const p = Object.fromEntries(wertungen.map(([key, feld]) => [key, wahl(feld)])), r = { gt3: p["gt3.pro"][0], gt4: p["gt4.pro"][1] };
    const pid = (f) => S.fahrerKennung(f.profil.custId);
    await json(Tippspiel.tippPfad("multiclass-s1", rennenId, t.id), { name: t.name, p: Object.fromEntries(Object.entries(p).map(([k, l]) => [k, l.map(pid)])), r: { gt3: pid(r.gt3), gt4: pid(r.gt4) },
      joker: rennenId === "multi-r4" && i === 2, namen: Object.fromEntries([...Object.values(p).flat(), r.gt3, r.gt4].map((f) => [pid(f), f.profil.iracingName])), zeit: vorTagen(1) });
  }

  // GT3 Herbst Cup: vier Rennen, beendet
  const herbst = [2, 3, 4, 6].map((s, i) => ergebnis(RENNEN[`herbst-r${i + 1}`], 41 + i, 24, STRECKEN[s][2], gt3Feld.slice(0, 14)));
  for (const e of herbst) await D.ergebnisSpeichern("herbst-cup", e);
  await D.tabelleNeu("herbst-cup", SERIEN["herbst-cup"], herbst, rennenListe);
  await json(Tippspiel.koenigPfad("herbst-cup"), { zeit: vorTagen(80), rolle: "", hat: [], liste: [tipper[7], tipper[0], tipper[1]].map((t, i) => ({ id: t.id, name: t.name, platz: i + 1, punkte: [114, 98, 97][i], genau: [15, 12, 11][i] })) });

  // Reports: einer von Anna (offen), einer mit Stimmen, zwei entschieden
  const rb = (i) => ({ rennen: `gt3-r${i + 1}`, rennenTitel: RENNEN[`gt3-r${i + 1}`].titel, serie: "gt3-sprint", serieName: SERIEN["gt3-sprint"].name, serieFarbe: "rot", start: gt3Ergebnisse[i].start, notizen: "", clip: "", einsprueche: [], stimmen: [], urteil: null, endgueltig: false });
  const urteil = (art, extra, von) => ({ ...R.pruefeUrteil({ art, ...extra }), von, zeit: vorTagen(1) });
  const REPORTS = {
    r1: { ...rb(4), erstellt: vorTagen(1.5), von: person(NUTZER.anna), gegen: person(FELD[6]), session: "rennen", zeitstempel: "02:41", stelle: "Runde 1, Kurve 1 (Tamburello)", beschreibung: "Beim Anbremsen auf die erste Schikane wurde ich von hinten getroffen und habe mich gedreht.", clip: "https://www.twitch.tv/videos/beispiel", status: "offen" },
    r2: { ...rb(4), erstellt: vorTagen(1.2), von: person(FELD[9]), gegen: person(FELD[12]), session: "rennen", zeitstempel: "31:08", stelle: "Runde 9, Rivazza", beschreibung: "Beim Überholversuch innen wurde mir die Tür zugemacht, Kontakt am Vorderrad.", status: "pruefung", stimmen: [{ von: "777777777777777777", name: "Steward B", art: "verwarnung", notiz: "Rennunfall mit leichter Mitschuld", zeit: vorTagen(1) }] },
    r3: { ...rb(2), erstellt: vorTagen(16), von: person(FELD[8]), gegen: person(opfer), session: "rennen", zeitstempel: "14:55", stelle: "Runde 4, Kurve 3", beschreibung: "Ich wurde in der Bremszone abgeschossen und musste an die Box.", status: "entschieden", urteil: urteil("strafpunkte", { punkte: 3, begruendung: "Vermeidbare Kollision beim Anbremsen.", rennen: gt3Ergebnisse[2].id, cust: opfer.profil.custId, name: opfer.profil.iracingName }, "Steward B"), endgueltig: true },
    r4: { ...rb(1), erstellt: vorTagen(22), von: person(FELD[13]), gegen: person(NUTZER.carla), session: "rennen", zeitstempel: "38:20", stelle: "Runde 12, Parabolica", beschreibung: "Leichter Kontakt am Heck beim Herausbeschleunigen.", status: "entschieden", urteil: urteil("verwarnung", { begruendung: "Rennunfall, Verwarnung." }, "Steward Test"), endgueltig: true },
  };
  for (const [id, r] of Object.entries(REPORTS)) await json(`liga/daten/reports/${id}.json`, r);

  // Liga-Teams: Ben gründet „Night Racers“, Carla tritt bei; ein zweites Team aus dem Feld
  const gruenden = async (chef, daten, mitglieder) => {
    await T.aktion("team-gruenden", chef.id, chef.profil, daten);
    const team = T.teamVon(await T.alle(true), chef.id);
    for (const m of mitglieder) await T.aktion("team-beitreten", m.id, m.profil, { code: team.einladung });
  };
  await gruenden(NUTZER.ben, { name: "Night Racers", kuerzel: "NR", farbe: "blau" }, [NUTZER.carla]);
  await gruenden(FELD[0], { name: "Nordkurve Racing", kuerzel: "NKR", farbe: "rot" }, [FELD[1], FELD[11]]);

  // Community-Rennen: ein kommendes mit Freigabe (gesponsert), ein offenes, ein schon gefahrenes
  const start = (n, uhr) => isoStart(tag(n), uhr);
  const community = (id, wer, e) => json(`liga/community/${id}.json`, {
    id, discordId: wer.id, name: wer.profil.iracingName, nummer: wer.profil.nummer, status: "freigegeben", training: 20, qualiDauer: 10, quali: true, art: "einzel", zugang: "offen", plaetze: 20, iratingMin: null, iratingMax: null,
    banner: "", session: { name: "", passwort: "" }, anfragen: [], aenderung: null, erstellt: vorTagen(5), ...e,
  });
  await community("aaaa0001", NUTZER.anna, { titel: "Spa Night Sprint", datum: tag(9), uhrzeit: "20:00", start: start(9, "20:00"), strecke: "Spa-Francorchamps", fahrzeugklasse: "GT3", dauer: 45, training: 30, qualiDauer: 15, zugang: "freigabe", iratingMax: 3000,
    beschreibung: "Lockerer Sprint am Abend, offen für alle GT3-Fahrer bis 3000 iRating.", entscheid: { stewarding: "darkline", sponsored: true, zeit: vorTagen(4), von: "Rennleitung" } });
  await community("bbbb0002", NUTZER.ben, { titel: "MX-5 Feierabendrennen", datum: tag(14), uhrzeit: "19:30", start: start(14, "19:30"), strecke: "Lime Rock Park", fahrzeugklasse: "Mazda MX-5", dauer: 30, training: 15, qualiDauer: 0, quali: false, plaetze: 16,
    beschreibung: "Kurzes Rennen nach Feierabend, jeder ist willkommen.", session: { name: "DSRS MX-5", passwort: "mx5" }, entscheid: { stewarding: "eigene", sponsored: false, zeit: vorTagen(4), von: "Rennleitung" } });
  const vor2 = new Date(Date.now() - 2 * 3600e3);
  await community("cccc0003", NUTZER.anna, { titel: "Monza Sprint", datum: vor2.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }), uhrzeit: vor2.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }), start: vor2.toISOString(),
    strecke: "Monza", fahrzeugklasse: "GT3", dauer: 45, beschreibung: "Schon gefahren: Hier kann Anna als Veranstalterin das Ergebnis hochladen.", entscheid: { stewarding: "darkline", sponsored: false, zeit: vorTagen(4), von: "Rennleitung" } });
  for (const f of [NUTZER.anna, NUTZER.ben, NUTZER.carla]) await B.blobPut(A.anmeldungPfad("c-cccc0003", f.id, "", f.name), "1", "text/plain");
  await B.blobPut(A.anmeldungPfad("c-aaaa0001", NUTZER.carla.id, "", NUTZER.carla.name), "1", "text/plain");
  // Ein Antrag wartet auf die Rennleitung
  await json("liga/community/eeee0005.json", { id: "eeee0005", discordId: NUTZER.carla.id, name: "Carla Fast", nummer: 21, status: "offen", titel: "Suzuka Team-Enduro", datum: tag(25), uhrzeit: "18:00", start: start(25, "18:00"),
    strecke: "Suzuka", fahrzeugklasse: "GT3", dauer: 120, training: 45, qualiDauer: 20, quali: true, art: "team", zugang: "offen", plaetze: 30, iratingMin: null, iratingMax: null, beschreibung: "Zwei Stunden im Team, Fahrerwechsel Pflicht.", banner: "", session: { name: "", passwort: "" }, anfragen: [], aenderung: null, erstellt: vorTagen(0.5) });
}

/* ---------- Server ---------- */
const TYPEN = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon", ".jpg": "image/jpeg" };

/* ---------- Zugang: online nur mit geheimem Link, lokal ohne Schlüssel offen ---------- */
const ZUGANG = process.env.DEMO_ZUGANG || "";
const ZUGANG_KEKS = ZUGANG ? crypto.createHash("sha256").update(`darkline-demo:${ZUGANG}`).digest("hex").slice(0, 40) : "";
const gleich = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function zugangOk(req, res) {
  if (!ZUGANG && !process.env.VERCEL) return true;
  const u = new URL(req.url, "http://demo");
  const gegeben = u.searchParams.get("zugang");
  if (ZUGANG && gegeben && gleich(gegeben, ZUGANG)) {
    u.searchParams.delete("zugang");
    res.writeHead(302, { "Set-Cookie": `dpm_demo=${ZUGANG_KEKS}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${180 * 864e2}`, Location: u.pathname + u.search, "Cache-Control": "no-store" });
    res.end();
    return false;
  }
  const keks = /(?:^|;\s*)dpm_demo=([^;]+)/.exec(req.headers.cookie || "");
  if (ZUGANG && keks && gleich(keks[1], ZUGANG_KEKS)) return true;
  res.writeHead(403, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Kein Zugang</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d0e;color:#e8ece9;font:16px/1.5 system-ui,sans-serif;padding:16px;text-align:center}p{color:#9aa5a0;max-width:40ch}</style>
<main><h1>Kein Zugang</h1><p>Diese Demo ist nur über einen persönlichen Link erreichbar.</p></main></html>`);
  return false;
}

const bereit = fuellen();
async function bearbeite(req, res) {
  await bereit;
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (!zugangOk(req, res)) return;
  const u = new URL(req.url, `http://localhost:${PORT}`);
  if (u.pathname === "/login") {
    const als = u.searchParams.get("als");
    const cookies = ["dpm_liga=; Path=/; Max-Age=0", "dpm_liga_admin=; Path=/; Max-Age=0"];
    const fake = { getHeader: () => undefined, setHeader: (k, v) => { cookies.push(...[].concat(v)); } };
    if (COCKPIT[als]) { S.createLigaAdminSession(fake, COCKPIT[als]); await require("../api/_lib/liga-aktivitaet").login(COCKPIT[als]).catch(() => {}); }
    else if (NUTZER[als]) S.createLigaSession(fake, { id: NUTZER[als].id, name: NUTZER[als].name });
    res.writeHead(302, { "Set-Cookie": cookies, Location: COCKPIT[als] ? (u.searchParams.get("ziel") === "/api/liga?r=racewarden" ? "/api/liga?r=racewarden" : "/liga-admin") : u.searchParams.get("ziel") || "/fahrerbereich" });
    return res.end();
  }
  // Statt Discord: Auswahl der Testnutzer (der „Mit Discord anmelden“-Knopf der Seiten führt hierher)
  if (u.pathname === "/api/discord-login") {
    const racewarden = u.searchParams.get("ziel") === "racewarden";
    const admin = u.searchParams.get("ziel") === "liga-admin" || racewarden;
    const wahl = admin
      ? [["steward", "Steward Test", "Reports entscheiden, Strafen eintragen, Rest nur lesen"], ["leitung", "Rennleitung Test", "Alles im Cockpit"]]
      : [["anna", "Anna Racer #12", "Stammfahrerin GT3 Sprint Cup, Report offen, erste Schritte erledigt"], ["ben", "Ben Neu #7", "Ohne Season, Chef von Night Racers"], ["carla", "Carla Fast #21", "GT3 Sprint Cup, Night Racers"], ["neu", "Neuling", "Discord-Konto ohne Fahrerprofil"], ["steward", "Steward Test", "Cockpit"], ["leitung", "Rennleitung Test", "Cockpit"]];
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Demo-Anmeldung</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d0e;color:#e8ece9;font:16px/1.4 system-ui,sans-serif;padding:16px}main{width:100%;max-width:440px}
h1{font-size:1.3rem;margin:0 0 4px}p{color:#9aa5a0;margin:0 0 18px}a{display:block;padding:14px 16px;margin-bottom:8px;background:#15181a;border-left:3px solid #d3121b;color:inherit;text-decoration:none}
a:hover{background:#1d2124}b{display:block}small{color:#9aa5a0}</style>
<main><h1>Demo-Anmeldung</h1><p>Statt Discord: Als wen möchtest du dich anmelden?</p>${wahl.map(([k, n, t]) => `<a href="/login?als=${k}${u.searchParams.get("ziel") === "liga-tippspiel" ? "&ziel=/tippspiel" : racewarden ? `&ziel=${encodeURIComponent("/api/liga?r=racewarden")}` : ""}"><b>${n}</b><small>${t}</small></a>`).join("")}</main>`);
  }
  // Startseite der Demo: alle Seiten und Testnutzer auf einen Blick
  if (u.pathname === "/" || u.pathname === "/demo") {
    const oeffentlich = [
      ["/liga", "Liga-Startseite", "Ligen, Termine, Events, Community-Rennen, Archiv"],
      ["/liga?serie=multiclass-s1", "Multiclass Season 1", "So wird die nächste Liga: GT3 und GT4, je PRO und AM, mit allen Tabellen"],
      ["/regelwerk", "Regelwerk", "Reglement mit PRO und AM, Strafen, Fahrzeuge, Flaggen"],
      ["/liga?serie=gt3-sprint", "Serienseite GT3 Sprint Cup", "Fortschritt, Rennbericht, Tabelle, Titelkampf, Fahrerkarten"],
      ["/fahrer", "Fahrerübersicht", "Alle Fahrer als Liste oder Kacheln, mit Suche und Sortierung"],
      ["/hall-of-fame", "Hall of Fame", "Champions, Event-Sieger und ewige Bestenliste"],
      ["", "Fahrerprofil Carla Fast", "Karte im Kopf, Erfolge, Formkurve, Ergebnisse", "profil"],
      ["/teams", "Teamliste", "Alle Teams"],
      ["/tippspiel", "Tippspiel", "Podium je Wertung tippen, Punkte und Tipper-Tabelle"],
      ["", "Teamseite Night Racers", "Mitglieder und Teamfarbe", "team"],
    ];
    const eingeloggt = [
      ["anna", "/fahrerbereich", "Fahrerbereich als Anna Racer #12", "Stammfahrerin mit Fahrerkarte, Report offen"],
      ["neu", "/fahrerbereich", "Fahrerbereich als Neuling", "Discord-Konto ohne Profil: Registrierung ausprobieren"],
      ["ben", "/fahrerbereich#team", "Team-Reiter als Teamchef Ben Neu #7", "Team ändern, Mitglieder, Einladungslink"],
      ["anna", "/fahrerbereich#team", "Team-Reiter ohne Team (Anna)", "Team gründen oder beitreten"],
      ["carla", "/fahrerbereich", "Fahrerbereich als Carla Fast #21", "GT3 Sprint Cup und Mitglied bei Night Racers"],
      ["leitung", "", "Cockpit als Rennleitung", "Verwaltung der Liga"],
    ];
    const zeile = ([href, titel, text, platz]) => `<a href="${href}"${platz ? ` data-platz="${platz}"` : ""}><b>${titel}</b>${text ? `<small>${text}</small>` : ""}</a>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.end(`<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Liga-Demo · Darkline</title>
<style>body{margin:0;background:#0b0d0e;color:#e8ece9;font:16px/1.4 system-ui,sans-serif;padding:28px 16px}main{max-width:880px;margin:0 auto}
h1{font-size:1.6rem;margin:0 0 6px;text-transform:uppercase;letter-spacing:.02em}h1 span{color:#d3121b}p{color:#9aa5a0;margin:0 0 22px;max-width:62ch}
h2{font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;color:#ffb020;margin:26px 0 10px}
.raster{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px}
a{display:block;padding:13px 15px;background:#15181a;border-left:3px solid #d3121b;color:inherit;text-decoration:none}a:hover{background:#1d2124}
.ein a{border-left-color:#62bdff}b{display:block;font-size:.95rem}small{display:block;margin-top:3px;color:#9aa5a0;font-size:.8rem}
.fuss{margin-top:28px;font-size:.82rem}.fuss a{display:inline;padding:0;background:none;border:0;color:#e8ece9;text-decoration:underline}</style>
<main><h1>Liga-Demo <span>·</span> Darkline</h1>
<p>Alle Namen, Ergebnisse und Teams sind erfunden. Die Daten liegen nur im Arbeitsspeicher: Du kannst alles ausprobieren, ein Neustart der Demo setzt alles zurück. Nachrichten an Discord werden nicht verschickt.</p>
<h2>Öffentliche Seiten</h2><div class="raster">${oeffentlich.map(zeile).join("")}</div>
<h2>Eingeloggt ansehen</h2><div class="raster ein">${eingeloggt.map(([als, ziel, titel, text]) => zeile([`/login?als=${als}${ziel ? `&ziel=${encodeURIComponent(ziel)}` : ""}`, titel, text])).join("")}</div>
<p class="fuss">Abmelden: <a href="/logout">/logout</a> · Zurück zu dieser Übersicht: <a href="/demo">/demo</a></p></main>
<script>
fetch("/api/liga?r=fahrerliste").then((r) => r.json()).then((d) => { const f = (d.fahrer || []).find((x) => x.name === "Carla Fast"); const a = document.querySelector('[data-platz="profil"]'); a.href = f ? "/fahrer?id=" + f.pid : "/fahrer"; }).catch(() => {});
fetch("/api/liga?r=teams").then((r) => r.json()).then((d) => { const t = (d.teams || []).find((x) => x.name === "Night Racers"); const a = document.querySelector('[data-platz="team"]'); a.href = t ? "/teams?id=" + t.id : "/teams"; }).catch(() => {});
</script></html>`);
  }
  if (u.pathname === "/logout") { res.writeHead(302, { "Set-Cookie": ["dpm_liga=; Path=/; Max-Age=0", "dpm_liga_admin=; Path=/; Max-Age=0"], Location: "/liga" }); return res.end(); }
  if (u.pathname === "/strafenkatalog.pdf") { u.pathname = "/api/liga"; u.searchParams.set("r", "strafen-pdf"); } // wie in vercel.json
  if (u.pathname === "/api/liga") {
    // Auf Vercel hat die Laufzeit den Inhalt schon gelesen (req.body), lokal lesen wir ihn selbst
    const setze = (k, v) => Object.defineProperty(req, k, { value: v, writable: true, configurable: true, enumerable: true });
    const schon = process.env.VERCEL ? req.body : undefined;
    let body = "";
    if (schon === undefined) for await (const c of req) body += c;
    setze("query", Object.fromEntries(u.searchParams));
    if (schon !== undefined) setze("body", schon);
    else { try { setze("body", body ? JSON.parse(body) : {}); } catch (e) { setze("body", body); } }
    req.headers.origin = req.headers.origin || `http://${req.headers.host}`;
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (d) => { if (!res.getHeader("Content-Type")) res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(d)); return res; };
    res.send = (d) => { res.end(d); return res; };
    res.redirect = (c, ziel) => { res.statusCode = c; res.setHeader("Location", ziel); res.end(); return res; };
    try { return await liga(req, res); } catch (e) { console.error(e); if (!res.headersSent) { res.statusCode = 500; res.end("{}"); } return; }
  }
  // Live erzeugt build-content.js daraus discord.html und twitch.html, in der Demo genügt eine Weiterleitung.
  if (u.pathname === "/discord" || u.pathname === "/twitch") {
    const ziel = JSON.parse(fs.readFileSync(path.join(WURZEL, "content", "settings.json"), "utf8"))[u.pathname.slice(1)];
    res.writeHead(302, { Location: ziel }); return res.end();
  }
  let p = decodeURIComponent(u.pathname);
  // Quelltext und Werkzeuge nie als Datei ausliefern
  if (/^\/(api|scripts|demo|admin)(\/|$)|\/\./.test(p)) { res.statusCode = 404; return res.end("404"); }
  if (!path.extname(p)) p += ".html";
  const datei = path.join(WURZEL, p);
  if (!datei.startsWith(WURZEL) || !fs.existsSync(datei)) { res.statusCode = 404; return res.end("404"); }
  res.setHeader("Content-Type", TYPEN[path.extname(datei)] || "application/octet-stream");
  // Nichts zwischenspeichern: Nach einer Änderung an CSS oder JS soll ein normales Neuladen reichen.
  res.setHeader("Cache-Control", "no-store");
  fs.createReadStream(datei).pipe(res);
}

module.exports = bearbeite;
if (require.main === module) {
  bereit.then(() => http.createServer(bearbeite).listen(PORT, () => console.log(`Liga-Demo bereit: http://localhost:${PORT}/  (Übersicht) · Anmelden: /login?als=anna|ben|carla|neu|steward|leitung`)))
    .catch((e) => { console.error("Testdaten konnten nicht angelegt werden:", e); process.exit(1); });
}
