// Hall of Fame: Champions je Season und Klasse, Season-Preise, Event-Sieger und ewige Bestenliste.
// Wie die Abzeichen wird alles bei jedem Abruf aus den öffentlichen Tabellen gerechnet, es gibt nichts zu pflegen.
// Seasons und Events zählen erst, wenn sie beendet sind. Serien mit Haken „Testlauf“ bleiben ganz außen vor.
const { istLiga, beendet, seasonPreise } = require("./liga-abzeichen");
const { podienVon } = require("./liga-events");

const PLAETZE = 5, HOECHSTENS = 10;
const hatRennen = (t) => !!t && Array.isArray(t.klassen) && (t.rennen || []).length > 0;

// Die besten je Zähler. Bei Gleichstand derselbe Platz. Gleichauf Liegende stehen nur gemeinsam drin: Passt eine Gruppe nicht
// mehr in die Liste, entfällt sie ganz, statt nach Alphabet abzuschneiden.
function bestenliste(fahrer, feld) {
  const liste = fahrer.filter((f) => f[feld] > 0).sort((a, b) => b[feld] - a[feld] || a.name.localeCompare(b.name, "de"));
  return liste.map((f) => ({ pid: f.pid, name: f.name, wert: f[feld], platz: liste.findIndex((x) => x[feld] === f[feld]) + 1 }))
    .filter((f) => f.platz <= PLAETZE && liste.filter((x) => x[feld] >= f.wert).length <= HOECHSTENS);
}

// profilVon: (pid) => öffentliche Angaben (nummer, land, bild) oder null
function berechne({ serien: alleSerien, tabellen, profilVon = () => null, tipper = new Map() }) {
  const serien = alleSerien.filter((s) => !s.testlauf && hatRennen(tabellen.get(s.id)));
  const person = (f) => {
    const p = (f.pid && profilVon(f.pid)) || {};
    return { pid: f.pid || "", name: f.name, nummer: p.nummer || null, land: p.land || "", bild: p.bild || "" };
  };
  const kopf = (s, start) => ({ serie: s.id, name: s.name, saison: s.saison || "", farbe: s.farbe || "rot", ende: start });
  const neuesteZuerst = (a, b) => String(b.ende).localeCompare(String(a.ende));

  const preise = seasonPreise(serien, tabellen);
  const seasons = serien.filter((s) => istLiga(s) && beendet(s)).map((s) => {
    const t = tabellen.get(s.id);
    const klassen = t.klassen.map((k) => ({
      name: k.name,
      podium: (k.fahrer || []).filter((f) => f.pos >= 1 && f.pos <= 3).sort((a, b) => a.pos - b.pos).map((f) => ({ ...person(f), platz: f.pos, punkte: f.punkte })),
    })).filter((k) => k.podium.length);
    const p = preise.get(s.id) || { rookies: [], fairplay: [] };
    return {
      ...kopf(s, t.rennen[t.rennen.length - 1].start), rennen: t.rennen.length, klassen,
      rookies: p.rookies.map((r) => ({ ...person(r.fahrer), klasse: klassen.length > 1 ? r.klasse : "" })),
      fairplay: p.fairplay.map(person),
      tipper: (!s.ohneTippspiel && tipper.get(s.id)) || [],
    };
  }).filter((s) => s.klassen.length).sort(neuesteZuerst);

  const events = serien.filter((s) => !istLiga(s) && beendet(s)).map((s) => {
    const p = podienVon(tabellen.get(s.id));
    return p && { ...kopf(s, p.start), klassen: p.klassen.map((k) => ({ name: p.klassen.length > 1 ? k.name : "", podium: k.podium.map((f) => ({ ...person(f), platz: f.platz })) })) };
  }).filter(Boolean).sort(neuesteZuerst);

  // Ewige Bestenliste: alle gewerteten Rennen, auch aus laufenden Seasons, wie die Bilanz im Profil
  const je = new Map();
  for (const s of serien) for (const k of tabellen.get(s.id).klassen) for (const f of k.fahrer || []) {
    if (!f.pid) continue;
    const e = je.get(f.pid) || je.set(f.pid, { pid: f.pid, name: f.name, siege: 0, podien: 0, poles: 0, starts: 0 }).get(f.pid);
    for (const r of f.rennen || []) {
      if (!r) continue;
      e.starts++;
      if (r.platz === 1) e.siege++;
      if (r.platz >= 1 && r.platz <= 3) e.podien++;
      if (r.pole) e.poles++;
    }
  }
  const fahrer = [...je.values()];
  const rekorde = [["siege", "Siege"], ["podien", "Podien"], ["poles", "Poles"], ["starts", "Starts"]].map(([id, titel]) => ({ id, titel, liste: bestenliste(fahrer, id) })).filter((r) => r.liste.length);
  return { seasons, events, rekorde };
}

// Gibt es schon einen Champion oder Event-Sieger? Erst dann zeigt die Fahrerseite den Reiter.
const hatInhalt = (serien, tabellen) => { const h = berechne({ serien, tabellen }); return h.seasons.length + h.events.length > 0; };

// ?r=ruhmeshalle
async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Nicht erlaubt" });
  const P = require("./liga-profil");
  const { serien } = await require("./liga-daten").katalog(false);
  // Ein Fehler im Tippspiel blendet nur den Tippkönig aus.
  const tipps = require("./liga-tippspiel").koenige().catch((e) => { console.warn("Hall of Fame, Tippkönig:", e.message); return new Map(); });
  const [tabellen, profile, tipper] = await Promise.all([P.alleTabellen(serien), P.oeffentlicheProfile(), tipps]);
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120");
  return res.status(200).json(berechne({ serien, tabellen, profilVon: (pid) => profile[pid] || null, tipper }));
}

module.exports = handler;
Object.assign(module.exports, { berechne, hatInhalt });
