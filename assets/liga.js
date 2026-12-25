/* Darkline Liga: ohne Parameter die Übersicht aller Serien, mit ?serie=<kennung> Tabellen, Rennen und Regeln einer Serie.
   Die Daten pflegt die Rennleitung unter /liga-admin, geliefert werden sie von api/liga?r=oeffentlich. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const zahl = (n) => Number(n).toLocaleString("de-DE");
  const bereich = (k) => (k.max == null ? `ab ${zahl(k.min)}` : k.min === 0 ? `bis ${zahl(k.max)}` : `${zahl(k.min)} bis ${zahl(k.max)}`);
  // Farbe nach Lage der Klasse: oberste rot, unterste grün, dazwischen gelb
  // Klassenfarbe: von der Rennleitung gewählt, sonst automatisch nach Position (gemeinsame Regel in liga-karte.js)
  const farbe = (k) => window.LigaKarte.klassenFarbe(k);
  // iRacing liefert die Startzeit in UTC, angezeigt wird der Tag in deutscher Zeit.
  const datum = (s) => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" }); };
  const podium = (p) => (p >= 1 && p <= 3 ? `p${p}` : "");

  $("year").textContent = new Date().getFullYear();

  // metaHtml: fertiges HTML statt der Kurzinfo als Text (z. B. ein farbiger Status-Chip)
  const abschnitt = (titel, meta, text, inhalt, id, metaHtml) => `<section class="sheet"${id ? ` id="${id}"` : ""}><div class="wrap">
    <div class="doc-head"><h2 class="wide">${esc(titel)}</h2><div class="doc-meta lbl">${metaHtml || esc(meta)}</div>${text ? `<p>${esc(text)}</p>` : ""}</div>
    <div class="liga-abschnitt-inhalt">${inhalt}</div>
  </div></section>`;
  const einfuegen = (html) => $("liga-main").insertAdjacentHTML("beforeend", html);

  /* ---------- Kopf: Zahlen und Saisonfortschritt als Schaltblitze ---------- */
  function kopf(d, gruppen, s) {
    const fahrer = gruppen.reduce((t, k) => t + k.fahrer.length, 0);
    const gefahren = d.rennen.length;
    const lichter = Array.from({ length: d.rennenGesamt }, (_, i) => {
      const anteil = d.rennenGesamt > 1 ? i / (d.rennenGesamt - 1) : 1;
      const r = d.rennen[i];
      return `<i class="${i < gefahren ? "on" : ""} ${anteil < 0.5 ? "g" : anteil < 0.8 ? "y" : "r"}" title="${esc(r ? `R${r.nr} · ${r.strecke}` : `Rennen ${i + 1}`)}"></i>`;
    }).join("");
    $("liga-saison").textContent = [s.saison, s.beschreibung].filter(Boolean).join(" · ");
    if (s.typ === "event") {
      $("liga-fortschritt").innerHTML = `<div class="liga-fakten"><div><b>${fahrer}</b><span>Fahrer</span></div><div><b>${gruppen.length}</b><span>Wertungen</span></div></div>`;
      return;
    }
    $("liga-fortschritt").innerHTML = `<div class="liga-fakten">
        <div><b>${gefahren}/${d.rennenGesamt}</b><span>Rennen</span></div>
        <div><b>${fahrer}</b><span>Fahrer</span></div>
        <div><b>${gruppen.length}</b><span>Wertungen</span></div>
      </div>
      <div class="liga-band" role="img" aria-label="Saisonfortschritt: ${gefahren} von ${d.rennenGesamt} Rennen gefahren">
        <div class="liga-band-titel"><span>Saisonfortschritt</span><span>Noch ${Math.max(0, d.rennenGesamt - gefahren)} Rennen</span></div>
        <div class="liga-lichter">${lichter}</div>
      </div>`;
  }

  const pkt = window.LigaKarte.punkteText;

  /* ---------- Titelkampf: die Spitze jeder Wertung und was jeder noch braucht ---------- */
  function karte(k, d) {
    const erster = k.fahrer[0];
    const zweiter = k.fahrer[1];
    const rest = k.fahrer.slice(1, 4);
    const titelLaeuft = d.rennenGesamt > 1 && d.restRennen > 0 && !!erster.titel;
    const ende = titelLaeuft ? Math.max(1, ...k.fahrer.slice(0, 4).map((f) => f.titel.maxEnde)) : 1;
    const anteil = (w) => Math.max(0, Math.min(100, Math.round((w / ende) * 100)));
    // Voller Balken: heutige Punkte. Heller Balken: was bis zum Saisonende noch möglich ist.
    const balken = (f) => (titelLaeuft ? `<span class="liga-tk-balken"><u style="width:${anteil(f.titel.maxEnde)}%"></u><i style="width:${anteil(f.punkte)}%"></i></span>` : "");
    // Früh in der Saison ist fast jeder noch im Rennen, dann sagt der Rückstand mehr.
    const titelText = (f) => (f !== erster && f.titel.text === "Noch im Titelrennen" ? `${pkt(erster.punkte - f.punkte)} Punkte Rückstand` : f.titel.text);
    const status = (f) => (d.rennenGesamt > 1 && f.titel && f.titel.text ? `<span class="liga-tk-status ${esc(f.titel.status)}">${esc(titelText(f))}</span>` : "");
    const abstand = zweiter ? `${pkt(erster.punkte - zweiter.punkte)} vor Platz 2` : "Allein in der Klasse";
    const zeilen = rest.map((f) => `<li><span class="liga-tk-zeile"><span><em>P${f.pos}</em>${esc(f.name)}</span><span>${pkt(f.punkte)}</span></span>${balken(f)}${status(f)}</li>`).join("");
    const weitere = titelLaeuft ? k.fahrer.slice(4).filter((f) => f.titel.status !== "raus").length : 0;
    return `<button type="button" class="liga-karte ${farbe(k)}" data-k="${esc(k.id)}" aria-label="Tabelle ${esc(k.name)} öffnen">
      <span class="liga-karte-kopf"><span class="liga-karte-klasse">${esc(k.name)}</span></span>
      <span class="liga-karte-erster"><span class="liga-karte-name">${esc(erster.name)}<small>${esc(abstand)} · ${erster.siege} ${erster.siege === 1 ? "Sieg" : "Siege"}</small>${status(erster)}</span><span class="liga-karte-punkte">${pkt(erster.punkte)}</span></span>
      ${titelLaeuft ? `<span class="liga-tk-erster">${balken(erster)}</span>` : ""}
      ${zeilen ? `<ul class="liga-karte-rest">${zeilen}</ul>` : ""}
      ${weitere ? `<span class="liga-tk-weitere">+${weitere} weitere noch im Titelrennen</span>` : ""}
    </button>`;
  }

  /* ---------- Rennbericht: entsteht automatisch beim Import ---------- */
  function rundenzeit(z) {
    const ms = Math.round(z / 10);
    const min = Math.floor(ms / 60000);
    return `${min}:${((ms - min * 60000) / 1000).toFixed(3).padStart(6, "0")}`;
  }
  const kachel = (art, titel, name, wert) => `<div class="liga-kachel ${art}"><span>${esc(titel)}</span><b>${esc(name)}</b><small>${esc(wert)}</small></div>`;

  const VORLAEUFIG = '<span class="liga-vorlaeufig">Vorläufig</span>';
  const vorlaeufigHinweis = (text) => `<p class="liga-vorlaeufig-hinweis"><b>Vorläufig</b>${esc(text)}</p>`;

  function berichtHtml(r, s) {
    const mehrere = r.bericht.length > 1;
    return r.bericht.map((b) => {
      const [sieger, ...verfolger] = b.podium;
      const kopfzeile = [`R${r.nr}`, datum(r.start), `${b.starter} Starter`].filter(Boolean).join(" · ");
      const kacheln = [
        b.aufholer ? kachel("auf", "Größter Aufholer", b.aufholer.name, `+${b.aufholer.plaetze} ${b.aufholer.plaetze === 1 ? "Platz" : "Plätze"}`) : "",
        b.schnellste ? kachel("runde", "Schnellste Runde", b.schnellste.name, rundenzeit(b.schnellste.zeit)) : "",
        b.sauberster ? kachel("sauber", "Sauberster Fahrer", b.sauberster.name, `${b.sauberster.incidents}x Incidents`) : "",
      ].join("");
      return `<article class="liga-bericht ${farbeSerie(s)}">
        <div class="liga-bericht-bild" style="background-image:url('${esc(kartenBild(s))}')" aria-hidden="true"></div>
        <div class="liga-bericht-haupt">
          <div class="liga-bericht-zeile">${mehrere ? `<span class="liga-bericht-klasse">${esc(b.fahrzeugklasse)}</span>` : ""}<span class="lbl">${esc(kopfzeile)}</span>${r.vorlaeufig ? VORLAEUFIG : ""}</div>
          <h3>${esc(sieger)} <small>gewinnt ${r.strecke ? `in ${esc(r.strecke)}` : "das Rennen"}</small></h3>
          ${verfolger.length ? `<ol class="liga-bericht-podium" start="2">${verfolger.map((n, i) => `<li class="p${i + 2}"><b>P${i + 2}</b>${esc(n)}</li>`).join("")}</ol>` : ""}
        </div>
        <div class="liga-kacheln">${kacheln}</div>
      </article>`;
    }).join("");
  }

  /* ---------- Fahrerkarten ---------- */
  const { WERTE, rang } = window.LigaKarte;
  const fahrerkarte = (k, f, s, d, hilfe) => window.LigaKarte.inhalt({ hilfe, name: f.name, serie: s.id, serieName: s.name, bildVersion: s.bildVersion, klasse: k.name, pos: f.pos, punkte: f.punkte, rennenGesamt: d.rennenGesamt, rennen: f.rennen, karte: f.karte, pid: f.pid, profil: f.pid ? fahrerProfile[f.pid] : null });

  function fahrerkartenAbschnitt(gruppen, s, d) {
    const alle = gruppen.flatMap((k) => k.fahrer.filter((f) => f.karte).map((f) => ({ k, f })));
    const gezeigt = [...alle].sort((a, b) => (b.f.karte.rating ?? -1) - (a.f.karte.rating ?? -1) || b.f.punkte - a.f.punkte).slice(0, 4);
    if (!gezeigt.length || d.rennenGesamt < 3) return "";
    const karten = gezeigt.map(({ k, f }) => {
      const klasse = `liga-fk ${farbe(k)} ${rang(f.karte.rating)}`;
      return f.pid
        ? `<a class="${klasse}" href="/fahrer?id=${encodeURIComponent(f.pid)}" aria-label="Fahrerprofil von ${esc(f.name)} öffnen">${fahrerkarte(k, f, s, d)}</a>`
        : `<button type="button" class="${klasse}" data-karte-k="${esc(k.id)}" data-karte-f="${f.pos}" data-karte-n="${esc(f.name)}" aria-label="Fahrerkarte von ${esc(f.name)} öffnen">${fahrerkarte(k, f, s, d)}</button>`;
    }).join("");
    return abschnitt("Fahrerkarten", `Top ${gezeigt.length} von ${alle.length}`, "Nach jedem Rennen automatisch neu berechnet. Ein Klick auf einen Namen in der Tabelle öffnet das Profil jedes Fahrers.", `<div class="liga-fk-raster">${karten}</div><p class="liga-legende"><a href="/regelwerk?teil=karte">Was bedeuten Rating, Werte und Abzeichen? →</a></p>`);
  }

  /* ---------- Fahrerkarte als Bild zum Posten in Discord und sozialen Medien ---------- */
  const cssFarbe = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const ladeBild = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  const RANG_FARBE = { "r-gold": "--liga-gold", "r-silber": "--liga-silber", "r-bronze": "--liga-bronze", "r-offen": "--muted" };
  const KLASSEN_FARBE = { "k-pro": "--liga-rot", "k-mid": "--liga-gelb", "k-am": "--liga-gruen" };

  // Zeichnet die Karte in fester Größe, unabhängig vom Bildschirm des Fahrers.
  async function kartenLeinwand(k, f, s, d) {
    const B = 1000;
    const H = 1240;
    const R = 60;
    const c = f.karte;
    await Promise.all(["900 80px Archivo", "800 40px Archivo", "600 30px Archivo", "500 30px Archivo"].map((x) => document.fonts.load(x, "Darkline 0123456789")));
    const profil = (f.pid && fahrerProfile[f.pid]) || {};
    const flaggenQuelle = window.LigaFlaggen.quelle(profil.land);
    const [motiv, logo, avatar, flaggenBild] = await Promise.all([ladeBild(kartenBild(s)), ladeBild("img/brand/dsrs-logo.png"), profil.bild ? ladeBild(window.LigaKarte.avatarVon(f.pid, profil.bild)) : null, flaggenQuelle ? ladeBild(flaggenQuelle) : null]);
    const leinwand = document.createElement("canvas");
    leinwand.width = B;
    leinwand.height = H;
    const x = leinwand.getContext("2d");
    const rangFarbe = cssFarbe(RANG_FARBE[rang(c.rating)]);
    const schrift = (gew, groesse, fam) => { x.font = `${gew} ${groesse}px ${fam === "mono" ? "'IBM Plex Mono'" : "Archivo"}`; };

    // Runde Karte wie auf der Website: Motiv oben, Schimmer in der Rangfarbe, feiner Rahmen und Lichtkante
    const rund = (a, b, w, h, r) => { x.beginPath(); if (x.roundRect) x.roundRect(a, b, w, h, r); else x.rect(a, b, w, h); };
    // Farbe mit Deckkraft; Hex und rgb() werden umgerechnet, weil nicht jeder Browser color-mix auf der Leinwand kennt
    const alpha = (farbeWert, wert) => {
      const f = String(farbeWert).trim();
      let rgb = null;
      const hex = f.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (hex) { const h = hex[1].length === 3 ? [...hex[1]].map((z) => z + z).join("") : hex[1]; rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
      const fkt = f.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
      if (fkt) rgb = fkt.slice(1, 4).map(Number);
      return rgb ? `rgba(${rgb.join(",")},${wert})` : f;
    };
    const papier = cssFarbe("--paper");
    rund(0, 0, B, H, 56);
    x.clip();
    x.fillStyle = papier;
    x.fillRect(0, 0, B, H);

    if (motiv) {
      const bildH = 520;
      const faktor = Math.max(B / motiv.width, bildH / motiv.height);
      x.globalAlpha = 0.3;
      x.drawImage(motiv, (B - motiv.width * faktor) / 2, (bildH - motiv.height * faktor) / 2, motiv.width * faktor, motiv.height * faktor);
      x.globalAlpha = 1;
      const blende = x.createLinearGradient(0, 120, 0, bildH);
      blende.addColorStop(0, "rgba(17,20,22,0)");
      blende.addColorStop(1, papier);
      x.fillStyle = blende;
      x.fillRect(0, 0, B, bildH);
      // Das Motiv kann höher sein als sein Bereich, darunter bleibt die Karte einfarbig.
      x.fillStyle = papier;
      x.fillRect(0, bildH, B, H - bildH);
    }
    // Schimmer oben rechts in der Rangfarbe
    const schimmer = x.createRadialGradient(B, 0, 0, B, 0, B * 0.95);
    schimmer.addColorStop(0, rangFarbe);
    schimmer.addColorStop(1, "rgba(0,0,0,0)");
    x.globalAlpha = 0.24;
    x.fillStyle = schimmer;
    x.fillRect(0, 0, B, H);
    x.globalAlpha = 1;
    // Rahmen und Lichtkante
    x.strokeStyle = alpha(rangFarbe, 0.45);
    x.lineWidth = 3;
    rund(1.5, 1.5, B - 3, H - 3, 55);
    x.stroke();
    x.fillStyle = alpha(rangFarbe, 0.85);
    x.fillRect(0, 0, B, 6);
    const trenner = (y) => { x.fillStyle = "rgba(255,255,255,.08)"; x.fillRect(R, y, B - 2 * R, 2); };

    // Rating mit leichtem Leuchten, darunter die Beschriftung
    x.textBaseline = "alphabetic";
    x.save();
    x.shadowColor = alpha(rangFarbe, 0.45);
    x.shadowBlur = 60;
    x.fillStyle = rangFarbe;
    schrift(900, 190);
    x.fillText(c.rating === null ? "–" : String(c.rating), R, 220);
    x.restore();
    x.fillStyle = "#aab3b0";
    schrift(500, 32);
    x.fillText(c.rating === null ? (d.rennenGesamt < 3 ? "Einzelwertung" : "Noch in Wertung") : "Darkline Rating", R, 272);

    // Klasse als runde Plakette oben rechts
    const klassenText = k.name.toUpperCase();
    schrift(800, 32);
    const textB = x.measureText(klassenText).width;
    const klassenFarbe = (k.farbe && window.LigaKarte.klassenFarbwert(k.farbe)) || cssFarbe(KLASSEN_FARBE[farbe(k)] || "--ink");
    x.fillStyle = klassenFarbe;
    rund(B - R - textB - 48, 64, textB + 48, 60, 30);
    x.fill();
    x.fillStyle = "#08090a";
    x.fillText(klassenText, B - R - textB - 24, 105);

    trenner(318);

    // Name: wird kleiner, bis er in die Zeile passt; Nummer in der Rangfarbe
    const nummer = profil.nummer ? `#${profil.nummer} ` : "";
    const name = f.name.toUpperCase();
    const avatarBreite = avatar ? 160 : 0;
    let groesse = 76;
    do { schrift(900, groesse); groesse -= 2; } while (x.measureText(nummer + name).width > B - 2 * R - avatarBreite && groesse > 30);
    x.fillStyle = rangFarbe;
    x.fillText(nummer, R, 418);
    x.fillStyle = cssFarbe("--ink");
    x.fillText(name, R + x.measureText(nummer).width, 418);
    if (avatar) {
      const seite = Math.min(avatar.width, avatar.height);
      x.save();
      rund(B - R - 130, 345, 130, 130, 26);
      x.clip();
      x.drawImage(avatar, (avatar.width - seite) / 2, (avatar.height - seite) / 2, seite, seite, B - R - 130, 345, 130, 130);
      x.restore();
    }
    let textX = R;
    if (flaggenBild) { x.drawImage(flaggenBild, R, 444, 40, 30); textX += 54; }
    x.fillStyle = "#9aa3a0";
    schrift(500, 30);
    x.fillText(`${s.name} · P${f.pos} · ${pkt(f.punkte)} Punkte`, textX, 469);

    trenner(512);

    // Vier Werte mit runden Balken
    const FARBEN_WERTE = { speed: "--liga-rot", sauberkeit: "--liga-gruen", racecraft: "--liga-gelb", konstanz: "--liga-blau" };
    WERTE.forEach(([label, feld], i) => {
      const y = 556 + i * 64;
      const wert = c[feld];
      x.fillStyle = "#aab3b0";
      schrift(500, 32);
      x.textAlign = "left";
      x.fillText(label, R, y + 20);
      x.fillStyle = "rgba(255,255,255,.07)";
      rund(300, y, 560, 20, 10);
      x.fill();
      if (wert !== null && wert > 0) {
        const wf = cssFarbe(FARBEN_WERTE[feld]);
        const verlauf = x.createLinearGradient(300, 0, 300 + 560 * (wert / 100), 0);
        verlauf.addColorStop(0, alpha(wf, 0.7));
        verlauf.addColorStop(1, wf);
        x.save();
        x.shadowColor = alpha(wf, 0.5);
        x.shadowBlur = 18;
        x.fillStyle = verlauf;
        rund(300, y, Math.max(20, 560 * (wert / 100)), 20, 10);
        x.fill();
        x.restore();
      }
      x.fillStyle = cssFarbe("--ink");
      schrift(800, 36);
      x.textAlign = "right";
      x.fillText(wert === null ? "–" : String(wert), B - R, y + 22);
    });
    x.textAlign = "left";

    trenner(818);

    // Letzte Rennen: Beschriftung links, runde Plätze rechtsbündig
    x.fillStyle = "#aab3b0";
    schrift(500, 32);
    x.fillText("Letzte Rennen", R, 884);
    const form = f.rennen.slice(-6);
    form.forEach((r, i) => {
      const a = B - R - (form.length - i) * 78 + 8;
      const y = 840;
      const text = !r ? "–" : r.status !== "OK" ? r.status : String(r.platz);
      const farbeKasten = !r ? "rgba(255,255,255,0)" : r.status !== "OK" ? "#4b2428" : r.platz === 1 ? cssFarbe("--liga-gold") : r.platz === 2 ? cssFarbe("--liga-silber") : r.platz === 3 ? cssFarbe("--liga-bronze") : "rgba(255,255,255,.08)";
      x.fillStyle = farbeKasten;
      rund(a, y, 70, 64, 16);
      x.fill();
      if (!r) { x.strokeStyle = "rgba(255,255,255,.12)"; x.lineWidth = 2; rund(a + 1, y + 1, 68, 62, 15); x.stroke(); }
      x.fillStyle = r && r.status === "OK" && r.platz <= 3 ? "#12100a" : !r ? "#7d8784" : "#e8ecea";
      schrift(800, r && r.status !== "OK" ? 22 : 30);
      x.textAlign = "center";
      x.fillText(text, a + 35, y + 43);
      x.textAlign = "left";
    });

    // Abzeichen als weiche Plaketten, bei Bedarf in mehreren Zeilen
    const FARBEN_ABZEICHEN = { sauber: "--liga-gruen", ziel: "--liga-gruen", comeback: "--liga-blau" };
    let a = R;
    let y = 950;
    schrift(600, 28);
    c.abzeichen.forEach((z) => {
      const breite = x.measureText(z.text).width + 44;
      if (a + breite > B - R) { a = R; y += 64; }
      const af = cssFarbe(FARBEN_ABZEICHEN[z.art] || "--liga-gold");
      x.fillStyle = alpha(af, 0.14);
      rund(a, y, breite, 52, 26);
      x.fill();
      x.strokeStyle = alpha(af, 0.45);
      x.lineWidth = 2;
      rund(a + 1, y + 1, breite - 2, 50, 25);
      x.stroke();
      x.fillStyle = af;
      x.fillText(z.text, a + 22, y + 36);
      a += breite + 12;
    });

    if (logo) x.drawImage(logo, R, H - 145, 356, 89);
    x.fillStyle = "#7d8784";
    schrift(500, 28);
    x.textAlign = "right";
    x.fillText("darklineperformance.de/liga", B - R, H - 76);
    return leinwand;
  }
  const alsPng = (leinwand) => new Promise((ok) => leinwand.toBlob(ok, "image/png"));

  // Größere Ansicht einer Karte mit Bild und Link zum Teilen
  function fahrerDialog(gruppen, s, d) {
    document.body.insertAdjacentHTML("beforeend", '<dialog id="liga-fk-dialog" class="liga-fk-dialog" aria-label="Fahrerkarte"></dialog>');
    const dialog = $("liga-fk-dialog");
    const anker = (k, f) => `#fahrer/${encodeURIComponent(k.id)}/${encodeURIComponent(f.name)}`;
    const ohneAnker = () => history.replaceState(null, "", location.pathname + location.search);
    let geoeffnet = null;
    let eigenerEintrag = false; // Karte per Klick geöffnet: eigener Verlaufseintrag, „Zurück“ schließt sie
    let perZurueck = false;
    const oeffne = (k, f, ausLink) => {
      geoeffnet = { k, f };
      const c = f.karte;
      const inc = f.incidentsProRunde === null ? "–" : f.incidentsProRunde.toLocaleString("de-DE", { minimumFractionDigits: 2 });
      dialog.innerHTML = `<div class="liga-fk ${farbe(k)} ${rang(c.rating)} gross">${fahrerkarte(k, f, s, d, true)}</div>
        <dl class="liga-fk-zahlen">
          <div><dt>Rennen</dt><dd>${c.rennen}</dd></div><div><dt>Siege</dt><dd>${f.siege}</dd></div><div><dt>Podien</dt><dd>${c.podien}</dd></div>
          <div><dt>Ausfälle</dt><dd>${c.ausfaelle}</dd></div><div><dt>Inc/Runde</dt><dd>${inc}</dd></div>${d.reglement ? "" : `<div><dt>Strafpunkte</dt><dd>${f.strafpunkte}</dd></div>`}
        </dl>
        ${c.rating === null && d.rennenGesamt >= 3 ? '<p class="liga-fk-hinweis">Das Gesamtrating erscheint nach drei gefahrenen Rennen.</p>' : ""}
        <div class="liga-serie-aktion"><button type="button" class="liga-mini" data-fk-bild>Bild kopieren</button><button type="button" class="liga-mini zweit" data-fk-speichern>Bild speichern</button><button type="button" class="liga-mini zweit" data-fk-link>Link kopieren</button>${f.pid ? `<a class="liga-mini zweit" href="/fahrer?id=${encodeURIComponent(f.pid)}">Zum Profil</a>` : ""}<button type="button" class="liga-mini zweit" data-fk-zu>Schließen</button></div>
        <p class="liga-fk-hinweis">Das Bild kannst du in Discord mit Strg+V einfügen. Der Link zeigt dort eine Vorschau mit Rating und Werten.</p>`;
      // Voller Pfad, weil die Seite ein base-Element hat und ein reiner #-Link sonst auf die Startseite zeigen würde
      const url = location.pathname + location.search + anker(k, f);
      if (ausLink || dialog.open) history.replaceState(history.state, "", url);
      else { history.pushState({ fk: true }, "", url); eigenerEintrag = true; }
      if (!dialog.open) dialog.showModal();
    };
    document.addEventListener("click", async (e) => {
      const knopf = e.target.closest("[data-karte-k]");
      if (knopf) {
        const k = gruppen.find((x) => x.id === knopf.dataset.karteK);
        // Bei Gleichstand teilen sich Fahrer einen Platz, dann entscheidet der Name.
        const f = k && k.fahrer.find((x) => String(x.pos) === knopf.dataset.karteF && x.name === knopf.dataset.karteN);
        if (f && f.karte) oeffne(k, f);
        return;
      }
      const kopieren = e.target.closest("[data-fk-link]");
      if (kopieren && geoeffnet) {
        const link = `${location.origin}/karte?serie=${encodeURIComponent(s.id)}&k=${encodeURIComponent(geoeffnet.k.id)}&f=${encodeURIComponent(geoeffnet.f.name)}`;
        try { await navigator.clipboard.writeText(link); kopieren.textContent = "Link kopiert"; } catch (err) { window.prompt("Link zur Fahrerkarte:", link); }
        return;
      }
      const bild = e.target.closest("[data-fk-bild]");
      if (bild && geoeffnet) {
        if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) { bild.textContent = "Bitte speichern"; return; }
        bild.textContent = "Wird erstellt…";
        // Das Bild wird als Promise übergeben, sonst lehnen manche Browser das Kopieren nach der Wartezeit ab.
        const { k, f } = geoeffnet;
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": kartenLeinwand(k, f, s, d).then(alsPng) })]);
          bild.textContent = "Bild kopiert";
        } catch (err) { bild.textContent = "Bitte speichern"; }
        return;
      }
      const speichern = e.target.closest("[data-fk-speichern]");
      if (speichern && geoeffnet) {
        const { k, f } = geoeffnet;
        speichern.textContent = "Wird erstellt…";
        try {
          const url = URL.createObjectURL(await alsPng(await kartenLeinwand(k, f, s, d)));
          const a = document.createElement("a");
          a.href = url;
          a.download = `dsrs-${f.name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "-").replace(/^-|-$/g, "") || "fahrerkarte"}.png`;
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
          speichern.textContent = "Gespeichert";
        } catch (err) { speichern.textContent = "Fehlgeschlagen"; }
        return;
      }
      // Ein Klick neben die Karte trifft den Dialog selbst.
      if (e.target.closest("[data-fk-zu]") || e.target === dialog) dialog.close();
    });
    // Schließen per Knopf oder Esc: den eigenen Verlaufseintrag wieder abbauen, sonst nur den Anker entfernen
    dialog.addEventListener("close", () => {
      if (perZurueck) { perZurueck = false; return; }
      if (eigenerEintrag) { eigenerEintrag = false; history.back(); } else ohneAnker();
    });
    // „Zurück“ im Browser (oder Wischgeste) schließt eine offene Karte statt die Seite zu verlassen
    window.addEventListener("popstate", () => {
      if (!dialog.open) return;
      eigenerEintrag = false; perZurueck = true;
      dialog.close();
    });
    // Geteilter Link: die Karte öffnet sich direkt
    const teile = location.hash.split("/");
    if (teile[0] === "#fahrer" && teile.length === 3) {
      try {
        const k = gruppen.find((x) => x.id === decodeURIComponent(teile[1]));
        const f = k && k.fahrer.find((x) => x.name === decodeURIComponent(teile[2]));
        if (f && f.karte) oeffne(k, f, true);
      } catch (err) { /* ein beschädigter Link öffnet einfach keine Karte */ }
    }
  }

  /* ---------- Tabelle ---------- */
  const sp = (n) => `${n} Strafpunkt${n === 1 ? "" : "e"}`;
  function zelle(r, d) {
    // Jedes Ergebnis als kleine Kachel: Punkte groß, Platz klein, Strafen als Abzeichen in der Ecke
    if (!r) return '<td class="zahl liga-leerzelle nur-breit"><span class="liga-rz leer" title="Nicht gestartet">·</span></td>';
    const strafeText = [r.zeitstrafe ? `+${r.zeitstrafe}s` : "", r.strafe ? (d.reglement ? `${r.strafe} SP` : `−${r.strafe}`) : ""].filter(Boolean).join(" ");
    const strafe = strafeText ? `<i class="liga-rz-strafe" title="${d.reglement && r.strafe ? `${sp(r.strafe)} auf dem Strafpunktekonto` : "Strafe der Rennleitung"}">${strafeText}</i>` : "";
    const gestrichen = r.gestrichen ? " gestrichen" : "";
    const titel = r.gestrichen ? ' title="Streichergebnis"' : "";
    if (r.status !== "OK") return `<td class="zahl liga-rennen nur-breit${gestrichen}"><span class="liga-rz aus"${titel}><b>${esc(r.status)}</b>${strafe}</span></td>`;
    const tags = (r.pole ? '<span class="liga-tag pp" title="Pole-Position" tabindex="0">PP</span>' : "") + (r.schnellsteRunde ? '<span class="liga-tag sr" title="Schnellste Runde" tabindex="0">SR</span>' : "");
    return `<td class="zahl liga-rennen nur-breit ${podium(r.platz)}${gestrichen}"><span class="liga-rz ${podium(r.platz)}"${titel}><b>${pkt(r.punkte)}</b><small>P${r.platz}${tags}</small>${strafe}</span></td>`;
  }

  // Öffentliche Zusatzangaben je anonymer Kennung
  let fahrerProfile = {};
  /* ---------- Partner (Sponsoren) ---------- */
  // Aus dem Cockpit, nur aktive. Reihenfolge wie dort.
  let partnerListe = [];
  // Einladung, die direkt im Discord-Kanal #partner landet (Partner-Panel des Ticket-Bots)
  const PARTNER_ANFRAGE = "https://discord.gg/YxP6xDmBtN";
  // Für Firmen ohne Discord: dieselbe Adresse wie „Partnerschaft anfragen“ auf der Darkline-Website
  const PARTNER_MAIL = "kontakt@darklineperformance.de";
  const partnerVon = (id) => (id && partnerListe.find((p) => p.id === id)) || null;
  const partnerLogo = (p) => {
    const inhalt = p.logo ? `<img src="${esc(eigenesBild(p.logo.k, p.logo.v))}" alt="${esc(p.name)}" loading="lazy">` : `<b>${esc(p.name)}</b>`;
    return p.link ? `<a class="liga-sp-logo" href="${esc(p.link)}" target="_blank" rel="noopener sponsored" title="${esc(p.name)}">${inhalt}</a>` : `<span class="liga-sp-logo" title="${esc(p.name)}">${inhalt}</span>`;
  };
  const partnerZeile = (text, p, klasse = "") => (p ? `<div class="liga-sp-by${klasse ? ` ${klasse}` : ""}"><span>${esc(text)}</span>${partnerLogo(p)}</div>` : "");
  // Partner einer einzelnen Season oder eines Events. Der Zusatz grenzt ihn vom Partner der ganzen DSRS ab.
  const serienPartner = (s, klasse) => partnerZeile(`${s.typ === "event" ? "Event" : "Season"} supported by`, partnerVon(s.partnerTitel), klasse);
  // Partner der ganzen DSRS (Haken „kopf“ im Cockpit)
  const dsrsPartner = () => partnerListe.find((p) => p.kopf) || null;
  const startseitenPartner = () => partnerListe.filter((p) => p.startseite);
  // Abschnitt auf der Übersicht: Hauptsponsor (rolle „titel“) groß (Logo links, Text rechts), dann alle anderen (Logo oben), dazu „Partner werden“
  function partnerAbschnitt() {
    const liste = startseitenPartner();
    // Noch keine Partner: der Abschnitt bleibt trotzdem, als Einladung (Ziel des Navi-Punkts „Partner“)
    if (!liste.length) return abschnitt("Partner", "Für Unternehmen", "", `<div class="liga-sp-raster"><div class="liga-sp-kachel werden gross"><span class="lbl">Partner werden</span><b>Mehr als ein Logo am Rand.</b><span>Die Darkline Simracing Series wird von Simracern für Simracer organisiert. Wir suchen Partner, die mit uns wachsen wollen: als Hauptsponsor, Partner einer Season, einer Klasse oder eines einzelnen Rennens. Schreibt uns, wir melden uns bei euch.</span><div class="liga-sp-wege"><a href="${PARTNER_ANFRAGE}" target="_blank" rel="noopener">Partnerschaft anfragen im Discord →</a><span class="mail">oder per E-Mail an <a href="mailto:${PARTNER_MAIL}?subject=${encodeURIComponent("Partnerschaft Darkline Simracing Series")}">${PARTNER_MAIL}</a></span></div></div></div>`, "partner");
    // Hauptsponsor mit Name und Text, alle anderen nur „Partner“ über dem Logo (ohne Logo steht dort der Name)
    const kachel = (p) => (p.rolle === "titel"
      ? `<div class="liga-sp-kachel titel">${partnerLogo(p)}<div class="liga-sp-text"><span class="lbl">Hauptsponsor</span>${p.logo ? `<b>${esc(p.name)}</b>` : ""}${p.text ? `<p>${esc(p.text)}</p>` : ""}</div></div>`
      : `<div class="liga-sp-kachel"><span class="lbl">Partner</span>${partnerLogo(p)}</div>`);
    const haupt = liste.filter((p) => p.rolle === "titel");
    const andere = liste.filter((p) => p.rolle !== "titel");
    // Es bleibt bei einer Reihe: neben dem Hauptsponsor sind drei Plätze, einer davon für „Partner werden“.
    // Passen die anderen nicht mehr daneben, laufen sie als Band durch und „Partner werden“ wird zur Zeile darunter.
    const frei = Math.max(0, haupt.length === 1 ? 2 : 3 - haupt.length * 2);
    const band = andere.length >= 3 && andere.length > frei;
    const gruppe = andere.map(kachel).join("");
    // Die Gruppe steht dreimal im Band, damit es ohne Lücke von vorn beginnt. Die Kopien überspringen Tastatur und Vorleser, anklicken kann man sie.
    const andereHtml = band ? `<div class="liga-sp-band" data-partner-band><div class="liga-sp-gruppe">${gruppe}</div>${`<div class="liga-sp-gruppe" aria-hidden="true">${gruppe.replace(/<a /g, '<a tabindex="-1" ')}</div>`.repeat(2)}</div>` : gruppe;
    return abschnitt("Partner", `${liste.length} ${liste.length === 1 ? "Partner" : "Partner"}`, "Diese Partner unterstützen die Darkline Simracing Series.", `<div class="liga-sp-raster${band ? " mit-band" : ""}${haupt.length === 1 ? " neben" : ""}">${haupt.map(kachel).join("")}${andereHtml}<div class="liga-sp-kachel werden${band ? " zeile" : ""}"><b>Partner werden</b><span>Eure Marke vor unseren Fahrern und Zuschauern.</span><div class="liga-sp-wege"><a href="mailto:${PARTNER_MAIL}?subject=${encodeURIComponent("Partnerschaft Darkline Simracing Series")}" title="${PARTNER_MAIL}">E-Mail schreiben →</a><a class="zweit" href="${PARTNER_ANFRAGE}" target="_blank" rel="noopener">Discord</a></div></div></div>`, "partner");
  }
  // Laufband der Partner: läuft langsam von selbst, hält bei Maus, Tastatur und Berührung an und lässt sich wischen.
  function partnerBand() {
    const band = document.querySelector("[data-partner-band]");
    if (!band) return;
    const TEMPO = 28; // Pixel je Sekunde
    const ruhig = window.matchMedia("(prefers-reduced-motion: reduce)");
    const maus = window.matchMedia("(hover: hover)");
    let pos = 0, zuletzt = 0, pauseBis = 0, sichtbar = false, laeuft = false;
    // Breite einer Gruppe samt Abstand, danach sieht das Band wieder gleich aus
    const strecke = () => band.children[1].offsetLeft - band.children[0].offsetLeft;
    const haelt = () => ruhig.matches || (maus.matches && band.matches(":hover")) || !!band.querySelector(":focus-visible");
    const schritt = (t) => {
      if (!sichtbar) { laeuft = false; return; }
      const dt = Math.min(t - zuletzt, 100);
      zuletzt = t;
      // Nach dem Wischen dort weiterlaufen, wo das Band steht
      if (Math.abs(band.scrollLeft - pos) > 2) pos = band.scrollLeft;
      if (t >= pauseBis && !haelt()) {
        pos += (TEMPO * dt) / 1000;
        const weite = strecke();
        if (weite > 0 && pos >= weite) pos -= weite;
        band.scrollLeft = pos;
      }
      requestAnimationFrame(schritt);
    };
    const pause = () => { pauseBis = performance.now() + 2500; };
    ["touchstart", "touchmove", "touchend", "wheel"].forEach((n) => band.addEventListener(n, pause, { passive: true }));
    new IntersectionObserver((e) => {
      sichtbar = e[e.length - 1].isIntersecting;
      if (sichtbar && !laeuft) { laeuft = true; zuletzt = performance.now(); requestAnimationFrame(schritt); }
    }).observe(band);
  }
  // Anmeldezahlen je Serie ({ gesamt, klassen }), sichtbar ab ANMELDUNG_AB Fahrern.
  let anmeldeZahlen = {};
  let mitErgebnis = null; // Seasons mit eingelesenem Ergebnis, null = Angabe fehlt
  const ANMELDUNG_AB = 1;
  const angemeldetText = (id, mitKlassen) => {
    const z = anmeldeZahlen[id];
    if (!z || z.gesamt < ANMELDUNG_AB) return "";
    const klassen = Object.entries(z.klassen || {});
    return `${z.gesamt} Fahrer${mitKlassen && klassen.length > 1 && !Object.keys(z.belegung || {}).length ? ` (${klassen.map(([k, n]) => `${k} ${n}`).join(" · ")})` : ""}`;
  };
  // Startplätze der ganzen Season über alle Klassen (im Cockpit eingetragen), null ohne gemeinsame Grenze
  const seasonPlaetze = (s) => (s.startplaetze > 0 ? { plaetze: s.startplaetze, belegt: 0, warteliste: 0, ...((anmeldeZahlen[s.id] || {}).season || {}) } : null);
  const seasonVoll = (s) => { const b = seasonPlaetze(s); return !!b && b.belegt >= b.plaetze; };
  // Gemeinsame Platzzahl bei mehreren Klassen: wie viele Fahrer je Klasse einen Platz haben, [] bei nur einer Klasse
  const klassenAnteile = (s, zahlen) => ((s.fahrzeugklassen || []).length > 1 ? s.fahrzeugklassen.map((k) => ({ name: k, zahl: (zahlen || {})[k] || 0, farbe: window.LigaKarte.fahrzeugFarbe(k) })) : []);
  const anteileText = (teile) => teile.map((t) => `${t.name} ${t.zahl}`).join(", ");
  const anteileHtml = (teile) => (teile.length ? `<span class="st-anteile">${teile.map((t) => `<span style="--k:${t.farbe}">${esc(t.name)} <strong>${t.zahl}</strong></span>`).join("")}</span>` : "");
  // Farbe des n-ten belegten Platzes: erst alle der ersten Klasse, dann die nächste
  const platzFarbe = (teile, i) => { for (const t of teile) { if (i < t.zahl) return ` style="--k:${t.farbe}"`; i -= t.zahl; } return ""; };
  const anteileBalken = (teile, plaetze) => teile.map((t) => `<i style="--k:${t.farbe};width:${Math.min(100, (t.zahl / plaetze) * 100)}%"></i>`).join("");
  // Plätze je Fahrzeugklasse: „GT3 12/20 · GT4 voll, 2 warten“. Ohne Grenzen leer.
  const plaetzeHtml = (s, gross = false) => {
    const grenzen = ((s.fahrzeugklassen || []).length > 1 && s.klassenPlaetze) || {};
    const z = anmeldeZahlen[s.id] || {};
    const klassen = (s.fahrzeugklassen || []).filter((k) => grenzen[k] > 0);
    if (!klassen.length) return "";
    // Je Klasse ein Balken in der Klassenfarbe, daneben die genaue Zahl. Voll wird gelb.
    return `<div class="liga-plaetze${gross ? " gross" : ""}">${klassen.map((k) => {
      const b = (z.belegung || {})[k] || { plaetze: grenzen[k], belegt: 0, warteliste: 0 };
      const voll = b.belegt >= b.plaetze;
      const zahl = voll ? `voll${b.warteliste ? ` · ${b.warteliste} ${b.warteliste === 1 ? "wartet" : "warten"}` : ""}` : `${b.belegt}/${b.plaetze}`;
      const anteil = Math.min(100, Math.round((b.belegt / b.plaetze) * 100));
      return `<div class="liga-plaetze-zeile${voll ? " voll" : ""}" style="--k:${window.LigaKarte.fahrzeugFarbe(k)}" role="img" aria-label="${esc(k)}: ${b.belegt} von ${b.plaetze} Plätzen belegt${b.warteliste ? `, ${b.warteliste} auf der Warteliste` : ""}"><span class="liga-plaetze-name">${esc(k)}</span><span class="liga-plaetze-spur"><i style="width:${anteil}%"></i></span><span class="liga-plaetze-zahl">${zahl}</span></div>`;
    }).join("")}</div>`;
  };
  // Mit Kennung führt der Name zum Profil, bei älteren Tabellen ohne Kennung öffnet er die Karte.
  function fahrerLink(klasseId, pos, name, pid) {
    const p = (pid && fahrerProfile[pid]) || {};
    const vor = window.LigaKarte.flagge(p.land) + (p.nummer ? `<span class="liga-tab-nr">#${esc(p.nummer)}</span>` : "");
    return `${vor}${pid ? `<a class="liga-fahrerlink" href="/fahrer?id=${encodeURIComponent(pid)}">${esc(name)}</a>` : `<button type="button" class="liga-fahrerlink" data-karte-k="${esc(klasseId)}" data-karte-f="${pos}" data-karte-n="${esc(name)}">${esc(name)}</button>`}`;
  }
  // Fahrerklasse als Farbchip, ohne die Fahrzeugklasse doppelt zu nennen
  function klassenChip(id, k, d) {
    const gruppe = d.klassen.find((x) => x.id === id);
    if (!gruppe) return "";
    return `<span class="liga-klassenchip ${farbe(gruppe)}">${esc(gruppe.name.replace(`${gruppe.fahrzeugklasse} `, ""))}</span>`;
  }

  // Zeilenklassen aller Tabellen: Klassenfarbe (nur in der Gesamtwertung), Top 3 hinterlegt, Linie nach Platz 3
  function zeilenKlasse(k, d, klasseId, platz) {
    const gruppe = k && k.gesamt && klasseId ? d.klassen.find((x) => x.id === klasseId) : null;
    const liste = [gruppe ? farbe(gruppe) : "", platz >= 1 && platz <= 3 ? "liga-top" : "", platz === 3 ? "liga-top-ende" : ""].filter(Boolean).join(" ");
    return liste ? ` class="${liste}"` : "";
  }

  /* ---------- Ergebnis eines einzelnen Rennens ---------- */
  function rennTabelle(k, r, d) {
    const block = (r.ergebnisse || []).find((e) => e.fahrzeugId === k.fahrzeugId);
    const zeilen = block ? block.zeilen.filter((z) => k.gesamt || z.klasse === k.id) : [];
    if (!zeilen.length) return `<div class="liga-scroll ${farbe(k)}"><p class="liga-hinweis">In diesem Rennen ist niemand aus dieser Wertung gestartet.</p></div>`;
    const wert = (z) => (k.gesamt ? z.gesamt : z.wertung);
    const startRang = new Map(zeilen.filter((z) => z.start !== null).sort((a, b) => a.start - b.start).map((z, i) => [z, i + 1]));
    const spitze = zeilen.find((z) => wert(z).status === "OK");
    const zeiten = zeilen.filter((z) => wert(z).status !== "DSQ" && z.besteRunde !== null).map((z) => z.besteRunde);
    const bestzeit = zeiten.length ? Math.min(...zeiten) : null;
    const abstand = (z) => {
      if (z === spitze) return "Sieger";
      if (!spitze || z.gast || wert(z).status === "DSQ") return "–";
      if (z.abstand !== null && spitze.abstand !== null) return `+${((z.abstand - spitze.abstand) / 10000).toLocaleString("de-DE", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
      const runden = spitze.runden - z.runden;
      return runden > 0 ? `+${runden} Rd.` : "–";
    };
    const gewinn = (z) => {
      const w = wert(z);
      if (w.status !== "OK" || !startRang.has(z)) return '<span class="liga-leerzelle">–</span>';
      const plaetze = startRang.get(z) - w.platz;
      return plaetze > 0 ? `<span class="liga-plus">▲${plaetze}</span>` : plaetze < 0 ? `<span class="liga-minus">▼${-plaetze}</span>` : '<span class="liga-leerzelle">=</span>';
    };
    // Punkte wie in der Gesamtwertung: Zahl groß, darunter klein Pole, schnellste Runde und Strafen
    const punkte = (z) => {
      const w = wert(z);
      const strafe = (z.zeitstrafe ? `<span class="liga-tag minus">+${z.zeitstrafe}s</span>` : "") + (z.strafe ? `<span class="liga-tag minus"${d.reglement ? ` title="${sp(z.strafe)} auf dem Strafpunktekonto">${z.strafe} SP` : `>−${z.strafe}`}</span>` : "");
      const tags = w.status !== "OK" ? "" : (w.pole ? '<span class="liga-tag pp" title="Pole-Position" tabindex="0">PP</span>' : "") + (w.schnellsteRunde ? '<span class="liga-tag sr" title="Schnellste Runde" tabindex="0">SR</span>' : "");
      const unten = tags || strafe ? `<small class="liga-abstand">${tags}${strafe}</small>` : "";
      if (w.status !== "OK") return `<b class="liga-aus">${esc(w.status)}</b>${unten}`;
      // Bei Events zählt nur die Platzierung, die Spalte zeigt dann nur Pole, schnellste Runde und Strafen.
      if (d.istEvent) return unten || '<span class="liga-leerzelle">·</span>';
      return `<b>${pkt(w.punkte)}</b>${unten}`;
    };
    const reihen = zeilen.map((z) => {
      const w = wert(z);
      const ab = abstand(z);
      return `<tr${zeilenKlasse(k, d, z.klasse, w.status === "OK" ? w.platz : 0)}>
        <td><span class="liga-fahrer"><span class="liga-pos ${w.status === "OK" ? podium(w.platz) : ""}"><b>${w.status === "OK" ? w.platz : "–"}</b></span>${z.gast ? esc(z.name) : fahrerLink(z.klasse, z.klassenPos, z.name, z.pid)}</span></td>
        ${k.gesamt ? `<td>${klassenChip(z.klasse, k, d)}</td>` : ""}
        <td class="zahl nur-breit liga-neben">${startRang.has(z) ? startRang.get(z) : "·"}</td>
        <td class="zahl nur-breit">${gewinn(z)}</td>
        <td class="zahl${ab === "Sieger" ? " liga-sieger-zelle" : ab === "–" ? " liga-leerzelle" : ""}">${ab === "–" ? "·" : esc(ab)}</td>
        <td class="zahl nur-breit liga-neben">${z.runden}</td>
        <td class="zahl nur-breit liga-neben${z.besteRunde === bestzeit ? " liga-bestzeit" : ""}">${z.besteRunde === null ? "·" : rundenzeit(z.besteRunde)}</td>
        <td class="zahl nur-breit liga-neben">${z.incidents}x</td>
        <td class="zahl liga-punkte">${punkte(z)}</td>
      </tr>`;
    }).join("");
    return `<div class="liga-scroll ${farbe(k)}" tabindex="0" role="region" aria-label="Ergebnis ${esc(k.name)}, Rennen ${r.nr}"><table class="liga-tabelle${k.gesamt ? " mit-klasse" : ""}">
      <thead><tr><th>Fahrer</th>${k.gesamt ? "<th>Klasse</th>" : ""}<th class="zahl nur-breit">Start</th><th class="zahl nur-breit">+/−</th><th class="zahl">Abstand</th><th class="zahl nur-breit">Runden</th><th class="zahl nur-breit">Beste Runde</th><th class="zahl nur-breit">Inc</th><th class="zahl liga-punkte">${d.istEvent ? "Info" : "Punkte"}</th></tr></thead>
      <tbody>${reihen}</tbody>
    </table></div>`;
  }

  function tabelle(k, d) {
    if (!k.fahrer.length) return `<div class="liga-scroll ${farbe(k)}"><p class="liga-hinweis">In dieser Klasse ist noch niemand gewertet.</p></div>`;
    const spitze = Math.max(0, ...k.fahrer.map((f) => f.punkte));
    // Strafspalte nur, wenn in dieser Wertung überhaupt jemand Strafpunkte hat
    // Bei Wertung nach Reglement stehen Strafpunkte nur auf dem Konto des Fahrers, sie ändern die Tabelle nicht
    const mitStrafe = !d.reglement && k.fahrer.some((f) => f.strafpunkte);
    const kopfzeile = d.rennen.map((r) => `<th class="zahl nur-breit liga-rkopf" title="${esc([r.strecke, r.variante].filter(Boolean).join(" · "))}">R${r.nr}<small>${esc(datum(r.start))}</small></th>`).join("");
    const abstand = (f) => (f.punkte === spitze ? '<small class="liga-abstand spitze">Spitze</small>' : `<small class="liga-abstand">−${pkt(spitze - f.punkte)}</small>`);
    const zeilen = k.fahrer.map((f) => {
      return `<tr${zeilenKlasse(k, d, f.klasse && f.klasse.id, f.pos)}>
      <td><span class="liga-fahrer"><span class="liga-pos ${podium(f.pos)}"><b>${f.pos}</b></span>${k.gesamt ? fahrerLink(f.klasse.id, f.klassenPos, f.name, f.pid) : f.karte ? fahrerLink(k.id, f.pos, f.name, f.pid) : esc(f.name)}</span></td>
      ${k.gesamt ? `<td>${klassenChip(f.klasse.id, k, d)}</td>` : ""}      ${f.rennen.map((r) => zelle(r, d)).join("")}
      <td class="zahl nur-breit liga-neben${f.siege ? "" : " liga-leerzelle"}">${f.siege || "·"}</td>
      <td class="zahl nur-breit liga-neben">${f.incidentsProRunde === null ? "·" : f.incidentsProRunde.toLocaleString("de-DE", { minimumFractionDigits: 2 })}</td>
      ${mitStrafe ? `<td class="zahl nur-breit liga-neben ${f.strafpunkte ? "liga-strafe" : "liga-leerzelle"}">${f.strafpunkte ? (d.reglement ? "" : "−") + f.strafpunkte : "·"}</td>` : ""}
      <td class="zahl liga-punkte"><b>${pkt(f.punkte)}</b>${abstand(f)}</td>
    </tr>`;
    }).join("");
    return `<div class="liga-scroll ${farbe(k)}" tabindex="0" role="region" aria-label="Tabelle ${esc(k.name)}"><table class="liga-tabelle liga-gesamt${k.gesamt ? " mit-klasse" : ""}">
      <thead><tr><th>Fahrer</th>${k.gesamt ? "<th>Klasse</th>" : ""}${kopfzeile}<th class="zahl nur-breit">Siege</th><th class="zahl nur-breit">Inc/Runde</th>${mitStrafe ? `<th class="zahl nur-breit">${d.reglement ? '<span title="Strafpunkte auf dem Strafpunktekonto, sie ändern die Meisterschaftspunkte nicht">Strafpkt.</span>' : "Strafe"}</th>` : ""}<th class="zahl liga-punkte">Punkte</th></tr></thead>
      <tbody>${zeilen}</tbody>
    </table></div>`;
  }

  /* ---------- Rennen ---------- */
  // Termine aus dem Kalender, zu denen noch kein Ergebnis da ist: mit Datum zuerst, ohne Datum am Ende.
  // rest: so viele Rennen fehlen der Season noch. Stehen mehr im Kalender, entfallen die ältesten.
  function offeneTermine(d, termine, rest) {
    const gefahren = new Set(d.rennen.map((r) => new Date(r.start).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })));
    const liste = termine.filter((r) => r.status !== "abgesagt" && !gefahren.has(r.datum))
      .sort((a, b) => `${a.datum || "9999"} ${a.startzeit || ""}`.localeCompare(`${b.datum || "9999"} ${b.startzeit || ""}`) || String(a.titel || "").localeCompare(String(b.titel || ""), "de", { numeric: true }));
    const vorbei = liste.filter((r) => r.datum && r.datum < heute);
    return [...vorbei.slice(Math.min(vorbei.length, Math.max(0, liste.length - rest))), ...liste.filter((r) => !vorbei.includes(r))].slice(0, rest);
  }

  // Am Handy stehen nur 6 Karten da: die letzten 3 gefahrenen und die nächsten 3, fehlt auf einer Seite etwas, füllt die andere auf.
  const RENNEN_HANDY = 6;
  function nahBereich(gefahren, kommend) {
    const vor = Math.min(gefahren, RENNEN_HANDY - Math.min(RENNEN_HANDY / 2, kommend));
    return [gefahren - vor, gefahren + Math.min(kommend, RENNEN_HANDY - vor)];
  }

  function rennkarten(d, gruppen, termine = []) {
    const gefahren = d.rennen.map((r, i) => {
      const sieger = gruppen.map((k) => {
        const f = k.fahrer.find((x) => x.rennen[i] && x.rennen[i].platz === 1);
        return f ? `<li class="${farbe(k)}"><span>${esc(k.name)}</span><b>${esc(f.name)}</b></li>` : "";
      }).join("");
      // Die ganze Karte öffnet das Ergebnis in der Tabelle oben (siehe zeige), als Link auch im neuen Tab
      const ziel = Array.isArray(r.ergebnisse) && r.ergebnisse.length;
      const strecke = ziel ? `<a href="${esc(`${serienLink({ id: verweis.get("serie") })}&rennen=${encodeURIComponent(r.nr)}`)}" data-rennziel="${esc(r.nr)}" aria-label="Ergebnis von Rennen ${esc(r.nr)}, ${esc(r.strecke)}, ansehen">${esc(r.strecke)}</a>` : esc(r.strecke);
      return `<article class="liga-rennkarte${ziel ? " klickbar" : ""}">
        <header><div class="liga-rennnr">R${r.nr}</div><div class="liga-strecke">${strecke}<small>${esc([r.variante, datum(r.start)].filter(Boolean).join(" · "))}</small>${r.vorlaeufig ? VORLAEUFIG : ""}</div></header>
        ${sieger ? `<ul class="liga-sieger">${sieger}</ul>` : ""}
        ${ziel ? '<span class="liga-rennmehr" aria-hidden="true">Ergebnis ansehen →</span>' : ""}
      </article>`;
    });
    // Kommende Rennen einzeln aus dem Kalender, ein Klick führt zur Anmeldung im Fahrerbereich
    const eingetragen = offeneTermine(d, termine, Math.max(0, d.rennenGesamt - d.rennen.length));
    const kommend = eingetragen.map((r, i) => {
      const nr = d.rennen.length + 1 + i;
      const name = r.strecke || r.titel || "Strecke folgt";
      const vorbei = r.datum && r.datum < heute;
      const ziel = r.datum && !vorbei;
      return `<article class="liga-rennkarte offen${ziel ? " klickbar" : ""}">
        <header><div class="liga-rennnr">R${nr}</div><div class="liga-strecke">${ziel ? `<a href="/fahrerbereich?rennen=${encodeURIComponent(r.id)}" data-termin aria-label="Rennen ${nr}, ${esc(name)}, im Fahrerbereich öffnen">${esc(name)}</a>` : esc(name)}<small>${!r.datum ? "Termin folgt" : `${esc(terminText(r))}${r.startzeit ? " Uhr" : ""}`}</small></div></header>
        ${vorbei ? '<span class="liga-rennmehr">Ergebnis folgt</span>' : ziel ? '<span class="liga-rennmehr" aria-hidden="true">Zum Rennen →</span>' : ""}
      </article>`;
    });
    // Was noch nicht im Kalender steht, bleibt zusammengefasst
    const naechstes = d.rennen.length + eingetragen.length + 1;
    const offen = naechstes <= d.rennenGesamt ? [`<article class="liga-rennkarte offen">
        <header><div class="liga-rennnr">R${naechstes}${naechstes < d.rennenGesamt ? `–${d.rennenGesamt}` : ""}</div><div class="liga-strecke">${naechstes < d.rennenGesamt ? "Termine folgen" : "Termin folgt"}</div></header>
      </article>`] : [];
    const alle = [...gefahren, ...kommend, ...offen];
    const [von, bis] = nahBereich(gefahren.length, alle.length - gefahren.length);
    // Entfernte Rennen blendet nur das Handy aus (liga-rund.css)
    const karten = alle.map((k, i) => (i >= von && i < bis ? k : k.replace('class="liga-rennkarte', 'class="liga-rennkarte fern')));
    const mehr = `Alle ${Math.max(d.rennenGesamt || 0, d.rennen.length)} Rennen zeigen`;
    return `<div class="liga-rennkarten" id="liga-rennkarten">${karten.join("")}</div>${alle.length > RENNEN_HANDY ? `<button type="button" class="liga-alle-rennen" id="liga-alle-rennen" aria-controls="liga-rennkarten" aria-expanded="false" data-mehr="${esc(mehr)}">${esc(mehr)}</button>` : ""}`;
  }

  /* ---------- Regeln: alle Werte kommen aus der Seriendatei ---------- */
  function regelnHtml(r) {
    // Bei Sichtung entscheidet die Pace, das iRating gilt nur für Fahrer ohne Sichtung.
    const sichtung = r.einstufungArt === "sichtung" && !r.ohneKlassen;
    const grenzen = r.sichtungGrenzen || [];
    const pace = (i) => (i < grenzen.length ? `Sichtung bis ${String(grenzen[i]).replace(".", ",")} %` : `Sichtung über ${String(grenzen[grenzen.length - 1]).replace(".", ",")} %`);
    const klassen = [...r.klassen].sort((a, b) => b.min - a.min).map((k, i) => `<div class="liga-regel-klasse ${farbe(k)}"><b>${esc(k.name)}</b><span>${sichtung ? `${esc(pace(i))}<br>sonst iRating ${esc(bereich(k))}` : `iRating ${esc(bereich(k))}`}</span></div>`).join("");
    if (r.typ === "event") return `${r.ohneKlassen ? "" : `<div class="liga-regel-klassen">${klassen}</div>`}
      <ul class="liga-regelliste">
        <li>Bei Events zählt die Platzierung, Punkte werden nicht vergeben.</li>
        <li>Gewertet wird, wer mindestens ${r.mindestRundenProzent} % der Runden des Klassensiegers schafft.</li>
        <li>Zeitstrafen und Disqualifikationen wirken direkt auf die Platzierung.</li>
      </ul>`;
    const tafel = (liste) => liste.map((p, i) => `<div class="${podium(i + 1)}">P${i + 1}<b>${p}</b></div>`).join("");
    const nachReglement = !!r.nachReglement;
    const gesamtTafel = nachReglement && r.klassen.length > 1 ? (r.punkteGesamt || []).length ? r.punkteGesamt : r.punkte : null;
    const klassenNamen = [...r.klassen].sort((a, b) => b.min - a.min).map((k) => k.name).join(" und ");
    const punkte = tafel(r.punkte) + (r.punkteDanach ? `<div>P${r.punkte.length + 1}+<b>${r.punkteDanach}</b></div>` : "");
    return `${r.ohneKlassen ? "" : `<div class="liga-regel-klassen">${klassen}</div>`}
      <h3 class="liga-regel-titel">${gesamtTafel && r.klassen.length === 2 ? `Punkte in ${esc(klassenNamen)}` : r.ohneKlassen ? "Punkte pro Rennen" : "Punkte pro Rennen und Klasse"}</h3>
      <div class="liga-punktetafel">${punkte}</div>
      ${gesamtTafel ? `<h3 class="liga-regel-titel">Punkte in der Gesamtwertung</h3><div class="liga-punktetafel">${tafel(gesamtTafel)}</div>` : ""}
      <ul class="liga-regelliste">
        <li>Je ${r.bonusPole} Bonuspunkt für die Pole und ${r.bonusSchnellsteRunde} für die schnellste Runde der eigenen Klasse${gesamtTafel ? ", aber nicht in der Gesamtwertung" : ""}.</li>
        <li>Gewertet wird, wer mindestens ${r.mindestRundenProzent} % der Runden ${nachReglement ? "des Besten seiner Fahrzeugklasse" : "des Klassensiegers"} schafft.</li>
        ${r.mindestStarter > 0 ? `<li>Punkte gibt es ab ${r.mindestStarter} ${nachReglement ? "gemeldeten Fahrern" : "gestarteten Teilnehmern"}.</li>` : ""}
        ${nachReglement ? `<li>Endet ein Rennen vorzeitig, gibt es ab 25 % der Renndauer ${r.punkteVerkuerztProzent ?? 50} % der Platzpunkte ohne Bonus, ab 75 % volle Punkte und darunter keine.</li>` : r.punkteVerkuerztProzent !== undefined ? `<li>Wird weniger als 75 % der ausgeschriebenen Renndistanz gefahren, gibt es ${r.punkteVerkuerztProzent} % der Platzpunkte.</li>` : ""}
        ${nachReglement ? `${r.gewerteteRennen < r.rennenGesamt ? `<li>Am Saisonende ${r.rennenGesamt - r.gewerteteRennen === 1 ? "fällt das schlechteste Ergebnis" : `fallen die ${r.rennenGesamt - r.gewerteteRennen} schlechtesten Ergebnisse`} weg, auch ein verpasstes Rennen. Disqualifikationen und Rennsperren lassen sich nicht streichen.</li>` : ""}<li>Strafpunkte stehen auf einem eigenen Konto und kosten keine Meisterschaftspunkte.</li>` : r.gewerteteRennen < r.rennenGesamt ? `<li>Es zählen die besten ${r.gewerteteRennen} von ${r.rennenGesamt} Rennen. Strafpunkte werden immer abgezogen.</li>` : ""}
        ${r.ohneKlassen ? "" : sichtung ? `<li>Die Klasse richtet sich nach der Sichtung: Auf jeder Sichtungsstrecke zählt die beste Runde im Vergleich zur schnellsten der Fahrzeugklasse${r.sichtungMindestRunden ? `, gültig ab ${r.sichtungMindestRunden} gefahrenen Runden` : ""}. Entscheidend ist der Mittelwert über alle Strecken. Die Sichtung zählt nicht für die Tabelle. Wer nicht jede Strecke gefahren ist, wird nach iRating oder von der Rennleitung eingestuft. Die Rennleitung bestätigt jede Einstufung.</li>` : "<li>Die Klasse richtet sich nach dem iRating zum Start und bleibt danach gleich.</li>"}
        ${(r.modelle || []).length ? `<li>Bei der Anmeldung wählt jeder Fahrer sein Fahrzeug (${r.modelle.length} zur Auswahl). ${r.freieWechsel ? `${r.freieWechsel === 1 ? "Ein Wechsel" : `${r.freieWechsel} Wechsel`} während der Season ${r.freieWechsel === 1 ? "ist" : "sind"} frei, jeder weitere nur mit Zustimmung der Rennleitung.` : "Ein Wechsel während der Season ist nur mit Zustimmung der Rennleitung möglich."} Wer ohne Genehmigung ein anderes Fahrzeug fährt, dem kann die Rennleitung das Ergebnis streichen.</li>` : ""}
        ${r.typ !== "event" ? "<li>Gaststarter erscheinen im Rennergebnis, bekommen aber keine Punkte und nehmen auch niemandem welche weg.</li>" : ""}
        ${r.klassen.length > 1 ? "<li>Die Gesamtwertung vergibt eigene Punkte nach dem Zieleinlauf der ganzen Fahrzeugklasse. Die Klassenwertungen bleiben davon unberührt.</li>" : ""}
        <li>Bei Punktgleichheit entscheiden die Anzahl der Siege, dann der zweiten Plätze und so weiter, zuletzt das jüngste Rennen.${nachReglement ? " Ist auch das gleich, teilen sich die Fahrer den Platz." : ""}</li>
      </ul>`;
  }

  function regelnAnhaengen(r) {
    if (r && Array.isArray(r.klassen) && Array.isArray(r.punkte)) einfuegen(abschnitt("Regeln", "Punkte und Klassen", "", regelnHtml(r)));
  }

  function leer(regeln) {
    einfuegen(abschnitt("Ergebnisse", "In Vorbereitung", "", `<div class="liga-leer">
      <h3>Noch keine Ergebnisse</h3>
      <p>Sobald die ersten Rennen gefahren sind, stehen hier Tabellen, Rennberichte und Fahrerkarten aller Klassen.</p>
    </div>`));
    regelnAnhaengen(regeln);
  }

  /* ---------- Vorschau: was vor dem ersten Ergebnis schon feststeht ---------- */
  const tagMonat = (t) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t || ""); return m ? `${m[3]}.${m[2]}.` : ""; };
  function vorschau(s, rennen, feld) {
    const event = s.typ === "event";
    const klassen = s.ohneKlassen ? "" : (s.klassen || []).map((k) => `<span class="liga-klassenchip ${farbe(k)}">${esc(k.name)}</span>`).join("");
    const fzKlassen = (s.fahrzeugklassen || []).map((k) => `<span class="liga-klassenchip" style="--k:${window.LigaKarte.fahrzeugFarbe(k)}">${esc(k)}</span>`).join("");
    // Kalender: alle eingetragenen Rennen der Serie, auch ohne Datum
    const eigene = rennen.filter((r) => r.serie === s.id && r.status !== "abgesagt").sort((a, b) => `${a.datum || "9"} ${a.startzeit || ""}`.localeCompare(`${b.datum || "9"} ${b.startzeit || ""}`));
    // Eckdaten, die für alle Rennen gleich eingestellt sind, stehen einmal oben. Weicht ein Rennen ab, steht der Wert nur auf den Rennkarten.
    const gemeinsam = (f) => { const w = [...new Set(eigene.map(f))]; return w.length === 1 ? w[0] : ""; };
    const start = gemeinsam((r) => r.startzeit || "");
    const ablauf = gemeinsam(ablaufText);
    const wetter = gemeinsam((r) => r.wetter || "");
    const multi = (s.fahrzeugklassen || []).length > 1;
    // Eckdaten als Kacheln: kleines Icon, Beschriftung, Wert. Der Ablauf bekommt eine ganze Zeile mit drei Teilwerten.
    const ersterMit = (f) => eigene.find(f) || {};
    const ablaufTeile = ablauf ? [["Training", ersterMit((r) => r.training).training], ["Quali", ersterMit((r) => r.qualifying).qualifying], ["Rennen", ersterMit((r) => r.renndauer).renndauer]].filter(([, w]) => w) : [];
    const schluss = Number(s.anmeldeschlussMinuten);
    const schlussText = schluss > 0 ? (schluss % 60 === 0 ? `${schluss / 60} Std. vor Start` : `${schluss} Min. vor Start`) : "";
    const eckdaten = [
      ["flag", event ? "Format" : "Rennen", event ? "Einzelrennen" : `${s.rennenGesamt}${s.gewerteteRennen < s.rennenGesamt ? (s.nachReglement ? `, ${s.rennenGesamt - s.gewerteteRennen} Streichergebnis${s.rennenGesamt - s.gewerteteRennen === 1 ? "" : "se"}` : `, beste ${s.gewerteteRennen} zählen`) : ""}`],
      start ? ["uhr", "Start", `${start} Uhr`] : null,
      ablaufTeile.length ? ["stopp", "Ablauf", ablaufTeile, true] : null,
      wetter ? ["wetter", "Wetter", wetter] : null,
      s.iratingGrenze > 0 ? ["person", "iRating", `höchstens ${s.iratingGrenze.toLocaleString("de-DE")}`] : null,
      schlussText && s.status !== "beendet" ? ["schluss", "Anmeldeschluss", schlussText] : null,
    ].filter(Boolean);
    const ICONS = {
      flag: '<path d="M5 21V4m0 0h11l-2 4 2 4H5"/>',
      uhr: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
      stopp: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 3h5M12 3v3"/>',
      wetter: '<path d="M7 17.5h10a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 6.8 10 3.8 3.8 0 0 0 7 17.5Z"/>',
      person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
      schluss: '<rect x="4.5" y="5.5" width="15" height="14" rx="1.5"/><path d="M4.5 10h15M8.5 3.5v4M15.5 3.5v4M9.5 14.5l2 2 3.5-3.5"/>',
    };
    const kachel = ([icon, titel, wert, breit]) => `<div class="liga-eck-kachel${breit ? " breit" : ""}"><svg class="liga-eck-icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg><div><span>${esc(titel)}</span>${Array.isArray(wert) ? `<b class="liga-eck-teile">${wert.map(([t, w]) => `<em><small>${esc(t)}</small>${esc(w)}</em>`).join("")}</b>` : `<b>${esc(wert)}</b>`}</div></div>`;
    const kopf = `${multi ? '<span class="liga-multiclass" title="Mehrere Fahrzeugklassen fahren gemeinsam, gewertet wird je Klasse">Multiclass</span>' : ""}${fzKlassen}`;
    const karte = `<div class="liga-season">
      <div class="liga-season-feld">
        ${kopf ? `<div class="liga-season-klassen">${kopf}</div>` : ""}
        ${startfeldHtml(s, eigene)}
      </div>
      <div class="liga-season-eck">
        <div class="liga-eck-kacheln">${eckdaten.map(kachel).join("")}</div>
        ${klassen ? `<div class="liga-season-fahrer"><span>Fahrerklassen</span><span class="liga-poster-klassen">${klassen}</span></div>` : ""}
      </div>
    </div>`;
    // Gilt die automatische Liste einer Fahrzeugklasse, reicht die Klasse: welche Autos dazugehören, gibt iRacing vor.
    // Nur eine von Hand eingeschränkte Auswahl wird aufgelistet.
    const modelle = (s.modelle || []).length && !(s.modelleKlassen || []).length ? `<h3 class="liga-regel-titel">Fahrzeuge zur Wahl (${s.modelle.length})</h3><ul class="liga-modelle">${s.modelle.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : "";
    const privat = s.aufAnfrage ? `<div class="liga-privat"><h3>Private Season</h3><p>Die Teilnahme ist nur nach Freigabe durch die Rennleitung möglich. Stelle eine Beitrittsanfrage, du bekommst die Entscheidung per Discord-Nachricht.</p>${s.voraussetzungen ? `<p><b>Voraussetzungen:</b> ${esc(s.voraussetzungen)}</p>` : ""}</div>` : "";
    // Status als farbiger Chip neben der Überschrift, mit derselben Aussage wie die Anmeldung (offen, auf Anfrage, geschlossen …)
    const [statusText, statusArt] = s.status === "laeuft" ? ["Läuft", "laeuft"] : s.status === "beendet" ? ["Beendet", "beendet"]
      : s.status === "geplant" ? ["Anmeldung folgt", "geplant"] : s.anmeldungOffen === false ? ["Anmeldung geschlossen", "zu"]
      : s.aufAnfrage ? ["Anmeldung auf Anfrage", "anfrage"] : ["Anmeldung offen", "offen"];
    const statusChip = `<span class="liga-status-chip s-${statusArt}">${esc(statusText)}</span>`;
    einfuegen(abschnitt(event ? "Das Event" : "Die Season", statusText, "", `${karte}${privat}${modelle}`, "", statusChip));
    if (feld && (feld.klassen || []).length) einfuegen(abschnitt("Starterfeld", `${feld.klassen.reduce((t, k) => t + k.fahrer.filter((f) => !f.warteliste).length, 0)} gemeldet`, "", starterfeldHtml(s, feld)));

    // Sichtung: Zeitraum und Strecken sind öffentlich, die Werte der Fahrer nicht.
    if (s.einstufungArt === "sichtung" && !s.ohneKlassen && s.sichtungVon && (s.sichtungStrecken || []).length) {
      const phase = heute < s.sichtungVon ? `Startet am ${tagMonat(s.sichtungVon)}` : s.sichtungBis && heute > s.sichtungBis ? "Abgeschlossen" : `Läuft bis ${tagMonat(s.sichtungBis)}`;
      const laeuft = phase.startsWith("Läuft");
      const wertung = s.sichtungWertung === "schnitt" ? "der Schnitt" : "die beste Runde";
      einfuegen(abschnitt("Sichtung", phase, "", `<div class="liga-sichtung${laeuft ? " laeuft" : ""}">
        <p>Die Sichtung entscheidet, in welcher Klasse du fährst. Gefahren wird offline mit festen Bedingungen, gewertet ${s.sichtungRunden ? `wird ${wertung} aus ${s.sichtungRunden} sauberen Runden am Stück` : `wird ${wertung}`}. Zeitraum: ${esc(tagMonat(s.sichtungVon))} bis ${esc(tagMonat(s.sichtungBis))}</p>
        <ol class="liga-sichtung-strecken">${s.sichtungStrecken.map((x) => `<li>${esc(x.name)}</li>`).join("")}</ol>
        <p class="liga-hinweis">Die genauen Vorgaben und deine eigenen Werte findest du nach der Anmeldung im Fahrerbereich unter „Sichtung“. Die Werte siehst nur du und die Rennleitung.</p>
        ${laeuft && s.status !== "geplant" ? '<div class="liga-serie-aktion"><a class="liga-mini" href="/fahrerbereich">Zur Sichtung</a></div>' : ""}
      </div>`));
    }

    // Das nächste anstehende Rennen mit Datum wird im Kalender hervorgehoben.
    const naechstes = (eigene.find((r) => String(r.datum || "") >= heute && /^\d{4}-/.test(r.datum || "")) || {}).id;
    einfuegen(abschnitt(event ? "Termin" : "Kalender", eigene.length ? `${eigene.length} ${eigene.length === 1 ? "Termin" : "Termine"}` : "Termine folgen", "", eigene.length
      ? `<div class="liga-rk-liste">${eigene.map((r, i) => rennKarte(r, s, i, { start, ablauf, wetter, naechstes })).join("")}</div>`
      : `<p class="liga-hinweis">Die Termine werden hier und im Discord angekündigt.</p>`));

    if (s.status === "laeuft") einfuegen(abschnitt("Ergebnisse", "In Vorbereitung", "", '<p class="liga-hinweis">Nach dem ersten Rennen stehen hier Tabellen, Rennberichte und Fahrerkarten.</p>'));
    regelnAnhaengen(s);
  }

  // Multiclass: Nach der Wahl der Fahrzeugklasse stehen nur noch die Fahrzeuge dieser Klasse zur Wahl.
  // Fahrzeuge ohne bekannte Klasse (data-klasse fehlt) bleiben immer sichtbar.
  document.addEventListener("change", (e) => {
    const klasse = e.target.closest && e.target.closest('select[id^="fz-"]');
    if (!klasse) return;
    const modell = klasse.parentElement.querySelector("select[data-modell]");
    if (!modell) return;
    for (const o of modell.options) o.hidden = !!(o.value && klasse.value && o.dataset.klasse && o.dataset.klasse !== klasse.value);
    if (modell.selectedOptions[0] && modell.selectedOptions[0].hidden) modell.value = "";
  });

  /* ---------- Serien: Anmeldung, Karten und Übersicht ---------- */
  let fahrerStand = null;
  const FARBEN = ["rot", "blau", "lila", "gruen", "gelb", "tuerkis"];
  const farbeSerie = (s) => `s-${FARBEN.includes(s.farbe) ? s.farbe : "rot"}`;
  const STATUS = { geplant: "Geplant", anmeldung: "Anmeldung offen", laeuft: "Läuft", beendet: "Beendet" };
  // Einfarbige Logos von Twitch und YouTube (Pfade aus Simple Icons, CC0), Farbe kommt aus dem Text
  const PLATTFORM_LOGO = {
    twitch: "M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z",
    youtube: "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z",
  };
  const plattform = (s) => (/youtu/.test(s.uebertragung) ? "youtube" : "twitch");
  const plattformLogo = (p) => `<svg class="liga-plattform" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${PLATTFORM_LOGO[p]}"/></svg>`;
  // Plakette, wenn für die Serie eine Übertragung eingetragen ist. Ein Klick öffnet den Kanal.
  const streamBadge = (s) => {
    if (!s.uebertragung) return "";
    const p = plattform(s);
    return `<a class="liga-pill liga-pill-stream ${p}" href="${esc(s.uebertragung)}" target="_blank" rel="noopener" title="Die Rennen dieser Serie werden übertragen">${plattformLogo(p)}${p === "youtube" ? "YouTube" : "Twitch"}-Übertragung</a>`;
  };
  // Private Season: Teilnahme nur nach Freigabe durch die Rennleitung
  const privatPill = (s) => (s.aufAnfrage ? '<span class="liga-pill liga-pill-privat" title="Teilnahme nur nach Freigabe durch die Rennleitung"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 0 1 6 0v3z"/></svg>Privat · Auf Anfrage</span>' : "");
  const katBadge = (kategorie, klein) => window.LigaKarte.kategorieBadge(kategorie, klein);
  // Fahrzeugklassen der Season als ein Chip: bis drei Klassen ausgeschrieben, darüber „Multiclass“.
  const fahrzeugChip = (s) => {
    const k = s.fahrzeugklassen || [];
    const kategorie = (window.LigaKarte.KATEGORIEN[s.kategorie] || "Sports Car").toLowerCase();
    // Heißt die einzige Klasse wie die Kategorie (z. B. „Formula“), sagt der Chip nichts Neues.
    if (!k.length || (k.length === 1 && k[0].toLowerCase() === kategorie)) return "";
    // Farbpunkt je Klasse in derselben Farbe wie in Platzanzeige und Tabellen. Ab vier Klassen nur die Punkte und „Multiclass“.
    const punkt = (x) => `<i style="--k:${window.LigaKarte.fahrzeugFarbe(x)}" aria-hidden="true"></i>`;
    const inhalt = k.length > 3 ? `${k.map(punkt).join("")}Multiclass` : k.map((x) => `<span>${punkt(x)}${esc(x)}</span>`).join('<span class="liga-pill-trenner" aria-hidden="true">·</span>');
    return `<span class="liga-pill liga-pill-klasse" title="${esc(k.join(", "))}">${inhalt}</span>`;
  };
  // Status mit fester Farbe statt der Season-Farbe: grün offen, rot läuft, gelb geschlossen, blau geplant, grau beendet (wie auf der Season-Seite)
  const statusPill = (s) => {
    const [text, art] = s.status === "anmeldung" && s.anmeldungOffen === false ? ["Anmeldung geschlossen", "zu"] : [STATUS[s.status] || "", { anmeldung: "offen", laeuft: "laeuft", geplant: "geplant" }[s.status] || "beendet"];
    return text ? `<span class="liga-status-chip klein s-${art}">${esc(text)}</span>` : "";
  };
  const artBadge = (typ, klein) => `<span class="liga-art ${typ === "event" ? "event" : "liga"}${klein ? " klein" : ""}">${typ === "event" ? "Event" : "Liga"}</span>`;
  const heute = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const terminText = (r) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(r.datum || ""); return `${m ? `${m[3]}.${m[2]}.` : ""}${r.startzeit ? ` · ${r.startzeit}` : ""}`; };
  const offeneRennen = (rennen) => rennen.filter((r) => r.status !== "abgesagt" && String(r.datum || "") >= heute).sort((a, b) => `${a.datum} ${a.startzeit}`.localeCompare(`${b.datum} ${b.startzeit}`));

  function serienAktion(s) {
    if (s.status === "beendet") return "";
    if (s.status === "geplant") return '<span class="liga-folgt">Anmeldung folgt</span>';
    const offen = s.anmeldungOffen !== false;
    const geschlossen = '<span class="liga-zu">Anmeldung geschlossen</span>';
    if (!fahrerStand || !fahrerStand.angemeldet) return offen ? `<a class="liga-melden" href="/api/discord-login?ziel=liga">${s.aufAnfrage ? "Beitritt anfragen" : seasonVoll(s) ? "Auf die Warteliste" : "Jetzt anmelden"}</a>` : geschlossen;
    const eigen = (fahrerStand.serien || []).find((x) => x.id === s.id);
    if (eigen && eigen.ich) return `<span class="liga-dabei${eigen.warteliste ? " warten" : ""}"><i aria-hidden="true">${eigen.warteliste ? "⏳" : "✓"}</i>${eigen.warteliste ? `Warteliste${(s.klassenPlaetze || {})[eigen.fahrzeugklasse] > 0 ? ` ${esc(eigen.fahrzeugklasse)}` : ""} · Platz ${eigen.warteliste}` : "Du bist dabei"}</span><button type="button" class="liga-abmelden" data-serie-aktion="serie-abmelden" data-serie="${esc(s.id)}" data-name="${esc(s.name)}" data-typ="${esc(s.typ)}">${window.LigaKarte.verlassenText(s.typ)}</button>`;
    if (eigen && eigen.anfrage) return `<span class="liga-folgt">Anfrage gestellt, die Rennleitung entscheidet</span><button type="button" class="liga-abmelden" data-serie-aktion="serie-anfrage-zurueck" data-serie="${esc(s.id)}">Anfrage zurückziehen</button>`;
    if (!offen) return geschlossen;
    if (!fahrerStand.fahrer.profil) return `<a class="liga-melden" href="/fahrerbereich">${s.aufAnfrage ? "Beitritt anfragen" : seasonVoll(s) ? "Auf die Warteliste" : "Jetzt anmelden"}</a>`;
    if (eigen && eigen.iratingSperre) return `<span class="liga-sperre">${esc(eigen.iratingSperre)}</span>`;
    const klassen = s.fahrzeugklassen || [];
    const auswahl = klassen.length > 1 ? `<select id="fz-${esc(s.id)}" class="liga-auswahl" aria-label="Fahrzeugklasse wählen"><option value="">Klasse</option>${klassen.map((k) => { const b = ((eigen && eigen.belegung) || {})[k]; return `<option value="${esc(k)}">${esc(!b ? k : b.belegt >= b.plaetze ? `${k} · voll, Warteliste` : `${k} · ${b.plaetze - b.belegt} frei`)}</option>`; }).join("")}</select>` : "";
    // Fahrzeugwahl der Season: Die erlaubten Modelle kommen mit dem Fahrerstand.
    const modelle = (eigen && eigen.modelle) || [];
    const zuKlasse = (eigen && eigen.modellKlassen) || {};
    const modell = modelle.length ? `<select data-modell class="liga-auswahl" aria-label="Fahrzeug wählen"><option value="">Fahrzeug wählen</option>${modelle.map((m) => `<option value="${esc(m)}"${zuKlasse[m] ? ` data-klasse="${esc(zuKlasse[m])}"` : ""}>${esc(m)}</option>`).join("")}</select>` : "";
    return s.aufAnfrage
      ? `${auswahl}${modell}<button type="button" class="liga-melden" data-serie-aktion="serie-anfragen" data-serie="${esc(s.id)}">Beitritt anfragen</button>`
      : `${auswahl}${modell}<button type="button" class="liga-melden" data-serie-aktion="serie-anmelden" data-serie="${esc(s.id)}">${seasonVoll(s) ? "Auf die Warteliste" : "Jetzt anmelden"}</button>`;
  }

  // Eure Livery-Bilder als Motiv der Karten. Je Serie immer dasselbe Bild.
  const serienLink = (s) => `/liga?serie=${encodeURIComponent(s.id)}`;
  const eigenesBild = (k, v) => `api/liga?r=bild&k=${encodeURIComponent(k)}&v=${encodeURIComponent(v)}`;
  const kartenBild = (s) => (s.bildVersion ? eigenesBild(`serie-${s.id}`, s.bildVersion) : window.LigaKarte.banner(s));
  // Gibt es für die Art der Season schon ein eigenes Banner (nicht nur „allgemein“)?
  const artBanner = (s) => { const b = window.LigaKarte.banner(s); return /banner-allgemein\.webp$/.test(b) ? "" : b; };
  const MONATE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

  // Startzeitpunkt aus Datum und Uhrzeit in deutscher Zeit
  function startMs(r) {
    const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(r.datum || "");
    const z = /^(\d{1,2}):(\d{2})/.exec(r.startzeit || "");
    if (!d || !z) return null;
    const wunsch = Date.UTC(+d[1], +d[2] - 1, +d[3], +z[1], +z[2]);
    const format = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
    const versatz = (t) => { const p = Object.fromEntries(format.formatToParts(new Date(t)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t; };
    return wunsch - versatz(wunsch - versatz(wunsch));
  }

  function countdown() {
    document.querySelectorAll("[data-countdown]").forEach((el) => {
      const ms = Number(el.dataset.countdown) - Date.now();
      if (ms <= 0) { el.innerHTML = '<span class="liga-live">Session läuft</span>'; return; }
      const teile = [[Math.floor(ms / 864e5), "Tage"], [Math.floor(ms / 36e5) % 24, "Std"], [Math.floor(ms / 6e4) % 60, "Min"]];
      el.innerHTML = teile.map(([v, l]) => `<span><b>${String(v).padStart(2, "0")}</b><small>${l}</small></span>`).join("");
    });
  }

  // Ohne Ergebnis gibt es noch keine Tabelle. Fehlt die Angabe (ältere Antwort), zählt der Status.
  const hatErgebnis = (s) => (mitErgebnis ? mitErgebnis.includes(s.id) : s.status === "laeuft" || s.status === "beendet");
  // Kachel für Serien und Community-Rennen: Bild, Chips, Text, Eckdaten, Startplätze und Knöpfe
  const stKachel = (k) => `<article class="st-karte ${k.farbe}${k.matt ? " matt" : ""}"${k.id ? ` id="${esc(k.id)}"` : ""}>
      <div class="st-bild" style="background-image:url('${esc(k.bild)}')" aria-hidden="true"></div>
      <div class="st-inhalt">
        <div class="st-chips">${k.chips}</div>
        <h3><a href="${k.link}">${esc(k.titel)}</a></h3>
        ${k.partner || ""}${k.text ? `<p>${esc(k.text)}</p>` : ""}
        <dl>${k.daten.filter(([, w]) => w).map(([t, w, breit]) => `<div${breit ? ' class="breit"' : ""}><dt>${esc(t)}</dt><dd>${esc(w)}</dd></div>`).join("")}</dl>
        ${k.plaetze || ""}
        <div class="liga-serie-aktion">${k.aktion}</div>
      </div>
    </article>`;

  // Startplätze als einzelne Felder je Fahrzeugklasse. Ohne Klassengrenzen zählt die Platzzahl des Rennens.
  // gross: im Titelbereich als Farbfelder nebeneinander, solange es höchstens drei sind.
  function sitze(s, r, gross) {
    const z = anmeldeZahlen[s.id] || {};
    const fz = s.fahrzeugklassen || [];
    const grenzen = (fz.length > 1 && s.klassenPlaetze) || {};
    let zeilen = fz.filter((k) => grenzen[k] > 0).map((k) => ({ name: k, farbe: window.LigaKarte.fahrzeugFarbe(k), plaetze: grenzen[k], belegt: 0, warteliste: 0, ...((z.belegung || {})[k] || {}) }));
    const season = seasonPlaetze(s);
    if (season) zeilen = [{ name: fz.length === 1 ? fz[0] : "Alle Klassen", farbe: fz.length === 1 ? window.LigaKarte.fahrzeugFarbe(fz[0]) : "var(--s)", ...season, teile: klassenAnteile(s, season.klassen) }];
    if (!zeilen.length && r && r.plaetze > 0) zeilen = [{ name: fz.length === 1 ? fz[0] : "Alle", farbe: fz.length === 1 ? window.LigaKarte.fahrzeugFarbe(fz[0]) : "var(--s)", plaetze: +r.plaetze, belegt: z.gesamt || 0, warteliste: 0, teile: klassenAnteile(s, z.klassen) }];
    if (!zeilen.length) return "";
    // Vor der Anmeldung gibt es noch keine Besetzung zu zeigen.
    zeilen.forEach((k) => { if (s.status === "geplant" || !k.teile) k.teile = []; });
    // Eine Überschrift braucht nur eine einzelne Klasse, bei der gemeinsamen Zahl stehen die Klassen daneben.
    const kopf = (k) => (fz.includes(k.name) ? `<b>${esc(k.name)}</b>` : "");
    const fuellung = (k, belegt) => (k.teile.length ? anteileBalken(k.teile, k.plaetze) : `<i style="width:${Math.min(100, (belegt / k.plaetze) * 100)}%"></i>`);
    if (gross && zeilen.length <= 3) return `<div class="st-felder n${zeilen.length}">${zeilen.map((k) => {
      const geplant = s.status === "geplant", belegt = geplant ? 0 : k.belegt, frei = Math.max(0, k.plaetze - belegt);
      const zahl = geplant ? k.plaetze : frei || "Voll";
      const wort = geplant ? "Plätze" : frei ? "frei" : k.warteliste ? `${k.warteliste} ${k.warteliste === 1 ? "wartet" : "warten"}` : "";
      const spur = k.plaetze > 60 ? `<span class="st-spur voll">${fuellung(k, belegt)}</span>` : `<span class="st-startfeld" style="--sp:${Math.ceil(k.plaetze / Math.ceil(k.plaetze / [20, 15, 12][zeilen.length - 1]))}">${Array.from({ length: k.plaetze }, (_, i) => `<i${i < belegt ? ` class="an"${platzFarbe(k.teile, i)}` : ""}></i>`).join("")}</span>`;
      return `<div style="--k:${k.farbe}" role="img" aria-label="${esc(k.name)}: ${belegt} von ${k.plaetze} Plätzen belegt${k.warteliste ? `, ${k.warteliste} auf der Warteliste` : ""}${k.teile.length ? `, davon ${esc(anteileText(k.teile))}` : ""}">${kopf(k)}<span class="st-frei"><strong>${zahl}</strong> ${wort}${anteileHtml(k.teile)}</span>${spur}</div>`;
    }).join("")}</div>`;
    return `<div class="st-sitze">${zeilen.map((k) => {
      const frei = Math.max(0, k.plaetze - k.belegt);
      const text = s.status === "geplant" ? `${k.plaetze} Plätze` : frei ? `${frei} frei` : `voll${k.warteliste ? `, ${k.warteliste} ${k.warteliste === 1 ? "wartet" : "warten"}` : ""}`;
      // Sehr große Felder als durchgehender Balken, einzelne Plätze wären dort nicht mehr zu erkennen
      const spur = k.plaetze > 45 ? `<span class="st-spur voll">${fuellung(k, k.belegt)}</span>` : `<span class="st-spur">${Array.from({ length: k.plaetze }, (_, i) => `<i${i < k.belegt ? ` class="an"${platzFarbe(k.teile, i)}` : ""}></i>`).join("")}</span>`;
      return `<div${kopf(k) ? "" : ' class="ohne-name"'} style="--k:${k.farbe}" role="img" aria-label="${esc(k.name)}: ${k.belegt} von ${k.plaetze} Plätzen belegt${k.warteliste ? `, ${k.warteliste} auf der Warteliste` : ""}${k.teile.length ? `, davon ${esc(anteileText(k.teile))}` : ""}">${kopf(k)}${spur}<em${frei ? "" : ' class="voll"'}>${text}</em>${anteileHtml(k.teile)}</div>`;
    }).join("")}</div>`;
  }

  const eigenerStand = (s) => (fahrerStand && fahrerStand.angemeldet && (fahrerStand.serien || []).find((x) => x.id === s.id)) || null;
  const kurzStrecke = (r) => String(r.strecke || r.titel || "").split(" · ")[0];
  const tagText = (r) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(r.datum || ""); return m ? `${WOCHENTAGE[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()].replace(".", "")}, ${m[3]}.${m[2]}.` : ""; };

  // n: nächstes Rennen der Serie, live: läuft gerade
  function serienKarte(s, n, live) {
    const eigen = eigenerStand(s);
    // Stehen die Klassen schon bei den Startplätzen, reicht oben die Zahl der Fahrer.
    const plaetze = sitze(s, n);
    const klassen = s.ohneKlassen ? "" : (s.klassen || []).map((k) => `<span class="liga-klassenchip ${farbe(k)}">${esc(k.name)}</span>`).join("");
    const ch = live ? '<span class="liga-status-chip klein s-laeuft">Live</span>' : statusPill(s);
    return stKachel({
      id: `serie-${s.id}`, farbe: farbeSerie(s), bild: kartenBild(s), titel: s.name, link: serienLink(s), text: s.beschreibung,
      chips: `${artBadge(s.typ)}${katBadge(s.kategorie)}${fahrzeugChip(s)}${klassen}${privatPill(s)}${ch}${streamBadge(s)}`,
      partner: serienPartner(s),
      daten: [["Umfang", s.typ === "event" ? "Einzelrennen" : s.rennenGesamt ? `${s.rennenGesamt} Rennen` : ""], ["Angemeldet", angemeldetText(s.id, !plaetze.includes("st-anteile"))], [live ? "Läuft gerade" : "Nächstes Rennen", n ? [live ? "" : [tagText(n), n.startzeit].filter(Boolean).join(" "), kurzStrecke(n)].filter(Boolean).join(", ") : "Termine folgen", true]],
      plaetze,
      aktion: `${serienAktion(s)}<a class="liga-mini zweit" href="${serienLink(s)}">${s.typ === "event" ? "Infos" : hatErgebnis(s) ? "Tabelle" : "Details"}</a>`,
    });
  }

  const ablaufText = (r) => [r.training && `Training ${r.training}`, r.qualifying && `Quali ${r.qualifying}`, r.renndauer && `Rennen ${r.renndauer}`].filter(Boolean).join(" · ");
  const kmText = (km) => (km ? `${(+km).toFixed(1).replace(".", ",")} km` : "");

  // Startfeld der Season-Vorschau: belegte Plätze groß, darunter ein Balken je Fahrzeugklasse (Grenzen aus dem Cockpit).
  // Ohne Klassengrenzen zählt die Startplatz-Zahl der Rennen, ohne beides nur die Zahl der Anmeldungen.
  function startfeldHtml(s, eigene) {
    const z = anmeldeZahlen[s.id] || {};
    const grenzen = ((s.fahrzeugklassen || []).length > 1 && s.klassenPlaetze) || {};
    const fz = s.fahrzeugklassen || [];
    const begrenzt = fz.filter((k) => grenzen[k] > 0);
    const alleBegrenzt = fz.length > 0 && begrenzt.length === fz.length;
    const plaetzeRennen = Math.max(0, ...eigene.map((r) => +r.plaetze || 0));
    const season = seasonPlaetze(s);
    const gesamt = season ? season.plaetze : alleBegrenzt ? begrenzt.reduce((t, k) => t + grenzen[k], 0) : plaetzeRennen;
    const belegung = z.belegung || {};
    const belegt = season ? season.belegt : Object.keys(belegung).length ? Object.values(belegung).reduce((t, b) => t + (b.belegt || 0), 0) : z.gesamt || 0;
    const warten = season ? season.warteliste : Object.values(belegung).reduce((t, b) => t + (b.warteliste || 0), 0);
    const vorAnmeldung = s.status === "geplant";
    const zahl = vorAnmeldung
      ? (gesamt ? `<b>${gesamt}</b><span>Startplätze</span>` : "")
      : `<b>${belegt}</b><span>${gesamt ? `von ${gesamt} Plätzen belegt` : "Fahrer angemeldet"}${warten ? ` · ${warten} auf der Warteliste` : ""}</span>`;
    // Gesamtbalken in Klassenfarben, nur wenn jede Klasse eine Grenze hat (sonst fehlt die Summe)
    const teile = !vorAnmeldung && season ? klassenAnteile(s, season.klassen) : [];
    const balken = teile.length
      ? `<div class="liga-season-balken" aria-hidden="true">${anteileBalken(teile, gesamt)}</div>${anteileHtml(teile)}`
      : !vorAnmeldung && alleBegrenzt && fz.length > 1
      ? `<div class="liga-season-balken" aria-hidden="true">${begrenzt.map((k) => `<i style="--k:${window.LigaKarte.fahrzeugFarbe(k)};width:${Math.min(100, ((belegung[k] || {}).belegt || 0) / gesamt * 100)}%"></i>`).join("")}</div>`
      : "";
    return `${zahl ? `<p class="liga-season-zahl">${zahl}</p>` : ""}${balken}${plaetzeHtml(s, true)}`;
  }

  // Reiter im Starterfeld (nur am Handy sichtbar): zeigt die gewählte Klasse.
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sf-reiter]");
    if (!b) return;
    const box = b.closest(".liga-sf-klapp");
    box.querySelectorAll("[data-sf-reiter]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    box.querySelectorAll("[data-sf-klasse]").forEach((x) => x.classList.toggle("aktiv", x.dataset.sfKlasse === b.dataset.sfReiter));
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sf-sort]");
    if (!b) return;
    const box = b.closest(".liga-sf-klapp");
    box.querySelectorAll("[data-sf-sort]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    box.querySelector(".liga-sf").dataset.sortierung = b.dataset.sfSort;
  });

  // Starterfeld während der Anmeldung: je Fahrzeugklasse eine Spalte mit Startnummer, Land, Name und Fahrzeug.
  // Sortierbar nach Startnummer oder gruppiert nach Fahrzeug; mit Wertungsklassen trägt jeder Fahrer seine Klasse.
  function starterfeldHtml(s, feld) {
    const kp = ((s.fahrzeugklassen || []).length > 1 && s.klassenPlaetze) || {};
    const wks = !s.ohneKlassen && (s.klassen || []).length > 1 ? s.klassen : [];
    const wkVon = (id) => wks.find((k) => k.id === id);
    const wkChip = (f) => {
      if (!wks.length) return "";
      const k = wkVon(f.wk);
      return k ? `<span class="liga-klassenchip ${window.LigaKarte.klassenFarbe(k)} liga-sf-wk">${esc(k.name)}</span>` : `<span class="liga-sf-wk offen" title="${feld.wertung === "sichtung" ? "Einstufung nach der Sichtung" : "Wird von der Rennleitung eingestuft"}">offen</span>`;
    };
    const zeile = (f, mitModell = true) => {
      const name = f.pid ? `<a href="/fahrer?id=${encodeURIComponent(f.pid)}">${esc(f.name)}</a>` : esc(f.name);
      return `<li class="${f.warteliste ? "warte" : ""}"><span class="liga-sf-nr">${f.nummer ? `#${esc(f.nummer)}` : "–"}</span><span class="liga-sf-name">${f.land && window.LigaFlaggen ? window.LigaKarte.flagge(f.land) : ""}<b>${name}</b>${mitModell && f.modell ? `<small>${esc(f.modell)}</small>` : ""}</span>${wkChip(f)}${f.warteliste ? `<span class="liga-sf-warte" title="Platz ${f.warteliste} auf der Warteliste">WL ${f.warteliste}</span>` : ""}</li>`;
    };
    // Nach Fahrzeug: beliebteste Modelle zuerst, darin nach Startnummer; die Warteliste bleibt getrennt am Ende.
    const nachFahrzeug = (fahrer) => {
      const fest = fahrer.filter((f) => !f.warteliste);
      const gruppen = new Map();
      fest.forEach((f) => { const m = f.modell || "Noch kein Fahrzeug gewählt"; if (!gruppen.has(m)) gruppen.set(m, []); gruppen.get(m).push(f); });
      const liste = [...gruppen].sort((a, b) => b[1].length - a[1].length || (a[0] === "Noch kein Fahrzeug gewählt") - (b[0] === "Noch kein Fahrzeug gewählt") || a[0].localeCompare(b[0], "de"));
      const wl = fahrer.filter((f) => f.warteliste);
      return liste.map(([m, fs]) => `<li class="liga-sf-gruppe"><span>${esc(m)}</span><small>${fs.length}</small></li>${fs.map((f) => zeile(f, false)).join("")}`).join("")
        + (wl.length ? `<li class="liga-sf-gruppe wl"><span>Warteliste</span><small>${wl.length}</small></li>${wl.map((f) => zeile(f)).join("")}` : "");
    };
    const klassen = feld.klassen.map((k, i) => {
      const fest = k.fahrer.filter((f) => !f.warteliste);
      const farbe = k.klasse ? window.LigaKarte.fahrzeugFarbe(k.klasse) : "var(--red)";
      // Mit Wertungsklassen: wie viele Fahrer je Wertungsklasse in dieser Fahrzeugklasse
      const verteilung = wks.length ? wks.map((w) => [w, fest.filter((f) => f.wk === w.id).length]).filter(([, n]) => n).map(([w, n]) => `${n} ${esc(w.name)}`).concat(fest.some((f) => !wkVon(f.wk)) ? [`${fest.filter((f) => !wkVon(f.wk)).length} offen`] : []).join(" · ") : "";
      return { k, i, fest: fest.length, farbe, verteilung, name: esc(k.klasse || "Fahrer"), stand: `${fest.length}${kp[k.klasse] > 0 ? ` / ${kp[k.klasse]}` : ""}` };
    });
    const warten = feld.klassen.reduce((t, k) => t + k.fahrer.filter((f) => f.warteliste).length, 0);
    // Zugeklappt zeigt die Kopfzeile nur die Belegung je Klasse; am Handy wählt man die Klasse über Reiter.
    const chips = klassen.map((x) => `<span class="liga-sf-chip" style="--k:${x.farbe}"><b>${x.name}</b>${x.stand}</span>`).join("");
    const reiter = klassen.length > 1 ? `<div class="liga-sf-reiter" role="tablist">${klassen.map((x) => `<button type="button" role="tab" data-sf-reiter="${x.i}" aria-selected="${x.i === 0}" style="--k:${x.farbe}">${x.name} <small>${x.fest}</small></button>`).join("")}</div>` : "";
    const sortierung = `<div class="liga-sf-sort" role="group" aria-label="Sortierung"><span>Sortieren</span><button type="button" data-sf-sort="nummer" aria-pressed="true">Startnummer</button><button type="button" data-sf-sort="fahrzeug" aria-pressed="false">Fahrzeug</button></div>`;
    const hinweisWk = !wks.length ? "" : feld.wertung === "irating" ? " Die Wertungsklasse ergibt sich aus dem iRating und ist bis zum ersten Rennen vorläufig." : feld.wertung === "sichtung" ? " Die Wertungsklasse steht nach der Sichtung fest, bis dahin steht „offen“." : " Die Wertungsklasse legt die Rennleitung fest, bis dahin steht „offen“.";
    return `<details class="liga-sf-klapp"><summary><span class="liga-sf-chips">${chips}${warten ? `<span class="liga-sf-chip wl">${warten} Warteliste</span>` : ""}</span><span class="liga-sf-auf"><span class="zu">Fahrer anzeigen</span><span class="offen">Zuklappen</span></span></summary>${sortierung}${reiter}<div class="liga-sf" data-sortierung="nummer">${klassen.map((x) => `<section class="liga-sf-klasse${x.i === 0 ? " aktiv" : ""}" data-sf-klasse="${x.i}" style="--k:${x.farbe}"><h3><span>${x.name}</span><small>${x.stand}</small></h3>${x.verteilung ? `<p class="liga-sf-verteilung">${x.verteilung}</p>` : ""}<ol class="nach-nummer">${x.k.fahrer.map((f) => zeile(f)).join("")}</ol><ol class="nach-fahrzeug">${nachFahrzeug(x.k.fahrer)}</ol></section>`).join("")}</div><p class="liga-hinweis">Fahrzeuge wie bei der Anmeldung gewählt. „WL“ heißt Warteliste: Wird ${s.startplaetze > 0 ? "" : "in der Klasse "}ein Platz frei, rückt der Nächste automatisch nach.${hinweisWk}</p></details>`;
  }


  // Rennkarte im Kalender der Season-Vorschau: Streckenbild, Strecke mit Land und Länge, Termin und Klassen.
  // gemeinsam: Werte, die schon oben in der Season-Karte stehen und hier nur bei Abweichung erscheinen.
  function rennKarte(r, s, i, gemeinsam) {
    const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(r.datum || "");
    const tag = d ? `${WOCHENTAGE[new Date(Date.UTC(+d[1], +d[2] - 1, +d[3])).getUTCDay()]} ${d[3]}.${d[2]}.` : "";
    const zeit = r.startzeit && r.startzeit !== gemeinsam.start ? `${r.startzeit} Uhr` : "";
    // Mit Datum steht der Termin groß im Bild, unten nur noch eine abweichende Startzeit. Ohne Datum unten „Termin folgt“.
    const termin = d ? zeit : `Termin folgt${zeit ? ` · ${zeit}` : ""}`;
    const datumBlock = d ? `<span class="liga-rk-datum"><small>${esc(tag.split(" ")[0].replace(".", ""))}</small><b>${d[3]}</b><small>${esc(MONATE[+d[2] - 1])}</small></span>` : "";
    const istNaechstes = r.id && r.id === gemeinsam.naechstes;
    const info = r.streckenInfo || {};
    const name = String(r.strecke || "").split(" · ")[0];
    const variante = info.variante || String(r.strecke || "").split(" · ").slice(1).join(" · ");
    const flagge = info.land && window.LigaFlaggen ? window.LigaKarte.flagge(info.land) : "";
    // Den Streckennamen nur nennen, wenn er nicht schon im Titel steht („Rennen 1 · Spa-Francorchamps“)
    const imTitel = name.split(/\s+/).some((w) => w.length > 4 && String(r.titel || "").toLowerCase().includes(w.toLowerCase()));
    const zeile = [imTitel ? "" : name, info.land && window.LigaFlaggen ? window.LigaFlaggen.name(info.land) : "", variante, kmText(info.laengeKm)].filter(Boolean).map(esc).join(" · ");
    // Fahrzeuge: eigene Angabe am Rennen geht vor, sonst gelten die Klassen der Season
    const fz = s.fahrzeugklassen || [];
    const eigeneFz = String(r.fahrzeuge || "").trim();
    const klassen = eigeneFz ? fz.filter((k) => eigeneFz.toLowerCase().includes(k.toLowerCase())) : fz;
    // Nummer aus dem Titel („Rennen 2 · …“), damit sie auch stimmt, wenn ein Rennen ohne Termin ans Ende rutscht
    const nr = +((/^(?:runde|rennen|lauf|round|race)\s*(\d{1,2})\b/i.exec(String(r.titel || "")) || [])[1] || 0) || i + 1;
    const extra = [ablaufText(r) !== gemeinsam.ablauf ? ablaufText(r) : "", r.wetter && r.wetter !== gemeinsam.wetter ? r.wetter : ""].filter(Boolean);
    // Hintergrund des Bildbereichs: leichtes Leuchten in den Klassenfarben
    const glanz = klassen.map((k, j) => `radial-gradient(circle at ${klassen.length > 1 ? 15 + (70 * j) / (klassen.length - 1) : 50}% 120%, color-mix(in srgb, ${window.LigaKarte.fahrzeugFarbe(k)} 22%, transparent), transparent 55%)`).join(",");
    // Kommende Rennen: Die ganze Karte führt zum Rennen im Fahrerbereich
    const ziel = d && String(r.datum) >= heute && r.status !== "abgesagt";
    return `<article class="liga-rk${ziel ? " klickbar" : ""}${r.streckenBild ? " mit-bild" : ""}${istNaechstes ? " naechstes" : d && String(r.datum) < heute ? " vorbei" : ""}">
      <div class="liga-rk-bild"${glanz ? ` style="--glanz:${glanz}"` : ""}>${istNaechstes ? '<span class="liga-rk-naechstes">Nächstes Rennen</span>' : ""}${r.streckenBild ? `<img src="api/liga?r=bild&k=${encodeURIComponent(r.streckenBild.k)}&v=${encodeURIComponent(r.streckenBild.v)}" alt="Streckenkarte ${esc(name)}" loading="lazy">` : ""}<span class="liga-rk-nr" aria-hidden="true">${String(nr).padStart(2, "0")}</span>${datumBlock}</div>
      ${klassen.length ? `<div class="liga-rk-streifen" aria-hidden="true">${klassen.map((k) => `<i style="--k:${window.LigaKarte.fahrzeugFarbe(k)}"></i>`).join("")}</div>` : ""}
      <div class="liga-rk-text">
        <h3>${ziel ? `<a href="/fahrerbereich?rennen=${encodeURIComponent(r.id)}" data-termin aria-label="${esc(r.titel || name)}, im Fahrerbereich öffnen">${esc(r.titel || name)}</a>` : esc(r.titel || name)}</h3>
        ${zeile ? `<p class="liga-rk-strecke">${flagge}<span>${zeile}</span></p>` : ""}
        ${extra.length ? `<p class="liga-rk-extra">${extra.map(esc).join(" · ")}</p>` : ""}
        <div class="liga-rk-fuss">${ziel ? '<span class="liga-rk-mehr" aria-hidden="true">Zum Rennen →</span>' : ""}${termin ? `<span class="liga-rk-termin${d ? "" : " offen"}">${esc(termin)}</span>` : ""}${r.sichtung ? '<span class="liga-rk-tag">Sichtung</span>' : ""}<span class="liga-rk-klassen">${esc(eigeneFz || klassen.join(" · "))}</span></div>
        ${r.status !== "abgesagt" && String(r.datum || "") >= heute ? window.LigaKarte.streamPill(window.LigaKarte.stream(r, s)) : ""}
      </div>
    </article>`;
  }

  const WOCHENTAGE = ["So.", "Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa."];

  /* ---------- Titelbereich der Übersicht: je Liga oder Event ein Reiter mit dem nächsten Rennen ---------- */
  // „1 h 30 min“, „45 min“ oder „90“ in Minuten; Runden und andere Angaben ergeben 0 (unbekannt)
  const minuten = (text) => { const t = String(text || "").toLowerCase().replace(",", "."); if (/runde|lap/.test(t)) return 0; const h = /([\d.]+)\s*(?:h|std)/.exec(t), m = /(\d+)\s*(?:m|$)/.exec(t); return Math.round((h ? +h[1] * 60 : 0) + (m ? +m[1] : 0)); };
  // Die Startzeit ist der Beginn des Trainings. Ohne bekannte Renndauer gelten drei Stunden.
  const endeMs = (r) => { const t = startMs(r); return t === null ? null : t + (minuten(r.renndauer) ? minuten(r.training) + minuten(r.qualifying) + minuten(r.renndauer) : 180) * 6e4; };
  const istLive = (r) => { const t = startMs(r); return t !== null && t <= Date.now() && Date.now() < endeMs(r); };
  const uhrzeit = (ms) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

  function ablaufLeiste(r) {
    const teile = [["Training", r.training], ["Quali", r.qualifying], ["Rennen", r.renndauer]].filter(([, d]) => d && !/^0\b/.test(d));
    if (!teile.length) return "";
    let t = startMs(r);
    return `<div class="st-ablauf">${teile.map(([name, d]) => {
      const kopf = t === null ? d : uhrzeit(t);
      t = t !== null && minuten(d) ? t + minuten(d) * 6e4 : null;
      return `<div${name === "Rennen" ? ' class="rennen"' : ""}><b>${esc(kopf)}</b>${name}</div>`;
    }).join("")}</div>`;
  }

  // Hauptknopf im Titelbereich. Klasse und Fahrzeug wählt man in der Kachel weiter unten, dort ist Platz dafür.
  function heldKnopf(s, r, live) {
    const eigen = eigenerStand(s);
    const st = live && window.LigaKarte.stream(r, s);
    if (st) return `<a class="st-knopf" href="${esc(st.link)}" target="_blank" rel="noopener">Stream ansehen</a>`;
    if (eigen && eigen.ich) return r ? `<a class="st-knopf" href="/fahrerbereich?rennen=${encodeURIComponent(r.id)}">Zum Rennen</a>` : "";
    if (eigen && eigen.anfrage) return '<span class="st-stand">Anfrage gestellt</span>';
    if (s.status === "geplant") return '<span class="st-stand">Anmeldung folgt</span>';
    if (s.anmeldungOffen === false) return '<span class="st-stand">Anmeldung geschlossen</span>';
    const text = s.aufAnfrage ? "Beitritt anfragen" : seasonVoll(s) ? "Auf die Warteliste" : "Jetzt anmelden";
    if (!fahrerStand || !fahrerStand.angemeldet) return `<a class="st-knopf" href="/api/discord-login?ziel=liga">${text}</a>`;
    if (!fahrerStand.fahrer.profil) return `<a class="st-knopf" href="/fahrerbereich">${text}</a>`;
    return `<a class="st-knopf" href="/liga#serie-${encodeURIComponent(s.id)}" data-sprung="serie-${esc(s.id)}">${text}</a>`;
  }

  // eintraege: [{ s, r, live }], laufende zuerst, dann nach Termin. r fehlt, solange keine Termine feststehen.
  function titelbereich(eintraege) {
    const kopfBereich = document.querySelector(".liga-kopf");
    const max = eintraege.length > 5 ? 4 : 5;
    const reiter = eintraege.slice(0, max), rest = eintraege.length - reiter.length;
    const oben = ({ s, r, live }) => (live ? "Live" : r ? [tagText(r), r.startzeit].filter(Boolean).join(" ") || "Termin folgt" : STATUS[s.status] || "");
    const unten = ({ s, r }) => { const e = eigenerStand(s); return e && e.ich ? (e.warteliste ? "Warteliste" : "Du fährst mit") : r ? kurzStrecke(r) : "Termine folgen"; };
    // Der Partner der ganzen DSRS steht über den Seasons, in einer eigenen Zeile, die beim Wechsel der Reiter stehen bleibt.
    const dsrs = dsrsPartner();
    kopfBereich.querySelector(".wrap").outerHTML = `${dsrs ? `<div class="wrap st-dsrs">${partnerZeile("Supported by", dsrs)}</div>` : ""}<div class="wrap st-kopf"><h1 class="st-seite">Darkline Simracing Series: Ligen und Events</h1><div id="st-text" aria-live="polite"></div></div>
      <div class="wrap">${eintraege.length > 1 ? `<div class="st-reiter" role="tablist" aria-label="Laufende Ligen und Events">${reiter.map((e, i) => `<button type="button" role="tab" id="st-r${i}" aria-controls="st-dock" class="${farbeSerie(e.s)}" data-i="${i}"><span class="wann${e.live ? " live" : ""}">${esc(oben(e))}</span><b>${esc(e.s.name)}</b><span>${esc(unten(e))}</span></button>`).join("")}${rest > 0 ? `<a class="mehr" href="/liga#ligen" data-sprung="ligen"><b>${rest} weitere</b><span>Alle Ligen und Events</span></a>` : ""}</div>` : ""}
      <div class="st-dock" id="st-dock"${eintraege.length > 1 ? ' role="tabpanel"' : ""}></div></div>`;
    const tabs = [...kopfBereich.querySelectorAll("[role=tab]")];
    const zeigen = (i) => {
      const { s, r, live } = reiter[i];
      FARBEN.forEach((f) => kopfBereich.classList.remove(`s-${f}`));
      kopfBereich.classList.add(farbeSerie(s));
      titelbild(artBanner(s) || kartenBild(s));
      // „Rennen 1 · Spa-Francorchamps“: die Strecke steht schon darüber, hier zählt nur der Teil davor
      const lauf = r && r.titel ? (r.strecke ? String(r.titel).split(" · ")[0] : r.titel) : "";
      const wann = !r ? "Termine folgen" : live ? lauf ? `${lauf}, läuft gerade` : "Läuft gerade" : [lauf, tagText(r) ? `${tagText(r)}${r.startzeit ? ` um ${r.startzeit} Uhr` : ""}` : "Termin folgt"].filter(Boolean).join(", ");
      const st = r && !live && window.LigaKarte.stream(r, s);
      const lang = s.name.length > 34 ? " sehr-lang" : s.name.length > 20 ? " lang" : "";
      $("st-text").innerHTML = `<div class="st-art">${live ? '<span class="st-live">Live</span>' : ""}<span>${s.typ === "event" ? "Event" : "Liga"}, ${esc(window.LigaKarte.KATEGORIEN[s.kategorie] || "Sports Car")}</span></div><h2 class="st-name${lang}"><a href="${serienLink(s)}">${esc(s.name)}</a></h2>${r ? `<p class="st-ort">${esc(kurzStrecke(r))}</p>` : ""}<p class="st-wann">${esc(wann)}${st ? `, live auf ${st.plattform === "youtube" ? "YouTube" : "Twitch"}` : ""}</p>${serienPartner(s, "kopf")}`;
      const start = r ? startMs(r) : null;
      const z = anmeldeZahlen[s.id] || {};
      const plaetze = sitze(s, r, true);
      const karte = r && r.streckenBild ? `<div class="st-strecke"><img src="${esc(eigenesBild(r.streckenBild.k, r.streckenBild.v))}" alt="Streckenkarte ${esc(kurzStrecke(r))}"></div>` : "";
      const uhr = live ? `<p class="st-titel">Gerade auf der Strecke</p><div class="st-uhr"><span><b>${z.gesamt || "Live"}</b>${z.gesamt ? "<small>gemeldete Fahrer</small>" : ""}</span></div>`
        : start !== null ? `<p class="st-titel">Start in</p><div class="st-uhr" data-countdown="${start}"></div>`
        : `<p class="st-titel">Start</p><div class="st-uhr"><span><b class="text">${r && r.datum ? "Uhrzeit folgt" : "Termin folgt"}</b></span></div>`;
      $("st-dock").classList.toggle("ohne-karte", !karte);
      $("st-dock").innerHTML = `${karte}<div>${uhr}${r ? ablaufLeiste(r) : ""}</div><div><p class="st-titel">${plaetze ? "Startplätze" : "Angemeldet"}</p>${plaetze || `<div class="st-uhr"><span><b>${z.gesamt || 0}</b><small>Fahrer</small></span></div>`}</div><div class="st-knoepfe">${heldKnopf(s, r, live)}<a class="st-knopf zweit" href="${serienLink(s)}">${s.typ === "event" ? "Zum Event" : "Zur Liga"}</a></div>`;
      if (tabs.length) $("st-dock").setAttribute("aria-labelledby", `st-r${i}`);
      tabs.forEach((t, k) => { t.setAttribute("aria-selected", String(k === i)); t.tabIndex = k === i ? 0 : -1; });
      countdown();
    };
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => zeigen(i));
      t.addEventListener("keydown", (e) => {
        const ziel = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
        if (ziel === undefined) return;
        e.preventDefault(); zeigen(ziel); tabs[ziel].focus();
      });
    });
    zeigen(0);
    setInterval(countdown, 30000);
  }

  /* ---------- Rennkalender über alle Serien, mit Filter ---------- */
  const KALENDER_ZEILEN = 8;
  function kalender(termine) {
    const mehrere = new Set(termine.map((x) => x.s.id)).size > 1;
    const eigene = termine.some((x) => (eigenerStand(x.s) || {}).ich);
    const filter = [["alle", "Alle", () => true], ["ligen", "Ligen", (x) => x.s.typ !== "event"], ["events", "Events", (x) => x.s.typ === "event"], ["meine", "Meine Rennen", (x) => !!(eigenerStand(x.s) || {}).ich]]
      .filter(([id]) => id === "alle" || (id === "meine" ? eigene : termine.some((x) => (x.s.typ === "event") === (id === "events"))));
    einfuegen(`<section class="sheet" id="kalender"><div class="wrap"><div class="doc-head"><h2 class="wide">Rennkalender</h2>${mehrere && filter.length > 2 ? `<div class="st-filter" role="group" aria-label="Kalender filtern">${filter.map(([id, t]) => `<button type="button" data-filter="${id}" aria-pressed="${id === "alle"}">${t}</button>`).join("")}</div>` : ""}</div><div class="liga-abschnitt-inhalt" id="st-termine"></div></div></section>`);
    let aktiv = "alle", alle = false;
    const stand = ({ s, r, live }) => {
      const e = eigenerStand(s) || {};
      if (live) return ["Live", "live"];
      if (e.ich) return e.warteliste ? ["Warteliste", "warten"] : ["Gemeldet", "ja"];
      if (e.anfrage) return ["Angefragt", "warten"];
      if (s.status === "geplant") return ["Folgt", ""];
      return s.anmeldungOffen === false ? ["Geschlossen", ""] : s.aufAnfrage ? ["Auf Anfrage", ""] : ["Offen", ""];
    };
    const zeichne = () => {
      const liste = termine.filter(filter.find(([id]) => id === aktiv)[2]);
      const sichtbar = alle ? liste : liste.slice(0, KALENDER_ZEILEN);
      $("st-termine").innerHTML = `${sichtbar.map((x) => { const [text, art] = stand(x), st = window.LigaKarte.stream(x.r, x.s); return `<a class="st-termin ${farbeSerie(x.s)}" href="${(eigenerStand(x.s) || {}).ich ? `/fahrerbereich?rennen=${encodeURIComponent(x.r.id)}` : serienLink(x.s)}"><span class="tag">${esc(tagText(x.r) || "Folgt")}</span><span class="serie">${esc(x.s.name)}</span><span class="ort">${esc(kurzStrecke(x.r))}${x.r.sichtung ? "<small>Sichtung</small>" : ""}${st ? `<small>${st.plattform === "youtube" ? "YouTube" : "Twitch"}</small>` : ""}</span><span class="zeit">${x.r.startzeit ? `${esc(x.r.startzeit)} Uhr` : ""}</span><span class="stand ${art}">${text}</span></a>`; }).join("")}${liste.length > sichtbar.length ? `<button type="button" class="st-mehr">${liste.length - sichtbar.length} weitere ${liste.length - sichtbar.length === 1 ? "Termin" : "Termine"} zeigen</button>` : ""}`;
    };
    $("kalender").addEventListener("click", (e) => {
      const b = e.target.closest("[data-filter]");
      if (b) { aktiv = b.dataset.filter; alle = false; document.querySelectorAll("[data-filter]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); zeichne(); }
      if (e.target.closest(".st-mehr")) { const ab = document.querySelectorAll(".st-termin").length; alle = true; zeichne(); document.querySelectorAll(".st-termin")[ab].focus(); }
    });
    zeichne();
  }

  // Community-Rennen: von Fahrern veranstaltet, zählen nicht für die Seasons. Angemeldet wird im Fahrerbereich.
  const communityLink = (c) => `/fahrerbereich?rennen=${encodeURIComponent(c.rennen)}`;
  const communityBild = (c) => (c.banner ? eigenesBild(`community-${c.id}`, c.banner) : window.LigaKarte.banner(c));
  const communityIrating = (c) => (c.iratingMin != null && c.iratingMax != null ? `iRating ${c.iratingMin} bis ${c.iratingMax}` : c.iratingMin != null ? `iRating ab ${c.iratingMin}` : c.iratingMax != null ? `iRating bis ${c.iratingMax}` : "");
  function communityKarte(c) {
    const start = new Date(c.start);
    const wann = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(start);
    const bedingungen = [communityIrating(c), c.art === "team" ? "nur mit Liga-Team" : "", c.zugang === "freigabe" ? "Veranstalter gibt frei" : ""].filter(Boolean).join(" · ") || "offen für alle";
    const text = c.beschreibung.length > 180 ? `${c.beschreibung.slice(0, 177).trim()} …` : c.beschreibung;
    return stKachel({
      farbe: "s-gelb", matt: c.abgesagt, bild: communityBild(c), titel: c.titel, link: communityLink(c), text,
      chips: `<span class="liga-art event">Community</span>${katBadge(c.kategorie)}${c.sponsored ? '<span class="liga-pill farbig">★ Darkline Sponsored</span>' : ""}<span class="liga-pill">${c.art === "team" ? "Teamrennen" : "Einzelrennen"}</span>${c.abgesagt ? '<span class="liga-pill farbig">Abgesagt</span>' : ""}`,
      daten: [["Termin", `${wann} Uhr`], ["Strecke", `${c.strecke} · ${c.fahrzeugklasse}`], ["Ablauf", [c.training ? `Training ${c.training} min` : "", c.qualiDauer ? `Quali ${c.qualiDauer} min` : c.quali ? "mit Quali" : "", `Rennen ${c.dauer} min`].filter(Boolean).join(" · ")], ["Veranstalter", `${c.veranstalter}${c.nummer ? ` #${c.nummer}` : ""}`], ["Teilnahme", `${c.plaetze} Plätze · ${bedingungen}`]],
      aktion: c.abgesagt ? '<span class="liga-zu">Abgesagt</span>' : `<a class="liga-melden" href="${communityLink(c)}">${c.zugang === "freigabe" ? "Teilnahme anfragen" : "Zum Rennen"}</a>`,
    });
  }

  // Ergebnisse der letzten Community-Rennen: Podium auf der Karte, das ganze Ergebnis zum Aufklappen
  const podium3 = (p) => (p === 1 ? "p1" : p === 2 ? "p2" : p === 3 ? "p3" : "");
  const fahrerName = (f) => (f.pid ? `<a href="/fahrer?id=${encodeURIComponent(f.pid)}">${esc(f.name)}</a>` : esc(f.name));
  function communityErgebnisKarte(e) {
    const team = e.art === "team";
    const name = (z) => (team ? `<b>${esc(z.ligaTeam ? z.ligaTeam.name : z.name)}</b><small class="liga-team-fahrer">${z.fahrer.map(fahrerName).join(", ")}${z.weitere ? ` + ${z.weitere} weitere` : ""}</small>` : fahrerName(z.fahrer[0]));
    const abstand = (z, i) => (z.dsq ? "DSQ" : i === 0 ? `${z.runden} Runden` : z.abstand === null ? "überrundet" : `+${((z.abstand + z.strafe * 10000) / 10000).toFixed(3).replace(".", ",")} s`);
    const mehrklassen = new Set(e.zeilen.map((z) => z.klasse)).size > 1;
    const zeilen = e.zeilen.map((z, i) => `<tr${zeilenKlasse(null, null, null, z.dsq ? 0 : z.platz)}><td><span class="liga-pos ${podium3(z.platz)}"><b>${z.platz || "–"}</b></span></td><td class="umbruch">${name(z)}</td>${mehrklassen ? `<td>${esc(z.klasse)}</td>` : ""}<td class="zahl">${esc(abstand(z, i))}${z.strafe ? ` <small>(+${z.strafe} s Strafe)</small>` : ""}</td><td class="zahl">${z.besteRunde ? rundenzeit(z.besteRunde) : "–"}</td><td class="zahl">${z.incidents}</td></tr>`).join("");
    const podium = e.zeilen.filter((z) => z.platz && z.platz <= 3).map((z) => `<li class="p${z.platz}"><em>${z.platz}</em>${team ? esc(z.ligaTeam ? z.ligaTeam.name : z.name) : fahrerName(z.fahrer[0])}</li>`).join("");
    const wann = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(e.start));
    return `<article class="liga-ausgabe">
      <header><b>${esc(e.titel)}</b>${e.stand === "vorlaeufig" ? VORLAEUFIG : ""}</header>
      <p class="liga-hinweis">${esc(`${wann} · ${e.strecke} · ${e.fahrzeugklasse} · von ${e.veranstalter}`)}${e.sponsored ? " · ★ Darkline Sponsored" : ""}</p>
      <ol>${podium}</ol>
      <details><summary>Ganzes Ergebnis (${e.zeilen.length})</summary><div class="liga-scroll k-ges" tabindex="0" role="region" aria-label="Ergebnis ${esc(e.titel)}"><table class="liga-tabelle"><thead><tr><th>Pos</th><th>${team ? "Team" : "Fahrer"}</th>${mehrklassen ? "<th>Klasse</th>" : ""}<th class="zahl">Abstand</th><th class="zahl">Beste Runde</th><th class="zahl">Inc</th></tr></thead><tbody>${zeilen}</tbody></table></div></details>
    </article>`;
  }
  const communityErgebnisAbschnitt = (liste) => (liste && liste.length ? einfuegen(abschnitt("Community-Ergebnisse", "Letzte Rennen", "Ergebnisse der Community-Rennen. Sie zählen nicht für die Seasons. Bei Stewarding durch Darkline bleibt ein Ergebnis bis zum Ende der Protestfrist vorläufig.", `<div class="liga-ausgaben breit">${liste.map(communityErgebnisKarte).join("")}</div>`, "community-ergebnisse")) : null);

  const communityAbschnitt = (community) => (community.length ? einfuegen(abschnitt("Community-Rennen", "Von Fahrern veranstaltet", "Eigene Rennen unserer Fahrer, außerhalb der Seasons. Du willst selbst eins veranstalten? Im Fahrerbereich unter „Veranstalten“.", `<div class="st-raster">${community.map(communityKarte).join("")}</div>`, "community")) : null);

  // Lichter im Titelbild glimmen lassen (Aussehen in liga.css): Die hellsten Punkte im Bild sind bei Nachtbildern
  // Scheinwerfer und Flutlicht. Gesucht wird auf einer verkleinerten Kopie, gesetzt wird in Bildkoordinaten, damit die
  // Lichter bei jeder Fenstergröße auf den Lampen sitzen (gleiche Rechnung wie object-fit: cover).
  function lichterSetzen(img) {
    let punkte;
    try {
      const B = 384, H = Math.max(1, Math.round((B * img.naturalHeight) / img.naturalWidth));
      const c = document.createElement("canvas"); c.width = B; c.height = H;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, B, H);
      const d = ctx.getImageData(0, 0, B, H).data;
      const hell = (i) => 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2] >= 225;
      const gesehen = new Uint8Array(B * H);
      punkte = [];
      for (let i = 0; i < B * H; i++) {
        if (gesehen[i] || !hell(i)) continue;
        const stapel = [i]; gesehen[i] = 1;
        let n = 0, sx = 0, sy = 0, r = 0, g = 0, b = 0, links = B, rechts = 0;
        while (stapel.length) {
          const p = stapel.pop(), px = p % B, py = (p / B) | 0;
          n++; sx += px; sy += py; r += d[p * 4]; g += d[p * 4 + 1]; b += d[p * 4 + 2];
          links = Math.min(links, px); rechts = Math.max(rechts, px);
          for (const q of [p - 1, p + 1, p - B, p + B]) if (q >= 0 && q < B * H && !gesehen[q] && Math.abs((q % B) - px) <= 1 && hell(q)) { gesehen[q] = 1; stapel.push(q); }
        }
        // Einzelne helle Pixel sind Rauschen, riesige helle Flächen (Himmel, Schrift) keine Lampen.
        if (n >= 3 && n <= B * H * 0.004) punkte.push({ x: sx / n / B, y: sy / n / H, breite: (rechts - links + 1) / B, n, rgb: [r / n, g / n, b / n].map((v) => Math.round(v)).join(",") });
      }
      punkte = punkte.sort((a, b) => b.n - a.n).slice(0, 12);
    } catch (e) { return; } // Bild von fremder Adresse oder kein Canvas: dann eben ohne Glimmen
    if (!punkte.length) return;
    const foto = img.parentElement;
    foto.querySelector(".liga-glimmen")?.remove();
    const ebene = document.createElement("div");
    ebene.className = "liga-glimmen";
    ebene.setAttribute("aria-hidden", "true");
    ebene.innerHTML = punkte.map((p, i) => `<i style="--rgb:${p.rgb};--d:${(2.4 + ((i * 0.77) % 1.8)).toFixed(2)}s;--v:${(-((i * 1.37) % 3)).toFixed(2)}s"></i>`).join("");
    foto.appendChild(ebene);
    const setzen = () => {
      const W = foto.clientWidth, H = foto.clientHeight;
      if (!W || !H) return;
      const s = Math.max(W / img.naturalWidth, H / img.naturalHeight), bw = img.naturalWidth * s, bh = img.naturalHeight * s;
      const [ox, oy] = getComputedStyle(img).objectPosition.split(" ").map((v) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) / 100 : 0.5));
      [...ebene.children].forEach((el, i) => {
        const p = punkte[i];
        el.style.left = `${(W - bw) * ox + p.x * bw}px`;
        el.style.top = `${(H - bh) * oy + p.y * bh}px`;
        el.style.setProperty("--g", `${Math.round(Math.min(110, Math.max(26, p.breite * bw * 4.5)))}px`);
      });
    };
    setzen();
    if (window.ResizeObserver) new ResizeObserver(setzen).observe(foto);
  }

  // Titelbild wechseln: blendet ein, sobald es geladen ist (liga.css)
  function titelbild(src) {
    const img = $("liga-kopfbild");
    if (img.getAttribute("src") === src) return;
    img.classList.remove("geladen");
    img.onload = () => { img.classList.add("geladen"); lichterSetzen(img); };
    img.src = src;
  }

  function uebersicht(serien, rennen, community = [], communityErgebnisse = []) {
    const aktiv = serien.filter((s) => s.status !== "beendet");
    const archiv = serien.filter((s) => s.status === "beendet");
    // Ein Rennen bleibt bis zu seinem Ende stehen, danach rückt das nächste nach.
    const termine = offeneRennen(rennen).filter((r) => { const t = endeMs(r); return t === null || t > Date.now(); }).map((r) => ({ r, s: aktiv.find((x) => x.id === r.serie), live: istLive(r) })).filter((x) => x.s);
    const eintraege = aktiv.map((s) => termine.find((x) => x.s === s) || { s, r: null, live: false })
      .sort((a, b) => b.live - a.live || !a.r - !b.r || (a.r ? `${a.r.datum} ${a.r.startzeit}`.localeCompare(`${b.r.datum} ${b.r.startzeit}`) : 0));

    // Ohne laufende Serie bleibt der allgemeine Titelbereich aus liga.html stehen.
    if (eintraege.length) titelbereich(eintraege);
    else {
      titelbild(kopfbildVersion ? eigenesBild("uebersicht", kopfbildVersion) : window.LigaKarte.banner(null));
      // Der Partner der ganzen Liga steht auch zwischen zwei Seasons oben
      $("liga-cta").insertAdjacentHTML("afterend", partnerZeile("Supported by", dsrsPartner(), "kopf"));
    }
    // Kurz erklärt, worum es geht, nur für Besucher ohne Anmeldung
    const angemeldet = !!(fahrerStand && fahrerStand.angemeldet);
    if (eintraege.length && !angemeldet) document.querySelector(".liga-kopf").insertAdjacentHTML("beforeend", '<div class="wrap"><div class="st-gast"><p>Ligen und Events für jedes Niveau, gewertet in fairen Klassen.</p><a class="st-knopf zweit" href="/discord" target="_blank" rel="noopener">Discord beitreten</a><a href="/fahrerbereich?vorschau">So sieht dein Fahrerbereich aus</a></div></div>');
    document.body.classList.add("liga-start", "bereit");

    if (termine.length > 1) kalender(termine);
    const aktuelle = eintraege.map((x) => serienKarte(x.s, x.r, x.live)).join("");
    einfuegen(abschnitt("Ligen und Events", "", "", aktuelle ? `<div class="st-raster${eintraege.length === 1 ? " eine" : ""}">${aktuelle}</div>` : '<p class="liga-hinweis">Neue Serien werden hier und im Discord angekündigt.</p>', "ligen"));
    // Wer schon als Fahrer registriert ist, braucht die Anleitung nicht mehr.
    if (!(angemeldet && fahrerStand.fahrer && fahrerStand.fahrer.profil)) einfuegen(abschnitt("So fährst du mit", "", "", `<ol class="st-schritte">
      <li><h3>Discord beitreten</h3><p>Tritt <a href="/discord" target="_blank" rel="noopener">unserem Discord-Server</a> bei und melde dich im Fahrerbereich mit Discord an.</p></li>
      <li><h3>Profil ausfüllen</h3><p>iRacing-Name, iRacing-ID und iRating, einmal und fertig.</p></li>
      <li><h3>Serie wählen</h3><p>Anmelden und in deiner Klasse gegen Fahrer auf deinem Niveau antreten.</p></li>
    </ol>`));
    einfuegen(partnerAbschnitt());
    partnerBand();
    communityAbschnitt(community);
    communityErgebnisAbschnitt(communityErgebnisse);
    // Die Abschnitte entstehen erst nach dem Laden, deshalb springt /liga#partner hier selbst hin.
    // Ein zweites Mal kurz danach, falls Bilder darüber die Seite noch verschoben haben.
    const ziel = decodeURIComponent(location.hash.slice(1));
    if (ziel && $(ziel)) [0, 700].forEach((ms) => setTimeout(() => $(ziel).scrollIntoView(), ms));
    // Archiv als schmale Zeilen statt großer Bildkarten
    if (archiv.length) einfuegen(abschnitt("Archiv", `${archiv.length} beendet`, "", `<div class="liga-archiv">${archiv.map((s) => `<a class="liga-archiv-zeile ${farbeSerie(s)}" href="${serienLink(s)}"><span class="liga-badges">${artBadge(s.typ, true)}${katBadge(s.kategorie, true)}</span><b>${esc(s.name)}</b><small>${esc([s.saison, s.typ === "event" ? "Einzelrennen" : `${s.rennenGesamt} Rennen`].filter(Boolean).join(" · "))}</small><span class="liga-archiv-pfeil" aria-hidden="true">→</span></a>`).join("")}</div>`));
  }

  // Sprung vom Titelbereich zur Kachel, dort Klasse und Fahrzeug wählen
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-sprung]");
    const ziel = a && $(a.dataset.sprung);
    if (!ziel || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    ziel.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
    const feld = ziel.querySelector(".liga-serie-aktion select, .liga-serie-aktion button");
    if (feld) feld.focus({ preventScroll: true });
  });

  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-serie-aktion]");
    if (!b) return;
    if (b.dataset.serieAktion === "serie-abmelden" && !window.confirm(window.LigaKarte.verlassenFrage(b.dataset.name, b.dataset.typ))) return;
    if (b.dataset.serieAktion === "serie-anfrage-zurueck" && !window.confirm("Beitrittsanfrage zurückziehen?")) return;
    const auswahl = b.parentElement.querySelector('select[id^="fz-"]');
    const anfrage = b.dataset.serieAktion === "serie-anfragen";
    const modell = b.dataset.serieAktion === "serie-anmelden" || anfrage ? b.parentElement.querySelector("select[data-modell]") : null;
    if (modell && !modell.value) { modell.focus(); return window.alert("Bitte wähle zuerst dein Fahrzeug für diese Season. Ein späterer Wechsel ist nur nach den Regeln der Season möglich."); }
    if (!anfrage && modell && !window.confirm(`Mit dem ${modell.value} für die Season anmelden? Ein späterer Fahrzeugwechsel ist nur eingeschränkt möglich.`)) return;
    // Bei einer Anfrage kann der Fahrer der Rennleitung kurz schreiben, warum er dabei sein möchte.
    const nachricht = anfrage ? window.prompt(`Beitrittsanfrage${modell ? ` mit dem ${modell.value}` : ""}. Möchtest du der Rennleitung etwas dazu schreiben? (freiwillig)`, "") : "";
    if (nachricht === null) return;
    b.disabled = true;
    try {
      const r = await fetch("api/liga?r=fahrer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aktion: b.dataset.serieAktion, serie: b.dataset.serie, fahrzeugklasse: auswahl ? auswahl.value : "", modell: modell ? modell.value : "", nachricht }) });
      if (r.ok) return location.reload();
      window.alert((await r.json().catch(() => ({}))).error || "Das hat nicht geklappt. Bitte versuche es noch einmal.");
    } catch (err) {
      window.alert("Keine Verbindung. Bitte versuche es noch einmal.");
    }
    b.disabled = false;
  });

  // Wiederkehrende Events: wer wann gewonnen hat und die ewige Bestenliste
  function eventreiheZeigen(reihe) {
    if (!reihe.ausgaben.length) return;
    const name = (f) => (f.pid ? `<a href="/fahrer?id=${encodeURIComponent(f.pid)}">${esc(f.name)}</a>` : esc(f.name));
    const ausgaben = reihe.ausgaben.map((a) => `<article class="liga-ausgabe"><header><a href="${serienLink({ id: a.serie })}"><b>${esc(a.jahr)}</b></a>${a.vorlaeufig ? VORLAEUFIG : ""}</header>${a.klassen.map((k) => `<div>${a.klassen.length > 1 ? `<h3>${esc(k.name)}</h3>` : ""}<ol>${k.podium.map((f) => `<li class="p${f.platz}"><em>${f.platz}</em>${name(f)}</li>`).join("")}</ol></div>`).join("")}</article>`).join("");
    einfuegen(abschnitt("Siegerliste", reihe.name, "", `<div class="liga-ausgaben">${ausgaben}</div>`));
    if (!reihe.bestenliste.length) return;
    const zeilen = reihe.bestenliste.map((f, i) => `<tr${zeilenKlasse(null, null, null, i + 1)}><td><span class="liga-fahrer"><span class="liga-pos ${podium(i + 1)}"><b>${i + 1}</b></span>${name(f)}</span></td><td class="zahl">${f.p1}</td><td class="zahl">${f.p2}</td><td class="zahl">${f.p3}</td></tr>`).join("");
    einfuegen(abschnitt("Ewige Bestenliste", reihe.name, "", `<div class="liga-scroll k-ges" tabindex="0" role="region" aria-label="Ewige Bestenliste"><table class="liga-tabelle"><thead><tr><th>Fahrer</th><th class="zahl">Siege</th><th class="zahl">2. Plätze</th><th class="zahl">3. Plätze</th></tr></thead><tbody>${zeilen}</tbody></table></div><p class="liga-legende"><span>Es zählen nur endgültige Ergebnisse.</span></p>`));
  }

  function zeige(d, regeln, termine) {
    // Bei mehreren Fahrzeugklassen werden leere Gruppen ausgeblendet, sonst wären es zu viele Reiter.
    d.istEvent = regeln.typ === "event";
    const gruppen = new Set(d.klassen.map((k) => k.fahrzeugklasse)).size > 1 ? d.klassen.filter((k) => k.fahrer.length) : d.klassen;
    const besetzt = gruppen.filter((k) => k.fahrer.length);
    kopf(d, gruppen, regeln);

    // Die Tabelle ist das, wofür die meisten kommen, darum steht sie ganz oben.
    // Reiter je Fahrzeugklasse: zuerst Gesamt, dann die Fahrerklassen. Gesamt nur, wenn mindestens zwei Klassen besetzt sind.
    const alleReiter = !Array.isArray(d.gesamt) || !d.gesamt.length ? gruppen : [...new Set(gruppen.map((k) => k.fahrzeugId))].flatMap((fz) => {
      const eigene = gruppen.filter((k) => k.fahrzeugId === fz);
      const gesamt = d.gesamt.find((g) => g.fahrzeugId === fz);
      return gesamt && eigene.filter((k) => k.fahrer.length).length >= 2 ? [gesamt, ...eigene] : eigene;
    });
    const rennenMitErgebnis = d.rennen.filter((r) => Array.isArray(r.ergebnisse) && r.ergebnisse.length);
    const ansichtWahl = d.rennenGesamt > 1 && rennenMitErgebnis.length ? `<div class="liga-ansicht" role="group" aria-label="Saison oder einzelnes Rennen"><button type="button" data-ansicht="saison" aria-pressed="true">Saison</button>${rennenMitErgebnis.map((r) => `<button type="button" data-ansicht="${r.nr}" aria-pressed="false" title="${esc(r.strecke)}">R${r.nr}</button>`).join("")}</div>` : "";
    const tabelleHtml = abschnitt(d.istEvent ? "Ergebnis" : "Tabelle", d.saison, "", `${ansichtWahl}<div class="liga-tabs" role="tablist" aria-label="Wertung wählen">${alleReiter.map((k) => `<button type="button" class="${farbe(k)}" role="tab" id="tab-${esc(k.id)}" data-k="${esc(k.id)}" aria-controls="liga-tabelle" aria-selected="false">${esc(k.name)}</button>`).join("")}</div>
      <div id="liga-sp-klasse"></div>
      <div id="liga-tabelle" role="tabpanel"></div>
      <button type="button" class="liga-spalten" id="liga-spalten" aria-pressed="false">Alle Spalten zeigen</button>
      <p class="liga-legende" id="liga-legende"><span><b style="color:var(--liga-gold)">Gold</b>, <b style="color:var(--liga-silber)">Silber</b>, <b style="color:var(--liga-bronze)">Bronze</b> = Podium</span><span><b class="liga-tag pp">PP</b> = Pole</span><span><b class="liga-tag sr">SR</b> = schnellste Runde</span><span><b class="liga-tag aus">DNF</b> = nicht gewertet</span><span><b class="liga-tag aus">DSQ</b> = disqualifiziert</span><span>Durchgestrichen = Streichergebnis</span></p>`, "liga-tabelle-bereich");

    // Letztes Rennen zuerst, ältere Berichte über die Rennnummern
    const berichte = d.rennen.filter((r) => Array.isArray(r.bericht) && r.bericht.length);
    if (berichte.length) {
      const letzter = berichte[berichte.length - 1];
      const wahl = berichte.length > 1 ? `<div class="liga-bericht-wahl" role="group" aria-label="Rennen wählen">${berichte.map((r) => `<button type="button" data-bericht="${r.nr}" aria-pressed="${r === letzter}" title="${esc(r.strecke)}">R${r.nr}</button>`).join("")}</div>` : "";
      // Der Rennbericht beantwortet die erste Frage (wer hat zuletzt gewonnen) und steht deshalb vor der Tabelle.
      einfuegen(abschnitt("Rennbericht", `Aus Rennen ${letzter.nr}`, "", `${wahl}<div id="liga-bericht">${berichtHtml(letzter, regeln)}</div>`));
      document.querySelectorAll("[data-bericht]").forEach((b) => b.addEventListener("click", () => {
        document.querySelectorAll("[data-bericht]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        $("liga-bericht").innerHTML = berichtHtml(berichte.find((r) => String(r.nr) === b.dataset.bericht), regeln);
      }));
    }

    einfuegen(tabelleHtml);
    $("liga-spalten").addEventListener("click", (e) => {
      const an = $("liga-tabelle-bereich").classList.toggle("alle-spalten");
      e.currentTarget.setAttribute("aria-pressed", String(an));
      e.currentTarget.textContent = an ? "Kompakte Ansicht" : "Alle Spalten zeigen";
    });

    const titelLaeuft = d.rennenGesamt > 1 && d.restRennen > 0;
    const spitzeTitel = titelLaeuft ? "Titelkampf" : d.rennenGesamt > 1 && d.restRennen === 0 ? "Endstand" : "Die Spitze";
    const spitzeMeta = titelLaeuft ? `Noch ${d.restRennen} Rennen · bis zu ${d.maxProRennen} Punkte pro Rennen` : `Nach ${d.rennen.length} von ${d.rennenGesamt} Rennen`;
    if (!d.istEvent) einfuegen(abschnitt(spitzeTitel, spitzeMeta, "", `<div class="liga-karten">${besetzt.map((k) => karte(k, d)).join("")}</div>${titelLaeuft ? '<p class="liga-legende"><span>Voller Balken = aktuelle Punkte</span><span>Heller Balken = bis Saisonende noch möglich</span><span>Stand ohne künftige Strafen</span></p>' : ""}`));
    const fahrerkarten = fahrerkartenAbschnitt(besetzt, regeln, d);
    if (fahrerkarten) einfuegen(fahrerkarten);
    // Rennen und Regeln nebeneinander
    const block = (titel, meta, inhalt) => `<div class="liga-block"><div class="doc-head"><h2 class="wide">${esc(titel)}</h2><div class="doc-meta lbl">${esc(meta)}</div></div><div class="liga-abschnitt-inhalt">${inhalt}</div></div>`;
    const regelnGueltig = regeln && Array.isArray(regeln.klassen) && Array.isArray(regeln.punkte);
    einfuegen(`<section class="sheet"><div class="wrap liga-zwei">${block("Rennen", `${d.rennen.length} gefahren`, rennkarten(d, besetzt, termine))}${regelnGueltig ? block("Regeln", "Punkte und Klassen", regelnHtml(regeln)) : ""}</div></section>`);

    const alleRennen = $("liga-alle-rennen");
    if (alleRennen) alleRennen.addEventListener("click", () => {
      const auf = $("liga-rennkarten").classList.toggle("alle");
      alleRennen.setAttribute("aria-expanded", String(auf));
      alleRennen.textContent = auf ? "Weniger zeigen" : alleRennen.dataset.mehr;
      // Beim Einklappen rutscht der Inhalt nach oben, der Knopf soll im Bild bleiben
      if (!auf) alleRennen.scrollIntoView({ block: "center" });
    });

    const reiter = [...document.querySelectorAll(".liga-tabs button")];
    const ansichtKnoepfe = [...document.querySelectorAll("[data-ansicht]")];
    // Ein einzelnes Event hat keine Saison, dort zählt nur das Rennergebnis.
    let ansicht = (d.rennenGesamt === 1 || d.istEvent) && rennenMitErgebnis.length ? String(rennenMitErgebnis[0].nr) : "saison";
    // Link aus dem Fahrerprofil: ?rennen=<nr> öffnet gleich das Ergebnis dieses Rennens, ?fahrer=<kennung> hebt die Zeile hervor
    const linkRennen = verweis.get("rennen");
    const linkFahrer = verweis.get("fahrer");
    if (linkRennen && rennenMitErgebnis.some((x) => String(x.nr) === linkRennen)) ansicht = linkRennen;
    let aktiv = (alleReiter.find((k) => k.fahrer.length) || alleReiter[0]).id;
    const zeichne = () => {
      const k = alleReiter.find((x) => x.id === aktiv);
      const r = ansicht === "saison" ? null : rennenMitErgebnis.find((x) => String(x.nr) === ansicht);
      reiter.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.k === aktiv)));
      // Klassenpartner der gewählten Wertung, bei der Gesamtwertung keiner
      $("liga-sp-klasse").innerHTML = partnerZeile(`${k ? k.name : ""}-Wertung powered by`, partnerVon(((regeln || {}).partnerKlassen || {})[aktiv]), "klasse");
      ansichtKnoepfe.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ansicht === ansicht)));
      const offeneRunden = d.rennen.filter((x) => x.vorlaeufig).map((x) => `R${x.nr}`).join(", ");
      const hinweis = r ? (r.vorlaeufig ? vorlaeufigHinweis("Strafen der Rennleitung können dieses Ergebnis noch ändern.") : "") : offeneRunden ? vorlaeufigHinweis(`${offeneRunden} noch nicht endgültig. Strafen der Rennleitung können die Wertung noch ändern.`) : "";
      $("liga-tabelle").innerHTML = r ? `${hinweis}<p class="liga-renninfo"><b>R${r.nr}</b>${esc([r.strecke, r.variante, datum(r.start)].filter(Boolean).join(" · "))}${r.wertung ? `<span>${r.wertung === "halb" ? "Verkürztes Rennen: anteilige Platzpunkte, kein Bonus" : "Ohne Wertung: für dieses Rennen gibt es keine Punkte"}</span>` : ""}</p>${rennTabelle(k, r, d)}` : `${hinweis}${tabelle(k, d)}`;
      $("liga-legende").style.display = r ? "none" : "";
      if (linkFahrer) document.querySelectorAll("#liga-tabelle a.liga-fahrerlink").forEach((a) => {
        if (new URL(a.href, location.href).searchParams.get("id") === linkFahrer) a.closest("tr").classList.add("liga-ich");
      });
    };
    const waehle = (id) => { aktiv = id; zeichne(); };
    reiter.forEach((b) => b.addEventListener("click", () => waehle(b.dataset.k)));
    ansichtKnoepfe.forEach((b) => b.addEventListener("click", () => { ansicht = b.dataset.ansicht; zeichne(); }));
    const zurTabelle = () => $("liga-tabelle-bereich").scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
    document.querySelectorAll("[data-rennziel]").forEach((a) => a.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return; // neuer Tab oder neues Fenster
      e.preventDefault();
      ansicht = a.dataset.rennziel;
      zeichne();
      zurTabelle();
      // Tastatur und Vorleseprogramme landen ebenfalls beim Ergebnis
      const knopf = ansichtKnoepfe.find((b) => b.dataset.ansicht === ansicht);
      if (knopf) knopf.focus({ preventScroll: true });
    }));
    document.querySelectorAll(".liga-karte").forEach((b) => b.addEventListener("click", () => {
      ansicht = d.rennenGesamt === 1 && rennenMitErgebnis.length ? ansicht : "saison";
      waehle(b.dataset.k);
      zurTabelle();
    }));
    zeichne();
    if (linkRennen || linkFahrer) $("liga-tabelle-bereich").scrollIntoView();
    fahrerDialog(besetzt, regeln, d);
  }

  const lade = (pfad) => fetch(pfad, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const verweis = new URLSearchParams(location.search);
  const kennung = verweis.get("serie");
  let kopfbildVersion = 0;
  Promise.all([lade(`api/liga?r=oeffentlich${kennung ? `&serie=${encodeURIComponent(kennung)}` : ""}`), lade("api/liga?r=fahrer")]).then(([daten, fahrer]) => {
    fahrerStand = fahrer;
    if ($("liga-vorschau")) $("liga-vorschau").hidden = !!kennung || !!(fahrer && fahrer.angemeldet);
    // Ohne Login führt der Knopf zur Discord-Anmeldung, also heißt er auch so.
    if ($("liga-cta-fb") && fahrer && !fahrer.angemeldet) $("liga-cta-fb").textContent = "Mit Discord anmelden";
    kopfbildVersion = (daten && daten.kopfbildVersion) || 0;
    fahrerProfile = (daten && daten.fahrerprofile) || {};
    partnerListe = (daten && Array.isArray(daten.partner)) ? daten.partner : [];
    anmeldeZahlen = (daten && daten.angemeldet) || {};
    mitErgebnis = daten && Array.isArray(daten.mitErgebnis) ? daten.mitErgebnis : null;
    const serien = (daten && daten.serien) || [];
    const rennen = (daten && daten.rennen) || [];
    const s = kennung && serien.find((x) => x.id === kennung);
    if (!s) return uebersicht(serien, rennen, (daten && daten.community) || [], (daten && daten.communityErgebnisse) || []);

    // Titelbild: Bild der Serie, sonst das Banner ihrer Art (GT3, Multiclass …), sonst das Bild der Übersicht, sonst das allgemeine Banner.
    document.body.classList.remove("liga-start");
    titelbild(s.bildVersion ? eigenesBild(`serie-${s.id}`, s.bildVersion) : artBanner(s) || (kopfbildVersion ? eigenesBild("uebersicht", kopfbildVersion) : window.LigaKarte.banner(null)));
    document.title = `${s.name} · Darkline Simracing Series`;
    $("liga-titel").innerHTML = esc(s.name);
    $("liga-titel").insertAdjacentHTML("afterend", serienPartner(s, "serie"));
    document.querySelector(".liga-kicker").innerHTML = `${artBadge(s.typ)}${katBadge(s.kategorie)}${privatPill(s)}${streamBadge(s)}`;
    $("liga-saison").textContent = [s.saison, s.beschreibung].filter(Boolean).join(" · ");
    $("liga-cta").innerHTML = `${serienAktion(s)}<a class="liga-mini zweit" href="/liga">Alle Serien</a>`;
    const naechstes = s.status !== "beendet" && offeneRennen(rennen.filter((r) => r.serie === s.id))[0];
    // Gaststart (Reglement 2.2): Wer nicht die ganze Season fährt, fragt im Fahrerbereich für ein einzelnes Rennen an.
    const imFeld = fahrerStand && (fahrerStand.serien || []).some((x) => x.id === s.id && (x.ich || x.anfrage));
    const kommende = s.status !== "beendet" ? offeneRennen(rennen.filter((r) => r.serie === s.id)) : [];
    const gastRennen = kommende.find((r) => !r.ohneGaeste);
    const gesperrt = kommende.filter((r) => r.ohneGaeste).map((r) => r.titel || r.strecke);
    if (gastRennen && s.typ !== "event" && !s.aufAnfrage && s.status !== "geplant" && s.anmeldungOffen !== false && !imFeld) {
      $("liga-cta").lastElementChild.insertAdjacentHTML("beforebegin", `<a class="liga-melden zweit liga-gast-knopf" href="/fahrerbereich?rennen=${encodeURIComponent(gastRennen.id)}">Als Gast anfragen</a>`);
      $("liga-cta").insertAdjacentHTML("afterend", `<p class="liga-gast-hinweis">Als Gast fährst du nur einzelne Rennen mit, ohne Punkte. Die Rennleitung gibt dich frei.${gesperrt.length ? ` Keine Gäste in: ${esc(gesperrt.join(", "))}.` : ""}</p>`);
    }
    if (naechstes) $("liga-cta").insertAdjacentHTML("beforebegin", `<p class="liga-naechstes"><span class="lbl">Nächstes Rennen</span><b>${esc(naechstes.titel || naechstes.strecke)}</b><span>${esc(terminText(naechstes).replace(/^ · /, ""))}${naechstes.startzeit ? " Uhr" : ""}${naechstes.strecke && naechstes.titel && !naechstes.titel.includes(naechstes.strecke) ? ` · ${esc(naechstes.strecke)}` : ""}</span>${partnerZeile("Rennen supported by", partnerVon(naechstes.partnerRennen), "rennen")}</p>`);
    const d = daten.tabelle;
    if (d && Array.isArray(d.rennen) && d.rennen.length && Array.isArray(d.klassen)) zeige(d, s, rennen.filter((r) => r.serie === s.id));
    else vorschau(s, rennen, daten.startfeld);
    if (daten.eventreihe) eventreiheZeigen(daten.eventreihe);
  });
})();
