/* Teams der Liga: /teams (alle) und /teams?id=<kennung> (ein Team) */
(function () {
  "use strict";
  const K = window.LigaKarte;
  const F = window.LigaFlaggen;
  const $ = (id) => document.getElementById(id);
  const main = $("fa-main");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FARBEN = ["rot", "blau", "lila", "gruen", "gelb", "tuerkis"];
  const farbe = (f) => `s-${FARBEN.includes(f) ? f : "rot"}`;
  $("year").textContent = new Date().getFullYear();

  const leer = (titel, text) => `<section class="sheet fa-t-sheet"><div class="wrap"><div class="liga-leer"><h3>${esc(titel)}</h3><p>${esc(text)}</p><a class="hbtn" href="/teams">Alle Teams</a></div></div></section>`;
  const held = (bild, kicker, titel, inhalt, extra = "") => `<section class="fa-held fa-l-held ${extra}"><div class="fa-held-bild" style="background-image:url('${esc(bild)}')" aria-hidden="true"></div><div class="wrap"><div class="fa-held-text"><div class="lbl liga-kicker">${esc(kicker)}</div>${titel}${inhalt}</div></div></section>`;
  const logoUrl = (t) => `api/liga?r=bild&k=team-${encodeURIComponent(t.id)}&v=${encodeURIComponent(t.logo)}`;
  const logo = (t, klasse) => (t.logo ? `<img class="fa-t-logo ${klasse || ""}" src="${esc(logoUrl(t))}" alt="Logo ${esc(t.name)}" loading="lazy">` : "");
  const initialen = (n) => String(n).split(/\s+/).filter(Boolean).slice(0, 2).map((t) => t[0]).join("").toUpperCase();

  // Zahlenleiste wie im Fahrerprofil; Nullen leise, Siege in Gold
  const bilanz = (l) => `<dl class="fa-bilanz n${l.length}">${l.map(([w, t, kl]) => `<div class="${!w ? "null" : kl || ""}"><dt>${t}</dt><dd>${esc(w)}</dd></div>`).join("")}</dl>`;

  const avatar = (m) => (m.bild && m.pid ? `<img class="fa-t-ava" src="${esc(K.avatarVon(m.pid, m.bild))}" alt="" width="34" height="34" loading="lazy">` : `<span class="fa-t-ava fa-t-ava-leer" aria-hidden="true">${esc(initialen(m.name))}</span>`);

  function teamKachel(t) {
    const namen = t.mitglieder.slice(0, 6).map((m) => `<li>${avatar(m)}<span>${m.nummer ? `<b>#${esc(m.nummer)}</b> ` : ""}${esc(m.name)}</span></li>`).join("") + (t.mitglieder.length > 6 ? `<li class="fa-t-mehr">+${t.mitglieder.length - 6} weitere</li>` : "");
    const tr = t.teamrennen || [];
    const siege = tr.filter((r) => r.platz === 1).length;
    const zahlen = [`${t.mitglieder.length} Fahrer`, tr.length ? `${tr.length} Teamrennen` : "", siege ? `${siege} ${siege === 1 ? "Sieg" : "Siege"}` : ""].filter(Boolean).join(" · ");
    return `<li><a class="fa-t-kachel ${farbe(t.farbe)}" href="/teams?id=${encodeURIComponent(t.id)}">
      <div class="fa-t-kopf">${logo(t) || `<span class="fa-t-kz">${esc(t.kuerzel)}</span>`}<div><strong>${esc(t.name)}</strong><small class="lbl">${esc(zahlen)}</small></div></div>
      <ul class="fa-t-namen">${namen}</ul>
      <span class="fa-t-weiter lbl">Zum Team →</span>
    </a></li>`;
  }

  function zeigeAlle(teams) {
    const fahrer = teams.reduce((n, t) => n + t.mitglieder.length, 0);
    main.innerHTML = `${held(window.LigaKarte.banner(null), "Darkline Simracing Series", "<h1>Teams</h1>", `${bilanz([[teams.length, "Teams"], [fahrer, "Fahrer in Teams"]])}<div class="fa-t-aktion"><a class="hbtn" href="/fahrerbereich#team">Team gründen oder beitreten</a><span class="fa-l-satz">Im Fahrerbereich, mit deinem Discord-Login.</span></div>`, "fa-t-held")}
      <section class="sheet fa-t-sheet"><div class="wrap">
        ${teams.length ? `<ul class="fa-t-liste">${teams.map(teamKachel).join("")}</ul>` : '<div class="liga-leer"><h3>Noch keine Teams</h3><p>Das erste Team gründest du im Fahrerbereich.</p><a class="hbtn" href="/fahrerbereich">Zum Fahrerbereich</a></div>'}
      </div></section>`;
  }

  function mitgliedKachel(m) {
    const bild = m.bild ? `<img class="fa-l-bild" src="${esc(K.avatarVon(m.pid, m.bild))}" alt="" width="64" height="64" loading="lazy">` : `<span class="fa-l-bild fa-l-ohne" aria-hidden="true">${esc(initialen(m.name))}</span>`;
    const bilanz = m.starts ? `${m.starts} ${m.starts === 1 ? "Start" : "Starts"}${m.siege ? ` · ${m.siege} ${m.siege === 1 ? "Sieg" : "Siege"}` : ""}${m.podien ? ` · ${m.podien} ${m.podien === 1 ? "Podium" : "Podien"}` : ""}` : "Noch kein Rennen";
    const inhalt = `${bild}<div class="fa-l-text"><strong>${m.nummer ? `<em>#${esc(m.nummer)}</em> ` : ""}${esc(m.name)}</strong>${m.land ? `<small class="fa-land">${K.flagge(m.land)}<span>${esc(F.name(m.land))}</span></small>` : ""}${m.chef ? '<span class="fa-t-chef">Teamchef</span>' : ""}<small class="fa-l-bilanz">${esc(bilanz)}</small></div>`;
    return `<li>${m.pid ? `<a class="fa-l-kachel" href="/fahrer?id=${encodeURIComponent(m.pid)}">${inhalt}</a>` : `<div class="fa-l-kachel">${inhalt}</div>`}</li>`;
  }

  // Teamwertung: nur Rennen, die als Team gefahren wurden (Community-Teamrennen mit geteiltem Auto)
  function teamrennenBlock(t) {
    const l = t.teamrennen || [];
    const hinweis = '<p class="fa-t-hinweis">Für das Team zählen nur Rennen, die ihr gemeinsam in einem Auto fahrt. Die Zahlen auf den Fahrerkacheln sind ihre Einzelrennen.</p>';
    if (!l.length) return `<div class="doc-head fa-t-kopfzeile" style="margin-top:28px"><h2 class="wide">Teamrennen</h2></div>
      <div class="fa-t-leer"><b>Noch keine Teamrennen</b><span>Als Team zählen Community-Rennen, die ihr gemeinsam in einem Auto fahrt. Die Zahlen auf den Fahrerkacheln sind die Einzelrennen.</span></div>`;
    const datum = (s) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(s));
    // Wie die Ligatabellen: Podium leicht golden hinterlegt, Platz in der hellen Spalte in Gold, Silber, Bronze
    const platz = (r) => (r.dsq ? '<b class="liga-aus">DSQ</b>' : r.platz ? `<b class="${r.platz <= 3 ? `p${r.platz}` : ""}">P${r.platz}</b>` : '<span class="liga-leerzelle">·</span>');
    const zeilen = l.map((r) => `<tr${!r.dsq && r.platz && r.platz <= 3 ? ' class="liga-top"' : ""}><td class="umbruch">${esc(r.titel)}${r.vorlaeufig ? ' <span class="liga-vorlaeufig">Vorläufig</span>' : ""}</td><td class="liga-neben">${esc(datum(r.start))}</td><td class="umbruch">${esc(r.fahrer.join(", "))}</td><td class="zahl liga-punkte">${platz(r)}</td></tr>`).join("");
    return `<div class="doc-head fa-t-kopfzeile" style="margin-top:28px"><h2 class="wide">Teamrennen</h2><div class="doc-meta lbl">${l.length} ${l.length === 1 ? "Rennen" : "Rennen"}</div></div>
      <div class="liga-scroll k-ges" tabindex="0" role="region" aria-label="Teamrennen von ${esc(t.name)}"><table class="liga-tabelle"><thead><tr><th>Rennen</th><th>Datum</th><th>Fahrer</th><th class="zahl liga-punkte">Platz</th></tr></thead><tbody>${zeilen}</tbody></table></div>${hinweis}`;
  }

  function zeigeTeam(t) {
    document.title = `${t.name} · Darkline Simracing Series`;
    const tr = t.teamrennen || [];
    const siege = tr.filter((r) => r.platz === 1).length;
    const gegruendet = t.erstellt ? new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", month: "short", year: "numeric" }).format(new Date(t.erstellt)) : "";
    const podien = tr.filter((r) => !r.dsq && r.platz && r.platz <= 3).length;
    const zahlen = [[t.mitglieder.length, "Fahrer"], ...(tr.length ? [[tr.length, "Teamrennen"], [siege, siege === 1 ? "Sieg" : "Siege", "sieg"], [podien, podien === 1 ? "Podium" : "Podien"]] : [])];
    // Wie im Fahrerprofil: Kürzel über dem Namen, Teamchef und Gründung darunter, Zahlen in einer Leiste
    const chef = t.mitglieder.find((m) => m.chef);
    const meta = [chef ? `<span>Teamchef ${chef.pid ? `<a class="fa-team-link" href="/fahrer?id=${encodeURIComponent(chef.pid)}">${esc(chef.name)}</a>` : esc(chef.name)}</span>` : "", gegruendet ? `<span>Gegründet ${esc(gegruendet)}</span>` : ""].filter(Boolean).join('<span aria-hidden="true">·</span>');
    const ident = `<div class="fa-identitaet fa-ident-profil ${farbe(t.farbe)}">${t.logo ? logo(t, "fa-t-logo-gross") : `<span class="fa-avatar fa-avatar-leer" aria-hidden="true">${esc(t.kuerzel)}</span>`}
      <div class="fa-ident-text"><div class="fa-ident-oben"><span class="fa-t-marke">${esc(t.kuerzel)}</span></div><h1>${esc(t.name)}</h1>${meta ? `<div class="fa-meta">${meta}</div>` : ""}</div></div>`;
    main.innerHTML = `${held(window.LigaKarte.banner(null), "Team", ident, `${bilanz(zahlen)}<div class="fa-t-aktion" id="fa-t-beitritt"><a class="hbtn" href="/fahrerbereich#team">Beitritt anfragen</a><span class="fa-l-satz">Im Fahrerbereich, mit deinem Discord-Login. Der Teamchef entscheidet.</span></div>`, `fa-t-held fa-t-detail ${farbe(t.farbe)}`)}
      <section class="sheet fa-t-sheet"><div class="wrap">
        <div class="doc-head fa-t-kopfzeile"><h2 class="wide">Fahrer</h2><div class="doc-meta lbl">${t.mitglieder.length} im Team</div></div>
        <ul class="fa-t-mitglieder ${farbe(t.farbe)}">${t.mitglieder.map(mitgliedKachel).join("")}</ul>
        ${teamrennenBlock(t)}
        <p class="fa-l-satz" style="margin-top:18px"><a href="/teams">← Alle Teams</a></p>
      </div></section>`;
    // Wer schon in einem Team ist, braucht keinen Beitrittsknopf: im eigenen Team ein Link zum Fahrerbereich, sonst nichts
    fetch("api/liga?r=fahrer", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      const box = $("fa-t-beitritt");
      if (!box || !d || !d.angemeldet || !d.team) return;
      if (d.team.id === t.id) box.innerHTML = '<a class="hbtn ghost" href="/fahrerbereich#team">Dein Team verwalten</a><span class="fa-l-satz">Du bist in diesem Team.</span>';
      else box.remove();
    }).catch(() => {});
  }

  const id = new URLSearchParams(location.search).get("id");
  fetch("api/liga?r=teams", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((d) => {
      const teams = d.teams || [];
      if (!id) return zeigeAlle(teams);
      const t = teams.find((x) => x.id === id);
      return t ? zeigeTeam(t) : (main.innerHTML = leer("Team nicht gefunden", "Dieses Team gibt es nicht oder nicht mehr."));
    })
    .catch(() => { main.innerHTML = leer("Gerade nicht erreichbar", "Die Teams konnten nicht geladen werden. Bitte versuche es gleich noch einmal."); });
})();
