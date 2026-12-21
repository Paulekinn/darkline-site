// Gesperrte Startnummern: Fahrer können sie nicht selbst wählen oder beantragen. Wer eine schon fährt, behält sie,
// und die Rennleitung kann sie über das Profil eines Fahrers trotzdem vergeben.
//   liga/nummernsperren.json  [{ von: 1, bis: 1, grund, seit, durch }]   Der Grund ist intern.
const { blobGet } = require("./blob");
const D = require("./liga-daten");
const { Hinweis } = D;

const PFAD = "liga/nummernsperren.json";
const MAX = 200;

const text = (e) => (e.von === e.bis ? `#${e.von}` : `#${e.von} bis #${e.bis}`);
const sortiert = (liste) => [...liste].sort((a, b) => a.von - b.von || a.bis - b.bis);

async function lesen() {
  const t = await blobGet(PFAD);
  return t ? sortiert(JSON.parse(t)) : [];
}

const istGesperrt = (liste, nummer) => !!nummer && liste.some((e) => nummer >= e.von && nummer <= e.bis);

// „1, 88, 100-110“ → [{ von, bis }]
function pruefe(eingabe) {
  const teile = String(eingabe || "").replace(/#/g, "").replace(/\s*(?:[-–—]|\bbis\b)\s*/gi, "-").split(/[\s,;]+/).filter(Boolean);
  if (!teile.length) throw new Hinweis("Bitte gib mindestens eine Startnummer ein, zum Beispiel 88 oder 100-110.");
  const bereiche = teile.map((t) => {
    const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(t);
    const von = m ? Number(m[1]) : 0, bis = m ? Number(m[2] || m[1]) : 0;
    if (!von || !bis) throw new Hinweis(`„${t}“ ist keine gültige Startnummer. Möglich sind 1 bis 999, zum Beispiel 88 oder 100-110.`);
    if (von > bis) throw new Hinweis(`Beim Bereich „${t}“ muss die kleinere Nummer vorne stehen.`);
    return { von, bis };
  });
  return bereiche.filter((b, i) => bereiche.findIndex((x) => x.von === b.von && x.bis === b.bis) === i);
}

async function sperren(eingabe, grund, durch) {
  const neu = pruefe(eingabe);
  const zusatz = { grund: String(grund || "").trim().replace(/\s+/g, " ").slice(0, 120), seit: new Date().toISOString(), durch: String(durch || "") };
  return sortiert(await D.jsonAendern(PFAD, (alt) => {
    const doppelt = neu.find((n) => alt.some((a) => n.von >= a.von && n.bis <= a.bis));
    if (doppelt) throw new Hinweis(`${text(doppelt)} ist schon gesperrt.`);
    if (alt.length + neu.length > MAX) throw new Hinweis(`Es sind höchstens ${MAX} Einträge möglich. Fasse Nummern als Bereich zusammen, zum Beispiel 100-110.`);
    return [...alt, ...neu.map((n) => ({ ...n, ...zusatz }))];
  }, () => []));
}

async function freigeben(von, bis) {
  return sortiert(await D.jsonAendern(PFAD, (alt) => {
    const rest = alt.filter((e) => !(e.von === Number(von) && e.bis === Number(bis)));
    return rest.length === alt.length ? undefined : rest;
  }, () => []));
}

// Für die Wahl durch den Fahrer. Der Grund wird nicht genannt.
async function pruefeWahl(nummer) {
  if (istGesperrt(await lesen(), nummer)) throw new Hinweis(`Die Startnummer ${nummer} ist nicht verfügbar. Bitte wähle eine andere.`);
}

module.exports = { lesen, istGesperrt, pruefe, sperren, freigeben, pruefeWahl, text };
