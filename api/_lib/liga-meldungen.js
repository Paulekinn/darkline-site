// Anfragen an die Rennleitung im Discord mit Status: offen → in Bearbeitung → erledigt.
// Jede Anfrage hat einen Schlüssel (z. B. "gast:<rennen>:<discordId>"). Je Schlüssel gibt es höchstens eine offene Nachricht,
// eine zweite Meldung derselben Anfrage wird nicht noch einmal gepostet.
//
// Mit eigenem Bot (LIGA_BOT_TOKEN + LIGA_DISCORD_KANAL_ANFRAGEN) kommen die Nachrichten mit Knöpfen „Ich kümmere mich“ und „Erledigt“.
// Die Klicks schickt Discord an /api/liga?r=discord (Interactions Endpoint URL der Anwendung, geprüft mit LIGA_BOT_PUBLIC_KEY).
// Ohne Bot geht es wie bisher über den Webhook, die Nachricht ändert sich dann nur bei Entscheidungen im Cockpit (ohne Knöpfe).
// Mit LIGA_DISCORD_KANAL_ARCHIV wandern erledigte Anfragen (nur mit Bot) in den Archiv-Kanal.
const crypto = require("crypto");
const D = require("./liga-daten");

const PFAD = "liga/daten/discord-meldungen.json";
const API = "https://discord.com/api/v10";
const COCKPIT = "https://darklineperformance.de/liga-admin";
const AUFHEBEN_TAGE = 60;

const botToken = () => process.env.LIGA_BOT_TOKEN || "";
const anfragenKanal = () => process.env.LIGA_DISCORD_KANAL_ANFRAGEN || "";
const archivKanal = () => process.env.LIGA_DISCORD_KANAL_ARCHIV || "";
const mitBot = () => !!(botToken() && anfragenKanal());
const webhookName = () => (process.env.LIGA_DISCORD_WEBHOOK_ANFRAGEN ? "LIGA_DISCORD_WEBHOOK_ANFRAGEN" : "LIGA_DISCORD_WEBHOOK_TEAM");

// Ergebnis → Zeichen, Text, Farbe der Karte
const ERGEBNIS = {
  ja: ["✅", "Freigegeben", 0x1fa64a],
  nein: ["❌", "Abgelehnt", 0x8b1d24],
  zurueck: ["↩️", "Vom Fahrer zurückgezogen", 0x6b7280],
  erledigt: ["✅", "Erledigt", 0x1fa64a],
  team: ["✅", "Im Garage-61-Team", 0x1fa64a],
  ohneTeam: ["⚪", "Erledigt, Fahrer ist nicht im Garage-61-Team", 0x6b7280],
};
const FARBE_BEARBEITUNG = 0xf5c518;

const uhrzeit = (iso) => new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/* ---------- Nachricht aus dem gespeicherten Eintrag ---------- */

// Die Statuszeile steht als „author“ über dem Titel, so sieht man sie ohne Aufklappen.
function karteMitStatus(e) {
  const k = { ...e.karte };
  delete k.author;
  if (e.status === "bearbeitung") return { ...k, color: FARBE_BEARBEITUNG, author: { name: `🟡 In Bearbeitung: ${e.wer || "jemand"}` } };
  if (e.status === "erledigt") {
    const [zeichen, text, farbe] = ERGEBNIS[e.ergebnis] || ERGEBNIS.erledigt;
    const wer = e.wer ? ` · ${e.wer}` : "";
    return { ...k, color: farbe, author: { name: `${zeichen} ${text}${wer} · ${uhrzeit(e.erledigt)}`.slice(0, 256) } };
  }
  return k;
}

// Knöpfe nur mit Bot (normale Webhooks dürfen keine Knöpfe senden). Erledigte Anfragen behalten nur den Link.
function knoepfe(e) {
  const link = { type: 2, style: 5, label: e.linkText || "Im Cockpit öffnen", url: e.link || COCKPIT };
  const zeile = e.status === "erledigt" ? [link] : [
    ...(e.status === "offen" ? [{ type: 2, style: 1, label: "Ich kümmere mich", custom_id: `m:n:${e.nr}` }] : [{ type: 2, style: 2, label: "Übernehmen", custom_id: `m:n:${e.nr}` }]),
    { type: 2, style: 3, label: "Erledigt", custom_id: `m:f:${e.nr}` },
    link,
  ];
  return [{ type: 1, components: zeile }];
}

function nachricht(e, { mitKnoepfen = e.art === "bot" } = {}) {
  return {
    content: e.status === "erledigt" ? "" : e.inhalt || "",
    embeds: [karteMitStatus(e)],
    allowed_mentions: { parse: [] },
    ...(mitKnoepfen ? { components: knoepfe(e) } : {}),
  };
}

/* ---------- Discord ---------- */

async function discord(methode, pfad, body) {
  const antwort = await fetch(`${API}${pfad}`, { method: methode, headers: { Authorization: `Bot ${botToken()}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(4000), ...(body ? { body: JSON.stringify(body) } : {}) });
  // Discord nennt den Grund im Text, z. B. 50001 „Missing Access“ (Kanal nicht sichtbar) oder 50013 „Missing Permissions“
  if (!antwort.ok) throw new Error(`Discord ${methode} ${pfad.split("/")[1]}: ${antwort.status} ${await antwort.text().then((t) => t.slice(0, 200), () => "")}`);
  return antwort.status === 204 ? null : antwort.json();
}

// Postet die Nachricht neu und liefert { art, kanal, id, ziel }. Klappt der Bot nicht, geht es über den Webhook, damit keine Anfrage verloren geht.
async function posten(e, rollen, mitKnoepfen = true) {
  const erst = { ...nachricht(e, { mitKnoepfen }), allowed_mentions: rollen.length ? { roles: rollen } : { parse: [] } };
  if (mitBot()) {
    try {
      const m = await discord("POST", `/channels/${anfragenKanal()}/messages`, erst);
      return { art: "bot", kanal: anfragenKanal(), id: m.id };
    } catch (err) {
      console.error("Liga-Meldung über den Bot fehlgeschlagen, nehme den Webhook:", err.message);
    }
  }
  const ziel = webhookName();
  const url = process.env[ziel];
  if (!url) return null;
  const { components, ...ohneKnoepfe } = erst;
  const antwort = await fetch(`${url}${url.includes("?") ? "&" : "?"}wait=true`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(4000), body: JSON.stringify(ohneKnoepfe) });
  if (!antwort.ok) throw new Error(`Webhook: ${antwort.status}`);
  const m = await antwort.json().catch(() => ({}));
  return { art: "webhook", ziel, id: m.id || "" };
}

// Bringt die Nachricht im Discord auf den Stand des Eintrags. Mit Archiv wandert eine erledigte Anfrage dorthin.
async function aktualisieren(e) {
  if (!e.id) return e;
  if (e.art === "webhook") {
    const url = process.env[e.ziel];
    if (!url) return e;
    const antwort = await fetch(`${url.split("?")[0]}/messages/${e.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(4000), body: JSON.stringify(nachricht(e)) });
    if (!antwort.ok) throw new Error(`Webhook bearbeiten: ${antwort.status}`);
    return e;
  }
  if (e.status === "erledigt" && archivKanal() && e.kanal !== archivKanal()) {
    const m = await discord("POST", `/channels/${archivKanal()}/messages`, nachricht(e));
    await discord("DELETE", `/channels/${e.kanal}/messages/${e.id}`).catch((err) => console.warn("Liga-Meldung: alte Nachricht löschen:", err.message));
    return { ...e, kanal: archivKanal(), id: m.id };
  }
  await discord("PATCH", `/channels/${e.kanal}/messages/${e.id}`, nachricht(e));
  return e;
}

/* ---------- Speicher ---------- */

const leer = () => ({ eintraege: {} });
async function lesen() {
  const t = await require("./blob").blobGet(PFAD);
  return t ? JSON.parse(t) : leer();
}
// Erledigte Einträge werden nach einiger Zeit vergessen, damit die Datei klein bleibt.
function aufraeumen(d, jetzt = Date.now()) {
  const grenze = jetzt - AUFHEBEN_TAGE * 864e5;
  for (const [k, e] of Object.entries(d.eintraege)) if (e.status === "erledigt" && new Date(e.erledigt).getTime() < grenze) delete d.eintraege[k];
  return d;
}
const aendern = (fn) => D.jsonAendern(PFAD, (alt) => fn(aufraeumen({ eintraege: { ...((alt && alt.eintraege) || {}) } })), leer);
const speichern = (schluessel, e) => aendern((d) => {
  if (!d.eintraege[schluessel] || d.eintraege[schluessel].nr !== e.nr) return undefined;
  d.eintraege[schluessel] = e;
  return d;
});

/* ---------- Ablauf ---------- */

// Neue Anfrage melden. Liefert true, wenn sie im Discord steht (auch, wenn sie dort schon offen war).
// extra: { link, linkText, name } – name ist z. B. der iRacing-Name für den Abgleich mit Garage 61.
async function melden(schluessel, karte, rollen = [], extra = {}) {
  const nr = crypto.randomBytes(6).toString("hex");
  let schonOffen = false;
  const e = { nr, schluessel, status: "offen", karte, inhalt: rollen.map((r) => `<@&${r}>`).join(" "), zeit: new Date().toISOString(), ...extra };
  // Erst eintragen, dann posten: So meldet ein doppelter Klick nicht zweimal.
  // Ist der Speicher nicht erreichbar, geht die Anfrage trotzdem raus, nur ohne Status.
  let gemerkt = true;
  await aendern((d) => {
    const alt = d.eintraege[schluessel];
    if (alt && alt.status !== "erledigt") { schonOffen = true; return undefined; }
    d.eintraege[schluessel] = e;
    return d;
  }).catch((err) => { gemerkt = false; console.warn("Liga-Meldung vormerken:", err.message); });
  if (schonOffen) return true;
  if (!gemerkt) return posten(e, rollen, false).then((ort) => !!ort, () => false);
  let ort = null;
  try {
    ort = await posten(e, rollen);
  } catch (err) {
    console.error("Liga-Meldung fehlgeschlagen:", err.message);
  }
  if (!ort) {
    await aendern((d) => (d.eintraege[schluessel] && d.eintraege[schluessel].nr === nr ? (delete d.eintraege[schluessel], d) : undefined)).catch(() => {});
    return false;
  }
  await speichern(schluessel, { ...e, ...ort }).catch((err) => console.warn("Liga-Meldung merken:", err.message));
  return true;
}

// Anfrage abschließen (Cockpit, Fahrer zieht zurück, Garage 61 erkannt oder Knopf). Ohne offenen Eintrag passiert nichts.
async function abschliessen(schluessel, ergebnis, wer = "") {
  let fertig = null;
  await aendern((d) => {
    const e = d.eintraege[schluessel];
    if (!e || e.status === "erledigt") return undefined;
    fertig = { ...e, status: "erledigt", ergebnis, wer: wer || (ergebnis === "zurueck" ? "" : e.wer || ""), erledigt: new Date().toISOString() };
    d.eintraege[schluessel] = fertig;
    return d;
  });
  if (!fertig) return null;
  try {
    const neu = await aktualisieren(fertig);
    if (neu !== fertig) await speichern(schluessel, neu);
    return neu;
  } catch (err) {
    console.warn("Liga-Meldung abschließen:", err.message);
    return fertig;
  }
}

// Nach einer Entscheidung im Cockpit: welche Anfrage dadurch erledigt ist und wie.
const NACH_AKTION = {
  "anfrage-entscheiden": (b) => [`beitritt:${b.serie}:${b.discordId}`, b.ja === true ? "ja" : "nein"],
  "gast-entscheiden": (b) => [`gast:${b.rennen}:${b.discordId}`, b.ja === true ? "ja" : "nein"],
  "fahrzeug-entscheiden": (b) => [`fahrzeug:${b.serie}:${b.discordId}`, b.ja === true ? "ja" : "nein"],
  "nummer-bestaetigen": (b) => [`nummer:${b.discordId}`, "ja"],
  "nummer-ablehnen": (b) => [`nummer:${b.discordId}`, "nein"],
  "community-entscheiden": (b) => [`community:${b.id}`, b.ja === true ? "ja" : "nein"],
  "community-aenderung-entscheiden": (b) => [`community-aenderung:${b.id}`, b.ja === true ? "ja" : "nein"],
  "g61-anfrage-erledigt": (b) => [`g61:${b.discordId}`, "erledigt"],
};
function nachAktion(body, wer) {
  const f = NACH_AKTION[body && body.aktion];
  if (!f) return Promise.resolve(null);
  const [schluessel, ergebnis] = f(body);
  return abschliessen(schluessel, ergebnis, wer).catch((err) => console.warn("Liga-Meldung nach Aktion:", err.message));
}

// Offene Garage-61-Anfragen schließen, sobald der Fahrer im Team ist. mitglieder: Liste aus Sichtung.teamMitglieder().
async function g61Abgleichen(mitgliederLaden) {
  const offen = Object.values((await lesen()).eintraege).filter((e) => e.schluessel.startsWith("g61:") && e.status !== "erledigt" && e.name);
  if (!offen.length) return [];
  const { namensKern } = require("./liga-sichtung");
  const drin = new Set((await mitgliederLaden()).map((m) => namensKern(m.name)));
  const fertig = offen.filter((e) => drin.has(namensKern(e.name)));
  for (const e of fertig) await abschliessen(e.schluessel, "team", "Garage 61");
  return fertig.map((e) => e.schluessel);
}

/* ---------- Klicks aus Discord ---------- */

const ROLLEN = () => String(process.env.LIGA_ADMIN_ROLE_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
// Knöpfe darf die Rennleitung drücken (Rolle aus LIGA_ADMIN_ROLE_IDS) und wer im Server Administrator ist.
function darf(member) {
  if (!member) return false;
  if ((member.roles || []).some((r) => ROLLEN().includes(r))) return true;
  try { return (BigInt(member.permissions || "0") & 8n) === 8n; } catch (e) { return false; }
}
const nameVon = (member) => (member && (member.nick || (member.user && (member.user.global_name || member.user.username)))) || "jemand";

// Ed25519-Prüfung wie von Discord verlangt. Ohne gültige Signatur antwortet die Seite mit 401.
function signaturOk(roh, signatur, zeit, schluessel = process.env.LIGA_BOT_PUBLIC_KEY) {
  if (!schluessel || !signatur || !zeit) return false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(schluessel, "hex")]), format: "der", type: "spki" });
    return crypto.verify(null, Buffer.from(zeit + roh), key, Buffer.from(signatur, "hex"));
  } catch (e) {
    return false;
  }
}

const rohLesen = async (req) => {
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  if (typeof req.body === "string") return req.body;
  const teile = [];
  for await (const t of req) teile.push(t);
  return Buffer.concat(teile).toString("utf8");
};
const kurz = (text) => ({ type: 4, data: { content: text, flags: 64 } });

// Ist der Fahrer im Team? Beim Klick frisch gefragt, damit eine gerade erteilte Freigabe zählt. null: Garage 61 antwortet nicht.
async function g61Frisch(name) {
  const Sichtung = require("./liga-sichtung");
  const G61 = require("./g61");
  try {
    const t = await Promise.race([G61.g61Get(`/teams/${Sichtung.teamSlug()}`, {}, "G61_SICHTUNG_TOKEN"), new Promise((_, nein) => setTimeout(() => nein(new Error("Zeit")), 1500))]);
    return (t.members || t.drivers || []).some((m) => Sichtung.namensKern(Sichtung.g61Name(m)) === Sichtung.namensKern(name));
  } catch (e) {
    return null;
  }
}

// Verarbeitet einen Knopfdruck und liefert die Antwort an Discord.
async function knopf(i) {
  const [, was, nr] = /^m:([nf]):([0-9a-f]+)$/.exec((i.data && i.data.custom_id) || "") || [];
  if (!was) return kurz("Diesen Knopf kenne ich nicht.");
  if (!darf(i.member)) return kurz("Das kann nur die Rennleitung.");
  const wer = nameVon(i.member);
  const e = Object.values((await lesen()).eintraege).find((x) => x.nr === nr);
  if (!e) return kurz("Diese Anfrage ist nicht mehr gespeichert.");
  if (e.status === "erledigt") return { type: 7, data: nachricht(e) };
  if (was === "n") {
    const neu = { ...e, status: "bearbeitung", wer };
    await speichern(e.schluessel, neu);
    return { type: 7, data: nachricht(neu) };
  }
  // Erledigt: bei Garage 61 steht dabei, ob der Fahrer wirklich im Team ist
  let ergebnis = "erledigt";
  if (e.schluessel.startsWith("g61:") && e.name) {
    const drin = await g61Frisch(e.name);
    if (drin === true) ergebnis = "team";
    if (drin === false) ergebnis = "ohneTeam";
  }
  const fertig = await abschliessen(e.schluessel, ergebnis, wer);
  if (!fertig) return kurz("Die Anfrage war schon erledigt.");
  // Ins Archiv verschoben: Die Nachricht hier gibt es nicht mehr, Discord bekommt nur die Bestätigung.
  return fertig.kanal !== e.kanal ? { type: 6 } : { type: 7, data: nachricht(fertig) };
}

async function interaktion(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Nicht erlaubt" });
  const roh = await rohLesen(req);
  const kopf = (n) => (req.headers || {})[n];
  if (!signaturOk(roh, kopf("x-signature-ed25519"), kopf("x-signature-timestamp"))) return res.status(401).json({ error: "Ungültige Signatur" });
  const i = JSON.parse(roh);
  if (i.type === 1) return res.status(200).json({ type: 1 });
  if (i.type === 3) return res.status(200).json(await knopf(i));
  return res.status(200).json(kurz("Das kann ich nicht."));
}

module.exports = { melden, abschliessen, nachAktion, g61Abgleichen, interaktion, knopf, nachricht, karteMitStatus, signaturOk, darf, mitBot, lesen, PFAD, NACH_AKTION };
