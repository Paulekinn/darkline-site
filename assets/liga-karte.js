/* Fahrerkarte: gemeinsamer Aufbau für Ligaseite, Fahrerbereich und Profilseite */
(function () {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const WERTE = [["Speed", "speed", "s"], ["Sauberkeit", "sauberkeit", "c"], ["Racecraft", "racecraft", "r"], ["Konstanz", "konstanz", "k"]];
  const rang = (w) => (w === null || w === undefined ? "r-offen" : w >= 85 ? "r-gold" : w >= 70 ? "r-silber" : "r-bronze");
  const podium = (p) => (p >= 1 && p <= 3 ? `p${p}` : "");
  // Wählbare Klassenfarben (Name, Bezeichnung, Farbwert). Die CSS-Klassen k-f-<name> stehen in liga.css.
  const KLASSEN_FARBEN = [["rot", "Rot", "#ff4a54"], ["orange", "Orange", "#ff8a4c"], ["gelb", "Gelb", "#ffb020"], ["gruen", "Grün", "#3fd277"], ["tuerkis", "Türkis", "#2fd6c3"], ["blau", "Blau", "#62bdff"], ["lila", "Lila", "#c58bff"], ["pink", "Pink", "#ff6fb5"], ["weiss", "Weiß", "#e8ecea"]];
  const klassenFarbwert = (name) => (KLASSEN_FARBEN.find(([n]) => n === name) || [])[2] || "";
  // Gewählte Farbe, sonst automatisch: oberste Klasse rot, unterste grün, dazwischen gelb
  const klassenFarbe = (k) => (k.gesamt || k.offen ? "k-ges" : k.farbe && klassenFarbwert(k.farbe) ? `k-f-${k.farbe}` : k.max == null ? "k-pro" : k.min === 0 ? "k-am" : "k-mid");
  // Banner je Art der Season (img/liga/banner-<art>.webp). In BANNER steht, welche Dateien es schon gibt; fehlt eine, nimmt die Seite „allgemein“.
  const BANNER = ["allgemein", "multiclass", "gt3", "gt4", "prototypen", "formula", "event"];
  const bannerArt = (s) => {
    if (!s) return "allgemein";
    if (s.typ === "event") return "event";
    if (s.kategorie === "Formula") return "formula";
    const klassen = [...new Set((s.fahrzeugklassen || []).map((k) => String(typeof k === "string" ? k : (k && (k.name || k.klasse)) || "").toUpperCase().trim()).filter(Boolean))];
    if (klassen.length > 1) return "multiclass";
    const k = klassen[0] || "";
    if (/^(GT3|GTD)/.test(k)) return "gt3";
    if (/^GT4/.test(k)) return "gt4";
    if (/^(GTP|LMP|LMDH|LMH|HYPER|DPI)/.test(k)) return "prototypen";
    return "allgemein";
  };
  const banner = (s) => { const art = bannerArt(s); return `img/liga/banner-${BANNER.includes(art) ? art : "allgemein"}.webp`; };
  const bildVon = (id, version, serie) => (version ? `api/liga?r=bild&k=${encodeURIComponent(`serie-${id}`)}&v=${encodeURIComponent(version)}` : banner(serie));
  const avatarVon = (pid, version) => `api/liga?r=bild&k=${encodeURIComponent(`fahrer-${pid}`)}&v=${encodeURIComponent(version)}`;
  const flagge = (code) => { const q = window.LigaFlaggen.quelle(code); return q ? `<img class="liga-flagge" src="${esc(q)}" alt="${esc(window.LigaFlaggen.name(code))}" title="${esc(window.LigaFlaggen.name(code))}" width="20" height="15">` : ""; };
  const werte = (c) => `<div class="liga-fk-werte">${WERTE.map(([label, feld, art]) => { const w = c[feld] ?? null; return `<div class="w-${art}"><span>${label}</span><span class="liga-fk-balken"><i style="width:${w === null ? 0 : w}%"></i></span><b>${w === null ? "–" : w}</b></div>`; }).join("")}</div>`;
  const formKasten = (r) => (!r ? '<i class="leer" title="Nicht gefahren">–</i>' : r.status !== "OK" ? `<i class="aus" title="${esc(r.status)}">${esc(r.status)}</i>` : `<i class="${podium(r.platz)}" title="Platz ${r.platz}">${r.platz}</i>`);

  // Kurze Erklärung je Abzeichen (Tooltip); ausführlich im Regelwerk unter „Fahrerkarte“
  const ABZEICHEN_INFO = {
    hattrick: "Sieg, Pole-Position und schnellste Runde im selben Rennen",
    siege: "Mindestens 3 Siege hintereinander",
    podest: "Mindestens 3 Podestplätze hintereinander",
    sauber: "Rennen ohne einen einzigen Incident (ab 2)",
    comeback: "In einem Rennen mindestens 5 Plätze aufgeholt",
    ziel: "Jedes Rennen der Season gefahren und gewertet (ab 3 Rennen)",
  };
  const HILFE = "/regelwerk?teil=karte";

  // d: name, serie, serieName, bildVersion, klasse, pos, punkte, rennenGesamt, rennen, karte, pid, profil, hilfe (Link „?“ zur Erklärung, nur wenn die Karte selbst kein Link ist)
  function inhalt(d) {
    const c = d.karte;
    const p = d.profil || {};
    const hinweis = c.rating !== null ? "Darkline Rating" : d.rennenGesamt < 3 ? "Einzelwertung" : "Noch in Wertung";
    const avatar = p.bild && d.pid ? `<img class="liga-fk-avatar" src="${esc(avatarVon(d.pid, p.bild))}" alt="" width="48" height="48">` : "";
    return `<div class="liga-fk-bild" style="background-image:url('${esc(bildVon(d.serie, d.bildVersion, d.serieInfo))}')" aria-hidden="true"></div>
      <div class="liga-fk-kopf"><div class="liga-fk-rating" title="${c.rating !== null ? "Gesamtwert aus Speed, Sauberkeit, Racecraft und Konstanz" : "Das Darkline Rating erscheint ab 3 gefahrenen Rennen"}"><b>${c.rating === null ? "–" : c.rating}</b><span>${esc(hinweis)}</span></div><span class="liga-fk-ecke"><span class="liga-fk-klasse" title="iRating-Klasse in dieser Wertung">${esc(d.klasse)}</span>${d.hilfe ? `<a class="liga-fk-hilfe" href="${HILFE}" title="Was bedeutet die Fahrerkarte?" aria-label="Erklärung der Fahrerkarte">?</a>` : ""}</span></div>
      <div class="liga-fk-fahrer">${avatar}<div class="liga-fk-name"><strong>${p.nummer ? `<span class="liga-fk-nummer">#${esc(p.nummer)}</span> ` : ""}${esc(d.name)}</strong><small>${flagge(p.land)}${esc(d.serieName)} · P${d.pos}${d.serieTyp === "event" ? "" : ` · ${d.punkte} Punkte`}</small></div></div>
      ${werte(c)}
      <div class="liga-fk-form" aria-label="Ergebnisse der letzten Rennen">${d.rennen.slice(-6).map(formKasten).join("")}</div>
      ${c.abzeichen.length ? `<div class="liga-fk-abzeichen">${c.abzeichen.map((a) => `<span class="a-${esc(a.art)}"${ABZEICHEN_INFO[a.art] ? ` title="${esc(ABZEICHEN_INFO[a.art])}"` : ""}>${esc(a.text)}</span>`).join("")}</div>` : ""}`;
  }

  // Farben der Fahrzeugklassen an einer Stelle, unbekannte Klassen bekommen immer dieselbe Farbe aus der Reihe.
  const FAHRZEUG_FARBEN = { GTP: "#ff4a54", LMP2: "#62bdff", LMP3: "#2fd6c3", GT3: "#ffb020", GTD: "#ffb020", GT4: "#3fd277", TCR: "#c58bff" };
  const FAHRZEUG_REIHE = ["#62bdff", "#c58bff", "#2fd6c3", "#ffb020", "#3fd277", "#ff8a4c"];
  function fahrzeugFarbe(name) {
    const schluessel = String(name || "").toUpperCase().replace(/\s+/g, "");
    const treffer = Object.keys(FAHRZEUG_FARBEN).find((k) => schluessel.startsWith(k));
    return treffer ? FAHRZEUG_FARBEN[treffer] : FAHRZEUG_REIHE[[...schluessel].reduce((t, c) => t + c.charCodeAt(0), 0) % FAHRZEUG_REIHE.length];
  }

  // iRacing-Kategorie als Abzeichen. Ältere Serien ohne Angabe gelten als Sports Car.
  const KATEGORIEN = { Sports_Car: "Sports Car", Formula: "Formula", Oval: "Oval", Dirt_Road: "Dirt Road", Dirt_Oval: "Dirt Oval" };
  const kategorieBadge = (kategorie, klein) => {
    const k = KATEGORIEN[kategorie] ? kategorie : "Sports_Car";
    return `<span class="liga-kat kat-${k.toLowerCase().replace(/_/g, "-")}${klein ? " klein" : ""}">${KATEGORIEN[k]}</span>`;
  };

  window.LigaKarte = { HILFE, ABZEICHEN_INFO, WERTE, rang, klassenFarbe, KATEGORIEN, kategorieBadge, KLASSEN_FARBEN, klassenFarbwert, fahrzeugFarbe, bildVon, banner, bannerArt, avatarVon, flagge, werte, inhalt };
})();
