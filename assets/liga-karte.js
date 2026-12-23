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
      <div class="liga-fk-fahrer">${avatar}<div class="liga-fk-name"><strong>${p.nummer ? `<span class="liga-fk-nummer">#${esc(p.nummer)}</span> ` : ""}${esc(d.name)}</strong><small>${flagge(p.land)}${esc(d.serieName)} · P${d.pos}${d.serieTyp === "event" ? "" : ` · ${punkteText(d.punkte)} Punkte`}</small></div></div>
      ${werte(c)}
      <div class="liga-fk-form-zeile"><span class="liga-fk-unter">Letzte Rennen</span><div class="liga-fk-form" aria-label="Ergebnisse der letzten Rennen">${d.rennen.slice(-6).map(formKasten).join("")}</div></div>
      ${c.abzeichen.length ? `<div class="liga-fk-abzeichen">${c.abzeichen.map((a) => `<span class="a-${esc(a.art)}"${ABZEICHEN_INFO[a.art] ? ` title="${esc(ABZEICHEN_INFO[a.art])}"` : ""}>${esc(a.text)}</span>`).join("")}</div>` : ""}`;
  }

  // Season oder Event ganz verlassen: Knopf und Rückfrage, klar getrennt vom Abmelden bei einem einzelnen Rennen
  const verlassenText = (typ) => (typ === "event" ? "Event verlassen" : "Season verlassen");
  const verlassenFrage = (name, typ) => (typ === "event"
    ? `${name} verlassen?\n\nDeine Anmeldung wird gelöscht und dein Platz wird frei.`
    : `${name} ganz verlassen?\n\nDu wirst aus ALLEN kommenden Rennen dieser Season genommen.\n\nKannst du nur an einem Abend nicht? Dann brich hier ab und klick im Fahrerbereich unter „Rennen“ auf „Vom Rennen abmelden“.`);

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

  // Übertragung eines Rennens: eigener Link am Rennen, sonst der Link der Season; „wird nicht übertragen“ schaltet beides ab
  const STREAM_LOGO = {
    twitch: "M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z",
    youtube: "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z",
  };
  function stream(r, s) {
    if (!r || r.ohneUebertragung) return null;
    const link = r.uebertragung || (s && s.uebertragung) || "";
    if (!link) return null;
    return { link, name: r.broadcaster || "", plattform: /youtu/.test(link) ? "youtube" : "twitch" };
  }
  // Plakette „Live auf Twitch · mit …“ für Rennkarten; ohne Übertragung leer
  function streamPill(st) {
    if (!st) return "";
    const p = st.plattform === "youtube" ? "YouTube" : "Twitch";
    return `<a class="liga-pill liga-pill-stream liga-pill-rennstream ${st.plattform}" href="${esc(st.link)}" target="_blank" rel="noopener" title="Dieses Rennen wird übertragen"><svg class="liga-plattform" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${STREAM_LOGO[st.plattform]}"/></svg>Live auf ${p}${st.name ? ` · mit ${esc(st.name)}` : ""}</a>`;
  }
  // Umschalter oben auf Fahrerseite und Hall of Fame. aktiv: "fahrer" oder "hall"
  const symbol = (pfade) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pfade}</svg>`;
  const HELM = symbol('<path d="M4 15a8 8 0 0 1 16-1v4a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2z"/><path d="M20 12h-7a2 2 0 0 0 0 4h7"/>');
  const POKAL = symbol('<path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4m10-4h3a3 3 0 0 1-3 4M12 15v4m-4 1h8"/>');
  const fahrerReiter = (aktiv) => `<nav class="fa-reiter" aria-label="Fahrer und Hall of Fame">${[["fahrer", "/fahrer", HELM, "Alle Fahrer", "Startnummern und Profile"], ["hall", "/hall-of-fame", POKAL, "Hall of Fame", "Champions und Rekorde"]]
    .map(([id, href, bild, titel, text]) => `<a class="${id}" href="${href}"${id === aktiv ? ' aria-current="page"' : ""}>${bild}<span><b>${titel}</b><small>${text}</small></span></a>`).join("")}</nav>`;

  // Punkte in deutscher Schreibweise, bei verkürzten Rennen gibt es halbe (Reglement 4.4)
  const punkteText = (p) => (typeof p === "number" ? p.toLocaleString("de-DE", { maximumFractionDigits: 2, useGrouping: false }) : p);

  window.LigaKarte = { punkteText, verlassenText, verlassenFrage, fahrerReiter, stream, streamPill, HILFE, ABZEICHEN_INFO, WERTE, rang, klassenFarbe, KATEGORIEN, kategorieBadge, KLASSEN_FARBEN, klassenFarbwert, fahrzeugFarbe, bildVon, banner, bannerArt, avatarVon, flagge, werte, inhalt };
})();
