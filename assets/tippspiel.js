/* Tippspiel: /tippspiel?serie=…&rennen=…. Regeln, Punkte und Rangliste rechnet api/liga?r=tippspiel, hier wird nur getippt und angezeigt. */
(function () {
  "use strict";
  const main = document.getElementById("tp-main");
  const API = "api/liga?r=tippspiel";
  const LOGIN = "/api/discord-login?ziel=liga-tippspiel";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FEHLER = {
    abgebrochen: "Die Anmeldung wurde abgebrochen.",
    ungueltig: "Die Anmeldung ist abgelaufen. Bitte versuche es noch einmal.",
    konfiguration: "Die Anmeldung ist noch nicht eingerichtet. Bitte sag der Rennleitung Bescheid.",
    discord: "Discord hat nicht geantwortet. Bitte versuche es noch einmal.",
    technik: "Technischer Fehler. Bitte versuche es gleich noch einmal.",
  };
  const FARBEN = ["#ffb020", "#ff8a4c", "#3fd277", "#2fd6c3", "#62bdff", "#c58bff", "#ff6fb5", "#e8ecea"];
  const PLATZ = ["P1", "P2", "P3"], LEER = ["Wer gewinnt?", "Wer wird Zweiter?", "Wer wird Dritter?"];
  const anfrage = new URLSearchParams(location.search);
  const loginFehler = anfrage.get("fehler") || "";
  let serie = anfrage.get("serie") || "", rennen = anfrage.get("rennen") || "";

  let d = null;          // Stand vom Server
  let tipp = null;       // { p, r, joker } wie auf der Tafel
  let gespeichert = "";  // zuletzt gespeicherter Tipp als Text, zum Vergleich
  let gruppe = "";       // gewählte Wertung
  let aktiv = null;      // Platz, der als Nächstes gefüllt wird (3 = schnellste Runde)
  let neu = null, fehler = "", beschaeftigt = false, alleTipper = false, uhrLauf = 0;

  /* ---------- Hilfen ---------- */
  const g = () => d.rennen.gruppen.find((x) => x.key === gruppe);
  const offen = () => d.rennen.status === "offen";
  const fertig = () => d.rennen.status === "ausgewertet";
  const fzName = (key) => (d.rennen.runden.find((x) => x.key === key) || {}).name || "";
  // „Schnellste Runde GT3“, bei nur einer Fahrzeugklasse ohne Zusatz
  const fzText = (key) => (d.rennen.runden.length > 1 ? ` ${fzName(key)}` : "");
  const farbe = (key) => FARBEN[Math.max(0, d.rennen.gruppen.findIndex((x) => x.key === key)) % FARBEN.length];
  const ausFz = (fz) => d.rennen.gruppen.filter((x) => x.fz === fz).flatMap((x) => x.fahrer.map((f) => ({ ...f, gruppe: x.name })));
  const wer = (pid) => d.rennen.gruppen.flatMap((x) => x.fahrer).find((f) => f.pid === pid) || (pid ? { pid, name: ((d.ergebnis || {}).namen || {})[pid] || ((d.mein || {}).namen || {})[pid] || "Fahrer", nummer: null } : null);
  const nr = (f) => (f && f.nummer ? `#${esc(f.nummer)}` : "");
  const mein = (i) => (i === 3 ? tipp.r[g().fz] : tipp.p[gruppe][i]) || null;
  const setze = (i, pid) => { if (i === 3) tipp.r[g().fz] = pid; else tipp.p[gruppe][i] = pid; fehler = ""; entwurfMerken(); };
  const slots = () => [...Array(g().plaetze).keys(), 3];
  const naechster = () => { const i = slots().find((x) => !mein(x)); return i === undefined ? null : i; };
  const voll = (x) => tipp.p[x.key].filter(Boolean).length;
  const gesamt = () => d.rennen.gruppen.reduce((s, x) => s + x.plaetze, 0) + d.rennen.runden.length;
  const anzahl = () => d.rennen.gruppen.reduce((s, x) => s + voll(x), 0) + d.rennen.runden.filter((x) => tipp.r[x.key]).length;
  const alsText = () => JSON.stringify([d.rennen.gruppen.map((x) => tipp.p[x.key]), d.rennen.runden.map((x) => tipp.r[x.key] || null), tipp.joker]);
  const datum = (iso, mitTag) => new Date(iso).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", ...(mitTag ? { weekday: "short" } : {}), day: "2-digit", month: "2-digit" });
  const zeit = (iso) => new Date(iso).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });

  // Noch nicht gespeicherte Tipps überstehen die Discord-Anmeldung und ein Neuladen
  const ENTWURF = () => `dsrs-tipp-${d.rennen.id}`;
  function entwurfMerken() { try { if (alsText() === gespeichert) localStorage.removeItem(ENTWURF()); else localStorage.setItem(ENTWURF(), JSON.stringify(tipp)); } catch (e) { /* ohne Speicher geht nur der Entwurf verloren */ } }
  function entwurfLesen() { try { return JSON.parse(localStorage.getItem(ENTWURF()) || "null"); } catch (e) { return null; } }

  // Bringt einen Tipp auf die Plätze dieses Rennens. Wer nicht mehr startet, fällt vor dem Start heraus.
  function passend(t) {
    const da = (f, pid) => pid && (!offen() || f.some((x) => x.pid === pid));
    return {
      p: Object.fromEntries(d.rennen.gruppen.map((x) => [x.key, Array.from({ length: x.plaetze }, (_, i) => { const pid = ((t && t.p && t.p[x.key]) || [])[i]; return da(x.fahrer, pid) ? pid : null; })])),
      r: Object.fromEntries(d.rennen.runden.map((x) => { const pid = t && t.r && t.r[x.key]; return [x.key, da(ausFz(x.key), pid) ? pid : null]; })),
      joker: !!(t && t.joker) && !d.jokerBei,
    };
  }

  /* ---------- Laden und Speichern ---------- */
  async function laden() {
    const u = `${API}${serie ? `&serie=${encodeURIComponent(serie)}` : ""}${rennen ? `&rennen=${encodeURIComponent(rennen)}` : ""}`;
    const a = await fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!a) { main.innerHTML = '<div class="wrap"><p class="tp-meldung" role="alert">Das Tippspiel lässt sich gerade nicht laden. Bitte versuche es gleich noch einmal.</p></div>'; return; }
    d = a;
    if (!d.rennen) return zeichne();
    tipp = passend(d.mein);
    gespeichert = d.mein ? alsText() : "";
    if (offen()) { const e = entwurfLesen(); if (e) tipp = passend(e); }
    if (!d.rennen.gruppen.some((x) => x.key === gruppe)) gruppe = (d.rennen.gruppen[0] || {}).key || "";
    aktiv = gruppe && offen() ? naechster() : null;
    zeichne();
  }
  async function wechsle(s, r) {
    serie = s; rennen = r; fehler = ""; alleTipper = false;
    history.replaceState(null, "", `/tippspiel?serie=${encodeURIComponent(s)}${r ? `&rennen=${encodeURIComponent(r)}` : ""}`);
    await laden();
  }
  async function sende(daten) {
    if (beschaeftigt) return false;
    beschaeftigt = true; fehler = ""; zeichne();
    const a = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(daten) }).then((r) => r.json().catch(() => null)).catch(() => null);
    beschaeftigt = false;
    if (a && a.ok) return true;
    fehler = (a && a.error) || "Das hat nicht geklappt. Bitte versuche es noch einmal.";
    zeichne();
    return false;
  }
  async function speichern() {
    if (!(await sende({ aktion: "tippen", rennen: d.rennen.id, ...tipp }))) return;
    try { localStorage.removeItem(ENTWURF()); } catch (e) { /* egal */ }
    serie = d.serie.id; rennen = d.rennen.id;
    const wo = gruppe;
    await laden();
    gruppe = wo; zeichne();
  }

  /* ---------- Uhr ---------- */
  function uhr() {
    const e = document.getElementById("tp-uhr");
    if (!e) return;
    const { status, start, oeffnet, nachErgebnis } = d.rennen;
    if (status === "laeuft") return void (e.innerHTML = "<strong>Tipps sind gesperrt, Rennen läuft</strong>");
    if (status === "wartet") return void (e.innerHTML = '<strong class="ruhig">Gefahren, Ergebnis folgt</strong>');
    if (status === "ausgewertet") return void (e.innerHTML = '<strong class="fertig">Rennen ausgewertet</strong>');
    if (status === "abgesagt") return void (e.innerHTML = '<strong class="ruhig">Rennen abgesagt</strong>');
    const bis = new Date(status === "offen" ? start : oeffnet).getTime();
    const s = Math.floor((bis - Date.now()) / 1000);
    if (s <= 0) { if (!uhr.neu) { uhr.neu = true; setTimeout(() => { uhr.neu = false; laden(); }, 1500); } return; }
    const teile = [["Tage", Math.floor(s / 86400)], ["Std", Math.floor((s % 86400) / 3600)], ["Min", Math.floor((s % 3600) / 60)], ["Sek", s % 60]];
    e.innerHTML = `<p>${status === "offen" ? "Tippen möglich bis zum Serverstart" : nachErgebnis ? "Tippen möglich, sobald das letzte Rennen ausgewertet ist, spätestens in" : "Tippen möglich in"}</p><div>${teile.map(([n, w]) => `<span><b>${String(w).padStart(2, "0")}</b>${n}</span>`).join("")}</div>`;
  }

  /* ---------- Zeichnen ---------- */
  const STATUS = { offen: "Jetzt tippen", laeuft: "Läuft", wartet: "Ergebnis folgt", ausgewertet: "Ausgewertet", abgesagt: "Abgesagt" };
  const renntext = (x) => (x.punkte !== null ? `+${x.punkte} Punkte` : x.getippt && x.status === "offen" ? "Getippt" : STATUS[x.status] || `am ${datum(x.start)}`);
  function auswahl() {
    const seasons = d.serien.length > 1 ? `<div class="tp-wahl seasons" role="group" aria-label="Season">${d.serien.map((s) => `<button type="button" data-serie="${esc(s.id)}" aria-pressed="${s.id === d.serie.id}">${esc(s.name)}${s.beendet ? "<small>Beendet</small>" : ""}</button>`).join("")}</div>` : "";
    return `${seasons}<div class="tp-wahl" role="group" aria-label="Rennen">${d.rennenListe.map((x) => `<button type="button" data-rennen="${esc(x.id)}" aria-pressed="${x.id === d.rennen.id}"${x.status === "abgesagt" ? " disabled" : ""}>${esc(x.titel)}<small class="${x.punkte !== null || (x.getippt && x.status === "offen") ? "ok" : ""}">${renntext(x)}</small></button>`).join("")}</div>`;
  }

  function zeile(i) {
    const runde = i === 3, fz = g().fz;
    const pid = mein(i), f = pid && wer(pid);
    const name = runde ? `Schnellste Runde${fzText(fz)}` : PLATZ[i];
    const pt = fertig() && d.punkte ? (runde ? d.punkte.r[fz] : d.punkte.p[gruppe].je[i]) : null;
    // Frei geworden, weil der getippte Fahrer nicht mehr startet
    const weg = !f && offen() && d.mein && (d.mein.fehlt || []).find((x) => x.pid === (runde ? d.mein.r[fz] : (d.mein.p[gruppe] || [])[i]));
    let klein = "";
    if (f && pt !== null) klein = pt === d.punkteRegeln.genau ? "Genau richtig" : runde ? `${name}, ${pt ? "richtig" : "daneben"}` : pt ? "Auf dem Podium, anderer Platz" : "Daneben";
    else if (f) klein = runde ? name : f.platz ? `Platz ${f.platz} in der Tabelle` : "";
    else if (weg) klein = `${esc(weg.name)} startet nicht mehr`;
    const leer = !offen() ? "Nicht getippt" : runde ? `${name}?` : g().plaetze === 1 ? "Wer gewinnt?" : LEER[i];
    return `<button type="button" class="tp-zeile${runde ? " runde" : ""}${f ? "" : " leer"}${weg ? " weg" : ""}${neu === i ? " tp-flip" : ""}" data-slot="${i}"${offen() ? "" : " disabled"}${offen() && aktiv === i ? " data-aktiv" : ""} aria-label="${esc(name)}: ${f ? `${esc(f.name)}${offen() ? ", antippen zum Entfernen" : ""}` : offen() ? "noch frei" : "nicht getippt"}">
      <span class="platz">${runde ? "Runde" : PLATZ[i]}</span><span class="nr">${f ? esc(f.nummer || "•") : "–"}</span><span class="wer">${f ? esc(f.name) : leer}${klein ? `<small>${klein}</small>` : ""}</span>
      ${pt !== null ? `<span class="tp-punkte ${pt >= d.punkteRegeln.runde ? "voll" : pt ? "halb" : ""}">+${pt}</span>` : offen() && f ? '<span class="x" aria-hidden="true">×</span>' : "<span></span>"}</button>`;
  }

  function klassenStand(x) {
    if (fertig()) { if (!d.punkte) return ["", ""]; const w = d.punkte.p[x.key], s = w.je.reduce((a, b) => a + b, 0) + w.bonus; return [`+${s} Punkte`, s ? "ok" : ""]; }
    const n = voll(x);
    return n === x.plaetze ? [x.plaetze === 1 ? "Sieger steht" : "Podium steht", "ok"] : [`${n} von ${x.plaetze}`, ""];
  }

  function fahrerwahl() {
    const x = g(), runde = aktiv === 3;
    const liste = runde ? ausFz(x.fz) : x.fahrer;
    const weiter = voll(x) === x.plaetze ? d.rennen.gruppen.find((y) => y !== x && voll(y) < y.plaetze) : null;
    const mehrere = d.rennen.gruppen.filter((y) => y.fz === x.fz).length > 1;
    const titel = runde ? `Schnellste Runde${fzText(x.fz)}` : aktiv === null ? `Fahrer der ${x.name}` : x.plaetze === 1 ? `Sieger der ${x.name} wählen` : `${PLATZ[aktiv]} der ${x.name} wählen`;
    return `<section class="tp-fahrerwahl"><header><h2 class="tp-ueber">${esc(titel)}</h2>${weiter ? `<button type="button" class="tp-weiter" data-gruppe="${esc(weiter.key)}">Weiter mit ${esc(weiter.name)}</button>` : `<span class="tp-klein">${runde && mehrere ? "Ein Tipp für alle Wertungen dieser Fahrzeugklasse." : "Fahrer antippen, er kommt auf die Tafel."}</span>`}</header>
      <div class="tp-fahrer">${liste.map((f) => {
        const w = tipp.p[gruppe].indexOf(f.pid);
        const t = [w >= 0 ? PLATZ[w] : "", tipp.r[x.fz] === f.pid ? "Runde" : ""].filter(Boolean).join(" + ");
        return `<button type="button" data-f="${esc(f.pid)}"${t ? " data-drin" : ""}><em>${nr(f)}</em><span>${esc(f.name)}</span><small>${t || (runde && mehrere ? esc(f.gruppe) : f.platz ? `Platz ${f.platz}` : "")}</small></button>`;
      }).join("")}</div>
      ${x.plaetze === 1 ? `<p class="tp-klein tp-hinweis">Unter ${d.podiumAb} Startern wird nur der Sieger getippt.</p>` : ""}
      ${d.rennen.ohneKlasse ? `<p class="tp-klein tp-hinweis">${d.rennen.ohneKlasse === 1 ? "Ein gemeldeter Fahrer hat" : `${d.rennen.ohneKlasse} gemeldete Fahrer haben`} noch keine Klasse und ${d.rennen.ohneKlasse === 1 ? "lässt" : "lassen"} sich noch nicht tippen.</p>` : ""}</section>`;
  }

  function abgabe() {
    const n = anzahl(), von = gesamt(), steht = !!gespeichert && alsText() === gespeichert;
    const kopf = steht ? "Dein Tipp ist gespeichert" : n === von ? "Alles getippt" : `${n} von ${von} getippt`;
    const klein = steht ? `${n < von ? `${n} von ${von} getippt. ` : ""}Bis zum Serverstart kannst du ihn ändern.` : gespeichert ? "Deine Änderung ist noch nicht gespeichert." : !d.angemeldet ? "Zum Speichern meldest du dich mit Discord an." : n === von ? "Jetzt noch speichern." : "Du musst nicht jede Wertung tippen.";
    const oeffentlich = d.serie.testlauf ? "" : " Die ersten drei nennen wir nach der Season öffentlich in der Hall of Fame.";
    const joker = d.jokerBei ? "" : `<button type="button" class="tp-joker" data-joker aria-pressed="${tipp.joker}">${tipp.joker ? "Joker gesetzt, zählt doppelt" : "Joker setzen"}</button>`;
    const knopf = !d.angemeldet ? `<a class="tp-knopf" href="${LOGIN}">Anmelden und speichern</a>` : `<button type="button" class="tp-knopf" data-speichern${steht || beschaeftigt || (!n && !gespeichert) ? " disabled" : ""}>${beschaeftigt ? "Speichert …" : steht ? "Gespeichert" : !n && gespeichert ? "Tipp entfernen" : "Tipp speichern"}</button>`;
    return `<section class="tp-abgabe"><p role="status">${kopf}<small>${klein}</small></p>${joker}${knopf}${fehler ? `<p class="tp-fehler" role="alert">${esc(fehler)}</p>` : ""}</section>
      <p class="tp-klein tp-hinweis">${d.angemeldet ? `In der Tipper-Tabelle stehst du als „${esc(d.name)}“. Sie ist nur für angemeldete Mitspieler sichtbar.${oeffentlich}` : "In der Tipper-Tabelle steht dein Name aus unserem Discord. Sie ist nur für angemeldete Mitspieler sichtbar." + oeffentlich}${d.jokerBei ? ` Deinen Joker hast du bei „${esc(d.jokerBei)}“ gesetzt.` : ""}</p>`;
  }

  // Was es zu gewinnen gibt. Ein Testlauf wie der Pre-Test zählt nur zum Üben.
  function gewinn() {
    const beendet = (d.serien.find((x) => x.id === d.serie.id) || {}).beendet, k = d.koenig || [];
    const [titel, text] = d.serie.testlauf ? ["Hier wird geübt", "Das ist ein Testlauf, die Punkte zählen noch nicht. In der richtigen Season wird der beste Tipper Tippkönig: mit eigener Discord-Rolle, einem Platz in unserer Hall of Fame und einem Abzeichen im Fahrerprofil."]
      : beendet ? [k.length ? `${k.length > 1 ? "Tippkönige" : "Tippkönig"}: ${k.map((x) => esc(x.name)).join(", ")}` : "", k.length ? `Mit ${k[0].punkte} Punkten. <a href="/hall-of-fame">Zur Hall of Fame</a>` : ""]
        : ["Das gibt es zu gewinnen", "Wer nach dem letzten Rennen vorne liegt, wird Tippkönig: mit eigener Discord-Rolle, einem Platz in unserer Hall of Fame und einem Abzeichen im Fahrerprofil. Mitmachen ist kostenlos."];
    return titel ? `<section class="tp-gewinn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg><div><h2>${titel}</h2><p>${text}</p></div></section>` : "";
  }

  function bilanz() {
    if (!d.angemeldet) return `<section class="tp-karte" style="margin-bottom:18px"><p>Melde dich an, dann siehst du deine Punkte und die Tipper-Tabelle.</p><p style="margin-top:12px"><a class="tp-knopf" href="${LOGIN}">Mit Discord anmelden</a></p></section>`;
    if (!d.punkte) return '<section class="tp-karte" style="margin-bottom:18px"><p>Bei diesem Rennen hast du nicht getippt.</p></section>';
    const ich = d.tabelle.find((x) => x.ich), best = [...d.tabelle].sort((a, b) => b.letzte - a.letzte)[0];
    const wo = ich.platz !== ich.vorher && ich.vorher ? `, vorher Platz ${ich.vorher}` : "";
    const runden = Object.values(d.punkte.r).reduce((a, b) => a + b, 0), podien = Object.values(d.punkte.p).reduce((s, x) => s + x.je.reduce((a, b) => a + b, 0) + x.bonus, 0);
    return `<section class="tp-karte tp-bilanz"><b>+${d.punkte.summe}</b><p>Deine Punkte${d.punkte.joker ? ", mit Joker verdoppelt" : ""}<small>Podien ${podien}, schnellste Runden ${runden}. Danach warst du auf Platz ${ich.platz}${wo}. ${best.letzte ? `Bester Tipper des Rennens: ${esc(best.name)} mit ${best.letzte} Punkten.` : ""}</small></p></section>`;
  }

  function linkeSeite() {
    const r = d.rennen;
    if (r.status === "abgesagt") return '<section class="tp-karte"><p>Dieses Rennen ist abgesagt. Alle Tipps verfallen, ein gesetzter Joker ist wieder frei.</p></section>';
    if (!r.gruppen.length) return '<section class="tp-karte"><p>Für dieses Rennen sind noch nicht genug Fahrer gemeldet. Schau später noch einmal vorbei.</p></section>';
    if (r.status === "spaeter") return `<section class="tp-karte"><h2 class="tp-ueber">Hier wird bald getippt</h2><p style="margin-top:8px">${r.nachErgebnis ? "Dieses Rennen öffnet, sobald das vorherige ausgewertet ist, spätestens drei Tage vor dem Start." : `Tippen kannst du ab ${datum(r.oeffnet, true)} um ${zeit(r.oeffnet)} Uhr.`}</p><p class="tp-klein" style="margin-top:8px">Wertungen in diesem Rennen: ${r.gruppen.map((x) => esc(x.name)).join(", ")}.</p></section>`;
    const x = g(), po = fertig() ? d.ergebnis.podien[gruppe] || [] : [];
    const reiter = r.gruppen.length > 1 ? `<div class="tp-klassen" role="tablist" aria-label="Wertung">${r.gruppen.map((y) => { const [t, k] = klassenStand(y); return `<button type="button" role="tab" data-gruppe="${esc(y.key)}" aria-selected="${y.key === gruppe}" style="--k:${farbe(y.key)}">${esc(y.name)}${t ? `<small class="${k}">${t}</small>` : ""}</button>`; }).join("")}</div>` : "";
    const ergebnis = !fertig() ? "" : `<section class="tp-karte tp-echt"><h2 class="tp-ueber">So ging es aus${r.gruppen.length > 1 ? `: ${esc(x.name)}` : ""}</h2><ol>${[...po.map((pid, i) => [PLATZ[i], pid]), ["Runde", d.ergebnis.runden[x.fz]]].filter(([, pid]) => pid).map(([t, pid]) => { const f = wer(pid); return `<li><span>${t}</span><b>${nr(f)}</b><span>${esc(f.name)}</span></li>`; }).join("") || "<li>Für diese Wertung gibt es kein Ergebnis.</li>"}</ol></section>`;
    return `${fertig() ? bilanz() : ""}${reiter}<div class="tp-tafel">${slots().map(zeile).join("")}</div>
      ${fertig() && d.punkte && d.punkte.p[gruppe].bonus ? `<p class="tp-bonus"><span>Ganzes Podium der ${esc(x.name)} richtig</span><b>+${d.punkte.p[gruppe].bonus}</b></p>` : ""}
      ${offen() ? fahrerwahl() + abgabe() : ergebnis}
      ${r.status === "laeuft" || r.status === "wartet" ? '<p class="tp-klein tp-hinweis">Ausgewertet wird, sobald die Rennleitung das Ergebnis veröffentlicht. Ändert ein Urteil später das Ergebnis, ändern sich auch die Punkte.</p>' : ""}`;
  }

  // Zielscheibe vor dem Namen: war schon einmal Tippkönig
  const krone = (t) => (t && t.length ? `<svg class="tp-titel" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" role="img" aria-label="Tippkönig: ${esc(t.join(", "))}"><title>Tippkönig: ${esc(t.join(", "))}</title><circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="4"/></svg>` : "");

  function rechteSeite() {
    const P = d.punkteRegeln, t = d.tabelle || [];
    const kurz = alleTipper || t.length <= 12 ? t : t.filter((x, i) => i < 10 || x.ich);
    const reihe = (x) => { const diff = x.vorher ? x.vorher - x.platz : 0; return `<li class="${x.ich ? "ich" : ""}"><span class="p p${x.platz}">${x.platz}</span><span class="n">${krone(x.titel)}${esc(x.name)} <small>+${x.letzte}</small></span><span class="d ${diff > 0 ? "auf" : diff < 0 ? "ab" : ""}">${diff > 0 ? `▲ ${diff}` : diff < 0 ? `▼ ${-diff}` : ""}</span><span class="s">${x.punkte}</span></li>`; };
    const tabelle = !d.angemeldet ? `<p class="tp-klein">Die Tabelle sehen angemeldete Mitspieler. <a href="${LOGIN}">Mit Discord anmelden</a></p>`
      : t.length ? `<ol class="tp-tipper">${kurz.map(reihe).join("")}</ol>${kurz.length < t.length ? `<p class="tp-klein" style="margin-top:10px"><button type="button" data-alle>Alle ${t.length} Tipper zeigen</button></p>` : ""}${kurz.some((x) => (x.titel || []).length) ? `<p class="tp-klein" style="margin-top:10px">${krone(["frühere Season"])}Tippkönig einer früheren Season</p>` : ""}`
        : `<p class="tp-klein">Die Tabelle startet mit dem ersten ausgewerteten Rennen.${d.rennen.tipper ? ` Bisher ${d.rennen.tipper === 1 ? "hat einer" : `haben ${d.rennen.tipper}`} für dieses Rennen getippt.` : ""}</p>`;
    const x = g(), tr = d.trend && x ? d.trend[gruppe] || [] : null;
    const trend = !x || d.rennen.status === "spaeter" ? "" : `<section class="tp-karte tp-trend"><h2 class="tp-ueber">So tippt die Community</h2>${!d.angemeldet || !tr ? '<p class="tp-klein" style="margin-top:8px">Siehst du, sobald dein eigener Tipp gespeichert ist. So schaut niemand ab.</p>' : tr.length ? `<p class="tp-klein">Wer gewinnt in der ${esc(x.name)}?</p><ul>${tr.map((y) => { const f = wer(y.pid); return `<li><div><span>${nr(f)} ${esc(f.name)}</span><span>${y.prozent} %</span></div><i style="--w:${y.prozent}%"></i></li>`; }).join("")}</ul>` : '<p class="tp-klein" style="margin-top:8px">Hier hat noch niemand einen Sieger getippt.</p>'}</section>`;
    return `<section class="tp-karte"><div class="tp-tab"><h2 class="tp-ueber">Tipper-Tabelle</h2>${d.tabelleNach ? `<span class="tp-klein">nach ${esc(d.tabelleNach.split(" · ")[0])}</span>` : ""}</div>${tabelle}</section>${trend}
      <section class="tp-karte tp-regeln"><h2 class="tp-ueber">So gibt es Punkte</h2><dl>
        <div><dt>Fahrer genau auf dem Platz</dt><dd>${P.genau} Punkte</dd></div><div><dt>Auf dem Podium, anderer Platz</dt><dd>${P.podium} Punkte</dd></div>
        <div><dt>Ganzes Podium einer Wertung richtig</dt><dd>+${P.komplett} Punkte</dd></div><div><dt>Schnellste Runde je Fahrzeugklasse</dt><dd>${P.runde} Punkte</dd></div>
        <div><dt>Joker, einmal je Season</dt><dd>alles doppelt</dd></div></dl>
        <p class="tp-klein">Tippen geht bis zum Serverstart, also bevor Training und Quali beginnen. Meldet sich ein getippter Fahrer vorher ab, wird sein Platz frei und der Bot schreibt dir. Danach bringt ein Ausfall 0 Punkte.</p>
        <p class="tp-klein">Hat eine Wertung weniger als ${d.podiumAb} Starter, wird dort nur der Sieger getippt. Fällt ein Rennen aus, verfallen alle Tipps und der Joker ist wieder frei.</p>
        ${d.angemeldet ? '<p class="tp-klein"><button type="button" data-loeschen>Alle meine Tipps löschen</button></p>' : ""}</section>`;
  }

  function zeichne() {
    const meldung = loginFehler === "kein-mitglied" ? 'Fast geschafft: Du bist noch nicht auf unserem Discord-Server. <a href="/discord" target="_blank" rel="noopener">Tritt zuerst bei</a>, dann klappt die Anmeldung.' : esc(FEHLER[loginFehler] || "");
    const oben = meldung && !d.angemeldet ? `<p class="tp-meldung" role="alert">${meldung}</p>` : "";
    clearInterval(uhrLauf);
    if (!d.rennen) {
      main.innerHTML = `<div class="tp-held"><div class="wrap"><div class="tp-held-text"><p class="tp-art">Tippspiel</p><h1>Bald geht es los</h1><p class="tp-wo">Gerade gibt es kein Rennen zum Tippen. Sobald eine Season läuft, tippst du hier das Podium jeder Wertung.</p></div></div></div><div class="wrap">${oben}<p style="padding:24px 0 60px"><a class="tp-knopf" href="/liga">Zur Liga</a></p></div>`;
      return;
    }
    const r = d.rennen, bild = `/${window.LigaKarte.banner(d.serie)}`;
    main.style.setProperty("--k", farbe(gruppe));
    const oben2 = [...main.querySelectorAll(".tp-wahl")].map((e) => e.scrollLeft);
    main.innerHTML = `<div class="tp-held"${bild ? ` style="--bild:url('${esc(bild)}')"` : ""}><div class="wrap"><div class="tp-held-text"><p class="tp-art">Tippspiel · ${esc(d.serie.name)}</p><h1>${esc(r.titel)}</h1><p class="tp-wo">${[r.strecke && !r.titel.includes(r.strecke) ? esc(r.strecke) : "", `${datum(r.start, true)} um ${zeit(r.start)}&nbsp;Uhr`].filter(Boolean).join(" · ")}</p></div><div class="tp-uhr" id="tp-uhr"></div></div></div>
      <div class="wrap">${oben}${auswahl()}${gewinn()}<div class="tp-raster"><div>${linkeSeite()}</div><aside class="tp-seite">${rechteSeite()}</aside></div></div>`;
    main.querySelectorAll(".tp-wahl").forEach((e, i) => { if (oben2[i] !== undefined) e.scrollLeft = oben2[i]; else { const a = e.querySelector("[aria-pressed=true]"); if (a) e.scrollLeft = a.offsetLeft - e.offsetLeft - 40; } });
    neu = null;
    uhr();
    uhrLauf = setInterval(uhr, 1000);
  }

  /* ---------- Bedienen ---------- */
  main.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || beschaeftigt) return;
    const x = b.dataset;
    let fokus = "";
    if (x.serie) return wechsle(x.serie, "");
    if (x.rennen) return wechsle(d.serie.id, x.rennen);
    if ("speichern" in x) return speichern();
    if ("loeschen" in x) {
      if (!window.confirm("Alle deine Tipps und Punkte in jeder Season endgültig löschen? Du verschwindest damit auch aus der Hall of Fame des Tippspiels. Das lässt sich nicht rückgängig machen.")) return;
      if (await sende({ aktion: "loeschen" })) await laden();
      return;
    }
    if (x.gruppe) { gruppe = x.gruppe; aktiv = offen() ? naechster() : null; fokus = `.tp-klassen [data-gruppe="${CSS.escape(x.gruppe)}"]`; }
    else if (x.slot !== undefined) { const i = Number(x.slot); if (mein(i)) setze(i, null); aktiv = i; fokus = `[data-slot="${i}"]`; }
    else if (x.f) {
      let i = aktiv;
      if (i === null || mein(i)) i = naechster();
      if (i === null) return;
      if (i < 3) { const a = tipp.p[gruppe].indexOf(x.f); if (a >= 0) tipp.p[gruppe][a] = null; }
      setze(i, x.f); neu = i; aktiv = naechster(); fokus = `[data-f="${CSS.escape(x.f)}"]`;
    } else if ("joker" in x) { tipp.joker = !tipp.joker; entwurfMerken(); fokus = "[data-joker]"; }
    else if ("alle" in x) alleTipper = true;
    else return;
    zeichne();
    const ziel = fokus && main.querySelector(fokus);
    if (ziel) ziel.focus({ preventScroll: !b.classList.contains("tp-weiter") });
  });

  laden();
})();
