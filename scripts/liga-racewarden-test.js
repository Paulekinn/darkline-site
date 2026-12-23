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

  // Ohne Rolle in Discord endet der Zugang, auch mit gültigem Schlüssel
  const { signieren } = require("../api/_lib/session.js");
  const fremd = signieren("racewarden", { id: "777777777777777777", name: "Ohne Rolle", rolle: "steward", exp: Date.now() / 1000 + 60 });
  assert.strictEqual((await lesen("was=liste", fremd)).status, 401);
  const alt = signieren("racewarden", { id: "888888888888888888", name: "Alt", rolle: "steward", exp: Date.now() / 1000 - 1 });
  assert.strictEqual((await lesen("was=liste", alt)).status, 401);
  console.log("RaceWarden-Verbindung: alle Prüfungen bestanden");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
