// Prüft die Verbindung für RaceWarden (api/_lib/liga-racewarden.js) gegen die Liga-Demo: node scripts/liga-racewarden-test.js
const assert = require("assert");
const crypto = require("crypto");
const http = require("http");
const echt = global.fetch;               // die Demo ersetzt fetch durch ihre Attrappe
const demo = require("./liga-vorschau.js");
const { FARBEN } = require("../api/_lib/liga-farben.js");

const hash = (t) => crypto.createHash("sha256").update(t).digest("base64url");
(async () => {
  const server = http.createServer(demo);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const basis = `http://127.0.0.1:${server.address().port}`;
  const api = `${basis}/api/liga?r=racewarden`;
  const hole = (url, o = {}) => echt(url, { redirect: "manual", ...o });
  const lesen = (was, schluessel) => hole(`${api}&${was}`, { headers: { Authorization: `Bearer ${schluessel}` } });
  const post = (was, koerper, kopf = {}) => hole(`${api}&was=${was}`, { method: "POST", headers: { "Content-Type": "application/json", ...kopf }, body: JSON.stringify(koerper) });
  const geheimnis = "g".repeat(43), state = "s".repeat(32), frage = `&port=8765&state=${state}&pruef=${hash(geheimnis)}`;
  const kekse = (a) => a.headers.getSetCookie().map((k) => k.split(";")[0]).filter((k) => !k.endsWith("="));

  // Ohne Cockpit-Anmeldung geht es zu Discord, die Angaben merkt sich ein Cookie
  const erst = await hole(api + frage);
  assert.strictEqual(erst.headers.get("location"), "/api/discord-login?ziel=racewarden");
  const anfrage = kekse(erst);
  assert.ok((await (await hole(`${basis}/api/discord-login?ziel=racewarden`)).text()).includes("als=steward&ziel="));
  const login = await hole(`${basis}/login?als=steward&ziel=${encodeURIComponent("/api/liga?r=racewarden")}`);
  assert.strictEqual(login.headers.get("location"), "/api/liga?r=racewarden");
  const cookie = [...anfrage, ...kekse(login)].join("; ");
  const seite = await (await hole(api, { headers: { cookie } })).text();
  assert.ok(seite.includes("Steward Test") && seite.includes("Verbinden"));
  assert.strictEqual((await hole(`${api}&port=80&state=${state}&pruef=x`)).status, 400);
  assert.strictEqual((await hole(api)).status, 400);

  // Verbinden nur von der eigenen Seite aus, zurück immer an diesen PC
  assert.strictEqual((await post("verbinden", {}, { cookie, origin: "https://fremd.example" })).status, 400);
  assert.strictEqual((await post("verbinden", {}, { cookie: anfrage.join("; "), origin: basis })).status, 400);
  const ja = await post("verbinden", {}, { cookie, origin: basis });
  const ziel = new URL(ja.headers.get("location"));
  assert.deepStrictEqual([ja.status, ziel.origin, ziel.pathname, ziel.searchParams.get("state")], [303, "http://127.0.0.1:8765", "/verbunden", state]);
  const code = ziel.searchParams.get("code");

  // Der Code allein reicht nicht, und er ist selbst kein Schlüssel
  assert.strictEqual((await post("tausch", { code, geheimnis: "falsch" })).status, 400);
  assert.strictEqual((await lesen("was=liste", code)).status, 401);
  const { schluessel, name, rolle } = await (await post("tausch", { code, geheimnis })).json();
  assert.deepStrictEqual([name, rolle], ["Steward Test", "steward"]);
  assert.strictEqual((await lesen("was=liste", `${schluessel}x`)).status, 401);
  assert.strictEqual((await hole(`${api}&was=liste`, { headers: { cookie } })).status, 401);

  const { rennen } = await (await lesen("was=liste", schluessel)).json();
  assert.ok(rennen.length > 5 && rennen.some((r) => r.id === "gt3-r5"));
  const d = await (await lesen("was=rennen&rennen=gt3-r5", schluessel)).json();
  assert.strictEqual(d.reports.length, 2);
  assert.ok(d.fahrer.length > 10 && d.fahrer.some((f) => f.wertung && Object.values(FARBEN).includes(f.wertung.farbe)));
  assert.ok(d.fahrer.every((f) => /^\d+$/.test(f.cust)));
  const roh = JSON.stringify(d);
  assert.ok(!/discordId|notizen|stimmen|irating|\d{17,}/i.test(roh), "Interne Angaben dürfen nicht mitkommen");
  assert.strictEqual((await (await lesen(`was=reports&rennen=gt3-r5&stand=${encodeURIComponent(d.stand)}`, schluessel)).json()).reports, undefined);
  assert.strictEqual((await (await lesen("was=reports&rennen=gt3-r3&stand=alt", schluessel)).json()).reports[0].urteil, "3 Strafpunkte");
  assert.strictEqual((await lesen("was=rennen&rennen=gibtsnicht", schluessel)).status, 404);

  // Gemeinsame Liste: Steward und Rennleitung sehen gegenseitig Haken und Notizen
  const { signieren: sig } = require("../api/_lib/session.js");
  const exp = Date.now() / 1000 + 60;
  const lisa = sig("racewarden", { id: "999999999999999999", name: "Lisa", rolle: "leitung", team: true, exp }), geraet = { a: "a".repeat(16), b: "b".repeat(16) };
  const team = async (schluessel, koerper) => { const a = await post("team", { rennen: "gt3-r5", aufzeichnung: "123-Ring", ...koerper }, { Authorization: `Bearer ${schluessel}` }); return { code: a.status, ...(await a.json()) }; };
  const v = { session: 2, typ: "Race", t: 200, tEnde: 204, runde: 1, pct: 0.5, stufe: 3, autos: { "014": { gruende: { steht: 200, "<b>": 1 }, punkte: 4, runde: 1, kontakt: { auto: "15", m: 3.2 }, boese: "x" }, "<i>": {} }, nahe: ["7", "x"], status: ["erledigt", 9e12], haken: { "014": [true, 5] }, notizen: { "014": " zu spät " }, notiz: "x".repeat(2000), extra: 1 };
  let x = await team(schluessel, { geraet: geraet.a, vorfaelle: [v, { t: 1 }, null], offen: { session: 2, t: 200, autos: ["014"] } });
  assert.deepStrictEqual([x.code, x.andere, x.da], [200, [], []]);
  x = await team(lisa, { geraet: geraet.b });
  const [e] = x.andere, [w] = e.vorfaelle;
  assert.deepStrictEqual([e.name, e.vorfaelle.length, Object.keys(w.autos), w.nahe, w.notizen, w.notiz.length, w.extra, w.autos["014"].boese, w.autos["014"].gruende], ["Steward Test", 1, ["014"], ["7"], { "014": "zu spät" }, 1000, undefined, undefined, { steht: 200 }]);
  assert.ok(w.status[1] <= Date.now() / 1000 + 1, "Zeit in der Zukunft muss gekürzt werden");
  assert.deepStrictEqual(x.da, [{ name: "Steward Test", offen: { session: 2, t: 200, autos: ["014"], manuell: false } }]);
  assert.ok(!/\d{17,}/.test(JSON.stringify(x)), "Keine Discord-IDs");
  assert.strictEqual((await team(lisa, { geraet: geraet.b, kennt: { [e.id]: e.stand } })).andere[0].vorfaelle, undefined);        // nichts Neues
  assert.deepStrictEqual((await team(lisa, { geraet: geraet.b, aufzeichnung: "999-Anderes" })).andere[0].vorfaelle, []);         // anderes Replay
  await team(lisa, { geraet: geraet.b, vorfaelle: [{ ...v, notiz: "von Lisa" }] });
  assert.strictEqual((await team(schluessel, { geraet: geraet.a })).andere[0].vorfaelle[0].notiz, "von Lisa");
  assert.strictEqual((await team(lisa, { geraet: geraet.b })).andere[0].vorfaelle[0].notiz.length, 1000, "Niemand überschreibt den anderen");
  assert.strictEqual((await team(lisa, { geraet: geraet.b, rennen: "gt3-r3" })).andere.length, 0);
  assert.strictEqual((await team(lisa, { geraet: "../x" })).code, 400);
  assert.strictEqual((await team(lisa, { geraet: geraet.b, rennen: "gibtsnicht", vorfaelle: [] })).code, 400);
  assert.strictEqual((await team("x", { geraet: geraet.b })).code, 401);
  assert.strictEqual((await team(sig("racewarden", { id: "888888888888888888", name: "Alt", rolle: "steward", exp }), { geraet: geraet.a })).code, 403);
  assert.strictEqual((await team(sig("racewarden", { id: "777777777777777777", name: "Ohne", rolle: "steward", team: true, exp }), { geraet: geraet.a })).code, 401);

  // ---------- Vorfälle im Cockpit ----------
  const D = require("../api/_lib/liga-daten.js"), R = require("../api/_lib/liga-reports.js");
  const keks = async (als) => kekse(await hole(`${basis}/login?als=${als}`)).join("; ");
  const wer = { steward: await keks("steward"), leitung: await keks("leitung"), anna: await keks("anna") };
  const cockpit = async (als) => (await (await hole(`${basis}/api/liga?r=admin`, { headers: { cookie: wer[als] } })).json());
  const tue = async (als, aktion, koerper) => { const a = await hole(`${basis}/api/liga?r=admin`, { method: "POST", headers: { "Content-Type": "application/json", cookie: wer[als], origin: basis }, body: JSON.stringify({ aktion, ...koerper }) }); return { code: a.status, ...(await a.json()) }; };
  const schick = async (schluessel, was, koerper) => { const a = await post(was, koerper, { Authorization: `Bearer ${schluessel}` }); return { code: a.status, ...(await a.json()) }; };
  const kat = await D.katalog(true, true);
  // Ein gefahrenes Rennen mit eingelesenem Ergebnis, dazu zwei Fahrer daraus
  let lauf = null;
  for (const r of rennen) {
    const serie = kat.rennen.find((y) => y.id === r.id).serie, erg = (await D.ergebnisseLesen(serie)).find((y) => Math.abs(new Date(y.start) - new Date(r.start)) < 12 * 3600e3);
    if (erg && !lauf && kat.serien.find((y) => y.id === serie).typ !== "event") lauf = { id: r.id, serie, erg };
  }
  assert.ok(lauf, "Die Demo braucht ein Rennen mit Ergebnis");
  const [f1, f2] = lauf.erg.fahrer, mitte = { rennen: lauf.id, aufzeichnung: "555-Spa", titel: "Car Contact" };
  const vf = { session: 2, typ: "Race", t: 200, tEnde: 204, runde: 3, pct: 0.5, stufe: 3, autos: { 14: { gruende: { steht: 200 } }, 15: { gruende: {} } }, nahe: ["7"], notizen: { 14: "zu spät gebremst" }, notiz: "Kurve 5" };
  const fahrerliste = { 14: { name: "Eins", cust: f1.cust }, 15: { name: "Zwei", cust: f2.cust }, 7: { name: "Sieben", cust: "-1" } };
  // Lisa hat denselben Vorfall schon notiert, ihre Notiz kommt mit
  const teile = (schluessel, geraet, liste) => schick(schluessel, "team", { rennen: lauf.id, aufzeichnung: mitte.aufzeichnung, geraet, ...(liste ? { vorfaelle: liste } : {}) });
  await teile(lisa, geraet.b, [{ ...vf, t: 201, notiz: "von Lisa", notizen: {} }]);
  const reportsVorher = (await R.alleReports(true)).length;
  const neu = await schick(schluessel, "vorfall", { ...mitte, vorfall: vf, fahrer: fahrerliste });
  assert.ok(neu.code === 200 && neu.id && !neu.schon, JSON.stringify(neu));
  const nochmal = await schick(lisa, "vorfall", { ...mitte, vorfall: { ...vf, t: 201 }, fahrer: fahrerliste });
  assert.deepStrictEqual([nochmal.id, nochmal.schon], [neu.id, "Steward Test"], "Nicht doppelt");
  assert.strictEqual((await schick(schluessel, "vorfall", { ...mitte, vorfall: { ...vf, autos: {} }, fahrer: {} })).code, 400);
  assert.strictEqual((await schick("x", "vorfall", { ...mitte, vorfall: vf })).code, 401);
  let c = (await teile(lisa, geraet.b)).cockpit;
  assert.deepStrictEqual([c.length, c[0].von, c[0].stimmen, c[0].entschieden, c[0].autos], [1, "Steward Test", 0, false, ["14", "15"]]);
  // Eine spätere Notiz zieht im Cockpit nach
  await teile(schluessel, geraet.a, [{ ...vf, notiz: "Kurve 6" }]);
  const vorfall = async (als) => (await cockpit(als)).vorfaelle.find((y) => y.id === neu.id);
  let vo = await vorfall("steward");
  assert.deepStrictEqual([vo.zeit, vo.runde, vo.titel, vo.von, vo.beteiligte.map((y) => y.nr)], ["3:20", 3, "Car Contact", "Steward Test", ["14", "15", "7"]]);
  assert.deepStrictEqual(vo.notizen.map((n) => [n.name, n.ich, n.text, n.autos]).sort(), [["Lisa", false, "von Lisa", {}], ["Steward Test", true, "Kurve 6", { 14: "zu spät gebremst" }]]);
  // Fahrer erfahren nichts, nur das Ergebnis bleibt vorläufig
  const fahrerSieht = async () => JSON.stringify(await (await hole(`${basis}/api/liga?r=fahrer`, { headers: { cookie: wer.anna } })).json());
  assert.ok(!(await fahrerSieht()).includes("Von der Rennleitung untersuchter"));
  assert.strictEqual((await tue("anna", "vorfall-stimme", { rennen: lauf.id, id: neu.id })).code >= 400, true);
  assert.strictEqual((await hole(`${basis}/api/liga?r=admin`)).status === 200 && JSON.stringify(await (await hole(`${basis}/api/liga?r=admin`)).json()).includes("Car Contact"), false);
  const ziel1 = { rennen: lauf.id, id: neu.id, fall: "1" };
  assert.strictEqual((await tue("leitung", "ergebnis-endgueltig", { serie: lauf.serie, id: lauf.erg.id })).code, 400);
  // Abstimmen: Fahrer Pflicht, fremde Stimmen erst nach der eigenen, gleich nur bei demselben Fahrer
  assert.strictEqual((await tue("steward", "vorfall-stimme", { ...ziel1, stimme: { art: "zeitstrafe", sekunden: 5 } })).code, 400);
  assert.strictEqual((await tue("steward", "vorfall-stimme", { ...ziel1, stimme: { art: "zeitstrafe", sekunden: 5, gegen: "14" } })).code, 200);
  assert.strictEqual((await schick(schluessel, "vorfall-zurueck", { rennen: lauf.id, id: neu.id })).code, 400, "Nach einer Stimme nicht mehr");
  assert.strictEqual((await tue("steward", "vorfall-entfernen", { rennen: lauf.id, id: neu.id })).code, 400);
  vo = await vorfall("leitung");
  assert.deepStrictEqual([vo.faelle[0].stimmen.anzahl, vo.faelle[0].stimmen.liste], [1, null]);
  await tue("leitung", "vorfall-stimme", { ...ziel1, stimme: { art: "zeitstrafe", sekunden: 5, gegen: "15" } });
  assert.strictEqual((await vorfall("leitung")).faelle[0].stimmen.mehrheit, null, "Zwei Stimmen gegen verschiedene Fahrer sind keine Mehrheit");
  const straf = { ...ziel1, urteil: { art: "zeitstrafe", sekunden: 5, gegen: "14", begruendung: "Auffahrunfall verursacht" } };
  assert.strictEqual((await tue("steward", "vorfall-urteil", straf)).code, 400);
  await tue("leitung", "vorfall-stimme", { ...ziel1, stimme: { art: "zeitstrafe", sekunden: 5, gegen: "14" } });
  assert.strictEqual((await tue("steward", "vorfall-urteil", { ...straf, urteil: { ...straf.urteil, gegen: "15" } })).code, 400, "Nur im Sinn der Mehrheit");
  assert.strictEqual((await R.alleReports(true)).length, reportsVorher);
  const u = await tue("steward", "vorfall-urteil", straf);
  assert.strictEqual(u.code, 200, JSON.stringify(u));
  const rep = (await R.alleReports(true)).find((y) => y.quelle === "racewarden");
  assert.deepStrictEqual([rep.status, rep.von.name, rep.gegen.cust, rep.urteil.sekunden, rep.zeitstempel, rep.rennen], ["entschieden", "Rennleitung", f1.cust, 5, "3:20", lauf.id]);
  const zeitstrafen = async () => ((await D.privatLesen(lauf.serie)).zeitstrafen || []).filter((y) => y.reportId === rep.id);
  assert.deepStrictEqual((await zeitstrafen()).map((y) => [y.cust, y.sekunden, y.rennen]), [[f1.cust, 5, lauf.erg.id]]);
  const beiAnna = await fahrerSieht();
  assert.ok(beiAnna.includes("Von der Rennleitung untersuchter Vorfall") && !beiAnna.includes("von Lisa") && !beiAnna.includes("zu spät gebremst"));
  c = (await teile(lisa, geraet.b)).cockpit;
  assert.ok(c[0].entschieden && c[0].urteil.startsWith("5 Sekunden Zeitstrafe gegen 14"));
  // Weiteres Vergehen im selben Vorfall: steht für Fahrer und Vergehen fest, „Kein Vergehen“ legt keinen Report an
  const weiter = (e) => tue("steward", "vorfall-fall", { rennen: lauf.id, id: neu.id, ...e });
  assert.strictEqual((await weiter({})).code, 400);
  assert.strictEqual((await weiter({ gegen: "14" })).code, 400, "Beim selben Fahrer muss das Vergehen dabeistehen");
  assert.strictEqual((await weiter({ gegen: "15" })).fall, "2");
  assert.strictEqual((await weiter({ gegen: "15" })).code, 400);
  const ziel2 = { ...ziel1, fall: "2" };
  assert.strictEqual((await tue("steward", "vorfall-stimme", { ...ziel1, stimme: { art: "verwarnung", gegen: "14" } })).code, 400);
  await tue("steward", "vorfall-stimme", { ...ziel2, stimme: { art: "kein-vergehen" } });
  await tue("leitung", "vorfall-stimme", { ...ziel2, stimme: { art: "kein-vergehen" } });
  assert.strictEqual((await tue("steward", "vorfall-urteil", { ...ziel2, urteil: { art: "kein-vergehen" } })).code, 200);
  assert.strictEqual((await R.alleReports(true)).filter((y) => y.quelle === "racewarden").length, 1);
  assert.strictEqual((await vorfall("steward")).entschieden, true);
  // Ändert ein Liga-Admin den Report, steht das neue Urteil auch am Vorfall, die Strafe zählt weiter nur einmal
  assert.strictEqual((await tue("leitung", "vorfall-urteil", straf)).code, 400);
  assert.strictEqual((await tue("leitung", "report-urteil", { id: rep.id, urteil: { art: "zeitstrafe", sekunden: 10, begruendung: "Korrigiert" }, ergebnis: lauf.erg.id, cust: f1.cust })).code, 200);
  assert.deepStrictEqual([(await vorfall("steward")).faelle[0].urteil.sekunden, (await zeitstrafen()).map((y) => y.sekunden)], [10, [10]]);
  // Wer beteiligt ist, sieht weder Notizen noch Stimmen und darf nicht abstimmen
  const V = require("../api/_lib/liga-vorfaelle.js");
  await V.aendern(lauf.id, neu.id, (y) => { y.beteiligte[1].discordId = "888888888888888888"; });
  vo = await vorfall("steward");
  assert.ok(vo.ichBeteiligt && !vo.notizen.length && !vo.faelle.some((y) => y.urteil || y.stimmen.anzahl));
  assert.ok((await tue("steward", "vorfall-notiz", { rennen: lauf.id, id: neu.id, notiz: "x" })).error.includes("beteiligt"));
  // Zurückziehen, solange niemand abgestimmt hat
  const zwei = await schick(schluessel, "vorfall", { ...mitte, vorfall: { ...vf, t: 900, tEnde: 901 }, fahrer: fahrerliste });
  assert.strictEqual((await schick(lisa, "vorfall-zurueck", { rennen: lauf.id, id: zwei.id })).code, 200);
  assert.strictEqual((await teile(lisa, geraet.b)).cockpit.length, 1);
  assert.strictEqual((await schick(lisa, "vorfall-zurueck", { rennen: "../x", id: zwei.id })).code, 400);

  // Mehrfachkollision: einzelne Tickets mit ausgewählten Fahrern, jedes steht im Cockpit für sich
  const masse = { ...vf, t: 1500, tEnde: 1504, massencrash: true, autos: { 14: { gruende: {} }, 15: { gruende: {} }, 21: { gruende: {} } }, nahe: ["7"], notizen: { 14: "drängt ab", 21: "steht quer" }, notiz: "" };
  const crash = { ...mitte, titel: "Teil einer Mehrfachkollision", vorfall: masse, fahrer: { ...fahrerliste, 21: { name: "Einundzwanzig", cust: "-1" } } };
  assert.strictEqual((await schick(schluessel, "vorfall", { ...crash, ticket: ["99"] })).code, 400);
  assert.strictEqual((await schick(schluessel, "vorfall", { ...crash, ticket: [] })).code, 400);
  const t1 = await schick(schluessel, "vorfall", { ...crash, ticket: ["15", "14"] }), t2 = await schick(schluessel, "vorfall", { ...crash, ticket: ["15", "7"] });
  assert.ok(t1.code === 200 && t2.code === 200 && t1.id !== t2.id && !t2.schon, "Zwei Tickets dürfen sich einen Fahrer teilen");
  assert.deepStrictEqual(await schick(lisa, "vorfall", { ...crash, vorfall: { ...masse, t: 1501 }, ticket: ["14", "15"] }), { code: 200, id: t1.id, schon: "Steward Test" });
  let einzeln = (await cockpit("steward")).vorfaelle;
  const x1 = einzeln.find((y) => y.id === t1.id), x2 = einzeln.find((y) => y.id === t2.id);
  assert.deepStrictEqual([x1.beteiligte.map((y) => [y.nr, !!y.nahe]), x2.beteiligte.map((y) => y.nr), x1.massencrash, x1.faelle.length], [[["14", false], ["15", false]], ["7", "15"], false, 1]);
  assert.deepStrictEqual([x1.notizen[0].autos, x2.notizen], [{ 14: "drängt ab" }, []], "Nur Notizen zu den Fahrern im Ticket");
  await teile(schluessel, geraet.a, [{ ...masse, notizen: { 21: "steht quer", 15: "bremst spät" } }]);
  einzeln = (await cockpit("steward")).vorfaelle;
  assert.deepStrictEqual([t1, t2].map((y) => einzeln.find((z) => z.id === y.id).notizen[0].autos), [{ 15: "bremst spät" }, { 15: "bremst spät" }]);
  c = (await teile(lisa, geraet.b)).cockpit.filter((y) => y.ticket);
  assert.deepStrictEqual(c.map((y) => y.autos.join()).sort(), ["14,15", "7,15"]);
  // Jedes Ticket wird für sich entschieden und zurückgezogen
  for (const als of ["steward", "leitung"]) await tue(als, "vorfall-stimme", { rennen: lauf.id, id: t1.id, fall: "1", stimme: { art: "verwarnung", gegen: "15" } });
  assert.strictEqual((await tue("steward", "vorfall-urteil", { rennen: lauf.id, id: t1.id, fall: "1", urteil: { art: "verwarnung", gegen: "15", begruendung: "Zu dicht aufgefahren" } })).code, 200);
  assert.strictEqual((await schick(lisa, "vorfall-zurueck", { rennen: lauf.id, id: t1.id })).code, 400);
  assert.strictEqual((await schick(lisa, "vorfall-zurueck", { rennen: lauf.id, id: t2.id })).code, 200);
  c = (await teile(lisa, geraet.b)).cockpit.filter((y) => y.ticket);
  assert.ok(c.length === 1 && c[0].entschieden && c[0].urteil.startsWith("Verwarnung gegen 15"));

  // Zwei Vergehen desselben Fahrers in einem Vorfall: zwei Abstimmungen, zwei Reports, beide Strafen zählen
  const zf = await schick(schluessel, "vorfall", { ...mitte, vorfall: { ...vf, t: 2100, tEnde: 2101 }, fahrer: fahrerliste }), zv = { rennen: lauf.id, id: zf.id };
  const zfall = async () => (await cockpit("steward")).vorfaelle.find((y) => y.id === zf.id).faelle;
  const strafe = async (fall, sekunden, vergehen, gegen = "14") => {
    for (const als of ["steward", "leitung"]) assert.strictEqual((await tue(als, "vorfall-stimme", { ...zv, fall, stimme: { art: "zeitstrafe", sekunden, gegen, vergehen } })).code, 200);
    return tue("steward", "vorfall-urteil", { ...zv, fall, urteil: { art: "zeitstrafe", sekunden, gegen, vergehen, begruendung: `Vergehen ${vergehen}` } });
  };
  assert.strictEqual((await tue("steward", "vorfall-stimme", { ...zv, fall: "1", stimme: { art: "verwarnung", gegen: "14", vergehen: "v-a" } })).code, 200);
  assert.strictEqual((await tue("steward", "vorfall-fall", { ...zv, gegen: "14", vergehen: "v-a" })).code, 400, "Darüber wird schon abgestimmt");
  assert.strictEqual((await tue("steward", "vorfall-fall", { ...zv, gegen: "14", vergehen: "v-b" })).fall, "2");
  assert.strictEqual((await tue("leitung", "vorfall-stimme", { ...zv, fall: "1", stimme: { art: "verwarnung", gegen: "14", vergehen: "v-b" } })).code, 400, "Gehört in den anderen Fall");
  assert.strictEqual((await tue("leitung", "vorfall-stimme", { ...zv, fall: "1", stimme: { art: "verwarnung", gegen: "14" } })).code, 400);
  assert.strictEqual((await strafe("1", 5, "v-a")).code, 200);
  const zweites = await strafe("2", 10, "v-quatsch", "15");      // Fahrer und Vergehen gibt der Fall vor
  assert.strictEqual(zweites.code, 200, JSON.stringify(zweites));
  assert.deepStrictEqual((await zfall()).map((y) => [y.gegen, y.urteil.vergehen, y.urteil.sekunden]), [["14", "v-a", 5], ["14", "v-b", 10]]);
  const beide = ((await D.privatLesen(lauf.serie)).zeitstrafen || []).filter((y) => y.reportId.includes(zf.id));
  assert.deepStrictEqual(beide.map((y) => [y.cust, y.sekunden]), [[f1.cust, 5], [f1.cust, 10]]);
  assert.strictEqual((await R.alleReports(true)).filter((y) => y.vorfall === zf.id).length, 2);
  assert.strictEqual((await tue("steward", "vorfall-fall", { ...zv, gegen: "14", vergehen: "v-a" })).code, 400);
  c = (await teile(lisa, geraet.b)).cockpit.find((y) => y.id === zf.id);
  assert.ok(c.entschieden && c.urteil.split(", ").length === 2);

  // Update: nur unterschriebene Versionen, nur vollständig, laden nur mit Anmeldung
  const paar = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  require("../api/_lib/flagline-schluessel.js").schluessel = paar.publicKey;
  const paket = (nr, exe) => { const kopf = JSON.stringify({ nr, sha256: crypto.createHash("sha256").update(exe).digest("hex"), groesse: exe.length, neu: ["Schöner"] }); return { kopf, signatur: crypto.sign("sha256", Buffer.from(kopf), paar.privateKey).toString("base64") }; };
  const { STUECK } = require("../api/_lib/liga-flagline.js");
  const hoch = async (wer, p, exe) => { let a; for (let i = 0; i * STUECK < exe.length; i++) a = await tue(wer, "flagline-teil", { ...p, teil: i, daten: exe.subarray(i * STUECK, (i + 1) * STUECK).toString("base64") }); return a; };
  const exe = crypto.randomBytes(STUECK + 1000), p1 = paket(202612240000, exe);
  assert.deepStrictEqual(await (await lesen("was=update", schluessel)).json(), {});
  assert.strictEqual((await lesen("was=update", "falsch")).status, 401);
  assert.ok((await hoch("steward", p1, exe)).error);
  assert.ok((await hoch("leitung", { ...p1, kopf: p1.kopf.replace("Schöner", "Anders") }, exe)).error.includes("unterschrieben"));
  assert.ok((await tue("leitung", "flagline-fertig", p1)).error.includes("vollständig"));
  assert.ok(!(await hoch("leitung", p1, exe)).error);
  assert.ok((await tue("leitung", "flagline-teil", { ...p1, teil: 2, daten: "AAAA" })).error);
  await tue("leitung", "flagline-teil", { ...p1, teil: 1, daten: "AAAA" });
  assert.ok((await tue("leitung", "flagline-fertig", p1)).error.includes("beschädigt"));
  assert.deepStrictEqual(await (await lesen("was=update", schluessel)).json(), {});
  await hoch("leitung", p1, exe);
  assert.ok(!(await tue("leitung", "flagline-fertig", p1)).error);
  assert.deepStrictEqual(await (await lesen("was=update", schluessel)).json(), { ...p1, teile: 2 });
  const stueck = (i, s = schluessel, nr = 202612240000) => lesen(`was=update-teil&nr=${nr}&teil=${i}`, s);
  assert.ok(Buffer.concat([Buffer.from(await (await stueck(0)).arrayBuffer()), Buffer.from(await (await stueck(1)).arrayBuffer())]).equals(exe));
  assert.deepStrictEqual([(await stueck(0, "falsch")).status, (await stueck(2)).status, (await stueck("../x")).status, (await stueck(0, schluessel, 1)).status], [401, 404, 404, 404]);
  const cockpitTeil = await hole(`${basis}/api/liga?r=admin&nur=flagline-teil&nr=202612240000&teil=0`);
  assert.ok(cockpitTeil.headers.get("content-type").includes("json"), "Ohne Anmeldung keine Exe");
  assert.ok((await hoch("leitung", p1, exe)).error.includes("schon veröffentlicht"));
  for (const nr of [202612250000, 202612260000]) { const p = paket(nr, exe); await hoch("leitung", p, exe); assert.ok(!(await tue("leitung", "flagline-fertig", p)).error); }
  const liegt = (await require("../api/_lib/blob.js").blobList("flagline/")).map((x) => x.pathname);
  assert.deepStrictEqual(liegt.sort(), ["flagline/202612250000/00", "flagline/202612250000/01", "flagline/202612260000/00", "flagline/202612260000/01", "flagline/aktuell.json"]);

  // Ohne Rolle in Discord endet der Zugang, auch mit gültigem Schlüssel
  const { signieren } = require("../api/_lib/session.js");
  const fremd = signieren("racewarden", { id: "777777777777777777", name: "Ohne Rolle", rolle: "steward", exp: Date.now() / 1000 + 60 });
  assert.strictEqual((await lesen("was=liste", fremd)).status, 401);
  const alt = signieren("racewarden", { id: "888888888888888888", name: "Alt", rolle: "steward", exp: Date.now() / 1000 - 1 });
  assert.strictEqual((await lesen("was=liste", alt)).status, 401);
  console.log("RaceWarden-Verbindung: alle Prüfungen bestanden");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
