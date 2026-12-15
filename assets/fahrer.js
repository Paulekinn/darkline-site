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

  // Handy: eine kompakte Zeile je Rennen statt der breiten Tabelle
  function zeileHandy(r) {
    const ok = r.status === "OK";
    const tags = tagsVon(r);
    return `<li class="fa-erg${r.gestrichen ? " gestrichen" : ""}"><span class="liga-pos ${ok ? podium(r.platz) : ""}"><b>${ok ? r.platz : "–"}</b></span>
      <div class="fa-erg-text"><b>${esc(r.strecke || `Rennen ${r.nr}`)}</b><small>${esc(datum(r.start))} · <a class="fa-serie s-${esc(r.serieFarbe)}" href="/liga?serie=${encodeURIComponent(r.serie)}">${esc(r.serieName)}</a>${r.klasse ? ` · ${esc(r.klasse)}` : ""}</small></div>
      <div class="fa-erg-punkte liga-rennen${r.gestrichen ? " gestrichen" : ""}">${wertung(r)}${tags ? `<small>${tags}</small>` : ""}</div></li>`;
  }

  function zeileVerlauf(r) {
    const ok = r.status === "OK";
    const tags = (r.pole ? '<span class="liga-tag pp" title="Pole-Position" tabindex="0">PP</span>' : "") + (r.schnellsteRunde ? '<span class="liga-tag sr" title="Schnellste Runde" tabindex="0">SR</span>' : "") + (r.zeitstrafe ? `<span class="liga-tag minus">+${r.zeitstrafe}s</span>` : "") + (r.strafe ? `<span class="liga-tag minus">−${r.strafe}</span>` : "");
    return `<tr>
      <td><span class="liga-fahrer"><span class="liga-pos ${ok ? podium(r.platz) : ""}"><b>${ok ? r.platz : "–"}</b></span>${esc(r.strecke || `Rennen ${r.nr}`)}</span></td>
      <td>${esc(datum(r.start))}</td>
      <td><a class="fa-serie s-${esc(r.serieFarbe)}" href="/liga?serie=${encodeURIComponent(r.serie)}">${esc(r.serieName)}</a></td>
      <td>${esc(r.klasse)}</td>
      <td class="zahl liga-rennen${r.gestrichen ? " gestrichen" : ""}">${ok ? `<b>${r.event ? `P${r.platz}` : r.punkte}</b>` : `<b><span class="liga-tag aus">${esc(r.status)}</span></b>`}${tags ? `<small>${tags}</small>` : ""}</td>
    </tr>`;
  }

  const ohneRennen = '<section class="sheet"><div class="wrap"><div class="liga-leer"><h3>Noch keine Rennen</h3><p>Dieser Fahrer ist registriert, aber noch kein gewertetes Rennen gefahren. Ergebnisse und Fahrerkarte erscheinen hier nach dem ersten Start.</p><a class="hbtn" href="/fahrer">Alle Fahrer</a></div></div></section>';

  // Community-Rennen: eigener Block, getrennt von Liga-Bilanz und Fahrerkarte
  function communityBlock(c) {
    if (!c || !c.starts) return "";
    const datum = (s) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(s));
    const zahlen = [[c.starts, c.starts === 1 ? "Start" : "Starts"], [c.siege, c.siege === 1 ? "Sieg" : "Siege"], [c.podien, c.podien === 1 ? "Podium" : "Podien"]];
    const zeilen = c.rennen.map((r) => `<tr><td class="umbruch">${esc(r.titel)}${r.vorlaeufig ? ' <span class="liga-vorlaeufig">Vorläufig</span>' : ""}</td><td>${esc(datum(r.start))}</td><td class="umbruch">${esc(r.strecke)}</td><td class="umbruch">${esc(r.team || "–")}</td><td class="zahl">${r.dsq ? "DSQ" : r.platz ? `P${r.platz}` : "–"}</td></tr>`).join("");
    return `<section class="sheet fa-p-sheet"><div class="wrap">
      ${kopfzeile("Community-Rennen", zahlen.map(([w, t]) => `${w} ${t}`).join(" · "), "<p>Eigene Rennen unserer Fahrer. Sie zählen nicht für die Seasons und die Fahrerkarte.</p>")}
      <div class="liga-abschnitt-inhalt"><div class="liga-scroll k-ges" tabindex="0" role="region" aria-label="Community-Rennen"><table class="liga-tabelle">
        <thead><tr><th>Rennen</th><th>Datum</th><th>Strecke</th><th>Team</th><th class="zahl">Platz</th></tr></thead><tbody>${zeilen}</tbody>
      </table></div></div>
    </div></section>`;
  }

  // Abzeichen als Medaillen: Form je Gruppe, eigenes Symbol und eigene Farbe je Abzeichen.
  // Titel und Stufen (Champion, Vize, Stammgast) sind volle Medaillen in Gold, Silber oder Bronze.
  const FORM = {
    meilenstein: '<circle cx="32" cy="32" r="27"/>',
    fahrkoennen: '<path d="M32 4 56.2 18v28L32 60 7.8 46V18z"/>',
    saison: '<path d="M32 4 55 12v18c0 15.5-10 25.5-23 30C19 55.5 9 45.5 9 30V12z"/>',
    gemeinschaft: '<rect x="8" y="8" width="48" height="48" rx="15" transform="rotate(45 32 32)"/>',
  };
  const ICON = {
    "erster-start": '<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="7" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="17" r="1.6"/>',
    stammgast: '<path d="M4 17a8 8 0 0 1 16-4v4z"/><path d="M12 13h8"/><path d="M4 20h16"/>',
    "erste-punkte": '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    "erstes-podium": '<path d="M3 21v-7h6v7M9 21V9h6v12M15 21v-5h6v5M2 21h20"/>',
    "erster-sieg": '<path d="M5 21V4h14v9H5"/><path d="M5 8.5h14M9.7 4v9M14.3 4v9"/>',
    "volle-season": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4"/>',
    "saubere-weste": '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    "weisse-weste": '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
    "schnellste-runde": '<circle cx="12" cy="13" r="8"/><path d="M12 13l3-3M10 2h4M12 2v3"/>',
    aufholjagd: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    "start-ziel-sieg": '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    hattrick: '<path d="M6 19l6-5 6 5M6 13.5l6-5 6 5M6 8l6-5 6 5"/>',
    ankommer: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
    champion: '<path d="M3 19h18M4 16 3 7l5 4 4-7 4 7 5-4-1 9z"/>',
    vizemeister: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4m8-4h3a3 3 0 0 1-3 4M12 13v4m-4 4h8m-6-4h4"/>',
    rookie: '<path d="M12 21v-9"/><path d="M12 12c0-4 3-7 8-7 0 5-3 7-8 7zM12 14c0-3-2-5-6-5 0 4 2 5 6 5z"/>',
    fairplay: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
    teamplayer: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20a6 6 0 0 1 12 0m1-5a5 5 0 0 1 5 5"/>',
    veranstalter: '<path d="M3 10v4h4l8 5V5l-8 5z"/><path d="M18.5 9a4 4 0 0 1 0 6M7 14l1 6h3l-1-5"/>',
    gruendungsmitglied: '<path d="M3 21h18M4 18h16M12 3l9 5H3zM6 10v8M10 10v8M14 10v8M18 10v8"/>',
  };
  const FARBE = {
    "erster-start": "#4cc3ff", "erste-punkte": "#2fd6c3", "erstes-podium": "#c58bff", "erster-sieg": "#ffd966", "volle-season": "#7aa2ff",
    "saubere-weste": "#8ef0ff", "weisse-weste": "#eef3f1", "schnellste-runde": "#b388ff", aufholjagd: "#3fd277", "start-ziel-sieg": "#ffb020", hattrick: "#ff4a54", ankommer: "#2fd6c3",
    rookie: "#7ee081", fairplay: "#ff7ab6", teamplayer: "#62bdff", veranstalter: "#ff8a3d", gruendungsmitglied: "#e0b25e",
  };
  const METALL = { gold: ["#fff1b8", "#e2b23c"], silber: ["#ffffff", "#9aa6ad"], bronze: ["#ffd2a8", "#b4693a"] };
  const STUFE = { champion: "gold", vizemeister: "silber" };
  const STUFE_NAME = { bronze: "Bronze", silber: "Silber", gold: "Gold" };
  // Eine Medaille als SVG. metall: volle Medaille, sonst getönt mit farbigem Rand. gesperrt: grau.
  function medaille(x, gesperrt) {
    const metall = !gesperrt && METALL[x.stufe || STUFE[x.id]];
    const f = gesperrt ? "#6b757d" : FARBE[x.id] || "#62bdff";
    const g = `abz-${x.id}${gesperrt ? "-g" : ""}`;
    const form = FORM[x.gruppe] || FORM.meilenstein;
    const fuell = metall
      ? `<linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${metall[0]}"/><stop offset="1" stop-color="${metall[1]}"/></linearGradient>`
      : `<radialGradient id="${g}" cx=".35" cy=".25" r=".9"><stop offset="0" stop-color="${f}" stop-opacity=".42"/><stop offset="1" stop-color="${f}" stop-opacity=".08"/></radialGradient>`;
    const icon = metall ? "#1a1408" : gesperrt ? "#8a949b" : f;
    return `<svg class="fa-abz-medaille" viewBox="0 0 64 64" aria-hidden="true"><defs>${fuell}</defs>
      <g fill="url(#${g})" stroke="${metall ? metall[1] : f}" stroke-width="2.5">${form}</g>
      <g fill="none" stroke="${metall ? "rgba(255,255,255,.55)" : f}" stroke-opacity="${metall ? 1 : 0.35}" stroke-width="1" transform="translate(32 32) scale(.84) translate(-32 -32)">${form}</g>
      <g transform="translate(17.6 17.6) scale(1.2)" fill="none" stroke="${icon}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[x.id] || ""}</g></svg>`;
  }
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
    const gesamt = a.erhalten.length + a.offen.length;
    const offen = a.offen.length ? `<details class="fa-abz-offen"${a.erhalten.length ? "" : " open"}><summary>Noch offen (${a.offen.length})</summary><ul>${a.offen.map((x) => `<li title="${esc(x.text)}">${medaille(x, true)}<b>${esc(x.titel)}</b><span>${esc(x.text)}</span></li>`).join("")}</ul></details>` : "";
    return `<section class="sheet fa-p-sheet"><div class="wrap">
      ${kopfzeile("Abzeichen", `${a.erhalten.length} von ${gesamt}`, `<div class="fa-abz-fortschritt" role="img" aria-label="${a.erhalten.length} von ${gesamt} Abzeichen"><i style="width:${Math.round((a.erhalten.length / gesamt) * 100)}%"></i></div>`)}
      ${gruppen.length ? gruppen.map((g) => `<h3 class="fa-abz-titel lbl">${esc(g.name)}</h3><ul class="fa-abz-liste">${g.liste.map(kachel).join("")}</ul>`).join("") : '<p class="fa-l-satz">Noch kein Abzeichen. Das erste gibt es mit dem ersten Liga-Rennen.</p>'}
      ${offen}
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
            <div class="fa-identitaet">
              ${p.bild ? `<img class="fa-avatar" src="${esc(K.avatarVon(d.pid, p.bild))}" alt="" width="120" height="120">` : `<span class="fa-avatar fa-avatar-leer s-${esc((d.team && d.team.farbe) || "rot")}" aria-hidden="true">${esc(initialen(d.name))}</span>`}
              <div class="fa-name">${p.nummer ? `<span class="fa-nummer">#${esc(p.nummer)}</span>` : ""}<h1>${esc(d.name)}</h1></div>
            </div>
            ${meta ? `<div class="fa-meta">${meta}</div>` : ""}
            ${seasonChips(d.karten)}
            <div class="fa-zahlen">${zahlen.map(([w, t]) => `<div><b>${w}</b><span>${t}</span></div>`).join("")}</div>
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
          <thead><tr><th>Rennen</th><th>Datum</th><th>Serie</th><th>Klasse</th><th class="zahl">Punkte</th></tr></thead>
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
  const SORT = {
    nummer: (a, b) => (a.nummer || 1000) - (b.nummer || 1000) || a.name.localeCompare(b.name, "de"),
    name: (a, b) => a.name.localeCompare(b.name, "de"),
    starts: (a, b) => b.starts - a.starts || b.siege - a.siege || a.name.localeCompare(b.name, "de"),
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

  function listeZeichnen() {
    const q = suche.trim().toLowerCase();
    const treffer = alle.filter((f) => !q || f.name.toLowerCase().includes(q) || String(f.nummer || "") === q.replace(/^#/, "") || (f.team || "").toLowerCase().includes(q) || (f.ligaTeam ? `${f.ligaTeam.name} ${f.ligaTeam.kuerzel}`.toLowerCase().includes(q) : false)).sort(SORT[sortierung]);
    $("fa-l-liste").innerHTML = treffer.length ? treffer.map(fahrerKachel).join("") : '<li class="fa-l-leer">Kein Fahrer gefunden.</li>';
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
        <div class="fa-l-leiste">
          <input type="search" id="fa-l-suche" class="fa-l-suche" placeholder="Name, Startnummer oder Team" aria-label="Fahrer suchen" autocomplete="off">
          <div class="fa-l-sort" role="group" aria-label="Sortieren">${[["nummer", "Nummer"], ["name", "Name"], ["starts", "Starts"]].map(([k, t]) => `<button type="button" data-sort="${k}">${t}</button>`).join("")}</div>
          <span class="lbl" id="fa-l-anzahl"></span>
        </div>
        <ul class="fa-l-liste" id="fa-l-liste"></ul>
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
    main.addEventListener("click", (e) => { const b = e.target.closest("[data-sort]"); if (b) { sortierung = b.dataset.sort; listeZeichnen(); } });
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
