/* Hall of Fame: /hall-of-fame. Alle Daten kommen fertig gerechnet aus api/liga?r=ruhmeshalle. */
(function () {
  "use strict";
  const K = window.LigaKarte;
  const F = window.LigaFlaggen;
  const main = document.getElementById("fa-main");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const initialen = (n) => String(n).split(/\s+/).filter(Boolean).slice(0, 2).map((t) => t[0]).join("").toUpperCase();
  const monat = (s) => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("de-DE", { month: "long", year: "numeric", timeZone: "Europe/Berlin" }); };
  document.getElementById("year").textContent = new Date().getFullYear();

  const name = (f) => (f.pid ? `<a class="hf-name" href="/fahrer?id=${encodeURIComponent(f.pid)}">${esc(f.name)}</a>` : `<span class="hf-name">${esc(f.name)}</span>`);
  const punkte = (f) => (f.punkte === undefined ? "" : `${esc(f.punkte)} Punkte`);
  const platz = (p) => `<span class="hf-platz${p <= 3 ? ` p${p}` : ""}">${p}</span>`;
  const kopf = (titel, meta) => `<div class="doc-head fa-kopfzeile"><h2 class="wide">${titel}</h2><div class="doc-meta lbl">${meta}</div></div>`;

  // Sieger groß, Platz 2 und 3 darunter. Bei punktgleichen Siegern stehen alle groß.
  function klasseKarte(k, titel) {
    const sieger = (f) => `<div class="hf-champion">
      ${f.bild ? `<img class="fa-l-bild" src="${esc(K.avatarVon(f.pid, f.bild))}" alt="" width="72" height="72" loading="lazy">` : `<span class="fa-l-bild fa-l-ohne" aria-hidden="true">${esc(initialen(f.name))}</span>`}
      <div><span class="hf-titel">${titel}</span><strong>${name(f)}</strong><small>${[F.name(f.land) ? K.flagge(f.land) : "", f.nummer ? `<span>#${esc(f.nummer)}</span>` : "", punkte(f) ? `<span>${punkte(f)}</span>` : ""].join("")}</small></div>
    </div>`;
    const rest = k.podium.filter((f) => f.platz > 1);
    return `<article class="hf-klasse">${k.name ? `<h3>${esc(k.name)}</h3>` : ""}${k.podium.filter((f) => f.platz === 1).map(sieger).join("")}
      ${rest.length ? `<ol class="hf-plaetze">${rest.map((f) => `<li>${platz(f.platz)}${name(f)}<span class="wert">${punkte(f)}</span></li>`).join("")}</ol>` : ""}</article>`;
  }

  // Tippkönig der Season aus /tippspiel, grün statt gold, damit ihn niemand für einen Champion hält
  function tippBlock(liste) {
    const erste = liste.filter((f) => f.platz === 1), rest = liste.filter((f) => f.platz > 1);
    if (!erste.length) return "";
    return `<section class="hf-tipp"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>
      <div><h3>${erste.length > 1 ? "Tippkönige" : "Tippkönig"}</h3><strong>${erste.map((f) => esc(f.name)).join(", ")}</strong><small>${esc(erste[0].punkte)} Punkte im Tippspiel, ${erste[0].genau === 1 ? "ein Platz" : `${esc(erste[0].genau)} Plätze`} genau richtig</small></div>
      ${rest.length ? `<ol class="hf-plaetze">${rest.map((f) => `<li>${platz(f.platz)}<span class="hf-name">${esc(f.name)}</span><span class="wert">${punkte(f)}</span></li>`).join("")}</ol>` : ""}</section>`;
  }

  function seasonBlock(s) {
    const preise = [
      s.rookies.length ? ["Rookie of the Season", s.rookies.map((f) => `${name(f)}${f.klasse ? ` (${esc(f.klasse)})` : ""}`).join(", ")] : null,
      s.fairplay.length ? ["Fairplay-Preis", s.fairplay.map(name).join(", ")] : null,
    ].filter(Boolean);
    const meta = [s.saison && s.saison !== s.name ? esc(s.saison) : "", esc(monat(s.ende)), `${s.rennen} Rennen`, `<a class="hf-mehr" href="/liga?serie=${encodeURIComponent(s.serie)}">Tabelle ansehen</a>`].filter(Boolean).join(" · ");
    return `<div class="hf-season">${kopf(esc(s.name), meta)}
      <div class="hf-raster">${s.klassen.map((k) => klasseKarte(s.klassen.length > 1 ? k : { ...k, name: "" }, "Champion")).join("")}</div>
      ${tippBlock(s.tipper || [])}
      ${preise.length ? `<dl class="hf-preise">${preise.map(([t, w]) => `<div><dt>${t}</dt><dd>${w}</dd></div>`).join("")}</dl>` : ""}
    </div>`;
  }

  const eventBlock = (e) => `<div class="hf-season">${kopf(esc(e.name), `${esc(monat(e.ende))} · <a class="hf-mehr" href="/liga?serie=${encodeURIComponent(e.serie)}">Ergebnis ansehen</a>`)}
      <div class="hf-raster">${e.klassen.map((k) => klasseKarte(k, "Sieger")).join("")}</div></div>`;

  const rekordBlock = (r) => `<article class="hf-rekord"><h3>${esc(r.titel)}</h3><ol class="hf-plaetze">${r.liste.map((f) => `<li>${platz(f.platz)}${name(f)}<span class="wert">${esc(f.wert)}</span></li>`).join("")}</ol></article>`;

  function zeige(d) {
    const inhalt = d.seasons.length + d.events.length > 0;
    const abschnitt = (html) => `<section class="sheet fa-p-sheet"><div class="wrap">${html}</div></section>`;
    main.innerHTML = `<section class="fa-held fa-l-held fa-t-held">
        <div class="fa-held-bild" style="background-image:url('${K.banner(null)}')" aria-hidden="true"></div>
        <div class="wrap"><div class="fa-held-text">
          <div class="lbl liga-kicker">Darkline Simracing Series</div>
          <h1>Hall of Fame</h1>
          <span class="fa-l-satz">Die Champions und Rekorde unserer Liga.</span>
        </div></div>
      </section>
      <section class="sheet fa-t-sheet"><div class="wrap">
        ${K.fahrerReiter("hall")}
        ${inhalt ? (d.seasons.length ? d.seasons : d.events).map(d.seasons.length ? seasonBlock : eventBlock).join("") : '<div class="liga-leer"><h3>Noch kein Champion</h3><p>Hier stehen die Sieger, sobald die erste Season beendet ist.</p><a class="hbtn ghost" href="/liga">Zur Liga-Übersicht</a></div>'}
      </div></section>
      ${d.seasons.length && d.events.length ? abschnitt(d.events.map(eventBlock).join("")) : ""}
      ${inhalt && d.rekorde.length ? abschnitt(`${kopf("Ewige Bestenliste", "Alle gewerteten Rennen")}<div class="hf-rekorde">${d.rekorde.map(rekordBlock).join("")}</div>`) : ""}`;
  }

  fetch("api/liga?r=ruhmeshalle", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then(zeige)
    .catch(() => { main.innerHTML = '<section class="sheet"><div class="wrap"><div class="liga-leer"><h3>Gerade nicht erreichbar</h3><p>Die Hall of Fame konnte nicht geladen werden. Bitte versuche es gleich noch einmal.</p></div></div></section>'; });
})();
