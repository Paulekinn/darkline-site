// Fahrer-Protokoll: Was haben Fahrer im Fahrerbereich geändert? Nur echte Änderungen, keine Logins oder Seitenaufrufe.
//   liga-fahrer-protokoll/<Zeit>-<Discord-ID>-<Zufall>   { wer, art, text }
// Sichtbar nur für die volle Rennleitung. Einträge werden nach 90 Tagen gelöscht (täglicher Lauf) und beim Löschen eines Profils sofort.
const crypto = require("crypto");
const { blobPut, blobDelete, blobList, blobInhalte } = require("./blob");
const Community = require("./liga-community");

const PREFIX = "liga-fahrer-protokoll/";
const TAGE = 90;
const MAX_ANZEIGE = 1000;
const MUSTER = new RegExp(`^${PREFIX}(\\d{15})-([0-9A-Za-z_]+)-[0-9a-f]+$`);

const pfad = (zeit, discordId, zufall) => `${PREFIX}${String(zeit).padStart(15, "0")}-${discordId}-${zufall}`;
function ausPfad(p) {
  const m = MUSTER.exec(p || "");
  return m ? { zeit: Number(m[1]), id: m[2] } : null;
}

/* ---------- Texte ---------- */
const PROFILFELDER = [["iracingName", "Name"], ["custId", "iRacing-ID"], ["irating", "iRating"], ["iratingFormula", "Formula-iRating"], ["nummer", "Startnummer"], ["land", "Land"], ["team", "Team oder Club"], ["kanal", "Kanal"]];
const SCHALTER = [["uebersicht", "Fahrerübersicht"], ["zeigeBild", "Discord-Bild"]];
const wertText = (w) => (w === null || w === undefined || w === "" ? "leer" : String(w));

function profilText(vorher, nachher, wunsch, grund) {
  if (!nachher) return "";
  if (!vorher) return `Neu registriert: #${nachher.nummer}, iRating ${nachher.irating}, iRacing-ID ${nachher.custId}`;
  const teile = PROFILFELDER.filter(([k]) => wertText(vorher[k]) !== wertText(nachher[k])).map(([k, t]) => `${t} ${wertText(vorher[k])} → ${wertText(nachher[k])}`);
  SCHALTER.forEach(([k, t]) => { if (!!vorher[k] !== !!nachher[k]) teile.push(`${t} ${nachher[k] ? "an" : "aus"}`); });
  // Eine neue Startnummer wird erst nach der Freigabe übernommen und steht deshalb noch nicht im Profil
  if (wunsch) teile.push(`Startnummer-Wechsel beantragt ${vorher.nummer} → ${wunsch}${grund ? ` („${grund}“)` : ""}`);
  return teile.length ? `Profil geändert: ${teile.join(", ")}` : "";
}

// Gibt { art, text } zurück oder null, wenn sich nichts geändert hat.
//   vor:  Stand vor der Aktion { profil, alle, teams, community }
//   nach: Stand danach { profil, alle, kat, ergebnis } (ergebnis: Rückgabe der Aktion)
function eintragFuer(b, discordId, vor, nach) {
  const kat = nach.kat;
  const serie = (id) => (kat.serien.find((x) => x.id === id) || {}).name || "Unbekannte Season";
  const antrag = (id) => (vor.community || []).find((a) => a.id === String(id || ""));
  const rennen = (id) => {
    const r = kat.rennen.find((x) => x.id === id);
    if (r) return `${r.titel}${r.serie ? ` (${serie(r.serie)})` : ""}`;
    const a = antrag(Community.idAusRennen(String(id || "")));
    return a ? `${a.titel} (Community-Rennen)` : "Unbekanntes Rennen";
  };
  const klasse = b.fahrzeugklasse ? ` · ${String(b.fahrzeugklasse).slice(0, 40)}` : "";
  const modell = b.modell ? ` · ${String(b.modell).slice(0, 60)}` : "";
  const geaendert = vor.alle !== nach.alle;
  const teams = vor.teams || [];
  const meins = teams.find((t) => (t.mitglieder || []).some((m) => m.discordId === discordId));
  const teamId = () => teams.find((t) => t.id === b.team);
  const name = (liste, id) => ((liste || []).find((x) => x.discordId === String(id || "")) || {}).name || "Fahrer";
  const meinRennen = () => (antrag(b.id) || {}).titel || "Unbekanntes Rennen";

  const meldung = {
    "anmelden": () => geaendert && `Für Rennen angemeldet: ${rennen(b.rennen)}${klasse}`,
    "abmelden": () => geaendert && `Vom Rennen abgemeldet: ${rennen(b.rennen)}`,
    "serie-anmelden": () => geaendert && `Für die Season angemeldet: ${serie(b.serie)}${klasse}${modell}`,
    "serie-abmelden": () => (vor.alle || []).some((e) => e.typ === "serie" && e.serieId === b.serie && e.discordId === discordId) && `Von der Season abgemeldet: ${serie(b.serie)}`,
    "serie-anfragen": () => nach.ergebnis === true && `Beitritt zur Season angefragt: ${serie(b.serie)}${klasse}${modell}`,
    "serie-anfrage-zurueck": () => nach.ergebnis === true && `Beitrittsanfrage zurückgezogen: ${serie(b.serie)}`,
    "briefing-bestaetigen": () => nach.ergebnis === true && `Briefing bestätigt: ${rennen(b.rennen)}`,
    "gast-anfragen": () => nach.ergebnis === true && `Gaststart angefragt: ${rennen(b.rennen)}${klasse}`,
    "gast-anfrage-zurueck": () => nach.ergebnis === true && `Gastanfrage zurückgezogen: ${rennen(b.rennen)}`,
  };
  const profil = {
    "profil": () => profilText(vor.profil, nach.profil, (nach.ergebnis || {}).wunsch, (nach.ergebnis || {}).grund),
    "uebersicht": () => profilText(vor.profil, nach.profil),
    "g61-team": () => nach.ergebnis === true && "Beitritt zum Garage-61-Team angefragt (vom Fahrer bestätigt)",
  };
  const fahrzeug = {
    "fahrzeug-wechseln": () => {
      const { art, eintrag = {} } = nach.ergebnis || {};
      const letzter = (eintrag.wechsel || []).slice(-1)[0] || {};
      if (art === "frei") return `Fahrzeug gewechselt in ${serie(b.serie)}: ${letzter.von} → ${letzter.nach}`;
      if (art === "antrag") return `Fahrzeugwechsel beantragt in ${serie(b.serie)}: ${eintrag.modell} → ${eintrag.antrag.nach}${eintrag.antrag.grund ? ` („${eintrag.antrag.grund}“)` : ""}`;
      return art === "zurueck" && `Antrag auf Fahrzeugwechsel zurückgezogen in ${serie(b.serie)}`;
    },
    "sichtung-abgeben": () => `Sichtungsrunde abgegeben: ${serie(b.serie)}`,
  };
  const team = {
    "team-gruenden": () => `Team gegründet: ${String(b.name || "").trim().slice(0, 60)}`,
    "team-beitreten": () => `Team beigetreten: ${(teams.find((t) => t.einladung === b.code) || {}).name || "Unbekannt"}`,
    "team-anfragen": () => { const t = teamId(); return t && !(t.anfragen || []).some((a) => a.discordId === discordId) && `Beitritt zum Team angefragt: ${t.name}`; },
    "team-anfrage-zurueck": () => { const t = teamId(); return t && (t.anfragen || []).some((a) => a.discordId === discordId) && `Team-Anfrage zurückgezogen: ${t.name}`; },
    "team-anfrage-entscheiden": () => meins && `Team-Anfrage ${b.ja === true ? "angenommen" : "abgelehnt"}: ${name(meins.anfragen, b.fahrer)} (${meins.name})`,
    "team-verlassen": () => meins && ((meins.mitglieder || []).length > 1 ? `Team verlassen: ${meins.name}` : `Team verlassen und damit aufgelöst: ${meins.name}`),
    "team-entfernen": () => meins && meins.mitglieder.some((m) => m.discordId === String(b.fahrer || "")) && `Fahrer aus dem Team entfernt: ${name(meins.mitglieder, b.fahrer)} (${meins.name})`,
    "team-bearbeiten": () => meins && `Team bearbeitet: ${meins.name}${b.name && String(b.name).trim() !== meins.name ? ` → ${String(b.name).trim().slice(0, 60)}` : ""}`,
    "team-link-neu": () => meins && `Neuer Einladungslink für das Team: ${meins.name}`,
    "team-chef": () => meins && `Teamleitung übergeben an ${name(meins.mitglieder, b.fahrer)} (${meins.name})`,
    "team-aufloesen": () => meins && `Team aufgelöst: ${meins.name}`,
    "team-logo": () => meins && `Teamlogo geändert: ${meins.name}`,
    "team-logo-weg": () => meins && `Teamlogo entfernt: ${meins.name}`,
  };
  // Ohne Inhalt: Beschreibung und Beteiligte stehen nur im Report selbst.
  const report = {
    "report-melden": () => `Report eingereicht: ${rennen(b.rennen)}`,
    "report-einspruch": () => "Einspruch gegen ein Urteil eingereicht",
  };
  const community = {
    "community-beantragen": () => `Community-Rennen beantragt: ${String(b.titel || "").trim().slice(0, 80)}`,
    "community-zurueck": () => antrag(b.id) && `Antrag für Community-Rennen zurückgezogen: ${meinRennen()}`,
    "community-banner": () => `Banner geändert: ${meinRennen()}`,
    "community-banner-weg": () => `Banner entfernt: ${meinRennen()}`,
    "community-teilnahme-anfragen": () => nach.ergebnis && `Teilnahme an Community-Rennen angefragt: ${meinRennen()}`,
    "community-teilnahme-zurueck": () => ((antrag(b.id) || {}).anfragen || []).some((a) => a.discordId === discordId) && `Teilnahme-Anfrage zurückgezogen: ${meinRennen()}`,
    "community-teilnahme-entscheiden": () => `Teilnahme-Anfrage ${b.ja === true ? "angenommen" : "abgelehnt"}: ${name((antrag(b.id) || {}).anfragen, b.fahrer)} (${meinRennen()})`,
    "community-bearbeiten": () => `Community-Rennen bearbeitet: ${meinRennen()}`,
    "community-aenderung": () => `Änderung am Community-Rennen beantragt: ${meinRennen()}`,
    "community-aenderung-zurueck": () => `Änderungsantrag zurückgezogen: ${meinRennen()}`,
    "community-absagen": () => `Community-Rennen abgesagt: ${meinRennen()}`,
    "community-ergebnis": () => `Ergebnis hochgeladen: ${meinRennen()}`,
    "community-ergebnis-loeschen": () => `Ergebnis gelöscht: ${meinRennen()}`,
  };
  for (const [art, texte] of Object.entries({ meldung, profil, fahrzeug, team, report, community })) {
    if (!Object.prototype.hasOwnProperty.call(texte, b.aktion)) continue;
    const text = texte[b.aktion]();
    return text ? { art, text: String(text).slice(0, 400) } : null;
  }
  return null;
}

/* ---------- Speichern und Lesen ---------- */
// Ein Fehler beim Protokollieren darf die eigentliche Aktion nicht scheitern lassen.
async function merken(s, b, vor, nach, jetzt = Date.now()) {
  try {
    const e = eintragFuer(b, s.id, vor, nach);
    if (!e) return;
    const wer = (nach.profil && nach.profil.iracingName) || s.name || "";
    await blobPut(pfad(jetzt, s.id, crypto.randomBytes(3).toString("hex")), JSON.stringify({ wer, ...e }), "application/json");
  } catch (e) {
    console.error("Fahrer-Protokoll:", e.message);
  }
}

// Neueste zuerst. Abgelaufenes wird nie gezeigt, auch wenn der tägliche Lauf es noch nicht gelöscht hat.
async function lesen(jetzt = Date.now()) {
  const grenze = jetzt - TAGE * 864e5;
  return (await blobInhalte(PREFIX)).map(([p, inhalt]) => {
    const k = ausPfad(p);
    if (!k || k.zeit < grenze) return null;
    try { return { ...JSON.parse(inhalt), id: k.id, zeit: new Date(k.zeit).toISOString() }; } catch (e) { return null; }
  }).filter(Boolean).sort((a, b) => b.zeit.localeCompare(a.zeit)).slice(0, MAX_ANZEIGE);
}

const loeschenWenn = async (bedingung) => {
  const weg = (await blobList(PREFIX)).map((z) => z.pathname).filter((p) => { const k = ausPfad(p); return k && bedingung(k); });
  if (weg.length) await blobDelete(weg);
  return weg.length;
};
const aufraeumen = (jetzt = Date.now()) => loeschenWenn((k) => k.zeit < jetzt - TAGE * 864e5);
const fahrerLoeschen = (discordId) => loeschenWenn((k) => k.id === String(discordId));

module.exports = { merken, lesen, aufraeumen, fahrerLoeschen, eintragFuer, profilText, pfad, PREFIX, TAGE };
