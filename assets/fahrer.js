/* Öffentliche Profilseite eines Fahrers: /fahrer?id=<anonyme Kennung> */
(function () {
  "use strict";
  const K = window.LigaKarte;
  const F = window.LigaFlaggen;
  const $ = (id) => document.getElementById(id);
  const main = $("fa-main");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const datum = (s) => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "Europe/Berlin" }); };
  const podium = (p) => (p >= 1 && p <= 3 ? `p${p}` : "");
  $("year").textContent = new Date().getFullYear();

  const teilenLink = (k) => `/liga?serie=${encodeURIComponent(k.serie)}#fahrer/${encodeURIComponent(k.klasseId)}/${encodeURIComponent(k.name)}`;
  const karteHtml = (k, profil) => `<div class="fa-karte"><div class="liga-fk ${K.klassenFarbe(k)} ${K.rang(k.karte.rating)}">${K.inhalt({ ...k, profil, hilfe: true })}</div><a class="liga-mini zweit" href="${esc(teilenLink(k))}">Bild und Link zum Teilen</a></div>`;

  const initialen = (n) => String(n).split(/\s+/).filter(Boolean).slice(0, 2).map((t) => t[0]).join("").toUpperCase();
  const kopfzeile = (titel, meta, extra = "") => `<div class="doc-head fa-kopfzeile"><h2 class="wide">${titel}</h2><div class="doc-meta lbl">${meta}</div>${extra}</div>`;
  // Aussagekräftigste Karte zuerst: Seasons vor Events, dann die mit den meisten Rennen
  const kartenOrdnen = (l) => [...l].sort((a, b) => Number(a.serieTyp === "event") - Number(b.serieTyp === "event") || (b.karte.rennen || 0) - (a.karte.rennen || 0));

  // Form: die letzten Rennen als Kästchen, älteste links
  function formkurve(verlauf) {
    const l = [...verlauf].sort((a, b) => new Date(a.start) - new Date(b.start)).slice(-10);
    if (l.length < 2) return "";
    return `<div class="fa-form" aria-label="Form der letzten ${l.length} Rennen"><span class="lbl">Form</span><ol>${l.map((r) => {
      const ok = r.status === "OK";
      return `<li class="${ok ? podium(r.platz) : "aus"}" title="${esc(`${r.strecke || `Rennen ${r.nr}`} · ${r.serieName} · ${ok ? `P${r.platz}` : r.status}`)}">${ok ? r.platz : "A"}</li>`;
    }).join("")}</ol><small>Letzte ${l.length} Rennen, neuestes rechts</small></div>`;
  }

  const kanalName = (url) => (/twitch\.tv/.test(url) ? "Twitch" : "YouTube");

  const tagsVon = (r) => (r.pole ? '<span class="liga-tag pp" title="Pole-Position" tabindex="0">PP</span>' : "") + (r.schnellsteRunde ? '<span class="liga-tag sr" title="Schnellste Runde" tabindex="0">SR</span>' : "") + (r.zeitstrafe ? `<span class="liga-tag minus" title="Zeitstrafe">+${r.zeitstrafe}s</span>` : "") + (r.strafe ? `<span class="liga-tag minus" title="Strafpunkte">−${r.strafe}</span>` : "");
  const wertung = (r) => (r.status === "OK" ? `<b>${r.event ? `P${r.platz}` : r.punkte}</b>` : `<b><span class="liga-tag aus">${esc(r.status)}</span></b>`);

  // Ein Klick auf das Rennen öffnet sein Ergebnis auf der Serienseite, die Zeile dieses Fahrers hervorgehoben
  let profilPid = "";
  const rennLink = (r) => `/liga?serie=${encodeURIComponent(r.serie)}${r.nr ? `&rennen=${encodeURIComponent(r.nr)}` : ""}${profilPid ? `&fahrer=${encodeURIComponent(profilPid)}` : ""}`;
  const rennName = (r) => `<a class="fa-rennlink" href="${esc(rennLink(r))}" title="Ergebnis dieses Rennens ansehen">${esc(r.strecke || `Rennen ${r.nr}`)}</a>`;

  // Handy: eine kompakte Zeile je Rennen statt der breiten Tabelle
  function zeileHandy(r) {
    const ok = r.status === "OK";
    const tags = tagsVon(r);
    return `<li class="fa-erg${r.gestrichen ? " gestrichen" : ""}"><span class="liga-pos ${ok ? podium(r.platz) : ""}"><b>${ok ? r.platz : "–"}</b></span>
      <div class="fa-erg-text"><b>${rennName(r)}</b><small>${esc(datum(r.start))} · <a class="fa-serie s-${esc(r.serieFarbe)}" href="/liga?serie=${encodeURIComponent(r.serie)}">${esc(r.serieName)}</a>${r.klasse ? ` · ${esc(r.klasse)}` : ""}</small></div>
      <div class="fa-erg-punkte liga-rennen${r.gestrichen ? " gestrichen" : ""}">${wertung(r)}${tags ? `<small>${tags}</small>` : ""}</div></li>`;
  }

  function zeileVerlauf(r) {
    const ok = r.status === "OK";
    const tags = (r.pole ? '<span class="liga-tag pp" title="Pole-Position" tabindex="0">PP</span>' : "") + (r.schnellsteRunde ? '<span class="liga-tag sr" title="Schnellste Runde" tabindex="0">SR</span>' : "") + (r.zeitstrafe ? `<span class="liga-tag minus">+${r.zeitstrafe}s</span>` : "") + (r.strafe ? `<span class="liga-tag minus">−${r.strafe}</span>` : "");
    // Wie die Ligatabellen: Podium leicht golden hinterlegt, Punkte in der hellen Spalte, Nebenangaben leiser
    return `<tr${ok && r.platz <= 3 ? ' class="liga-top"' : ""}>
      <td><span class="liga-fahrer"><span class="liga-pos ${ok ? podium(r.platz) : ""}"><b>${ok ? r.platz : "–"}</b></span>${rennName(r)}</span></td>
      <td class="liga-neben">${esc(datum(r.start))}</td>
      <td><a class="fa-serie s-${esc(r.serieFarbe)}" href="/liga?serie=${encodeURIComponent(r.serie)}">${esc(r.serieName)}</a></td>
      <td class="liga-neben">${esc(r.klasse)}</td>
      <td class="zahl liga-punkte${r.gestrichen ? " gestrichen" : ""}">${ok ? `<b>${r.event ? `P${r.platz}` : r.punkte}</b>` : `<b class="liga-aus">${esc(r.status)}</b>`}${tags ? `<small class="liga-abstand">${tags}</small>` : ""}</td>
    </tr>`;
  }

  const ohneRennen = '<section class="sheet"><div class="wrap"><div class="liga-leer"><h3>Noch keine Rennen</h3><p>Dieser Fahrer ist registriert, aber noch kein gewertetes Rennen gefahren. Ergebnisse und Fahrerkarte erscheinen hier nach dem ersten Start.</p><a class="hbtn" href="/fahrer">Alle Fahrer</a></div></div></section>';

  // Platz in Community-Rennen: Podium in Gold, Silber, Bronze, DSQ rot
  const platzZelle = (r) => (r.dsq ? '<b class="liga-aus">DSQ</b>' : r.platz ? `<b class="${podium(r.platz)}">P${r.platz}</b>` : '<span class="liga-leerzelle">·</span>');

  // Community-Rennen: eigener Block, getrennt von Liga-Bilanz und Fahrerkarte
  function communityBlock(c) {
    if (!c || !c.starts) return "";
    const datum = (s) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(s));
    const zahlen = [[c.starts, c.starts === 1 ? "Start" : "Starts"], [c.siege, c.siege === 1 ? "Sieg" : "Siege"], [c.podien, c.podien === 1 ? "Podium" : "Podien"]];
    const zeilen = c.rennen.map((r) => `<tr${!r.dsq && r.platz && r.platz <= 3 ? ' class="liga-top"' : ""}><td class="umbruch">${esc(r.titel)}${r.vorlaeufig ? ' <span class="liga-vorlaeufig">Vorläufig</span>' : ""}</td><td class="liga-neben">${esc(datum(r.start))}</td><td class="umbruch liga-neben">${esc(r.strecke)}</td><td class="umbruch${r.team ? "" : " liga-leerzelle"}">${r.team ? esc(r.team) : "·"}</td><td class="zahl liga-punkte">${platzZelle(r)}</td></tr>`).join("");
    return `<section class="sheet fa-p-sheet"><div class="wrap">
      ${kopfzeile("Community-Rennen", zahlen.map(([w, t]) => `${w} ${t}`).join(" · "), "<p>Eigene Rennen unserer Fahrer. Sie zählen nicht für die Seasons und die Fahrerkarte.</p>")}
      <div class="liga-abschnitt-inhalt"><div class="liga-scroll k-ges" tabindex="0" role="region" aria-label="Community-Rennen"><table class="liga-tabelle">
        <thead><tr><th>Rennen</th><th>Datum</th><th>Strecke</th><th>Team</th><th class="zahl liga-punkte">Platz</th></tr></thead><tbody>${zeilen}</tbody>
      </table></div></div>
    </div></section>`;
  }

  const { medaille, FARBE, METALL, STUFE, STUFE_NAME } = window.LigaAbzeichen;
  function abzeichenBlock(a) {
    if (!a || !a.erhalten) return "";
    const kachel = (x) => {
      const stufe = x.stufe || STUFE[x.id] || "";
      const zusatz = [x.stufe ? STUFE_NAME[x.stufe] : "", x.details.length ? x.details.join(", ") : ""].filter(Boolean).join(" · ");
      return `<li class="fa-abz${stufe ? ` st-${esc(stufe)}` : ""}" style="--a:${METALL[stufe] ? METALL[stufe][1] : FARBE[x.id] || "#62bdff"}" title="${esc(x.text)}">
        <span class="fa-abz-symbol">${medaille(x)}${x.anzahl > 1 ? `<em>×${esc(x.anzahl)}</em>` : ""}</span>
        <div><b>${esc(x.titel)}</b><small>${esc(zusatz || x.text)}</small>${x.datum ? `<small class="fa-abz-datum">${esc(datum(x.datum))}</small>` : ""}</div>
      </li>`;
    };
    const gruppen = a.gruppen.map((g) => ({ ...g, liste: a.erhalten.filter((x) => x.gruppe === g.id) })).filter((g) => g.liste.length);
    const gesamt = a.moeglich;
    const mehr = `<p class="fa-abz-mehr"><a href="/abzeichen">Alle ${esc(gesamt)} Abzeichen und wie man sie bekommt →</a></p>`;
    return `<section class="sheet fa-p-sheet"><div class="wrap">
      ${kopfzeile("Abzeichen", `${a.erhalten.length} von ${gesamt}`, `<div class="fa-abz-fortschritt" role="img" aria-label="${a.erhalten.length} von ${gesamt} Abzeichen"><i style="width:${Math.round((a.erhalten.length / gesamt) * 100)}%"></i></div>`)}
      ${gruppen.length ? gruppen.map((g) => `<h3 class="fa-abz-titel lbl">${esc(g.name)}</h3><ul class="fa-abz-liste">${g.liste.map(kachel).join("")}</ul>`).join("") : '<p class="fa-l-satz">Noch kein Abzeichen. Das erste gibt es mit dem ersten Liga-Rennen.</p>'}
      ${mehr}
    </div></section>`;
  }

  // Erfolge als Abzeichen und weitere Karten in einem Abschnitt
  function erfolgeUndKarten(d, p) {
    const erfolge = d.erfolge || [];
    const weitere = d.karten.slice(1);
    if (!erfolge.length && !weitere.length) return "";
    const titel = erfolge.length && weitere.length ? "Erfolge und Karten" : erfolge.length ? "Event-Erfolge" : "Weitere Serien";
    const meta = [erfolge.length ? `${erfolge.length} ${erfolge.length === 1 ? "Podium" : "Podien"}` : "", weitere.length ? `${weitere.length} ${weitere.length === 1 ? "weitere Wertung" : "weitere Wertungen"}` : ""].filter(Boolean).join(" · ");
    return `<section class="sheet fa-p-sheet"><div class="wrap">
      ${kopfzeile(titel, meta)}
      ${erfolge.length ? `<ul class="fa-erfolge">${erfolge.map((e) => `<li class="${podium(e.platz)}"><b>${e.platz === 1 ? "Sieger" : `P${e.platz}`}</b><a href="/liga?serie=${encodeURIComponent(e.serie)}">${esc(e.titel)}</a>${e.klasse ? `<small>${esc(e.klasse)}</small>` : ""}</li>`).join("")}</ul>` : ""}
      ${weitere.length ? `<div class="fa-karten">${weitere.map((k) => karteHtml(k, p)).join("")}</div>` : ""}
    </div></section>`;
  }

  // Seasons (ohne Events) oben im Profil: Serie, Platz und Punkte als Chip mit Link
  function seasonChips(karten) {
    const l = karten.filter((k) => k.serieTyp !== "event").slice(0, 4);
    if (!l.length) return "";
    return `<ul class="fa-seasons" aria-label="Seasons">${l.map((k) => `<li><a class="fa-season s-${esc(k.farbe || "rot")}" href="/liga?serie=${encodeURIComponent(k.serie)}"${k.klasse ? ` title="Klasse ${esc(k.klasse)}"` : ""}><b>${esc(k.serieName)}</b>${k.pos ? `<span>P${esc(k.pos)}</span>` : ""}${k.punkte != null ? `<span>${esc(k.punkte)} Pkt.</span>` : ""}</a></li>`).join("")}</ul>`;
  }

  function zeige(d) {
    profilPid = d.pid || "";
    const p = d.profil || {};
    d.karten = kartenOrdnen(d.karten || []);
    const haupt = d.karten[0];
    const kopfbild = haupt ? K.bildVon(haupt.serie, haupt.bildVersion, haupt.serieInfo) : K.banner(null);
    document.title = `${d.name} · Darkline Simracing Series`;
    const b = d.bilanz;
    const zahlen = [[b.starts, "Starts"], [b.siege, "Siege"], [b.podien, "Podien"], [b.poles, "Poles"], [b.schnellste, "Schnellste Runden"], [b.ausfaelle, "Ausfälle"]];
    const land = F.name(p.land) ? `${K.flagge(p.land)}<span>${esc(F.name(p.land))}</span>` : "";
    const teamLogo = d.team && d.team.logo ? `<img class="fa-t-logo fa-t-logo-klein" src="api/liga?r=bild&k=team-${encodeURIComponent(d.team.id)}&v=${encodeURIComponent(d.team.logo)}" alt="">` : "";
    // Mit Logo steht nur das Logo neben dem Namen, ohne Logo das Kürzel
    const ligaTeam = d.team ? `<a class="fa-team-link s-${esc(d.team.farbe)}" href="/teams?id=${encodeURIComponent(d.team.id)}">${teamLogo || `<span class="fa-l-team">${esc(d.team.kuerzel)}</span>`}${esc(d.team.name)}</a>` : "";
    // Im Liga-Team zählt nur das Team, der freie Club-Text entfällt.
    const club = d.team ? "" : p.team || "";
    const meta = [land ? `<span class="fa-land">${land}</span>` : "", ligaTeam, club ? `<span>${esc(club)}</span>` : ""].filter(Boolean).join('<span aria-hidden="true">·</span>');
    main.innerHTML = `<section class="fa-held">
        <div class="fa-held-bild" style="background-image:url('${esc(kopfbild)}')" aria-hidden="true"></div>
        <div class="wrap">
          <div class="fa-held-text">
            <div class="lbl liga-kicker">Fahrerprofil</div>
            <div class="fa-identitaet fa-ident-profil">
              ${p.bild ? `<img class="fa-avatar" src="${esc(K.avatarVon(d.pid, p.bild))}" alt="" width="120" height="120">` : `<span class="fa-avatar fa-avatar-leer s-${esc((d.team && d.team.farbe) || "rot")}" aria-hidden="true">${esc(initialen(d.name))}</span>`}
              <div class="fa-ident-text">
                ${p.nummer || d.karten.length ? `<div class="fa-ident-oben">${p.nummer ? `<span class="fa-nummer"><small>#</small>${esc(p.nummer)}</span>` : ""}${seasonChips(d.karten)}</div>` : ""}
                <h1>${esc(d.name)}</h1>
                ${meta ? `<div class="fa-meta">${meta}</div>` : ""}
              </div>
            </div>
            <dl class="fa-bilanz">${zahlen.map(([w, t], i) => `<div class="${!w ? "null" : i === 1 ? "sieg" : ""}"><dt>${t}</dt><dd>${w}</dd></div>`).join("")}</dl>
            ${p.kanal ? `<a class="hbtn ghost fa-kanal" href="${esc(p.kanal)}" target="_blank" rel="noopener noreferrer">${kanalName(p.kanal)} ansehen ↗</a>` : ""}
          </div>
          ${haupt ? karteHtml(haupt, p) : ""}
        </div>
      </section>
      ${haupt ? "" : d.community && d.community.starts ? '<section class="sheet fa-p-sheet"><div class="wrap"><p class="fa-l-satz">Noch kein Liga-Rennen. Die Fahrerkarte entsteht mit dem ersten gewerteten Rennen in einer Season oder einem Event.</p></div></section>' : ohneRennen}
      ${abzeichenBlock(d.abzeichen)}
      ${erfolgeUndKarten(d, p)}
      ${communityBlock(d.community)}
      ${haupt ? `<section class="sheet fa-p-sheet"><div class="wrap">
        ${kopfzeile("Ergebnisse", `${b.starts} ${b.starts === 1 ? "Rennen" : "Rennen"}`)}
        ${formkurve(d.verlauf)}
        <div class="liga-abschnitt-inhalt"><div class="liga-scroll k-ges fa-erg-tabelle" tabindex="0" role="region" aria-label="Ergebnisse von ${esc(d.name)}"><table class="liga-tabelle">
          <thead><tr><th>Rennen</th><th>Datum</th><th>Serie</th><th>Klasse</th><th class="zahl liga-punkte">Punkte</th></tr></thead>
          <tbody>${d.verlauf.map(zeileVerlauf).join("")}</tbody>
        </table></div>
        <ol class="fa-erg-liste" aria-label="Ergebnisse von ${esc(d.name)}">${d.verlauf.map(zeileHandy).join("")}</ol></div>
        ${d.verlauf.some((r) => r.pole || r.schnellsteRunde) ? '<p class="fa-legende"><span><b class="liga-tag pp">PP</b> = Pole-Position</span><span><b class="liga-tag sr">SR</b> = schnellste Runde</span><span>Durchgestrichen = Streichergebnis</span></p>' : ""}
      </div></section>` : ""}`;
  }

  function fehlt() {
    main.innerHTML = '<section class="sheet"><div class="wrap"><div class="liga-leer"><h3>Fahrer nicht gefunden</h3><p>Zu diesem Link gibt es kein Profil. Ein Fahrerprofil entsteht mit dem ersten gewerteten Rennen oder mit der Registrierung im Fahrerbereich.</p><a class="hbtn" href="/fahrer">Alle Fahrer</a></div></div></section>';
  }

  /* ---------- Fahrerübersicht: /fahrer ohne Kennung ---------- */
  let alle = [];
  let sortierung = "nummer";
  let suche = "";
  let richtung = 1; // -1 dreht die Sortierung um, nur in der Liste
  let ansicht = "liste";
  try { if (localStorage.getItem("dsrs-fahreransicht") === "kacheln") ansicht = "kacheln"; } catch (e) { /* ohne Speicher bleibt die Liste */ }
  const teamName = (f) => (f.ligaTeam ? f.ligaTeam.name : f.team || "");
  const SORT = {
    nummer: (a, b) => (a.nummer || 1000) - (b.nummer || 1000) || a.name.localeCompare(b.name, "de"),
    name: (a, b) => a.name.localeCompare(b.name, "de"),
    team: (a, b) => teamName(a).localeCompare(teamName(b), "de") || a.name.localeCompare(b.name, "de"),
    starts: (a, b) => b.starts - a.starts || b.siege - a.siege || a.name.localeCompare(b.name, "de"),
    siege: (a, b) => b.siege - a.siege || b.podien - a.podien || a.name.localeCompare(b.name, "de"),
    podien: (a, b) => b.podien - a.podien || b.siege - a.siege || a.name.localeCompare(b.name, "de"),
  };

  function fahrerKachel(f) {
    const bild = f.bild ? `<img class="fa-l-bild" src="${esc(K.avatarVon(f.pid, f.bild))}" alt="" width="64" height="64" loading="lazy">` : `<span class="fa-l-bild fa-l-ohne" aria-hidden="true">${esc(initialen(f.name))}</span>`;
    const herkunft = [F.name(f.land) ? `${K.flagge(f.land)}<span>${esc(F.name(f.land))}</span>` : "", f.ligaTeam ? `<span class="fa-l-team s-${esc(f.ligaTeam.farbe)}">${esc(f.ligaTeam.kuerzel)}</span><span>${esc(f.ligaTeam.name)}</span>` : f.team ? `<span>${esc(f.team)}</span>` : ""].filter(Boolean).join('<span aria-hidden="true">·</span>');
    const zahl = (w, t, klasse = "") => `<span class="${klasse}"><b>${w}</b> ${t}</span>`;
    const bilanz = f.starts ? [zahl(f.starts, f.starts === 1 ? "Start" : "Starts"), f.siege ? zahl(f.siege, f.siege === 1 ? "Sieg" : "Siege", "sieg") : "", f.podien ? zahl(f.podien, f.podien === 1 ? "Podium" : "Podien", "podium") : ""].join("") : "";
    const serien = f.serien.map((s) => `<span class="fa-l-serie s-${esc(s.farbe)}">${esc(s.name)}</span>`).join("");
    return `<li><a class="fa-l-kachel" href="/fahrer?id=${encodeURIComponent(f.pid)}">
      ${bild}
      <div class="fa-l-text">
        <strong>${f.nummer ? `<em>#${esc(f.nummer)}</em> ` : ""}${esc(f.name)}</strong>
        ${herkunft ? `<small class="fa-land">${herkunft}</small>` : ""}
        ${bilanz ? `<div class="fa-l-zahlen-k">${bilanz}</div>` : '<small class="fa-l-bilanz fa-l-neu">Noch kein Rennen</small>'}
        ${serien ? `<div class="fa-l-serien">${serien}</div>` : ""}
      </div>
    </a></li>`;
  }

  // Listenansicht: eine Zeile je Fahrer. Season und Zahlen erscheinen erst, wenn es Ergebnisse gibt, sonst stünden dort nur Nullen.
  function fahrerTabelle(treffer) {
    const mitZahlen = alle.some((f) => f.starts);
    const mitSeason = alle.some((f) => f.serien.length);
    const kopf = (k, t, klasse = "") => `<th scope="col" class="${klasse}"${sortierung === k ? ` aria-sort="${(richtung === 1) === ["nummer", "name", "team"].includes(k) ? "ascending" : "descending"}"` : ""}><button type="button" data-spalte="${k}">${t}</button></th>`;
    const zahl = (w, klasse = "") => `<td class="zahl ${w ? klasse : "null"}">${w}</td>`;
    const zeile = (f) => {
      const bild = f.bild ? `<img class="fa-l-bild" src="${esc(K.avatarVon(f.pid, f.bild))}" alt="" width="36" height="36" loading="lazy">` : `<span class="fa-l-bild fa-l-ohne" aria-hidden="true">${esc(initialen(f.name))}</span>`;
      const team = f.ligaTeam ? `<span class="fa-l-team s-${esc(f.ligaTeam.farbe)}">${esc(f.ligaTeam.kuerzel)}</span> ${esc(f.ligaTeam.name)}` : esc(f.team || "");
      return `<tr>
        <td class="fa-tab-nr">${f.nummer ? `#${esc(f.nummer)}` : "–"}</td>
        <td class="fa-tab-name"><div>${bild}<span class="fa-tab-wer"><a href="/fahrer?id=${encodeURIComponent(f.pid)}">${esc(f.name)}</a>${team ? `<small>${team}</small>` : ""}</span>${F.name(f.land) ? K.flagge(f.land) : ""}</div></td>
        <td class="fa-tab-team">${team || '<span class="null">–</span>'}</td>
        ${mitSeason ? `<td class="fa-tab-season">${f.serien.map((s) => `<span class="fa-l-serie s-${esc(s.farbe)}">${esc(s.name)}</span>`).join(" ")}</td>` : ""}
        ${mitZahlen ? zahl(f.starts) + zahl(f.siege, "sieg") + zahl(f.podien, "podium") : ""}
      </tr>`;
    };
    return `<table class="fa-tab"><thead><tr>${kopf("nummer", "Nr.", "fa-tab-nr")}${kopf("name", "Fahrer")}${kopf("team", "Team", "fa-tab-team")}${mitSeason ? '<th scope="col" class="fa-tab-season">Season</th>' : ""}${mitZahlen ? kopf("starts", "Starts", "zahl") + kopf("siege", "Siege", "zahl") + kopf("podien", "Podien", "zahl") : ""}</tr></thead><tbody>${treffer.map(zeile).join("")}</tbody></table>`;
  }

  function listeZeichnen() {
    const q = suche.trim().toLowerCase();
    const treffer = alle.filter((f) => !q || f.name.toLowerCase().includes(q) || String(f.nummer || "") === q.replace(/^#/, "") || (f.team || "").toLowerCase().includes(q) || (f.ligaTeam ? `${f.ligaTeam.name} ${f.ligaTeam.kuerzel}`.toLowerCase().includes(q) : false)).sort((a, b) => richtung * SORT[sortierung](a, b));
    // Ohne Nummer oder Team immer ans Ende, auch bei umgedrehter Reihenfolge
    if (sortierung === "nummer" || sortierung === "team") { const fehltWert = (f) => Number(!(sortierung === "nummer" ? f.nummer : teamName(f))); treffer.sort((a, b) => fehltWert(a) - fehltWert(b)); }
    $("fa-l-liste").innerHTML = !treffer.length ? '<p class="fa-l-leer">Kein Fahrer gefunden.</p>' : ansicht === "liste" ? fahrerTabelle(treffer) : `<ul class="fa-l-liste">${treffer.map(fahrerKachel).join("")}</ul>`;
    main.querySelectorAll("[data-ansicht]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ansicht === ansicht)));
    // In der Liste sortieren die Spaltenköpfe
    $("fa-l-sort").hidden = ansicht === "liste";
    $("fa-l-anzahl").textContent = q ? `${treffer.length} von ${alle.length}` : `${alle.length} ${alle.length === 1 ? "Fahrer" : "Fahrer"}`;
    main.querySelectorAll("[data-sort]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sort === sortierung)));
  }

  function zeigeListe(d) {
    alle = (d && d.fahrer) || [];
    // Gemeldet in einer laufenden oder offenen Season, sonst wie bisher über die Ergebnisse
    const aktiv = Number.isFinite(d && d.gemeldet) ? d.gemeldet : alle.filter((f) => f.serien.length).length;
    main.innerHTML = `<section class="fa-held fa-l-held fa-t-held">
        <div class="fa-held-bild" style="background-image:url('${K.banner(null)}')" aria-hidden="true"></div>
        <div class="wrap"><div class="fa-held-text">
          <div class="lbl liga-kicker">Darkline Simracing Series</div>
          <h1>Unsere Fahrer</h1>
          <div class="fa-zahlen fa-l-zahlen"><div><b>${alle.length}</b><span>Fahrer</span></div><div><b>${aktiv}</b><span>In einer Season gemeldet</span></div></div>
          <div class="fa-t-aktion"><a class="hbtn" href="/fahrerbereich">Im Fahrerbereich registrieren</a><span class="fa-l-satz">Selbst dabei sein? Startnummer sichern und mitfahren.</span><a class="liga-vorschau-link" id="fa-vorschau" href="/fahrerbereich?vorschau" hidden>So sieht dein Fahrerbereich aus →</a></div>
        </div></div>
      </section>
      <section class="sheet fa-t-sheet"><div class="wrap">
        ${d && d.ruhmeshalle ? '<nav class="fa-reiter" aria-label="Fahrer"><a href="/fahrer" aria-current="page">Alle Fahrer</a><a href="/hall-of-fame">Hall of Fame</a></nav>' : ""}
        <div class="fa-l-leiste">
          <input type="search" id="fa-l-suche" class="fa-l-suche" placeholder="Name, Startnummer oder Team" aria-label="Fahrer suchen" autocomplete="off">
          <div class="fa-l-sort" role="group" aria-label="Ansicht"><button type="button" data-ansicht="liste">Liste</button><button type="button" data-ansicht="kacheln">Kacheln</button></div>
          <div class="fa-l-sort" id="fa-l-sort" role="group" aria-label="Sortieren">${[["nummer", "Nummer"], ["name", "Name"], ["starts", "Starts"]].map(([k, t]) => `<button type="button" data-sort="${k}">${t}</button>`).join("")}</div>
          <span class="lbl" id="fa-l-anzahl"></span>
        </div>
        <div id="fa-l-liste"></div>
      </div></section>`;
    listeZeichnen();
    // Ohne Login: Link zur Vorschau des Fahrerbereichs zeigen. Wer schon ein Profil hat, bekommt statt „Registrieren“ den Weg zum eigenen Fahrerbereich.
    fetch("api/liga?r=fahrer", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((f) => {
      if (!(f && f.angemeldet)) { if ($("fa-vorschau")) $("fa-vorschau").hidden = false; return; }
      const p = f.fahrer && f.fahrer.profil;
      if (!p) return;
      const knopf = main.querySelector(".fa-t-aktion .hbtn"), satz = main.querySelector(".fa-t-aktion .fa-l-satz");
      if (knopf) knopf.textContent = "Zu meinem Fahrerbereich";
      if (satz) satz.textContent = `Du bist registriert${p.nummer ? ` mit #${p.nummer}` : ""}. Melde dich dort für Seasons und Rennen an.`;
    }).catch(() => {});
  }

  const id = new URLSearchParams(location.search).get("id");
  if (!id) {
    document.title = "Fahrer · Darkline Simracing Series";
    main.addEventListener("input", (e) => { if (e.target.id === "fa-l-suche") { suche = e.target.value; listeZeichnen(); } });
    main.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sort], [data-spalte], [data-ansicht]");
      if (!b) return;
      const { sort, spalte, ansicht: neu } = b.dataset;
      if (neu) {
        ansicht = neu;
        // Die Kacheln kennen nur Nummer, Name und Starts
        if (neu === "kacheln") { richtung = 1; if (!["nummer", "name", "starts"].includes(sortierung)) sortierung = "nummer"; }
        try { localStorage.setItem("dsrs-fahreransicht", neu); } catch (err) { /* Wahl gilt dann nur bis zum Neuladen */ }
      } else if (spalte) { richtung = spalte === sortierung ? -richtung : 1; sortierung = spalte; }
      else { richtung = 1; sortierung = sort; }
      listeZeichnen();
      // Der Spaltenkopf wird neu gezeichnet, der Tastaturfokus soll dort bleiben
      if (spalte) main.querySelector(`[data-spalte="${spalte}"]`).focus();
    });
    fetch("api/liga?r=fahrerliste", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d ? zeigeListe(d) : Promise.reject()))
      .catch(() => { main.innerHTML = '<section class="sheet"><div class="wrap"><div class="liga-leer"><h3>Gerade nicht erreichbar</h3><p>Die Fahrerübersicht konnte nicht geladen werden. Bitte versuche es gleich noch einmal.</p></div></div></section>'; });
    return;
  }

  fetch(`api/liga?r=profil&id=${encodeURIComponent(id)}`, { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (d ? zeige(d) : fehlt()))
    .catch(fehlt);
})();
