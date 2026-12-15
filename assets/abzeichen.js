/* Übersicht aller Abzeichen: /abzeichen */
(function () {
  "use strict";
  const A = window.LigaAbzeichen;
  const main = document.getElementById("fa-main");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  document.getElementById("year").textContent = new Date().getFullYear();

  // Stammgast zeigt alle drei Stufen, Champion und Vize ihr Metall, alle anderen ihre Farbe
  function kachel(x) {
    const stufe = A.STUFE[x.id] || (x.stufen ? "gold" : "");
    const farbe = stufe ? A.METALL[stufe][1] : A.FARBE[x.id] || "#62bdff";
    const stufen = x.stufen ? `<div class="abz-stufen">${["bronze", "silber", "gold"].map((st, i) => `<span>${A.medaille({ ...x, stufe: st })}${esc(x.stufen[i])}+</span>`).join("")}</div>` : "";
    return `<li class="fa-abz${stufe ? ` st-${stufe}` : ""}" id="${esc(x.id)}" style="--a:${farbe}">
      <span class="fa-abz-symbol">${A.medaille({ ...x, stufe: x.stufen ? "gold" : "" })}</span>
      <div><b>${esc(x.titel)}</b><p>${esc(x.erklaerung || x.text)}</p>${stufen}</div>
    </li>`;
  }

  function zeige(d) {
    const anzahl = d.abzeichen.length;
    main.innerHTML = `<section class="fa-held fa-l-held"><div class="fa-held-bild" style="background-image:url('${esc(window.LigaKarte.banner(null))}')" aria-hidden="true"></div><div class="wrap"><div class="fa-held-text">
        <div class="lbl liga-kicker">Darkline Simracing Series</div><h1>Abzeichen</h1>
        <p class="abz-einleitung">${anzahl} Abzeichen gibt es in der Liga. Sie kommen von allein: Die Website rechnet sie aus deinen Ergebnissen, sobald ein Rennen gewertet ist. Ändert eine Strafe der Rennleitung ein Ergebnis, ändern sich auch die Abzeichen. Deine eigenen siehst du auf deinem Fahrerprofil.</p>
      </div></div></section>
      ${d.gruppen.map((g) => {
        const liste = d.abzeichen.filter((x) => x.gruppe === g.id);
        return liste.length ? `<section class="sheet fa-p-sheet"><div class="wrap">
          <div class="doc-head fa-kopfzeile"><h2 class="wide">${esc(g.name)}</h2><div class="doc-meta lbl">${liste.length} Abzeichen</div></div>
          <ul class="abz-liste">${liste.map(kachel).join("")}</ul>
        </div></section>` : "";
      }).join("")}`;
    // Sprungziel aus einem Link wie /abzeichen#hattrick
    if (location.hash) { const ziel = document.getElementById(location.hash.slice(1)); if (ziel) ziel.scrollIntoView({ block: "center" }); }
  }

  fetch("api/liga?r=abzeichen", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then(zeige)
    .catch(() => { main.innerHTML = '<section class="sheet"><div class="wrap"><p class="liga-hinweis">Die Abzeichen konnten gerade nicht geladen werden. Bitte versuch es gleich noch einmal.</p></div></section>'; });
})();
