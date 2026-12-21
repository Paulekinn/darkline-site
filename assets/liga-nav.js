/* Feste Navigation der Darkline Liga auf Ligaseite und Fahrerbereich */
(function () {
  "use strict";
  const nav = document.getElementById("liga-nav");
  const konto = document.getElementById("liga-konto");
  if (!nav || !konto) return;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FARBEN = ["rot", "blau", "lila", "gruen", "gelb", "tuerkis"];
  const pfad = location.pathname.replace(/\/$/, "");
  // /tippspiel?serie=… wählt nur die Season im Tippspiel, markiert bleibt dort „Tippspiel“.
  const aktuelleSerie = pfad === "/tippspiel" ? null : new URLSearchParams(location.search).get("serie");
  const lade = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const bar = konto.closest("header");
  const LOGIN = "/api/discord-login?ziel=liga";
  const hier = (aktiv) => (aktiv ? ' aria-current="page"' : "");
  // Reihenfolge der Punkte am Computer und im Menü am Handy. „Ligen“ steht dazwischen und klappt auf.
  const PUNKTE = [["/liga", "Übersicht"], ["ligen"], ["/fahrer", "Fahrer"], ["/teams", "Teams"], ["/tippspiel", "Tippspiel"], ["/regelwerk", "Regelwerk"], ["/liga#partner", "Partner"]];
  // Die Hall of Fame ist ein Reiter der Fahrerseite, deshalb ist dort „Fahrer“ markiert.
  const seite = pfad === "/hall-of-fame" ? "/fahrer" : pfad;
  const punkt = ([href, text]) => `<a href="${href}"${hier(seite === href && !aktuelleSerie)}>${text}</a>`;

  const STATUS = { anmeldung: "Anmeldung offen", laeuft: "Läuft", geplant: "Geplant", beendet: "Beendet" };
  const serienPunkt = (s) => {
    const zu = s.status === "anmeldung" && s.anmeldungOffen === false;
    return `<a href="/liga?serie=${encodeURIComponent(s.id)}" class="lk-serie s-${FARBEN.includes(s.farbe) ? s.farbe : "rot"}"${hier(s.id === aktuelleSerie)}><span>${esc(s.name)}</span><small class="st-${zu ? "zu" : esc(s.status)}">${esc(zu ? "Anmeldung geschlossen" : STATUS[s.status] || "")}</small></a>`;
  };
  // Ligen und Events in einer Liste, mit Zwischentiteln nur, wenn es beides gibt
  const serienListe = (serien) => {
    const ligen = serien.filter((s) => s.typ !== "event"), events = serien.filter((s) => s.typ === "event");
    const gruppe = (titel, l) => (l.length ? `${ligen.length && events.length ? `<b class="lk-gruppe">${titel}</b>` : ""}${l.map(serienPunkt).join("")}` : "");
    return gruppe("Ligen", ligen) + gruppe("Events", events);
  };

  /* Aufklappen: Kontomenü am Computer, ganzes Menü auf schmalen Bildschirmen */
  const panel = document.createElement("nav");
  panel.className = "lk-menue";
  panel.id = "liga-menue";
  panel.setAttribute("aria-label", "Menü");
  panel.hidden = true;
  bar.appendChild(panel);
  function klappe(id, auf) {
    const ziel = document.getElementById(id), knopf = bar.querySelector(`[aria-controls="${id}"]`);
    if (!ziel || !knopf) return false;
    const war = !ziel.hidden;
    ziel.hidden = !auf;
    knopf.setAttribute("aria-expanded", String(auf));
    if (id === "liga-menue") { document.body.classList.toggle("lk-sperre", auf); bar.classList.toggle("offen", auf); }
    return war;
  }
  const schmal = window.matchMedia("(max-width:1259px)");
  schmal.addEventListener("change", () => klappe("liga-menue", false));

  document.addEventListener("click", (e) => {
    const knopf = e.target.closest(".lk [aria-controls]");
    if (knopf) klappe(knopf.getAttribute("aria-controls"), document.getElementById(knopf.getAttribute("aria-controls")).hidden);
    for (const id of ["lk-konto-menue", "liga-menue"]) {
      const eigen = knopf && knopf.getAttribute("aria-controls") === id;
      // Ein Klick daneben oder auf einen Link schließt, auch bei Sprüngen auf derselben Seite (Partner)
      if (!eigen && (!e.target.closest("#" + id) || e.target.closest("a"))) klappe(id, false);
    }
    nav.querySelectorAll("details[open]").forEach((d) => { if (!d.contains(e.target) || e.target.closest("a")) d.open = false; });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const offen = nav.querySelector("details[open]");
    if (offen) { offen.open = false; offen.querySelector("summary").focus(); }
    for (const id of ["lk-konto-menue", "liga-menue"]) if (klappe(id, false)) bar.querySelector(`[aria-controls="${id}"]`).focus();
  });

  // stand: null, solange noch geladen wird. Dann steht der Fahrerbereich ohne Aufklappmenü da, „Anmelden“ erst mit Gewissheit.
  function zeichne(serien, stand) {
    const { angemeldet, rennleitung, cockpitDrin } = stand || {};
    // Laufende Serien immer, eine beendete nur, solange man sie gerade ansieht
    const sichtbar = serien.filter((s) => s.status !== "beendet" || s.id === aktuelleSerie);
    const alle = '<a class="lk-alle" href="/liga#ligen">Alle Ligen und Events</a>';
    const ligen = sichtbar.length
      ? `<details class="lk-ligen${aktuelleSerie ? " aktiv" : ""}"><summary>Ligen<em>${sichtbar.length}</em></summary><div class="lk-liste">${serienListe(sichtbar)}${alle}</div></details>`
      : '<a href="/liga#ligen">Ligen</a>';
    nav.innerHTML = PUNKTE.map((p) => (p[0] === "ligen" ? ligen : punkt(p))).join("");
    const cockpit = cockpitDrin ? "/liga-admin" : "/api/discord-login?ziel=liga-admin";
    panel.innerHTML = PUNKTE.map((p) => (p[0] === "ligen" ? `<a href="/liga#ligen">Ligen und Events</a>${sichtbar.length ? `<div class="lk-unter">${serienListe(sichtbar)}</div>` : ""}` : punkt(p))).join("")
      + (stand && !angemeldet ? `<a class="lk-login" href="${LOGIN}">Mit Discord anmelden</a>` : `<a href="/fahrerbereich"${hier(pfad === "/fahrerbereich")}>Fahrerbereich</a>`)
      + (rennleitung ? `<a class="lk-leitung" href="${cockpit}">Rennleitung</a>` : "")
      + (angemeldet ? '<button type="button" data-liga-logout>Ausloggen</button>' : "");
    const fahrer = `<a class="lk-fahrer" href="/fahrerbereich"${hier(pfad === "/fahrerbereich")}><i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 15a8 8 0 0 1 16-1v4a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2z"/><path d="M20 12h-7a2 2 0 0 0 0 4h7"/></svg></i><span>Fahrerbereich</span></a>`;
    konto.innerHTML = `${rennleitung ? `<a class="lk-leitung" href="${cockpit}">Rennleitung</a>` : ""}
      ${stand && !angemeldet ? `<a class="lk-login" href="${LOGIN}">Mit Discord anmelden</a>` : `<div class="lk-pille">${fahrer}${angemeldet ? '<button type="button" class="lk-pfeil" aria-expanded="false" aria-controls="lk-konto-menue" aria-label="Konto-Menü"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg></button><div class="lk-konto-menue" id="lk-konto-menue" hidden><button type="button" data-liga-logout>Ausloggen</button></div>' : ""}</div>`}
      <button type="button" class="lk-knopf" aria-expanded="${!panel.hidden}" aria-controls="liga-menue">Menü</button>`;
  }

  document.addEventListener("click", async (e) => {
    if (!e.target.closest("[data-liga-logout]")) return;
    e.target.disabled = true;
    // Beide Logins beenden: Fahrerbereich und Cockpit haben je ein eigenes Cookie
    const raus = (r) => fetch(`api/liga?r=${r}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aktion: "logout" }) }).catch(() => null);
    await Promise.all([raus("fahrer"), raus("admin")]);
    location.reload();
  });

  /* Streifen über dem Inhalt: Übertragung am Renntag, sonst der Aufruf für Broadcaster.
     Live gilt nach den Rennzeiten im Kalender, nicht nach dem echten Stream-Status. */
  const LIVE_MS = 3.5 * 3600e3;
  const SUCHE = `<div class="st-suche"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg><span class="kanaele"><svg viewBox="0 0 24 24" role="img" aria-label="Twitch"><path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z"/></svg><svg viewBox="0 0 24 24" role="img" aria-label="YouTube"><path fill-rule="evenodd" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.2 3.6z"/></svg></span><div><b>Broadcaster und Kommentatoren gesucht</b><p>Kommentiere oder übertrage unsere Rennen.</p></div><a href="/discord" target="_blank" rel="noopener" aria-label="Auf Discord bewerben">Bewerben</a></div>`;
  function streamStreifen(daten) {
    const main = document.querySelector("main");
    if (!main || !daten) return;
    const alt = document.querySelector(".liga-stream, .st-streifen");
    if (alt) alt.remove();
    const serien = (daten.serien || []).filter((s) => s.status !== "beendet");
    const nachId = Object.fromEntries(serien.map((s) => [s.id, s]));
    const jetzt = Date.now();
    const heute = new Date().toDateString();
    const termine = (daten.rennen || [])
      // Link je Rennen geht vor, sonst gilt der Link der Season; „wird nicht übertragen“ blendet das Rennen aus
      .map((r) => ({ r, s: nachId[r.serie], link: r.ohneUebertragung ? "" : r.uebertragung || (nachId[r.serie] || {}).uebertragung || "" }))
      .filter((x) => x.r.status !== "abgesagt" && x.r.datum && x.r.startzeit && x.s && x.link)
      .map((x) => ({ ...x, t: new Date(`${x.r.datum}T${String(x.r.startzeit).padStart(5, "0")}:00`).getTime() }))
      .filter((x) => new Date(x.t).toDateString() === heute || (jetzt >= x.t && jetzt <= x.t + LIVE_MS))
      .sort((a, b) => a.t - b.t);
    const live = termine.find((x) => jetzt >= x.t && jetzt <= x.t + LIVE_MS);
    const spaeter = termine.find((x) => jetzt < x.t);
    const titel = (x) => [x.s.name, x.r.titel].filter(Boolean).join(" · ") + (x.r.broadcaster ? ` · mit ${x.r.broadcaster}` : "");
    let html = "";
    if (live) html = `<a class="liga-stream live" href="${esc(live.link)}" target="_blank" rel="noopener"><div class="wrap"><i aria-hidden="true"></i><b>Live</b><span>${esc(titel(live))}</span><em>Jetzt ansehen →</em></div></a>`;
    else if (spaeter) html = `<a class="liga-stream heute" href="${esc(spaeter.link)}" target="_blank" rel="noopener"><div class="wrap"><b>📺 Heute</b><span>ab ${esc(spaeter.r.startzeit)} Uhr live: ${esc(titel(spaeter))}</span><em>Zum Kanal →</em></div></a>`;
    // Aufruf nur, solange eine laufende Serie weder einen eigenen Kanal noch Streams an kommenden Rennen hat
    else if (serien.some((s) => !s.uebertragung && !(daten.rennen || []).some((r) => r.serie === s.id && r.uebertragung && !r.ohneUebertragung))) html = `<div class="st-streifen"><div class="wrap">${SUCHE}</div></div>`;
    // Auf der Übersicht liegt der Kopf über dem Titelbild, dort steht der Aufruf groß darunter. Laufende und heutige Übertragungen zeigt der Titelbereich selbst.
    const start = document.body.classList.contains("liga-start") && main.querySelector(".liga-kopf");
    if (start && html.includes("st-streifen")) html = `<div class="wrap">${SUCHE}</div>`;
    else if (start) return;
    // Direkt unter den Kopf, nicht in <main>: Fahrer, Teams und andere Seiten bauen ihren Inhalt später auf und würden den Streifen überschreiben.
    if (html) (start || bar).insertAdjacentHTML("afterend", html);
  }

  /* Leiste „Partner der Liga“ über der Fußzeile, auf jeder Liga-Seite (die Navigation läuft überall mit) */
  function partnerFuss(daten) {
    const liste = ((daten && daten.partner) || []).filter((p) => p.startseite);
    const fuss = document.querySelector("body > footer");
    if (!liste.length || !fuss) return;
    const logo = (p) => {
      const inhalt = p.logo ? `<img src="api/liga?r=bild&k=${encodeURIComponent(p.logo.k)}&v=${encodeURIComponent(p.logo.v)}" alt="${esc(p.name)}" loading="lazy">` : `<b>${esc(p.name)}</b>`;
      return p.link ? `<a class="liga-sp-logo" href="${esc(p.link)}" target="_blank" rel="noopener sponsored" title="${esc(p.name)}">${inhalt}</a>` : `<span class="liga-sp-logo" title="${esc(p.name)}">${inhalt}</span>`;
    };
    fuss.insertAdjacentHTML("beforebegin", `<div class="liga-sp-fuss"><div class="wrap"><span class="lbl">Partner der Liga</span>${liste.map(logo).join("")}</div></div>`);
  }

  // Auf der Startseite liegt der Kopf durchsichtig über dem Titelbild und wird beim Scrollen deckend
  const fest = () => bar.classList.toggle("fest", scrollY > 30);
  window.addEventListener("scroll", fest, { passive: true });
  fest();

  zeichne([], null);
  Promise.all([lade("api/liga?r=oeffentlich"), lade("api/liga?r=admin&nur=status"), lade("api/liga?r=fahrer&nur=status")]).then(([daten, admin, fahrer]) => {
    // Rennleitung zeigen, wenn dort schon angemeldet oder die Discord-Rolle beim Fahrer-Login erkannt wurde.
    // Ohne Cockpit-Login führt der Link direkt zur Discord-Anmeldung der Rennleitung, die Rolle wird dort frisch geprüft.
    const cockpitDrin = !!(admin && admin.angemeldet);
    zeichne((daten && daten.serien) || [], { angemeldet: !!(fahrer && fahrer.angemeldet) || cockpitDrin, rennleitung: cockpitDrin || !!(fahrer && fahrer.leitung), cockpitDrin });
    streamStreifen(daten);
    partnerFuss(daten);
  });
})();
