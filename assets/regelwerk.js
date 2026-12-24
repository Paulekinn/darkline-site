/* Regelwerk: Reglement mit den Anlagen A (Strafen), B (Fahrzeugklassen), C (Flaggensignale) und F (Boxenausfahrt), dazu die Fahrerkarte */
(function () {
  "use strict";
  const inhalt = document.getElementById("rw-inhalt");
  const knoepfe = [...document.querySelectorAll("[data-teil]")];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // PDFs. Der Strafenkatalog wird bei jedem Aufruf aus dem aktuellen Stand erzeugt, die übrigen Anlagen gibt es nur als Ansicht.
  const PDF = { reglement: ["dokumente/Reglement_DSRS_1.3.3.pdf", "Reglement 1.3.3 als PDF"], strafen: ["/strafenkatalog.pdf", "Strafenkatalog als PDF"] };
  const pdfLink = (t) => (PDF[t] ? `<a class="rw-pdf" href="${PDF[t][0]}" target="_blank" rel="noopener">${PDF[t][1]} ↓</a>` : "");
  // Anlagen zum Reglement: Buchstabe, Reiter und Titel
  const ANLAGEN = [["A", "strafen", "Strafen", "Vergehen, Strafrahmen und Strafpunkte"], ["B", "fahrzeuge", "Fahrzeugklassen und Fahrzeugübersicht", "Klassen und erlaubte Fahrzeuge je Season"], ["C", "flaggen", "Flaggensignale und deren Bedeutung", "Was jede Flagge bedeutet und was zu tun ist"], ["F", "boxenausfahrt", "Positionsbestimmung an der Boxenausfahrt", "Wer hinter dem Safety Car Anspruch auf die Position hat"]];
  const TEILE = new Set(["reglement", "karte", ...ANLAGEN.map(([, t]) => t)]);
  const anlageZu = Object.fromEntries(ANLAGEN.map(([b, t]) => [b, t]));
  const deDatum = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? `${m[3]}.${m[2]}.${m[1]}` : ""; };

  // Fett und Adressen im Reglement. Die Ligaplattform liegt unter /liga.
  const formatiere = (t) => esc(t)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/https:\/\/[^\s<]+?(?=[.,]?(?:\s|<|$))/g, (u) => `<a href="${u.includes("liga.darklineperformance") ? "/liga" : u}">${u}</a>`)
    .replace(/kontakt@darklineperformance\.de/g, '<a href="mailto:kontakt@darklineperformance.de">kontakt@darklineperformance.de</a>')
    // „Anlage A“, B, C und F führen zum Reiter der Anlage. D und E liegen noch nicht vor.
    .replace(/\bAnlage ([ABCF])\b/g, (m, b) => `<a href="/regelwerk?teil=${anlageZu[b]}" data-teil-link="${anlageZu[b]}">${m}</a>`);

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
    let html = teile.map((h) => {
      const unter = q ? h.unter.filter((u) => u.text.includes(q)) : h.unter;
      treffer += unter.length;
      if (!unter.length) return "";
      return `<section class="rw-haupt" id="${h.anker}"><h2 class="wide">${esc(h.nr)}. ${esc(h.titel)}</h2>${unter.map((u) => `<article id="${u.anker}"><h3>${esc(u.nr)} ${esc(u.titel)}<a class="rw-anker" href="/regelwerk#${u.anker}" data-anker="${u.anker}" title="Link auf diese Regel kopieren" aria-label="Link auf ${esc(u.nr)} kopieren">Link kopieren</a></h3>${u.bloecke.map(block).join("")}</article>`).join("")}</section>`;
    }).join("");
    if (!q) html += anlagenUebersicht();
    const info = q ? (treffer ? `<p class="rw-treffer">${treffer} ${treffer === 1 ? "Regel enthält" : "Regeln enthalten"} „${esc(suche.trim())}“</p>` : `<p class="rw-treffer">Keine Regel enthält „${esc(suche.trim())}“.</p>`) : "";
    return info + html;
  }

  // Am Ende des Reglements: die Anlagen als Karten, jede öffnet ihren Reiter
  const anlagenUebersicht = () => `<section class="rw-haupt rw-anlagen" id="r-anlagen"><h2 class="wide">Anlagen</h2><p class="rw-text-k">Die Anlagen sind Bestandteil dieses Reglements.</p><div class="rw-anlagen-liste">${ANLAGEN.map(([b, t, titel, text]) => `<a class="rw-anlage" href="/regelwerk?teil=${t}" data-teil-link="${t}"><span class="rw-anlage-b">${b}</span><span><b>Anlage ${b} · ${esc(titel)}</b><small>${esc(text)}</small></span><i aria-hidden="true">→</i></a>`).join("")}</div></section>`;

  function reglement() {
    const r = reglementTeile();
    const verzeichnis = teile.map((h) => `<li data-kapitel="${h.anker}"><button type="button" data-ziel="${h.anker}">${esc(h.nr)}. ${esc(h.titel)}</button><ol>${h.unter.map((u) => `<li><button type="button" data-ziel="${u.anker}">${esc(u.nr)} ${esc(u.titel)}</button></li>`).join("")}</ol></li>`).join("")
      + `<li data-kapitel="r-anlagen"><button type="button" data-ziel="r-anlagen">Anlagen</button><ol>${ANLAGEN.map(([b, t]) => `<li><a href="/regelwerk?teil=${t}" data-teil-link="${t}">Anlage ${b}</a></li>`).join("")}</ol></li>`;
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
  const LEGENDE = [["SP", "Strafpunkte der Meisterschaft"], ["S&H", "Stop-and-Hold-Strafe"], ["S&G", "Stop-and-Go-Strafe"], ["DT", "Durchfahrtsstrafe (Drive-Through)"], ["DQ", "Disqualifikation"], ["SC", "Safety Car"]];
  const ABK = Object.fromEntries(LEGENDE.map(([a, b]) => [esc(a), b]));
  // Abkürzungen direkt im Text erklären (Maus: Tooltip, Handy: antippen)
  const abk = (t) => esc(t).replace(/S&amp;H|S&amp;G|\b(?:SP|DT|DQ|SC)\b/g, (m) => `<abbr title="${esc(ABK[m])}" tabindex="0">${m}</abbr>`);

  // Strafmaß als Chip, farbig nach Schwere: Verwarnung grau, Zeit- und Platzstrafen gelb, DT/S&G/S&H/Boxengassenstart orange, DQ und Ausschluss rot
  const schwere = (t) => {
    const x = String(t || "").toLowerCase();
    if (!x || x === "–") return "";
    if (/\bdq\b|disqual|ausschluss|sperr/.test(x)) return "rot";
    if (/\bdt\b|s&g|s&h|\bbs\b|boxenstart|boxengasse|drive|stop/.test(x)) return "orange";
    if (/sek|platz|plätze|\+\s*\d|punkt/.test(x)) return "gelb";
    if (/verwarn|flagge/.test(x)) return "grau";
    return "";
  };
  const strafChip = (t) => { const art = schwere(t); return art ? `<span class="rw-chip s-${art}">${abk(t)}</span>` : abk(t || "–"); };

  // Ein Abschnitt zum Aufklappen. In der Zeile stehen keine Abkürzungen mit Erklärung, dort klappt ein Antippen auf und zu.
  const klappe = (nr, titel, unter, zusatz, inhalt, art = "") => `<details class="rw-klappe${art}"><summary>${nr ? `<span class="rw-nr">${esc(nr)}</span>` : ""}<span class="rw-klappe-text"><b>${esc(titel)}</b>${unter ? `<small>${esc(unter)}</small>` : ""}</span>${zusatz ? `<span class="rw-klappe-zahl">${esc(zusatz)}</span>` : ""}</summary><div class="rw-klappe-inhalt">${inhalt}</div></details>`;

  function strafen(k) {
    const zeile = (x) => `<tr data-suchtext="${suchtext(x)}"><td class="rw-nr">${esc(x.nr)}</td><td><b>${abk(x.vergehen)}</b>${x.abschnitt ? `<small class="rw-abschnitt">Abschnitt ${esc(x.abschnitt)}</small>` : ""}</td><td>${abk(x.erklaerung)}</td><td class="rw-strafe">${strafChip(x.min)}</td><td class="rw-strafe">${strafChip(x.max)}</td><td class="rw-zahl">${esc(x.sp || "")}</td><td>${abk(x.hinweis || "–")}</td></tr>`;
    // Handy: eine Karte je Eintrag
    const karte = (x) => {
      const feld = (titel, wert, chip) => (wert ? `<div><dt>${titel}</dt><dd>${chip ? strafChip(wert) : abk(wert)}</dd></div>` : "");
      return `<article class="rw-strafkarte" data-suchtext="${suchtext(x)}"><header><span class="rw-nr">${esc(x.nr)}</span><b>${abk(x.vergehen)}${x.abschnitt ? `<small class="rw-abschnitt">Abschnitt ${esc(x.abschnitt)}</small>` : ""}</b></header>${x.erklaerung ? `<p>${abk(x.erklaerung)}</p>` : ""}<dl class="rw-strafmass">${feld("Regelstrafe", x.min || "–", true)}${feld("Erhöhte Strafe", x.max || "–", true)}${x.sp ? feld("Strafpunkte", x.sp) : ""}</dl>${x.hinweis ? `<dl class="rw-strafinfo">${feld("Wann gilt die erhöhte Strafe?", x.hinweis)}</dl>` : ""}</article>`;
    };
    // Eine Gruppe je Zahl vor dem Punkt
    const gruppen = [...k.eintraege.reduce((m, x) => { const g = x.nr.split(".")[0]; return m.set(g, [...(m.get(g) || []), x]); }, new Map())];
    const kopf = `<thead><tr><th>Nr</th><th>Vergehen</th><th>Wann liegt ein Verstoß vor?</th><th>Regelstrafe</th><th>Erhöhte Strafe</th><th class="rw-zahl" title="Strafpunkte zusätzlich zur Strafe">SP</th><th>Wann gilt die erhöhte Strafe?</th></tr></thead>`;
    const liste = gruppen.map(([g, l]) => klappe(g, (k.gruppen || {})[g] || l[0].vergehen, l.map((x) => x.vergehen).join(" · "), String(l.length), `<div class="rw-scroll rw-nur-breit"><table class="rw-katalog">${kopf}<tbody>${l.map(zeile).join("")}</tbody></table></div><div class="rw-strafkarten">${l.map(karte).join("")}</div>`, " rw-gruppe")).join("");
    return `<div class="rw-kopfzeile"><span class="lbl">Anlage A · Strafen · Aktueller Stand ${esc(deDatum(k.stand))}</span>${pdfLink("strafen")}</div>
      <p class="rw-hinweis">SP sind die Strafpunkte, die zusätzlich zur Strafe aufs Strafpunktekonto kommen (Reglement 8.5). Sie stehen in derselben Reihenfolge wie die Strafen. 0* bedeutet: ab der zweiten Verwarnung 1 SP. Maßgeblich ist der hier gezeigte aktuelle Stand, bereits gesprochene Urteile bleiben unverändert. Abkürzungen wie <abbr title="Durchfahrtsstrafe (Drive-Through)" tabindex="0">DT</abbr> erklären sich beim Antippen.</p>
      <h2 class="wide rw-unter">Vergehen und Strafen</h2>
      <div class="rw-werkzeug rw-strafwerkzeug"><input type="search" id="rw-strafsuche" class="rw-suche" placeholder="Suchen, z. B. Kollision" aria-label="Im Strafenkatalog suchen" autocomplete="off"><button type="button" class="rw-alle" id="rw-alle">Alle aufklappen</button></div>
      <p class="rw-treffer" id="rw-straftreffer" role="status"></p>
      <div class="rw-klappen" id="rw-gruppen">${liste}</div>
      <h2 class="wide rw-unter">Regeln und Strafpunkte</h2>
      <div class="rw-klappen">
        ${klappe("", "Strafpunkte je Strafe", "", "", `<div class="rw-scroll"><table><thead><tr><th>Strafe</th><th class="rw-zahl">Punkte</th></tr></thead><tbody>${k.strafpunkte.map((p) => `<tr><td>${strafChip(p.strafe)}</td><td class="rw-zahl">${esc(p.punkte)}</td></tr>`).join("")}</tbody></table></div>`)}
        ${(k.hinweise || []).map((b) => klappe("", b.titel, "", "", `${b.text ? `<p class="rw-hinweis">${esc(b.text)}</p>` : ""}<dl class="rw-karte-liste">${b.punkte.map(([t, x]) => `<div><dt>${abk(t)}</dt><dd>${abk(x)}</dd></div>`).join("")}</dl>`)).join("")}
        ${klappe("", "Abkürzungen", LEGENDE.map(([a]) => a).join(" · "), "", `<div class="rw-scroll"><table><tbody>${LEGENDE.map(([a, b]) => `<tr><td><b>${esc(a)}</b></td><td>${esc(b)}</td></tr>`).join("")}</tbody></table></div>`)}
      </div>`;
  }
  const suchtext = (x) => esc([x.nr, x.vergehen, x.erklaerung, x.min, x.max, x.hinweis].join(" ").toLowerCase());

  // Suche: zeigt nur passende Einträge und klappt ihre Gruppen auf. Leeres Feld: alles wieder zu.
  function strafenSuchen(wert) {
    const q = wert.trim().toLowerCase();
    const nummern = new Set();
    document.querySelectorAll("#rw-gruppen .rw-gruppe").forEach((g) => {
      let n = 0;
      g.querySelectorAll("[data-suchtext]").forEach((el) => {
        el.hidden = !!q && !el.dataset.suchtext.includes(q);
        if (!el.hidden) { n++; nummern.add(el.querySelector(".rw-nr").textContent); }
      });
      g.hidden = !n;
      g.open = !!q && n > 0;
    });
    document.getElementById("rw-straftreffer").textContent = !q ? "" : nummern.size === 1 ? "1 Vergehen gefunden" : nummern.size ? `${nummern.size} Vergehen gefunden` : "Nichts gefunden. Versuch ein anderes Wort.";
    alleKnopf();
  }
  // Der Knopf richtet sich danach, ob noch eine Gruppe zu ist
  const alleZu = () => [...document.querySelectorAll("#rw-gruppen .rw-gruppe:not([hidden])")].filter((g) => !g.open);
  function alleKnopf() { const b = document.getElementById("rw-alle"); if (b) b.textContent = alleZu().length ? "Alle aufklappen" : "Alle zuklappen"; }

  // Anlage C kommt vom Server: gespeicherte Fassung aus dem Cockpit, sonst der Stand des Dokuments.
  // Die Nummern C.2 … vergibt die Anzeige, damit sie nach dem Hinzufügen oder Löschen einer Flagge stimmen.
  function flaggen(f) {
    const kopf = `<div class="rw-kopfzeile"><span class="lbl">Anlage C · Flaggensignale und deren Bedeutung · ${f && f.stand ? `Aktueller Stand ${esc(deDatum(f.stand))}` : "Bestandteil des Serienreglements 2026"}</span>${f && f.stand ? "" : pdfLink("flaggen")}</div>`;
    if (!f) return `${kopf}<p class="rw-hinweis">Die Flaggensignale werden geladen …</p>`;
    const n = f.flaggen.length;
    return `${kopf}
      ${f.allgemein ? `<p class="rw-hinweis"><b>C.1 Allgemeines.</b> ${formatiere(f.allgemein)}</p>` : ""}
      <div class="rw-flaggen">${f.flaggen.map((x, i) => `<article><div class="rw-flagge ${esc(x.art)}" aria-hidden="true"></div><div><h3>C.${i + 2} ${esc(x.titel)}</h3><p>${formatiere(x.text)}</p></div></article>`).join("")}</div>
      ${f.missachtung ? `<p class="rw-hinweis"><b>C.${n + 2} Missachtung von Flaggensignalen.</b> ${formatiere(f.missachtung)}</p>` : ""}`;
  }

  /* ---------- Anlage F: Positionsbestimmung an der Boxenausfahrt ---------- */
  const boxenausfahrt = () => `<div class="rw-kopfzeile"><span class="lbl">Anlage F · Positionsbestimmung an der Boxenausfahrt · Reglement 5.9</span></div>
      <figure class="rw-beispiel"><img src="img/regeln/boxenausfahrt.webp" width="1536" height="874" alt="Rennstrecke und Boxenausfahrt von oben: Eine gedachte Bezugslinie verläuft vom Ende der Boxenausfahrtslinie quer über die Strecke. Das orange Fahrzeug aus der Box ist mit seiner Front näher an der Linie als das blaue auf der Strecke."></figure>
      <p class="rw-hinweis">Maßgeblich ist die in den Eventnotes dargestellte Bezugslinie. Sie verläuft grundsätzlich vom Ende der durchgezogenen Boxenausfahrtslinie quer zur Fahrtrichtung über die gesamte Rennstrecke. Entscheidend ist, welche Fahrzeugfront diese Linie zuerst erreicht.</p>
      <p class="rw-hinweis"><b>Im Beispiel muss Blau das Einordnen von Orange ermöglichen.</b> Die Bestimmungen zur Boxengasse gemäß Abschnitt 7.7 bleiben unberührt.</p>`;

  /* ---------- Anlage B: Fahrzeugklassen und Fahrzeugübersicht ---------- */
  // Klassenfarben wie in assets/liga-karte.js (FAHRZEUG_FARBEN)
  const KLASSEN_FARBE = { GTP: "#ff4a54", LMP2: "#62bdff", LMP3: "#2fd6c3", GT3: "#ffb020", GTD: "#ffb020", GT4: "#3fd277", TCR: "#c58bff" };
  const klassenFarbe = (k) => KLASSEN_FARBE[Object.keys(KLASSEN_FARBE).find((x) => String(k || "").toUpperCase().replace(/\s+/g, "").startsWith(x))] || "#9aa3a0";
  const STATUS = { geplant: "Geplant", anmeldung: "Anmeldung offen", laeuft: "Läuft" };
  let fahrzeugSeason = "";
  function fahrzeuge(liste) {
    const kopf = '<div class="rw-kopfzeile"><span class="lbl">Anlage B · Fahrzeugklassen und Fahrzeugübersicht · Bestandteil des Serienreglements 2026</span></div>';
    if (!liste) return `${kopf}<p class="rw-hinweis">Die Fahrzeugübersicht wird geladen …</p>`;
    const hinweis = '<p class="rw-hinweis">Welche Fahrzeuge erlaubt sind, legt jede Season fest. Die Übersicht kommt direkt aus der Ausschreibung und ist immer aktuell. Maßgeblich ist die Liste der Season, in der du startest.</p><p class="rw-hinweis"><strong>Warum nicht jedes Auto dabei ist:</strong> iRacing begrenzt, wie viele verschiedene Fahrzeuge in einem Hosted-Rennen zur Wahl stehen, derzeit auf 17. Deshalb wählt die Rennleitung für jede Season aus, welche Fahrzeuge erlaubt sind. Neue Fahrzeuge kommen nur dazu, wenn noch Platz ist.</p>';
    if (!liste.length) return `${kopf}${hinweis}<p class="rw-text-k">Gerade ist keine Season mit Fahrzeugliste ausgeschrieben.</p>`;
    const s = liste.find((x) => x.id === fahrzeugSeason) || liste[0];
    const wahl = liste.length > 1 ? `<div class="rw-season-wahl" role="group" aria-label="Season wählen">${liste.map((x) => `<button type="button" data-fz-season="${esc(x.id)}" aria-pressed="${x.id === s.id}">${esc(x.name)}<small>${esc(STATUS[x.status] || "")}</small></button>`).join("")}</div>` : "";
    const gesamt = s.klassen.reduce((n, k) => n + k.modelle.length, 0);
    const klassen = s.klassen.map((k) => `<section class="rw-fz-klasse" style="--k:${klassenFarbe(k.klasse)}"><header><span class="rw-fz-chip">${esc(k.klasse)}</span><small>${k.modelle.length} ${k.modelle.length === 1 ? "Fahrzeug" : "Fahrzeuge"}</small></header><ul>${k.modelle.map((m) => `<li>${esc(m)}</li>`).join("")}</ul></section>`).join("");
    return `${kopf}${hinweis}${wahl}
      <h2 class="wide rw-unter">${esc(s.name)}</h2>
      <p class="rw-text-k">${s.klassen.length > 1 ? `Multiclass mit ${s.klassen.length} Klassen` : "Eine Fahrzeugklasse"} · ${gesamt} erlaubte ${gesamt === 1 ? "Fahrzeug" : "Fahrzeuge"}. Bei der Anmeldung wählst du dein Fahrzeug aus dieser Liste.</p>
      <div class="rw-fz-raster">${klassen}</div>`;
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
  let fahrzeugDaten = null;
  let flaggenDaten = null;
  // Ein Link wie /regelwerk#r-5.10 öffnet das Reglement an dieser Regel
  const zielAusLink = /^#r-/.test(location.hash) ? decodeURIComponent(location.hash.slice(1)) : "";
  let teil = new URLSearchParams(location.search).get("teil");
  if (!TEILE.has(teil) || zielAusLink) teil = "reglement";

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
    // Handy: Die Reiter laufen seitlich über, der gewählte soll ganz zu sehen sein
    const gewaehlt = knoepfe.find((b) => b.dataset.teil === teil);
    if (gewaehlt) { const leiste = gewaehlt.parentElement, r = gewaehlt.getBoundingClientRect(), l = leiste.getBoundingClientRect(); if (r.right > l.right) leiste.scrollLeft += r.right - l.right; else if (r.left < l.left) leiste.scrollLeft -= l.left - r.left; }
    if (teil === "reglement") { inhalt.innerHTML = reglement(); markieren(); aktuellesKapitel(); }
    else if (teil === "flaggen") inhalt.innerHTML = flaggen(flaggenDaten);
    else if (teil === "fahrzeuge") inhalt.innerHTML = fahrzeuge(fahrzeugDaten);
    else if (teil === "boxenausfahrt") inhalt.innerHTML = boxenausfahrt();
    else if (teil === "karte") inhalt.innerHTML = karte();
    else inhalt.innerHTML = katalog ? strafen(katalog) : '<p class="rw-hinweis">Der Strafenkatalog wird geladen …</p>';
  }

  // Neuer Verlaufseintrag, damit „Zurück“ zum vorigen Reiter führt. Wegen <base href="/"> braucht die Adresse den vollen Pfad.
  function wechsle(neu, nachOben) {
    if (neu === teil || !TEILE.has(neu)) return;
    teil = neu;
    history.pushState({ teil }, "", `${location.pathname}?teil=${teil}`);
    zeige();
    if (nachOben) document.querySelector(".rw-reiter").scrollIntoView({ block: "start" });
  }
  knoepfe.forEach((b) => b.addEventListener("click", () => wechsle(b.dataset.teil)));
  window.addEventListener("popstate", (e) => {
    const t = (e.state && e.state.teil) || new URLSearchParams(location.search).get("teil") || "reglement";
    if (t === teil || !TEILE.has(t)) return;
    teil = t;
    zeige();
  });
  inhalt.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-ziel]");
    if (b) return springen(b.dataset.ziel, true);
    const l = e.target.closest("[data-teil-link]");
    if (l && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); return wechsle(l.dataset.teilLink, true); }
    if (e.target.closest("#rw-alle")) { const auf = alleZu().length > 0; document.querySelectorAll("#rw-gruppen .rw-gruppe").forEach((g) => { g.open = auf; }); return alleKnopf(); }
    const fs = e.target.closest("[data-fz-season]");
    if (fs) { fahrzeugSeason = fs.dataset.fzSeason; return zeige(); }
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
  inhalt.addEventListener("toggle", alleKnopf, true);
  inhalt.addEventListener("input", (e) => {
    if (e.target.id === "rw-strafsuche") return strafenSuchen(e.target.value);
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
    katalog = d.katalog; reglementDaten = d.reglement; fahrzeugDaten = d.fahrzeuge || []; flaggenDaten = d.flaggen || null;
    if (teil === "strafen" || teil === "fahrzeuge" || teil === "flaggen" || (teil === "reglement" && reglementDaten)) { zeige(); if (zielAusLink) springen(zielAusLink); }
  }).catch(() => { if (teil === "strafen" || teil === "fahrzeuge" || teil === "flaggen") inhalt.innerHTML = '<p class="rw-hinweis">Dieser Teil ist gerade nicht erreichbar. Bitte versuche es gleich noch einmal.</p>'; });
})();
