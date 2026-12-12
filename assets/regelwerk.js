/* Regelwerk: Reglement, Strafenkatalog und Flaggensignale der Liga */
(function () {
  "use strict";
  const inhalt = document.getElementById("rw-inhalt");
  const knoepfe = [...document.querySelectorAll("[data-teil]")];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const PDF = { reglement: ["Reglement_DSRS_1.1.0.pdf", "Reglement 1.1.0 als PDF"], strafen: ["Anhang_A_Strafenkatalog_1.1.0.pdf", "Anhang A als PDF"], flaggen: ["Anhang_B_Flaggensignale_1.0.2.pdf", "Anhang B als PDF"] };
  const pdfLink = (t) => `<a class="rw-pdf" href="dokumente/${PDF[t][0]}" target="_blank" rel="noopener">${PDF[t][1]} ↓</a>`;
  const deDatum = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? `${m[3]}.${m[2]}.${m[1]}` : ""; };

  // Fett und Adressen im Reglement. Die Ligaplattform liegt unter /liga.
  const formatiere = (t) => esc(t)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/https:\/\/[^\s<]+?(?=[.,]?(?:\s|<|$))/g, (u) => `<a href="${u.includes("liga.darklineperformance") ? "/liga" : u}">${u}</a>`)
    .replace(/kontakt@darklineperformance\.de/g, '<a href="mailto:kontakt@darklineperformance.de">kontakt@darklineperformance.de</a>');

  function block(b) {
    if (b.art === "ul") return `<ul>${b.items.map((x) => `<li>${formatiere(x)}</li>`).join("")}</ul>`;
    if (b.art === "zeilen") return `<p>${b.items.map(formatiere).join("<br>")}</p>`;
    if (b.art === "tabelle") return `<div class="rw-scroll"><table><thead><tr>${b.kopf.map((k) => `<th>${esc(k)}</th>`).join("")}</tr></thead><tbody>${b.zeilen.map((z) => `<tr>${z.map((w) => `<td>${esc(w)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    if (b.art === "bild") return `<figure><img src="${esc(b.src)}" alt="${esc(b.alt)}" loading="lazy"><figcaption>${esc(b.text)}</figcaption></figure>`;
    return `<p>${formatiere(b.text)}</p>`;
  }
  // Reiner Text eines Unterpunkts für die Suche
  const blockText = (b) => (b.art === "tabelle" ? [...b.kopf, ...b.zeilen.flat()] : b.items || [b.text, b.alt]).filter(Boolean).join(" ").replace(/\*\*/g, "");

  /* ---------- Reglement: Verzeichnis mit Unterpunkten, Links auf jede Regel, Suche ---------- */
  let suche = "";
  let teile = [];
  function reglementTeile() {
    const r = window.LigaReglementFormat.zuAnzeige(reglementDaten || window.LigaReglement);
    // Im Dokument kommen 6.4 und 6.5 doppelt vor: der zweite Anker bekommt ein Suffix.
    const vergeben = new Set();
    const anker = (nr) => { let a = `r-${nr}`; for (let i = 2; vergeben.has(a); i++) a = `r-${nr}-${i}`; vergeben.add(a); return a; };
    teile = r.abschnitte.map((h) => ({ ...h, anker: anker(h.nr), unter: h.unter.map((u) => ({ ...u, anker: anker(u.nr), text: `${u.nr} ${u.titel} ${u.bloecke.map(blockText).join(" ")}`.toLowerCase() })) }));
    return r;
  }

  function reglementText() {
    const q = suche.trim().toLowerCase();
    let treffer = 0;
    const html = teile.map((h) => {
      const unter = q ? h.unter.filter((u) => u.text.includes(q)) : h.unter;
      treffer += unter.length;
      if (!unter.length) return "";
      return `<section class="rw-haupt" id="${h.anker}"><h2 class="wide">${esc(h.nr)}. ${esc(h.titel)}</h2>${unter.map((u) => `<article id="${u.anker}"><h3>${esc(u.nr)} ${esc(u.titel)}<a class="rw-anker" href="/regelwerk#${u.anker}" data-anker="${u.anker}" title="Link auf diese Regel kopieren" aria-label="Link auf ${esc(u.nr)} kopieren">Link kopieren</a></h3>${u.bloecke.map(block).join("")}</article>`).join("")}</section>`;
    }).join("");
    const info = q ? (treffer ? `<p class="rw-treffer">${treffer} ${treffer === 1 ? "Regel enthält" : "Regeln enthalten"} „${esc(suche.trim())}“</p>` : `<p class="rw-treffer">Keine Regel enthält „${esc(suche.trim())}“.</p>`) : "";
    return info + html;
  }

  function reglement() {
    const r = reglementTeile();
    const verzeichnis = teile.map((h) => `<li data-kapitel="${h.anker}"><button type="button" data-ziel="${h.anker}">${esc(h.nr)}. ${esc(h.titel)}</button><ol>${h.unter.map((u) => `<li><button type="button" data-ziel="${u.anker}">${esc(u.nr)} ${esc(u.titel)}</button></li>`).join("")}</ol></li>`).join("");
    const sprung = `<select class="rw-sprung" id="rw-sprung" aria-label="Zu einem Kapitel springen"><option value="">Kapitel springen …</option>${teile.map((h) => `<optgroup label="${esc(h.nr)}. ${esc(h.titel)}">${h.unter.map((u) => `<option value="${u.anker}">${esc(u.nr)} ${esc(u.titel)}</option>`).join("")}</optgroup>`).join("")}</select>`;
    return `<div class="rw-kopfzeile"><span class="lbl">${esc(r.titel)} · Version ${esc(r.version)} · Stand ${esc(r.stand)}</span>${pdfLink("reglement")}</div>
      <div class="rw-werkzeug"><input type="search" id="rw-suche" class="rw-suche" placeholder="Im Reglement suchen, z. B. Safety Car" aria-label="Im Reglement suchen" autocomplete="off" value="${esc(suche)}">${sprung}</div>
      <div class="rw-raster"><nav class="rw-toc" aria-label="Inhaltsverzeichnis"><ol>${verzeichnis}</ol></nav><div class="rw-text" id="rw-text">${reglementText()}</div></div>`;
  }

  // Treffer im Text markieren, ohne das HTML zu zerlegen
  function markieren() {
    const q = suche.trim();
    const text = document.getElementById("rw-text");
    if (!q || !text) return;
    const muster = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    const lauf = document.createTreeWalker(text, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest(".rw-anker, .rw-treffer") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const knoten = [];
    while (lauf.nextNode()) if (muster.test(lauf.currentNode.nodeValue)) knoten.push(lauf.currentNode);
    knoten.forEach((n) => {
      const teil = document.createElement("span");
      teil.innerHTML = esc(n.nodeValue).replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `<mark>${m}</mark>`);
      n.replaceWith(...teil.childNodes);
    });
  }

  // Aktuelles Kapitel im Verzeichnis hervorheben
  function aktuellesKapitel() {
    if (teil !== "reglement") return;
    const artikel = [...document.querySelectorAll(".rw-text article")];
    let aktiv = artikel[0];
    for (const a of artikel) { if (a.getBoundingClientRect().top < 170) aktiv = a; else break; }
    if (!aktiv) return;
    const kapitel = aktiv.closest(".rw-haupt").id;
    document.querySelectorAll(".rw-toc li[data-kapitel]").forEach((li) => li.classList.toggle("aktiv", li.dataset.kapitel === kapitel));
    document.querySelectorAll(".rw-toc ol ol button").forEach((b) => (b.dataset.ziel === aktiv.id ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
  }

  /* ---------- Strafenkatalog ---------- */
  const LEGENDE = [["TN", "Teilnehmer"], ["S&H", "Stop-and-Hold-Strafe"], ["S&G", "Stop-and-Go-Strafe"], ["BS", "Boxengassenstart"], ["DT", "Drive-Through-Strafe"], ["DQ", "Disqualifikation"], ["S/W-Flagge", "Schwarz-Weiße Flagge"], ["RT", "Reaktionszeit (Response Time)"], ["SC", "Safety Car"], ["FCY", "Full Course Yellow"]];
  const ABK = Object.fromEntries(LEGENDE.map(([a, b]) => [esc(a), b]));
  // Abkürzungen direkt im Text erklären (Maus: Tooltip, Handy: antippen)
  const abk = (t) => esc(t).replace(/S&amp;H|S&amp;G|S\/W-Flagge|\b(?:TN|BS|DT|DQ|RT|SC|FCY)\b/g, (m) => `<abbr title="${esc(ABK[m])}" tabindex="0">${m}</abbr>`);

  // Strafmaß als Chip, farbig nach Schwere: Verwarnung grau, Zeit- und Platzstrafen gelb, DT/S&G/S&H/Boxengassenstart orange, DQ und Ausschluss rot
  const schwere = (t) => {
    const x = String(t || "").toLowerCase();
    if (!x || x === "–") return "";
    if (/\bdq\b|disqual|ausschluss|sperre/.test(x)) return "rot";
    if (/\bdt\b|s&g|s&h|\bbs\b|boxengassenstart|drive|stop/.test(x)) return "orange";
    if (/sek|platz|plätze|\+\s*\d|punkt/.test(x)) return "gelb";
    if (/verwarn|flagge/.test(x)) return "grau";
    return "";
  };
  const strafChip = (t) => { const art = schwere(t); return art ? `<span class="rw-chip s-${art}">${abk(t)}</span>` : abk(t || "–"); };

  function strafen(k) {
    const zeilen = k.eintraege.map((x) => `<tr class="${x.vergehen ? "start" : ""}"><td class="rw-nr">${esc(x.nr)}</td><td>${x.vergehen ? `<b>${abk(x.vergehen)}</b>` : ""}</td><td>${abk(x.erklaerung)}</td><td class="rw-strafe">${strafChip(x.min)}</td><td class="rw-strafe">${strafChip(x.max)}</td><td>${abk(x.hinweis || "")}</td><td>${abk(x.kommentar || "")}</td></tr>`).join("");
    // Handy: eine Karte je Eintrag, das Vergehen gilt auch für die folgenden Zeilen ohne eigenes Vergehen
    let vergehen = "";
    const karten = k.eintraege.map((x) => {
      if (x.vergehen) vergehen = x.vergehen;
      const feld = (titel, wert, chip) => (wert ? `<div><dt>${titel}</dt><dd>${chip ? strafChip(wert) : abk(wert)}</dd></div>` : "");
      return `<article class="rw-strafkarte${x.vergehen ? " start" : ""}"><header><span class="rw-nr">${esc(x.nr)}</span><b>${abk(vergehen)}</b></header>${x.erklaerung ? `<p>${abk(x.erklaerung)}</p>` : ""}<dl class="rw-strafmass">${feld("Mindeststrafe", x.min || "–", true)}${feld("Höchststrafe", x.max || "–", true)}</dl>${x.hinweis || x.kommentar ? `<dl class="rw-strafinfo">${feld("Hinweis", x.hinweis)}${feld("Kommentar", x.kommentar)}</dl>` : ""}</article>`;
    }).join("");
    return `<div class="rw-kopfzeile"><span class="lbl">Anhang A · Aktueller Stand ${esc(deDatum(k.stand))}</span>${pdfLink("strafen")}</div>
      <p class="rw-hinweis">Strafmaße und Punkte kann die Rennleitung anpassen. Maßgeblich ist der hier gezeigte aktuelle Stand, bereits gesprochene Urteile bleiben unverändert. Abkürzungen wie <abbr title="Drive-Through-Strafe" tabindex="0">DT</abbr> erklären sich beim Antippen.</p>
      <h2 class="wide rw-unter">Vergehen und Strafrahmen</h2>
      <div class="rw-scroll rw-nur-breit"><table class="rw-katalog"><thead><tr><th>Nr</th><th>Vergehen</th><th>Erklärung</th><th>Mindeststrafe</th><th>Höchststrafe</th><th>Hinweis</th><th>Kommentar</th></tr></thead><tbody>${zeilen}</tbody></table></div>
      <div class="rw-strafkarten">${karten}</div>
      <div class="rw-zwei">
        <div><h2 class="wide rw-unter">Strafpunkte</h2><div class="rw-scroll"><table><thead><tr><th>Strafe</th><th class="rw-zahl">Punkte</th></tr></thead><tbody>${k.strafpunkte.map((p) => `<tr><td>${strafChip(p.strafe)}</td><td class="rw-zahl">${esc(p.punkte)}</td></tr>`).join("")}</tbody></table></div></div>
        <div><h2 class="wide rw-unter">Legende</h2><div class="rw-scroll"><table><thead><tr><th>Abkürzung</th><th>Bedeutung</th></tr></thead><tbody>${LEGENDE.map(([a, b]) => `<tr><td><b>${esc(a)}</b></td><td>${esc(b)}</td></tr>`).join("")}</tbody></table></div></div>
      </div>`;
  }

  const FLAGGEN = [
    ["gruen", "B.2 Grüne Flagge", "Die Strecke ist frei und kann unter normalen Rennbedingungen befahren werden."],
    ["gelb", "B.3 Gelbe Flagge", "Gefahr auf oder unmittelbar neben der Strecke. Fahrweise und Geschwindigkeit sind anzupassen; Überholmanöver sind grundsätzlich untersagt. Ein zur Kollisionsvermeidung notwendiges Vorbeifahren ist zulässig, die Position muss anschließend unverzüglich zurückgegeben werden."],
    ["blau", "B.4 Blaue Flagge", "Ein schnelleres Fahrzeug nähert sich zum Überrunden. Das Überrunden ist zeitnah, sicher und vorhersehbar bei der nächstmöglichen Gelegenheit zu ermöglichen. Ein Positionskampf ist erforderlichenfalls zu unterbrechen."],
    ["schwarzweiss", "B.5 Schwarz-Weiße Flagge", "Die Schwarz-Weiße Flagge stellt eine förmliche Verwarnung durch die Rennleitung dar. Der Teilnehmer muss das beanstandete Verhalten unverzüglich einstellen. Weitere oder wiederholte Verstöße können mit einer zusätzlichen Strafe geahndet werden."],
    ["schwarz", "B.6 Schwarze Flagge", "Der Teilnehmer wurde durch die Simulation oder Rennleitung disqualifiziert oder darf das Rennen nicht fortsetzen. Den Anweisungen der Rennleitung ist unverzüglich Folge zu leisten."],
    ["orange", "B.7 Schwarz-Orange Flagge", "Hinweis auf einen technischen Defekt oder eine Beschädigung. Das Fahrzeug ist schnellstmöglich und sicher an die Box zu bringen."],
    ["weiss", "B.8 Weiße Flagge", "Ein deutlich langsameres Fahrzeug befindet sich auf der Strecke. Alle Teilnehmer müssen ihre Fahrweise entsprechend anpassen."],
    ["ziel", "B.9 Zielflagge", "Das Rennen endet für den jeweiligen Teilnehmer. Nach dem Überqueren der Ziellinie ist das Tempo angemessen zu reduzieren; unnötige oder gefährliche Fahrmanöver sind zu vermeiden."],
  ];

  function flaggen() {
    return `<div class="rw-kopfzeile"><span class="lbl">Anhang B · Bestandteil des Serienreglements 2026</span>${pdfLink("flaggen")}</div>
      <p class="rw-hinweis"><b>B.1 Allgemeines.</b> Die Flaggensignale dienen der Sicherheit aller Teilnehmer und sind jederzeit zu beachten. Die in iRacing angezeigten Flaggensignale sowie die Anweisungen der Rennleitung sind verbindlich. Verstöße können entsprechend dem Hauptreglement und Anhang A geahndet werden.</p>
      <div class="rw-flaggen">${FLAGGEN.map(([art, titel, text]) => `<article><div class="rw-flagge ${art}" aria-hidden="true"></div><div><h3>${esc(titel)}</h3><p>${esc(text)}</p></div></article>`).join("")}</div>
      <p class="rw-hinweis"><b>B.10 Missachtung von Flaggensignalen.</b> Die Missachtung von Flaggensignalen stellt einen Verstoß gegen das Reglement dar. Verstöße werden durch die Rennleitung entsprechend der Art und Schwere des Vergehens geahndet.</p>`;
  }

  // Erklärung der Fahrerkarte: was in Rating, Werte und Abzeichen einfließt (ohne genaue Formeln)
  const KARTE_WERTE = [
    ["Speed", "35 %", "Wie nah deine beste Runde an der schnellsten Runde des Rennens liegt."],
    ["Sauberkeit", "25 %", "Incidents pro gefahrener Runde. Strafpunkte, Zeitstrafen und Disqualifikationen der Rennleitung kosten zusätzlich."],
    ["Racecraft", "25 %", "Wie viele Plätze du vom Start bis ins Ziel gewinnst und wie weit vorne du ankommst."],
    ["Konstanz", "15 %", "Wie gleichmäßig deine Zielplätze sind, ab 2 Rennen. Ein Ausfall zählt wie der letzte Platz."],
  ];
  const KARTE_ABZEICHEN = [
    ["hattrick", "Hattrick", "Sieg, Pole-Position und schnellste Runde im selben Rennen. Bei mehreren steht die Anzahl davor, z. B. „2× Hattrick“."],
    ["siege", "Siege in Folge", "Mindestens 3 Siege hintereinander. Ein ausgelassenes Rennen beendet die Serie."],
    ["podest", "Podest in Folge", "Mindestens 3 Podestplätze hintereinander. Erscheint nur, wenn die Serie länger ist als die Siegesserie."],
    ["sauber", "× sauber", "Gewertete Rennen ohne einen einzigen Incident, ab 2 solchen Rennen."],
    ["comeback", "Comeback +X", "In einem Rennen mindestens 5 Plätze aufgeholt. Die Zahl zeigt das beste Rennen."],
    ["ziel", "Immer im Ziel", "Jedes Rennen der Season gefahren und gewertet, ab 3 Rennen."],
  ];
  function karte() {
    return `<div class="rw-kopfzeile"><span class="lbl">Erklärung · gilt für alle Seasons und Events</span></div>
      <p class="rw-hinweis">Jeder Fahrer bekommt je Season oder Event eine Fahrerkarte. Sie wird nach jedem gewerteten Rennen automatisch neu berechnet und zeigt, wie jemand fährt, nicht nur wo er ankommt. Entscheidungen der Rennleitung fließen mit ein.</p>
      <h2 class="wide rw-unter">Darkline Rating</h2>
      <p class="rw-text-k">Die große Zahl oben links ist das Darkline Rating von 0 bis 99. Es fasst die vier Werte der Karte gewichtet zusammen und erscheint ab <b>3 gefahrenen Rennen</b>. Vorher steht dort „Noch in Wertung“, bei Events mit weniger als 3 Rennen „Einzelwertung“.</p>
      <div class="rw-scroll"><table><thead><tr><th>Wert</th><th class="rw-zahl">Anteil</th><th>Was einfließt</th></tr></thead><tbody>${KARTE_WERTE.map(([w, a, t]) => `<tr><td><b>${esc(w)}</b></td><td class="rw-zahl">${esc(a)}</td><td>${esc(t)}</td></tr>`).join("")}</tbody></table></div>
      <h2 class="wide rw-unter">Auf der Karte</h2>
      <dl class="rw-karte-liste">
        <div><dt>Klasse (z. B. PRO)</dt><dd>Deine iRating-Klasse in dieser Season. Gewertet wird innerhalb der Klasse.</dd></div>
        <div><dt>Serie · Platz · Punkte</dt><dd>Wo du in der Wertung deiner Klasse stehst. Bei Events zählt nur die Platzierung.</dd></div>
        <div><dt>Werte mit Balken</dt><dd>Speed, Sauberkeit, Racecraft und Konstanz von 0 bis 99. „–“ heißt: dafür gibt es noch zu wenige Daten.</dd></div>
        <div><dt>Formreihe</dt><dd>Deine letzten Rennen, neuestes rechts. Gold, Silber und Bronze für das Podium, „–“ für nicht gestartet, DNF oder DSQ für nicht gewertet.</dd></div>
        <div><dt>Rahmen und Glanz</dt><dd>Je höher das Rating, desto auffälliger die Karte.</dd></div>
      </dl>
      <h2 class="wide rw-unter">Abzeichen</h2>
      <div class="rw-abzeichen">${KARTE_ABZEICHEN.map(([art, titel, text]) => `<article><span class="rw-abz a-${art}">${esc(titel)}</span><p>${esc(text)}</p></article>`).join("")}</div>`;
  }

  let katalog = null;
  let reglementDaten = null;
  // Ein Link wie /regelwerk#r-5.10 öffnet das Reglement an dieser Regel
  const zielAusLink = /^#r-/.test(location.hash) ? decodeURIComponent(location.hash.slice(1)) : "";
  let teil = new URLSearchParams(location.search).get("teil");
  if ((!PDF[teil] && teil !== "karte") || zielAusLink) teil = "reglement";

  function springen(id, sanft) {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ block: "start", behavior: sanft && !window.matchMedia("(prefers-reduced-motion:reduce)").matches ? "smooth" : "auto" });
    // Bilder oberhalb laden beim Scrollen nach und schieben das Ziel weg: am Ende einmal nachkorrigieren
    const soll = () => parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
    let ruhe = 0;
    const pruefen = () => { clearTimeout(ruhe); ruhe = setTimeout(() => { window.removeEventListener("scroll", pruefen); if (Math.abs(el.getBoundingClientRect().top - soll()) > 12) el.scrollIntoView({ block: "start", behavior: "instant" }); }, 160); };
    window.addEventListener("scroll", pruefen, { passive: true });
    pruefen();
  }

  function zeige() {
    knoepfe.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.teil === teil)));
    if (teil === "reglement") { inhalt.innerHTML = reglement(); markieren(); aktuellesKapitel(); }
    else if (teil === "flaggen") inhalt.innerHTML = flaggen();
    else if (teil === "karte") inhalt.innerHTML = karte();
    else inhalt.innerHTML = katalog ? strafen(katalog) : '<p class="rw-hinweis">Der Strafenkatalog wird geladen …</p>';
  }

  knoepfe.forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.teil === teil) return;
    teil = b.dataset.teil;
    // Neuer Verlaufseintrag, damit „Zurück“ zum vorigen Reiter führt. Wegen <base href="/"> braucht die Adresse den vollen Pfad.
    history.pushState({ teil }, "", `${location.pathname}?teil=${teil}`);
    zeige();
  }));
  window.addEventListener("popstate", (e) => {
    const t = (e.state && e.state.teil) || new URLSearchParams(location.search).get("teil") || "reglement";
    if (t === teil || (!PDF[t] && t !== "karte")) return;
    teil = t;
    zeige();
  });
  inhalt.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-ziel]");
    if (b) return springen(b.dataset.ziel, true);
    const a = e.target.closest("[data-anker]");
    if (a) {
      e.preventDefault();
      const url = `${location.origin}/regelwerk#${a.dataset.anker}`;
      history.replaceState(null, "", `/regelwerk#${a.dataset.anker}`);
      try { await navigator.clipboard.writeText(url); a.classList.add("kopiert"); a.textContent = "✓ Kopiert"; setTimeout(() => { a.classList.remove("kopiert"); a.textContent = "Link kopieren"; }, 1600); } catch (err) { springen(a.dataset.anker); }
      return;
    }
    // Abkürzung antippen: Erklärung ein- und ausblenden (für Touch, dort gibt es keinen Tooltip)
    const k = e.target.closest("abbr");
    document.querySelectorAll("abbr.offen").forEach((x) => x !== k && x.classList.remove("offen"));
    if (k) k.classList.toggle("offen");
  });
  inhalt.addEventListener("change", (e) => { if (e.target.id === "rw-sprung" && e.target.value) { springen(e.target.value, true); e.target.value = ""; } });
  let suchUhr = 0;
  inhalt.addEventListener("input", (e) => {
    if (e.target.id !== "rw-suche") return;
    suche = e.target.value;
    clearTimeout(suchUhr);
    suchUhr = setTimeout(() => { document.getElementById("rw-text").innerHTML = reglementText(); markieren(); aktuellesKapitel(); }, 180);
  });

  // „Nach oben“ erscheint erst nach etwas Scrollen
  const hoch = document.createElement("button");
  hoch.type = "button";
  hoch.className = "rw-hoch";
  hoch.setAttribute("aria-label", "Nach oben");
  hoch.textContent = "↑";
  hoch.addEventListener("click", () => document.getElementById("rw-inhalt").scrollIntoView({ block: "start" }));
  document.body.appendChild(hoch);
  let rahmen = 0;
  window.addEventListener("scroll", () => {
    if (rahmen) return;
    rahmen = requestAnimationFrame(() => { rahmen = 0; hoch.classList.toggle("sichtbar", scrollY > 900); aktuellesKapitel(); });
  }, { passive: true });

  // Die Werkzeugleiste klebt auf dem Handy direkt unter dem (ebenfalls klebenden) Seitenkopf
  const kopf = document.querySelector(".bar");
  const obenMessen = () => document.documentElement.style.setProperty("--rw-oben", `${kopf && /sticky|fixed/.test(getComputedStyle(kopf).position) ? Math.round(kopf.getBoundingClientRect().height) : 0}px`);
  obenMessen();
  window.addEventListener("resize", obenMessen);

  zeige();
  if (zielAusLink) springen(zielAusLink);
  fetch("api/liga?r=regeln", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => {
    katalog = d.katalog; reglementDaten = d.reglement;
    if (teil === "strafen" || (teil === "reglement" && reglementDaten)) { zeige(); if (zielAusLink) springen(zielAusLink); }
  }).catch(() => { if (teil === "strafen") inhalt.innerHTML = '<p class="rw-hinweis">Der Strafenkatalog ist gerade nicht erreichbar.</p>'; });
})();
