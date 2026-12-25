/* Fahrerbereich der Darkline Liga: Login, Profil, Serien, Rennen aller Serien, An- und Abmeldung */
(function () {
  "use strict";
  const API = "api/liga?r=fahrer";
  const $ = (id) => document.getElementById(id);
  const main = $("fb-main");
  // Vorschau (/fahrerbereich?vorschau): Beispieldaten statt Login, nichts wird gespeichert.
  const VORSCHAU = new URLSearchParams(location.search).has("vorschau");
  const VORSCHAU_TEXT = "Das ist die Vorschau mit Beispieldaten, hier wird nichts gespeichert. Melde dich mit Discord an, um selbst mitzufahren.";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const zeitFormat = (o) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", ...o });
  const datum = (s) => zeitFormat({ weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(s));
  const uhr = (s) => zeitFormat({ hour: "2-digit", minute: "2-digit" }).format(new Date(s)) + " Uhr";
  const md = (t) => (window.marked && window.DOMPurify ? window.DOMPurify.sanitize(window.marked.parse(String(t))) : `<p>${esc(t)}</p>`);
  const FARBEN = ["rot", "blau", "lila", "gruen", "gelb", "tuerkis"];
  const farbe = (f) => `s-${FARBEN.includes(f) ? f : "rot"}`;
  const FEHLER = {
    abgebrochen: "Die Anmeldung wurde abgebrochen.",
    ungueltig: "Die Anmeldung ist abgelaufen. Bitte versuche es noch einmal.",
    konfiguration: "Die Anmeldung ist noch nicht eingerichtet. Bitte sag der Rennleitung Bescheid.",
    discord: "Discord hat nicht geantwortet. Bitte versuche es noch einmal.",
    "kein-mitglied": "Fast geschafft: Du bist noch nicht auf unserem Discord-Server. Tritt zuerst bei, dann klappt die Anmeldung.",
    technik: "Technischer Fehler. Bitte versuche es gleich noch einmal.",
  };

  let stand = null;
  let beschaeftigt = false;
  let profilOffen = false;  // false oder die Profilkarte im Bearbeiten: "alle", "nummer", "iracing", "oeffentlich"
  let briefingOffen = false;
  let hinweiseOffen = true; // Streckenhinweise sind kurz und wichtig, deshalb zuerst offen
  let starterOffen = false;
  let ansicht = "uebersicht"; // "uebersicht", "rennen", "team", "community", "reports", "sichtung", "profil"
  // Reiter stehen in der Adresse (#rennen, #veranstalten …), damit „Zurück“ im Browser Schritt für Schritt zurückgeht
  // und man einen Reiter direkt verlinken kann. Die Übersicht hat keinen Anker.
  const ANKER = { rennen: "rennen", team: "team", community: "veranstalten", reports: "reports", sichtung: "sichtung", profil: "profil" };
  const ausAnker = (h) => Object.keys(ANKER).find((k) => "#" + ANKER[k] === h) || "uebersicht";
  ansicht = ausAnker(location.hash);
  let reportEntwurf = {};
  let filter = null;       // "meine", "alle" oder eine Serienkennung
  let auswahl = null;      // Kennung des Rennens im großen Block
  let karteWahl = 0;       // gezeigte Fahrerkarte, falls jemand in mehreren Serien fährt
  let sichtungDaten = null; // eigene Sichtung: { laedt, liste, fehler }

  $("year").textContent = new Date().getFullYear();

  // Gleiche Motive wie auf der Ligaseite
  const { bildVon, banner } = window.LigaKarte;
  const serieVon = (id) => stand.serien.find((s) => s.id === id);
  const rennBild = (r) => {
    // Community-Rennen: eigener Banner des Veranstalters, sonst ein Livery-Bild
    if (r.community && r.community.banner) return `api/liga?r=bild&k=community-${encodeURIComponent(r.community.id)}&v=${encodeURIComponent(r.community.banner)}`;
    const s = serieVon(r.serie);
    return r.serie ? bildVon(r.serie, s && s.bildVersion, s) : banner(null);
  };
  const motiv = (src) => `style="background-image:url('${esc(src)}')"`;

  function statusChip(r) {
    if (r.status === "abgesagt") return '<span class="fb-status abgesagt">Abgesagt</span>';
    if (r.ich && r.ich.status === "starter") return '<span class="fb-status starter">Dabei</span>';
    if (r.ich) return `<span class="fb-status warteliste">Warteliste · Platz ${r.ich.platz}</span>`;
    if (r.offen && r.anmeldungFolgt) return '<span class="fb-status geschlossen">Anmeldung folgt</span>';
    if (!r.offen || r.anmeldungZu) return '<span class="fb-status geschlossen">Anmeldung geschlossen</span>';
    return '<span class="fb-status">Nicht angemeldet</span>';
  }

  const artBadge = (typ) => (typ === "community" ? '<span class="liga-art klein event">Community</span>' : `<span class="liga-art klein ${typ === "event" ? "event" : "liga"}">${typ === "event" ? "Event" : "Liga"}</span>`);
  // Community-Rennen: Veranstalter und „Darkline Sponsored“ statt Seriennamen
  const katBadge = (k) => window.LigaKarte.kategorieBadge(k, true);
  const serienTag = (r) => {
    if (r.community) return `${artBadge("community")} ${katBadge(r.community.kategorie)} <span class="fb-serie-tag s-gelb">von ${esc(r.community.veranstalter)}</span>${r.community.sponsored ? ' <span class="fb-serie-tag s-gelb">★ Darkline Sponsored</span>' : ""}`;
    return r.serieName ? `${artBadge(r.serieTyp)} ${katBadge(r.serieKategorie)} <span class="fb-serie-tag ${farbe(r.serieFarbe)}">${esc(r.serieName)}</span>` : "";
  };
  const communityIrating = (c) => (c.iratingMin != null && c.iratingMax != null ? `iRating ${c.iratingMin} bis ${c.iratingMax}` : c.iratingMin != null ? `iRating ab ${c.iratingMin}` : c.iratingMax != null ? `iRating bis ${c.iratingMax}` : "");
  const voraussetzungen = (c) => [communityIrating(c), c.art === "team" ? "Teamrennen: nur mit Liga-Team" : "", c.zugang === "freigabe" ? "Teilnahme nach Freigabe durch den Veranstalter" : ""].filter(Boolean).join(" · ");

  function belegung(r) {
    const teile = [r.plaetze ? `${r.starter.length} von ${r.plaetze} Plätzen` : `${r.starter.length} gemeldet`];
    if (r.warteliste.length) teile.push(`${r.warteliste.length} auf der Warteliste`);
    return teile.join(" · ");
  }

  // Season mit gemeinsamer Platzzahl über alle Klassen: Ist sie voll, geht es auf die Warteliste.
  const seasonVoll = (s) => !!s.season && s.season.belegt >= s.season.plaetze;
  // Volle Klassen bleiben wählbar, man kommt dort auf die Warteliste.
  const klassenText = (k, belegung) => { const b = (belegung || {})[k]; return !b ? k : b.belegt >= b.plaetze ? `${k} · voll, Warteliste` : `${k} · ${b.plaetze - b.belegt} frei`; };
  function klassenAuswahl(id, klassen, belegung) {
    if (klassen.length < 2) return "";
    return `<select id="fz-${esc(id)}" aria-label="Fahrzeugklasse wählen"><option value="">Klasse wählen</option>${klassen.map((k) => `<option value="${esc(k)}">${esc(klassenText(k, belegung))}</option>`).join("")}</select>`;
  }

  const GESCHLOSSEN = '<span class="fb-zu">Anmeldung geschlossen</span>';
  const FOLGT = '<span class="fb-zu folgt">Anmeldung folgt</span>';
  // Die Season, in der dieser Fahrer noch fehlt. Bei Events gibt es keine Gäste, dort zählt die Anmeldung zum Rennen.
  const offeneSeason = (r) => { const s = stand.serien.find((x) => x.id === r.serie); return s && s.typ !== "event" && !s.ich && !s.aufAnfrage && s.anmeldungOffen ? s : null; };
  const NUR_FREIGABE = '<span class="fb-zu">Nur nach Freigabe</span>';
  // Private Season: Anfrage statt Anmeldung, bei offener Anfrage der Stand
  const anfrageAktion = (s) => (s.anfrage
    ? `<span class="fb-zu wartet">Anfrage gestellt</span><button type="button" class="fb-abmelden fb-a-weg" data-serie-aktion="serie-anfrage-zurueck" data-serie="${esc(s.id)}">Zurückziehen</button>`
    : `${klassenAuswahl("s-" + s.id, s.fahrzeugklassen, s.belegung)}${modellAuswahl(s)}<button type="button" class="fb-knopf fb-melden" data-serie-aktion="serie-anfragen" data-serie="${esc(s.id)}">Beitritt anfragen</button>`);
  // Fahrzeug für die Season: Pflicht, wenn die Season eine Liste erlaubter Modelle hat. Ein Wechsel später nur nach den Regeln der Season.
  // Multiclass: Fahrzeuge nach Klasse gruppiert; mit gewählter Klasse nur deren Fahrzeuge (plus die ohne bekannte Klasse).
  function modellOptionen(s, wert = "", klasse = "") {
    const zu = s.modellKlassen || {};
    const opt = (m) => `<option value="${esc(m)}"${zu[m] ? ` data-klasse="${esc(zu[m])}"` : ""}${m === wert ? " selected" : ""}>${esc(m)}</option>`;
    const leer = `<option value="">${klasse ? `Fahrzeug wählen (${esc(klasse)})` : "Fahrzeug wählen"}</option>`;
    if (!Object.keys(zu).length) return leer + s.modelle.map(opt).join("");
    const reihenfolge = [...(s.fahrzeugklassen || []).filter((k) => !klasse || k === klasse), ""];
    return leer + reihenfolge.map((k) => {
      const autos = s.modelle.filter((m) => (zu[m] || "") === k);
      if (!autos.length) return "";
      const titel = k || (Object.keys(zu).length ? "Weitere Fahrzeuge" : "");
      return titel ? `<optgroup label="${esc(titel)}">${autos.map(opt).join("")}</optgroup>` : autos.map(opt).join("");
    }).join("");
  }
  const modellAuswahl = (s, wert = "") => ((s.modelle || []).length ? `<select data-modell="${esc(s.id)}" aria-label="Fahrzeug wählen">${modellOptionen(s, wert)}</select>` : "");
  // Klasse gewählt: Fahrzeugliste neu aufbauen (Ausblenden einzelner Einträge kann Safari auf dem iPhone nicht).
  // Fahrzeug gewählt: passende Klasse automatisch setzen.
  document.addEventListener("change", (e) => {
    const t = e.target;
    const klasse = t.closest && t.closest('select[id^="fz-"]');
    const modell = klasse ? klasse.parentElement.querySelector("select[data-modell]") : t.closest && t.closest("select[data-modell]");
    if (!modell) return;
    const s = (stand.serien || []).find((x) => x.id === modell.dataset.modell);
    if (!s) return;
    const zeile = modell.closest(".fb-fahrzeug"), grund = zeile && zeile.querySelector(".fb-grund");
    if (grund) { const f = (stand.fahrzeuge || {})[s.id] || {}; grund.hidden = !modell.value || modell.value === f.modell || modell.value === f.antrag; }
    if (klasse) {
      const bisher = modell.value;
      modell.innerHTML = modellOptionen(s, bisher, klasse.value);
      if (modell.value !== bisher) modell.value = "";
      return;
    }
    const wahl = modell.parentElement.querySelector('select[id^="fz-"]');
    const k = (s.modellKlassen || {})[modell.value];
    if (wahl && k && wahl.value !== k && [...wahl.options].some((o) => o.value === k)) {
      const auto = modell.value;
      wahl.value = k;
      modell.innerHTML = modellOptionen(s, auto, k);
    }
  });
  // Über der iRating-Grenze der Season: statt des Knopfs steht der Grund
  const seasonKnopf = (s) => s.iratingSperre ? `<span class="fb-klein fb-sperre">${esc(s.iratingSperre)}</span>` : `${modellAuswahl(s)}<button type="button" class="fb-knopf fb-melden" data-serie-aktion="serie-anmelden" data-serie="${esc(s.id)}">${seasonVoll(s) ? "Auf die Warteliste der Season" : "Für die Season anmelden"}</button>`;
  // Begründung für einen Antrag an die Rennleitung. Das Feld erscheint erst, wenn wirklich etwas anderes gewählt ist.
  const grundFeld = (id, frage, beispiel) => `<div class="fb-feld fb-grund" hidden><label for="${esc(id)}">${frage}</label><textarea id="${esc(id)}" maxlength="300" rows="3" placeholder="${beispiel}"></textarea><small class="fb-klein">Pflichtfeld, die Rennleitung liest es bei ihrer Entscheidung.</small></div>`;
  // Liefert die Begründung. Fehlt sie, wird das Feld markiert und null zurückgegeben.
  function grundLesen(feld) {
    const wert = feld.value.trim();
    if (wert.length >= 5) return wert;
    feld.setAttribute("aria-invalid", "true");
    feld.focus();
    meldung("Bitte schreib eine kurze Begründung dazu.");
    return null;
  }
  // Startnummer: neu und noch nicht beantragt?
  const nummerNeu = () => { const n = Number($("p-nr").value), p = stand.fahrer.profil || {}; return !!p.nummer && n > 0 && n !== p.nummer && n !== stand.fahrer.nummerWunsch; };
  document.addEventListener("input", (e) => {
    if (e.target.closest && e.target.closest(".fb-grund")) return e.target.removeAttribute("aria-invalid");
    if (e.target.id === "p-nr" && $("p-grund")) $("p-grund").closest(".fb-grund").hidden = !nummerNeu();
  });
  // Eigenes Fahrzeug in einer Season und Wechsel
  function fahrzeugZeile(s) {
    const f = (stand.fahrzeuge || {})[s.id];
    if (!f || !(s.modelle || []).length) return "";
    const regel = f.freiUebrig > 0 ? `${f.freiUebrig} freier Wechsel übrig` : "Wechsel nur mit Zustimmung der Rennleitung";
    const antrag = f.antrag ? `<small class="fb-antrag"><span class="fb-wartet">Wartet auf Freigabe</span>Wechsel auf ${esc(f.antrag)} beantragt, die Rennleitung entscheidet.</small>` : "";
    return `<div class="fb-fahrzeug"><small>Dein Fahrzeug: <b>${esc(f.modell)}</b> · ${esc(regel)}</small>${antrag}<div class="fb-fahrzeug-wechsel">${modellAuswahl(s, f.antrag || f.modell)}${f.freiUebrig > 0 ? "" : grundFeld(`fg-${s.id}`, "Warum möchtest du wechseln?", "Zum Beispiel: Ich komme mit dem Auto nicht zurecht.")}<button type="button" class="fb-abmelden fb-a-aendern" data-fahrzeug-wechsel="${esc(s.id)}">${f.freiUebrig > 0 ? "Fahrzeug wechseln" : "Wechsel beantragen"}</button></div></div>`;
  }
  const dabeiStatus = (r) => {
    if (r.ich.status !== "starter") return `<span class="fb-dabei warte">Warteliste, Platz ${Number(r.ich.platz)}</span>`;
    return `<span class="fb-dabei"><i aria-hidden="true">✓</i>${r.ich.quelle === "rennen" && offeneSeason(r) ? "Als Gast dabei" : "Du bist dabei"}</span>`;
  };

  // Ältere Profile können noch ohne die inzwischen verpflichtende Startnummer gespeichert sein.
  const profilFertig = () => !!(stand.fahrer.profil && stand.fahrer.profil.nummer);

  function aktionHtml(r) {
    if (!r.offen) return r.status === "abgesagt" ? "" : r.ich ? dabeiStatus(r) : GESCHLOSSEN;
    const season = profilFertig() ? offeneSeason(r) : null;
    if (r.ich) return `${dabeiStatus(r)}${season ? `${klassenAuswahl("h-" + r.id, r.fahrzeugklassen, season.belegung)}${seasonKnopf(season)}` : ""}<button type="button" class="fb-abmelden fb-a-weg" data-aktion="abmelden" data-rennen="${esc(r.id)}" data-quelle="${esc(r.ich.quelle)}">Vom Rennen abmelden</button>`;
    if (r.anmeldungZu) return r.anmeldungFolgt ? FOLGT : GESCHLOSSEN;
    if (r.nurFreigegeben) return NUR_FREIGABE;
    if (!profilFertig()) return '<button type="button" class="fb-knopf fb-melden" data-profil="1">Erst Profil ausfüllen</button>';
    // Community-Rennen mit Freigabe: Anfrage an den Veranstalter statt direkter Anmeldung
    const c = r.community;
    if (c && c.zugang === "freigabe" && !c.eigenes) {
      return c.anfrage
        ? `<span class="fb-zu wartet">Anfrage gestellt, der Veranstalter entscheidet</span><button type="button" class="fb-abmelden fb-a-weg" data-community-teilnahme="zurueck" data-id="${esc(c.id)}">Zurückziehen</button>`
        : `<button type="button" class="fb-knopf fb-melden" data-community-teilnahme="anfragen" data-id="${esc(c.id)}">Teilnahme anfragen</button>`;
    }
    const voll = r.plaetze && r.starter.length >= r.plaetze;
    // In einer Season ist die Anmeldung für alle Runden der Normalfall. Ein einzelnes Rennen als Gast gibt es nur nach Freigabe der Rennleitung (Reglement 2.2).
    if (r.gastAnfrage) return `<span class="fb-zu wartet">Gastanfrage gestellt, die Rennleitung entscheidet</span><button type="button" class="fb-abmelden fb-a-weg" data-aktion="gast-anfrage-zurueck" data-rennen="${esc(r.id)}">Zurückziehen</button>`;
    if (r.gastNoetig && r.ohneGaeste) return `${season ? `${klassenAuswahl("h-" + r.id, r.fahrzeugklassen, season.belegung)}${seasonKnopf(season)}` : ""}<span class="fb-gast"><span class="fb-gast-zu">Keine Gaststarter in diesem Rennen</span><small>${season ? "Mitfahren geht nur mit der Season-Anmeldung" : "Die Rennleitung hat dieses Rennen für Gäste gesperrt"}</small></span>`;
    if (r.gastNoetig) return `${klassenAuswahl("h-" + r.id, r.fahrzeugklassen, season && season.belegung)}${season ? seasonKnopf(season) : ""}<span class="fb-gast"><button type="button" class="fb-knopf ${season ? "zweit fb-gast-knopf" : "fb-melden"}" data-aktion="gast-anfragen" data-rennen="${esc(r.id)}">Als Gast anfragen</button><small>Als Gast nur dieses Rennen, ohne Punkte. Die Rennleitung gibt dich frei.</small></span>`;
    if (season) return `${klassenAuswahl("h-" + r.id, r.fahrzeugklassen, season.belegung)}${seasonKnopf(season)}<button type="button" class="fb-abmelden fb-a-aendern" data-aktion="anmelden" data-rennen="${esc(r.id)}">${voll ? "Nur dieses Rennen, auf die Warteliste" : "Nur dieses Rennen als Gast"}</button>`;
    return `${klassenAuswahl("h-" + r.id, r.fahrzeugklassen)}<button type="button" class="fb-knopf fb-melden" data-aktion="anmelden" data-rennen="${esc(r.id)}">${voll ? "Auf die Warteliste" : "Jetzt anmelden"}</button>`;
  }

  const fakt = (titel, wert, klasse) => (wert ? `<div class="${klasse || ""}"><dt>${esc(titel)}</dt><dd>${esc(wert)}</dd></div>` : "");
  // Vorne stehen Startnummer und Flagge, auf der Warteliste hinten zusätzlich der Platz. Mit Profil (nur nach Zustimmung) ist die ganze Zeile anklickbar.
  const namenListe = (liste, ichName, warten) => liste.map((f, i) => `<li class="${f.name === ichName ? "ich" : ""}${f.pid ? " mit-profil" : ""}" data-fz="${esc(f.fahrzeugklasse || "")}"><em>${f.nummer ? `#${esc(f.nummer)}` : ""}</em><i class="fb-starter-land">${f.land ? window.LigaKarte.flagge(f.land) : ""}</i><span>${f.pid ? `<a href="/fahrer?id=${encodeURIComponent(f.pid)}" target="_blank" rel="noopener" title="Profil von ${esc(f.name)} öffnen">${esc(f.name)}</a>` : esc(f.name)}</span>${warten ? `<small class="platz">Platz ${i + 1}</small>` : ""}${f.team ? `<small>${esc(f.team)}</small>` : ""}${f.gast ? '<small class="gast">Gast</small>' : ""}${f.fahrzeugklasse ? `<small class="fz" style="--fz:${window.LigaKarte.fahrzeugFarbe(f.fahrzeugklasse)}">${esc(f.fahrzeugklasse)}</small>` : ""}</li>`).join("");

  // Trägt die Rennleitung bei einer Liga doch Zugangsdaten ein, werden sie auch angezeigt.
  const zeigeZugang = (r) => r.zugangNoetig || !!r.server || !!r.passwort || !!r.passwortAb;
  // Ein Feld für Session oder Passwort: der Wert mit Knopf zum Kopieren, sonst ruhig der Hinweis, wann oder woher er kommt
  const zugangsFeld = (titel, wert, leer, klein) => `<div class="fb-renntag-zugang${wert ? "" : " wartet"}"><div><span>${esc(titel)}</span><b>${esc(wert || leer)}</b>${!wert && klein ? `<small>${esc(klein)}</small>` : ""}</div>${wert ? `<button type="button" class="fb-abmelden fb-a-neutral" data-kopieren="${esc(wert)}" aria-label="${esc(titel)} kopieren">Kopieren</button>` : ""}</div>`;
  // Das Passwort ist eingetragen, aber erst kurz vor dem Start sichtbar: dann steht da, ab wann
  const passwortFeld = (r, sonst) => zugangsFeld("Passwort", r.passwort, r.passwortAb ? `Ab ${uhr(r.passwortAb)}` : sonst, r.passwortAb ? "1 Std. vor dem Start" : "");

  // Pflicht-Briefing: bis zum Start offen, solange der Fahrer es nicht bestätigt hat
  const briefingFehlt = (r) => !!r.briefingPflicht && !r.briefingBestaetigt && new Date(r.start) > new Date();
  // Nach der eigenen Bestätigung geändert: Der Fahrer muss neu bestätigen, oder (in den letzten 24 Stunden) nur noch einmal hineinschauen
  const briefingGeaendert = (r) => !!r.briefingPflicht && !!r.briefingNeu && new Date(r.start) > new Date();
  // Noch vorläufig: lesen ja, bestätigen erst mit der endgültigen Fassung
  const briefingVorlaeufig = (r) => !!r.briefingVorlaeufig && !!r.briefing && !r.community;
  const briefingFristText = (r) => (new Date(r.briefingFrist) > new Date() ? `bis ${wann(r.briefingFrist)}` : "jetzt sofort");
  // Das Briefing steht immer an derselben Stelle, direkt unter der Ablaufleiste. Unbestätigt ist es offen und hervorgehoben, der Knopf steht unter dem Text.
  function briefingBlock(r) {
    const text = `<div class="fb-briefing">${r.briefing ? md(r.briefing) : "<p>Das Briefing folgt vor dem Rennen.</p>"}</div>`;
    const bestaetigen = (knopf) => `<button type="button" class="fb-knopf" data-briefing-ok="${esc(r.id)}">${knopf}</button>`;
    if (briefingFehlt(r)) return `<section class="fb-pflicht" id="fb-briefing" aria-labelledby="fb-pflicht-titel">
      <div class="fb-pflicht-kopf"><span class="fb-pflicht-marke">Pflicht</span><h4 id="fb-pflicht-titel">${briefingGeaendert(r) ? "Briefing geändert: bitte neu bestätigen" : "Briefing lesen und bestätigen"}</h4></div>
      ${briefingGeaendert(r) ? `<p class="fb-pflicht-frist">Die Rennleitung hat das Briefing ${esc(wann(r.briefingGeaendert))} geändert. Deine frühere Bestätigung gilt deshalb nicht mehr.</p>` : ""}
      <p class="fb-pflicht-frist">Bitte bestätige <b>${esc(briefingFristText(r))}</b>. Ohne Bestätigung wirst du vom Rennen ausgeschlossen.</p>
      ${text}
      <div class="fb-pflicht-fuss">${bestaetigen("Gelesen und bestätigt")}<p>Damit bestätigst du, dass du das Briefing gelesen hast und dich daran hältst.</p></div>
    </section>`;
    if (briefingVorlaeufig(r)) return `<details class="fb-briefing-box" id="fb-briefing"${briefingOffen ? " open" : ""}><summary>Briefing und Renninfos<span class="fb-briefing-ok vorlaeufig">Vorläufig</span></summary>
      <p class="fb-briefing-neu">Dieses Briefing ist noch vorläufig und kann sich ändern.${r.ich ? " Bestätigen musst du erst die endgültige Fassung." : ""}${r.briefingGeaendert ? ` Letzte Änderung: ${esc(wann(r.briefingGeaendert))}.` : ""}</p>${text}</details>`;
    const ok = r.briefingPflicht && r.briefingBestaetigt;
    const neu = ok && briefingGeaendert(r);
    return `<details class="fb-briefing-box" id="fb-briefing"${briefingOffen || neu ? " open" : ""}><summary>${r.community ? "Beschreibung des Veranstalters" : "Briefing und Renninfos"}${ok ? `<span class="fb-briefing-ok">✓ Bestätigt am ${esc(zeitFormat({ day: "2-digit", month: "2-digit" }).format(new Date(r.briefingBestaetigt)))}, ${esc(uhr(r.briefingBestaetigt))}</span>` : ""}</summary>
      ${neu ? '<p class="fb-briefing-neu">Das Briefing wurde nach deiner Bestätigung noch geändert. Deine Bestätigung gilt weiter, bitte lies es trotzdem noch einmal.</p>' : ""}${text}${neu ? `<div class="fb-pflicht-fuss">${bestaetigen("Neue Fassung gelesen")}</div>` : ""}</details>`;
  }

  // Ablauf bis zum Start als Leuchten: grün erledigt, gelb Warteliste, dunkel noch offen
  function ablauf(r) {
    const schritte = [
      ["Profil", stand.fahrer.profil ? "on" : ""],
      ["Gemeldet", r.ich ? (r.ich.status === "starter" ? "on" : "warte") : ""],
      r.briefingPflicht ? ["Briefing", r.briefingBestaetigt ? "on" : "warte", r.briefingBestaetigt ? "" : "noch bestätigen"] : briefingVorlaeufig(r) ? ["Briefing", "", "noch vorläufig"] : ["Briefing", r.briefing || r.streckenHinweise ? "on" : ""],
      ...(zeigeZugang(r) ? [["Zugangsdaten", r.passwort ? "on" : ""]] : []),
    ];
    const text = { on: "erledigt", warte: "Warteliste", "": "noch offen" };
    return `<ol class="fb-ablauf" aria-label="Ablauf bis zum Start">${schritte.map(([name, st, zusatz]) => `<li class="${st}" aria-label="${name}: ${zusatz || text[st]}"><i aria-hidden="true"></i><span aria-hidden="true">${name}${zusatz ? ` ${zusatz}` : ""}</span></li>`).join("")}</ol>`;
  }

  function hauptRennen(r) {
    const schluss = r.offen && r.anmeldungZu && !r.ich ? "" : r.offen ? `${r.anmeldungZu ? "Abmeldung" : "Anmeldung und Abmeldung"} bis ${datum(r.schluss)}, ${uhr(r.schluss)}` : r.status === "abgesagt" ? "" : "Änderungen jetzt bitte im Discord an die Rennleitung.";
    // Bei Community-Rennen trägt der Veranstalter die Zugangsdaten ein, nicht die Rennleitung.
    const zugang = `${r.server ? zugangsFeld("Session", r.server) : ""}${zeigeZugang(r) && r.ich && r.ich.status === "starter" ? passwortFeld(r, r.community ? "Kommt vom Veranstalter" : "Kommt im Discord") : ""}`;
    const konflikt = r.konflikt && r.konflikt.length ? `<p class="fb-konflikt">Überschneidung mit: ${esc(r.konflikt.join(", "))}. Melde dich bei einem der Rennen ab.</p>` : "";
    return `<article class="fb-haupt ${farbe(r.serieFarbe)}${r.serieTyp === "event" ? " ist-event" : ""}">
      <div class="fb-haupt-bild" ${motiv(rennBild(r))} aria-hidden="true"></div>
      <div class="fb-haupt-kopf">
        <div><div class="lbl fb-haupt-kicker">${r.id === auswahl ? "Ausgewähltes Rennen" : r.ich ? "Dein nächster Start" : "Nächstes Rennen"}</div><div class="fb-tags">${serienTag(r)}${statusChip(r)}</div><h3 class="fb-titel">${esc(r.titel)}</h3><p class="fb-unter">${esc([r.strecke, datum(r.start), uhr(r.start)].filter(Boolean).join(" · "))}</p></div>
        <div class="fb-haupt-rechts"><div class="fb-countdown" data-start="${esc(r.start)}" aria-hidden="true"></div>${r.streckenBild ? `<img class="fb-streckenkarte" src="api/liga?r=bild&k=${encodeURIComponent(r.streckenBild.k)}&v=${encodeURIComponent(r.streckenBild.v)}" alt="Streckenkarte ${esc(r.strecke)}" loading="lazy">` : ""}</div>
      </div>
      ${ablauf(r)}
      ${window.LigaKarte.streamPill(window.LigaKarte.stream(r)) ? `<p class="fb-stream">${window.LigaKarte.streamPill(window.LigaKarte.stream(r))}</p>` : ""}
      ${konflikt}
      ${briefingBlock(r)}
      <div class="fb-aktion">${aktionHtml(r)}<p>${esc(schluss)}</p></div>
      <dl class="fb-fakten">
        ${r.community ? `${fakt("Veranstalter", `${r.community.veranstalter}${r.community.nummer ? ` #${r.community.nummer}` : ""}`)}${fakt("Stewarding", r.community.stewarding === "darkline" ? "Durch Darkline" : "Auf eigene Verantwortung")}${fakt("Voraussetzungen", voraussetzungen(r.community))}` : ""}
        ${fakt("Belegung", belegung(r))}${fakt("Fahrzeuge", r.fahrzeuge)}${fakt("Training", r.training)}${fakt("Qualifying", r.qualifying)}${fakt("Rennen", r.renndauer)}${fakt("Wetter", r.wetter)}
      </dl>
      ${zugang ? `<div class="fb-zugang">${zugang}</div>` : ""}
      ${r.streckenHinweise ? `<details class="fb-briefing-box fb-hinweise-box"${hinweiseOffen ? " open" : ""}><summary>Streckenhinweise (Eventnotes) · ${esc(r.streckenHinweise.name)}</summary><div class="fb-briefing">${md(r.streckenHinweise.text)}</div></details>` : ""}
      ${starterBlock(r)}
    </article>`;
  }

  // Die vollständige Liste, standardmäßig eingeklappt und mehrspaltig, damit auch große Felder übersichtlich bleiben
  function starterBlock(r) {
    const ichName = stand.fahrer.profil ? stand.fahrer.profil.iracingName : "";
    const anzahl = r.plaetze ? `${r.starter.length} von ${r.plaetze}` : String(r.starter.length);
    const suche = r.starter.length + r.warteliste.length > 12 ? '<input type="search" class="fb-suche" id="fb-suche" placeholder="Fahrer suchen" aria-label="Fahrer suchen">' : "";
    // Bei mehreren Fahrzeugklassen Knöpfe zum Filtern, in der Reihenfolge der Serie
    const je = {};
    [...r.starter, ...r.warteliste].forEach((f) => { if (f.fahrzeugklasse) je[f.fahrzeugklasse] = (je[f.fahrzeugklasse] || 0) + 1; });
    const reihe = r.fahrzeugklassen || [];
    const klassen = [...reihe.filter((k) => je[k]), ...Object.keys(je).filter((k) => !reihe.includes(k)).sort()];
    const filter = klassen.length > 1 ? `<div class="fb-starter-filter" role="group" aria-label="Nach Fahrzeugklasse filtern"><button type="button" data-starter-klasse="" aria-pressed="true">Alle</button>${klassen.map((k) => `<button type="button" data-starter-klasse="${esc(k)}" aria-pressed="false" style="--fz:${window.LigaKarte.fahrzeugFarbe(k)}">${esc(k)}<b>${je[k]}</b></button>`).join("")}</div>` : "";
    return `<details class="fb-starter-box"${starterOffen ? " open" : ""}><summary>Starterliste <span class="fb-starter-zahl">${esc(anzahl)}</span></summary>
      ${filter || suche ? `<div class="fb-starter-leiste">${filter}${suche}</div>` : ""}
      ${r.starter.length ? `<ol class="fb-namen fb-namen-spalten">${namenListe(r.starter, ichName)}</ol>` : '<p class="fb-klein">Noch niemand gemeldet.</p>'}
      ${r.warteliste.length ? `<h4>Warteliste (${r.warteliste.length})</h4><ol class="fb-namen fb-namen-spalten">${namenListe(r.warteliste, ichName, true)}</ol>` : ""}
      <p class="fb-klein fb-starter-leer" role="status" hidden>Kein Fahrer gefunden.</p>
    </details>`;
  }

  // Kurzfassung für die Seitenspalte
  function feldPanel(r, ausUebersicht) {
    const anzahl = r.plaetze ? `${r.starter.length}/${r.plaetze}` : String(r.starter.length);
    const anteil = r.plaetze ? Math.min(100, Math.round((r.starter.length / r.plaetze) * 100)) : 0;
    const frei = r.plaetze ? Math.max(0, r.plaetze - r.starter.length) : null;
    const je = {};
    r.starter.forEach((f) => { if (f.fahrzeugklasse) je[f.fahrzeugklasse] = (je[f.fahrzeugklasse] || 0) + 1; });
    const klassen = Object.entries(je).map(([k, n]) => `${k}: ${n}`).join(" · ");
    const eigen = !r.ich ? "Du bist nicht gemeldet" : r.ich.status === "starter" ? `Du bist dabei, Meldung Nr. ${r.ich.platz}` : `Du stehst auf Platz ${r.ich.platz} der Warteliste`;
    // Ab Serverstart zählen freie Plätze nicht mehr, melden kann sich dann niemand
    const gestartet = r.start && new Date(r.start) <= new Date();
    const zeilen = [gestartet ? "Session läuft" : frei === null ? "" : frei ? `${frei} ${frei === 1 ? "Platz" : "Plätze"} frei` : "Feld voll", !gestartet && r.warteliste.length ? `${r.warteliste.length} auf der Warteliste` : "", klassen].filter(Boolean).join(" · ");
    // Bis 60 Plätze als Startaufstellung, darüber würde es zu kleinteilig
    const ichStarter = r.ich && r.ich.status === "starter" ? r.ich.platz - 1 : -1;
    const grafik = r.plaetze && r.plaetze <= 60
      ? `<div class="fb-startfeld" role="img" aria-label="${r.starter.length} von ${r.plaetze} Plätzen belegt">${Array.from({ length: r.plaetze }, (_, i) => `<i class="${i === ichStarter ? "ich" : i < r.starter.length ? "voll" : ""}"></i>`).join("")}</div>`
      : r.plaetze ? `<div class="fb-balken" role="img" aria-label="${anteil} Prozent belegt"><i style="width:${anteil}%"></i></div>` : "";
    return `<section class="fb-panel ${farbe(r.serieFarbe)}"><h3>Starterfeld <span>${esc(anzahl)}</span></h3>
      ${grafik}
      <p class="fb-feld-eigen ${r.ich ? r.ich.status : ""}">${esc(eigen)}</p>
      ${zeilen ? `<p class="fb-klein">${esc(zeilen)}</p>` : ""}
      <p class="fb-profil-link">${ausUebersicht ? `<button type="button" class="fb-link" data-rennen-oeffnen="${esc(r.id)}" data-starter="1">Ganze Liste anzeigen</button>` : '<button type="button" class="fb-link" data-starter-oeffnen="1">Ganze Liste anzeigen</button>'}</p>
    </section>`;
  }

  // Ruhige Terminliste. Angemeldet wird im großen Bereich oben, ein Klick auf die Zeile öffnet das Rennen dort.
  function weiteresRennen(r, mehrereSerien) {
    const start = new Date(r.start);
    const wann = `${zeitFormat({ weekday: "short" }).format(start).replace(".", "")} · ${uhr(r.start)}`;
    const strecke = r.strecke && !String(r.titel).includes(r.strecke) ? r.strecke : "";
    const belegt = r.plaetze ? `${r.starter.length}/${r.plaetze}` : String(r.starter.length);
    const abmelden = r.offen && r.ich ? `<button type="button" class="fb-abmelden fb-a-weg" data-aktion="abmelden" data-rennen="${esc(r.id)}" data-quelle="${esc(r.ich.quelle)}">Vom Rennen abmelden</button>` : "";
    // Gast für ein einzelnes Rennen: wählt das Rennen oben aus, dort stehen Klasse und Anfrage
    const gastMoeglich = r.offen && !r.ich && !r.anmeldungZu && !r.nurFreigegeben && profilFertig();
    const gast = gastMoeglich && r.gastAnfrage ? '<span class="fb-gast-chip">Gastanfrage offen</span>'
      : gastMoeglich && r.gastNoetig && r.ohneGaeste ? '<span class="fb-gast-chip zu">Ohne Gäste</span>'
      : gastMoeglich && r.gastNoetig ? `<button type="button" class="fb-abmelden fb-a-aendern" data-waehle="${esc(r.id)}">Als Gast anfragen</button>` : "";
    return `<li class="fb-termin ${farbe(r.serieFarbe)}${r.serieTyp === "event" ? " ist-event" : ""}">
      <div class="fb-termin-datum"><b>${esc(zeitFormat({ day: "2-digit" }).format(start))}</b><small>${esc(zeitFormat({ month: "short" }).format(start).replace(".", ""))}</small></div>
      <div class="fb-termin-karte">${r.streckenBild ? `<img src="api/liga?r=bild&k=${encodeURIComponent(r.streckenBild.k)}&v=${encodeURIComponent(r.streckenBild.v)}" alt="" loading="lazy">` : ""}</div>
      <div class="fb-termin-text"><button type="button" class="fb-waehle" data-waehle="${esc(r.id)}">${esc(r.titel)}</button><small>${esc([strecke, wann, mehrereSerien ? r.serieName : "", `${belegt} gemeldet`].filter(Boolean).join(" · "))}</small>${r.konflikt && r.konflikt.length ? '<span class="fb-konflikt-kurz">Überschneidung</span>' : ""}</div>
      <div class="fb-termin-status">${statusChip(r)}${abmelden}${gast}</div>
    </li>`;
  }

  /* ---------- Renntag ---------- */
  const berlinTag = (t) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
  const RENNTAG_LISTE = [["sim", "Sim und Inhalte aktualisiert"], ["setup", "Setup geladen"], ["discord", "Discord offen"]];
  const hakenLesen = (id) => { try { return JSON.parse(localStorage.getItem(`dsrs-renntag-${id}`) || "{}"); } catch (e) { return {}; } };
  const hakenSetzen = (id, w) => { try { localStorage.setItem(`dsrs-renntag-${id}`, JSON.stringify(w)); } catch (e) { /* ohne Speicher gilt der Haken nur bis zum Neuladen */ } };

  // Erscheint nur am Tag eines eigenen Rennens, mit allem, was man vor dem Start braucht.
  const renntagRennen = () => stand.rennen.find((x) => x.ich && x.ich.status === "starter" && x.status !== "abgesagt" && berlinTag(x.start) === berlinTag(Date.now()));
  function renntagPanel() {
    const r = renntagRennen();
    if (!r) return "";
    const haken = hakenLesen(r.id);
    return `<section class="fb-renntag ${farbe(r.serieFarbe)}">
      <div class="fb-renntag-kopf">
        <div><div class="lbl">Heute ist Renntag</div><h2>${esc(r.titel)}</h2><p>${esc([r.serieName, r.strecke, uhr(r.start)].filter(Boolean).join(" · "))}</p></div>
        <div class="fb-countdown" data-start="${esc(r.start)}" aria-hidden="true"></div>
      </div>
      ${zeigeZugang(r) ? "" : '<p class="fb-klein">Du brauchst keine Zugangsdaten. Die Session findest du in iRacing bei unserer Liga.</p>'}
      <div class="fb-renntag-reihe${zeigeZugang(r) ? "" : " ohne-zugang"}">
        ${zeigeZugang(r) ? `${zugangsFeld("Session", r.server, r.community ? "Kommt vom Veranstalter" : "Kommt im Discord")}${passwortFeld(r, r.community ? "Kommt vom Veranstalter" : "Kommt im Discord")}` : ""}
        <dl class="fb-fakten">${fakt("Training", r.training)}${fakt("Qualifying", r.qualifying)}${fakt("Rennen", r.renndauer)}${fakt("Wetter", r.wetter)}</dl>
      </div>
      ${briefingFehlt(r) ? `<div class="fb-pflicht fb-pflicht-kurz"><p><b>${briefingGeaendert(r) ? "Das Briefing wurde geändert, deine Bestätigung gilt nicht mehr." : "Du hast das Briefing noch nicht bestätigt."}</b> Bitte ${briefingGeaendert(r) ? `bestätige es ${esc(briefingFristText(r))} neu` : `hol das ${esc(briefingFristText(r))} nach`}, sonst wirst du vom Rennen ausgeschlossen.</p><button type="button" class="fb-knopf" data-briefing-oeffnen="${esc(r.id)}">Briefing lesen und bestätigen</button></div>` : briefingGeaendert(r) ? `<div class="fb-pflicht fb-pflicht-kurz"><p><b>Das Briefing wurde noch geändert.</b> Deine Bestätigung gilt weiter, bitte lies die neue Fassung.</p><button type="button" class="fb-knopf" data-briefing-oeffnen="${esc(r.id)}">Neue Fassung lesen</button></div>` : ""}
      <ul class="fb-renntag-liste">${r.briefingBestaetigt ? '<li class="fb-renntag-fertig">✓ Briefing bestätigt</li>' : ""}${RENNTAG_LISTE.map(([k, t]) => `<li><label><input type="checkbox" data-haken="${k}" data-rennen="${esc(r.id)}"${haken[k] ? " checked" : ""}> ${esc(t)}</label></li>`).join("")}</ul>
      <p class="fb-profil-link"><button type="button" class="fb-knopf zweit" data-rennen-oeffnen="${esc(r.id)}">Briefing und Starterliste</button></p>
    </section>`;
  }

  function kalenderPanel() {
    if (!stand.kalender || !stand.fahrer.profil) return "";
    const adresse = `${location.origin}${stand.kalender}`;
    return `<section class="fb-panel"><h3>Kalender</h3><p class="fb-klein">Deine Rennen automatisch im Kalender, auch wenn sich Termine verschieben. Der Link ist persönlich, bitte nicht weitergeben.</p><div class="fb-kalender"><a class="fb-knopf zweit" href="${esc(adresse.replace(/^https?:/, "webcal:"))}">Kalender abonnieren</a><button type="button" class="fb-abmelden fb-a-neutral" data-kopieren="${esc(adresse)}">Link kopieren</button></div></section>`;
  }

  function serienPanel() {
    // Geschlossene Serien, in denen der Fahrer nicht ist, haben hier nichts zu tun. „Anmeldung folgt“ bleibt als Ausblick stehen.
    const offene = stand.serien.filter((s) => s.status !== "beendet" && (s.ich || s.anfrage || s.anmeldungOffen || s.status === "geplant"));
    if (!offene.length) return "";
    const zeilen = offene.map((s) => {
      let aktion = "";
      if (s.ich) aktion = `<span class="fb-dabei${s.warteliste ? " warten" : ""}"><i aria-hidden="true">${s.warteliste ? "⏳" : "✓"}</i>${s.warteliste ? `Warteliste · Platz ${s.warteliste}` : "Dabei"}</span><button type="button" class="fb-abmelden fb-a-neutral" data-serie-aktion="serie-abmelden" data-serie="${esc(s.id)}" data-name="${esc(s.name)}" data-typ="${esc(s.typ)}">${window.LigaKarte.verlassenText(s.typ)}</button>`;
      else if (s.anfrage) aktion = anfrageAktion(s);
      else if (s.iratingSperre && s.anmeldungOffen && profilFertig()) aktion = `<span class="fb-klein fb-sperre">${esc(s.iratingSperre)}</span>`;
      else if (s.aufAnfrage && s.anmeldungOffen && profilFertig()) aktion = anfrageAktion(s);
      else if (s.anmeldungOffen && profilFertig()) aktion = `${klassenAuswahl("s-" + s.id, s.fahrzeugklassen, s.belegung)}${modellAuswahl(s)}<button type="button" class="fb-knopf fb-melden" data-serie-aktion="serie-anmelden" data-serie="${esc(s.id)}">${seasonVoll(s) ? "Auf die Warteliste" : "Jetzt anmelden"}</button>${s.typ !== "event" && stand.rennen.some((r) => r.serie === s.id && r.gastNoetig && r.offen && !r.ohneGaeste) ? `<button type="button" class="fb-abmelden fb-gast-link" data-gast-serie="${esc(s.id)}">oder einzelne Rennen als Gast</button>` : ""}`;
      else if (!s.anmeldungOffen) aktion = s.status === "geplant" ? FOLGT : GESCHLOSSEN;
      const info = [s.aufAnfrage && !s.ich ? `Privat${s.voraussetzungen ? `: ${s.voraussetzungen}` : ""}` : "", !s.ich && s.iratingGrenze ? `Bis ${Number(s.iratingGrenze).toLocaleString("de-DE")} iRating` : "", s.ich ? `${s.warteliste ? `Warteliste Platz ${s.warteliste}` : "Dabei"}${s.fahrzeugklasse ? ` · ${s.fahrzeugklasse}` : ""}` : "", s.einstufungDurchRennleitung ? "Einstufung durch Rennleitung" : s.formulaIratingFehlt ? "Formula-iRating im Profil fehlt" : s.klasse].filter(Boolean).join(" · ");
      return `<li class="${farbe(s.farbe)}${s.ich ? " dabei" : ""}"><span class="fb-serie-bild" ${motiv(bildVon(s.id, s.bildVersion, s))} aria-hidden="true"></span><div>${artBadge(s.typ)} ${katBadge(s.kategorie)} <a href="/liga?serie=${encodeURIComponent(s.id)}">${esc(s.name)}</a>${info ? `<small>${esc(info)}</small>` : ""}</div><div class="fb-serie-aktion">${aktion}</div>${s.ich ? fahrzeugZeile(s) : ""}</li>`;
    }).join("");
    return `<section class="fb-panel"><h3>Serien und Events</h3><ul class="fb-serien">${zeilen}</ul></section>`;
  }

  const abschnitt = (titel, meta, inhalt, zusatz) => `<section class="sheet"><div class="wrap">
    <div class="doc-head"><h2 class="wide">${esc(titel)}</h2><div class="doc-meta lbl">${esc(meta)}</div></div>
    ${zusatz || ""}<div class="liga-abschnitt-inhalt">${inhalt}</div>
  </div></section>`;

  // Ein Formular für alle Profildaten. Beim Bearbeiten einer Karte sind nur deren Felder sichtbar,
  // die übrigen bleiben versteckt im Formular und werden unverändert mitgeschickt.
  function profilForm(bereich) {
    const p = stand.fahrer.profil || {};
    const alle = bereich === "alle";
    const zeig = (b) => (alle || bereich === b ? "" : " hidden");
    const wunsch = stand.fahrer.nummerWunsch;
    const nummerHinweis = wunsch ? `Deine Änderung von #${esc(p.nummer)} auf #${esc(wunsch)} wartet auf die Rennleitung. Trage wieder ${esc(p.nummer)} ein, um sie zurückzuziehen.` : p.nummer ? "Trägst du eine andere Nummer ein, muss die Rennleitung sie bestätigen. Jede Nummer gibt es nur einmal." : "Jede Startnummer gibt es nur einmal. Spätere Änderungen muss die Rennleitung bestätigen.";
    const fuss = {
      alle: `Für die Registrierung brauchst du keine Season. Dein iRacing-Name erscheint in der Starterliste und, wenn du zustimmst, in der Fahrerübersicht. Startnummer, Land, Team, Link und Profilbild sieht jeder auf deinem öffentlichen Profil. iRacing-ID und iRating sieht nur die Rennleitung. Das iRating prüfen wir vor dem Saisonstart. Mehr dazu in der <a href="/datenschutz">Datenschutzerklärung</a>.`,
      iracing: "iRacing-ID und iRating sieht nur die Rennleitung. Das iRating prüfen wir vor dem Saisonstart.",
      oeffentlich: 'Das sieht jeder auf deinem öffentlichen Profil. Mehr dazu in der <a href="/datenschutz">Datenschutzerklärung</a>.',
      nummer: "",
    }[bereich] || "";
    return `<form class="fb-profil" id="fb-profil" novalidate>
      <div class="fb-gruppe fb-gruppe-zwei"${zeig("iracing")}>
        <div class="fb-feld"><label for="p-name">iRacing-Name</label><input id="p-name" autocomplete="off" maxlength="40" value="${esc(p.iracingName || "")}" required></div>
        <div class="fb-feld"><label for="p-cust">iRacing-ID</label><input id="p-cust" inputmode="numeric" autocomplete="off" maxlength="9" value="${esc(p.custId || "")}" required></div>
        <div class="fb-feld"><label for="p-ir">Sports-Car-iRating</label><input id="p-ir" inputmode="numeric" autocomplete="off" maxlength="5" value="${esc(p.irating ?? "")}" required></div>
        <div class="fb-feld"><label for="p-irf">Formula-iRating (freiwillig)</label><input id="p-irf" inputmode="numeric" autocomplete="off" maxlength="5" value="${esc(p.iratingFormula ?? "")}"><small class="fb-klein">Brauchst du für Formula-Serien und Formula-Community-Rennen mit iRating-Grenze.</small></div>
      </div>
      <div class="fb-gruppe"${zeig("nummer")}>
        <div class="fb-feld fb-feld-nummer"><label for="p-nr">Startnummer</label><input id="p-nr" inputmode="numeric" autocomplete="off" maxlength="3" placeholder="1 bis 999" value="${esc(wunsch ?? p.nummer ?? "")}" required></div>
        ${p.nummer ? grundFeld("p-grund", "Warum möchtest du eine andere Nummer?", "Zum Beispiel: Mit der Nummer fahre ich in allen Ligen.") : ""}
        <p class="fb-klein">${nummerHinweis}</p>
      </div>
      <div class="fb-gruppe"${zeig("oeffentlich")}>
        ${alle ? '<h4 class="fb-oeffentlich">Öffentlich auf deinem Profil, alles freiwillig</h4>' : ""}
        <div class="fb-gruppe-zwei">
          <div class="fb-feld"><label for="p-land">Land</label><select id="p-land"><option value="">Keine Angabe</option>${window.LigaFlaggen.LAENDER.map(([c, n]) => `<option value="${c}"${c === p.land ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
          <div class="fb-feld"><label for="p-team">Club oder Sim-Team außerhalb der Liga</label><input id="p-team" autocomplete="off" maxlength="40" value="${esc(p.team || "")}">${stand.team ? `<small class="fb-klein">Wird nicht angezeigt, solange du im Team ${esc(stand.team.name)} bist.</small>` : ""}</div>
        </div>
        <div class="fb-feld"><label for="p-kanal">Twitch- oder YouTube-Link</label><input id="p-kanal" autocomplete="off" maxlength="150" placeholder="https://www.twitch.tv/…" value="${esc(p.kanal || "")}"></div>
        <label class="fb-haken"><input type="checkbox" id="p-bild"${p.zeigeBild === false ? "" : " checked"}><span>Mein Discord-Profilbild auf dem Profil und der Fahrerkarte zeigen</span></label>
        <label class="fb-haken"><input type="checkbox" id="p-uebersicht"${p.uebersicht === true ? " checked" : ""}><span>Mich mit iRacing-Name und Startnummer in der öffentlichen Fahrerübersicht zeigen, auch bevor ich ein Rennen gefahren bin</span></label>
      </div>
      <div class="fb-profil-fuss">
        <button type="submit" class="fb-knopf">${stand.fahrer.profil ? "Speichern" : "Registrieren"}</button>
        ${stand.fahrer.profil ? '<button type="button" class="fb-knopf zweit" id="p-abbrechen">Abbrechen</button>' : ""}
        ${fuss ? `<p>${fuss}</p>` : ""}
      </div>
    </form>`;
  }

  // Profil in Karten: jede Karte hat ihren eigenen „Ändern“-Knopf und klappt nur sich selbst zum Formular auf.
  function profilKarte(bereich, titel, inhalt, extra) {
    const offen = profilOffen === bereich;
    return `<section class="fb-panel fb-pkarte${offen ? " offen" : ""}${extra ? ` ${extra}` : ""}" id="pk-${bereich}">
      <div class="fb-pkarte-kopf"><h3>${esc(titel)}</h3>${offen ? "" : `<button type="button" class="fb-knopf zweit fb-aendern" data-profil="${bereich}" aria-label="${esc(titel)} ändern"><i aria-hidden="true">✎</i> Ändern</button>`}</div>
      ${offen ? profilForm(bereich) : inhalt}
    </section>`;
  }

  function profilAnsicht() {
    const f = stand.fahrer;
    const p = f.profil;
    if (!p) {
      return `<div class="fb-raster">
        <div class="fb-haupt-spalte"><section class="fb-panel fb-panel-wichtig"><h3>Als Fahrer registrieren</h3>${profilForm("alle")}</section></div>
        <aside class="fb-seiten-spalte"><section class="fb-panel"><h3>Was du brauchst</h3><p class="fb-klein">Deinen iRacing-Namen, deine iRacing-ID (in iRacing unter Konto) und dein Sports-Car-iRating. Dazu eine Startnummer von 1 bis 999, die es in der Liga nur einmal gibt.</p><p class="fb-klein">Eine Season brauchst du dafür nicht. Deine Nummer bleibt auch ohne Season für dich reserviert.</p></section></aside>
      </div>`;
    }
    const bild = eigenesBild();
    const bildFehlt = p.zeigeBild === true && !bild;
    const wunsch = f.nummerWunsch;
    const zahl = (n) => (n == null || n === "" ? "–" : Number(n).toLocaleString("de-DE"));
    const zeile = (t, w) => `<div><dt>${esc(t)}</dt><dd>${w}</dd></div>`;
    const nummer = profilKarte("nummer", "Startnummer", `<p class="fb-pnummer">${p.nummer ? `#${esc(p.nummer)}` : "–"}</p>
      <p class="fb-klein">${wunsch ? `<span class="fb-wartet">Wartet auf Freigabe</span> Änderung auf <b>#${esc(wunsch)}</b> beantragt. Sie gilt, sobald die Rennleitung sie bestätigt.` : p.nummer ? "Deine Nummer steht auf deiner Fahrerkarte und in den Ergebnissen. Eine neue Nummer bestätigt die Rennleitung." : "Trag eine Startnummer ein, dann kannst du dich für Serien und Rennen anmelden."}</p>`, "fb-pkarte-nummer");
    const iracing = profilKarte("iracing", "iRacing", `<dl class="fb-pdaten">${zeile("iRacing-Name", esc(p.iracingName))}${zeile("iRacing-ID", esc(p.custId))}${zeile("Sports-Car-iRating", esc(zahl(p.irating)))}${zeile("Formula-iRating", esc(zahl(p.iratingFormula)))}</dl>
      <p class="fb-klein fb-privat"><i aria-hidden="true">🔒</i> ID und iRating sieht nur die Rennleitung. Den Namen sehen alle in der Starterliste.</p>`);
    const club = stand.team ? "" : p.team || "";
    const oeffentlichLink = (stand.meineKarten || []).some((k) => k.pid) || (p.uebersicht === true && f.pid) || stand.team;
    const oeffentlich = profilKarte("oeffentlich", "Öffentliches Profil", `<dl class="fb-pdaten">${zeile("Land", p.land ? `${window.LigaKarte.flagge(p.land)}${esc(window.LigaFlaggen.name(p.land))}` : "Keine Angabe")}${zeile(stand.team ? "Liga-Team" : "Club oder Team", stand.team ? `<a href="/teams?id=${encodeURIComponent(stand.team.id)}">${esc(stand.team.name)}</a>` : esc(club || "Keine Angabe"))}${zeile("Kanal", p.kanal ? `<a href="${esc(p.kanal)}" target="_blank" rel="noopener noreferrer">${esc(p.kanal.replace(/^https?:\/\/(www\.)?/, ""))}</a>` : "Keiner")}${zeile("Profilbild", p.zeigeBild === false ? "Aus" : "An")}${zeile("Fahrerübersicht", p.uebersicht === true ? "Sichtbar" : "Nicht sichtbar")}</dl>
      ${oeffentlichLink ? `<p class="fb-profil-link"><a class="fb-abmelden" href="/fahrer?id=${encodeURIComponent(f.pid)}">So sehen dich andere →</a></p>` : '<p class="fb-klein">Ein öffentliches Profil hast du nach deinem ersten Rennen, mit Haken für die Fahrerübersicht oder als Teammitglied.</p>'}
      ${bildFehlt ? '<p class="fb-klein">Dein Discord-Bild ist noch nicht übernommen. Logge dich einmal aus und wieder ein, dann erscheint es hier. Ohne eigenes Bild bei Discord bleibt der Platz leer.</p>' : ""}`);
    const verknuepfungen = `<section class="fb-panel fb-pkarte"><div class="fb-pkarte-kopf"><h3>Verknüpfungen</h3></div>
      <ul class="fb-profil-status">
        <li><span>Discord</span><b>${esc(f.name)}</b></li>
        ${stand.g61 ? `<li><span>Garage-61-Team${g61Fertig() || g61Noetig() ? "" : ' <em class="fb-frei-marke">Freiwillig</em>'}</span>${stand.g61.imTeam === true ? "<b>Mitglied</b>" : stand.g61.gemeldet ? g61Wartet() : g61Knopf("Beitreten")}</li>` : ""}
      </ul></section>`;
    return `<div class="fb-raster">
      <div class="fb-haupt-spalte"><div class="fb-pkarten">${nummer}${iracing}${oeffentlich}${verknuepfungen}${abzeichenKarte(oeffentlichLink ? f.pid : "")}</div></div>
      <aside class="fb-seiten-spalte">${kalenderPanel()}</aside>
    </div>`;
  }

  // Abzeichen: verdiente Medaillen und was als Nächstes erreichbar ist. Ohne Daten (Fehler) fehlt die Karte.
  function abzeichenKarte(pid) {
    const a = stand.abzeichen;
    const L = window.LigaAbzeichen;
    if (!a || !L) return "";
    const anzahl = a.erhalten.length;
    const neueste = [...a.erhalten].sort((x, y) => String(y.datum).localeCompare(String(x.datum))).slice(0, 8);
    const farbe = (x) => (L.METALL[x.stufe || L.STUFE[x.id]] || [])[1] || L.FARBE[x.id] || "#62bdff";
    const medaillen = neueste.length ? `<ul class="fb-abz-medaillen">${neueste.map((x) => `<li style="--a:${farbe(x)}" title="${esc(`${x.titel}${x.stufe ? ` (${L.STUFE_NAME[x.stufe]})` : ""}: ${x.text}`)}">${L.medaille(x)}${x.anzahl > 1 ? `<em>×${esc(x.anzahl)}</em>` : ""}<span>${esc(x.titel)}</span></li>`).join("")}</ul>` : "";
    const naechste = (a.fortschritt || []).slice(0, 3).map((x) => `<li style="--a:${L.FARBE[x.id] || "#62bdff"}">
        <span class="fb-abz-symbol">${L.medaille(x, true)}</span>
        <div><b>${esc(x.titel)}${x.stufe ? ` · ${esc(L.STUFE_NAME[x.stufe])}` : ""}</b><small>${esc(x.text)}</small>
        ${x.ziel ? `<span class="fb-abz-balken" role="img" aria-label="${esc(`${x.wert} von ${x.ziel}`)}"><i style="width:${Math.round((x.wert / x.ziel) * 100)}%"></i></span>` : ""}</div>
        ${x.ziel ? `<span class="fb-abz-zahl">${esc(x.wert)}/${esc(x.ziel)}</span>` : ""}
      </li>`).join("");
    const leer = anzahl ? "" : '<p class="fb-klein">Noch kein Abzeichen. Mit deinem ersten gewerteten Liga-Rennen bekommst du „Erster Start“.</p>';
    return `<section class="fb-panel fb-pkarte fb-pkarte-abz" id="pk-abzeichen">
      <div class="fb-pkarte-kopf"><h3>Abzeichen</h3><span class="fb-abz-stand">${anzahl} von ${esc(a.moeglich)}</span></div>
      <span class="fb-abz-gesamt" role="img" aria-label="${anzahl} von ${esc(a.moeglich)} Abzeichen"><i style="width:${Math.round((anzahl / a.moeglich) * 100)}%"></i></span>
      ${medaillen}${leer}
      ${naechste ? `<h4 class="fb-abz-titel">Als Nächstes</h4><ul class="fb-abz-naechste">${naechste}</ul>` : ""}
      <p class="fb-abz-links"><a class="fb-abmelden" href="/abzeichen">Alle Abzeichen und wie man sie bekommt →</a>${pid && anzahl ? `<a class="fb-abmelden" href="/fahrer?id=${encodeURIComponent(pid)}">Auf deinem Profil →</a>` : ""}</p>
    </section>`;
  }

  function lizenz(p, bild) {
    return `<div class="fb-lizenz">
        <div class="fb-lizenz-kopf"><img src="img/brand/dsrs-logo.png" alt="" width="660" height="165"><span>Fahrerlizenz</span></div>
        <div class="fb-lizenz-fahrer">${bild ? `<img class="fb-lizenz-bild" src="${esc(bild)}" alt="" width="52" height="52">` : ""}<strong>${p.nummer ? `<span class="fb-lizenz-nr">#${esc(p.nummer)}</span> ` : ""}${esc(p.iracingName)}</strong></div>
        ${(() => {
          // Im Liga-Team zählt nur das Team, der freie Club-Text entfällt.
          const club = stand.team ? "" : p.team || "";
          return p.land || club ? `<small class="fb-lizenz-info">${window.LigaKarte.flagge(p.land)}${esc([window.LigaFlaggen.name(p.land), club].filter(Boolean).join(" · "))}</small>` : "";
        })()}
        ${stand.team ? `<a class="fb-lizenz-team ${farbe(stand.team.farbe)}" href="/teams?id=${encodeURIComponent(stand.team.id)}">${teamZeichen(stand.team, 28)}<span>${esc(stand.team.name)}</span></a>` : ""}
        <dl><div><dt>iRacing-ID</dt><dd>${esc(p.custId)}</dd></div><div><dt>Sports-Car-iRating</dt><dd>${esc(Number(p.irating).toLocaleString("de-DE"))}</dd></div>${p.iratingFormula != null ? `<div><dt>Formula-iRating</dt><dd>${esc(Number(p.iratingFormula).toLocaleString("de-DE"))}</dd></div>` : ""}</dl>
      </div>`;
  }

  /* ---------- Kopfbereich mit persönlicher Fahrerkarte ---------- */
  function eigenesBild() {
    const o = stand.fahrer.oeffentlich;
    return o && o.bild && stand.fahrer.pid ? window.LigaKarte.avatarVon(stand.fahrer.pid, o.bild) : "";
  }
  const { rang, klassenFarbe } = window.LigaKarte;

  function meineKarte(k) {
    const ziel = k.pid ? `/fahrer?id=${encodeURIComponent(k.pid)}` : `/liga?serie=${encodeURIComponent(k.serie)}#fahrer/${encodeURIComponent(k.klasseId)}/${encodeURIComponent(k.name)}`;
    return `<a class="liga-fk ${klassenFarbe(k)} ${rang(k.karte.rating)}" href="${esc(ziel)}" aria-label="Dein Fahrerprofil in ${esc(k.serieName)} öffnen">${window.LigaKarte.inhalt({ ...k, profil: stand.fahrer.oeffentlich })}</a>`;
  }

  function kartenBereich() {
    const karten = stand.meineKarten || [];
    const k = karten[Math.min(karteWahl, karten.length - 1)];
    const wahl = karten.length > 1 ? `<div class="fb-karten-wahl" role="group" aria-label="Serie der Fahrerkarte wählen">${karten.map((x, i) => `<button type="button" data-karte-wahl="${i}" aria-pressed="${x === k}">${esc(x.serieName)}</button>`).join("")}</div>` : "";
    return `${meineKarte(k)}${wahl}`;
  }

  function naechsterSchritt(f) {
    if (!f.profil) return "Registriere dich als Fahrer und sichere dir deine Startnummer. Eine Season oder ein Event brauchst du dafür nicht.";
    if (!f.profil.nummer) return "Trage eine Startnummer in deinem Profil ein, dann kannst du dich für Serien und Rennen anmelden.";
    const r = stand.rennen.find((x) => x.ich && x.status !== "abgesagt");
    if (r) return `Dein nächster Start: ${r.titel}, ${datum(r.start)}, ${uhr(r.start)}.`;
    return "Du bist gerade für kein Rennen gemeldet. Such dir unten eine Serie oder ein Event aus.";
  }

  // Schmale Kopfzeile: wer bin ich, welche Nummer, und gleich daneben der Weg ins Profil
  function kopfbereich(f, haupt) {
    const p = f.profil;
    const name = p ? p.iracingName : f.name;
    const karten = stand.meineKarten || [];
    const k = karten[Math.min(karteWahl, karten.length - 1)];
    const bild = eigenesBild();
    const zahlen = [
      [stand.rennen.filter((r) => r.ich && r.status !== "abgesagt").length, "Rennen gemeldet"],
      [stand.serien.filter((s) => s.ich).length, "Serien"],
      ...(k ? [[`P${k.pos}`, k.klasse], [window.LigaKarte.punkteText(k.punkte), "Punkte"]] : []),
    ];
    const kuerzel = String(name || "?").split(/\s+/).map((w) => w[0] || "").join("").slice(0, 2).toUpperCase();
    // Nur Anzeige. Geändert wird die Nummer im Profil, dort steht sie an erster Stelle.
    const nummer = p && p.nummer ? `<span class="fb-kopf-nr">#${esc(p.nummer)}</span>` : "";
    const meta = [stand.team ? stand.team.name : p && p.team ? p.team : "", k ? k.serieName : ""].filter(Boolean).join(" · "); // Platz und Klasse stehen in den Zahlen daneben
    return `<section class="fb-kopf ${haupt ? farbe(haupt.serieFarbe) : "s-rot"}">
      <div class="fb-held-bild" ${motiv(haupt ? rennBild(haupt) : banner(null))} aria-hidden="true"></div>
      <div class="wrap">
        <div class="fb-kopf-fahrer">
          ${bild ? `<img class="fb-kopf-avatar" src="${esc(bild)}" alt="" width="72" height="72">` : `<span class="fb-kopf-avatar leer" aria-hidden="true">${esc(kuerzel)}</span>`}
          <div class="fb-kopf-name">
            <div class="lbl liga-kicker">Fahrerbereich</div>
            <h1>${nummer}<span>${esc(name)}</span></h1>
            ${meta ? `<p>${esc(meta)}</p>` : ""}
          </div>
        </div>
        <div class="liga-fakten fb-kopf-zahlen">${zahlen.map(([w, t]) => `<div><b>${esc(w)}</b><span>${esc(t)}</span></div>`).join("")}</div>
        <div class="fb-kopf-aktion">
          ${p ? `<button type="button" class="fb-knopf" data-ansicht="profil"><i aria-hidden="true">✎</i> Profil bearbeiten</button>` : '<button type="button" class="fb-knopf" data-profil="alle">Jetzt registrieren</button>'}
          <span>Angemeldet mit Discord: ${esc(f.name)}</span>
        </div>
      </div>
    </section>`;
  }

  function zeigeLogin() {
    const fehlerCode = new URLSearchParams(location.search).get("fehler");
    const fehler = FEHLER[fehlerCode];
    // Ohne Servermitgliedschaft scheitert die Anmeldung immer wieder. Dann ist der Beitritt der rote Knopf, nicht die Anmeldung.
    const fehltDiscord = fehlerCode === "kein-mitglied";
    main.innerHTML = `<section class="fb-held fb-held-login s-rot">
      <div class="fb-held-bild" ${motiv(banner(null))} aria-hidden="true"></div>
      <div class="wrap">
        <div class="fb-held-text">
          <img class="fb-login-logo" src="img/brand/dsrs-logo.png" alt="Darkline Simracing Series" width="660" height="165">
          <h1>Dein <em>Cockpit</em></h1>
          ${fehler ? `<p class="fb-meldung" role="alert">${esc(fehler)}</p>` : ""}
          ${einladungsCode ? '<p class="fb-meldung gut">Du wurdest in ein Team eingeladen. Melde dich an, dann kannst du beitreten.</p>' : ""}
          ${fehltDiscord ? "" : `<ul class="fb-vorteile">
            <li><b>Registrieren</b><span>Startnummer sichern, auch ohne Season</span></li>
            <li><b>Übersicht</b><span>Nächster Start und offene Aufgaben auf einen Blick</span></li>
            <li><b>Anmeldung</b><span>Für Serien und einzelne Rennen mit einem Klick</span></li>
            <li><b>Profil</b><span>Nummer, iRacing-Daten und Fahrerkarte an einem Ort</span></li>
          </ul>`}
          <div class="fb-held-fuss"><a class="fb-knopf${fehltDiscord ? "" : " zweit"}" id="fb-beitreten" href="/discord" target="_blank" rel="noopener">1 · Discord beitreten ↗</a><a class="fb-knopf${fehltDiscord ? " zweit" : ""}" id="fb-anmelden" href="/api/discord-login?ziel=liga">2 · Mit Discord anmelden</a><span>${fehltDiscord ? "Discord öffnet sich in einem neuen Tab. Komm nach dem Beitritt hierher zurück und klick auf Schritt 2." : "Schon auf unserem Discord-Server? Dann direkt anmelden."}</span></div>
        </div>
      </div>
    </section>`;
    // Nach dem Klick auf „beitreten“ ist die Anmeldung der nächste Schritt und wird rot.
    if (fehltDiscord) $("fb-beitreten").addEventListener("click", () => { $("fb-beitreten").classList.add("zweit"); $("fb-anmelden").classList.remove("zweit"); });
  }

  /* ---------- Reports ---------- */
  function urteilText(u) {
    if (u.art === "strafpunkte") return `${u.punkte} Strafpunkte`;
    if (u.art === "zeitstrafe") return `${u.sekunden} Sekunden Zeitstrafe`;
    if (u.art === "dsq") return "Disqualifikation";
    if (u.art === "verwarnung") return "Verwarnung";
    return "Kein Vergehen";
  }
  const urteilKlasse = (u) => (u.art === "kein-vergehen" ? "starter" : u.art === "verwarnung" ? "warteliste" : "abgesagt");
  const STATUS_REPORT = { offen: "Eingegangen", pruefung: "In Prüfung", entschieden: "Entschieden" };

  function ansichtWahl() {
    const offen = stand.reports.meine.filter((r) => r.kannEinspruch).length;
    const sichtungOffen = stand.sichtungOffen || 0;
    // Reiter mit offener Aufgabe leuchten und zeigen eine Zahl, bis sie erledigt ist.
    // Offene Aufgaben zeigen eine kleine Zahl am Reiter, die Liste dazu steht in der Übersicht.
    const reiter = (id, text, zahl, hinweis) => `<button type="button" data-ansicht="${id}" aria-pressed="${ansicht === id}"${zahl ? ` title="${esc(hinweis)}"` : ""}><span>${text}</span>${zahl ? `<em aria-label="${esc(hinweis)}">${zahl}</em>` : ""}</button>`;
    const p = stand.fahrer.profil;
    const profilOffen_ = !profilFertig() || typeof p.uebersicht !== "boolean" ? 1 : 0;
    const teamAnfragen = stand.team && stand.team.istChef ? (stand.team.anfragen || []).length : 0;
    // Veranstalten ist nur für Fahrer mit eigenem Antrag ein Reiter, alle anderen kommen über die Kachel in der Übersicht hin.
    const antraege = (stand.community || {}).antraege || [];
    const veranstalten = antraege.length || ansicht === "community";
    const cAnfragen = communityAnfragen();
    return `<div class="fb-ansicht" role="group" aria-label="Bereiche">${reiter("uebersicht", "Übersicht", 0)}${reiter("rennen", "Rennen", 0)}${reiter("team", "Team", teamAnfragen, `${teamAnfragen} offene ${teamAnfragen === 1 ? "Anfrage" : "Anfragen"}`)}${veranstalten ? reiter("community", "Veranstalten", cAnfragen, `${cAnfragen} offene Teilnahme-${cAnfragen === 1 ? "Anfrage" : "Anfragen"}`) : ""}${reiter("reports", "Reports", offen, `${offen} ${offen === 1 ? "Urteil" : "Urteile"} mit möglichem Einspruch`)}${(stand.sichtung || []).length ? reiter("sichtung", "Sichtung", sichtungOffen, `${sichtungOffen} ${sichtungOffen === 1 ? "Strecke" : "Strecken"} noch abzugeben`) : ""}${reiter("profil", "Profil", profilOffen_, !profilFertig() ? "Registrierung fehlt noch" : "Frage zur Fahrerübersicht offen")}</div>`;
  }
  const communityAnfragen = () => ((stand.community || {}).antraege || []).reduce((n, a) => n + (a.bearbeitbar && a.zugang === "freigabe" ? (a.anfragen || []).length : 0), 0);

  /* ---------- Sichtung: nur die eigenen Werte, erst beim Öffnen aus Garage 61 geladen ---------- */
  const rundenzeit = (s) => (s > 0 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0").replace(".", ",")}` : "–");
  const tagText = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ""); return m ? `${m[3]}.${m[2]}.${m[1]}` : ""; };
  const WERTUNG = { beste: "beste Runde", schnitt: "Durchschnitt der sauberen Runden" };
  // Gemessene Bedingungen eines Versuchs, etwa „Strecke 21,6–23,6 °C · Luft 18,9 °C · Gummi 56–58 %“
  const spanne = (w, e) => `${String(w[0]).replace(".", ",")}${w[1] !== w[0] ? `–${String(w[1]).replace(".", ",")}` : ""} ${e}`;
  const messText = (b) => (b ? ` · Gemessen: ${[b.strecke && `Strecke ${spanne(b.strecke, "°C")}`, b.luft && `Luft ${spanne(b.luft, "°C")}`, b.gummiStart ? `Track State beim Start ${spanne(b.gummiStart, "%")}` : b.gummi && `Track State ${spanne(b.gummi, "%")}`, b.tank && `Tank beim Start ${spanne(b.tank, "l")}`].filter(Boolean).join(", ")}` : "");
  async function sichtungLaden() {
    if (VORSCHAU) { sichtungDaten = { laedt: false, liste: [] }; return zeichne(); }
    sichtungDaten = { laedt: true, liste: sichtungDaten ? sichtungDaten.liste : null };
    zeichne();
    try {
      const r = await fetch(`${API}&nur=sichtung`, { cache: "no-store" });
      if (!r.ok) throw new Error();
      sichtungDaten = { laedt: false, liste: (await r.json()).sichtung || [] };
    } catch (e) {
      sichtungDaten = { laedt: false, liste: sichtungDaten.liste, fehler: "Die Sichtung konnte nicht geladen werden. Bitte versuche es gleich noch einmal." };
    }
    zeichne();
  }
  function sichtungKarte(x) {
    const b = x.steckbrief || {};
    const temp = x.tempMin !== null || x.tempMax !== null ? `Strecke ${x.tempMin ?? "?"} bis ${x.tempMax ?? "?"} °C` : "";
    const fakten = [["Zeitraum", x.von && x.bis ? `${tagText(x.von)} bis ${tagText(x.bis)}` : "wird noch bekannt gegeben"], ["Gültig", `${x.runden} saubere Runden am Stück`], ["Gewertet", WERTUNG[x.wertung] || WERTUNG.beste], ["Dein Auto", x.mitAuto ? x.modell || "noch nicht gewählt" : ""], ["Uhrzeit", b.uhrzeit], ["Wetter", b.wetter], ["Track State (freiwillig)", b.zustand], ["Setup", b.setup], ["Temperatur", [b.temperatur, temp].filter(Boolean).join(", ")], ["Tank beim Start", x.tankMin ? `mindestens ${x.tankMin} Liter` : ""]];
    const status = x.laeuft ? '<span class="fb-status starter">Läuft</span>' : x.vorbei ? '<span class="fb-status geschlossen">Vorbei</span>' : '<span class="fb-status warteliste">Noch nicht begonnen</span>';
    const zeile = (s) => {
      if (s.abgabe) return `<li class="fb-sicht-zeile fertig"><div><b>${esc(s.name)}</b><small>Abgegeben: ${rundenzeit(s.abgabe.wert)}${s.abgabe.wertung === "schnitt" ? " im Schnitt" : ""} · Runden ${s.abgabe.runden.map(rundenzeit).join(", ")}${esc(messText(s.abgabe.bedingungen))}</small></div><span class="fb-status starter">Eingefroren</span></li>`;
      if (x.vorbei) return `<li class="fb-sicht-zeile"><div><b>${esc(s.name)}</b><small>Nicht abgegeben, zählt als fehlend.</small></div><span class="fb-status abgesagt">Fehlt</span></li>`;
      if (s.versuch) return `<li class="fb-sicht-zeile"><div><b>${esc(s.name)}</b><small>Bester gültiger Versuch: <b>${rundenzeit(s.versuch.wert)}</b>${x.wertung === "schnitt" ? " im Schnitt" : ""} · Runden ${s.versuch.runden.map(rundenzeit).join(", ")}${esc(messText(s.versuch.bedingungen))}</small></div>${x.laeuft ? `<button type="button" class="fb-knopf fb-melden" data-sicht-abgeben="${esc(s.key)}" data-serie="${esc(x.id)}" data-name="${esc(s.name)}" data-zeit="${esc(rundenzeit(s.versuch.wert))}">Ergebnis für ${esc(s.name)} abgeben</button>` : ""}</li>`;
      // Ohne gültigen Versuch: was gefunden wurde und warum es nicht zählt
      const warum = (s.warum || []).length ? `<ul class="fb-sicht-warum">${s.warum.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "";
      return `<li class="fb-sicht-zeile"><div><b>${esc(s.name)}</b><small>${x.laeuft ? `Noch kein gültiger Versuch mit ${x.runden} sauberen Runden am Stück.` : "Noch keine Runden."}</small>${warum}</div><span class="fb-status">Offen</span></li>`;
    };
    return `<section class="fb-panel"><div class="fb-fall-kopf"><h3>${esc(x.name)}: Sichtung</h3>${status}</div>
      <p class="fb-klein">Deine Klasse in dieser Season bestimmt die Sichtung. So gehst du vor:</p>
      <ol class="fb-schritte">
        <li><b>Garage-61-Team beitreten</b><span>Ohne Team sehen wir deine Runden nicht. Deine Zeiten erscheinen auch in Rangliste und Wochenbericht der Community. Die Rennleitung gibt den Beitritt frei. Dein Name in Garage 61 muss zu deinem Profil passen: ${esc(x.iracingName || "–")}.</span>${!stand.g61 ? "" : stand.g61.imTeam === true ? '<span class="fb-status starter">Du bist im Team</span>' : stand.g61.gemeldet ? `<div>${g61Wartet()}</div>` : g61Knopf("Team beitreten", false, x.id)}</li>
        <li><b>Testfahrt einstellen</b><span>In iRacing eine Offline-Testfahrt starten und genau so einstellen wie in den Vorgaben unten.</span></li>
        <li><b>${x.runden} saubere Runden am Stück</b><span>${x.mitAuto && x.modell ? `Mit deinem ${esc(x.modell)}. ` : ""}In- und Outlaps zählen nicht, ebenso Runden mit anderer Temperatur als vorgegeben oder Regen.${x.tankMin ? ` Starte jeden Stint mit mindestens ${x.tankMin} Litern im Tank.` : ""}</span></li>
        <li><b>Ergebnis abgeben</b><span>Hier erscheint je Strecke dein bester gültiger Versuch. Mit dem Knopf gibst du ihn ab, danach ist er eingefroren.</span></li>
      </ol>
      <h4 class="fb-zwischen">Vorgaben für die Testfahrt</h4>
      <dl class="fb-fakten">${fakten.filter(([, w]) => w).map(([t, w]) => `<div><dt>${esc(t)}</dt><dd>${esc(w)}</dd></div>`).join("")}</dl>
      <div class="fb-sicht-kopf"><h4 class="fb-zwischen">Deine Strecken</h4>${x.vorbei ? "" : `<button type="button" class="fb-knopf zweit" data-sicht-neu="1"${sichtungDaten && sichtungDaten.laedt ? " disabled" : ""}>${sichtungDaten && sichtungDaten.laedt ? "Lädt …" : "↻ Runden neu laden"}</button>`}</div>
      ${x.vorbei ? "" : '<p class="fb-klein">Gerade gefahren? Garage 61 braucht nach der Testfahrt ein paar Minuten, dann hier neu laden.</p>'}
      ${x.fehler ? `<p class="fb-meldung">${esc(x.fehler)}</p>` : ""}
      <ul class="fb-sicht-liste">${x.strecken.map(zeile).join("")}</ul>
      <p class="fb-klein">Nach der Abgabe ist der Wert eingefroren, spätere Runden zählen dafür nicht mehr. Zurücksetzen kann nur die Rennleitung. Was bis zum Ende der Sichtung nicht abgegeben ist, fehlt. Ohne alle Strecken gilt die Klasse nach iRating oder die Einstufung der Rennleitung. Deine Werte siehst nur du und die Rennleitung.</p>
    </section>`;
  }
  function sichtungAnsicht() {
    if (!sichtungDaten || (sichtungDaten.laedt && !sichtungDaten.liste)) return '<p class="fb-leer">Lade deine Runden aus Garage 61 …</p>';
    const liste = sichtungDaten.liste || [];
    return `${sichtungDaten.fehler ? `<p class="fb-meldung">${esc(sichtungDaten.fehler)}</p>` : ""}${liste.length ? liste.map(sichtungKarte).join("") : '<p class="fb-leer">Du bist in keiner Season mit Sichtung gemeldet.</p>'}`;
  }

  const gegnerOptionen = (rennen, gewaehlt) => `<option value="">Fahrer wählen</option>${(rennen ? rennen.fahrer : []).map((n) => `<option value="${esc(n)}"${n === gewaehlt ? " selected" : ""}>${esc(n)}</option>`).join("")}`;

  // „heute, 21:15 Uhr“, „morgen, 20:45 Uhr“ oder mit Datum
  function wann(iso) {
    const tag = (d) => zeitFormat({ year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    const z = new Date(iso), heute = new Date();
    const t = tag(z) === tag(heute) ? "heute" : tag(z) === tag(new Date(heute.getTime() + 864e5)) ? "morgen" : datum(iso);
    return `${t}, ${uhr(iso)}`;
  }
  // Restzeit als Balken: grün, ab einem Viertel gelb, in den letzten 2 Stunden rot
  function restBalken(von, bis, text) {
    const jetzt = Date.now(), a = new Date(von).getTime(), b = new Date(bis).getTime();
    const anteil = Math.max(0, Math.min(1, (b - jetzt) / Math.max(1, b - a)));
    const ton = b - jetzt < 2 * 3600e3 ? "rot" : anteil < 0.25 ? "gelb" : "gruen";
    const h = Math.floor((b - jetzt) / 3600e3), m = Math.max(0, Math.round(((b - jetzt) % 3600e3) / 6e4));
    return `<div class="fb-rest ${ton}"><div class="fb-rest-kopf"><span>${text}</span><b>noch ${h ? `${h} Std. ` : ""}${m} Min.</b></div><div class="fb-rest-balken"><i style="width:${(anteil * 100).toFixed(1)}%"></i></div></div>`;
  }
  // Ampel und Zeitleiste der Meldefristen (Reglement 8.3): Rennende, 30 Minuten Cooldown, Meldefenster je Season, danach geschlossen
  function reportFristen() {
    const { meldbar, cooldownBis, naechstes } = stand.reports;
    const offen = meldbar.slice().sort((a, b) => a.frist.localeCompare(b.frist))[0];
    const stunden = (offen && offen.stunden) || (naechstes && naechstes.stunden) || 24;
    const phase = offen ? "offen" : cooldownBis ? "cooldown" : "zu";
    const ampel = {
      offen: ["gruen", "Meldefenster offen", `${meldbar.length > 1 ? `${meldbar.length} Rennen offen. ` : ""}Melden bis ${wann(offen ? offen.frist : 0)}.`],
      cooldown: ["gelb", "Cooldown", `Nach dem Rennen gilt eine Cooldownphase von 30 Minuten. Proteste ab ${wann(cooldownBis)}.`],
      zu: ["grau", "Geschlossen", naechstes ? `Dein nächstes Meldefenster: nach ${naechstes.titel}, ab ${wann(naechstes.ab)}.` : "Gerade ist kein Rennen offen. Melden kannst du nur Rennen, in denen du gestartet bist."],
    }[phase];
    const schritt = (id, titel, unter) => `<li class="${phase === id ? "an" : ""} p-${id}"><b>${titel}</b><small>${unter}</small></li>`;
    return `<div class="fb-frist">
      <p class="fb-ampel ${ampel[0]}"><span class="fb-ampel-chip"><i aria-hidden="true"></i>${ampel[1]}</span><span>${esc(ampel[2])}</span></p>
      ${offen ? restBalken(offen.ab, offen.frist, esc(offen.titel)) : ""}
      <ol class="fb-zeitleiste" aria-label="Ablauf der Meldefrist">
        <li class="p-ende"><b>Rennende</b><small>Zielflagge</small></li>
        ${schritt("cooldown", "Cooldown", "30 Minuten")}
        ${schritt("offen", "Melden", `${stunden} Std. ab Rennende`)}
        ${schritt("zu", "Geschlossen", "keine Reports mehr")}
      </ol>
    </div>`;
  }

  function reportForm() {
    const liste = stand.reports.meldbar;
    if (!stand.fahrer.profil) return '<p class="fb-klein">Bitte fülle zuerst dein Profil aus.</p>';
    if (!liste.length) return "";
    const w = reportEntwurf;
    const rennen = liste.find((r) => r.id === w.rennen) || liste[0];
    return `<form class="fb-profil" id="fb-report" novalidate>
      <div class="fb-feld"><label for="r-rennen">Rennen</label><select id="r-rennen" name="rennen">${liste.map((r) => `<option value="${esc(r.id)}"${r === rennen ? " selected" : ""}>${esc(r.titel)}</option>`).join("")}</select></div>
      <div class="fb-feld"><label for="r-gegen">Beteiligter Fahrer</label><select id="r-gegen" name="gegen">${gegnerOptionen(rennen, w.gegen)}</select></div>
      <div class="fb-feld"><label for="r-session">Session</label><select id="r-session" name="session"><option value="">Wann ist es passiert?</option>${[["training", "Training"], ["qualifying", "Qualifying"], ["rennen", "Rennen"]].map(([v, t]) => `<option value="${v}"${w.session === v ? " selected" : ""}>${t}</option>`).join("")}</select></div>
      <div class="fb-feld"><label for="r-zeit">Zeit im Replay</label><input id="r-zeit" name="zeitstempel" maxlength="10" inputmode="numeric" placeholder="z. B. 12:34 oder 1:12:34" value="${esc(w.zeitstempel || "")}"></div>
      <div class="fb-feld"><label for="r-stelle">Wo genau</label><input id="r-stelle" name="stelle" maxlength="120" placeholder="Runde 5, Kurve 3" value="${esc(w.stelle || "")}"></div>
      <div class="fb-feld"><label for="r-text">Was ist passiert?</label><textarea id="r-text" name="beschreibung" maxlength="2000" rows="4">${esc(w.beschreibung || "")}</textarea></div>
      <div class="fb-feld"><label for="r-clip">Clip-Link (freiwillig)</label><input id="r-clip" name="clip" maxlength="300" placeholder="https://" value="${esc(w.clip || "")}"><small class="fb-klein">Kein Clip? Kein Problem, die Rennleitung schaut mit Session und Zeit im Replay nach.</small></div>
      <div class="fb-profil-fuss"><button type="submit" class="fb-knopf">Report einreichen</button><p>Melden kannst du bis ${esc(datum(rennen.frist))}, ${esc(uhr(rennen.frist))}. Der gemeldete Fahrer sieht, dass der Report von dir kommt.</p></div>
    </form>`;
  }

  function fallKarte(r) {
    // Farbe je Stand: eingegangen gelb, in Prüfung blau, Urteil nach Ausgang, endgültig gedämpft
    const status = r.urteil ? `<span class="fb-status ${urteilKlasse(r.urteil)}${r.endgueltig ? " endgueltig" : ""}">${esc(urteilText(r.urteil))}${r.endgueltig ? " · endgültig" : ""}</span>` : `<span class="fb-status ${r.status === "pruefung" ? "pruefung" : "eingang"}">${esc(STATUS_REPORT[r.status] || "")}</span>`;
    const clip = r.clip ? `<p class="fb-fall-text"><a href="${esc(r.clip)}" target="_blank" rel="noopener noreferrer">Clip ansehen ↗</a></p>` : "";
    const urteil = r.urteil ? `<div class="fb-urteil"><b>Begründung</b><p>${esc(r.urteil.begruendung)}</p>${r.endgueltig ? '<p class="fb-klein">Endgültig entschieden.</p>' : ""}</div>` : "";
    const einspruch = r.meinEinspruch
      ? `<p class="fb-klein">${r.endgueltig ? "Dein Einspruch wurde geprüft." : "Dein Einspruch liegt der Rennleitung vor."}</p>`
      : r.kannEinspruch ? `<details class="fb-einspruch-box"><summary>Einspruch einlegen</summary><form class="fb-einspruch" data-id="${esc(r.id)}"><label for="e-${esc(r.id)}" class="fb-klein">Einmal möglich, bis ${esc(datum(r.einspruchFrist))}, ${esc(uhr(r.einspruchFrist))}.</label><textarea id="e-${esc(r.id)}" name="text" maxlength="2000" rows="3"></textarea><button type="submit" class="fb-knopf">Einspruch senden</button></form></details>` : "";
    return `<article class="fb-fall ${farbe(r.serieFarbe)}">
      <div class="fb-fall-kopf"><div><h3>${esc(r.rennenTitel)}</h3><p class="fb-klein">${r.vonLeitung ? `Von der Rennleitung untersucht: ${esc(r.gegen)}` : `${esc(r.von)} meldet ${esc(r.gegen)}`} · ${esc(r.ort || r.stelle)}</p></div>${status}</div>
      <p class="fb-fall-text">${esc(r.beschreibung)}</p>${clip}${urteil}${r.kannEinspruch && r.urteil ? restBalken(r.urteil.zeit, r.einspruchFrist, `Einspruch bis ${esc(wann(r.einspruchFrist))}`) : ""}${einspruch}
    </article>`;
  }

  // Eigenes Strafpunktekonto je Season (Reglement 8.5). Der Server liefert nur das eigene.
  const kontoEintrag = (x) => (x.typ === "punkte" ? "Strafpunkte" : x.typ === "zeit" ? `${x.sekunden} Sekunden Zeitstrafe` : x.typ === "dsq" ? "Disqualifikation" : x.typ === "sperre" ? "Rennsperre verbüßt" : `Verwarnung${x.frei ? ", die erste ist frei" : ""}`);
  function strafkontoKarten() {
    return (stand.strafkonten || []).map((k) => {
      const anteil = k.grenze ? Math.min(100, Math.round((k.punkte / k.grenze) * 100)) : 0;
      const zeilen = [...k.verlauf].reverse().map((x) => `<li${x.verfallen ? ' class="weg"' : ""}><div><b>${esc(kontoEintrag(x))}</b><small>${esc([x.zeit ? tagText(x.zeit.slice(0, 10)) : "", x.strecke, x.verfallen ? "verfallen" : ""].filter(Boolean).join(" · "))}</small>${x.grund ? `<small>${esc(x.grund)}</small>` : ""}</div>${x.typ === "sperre" ? "" : `<span>${x.punkte ? `+${x.punkte}` : "0"}</span>`}</li>`).join("");
      return `<section class="fb-panel ${farbe(k.farbe)}"><h3>Dein Strafpunktekonto</h3><p class="fb-klein">${esc(k.serieName)}</p>
        <p class="fb-konto-stand"><b>${esc(k.punkte)}</b>${k.grenze ? ` von ${esc(k.grenze)} Strafpunkten` : " Strafpunkte"}</p>
        ${k.grenze ? `<div class="fb-konto-balken" aria-hidden="true"><i class="${k.faellig ? "voll" : anteil >= 50 ? "halb" : ""}" style="width:${anteil}%"></i></div>` : ""}
        ${k.faellig ? '<p class="fb-klein"><b>Grenze erreicht.</b> Damit bist du für das nächste Rennen gesperrt. Die Rennleitung meldet sich bei dir.</p>' : ""}
        ${zeilen ? `<ul class="fb-konto-liste">${zeilen}</ul>` : '<p class="fb-klein">Keine Einträge. So soll es sein.</p>'}
        <p class="fb-klein">${k.grenze ? `Bei ${esc(k.grenze)} Punkten folgt eine Rennsperre. ` : ""}Andere Fahrer sehen dein Konto nicht. <a href="/regelwerk#r-8.5">Regeln dazu</a></p></section>`;
    }).join("");
  }

  function reportsAnsicht() {
    const { meine, urteile } = stand.reports;
    const zeilen = urteile.map((r) => `<li class="${farbe(r.serieFarbe)}"><div><b>${esc(r.gegen)}</b><small>${esc(r.rennenTitel)} · ${r.vonLeitung ? "untersucht von der Rennleitung" : `gemeldet von ${esc(r.von)}`}</small><small>${esc(r.urteil.begruendung)}</small></div><span class="fb-status ${urteilKlasse(r.urteil)}">${esc(urteilText(r.urteil))}</span></li>`).join("");
    return `<div class="fb-raster">
      <div class="fb-haupt-spalte">
        <section class="fb-panel"><h3>Vorfall melden</h3>${stand.fahrer.profil ? reportFristen() : ""}${reportForm()}</section>
        <h3 class="fb-zwischen">Deine Fälle</h3>
        ${meine.length ? `<div class="fb-faelle">${meine.map(fallKarte).join("")}</div>` : '<p class="fb-leer">Du bist an keinem Report beteiligt.</p>'}
      </div>
      <aside class="fb-seiten-spalte">${strafkontoKarten()}<section class="fb-panel"><h3>Urteile</h3>${zeilen ? `<ul class="fb-urteile">${zeilen}</ul>` : '<p class="fb-klein">Noch keine Urteile.</p>'}</section></aside>
    </div>`;
  }

  function filterChips() {
    // Serienknöpfe nur für Serien mit kommenden Rennen, und erst ab zwei solchen Serien
    const mitRennen = stand.serien.filter((s) => s.status !== "beendet" && stand.rennen.some((r) => r.serie === s.id));
    const chips = [["meine", "Meine Rennen"], ["alle", "Alle"], ...(mitRennen.length > 1 ? mitRennen.map((s) => [s.id, s.typ === "event" ? `★ ${s.name}` : s.name]) : [])];
    return `<div class="fb-filter" role="group" aria-label="Rennen filtern">${chips.map(([id, name]) => `<button type="button" data-filter="${esc(id)}" aria-pressed="${filter === id}">${esc(name)}</button>`).join("")}</div>`;
  }

  /* ---------- Übersicht: Aufgaben, nächster Start, Kacheln ---------- */
  // Alles, was der Fahrer noch tun sollte, als eine ruhige Liste statt verstreuter Kästen
  function aufgaben(ersteSichtbar) {
    const f = stand.fahrer;
    const p = f.profil;
    const liste = [];
    const knopf = (attr, text, zweit) => `<button type="button" class="fb-knopf${zweit ? " zweit" : ""}" ${attr}>${esc(text)}</button>`;
    // Gesperrt: steht ganz oben, Anmeldungen lehnt der Server ab
    if (stand.sperre) liste.push([`<b>Gesperrt.</b> ${esc(stand.sperre.text)}`, '<a class="fb-knopf zweit" href="/discord" target="_blank" rel="noopener">Rennleitung im Discord</a>']);
    if (!ersteSichtbar && !p) liste.push(["Registriere dich als Fahrer und sichere dir deine Startnummer. Eine Season brauchst du dafür nicht.", knopf('data-profil="alle"', "Jetzt registrieren")]);
    if (!ersteSichtbar && p && !p.nummer) liste.push(["Trag eine Startnummer ein, dann kannst du dich für Serien und Rennen anmelden.", knopf('data-profil="nummer"', "Nummer eintragen")]);
    // Briefing: in der letzten Woche vor dem Rennen, nach einer Änderung sofort. Für das Rennen im Renntag-Kasten steht es schon dort.
    stand.rennen.filter((r) => r.ich && r.ich.status === "starter" && (briefingGeaendert(r) || (briefingFehlt(r) && new Date(r.start) - Date.now() < 7 * 864e5)) && r !== renntagRennen())
      .forEach((r) => liste.push([!briefingGeaendert(r) ? `<b>Briefing bestätigen:</b> ${esc(r.titel)}, ${esc(briefingFristText(r))}.` : briefingFehlt(r) ? `<b>Briefing geändert:</b> ${esc(r.titel)}. Bitte ${esc(briefingFristText(r))} neu bestätigen.` : `<b>Briefing geändert:</b> ${esc(r.titel)}. Deine Bestätigung gilt weiter, bitte lies die neue Fassung.`, knopf(`data-briefing-oeffnen="${esc(r.id)}"`, "Briefing lesen")]));
    const e = (p || {}).nummerEntscheid;
    if (e) liste.push([`Startnummer: ${e.text}`, '<button type="button" class="fb-knopf zweit" id="fb-nummer-gelesen">Verstanden</button>']);
    if (p && typeof p.uebersicht !== "boolean") liste.push([`Möchtest du in der <a href="/fahrer" target="_blank" rel="noopener">Fahrerübersicht</a> mit iRacing-Name${p.nummer ? ` und #${esc(p.nummer)}` : ""} erscheinen, auch bevor du ein Rennen gefahren bist?`, `${knopf('data-uebersicht="ja"', "Ja, zeig mich")}${knopf('data-uebersicht="nein"', "Nein, danke", true)}`, true]);
    const einspruch = stand.reports.meine.filter((r) => r.kannEinspruch).length;
    if (einspruch) liste.push([`${einspruch === 1 ? "Gegen ein Urteil kannst du" : `Gegen ${einspruch} Urteile kannst du`} noch Einspruch einlegen.`, knopf('data-ansicht="reports"', "Zu den Reports", true)]);
    if (g61Gefragt()) liste.push(["Hast du die Anfrage im <b>Garage-61-Team</b> abgeschickt? Erst nach deinem Ja geben wir dich dort frei.", `${knopf("data-g61-ja=\"1\"", "Ja, abgeschickt")}${g61Knopf("Garage 61 öffnen", true)}${knopf("data-g61-nein=\"1\"", "Nein", true)}`]);
    else if (g61Noetig()) liste.push([`Für die Sichtung brauchen wir dich im <b>Garage-61-Team</b>, sonst sehen wir deine Runden nicht. Dein Name dort muss zu deinem Profil passen: ${esc((p || {}).iracingName || "")}.`, g61Knopf("Team beitreten")]);
    const sichtung = stand.sichtungOffen || 0;
    if (sichtung && (stand.sichtung || []).length) liste.push([`Für die Sichtung ${sichtung === 1 ? "fehlt noch eine Strecke" : `fehlen noch ${sichtung} Strecken`}.`, knopf('data-ansicht="sichtung"', "Zur Sichtung", true)]);
    const team = stand.team && stand.team.istChef ? (stand.team.anfragen || []).length : 0;
    if (team) liste.push([`${team === 1 ? "Eine Anfrage wartet" : `${team} Anfragen warten`} auf deine Entscheidung als Teamchef.`, knopf('data-ansicht="team"', "Zum Team", true)]);
    const c = communityAnfragen();
    if (c) liste.push([`${c === 1 ? "Ein Fahrer möchte" : `${c} Fahrer möchten`} bei deinem Community-Rennen mitfahren.`, knopf('data-ansicht="community"', "Anfragen ansehen", true)]);
    stand.rennen.filter((r) => r.ich && r.konflikt && r.konflikt.length && r.status !== "abgesagt").slice(0, 1).forEach((r) => liste.push([`${esc(r.titel)} überschneidet sich mit ${esc(r.konflikt.join(", "))}.`, knopf(`data-rennen-oeffnen="${esc(r.id)}"`, "Ansehen", true)]));
    if (!liste.length) return "";
    // Texte sind schon maskiert, weil manche einen Link enthalten
    return `<section class="fb-aufgaben fb-offen"><h3>Zu erledigen <span>${liste.length}</span></h3><ul>${liste.map(([t, k]) => `<li><p>${t}</p><div class="fb-aufgabe-aktion">${k}</div></li>`).join("")}</ul></section>`;
  }

  // Der nächste eigene Start, kompakt. Anmelden und alle Details gibt es im Reiter „Rennen“.
  const startRennen = () => stand.rennen.find((x) => x.ich && x.status !== "abgesagt") || stand.rennen.find((x) => x.status !== "abgesagt");
  function naechsterStart() {
    const r = startRennen();
    if (!r) return `<section class="fb-panel fb-start-leer"><h3>Dein nächster Start</h3><p class="fb-klein">${esc(naechsterSchritt(stand.fahrer))}</p><p class="fb-profil-link"><button type="button" class="fb-knopf zweit" data-ansicht="rennen">Alle Rennen und Serien</button></p></section>`;
    return `<article class="fb-haupt fb-start ${farbe(r.serieFarbe)}${r.serieTyp === "event" ? " ist-event" : ""}">
      <div class="fb-haupt-bild" ${motiv(rennBild(r))} aria-hidden="true"></div>
      <div class="fb-haupt-kopf">
        <div><div class="lbl fb-haupt-kicker">${r.ich ? "Dein nächster Start" : "Nächstes Rennen"}</div><div class="fb-tags">${serienTag(r)}${statusChip(r)}</div><h2 class="fb-titel">${esc(r.titel)}</h2><p class="fb-unter">${esc([r.strecke, datum(r.start), uhr(r.start)].filter(Boolean).join(" · "))}</p></div>
        <div class="fb-haupt-rechts"><div class="fb-countdown" data-start="${esc(r.start)}" aria-hidden="true"></div></div>
      </div>
      ${r.ich ? ablauf(r) : ""}
      <div class="fb-aktion"><button type="button" class="fb-knopf" data-rennen-oeffnen="${esc(r.id)}">${r.ich ? (r.briefingPflicht ? "Renninfos und Briefing" : "Renninfos") : r.offen && !r.anmeldungZu ? "Zur Anmeldung" : "Zum Rennen"}</button><p>${esc(belegung(r))}</p></div>
    </article>`;
  }

  function kacheln() {
    const meine = stand.serien.filter((s) => s.ich);
    const offen = stand.serien.filter((s) => !s.ich && s.status !== "beendet" && s.anmeldungOffen).length;
    const serien = `<section class="fb-kachel"><h3>Meine Serien</h3>${meine.length ? `<ul>${meine.map((s) => `<li class="${farbe(s.farbe)}"><a href="/liga?serie=${encodeURIComponent(s.id)}">${esc(s.name)}</a><small>${s.warteliste ? `Warteliste · Platz ${esc(s.warteliste)}` : "Dabei"}${s.fahrzeugklasse ? ` · ${esc(s.fahrzeugklasse)}` : ""}</small></li>`).join("")}</ul>` : '<p class="fb-klein">Du fährst noch in keiner Season.</p>'}${offen ? `<p class="fb-klein">${offen} ${offen === 1 ? "Serie hat" : "Serien haben"} die Anmeldung offen.</p>` : ""}<button type="button" class="fb-abmelden" data-ansicht="rennen">Serien und Anmeldung →</button></section>`;
    const erstes = startRennen();
    const eigene = stand.rennen.filter((r) => r.ich && r !== erstes && r.status !== "abgesagt");
    const termine = (eigene.length ? eigene : stand.rennen.filter((r) => r !== erstes && r.status !== "abgesagt")).slice(0, 3);
    const kommend = `<section class="fb-kachel"><h3>${eigene.length ? "Deine weiteren Rennen" : "Weitere Termine"}</h3>${termine.length ? `<ul>${termine.map((r) => `<li class="${farbe(r.serieFarbe)}"><button type="button" class="fb-waehle" data-rennen-oeffnen="${esc(r.id)}">${esc(r.titel)}</button><small>${esc(`${zeitFormat({ weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(r.start))} · ${uhr(r.start)}`)}</small></li>`).join("")}</ul>` : '<p class="fb-klein">Gerade keine weiteren Termine.</p>'}<button type="button" class="fb-abmelden" data-ansicht="rennen">Alle Rennen →</button></section>`;
    const antraege = (stand.community || {}).antraege || [];
    const letzter = antraege[0];
    const community = `<section class="fb-kachel fb-kachel-community"><h3>Community-Rennen</h3><p class="fb-klein">${letzter ? `Dein letzter Antrag: ${esc(letzter.titel)}.` : "Du hast eine Idee für ein Rennen? Schlag es vor, du hostest selbst und Darkline gibt es frei."}</p><button type="button" class="fb-knopf zweit" data-ansicht="community">${letzter ? "Meine Veranstaltungen" : "＋ Eigenes Rennen vorschlagen"}</button></section>`;
    return `<div class="fb-kacheln">${serien}${kommend}${community}</div>`;
  }

  // Mit Wertung die Fahrerkarte, vorher die Lizenz. Eine leere Karte mit Strichen wirkte kaputt.
  function fahrerkartePanel() {
    if ((stand.meineKarten || []).length) return `<section class="fb-panel fb-karte-panel"><h3>Deine Fahrerkarte <a class="fb-karte-hilfe" href="/regelwerk?teil=karte" title="Was bedeutet die Fahrerkarte?" aria-label="Erklärung der Fahrerkarte">?</a></h3><div class="fb-held-karte">${kartenBereich()}</div></section>`;
    const p = stand.fahrer.profil;
    if (!p) return "";
    return `<section class="fb-panel"><h3>Deine Lizenz</h3>${lizenz(p, eigenesBild())}<p class="fb-klein">Nach deinem ersten gewerteten Rennen bekommst du hier deine Fahrerkarte mit Rating und Werten.</p></section>`;
  }

  // Auf dem Handy ist die Reiterleiste wischbar: Der aktive Reiter soll dabei sichtbar bleiben.
  // Browser-Verlauf: neuer Eintrag bei anderem Reiter, anderem Serienfilter oder beim Öffnen des Profilformulars,
  // sonst nur die Adresse aktualisieren (etwa nach dem Speichern oder Neuladen der Daten).
  let verlaufStand = null;
  function verlaufMerken() {
    const z = { ansicht, filter, profil: profilOffen || false };
    const key = JSON.stringify(z);
    if (key === verlaufStand) return;
    // Direkt per Link auf die Sichtung: Runden einmal nachladen
    if (ansicht === "sichtung" && !sichtungDaten) setTimeout(sichtungLaden);
    const alt = verlaufStand ? JSON.parse(verlaufStand) : null;
    const neu = alt && (alt.ansicht !== z.ansicht || (z.ansicht === "rennen" && alt.filter !== z.filter) || (z.profil && !alt.profil));
    const url = location.pathname + location.search + (ANKER[ansicht] ? "#" + ANKER[ansicht] : "");
    history[neu ? "pushState" : "replaceState"](z, "", url);
    verlaufStand = key;
  }
  window.addEventListener("popstate", (e) => {
    if (!stand) return;
    const z = e.state || { ansicht: ausAnker(location.hash), filter, profil: false };
    ansicht = z.ansicht; filter = z.filter; profilOffen = z.profil || false; auswahl = null;
    verlaufStand = JSON.stringify({ ansicht, filter, profil: profilOffen });
    if (ansicht === "sichtung") return sichtungLaden();
    zeichne();
  });

  function zeichne() {
    zeichneInhalt();
    if (stand && stand.angemeldet) verlaufMerken();
    const b = main.querySelector(".fb-ansicht [aria-pressed=\"true\"]");
    if (b && b.parentElement.scrollWidth > b.parentElement.clientWidth) b.parentElement.scrollLeft = b.offsetLeft - 16;
    // Verlauf am rechten Rand zeigt, dass weitere Reiter folgen; am Ende verschwindet er
    const leiste = main.querySelector(".fb-ansicht");
    if (leiste) {
      const rand = () => leiste.classList.toggle("am-ende", leiste.scrollLeft + leiste.clientWidth >= leiste.scrollWidth - 4);
      leiste.addEventListener("scroll", rand, { passive: true });
      rand();
    }
  }

  function zeichneInhalt() {
    if (!stand.angemeldet) return zeigeLogin();
    const f = stand.fahrer;
    // Ein gewählter Serienfilter ohne Rennen (etwa nach Ende der Serie) fällt auf „Alle“ zurück.
    if (filter && filter !== "meine" && filter !== "alle" && !stand.rennen.some((r) => r.serie === filter)) filter = "alle";
    if (!filter) filter = stand.rennen.some((r) => r.ich) ? "meine" : "alle";
    const sichtbar = stand.rennen.filter((r) => filter === "alle" || (filter === "meine" ? r.ich : r.serie === filter));
    const haupt = sichtbar.find((r) => r.id === auswahl) || sichtbar[0];
    const rest = sichtbar.filter((r) => r !== haupt);
    const box = main.querySelector(".fb-briefing-box:not(.fb-hinweise-box)");
    if (box) briefingOffen = box.open;
    const hinweiseBox = main.querySelector(".fb-hinweise-box");
    if (hinweiseBox) hinweiseOffen = hinweiseBox.open;
    const starterBox = main.querySelector(".fb-starter-box");
    if (starterBox) starterOffen = starterBox.open;
    const leerText = filter === "meine" ? "Du bist noch für kein Rennen gemeldet. Melde dich rechts für eine Serie an oder schau unter „Alle“." : "Hier ist gerade kein Rennen geplant. Neue Termine erscheinen hier und im Discord.";
    const kopf = kopfbereich(f, haupt);
    const rahmen = (inhalt) => `${kopf}<section class="sheet"><div class="wrap"><nav class="fb-leiste">${ansichtWahl()}</nav><p class="fb-meldung" id="fb-meldung" role="alert" hidden></p>${inhalt}</div></section>`;
    if (ansicht === "reports" || ansicht === "sichtung") {
      main.innerHTML = rahmen(ansicht === "reports" ? reportsAnsicht() : sichtungAnsicht());
      return;
    }
    if (ansicht === "uebersicht") {
      const erste = erstePanel();
      // Am Renntag steht der Renntag-Kasten an der Stelle des nächsten Starts, nicht zusätzlich.
      const renntag = renntagPanel();
      main.innerHTML = rahmen(`${einladungPanel()}${aufgaben(!!erste)}${erste}<div class="fb-raster">
        <div class="fb-haupt-spalte">${renntag || naechsterStart()}${kacheln()}</div>
        <aside class="fb-seiten-spalte">${fahrerkartePanel()}${(() => { const r = stand.rennen.find((x) => x.ich && x.status !== "abgesagt"); return r ? feldPanel(r, true) : ""; })()}${kalenderPanel()}</aside>
      </div>`);
      uhrwerk();
      return;
    }
    // Profil: alles, was man einmal einrichtet, in einzelnen Karten. Team: eigenes Team oder gründen/beitreten.
    if (ansicht === "profil") {
      main.innerHTML = rahmen(profilAnsicht());
      return;
    }
    if (ansicht === "team") {
      main.innerHTML = rahmen(`${einladungPanel()}${teamAnsicht()}`);
      return;
    }
    if (ansicht === "community") {
      main.innerHTML = rahmen(`<div class="fb-raster">
        <div class="fb-haupt-spalte">${communityPanel()}</div>
        <aside class="fb-seiten-spalte">${communityHinweis()}</aside>
      </div>`);
      return;
    }
    main.innerHTML = rahmen(`
      <div class="fb-unterleiste">${filterChips()}<button type="button" class="fb-abmelden fb-a-aendern" data-ansicht="community">＋ Eigenes Rennen vorschlagen</button></div>
      <div class="fb-raster">
        <div class="fb-haupt-spalte">
          ${haupt ? hauptRennen(haupt) : `<p class="fb-leer">${esc(leerText)}</p>`}
          ${rest.length ? `<h3 class="fb-zwischen">Weitere Rennen</h3><ol class="fb-termine">${rest.map((r) => weiteresRennen(r, new Set(rest.map((x) => x.serie)).size > 1)).join("")}</ol>` : ""}
        </div>
        <aside class="fb-seiten-spalte">${serienPanel()}${haupt ? feldPanel(haupt) : ""}</aside>
      </div>`);
    uhrwerk();
  }

  /* ---------- Liga-Team: gründen, beitreten (Link oder Anfrage), verwalten ---------- */
  const TEAMFARBEN = [["rot", "Rot"], ["blau", "Blau"], ["lila", "Lila"], ["gruen", "Grün"], ["gelb", "Gelb"], ["tuerkis", "Türkis"]];
  let teamBearbeiten = false;
  let einladung = null; // { code, team } aus einem Einladungslink
  const teamKuerzel = (t) => `<span class="fb-team-kz ${farbe(t.farbe)}">${esc(t.kuerzel)}</span>`;
  const teamLogo = (t, groesse = 56) => (t.logo ? `<img class="fb-team-logo" src="api/liga?r=bild&k=team-${encodeURIComponent(t.id)}&v=${encodeURIComponent(t.logo)}" alt="Logo ${esc(t.name)}" width="${groesse}" height="${groesse}" style="width:${groesse}px;height:${groesse}px" loading="lazy">` : "");
  // Mit Logo steht nur das Logo neben dem Namen, ohne Logo das Kürzel
  const teamZeichen = (t, groesse) => (t.logo ? teamLogo(t, groesse) : teamKuerzel(t));

  // Logo quadratisch auf 512 × 512 bringen, Seitenverhältnis bleibt, Transparenz bleibt bei WebP erhalten.
  async function logoVorbereiten(datei) {
    const url = URL.createObjectURL(datei);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const seite = 512;
      const c = document.createElement("canvas");
      c.width = seite; c.height = seite;
      const ctx = c.getContext("2d");
      const faktor = Math.min(seite / (img.naturalWidth || seite), seite / (img.naturalHeight || seite));
      const b = Math.round((img.naturalWidth || seite) * faktor), h = Math.round((img.naturalHeight || seite) * faktor);
      const webp = c.toDataURL("image/webp").startsWith("data:image/webp");
      if (!webp) { ctx.fillStyle = "#0b0d0e"; ctx.fillRect(0, 0, seite, seite); } // JPEG kennt keine Transparenz
      ctx.drawImage(img, Math.round((seite - b) / 2), Math.round((seite - h) / 2), b, h);
      for (const q of [0.9, 0.8, 0.65, 0.5]) {
        const daten = c.toDataURL(webp ? "image/webp" : "image/jpeg", q);
        if (daten.length < 1300000) return daten;
      }
      throw new Error("zu gross");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const teamFelder = (t = {}) => `
      <div class="fb-feld"><label for="t-name">Teamname</label><input id="t-name" maxlength="40" autocomplete="off" value="${esc(t.name || "")}"></div>
      <div class="fb-feld"><label for="t-kz">Kürzel (2 bis 4 Zeichen)</label><input id="t-kz" maxlength="4" autocomplete="off" value="${esc(t.kuerzel || "")}" style="text-transform:uppercase"></div>
      <div class="fb-feld"><label for="t-farbe">Teamfarbe</label><select id="t-farbe">${TEAMFARBEN.map(([v, n]) => `<option value="${v}"${v === (t.farbe || "rot") ? " selected" : ""}>${n}</option>`).join("")}</select></div>`;
  const teamEingaben = () => ({ name: $("t-name").value, kuerzel: $("t-kz").value, farbe: $("t-farbe").value });

  // Team-Reiter in Karten: Team, Anfragen, Mitglieder, Einladen und abgesetzt die Gefahrenzone.
  // Ohne Team stehen Gründen und Beitreten gleichwertig nebeneinander.
  function teamAnsicht() {
    if (!profilFertig()) return `<section class="fb-panel"><h3>Dein Team</h3><p class="fb-klein">Registriere dich zuerst als Fahrer, dann kannst du ein Team gründen oder einem beitreten.</p><p class="fb-profil-link"><button type="button" class="fb-knopf" data-profil="1">Zur Registrierung</button></p></section>`;
    const t = stand.team;
    const wieTeams = '<section class="fb-panel"><h3>So funktionieren Teams</h3><p class="fb-klein">Jeder registrierte Fahrer kann ein Team gründen und ist dann Teamchef. Mitglieder kommen per Einladungslink dazu oder stellen eine Anfrage, die der Teamchef annimmt. Du bist in höchstens einem Team.</p><p class="fb-klein">Teamname, Kürzel und alle Mitglieder mit iRacing-Name und Startnummer stehen öffentlich auf der Teamseite.</p><p class="fb-profil-link"><a class="fb-link" href="/teams">Alle Teams ansehen</a></p></section>';
    if (!t) {
      const anfragen = stand.teamAnfragen || [];
      const liste = (stand.teams || []).map((x) => {
        const angefragt = anfragen.includes(x.id);
        const knopf = angefragt ? `<span class="fb-zu wartet">Angefragt</span><button type="button" class="fb-abmelden fb-a-weg" data-team-aktion="team-anfrage-zurueck" data-team="${esc(x.id)}">Zurückziehen</button>` : x.voll ? '<span class="fb-zu">Voll</span>' : `<button type="button" class="fb-knopf zweit" data-team-aktion="team-anfragen" data-team="${esc(x.id)}">Anfragen</button>`;
        return `<li class="${farbe(x.farbe)}">${teamZeichen(x, 40)}<div><a href="/teams?id=${encodeURIComponent(x.id)}">${esc(x.name)}</a><small>${x.anzahl} ${x.anzahl === 1 ? "Fahrer" : "Fahrer"}</small></div><span class="fb-team-knopfe">${knopf}</span></li>`;
      }).join("");
      const gruenden = teamBearbeiten
        ? `<form class="fb-profil" id="fb-team-form" novalidate>${teamFelder()}<div class="fb-profil-fuss"><button type="submit" class="fb-knopf">Team gründen</button><button type="button" class="fb-knopf zweit" data-team-bearbeiten="zu">Abbrechen</button><p>Du wirst Teamchef und kannst danach ein Logo hochladen und Mitglieder einladen.</p></div></form>`
        : '<p class="fb-klein">Du wirst Teamchef, lädst ein Logo hoch und holst deine Teamkollegen per Link dazu.</p><p class="fb-profil-link"><button type="button" class="fb-knopf" data-team-bearbeiten="auf">Team gründen</button></p>';
      return `<div class="fb-raster">
          <div class="fb-haupt-spalte"><div class="fb-team-wege">
            <section class="fb-panel fb-team-weg"><h3>Eigenes Team gründen</h3>${gruenden}</section>
            <section class="fb-panel fb-team-weg"><h3>Einem Team beitreten</h3>${liste ? `<ul class="fb-team-liste">${liste}</ul>` : '<p class="fb-klein">Noch gibt es kein Team. Gründe das erste!</p>'}</section>
          </div></div>
          <aside class="fb-seiten-spalte">${wieTeams}</aside>
        </div>`;
    }
    // Mitglieder: öffentliche Daten (Bild, Kennung) und beim Chef die Verwaltungsdaten (Discord-ID) zusammenführen
    const verwaltung = t.istChef ? (t.verwaltung || []) : [];
    const mitglied = (m) => {
      const v = verwaltung.find((x) => x.name === m.name && (x.nummer || null) === (m.nummer || null));
      const bild = m.bild && m.pid ? `<img class="fb-tm-bild" src="${esc(window.LigaKarte.avatarVon(m.pid, m.bild))}" alt="" width="48" height="48" loading="lazy">` : `<span class="fb-tm-bild leer" aria-hidden="true">${esc(String(m.name).split(/\s+/).map((w) => w[0] || "").join("").slice(0, 2).toUpperCase())}</span>`;
      const name = `${m.nummer ? `<em>#${esc(m.nummer)}</em> ` : ""}${esc(m.name)}`;
      const aktionen = v && !m.chef ? `<span class="fb-tm-aktion"><button type="button" class="fb-abmelden fb-a-aendern" data-team-aktion="team-chef" data-fahrer="${esc(v.discordId)}" data-name="${esc(m.name)}">Zum Chef machen</button><button type="button" class="fb-abmelden fb-a-weg" data-team-aktion="team-entfernen" data-fahrer="${esc(v.discordId)}" data-name="${esc(m.name)}">Entfernen</button></span>` : "";
      return `<li>${bild}<div class="fb-tm-text"><strong>${m.pid ? `<a href="/fahrer?id=${encodeURIComponent(m.pid)}">${name}</a>` : name}</strong>${m.chef ? '<small class="fb-tm-chef">★ Teamchef</small>' : "<small>Mitglied</small>"}${aktionen}</div></li>`;
    };
    const kopf = `<section class="fb-panel fb-team-karte ${farbe(t.farbe)}">
      <div class="fb-pkarte-kopf"><h3>Dein Team</h3>${t.istChef && !teamBearbeiten ? '<button type="button" class="fb-knopf zweit fb-aendern" data-team-bearbeiten="auf"><i aria-hidden="true">✎</i> Ändern</button>' : ""}</div>
      ${teamBearbeiten && t.istChef ? `<div class="fb-team-logo-feld">${t.logo ? teamLogo(t, 72) : `<span class="fb-team-logo leer ${farbe(t.farbe)}" aria-hidden="true">${esc(t.kuerzel)}</span>`}
          <div><div class="fb-kalender"><label class="fb-knopf zweit fb-datei">${t.logo ? "Anderes Logo hochladen" : "Logo hochladen"}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" data-team-logo="1" hidden></label>${t.logo ? '<button type="button" class="fb-abmelden fb-a-weg" data-team-aktion="team-logo-weg">Logo entfernen</button>' : ""}</div>
          <p class="fb-klein">PNG, JPG, WebP oder SVG. Wird quadratisch auf 512 × 512 Pixel gebracht, transparente Flächen bleiben erhalten.</p></div>
        </div>
        <form class="fb-profil" id="fb-team-form" novalidate><div class="fb-gruppe-zwei">${teamFelder(t)}</div><div class="fb-profil-fuss"><button type="submit" class="fb-knopf">Speichern</button><button type="button" class="fb-knopf zweit" data-team-bearbeiten="zu">Fertig</button></div></form>`
        : `<div class="fb-team-identitaet">${t.logo ? teamLogo(t, 88) : `<span class="fb-team-logo leer gross ${farbe(t.farbe)}" aria-hidden="true">${esc(t.kuerzel)}</span>`}
          <div><strong>${esc(t.name)}</strong><small>${esc(t.kuerzel)} · ${t.mitglieder.length} ${t.mitglieder.length === 1 ? "Fahrer" : "Fahrer"}</small><a class="fb-abmelden" href="/teams?id=${encodeURIComponent(t.id)}">Öffentliche Teamseite →</a></div>
        </div>${t.istChef && !t.logo ? '<p class="fb-klein">Noch kein Logo. Über „Ändern“ lädst du eins hoch.</p>' : ""}`}
    </section>`;
    const anfragen = t.istChef && (t.anfragen || []).length ? `<section class="fb-panel fb-panel-wichtig"><h3>Anfragen <span>${t.anfragen.length}</span></h3><ul class="fb-team-mitglieder">${t.anfragen.map((a) => `<li><span>${a.nummer ? `<b>#${esc(a.nummer)}</b> ` : ""}${esc(a.name)}</span><span class="fb-team-knopfe"><button type="button" class="fb-knopf fb-a-ja" data-team-aktion="team-anfrage-entscheiden" data-fahrer="${esc(a.discordId)}" data-ja="1">Annehmen</button><button type="button" class="fb-abmelden fb-a-weg" data-team-aktion="team-anfrage-entscheiden" data-fahrer="${esc(a.discordId)}">Ablehnen</button></span></li>`).join("")}</ul></section>` : "";
    const mitglieder = `<section class="fb-panel"><h3>Mitglieder <span>${t.mitglieder.length}</span></h3><ul class="fb-tm-liste ${farbe(t.farbe)}">${t.mitglieder.map(mitglied).join("")}</ul></section>`;
    const link = t.istChef ? `${location.origin}/fahrerbereich?team=${t.einladung}` : "";
    const einladen = t.istChef ? `<section class="fb-panel fb-team-einladen"><h3>Mitglieder einladen</h3>
      <p class="fb-klein">Wer diesen Link öffnet und registriert ist, tritt sofort bei. Teile ihn nur mit deinen Teamkollegen.</p>
      <input class="fb-einladung-link" type="text" readonly value="${esc(link)}" aria-label="Einladungslink" onclick="this.select()">
      <div class="fb-kalender"><button type="button" class="fb-knopf" data-kopieren="${esc(link)}">Link kopieren</button><button type="button" class="fb-abmelden fb-a-aendern" data-team-aktion="team-link-neu">Neuen Link erzeugen</button></div>
    </section>` : "";
    const andere = t.istChef && (t.verwaltung || []).length > 1;
    const gefahr = `<section class="fb-panel fb-gefahr"><h3>${t.istChef ? "Team auflösen" : "Team verlassen"}</h3>
      <p class="fb-klein">${t.istChef ? `${andere ? "Willst du nur gehen? Mach zuerst ein anderes Mitglied zum Teamchef, dann kannst du das Team verlassen. " : ""}Beim Auflösen verlieren alle Mitglieder das Team. Das lässt sich nicht rückgängig machen.` : "Du kannst jederzeit gehen. Wieder beitreten geht nur per Einladung oder Anfrage."}</p>
      <p class="fb-profil-link"><button type="button" class="fb-knopf fb-gefahr-knopf" data-team-aktion="${t.istChef ? "team-aufloesen" : "team-verlassen"}">${t.istChef ? "Team auflösen" : "Team verlassen"}</button></p>
    </section>`;
    return `<div class="fb-raster">
      <div class="fb-haupt-spalte">${kopf}${anfragen}${mitglieder}</div>
      <aside class="fb-seiten-spalte">${einladen}${gefahr}</aside>
    </div>`;
  }

  // Einladungslink geöffnet: Team anzeigen, Beitritt erst nach Klick
  function einladungPanel() {
    if (!einladung) return "";
    if (!einladung.team) return `<section class="fb-panel fb-panel-wichtig"><h3>Team-Einladung</h3><p>Dieser Einladungslink ist ungültig oder abgelaufen. Frag den Teamchef nach einem neuen.</p><p class="fb-profil-link"><button type="button" class="fb-link" data-einladung="weg">Schließen</button></p></section>`;
    const t = einladung.team;
    const hinweis = !profilFertig() ? "Registriere dich zuerst als Fahrer, dann kannst du beitreten." : stand.team ? `Du bist schon im Team ${stand.team.name}. Verlasse es zuerst, um zu wechseln.` : "";
    return `<section class="fb-panel fb-panel-wichtig ${farbe(t.farbe)}"><h3>Einladung ins Team</h3>
      <div class="fb-team-kopf">${teamZeichen(t, 48)}<strong>${esc(t.name)}</strong><small>${t.anzahl} ${t.anzahl === 1 ? "Fahrer" : "Fahrer"}</small></div>
      ${hinweis ? `<p class="fb-klein">${esc(hinweis)}</p>` : '<p class="fb-klein">Als Mitglied erscheinst du mit iRacing-Name und Startnummer öffentlich auf der Teamseite.</p>'}
      <div class="fb-kalender">${hinweis || t.voll ? "" : '<button type="button" class="fb-knopf" data-einladung="ja">Team beitreten</button>'}<button type="button" class="fb-knopf zweit" data-einladung="weg">${hinweis ? "Schließen" : "Nein, danke"}</button></div>
    </section>`;
  }
  const einladungWeg = () => {
    einladung = null;
    try { sessionStorage.removeItem("dsrs-team-einladung"); } catch (e) { /* ohne Speicher egal */ }
    const u = new URL(location.href); u.searchParams.delete("team"); history.replaceState(null, "", u);
  };

  /* ---------- Community-Rennen: eigenes Rennen beantragen, die Rennleitung entscheidet ---------- */
  let communityEntwurf = {};
  let communityBanner = ""; // vorbereiteter Banner fürs Formular (data:-URL), bleibt bei einem Fehler erhalten
  const BANNER_HINWEIS = "Querformat, wird auf 1600 × 900 Pixel zugeschnitten. Nur eigene Bilder oder Bilder, die du verwenden darfst, keine fremden Logos.";
  const bannerBild = (a) => `api/liga?r=bild&k=community-${encodeURIComponent(a.id)}&v=${encodeURIComponent(a.banner)}`;

  // Banner auf 1600 × 900 bringen: füllt die Fläche, überstehende Ränder werden mittig abgeschnitten.
  async function bannerVorbereiten(datei) {
    const url = URL.createObjectURL(datei);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const b = 1600, h = 900;
      const c = document.createElement("canvas");
      c.width = b; c.height = h;
      const ctx = c.getContext("2d");
      const w = img.naturalWidth || b, hh = img.naturalHeight || h;
      const faktor = Math.max(b / w, h / hh);
      ctx.fillStyle = "#0b0d0e"; ctx.fillRect(0, 0, b, h);
      ctx.drawImage(img, Math.round((b - w * faktor) / 2), Math.round((h - hh * faktor) / 2), Math.round(w * faktor), Math.round(hh * faktor));
      const webp = c.toDataURL("image/webp").startsWith("data:image/webp");
      for (const q of [0.85, 0.75, 0.6, 0.45]) {
        const daten = c.toDataURL(webp ? "image/webp" : "image/jpeg", q);
        if (daten.length < 1300000) return daten;
      }
      throw new Error("zu gross");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const COMMUNITY_STATUS = { offen: ["warteliste", "Wartet auf Entscheidung"], freigegeben: ["starter", "Freigegeben"], abgelehnt: ["abgesagt", "Abgelehnt"], abgesagt: ["abgesagt", "Abgesagt"] };
  const STEWARDING = { darkline: "Stewarding durch Darkline", eigene: "Auf eigene Verantwortung" };
  const tagPlus = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const feldText = (id, name, label, wert, extra = "") => `<div class="fb-feld"><label for="${id}">${label}</label><input id="${id}" name="${name}" value="${esc(wert ?? "")}" ${extra}></div>`;
  // Startplätze und iRating-Grenzen, im Antrag und beim Bearbeiten gleich
  const rahmenFelder = (p, w) => `
      ${feldText(`${p}-plaetze`, "plaetze", "Startplätze", w.plaetze ?? ((stand.community || {}).standardPlaetze || 30), 'type="number" min="2" max="100" inputmode="numeric"')}
      ${feldText(`${p}-irmin`, "iratingMin", "iRating ab (freiwillig)", w.iratingMin ?? "", 'type="number" min="0" max="20000" step="50" inputmode="numeric" placeholder="keine Grenze"')}
      ${feldText(`${p}-irmax`, "iratingMax", "iRating bis (freiwillig)", w.iratingMax ?? "", 'type="number" min="0" max="20000" step="50" inputmode="numeric" placeholder="keine Grenze"')}`;

  // Ablauf der Session: Training, Qualifying und Rennen in Minuten. 0 heißt: gibt es nicht.
  const ablaufFelder = (p, w, mitRennen = true) => `
      ${feldText(`${p}-training`, "training", "Training in Minuten (0 = keins)", w.training ?? "", 'type="number" min="0" max="240" step="5" inputmode="numeric" placeholder="z. B. 30"')}
      ${feldText(`${p}-quali`, "qualiDauer", "Qualifying in Minuten (0 = keins)", w.qualiDauer ?? "", 'type="number" min="0" max="120" step="5" inputmode="numeric" placeholder="z. B. 10"')}
      ${mitRennen ? feldText(`${p}-dauer`, "dauer", "Renndauer in Minuten", w.dauer || "45", 'type="number" min="10" max="1440" step="5" inputmode="numeric"') : ""}`;

  // Verwaltung eines freigegebenen Rennens: Anfragen, Bearbeiten, Änderung beantragen, Absagen
  function communityVerwaltung(a) {
    const vorlauf = (stand.community || {}).aenderungVorlaufTage || 2;
    const anfragen = a.anfragen || [];
    const anfragenHtml = a.zugang === "freigabe" ? `<h4 class="fb-zwischen">Teilnahme-Anfragen${anfragen.length ? ` (${anfragen.length})` : ""}</h4>${anfragen.length ? `<ul class="fb-team-mitglieder">${anfragen.map((x) => `<li><span>${x.nummer ? `<b>#${esc(x.nummer)}</b> ` : ""}${esc(x.name)}${x.team ? ` <small>${esc(x.team)}</small>` : ""}${x.irating != null ? ` <small>iRating ${esc(x.irating)}</small>` : ""}</span><span class="fb-team-knopfe"><button type="button" class="fb-knopf fb-a-ja" data-community-anfrage="ja" data-id="${esc(a.id)}" data-fahrer="${esc(x.discordId)}" data-name="${esc(x.name)}">Annehmen</button><button type="button" class="fb-abmelden fb-a-weg" data-community-anfrage="nein" data-id="${esc(a.id)}" data-fahrer="${esc(x.discordId)}" data-name="${esc(x.name)}">Ablehnen</button></span></li>`).join("")}</ul>` : '<p class="fb-klein">Keine offenen Anfragen.</p>'}` : "";
    const aenderung = a.aenderung
      ? `<p class="fb-klein">Beantragte Änderung: ${esc(datum(a.aenderung.start))}, ${esc(uhr(a.aenderung.start))} · ${esc(a.aenderung.strecke)} · ${esc(a.aenderung.fahrzeugklasse)} · ${esc(a.aenderung.dauer)} min. Die Rennleitung entscheidet.</p><p class="fb-profil-link"><button type="button" class="fb-link fb-a-weg" data-community-aenderung-zurueck="${esc(a.id)}">Änderung zurückziehen</button></p>`
      : `<details class="fb-team-neu"><summary>Termin, Strecke oder Fahrzeug ändern</summary><form class="fb-profil" data-community-aenderung="${esc(a.id)}" novalidate>
          ${feldText(`ca-datum-${a.id}`, "datum", "Datum", a.datum, `type="date" min="${tagPlus(vorlauf)}"`)}
          ${feldText(`ca-uhr-${a.id}`, "uhrzeit", "Serverstart, Beginn Training (deutsche Zeit)", a.uhrzeit, 'type="time"')}
          ${feldText(`ca-strecke-${a.id}`, "strecke", "Strecke", a.strecke, 'maxlength="80" list="c-strecken" autocomplete="off"')}
          ${feldText(`ca-fz-${a.id}`, "fahrzeugklasse", "Fahrzeugklasse oder Fahrzeug", a.fahrzeugklasse, 'maxlength="80"')}
          ${feldText(`ca-dauer-${a.id}`, "dauer", "Renndauer in Minuten", a.dauer, 'type="number" min="10" max="1440" step="5" inputmode="numeric"')}
          <div class="fb-profil-fuss"><button type="submit" class="fb-knopf">Änderung beantragen</button><p>Die Rennleitung gibt die Änderung frei. Danach bekommen alle Gemeldeten eine Direktnachricht. Der neue Termin muss mindestens ${vorlauf} Tage in der Zukunft liegen.</p></div>
        </form></details>`;
    return `<p class="fb-klein"><b>${esc(a.gemeldet)} von ${esc(a.plaetze)}</b> Plätzen belegt · <button type="button" class="fb-link" data-community-rennen="${esc(a.rennen)}">Zum Rennen mit Starterliste</button></p>
      ${anfragenHtml}
      <details class="fb-team-neu"><summary>Rennen bearbeiten</summary><form class="fb-profil" data-community-bearbeiten="${esc(a.id)}" novalidate>
        ${rahmenFelder(`cb-${a.id}`, a)}
        ${ablaufFelder(`cb-${a.id}`, a, false)}
        ${feldText(`cb-session-${a.id}`, "sessionName", "Session-Name in iRacing", a.session.name, 'maxlength="60" placeholder="z. B. DSRS Community Spa"')}
        ${feldText(`cb-pw-${a.id}`, "passwort", "Session-Passwort", a.session.passwort, 'maxlength="60" autocomplete="off"')}
        <div class="fb-feld"><label for="cb-text-${a.id}">Beschreibung</label><textarea id="cb-text-${a.id}" name="beschreibung" maxlength="1000" rows="4">${esc(a.beschreibung)}</textarea></div>
        <div class="fb-profil-fuss"><button type="submit" class="fb-knopf">Speichern</button><p>Session-Name und Passwort sehen nur Fahrer mit Startplatz.</p></div>
      </form></details>
      <h4 class="fb-zwischen">Änderungen</h4>${aenderung}
      <p class="fb-profil-link"><button type="button" class="fb-link fb-a-weg" data-community-absagen="${esc(a.id)}" data-titel="${esc(a.titel)}">Rennen absagen</button></p>`;
  }

  // Ergebnis: Nach dem Start lädt der Veranstalter die JSON-Datei aus iRacing hoch.
  function communityErgebnisTeil(a) {
    const e = a.ergebnis;
    if (!e && !a.ergebnisMoeglich) return "";
    const kurz = e ? `<p class="fb-klein">Ergebnis hochgeladen am ${esc(datum(e.hochgeladen))}, ${esc(uhr(e.hochgeladen))} · ${esc(e.anzahl)} ${e.team ? "Teams" : "Fahrer"} gewertet. ${e.zeilen.map((z) => `P${z.platz || "–"} ${esc(z.name)}`).join(" · ")}</p>` : "";
    const knopf = a.ergebnisMoeglich ? `<div class="fb-kalender"><label class="fb-abmelden fb-datei">${e ? "Neue Ergebnisdatei hochladen" : "Ergebnisdatei hochladen"}<input type="file" accept=".json,application/json" data-community-ergebnis="${esc(a.id)}" hidden></label>${e ? `<button type="button" class="fb-abmelden fb-a-weg" data-community-ergebnis-weg="${esc(a.id)}">Ergebnis entfernen</button>` : ""}</div>
      <p class="fb-klein">Die JSON-Datei findest du in iRacing bei den Ergebnissen deiner Session (Export als JSON). Gewertet werden nur gemeldete Fahrer.${a.entscheid && a.entscheid.stewarding === "darkline" ? " Weil Darkline das Stewarding übernimmt, bleibt das Ergebnis bis zum Ende der Protestfrist vorläufig." : ""}</p>` : "";
    return `<h4 class="fb-zwischen">Ergebnis</h4>${kurz}${knopf}`;
  }

  function communityKarte(a) {
    const [klasse, text] = COMMUNITY_STATUS[a.status] || ["", a.status];
    const e = a.entscheid;
    const format = [a.training ? `Training ${a.training} min` : "", a.qualiDauer ? `Quali ${a.qualiDauer} min` : "", `Rennen ${a.dauer} min`, a.art === "team" ? "Teamrennen" : "Einzelrennen", a.zugang === "freigabe" ? "mit deiner Freigabe" : "offen für alle", `${a.plaetze} Plätze`, communityIrating(a)].filter(Boolean).join(" · ");
    const entscheid = a.status === "freigegeben" && e ? `<p class="fb-klein">${esc(STEWARDING[e.stewarding] || "")}${e.sponsored ? " · ⭐ Darkline Sponsored" : ""}</p>` : a.status === "abgelehnt" && e && e.grund ? `<p class="fb-klein">Grund: ${esc(e.grund)}</p>` : "";
    const bannerTeil = a.bannerAenderbar
      ? `<div class="fb-kalender"><label class="fb-knopf zweit fb-datei">${a.banner ? "Anderen Banner hochladen" : "Banner hochladen"}<input type="file" accept="image/png,image/jpeg,image/webp" data-community-banner="${esc(a.id)}" hidden></label>${a.banner ? `<button type="button" class="fb-abmelden fb-a-weg" data-community-banner-weg="${esc(a.id)}">Banner entfernen</button>` : ""}</div>${a.status === "freigegeben" ? '<p class="fb-klein">Ein neuer Banner ist sofort sichtbar. Die Rennleitung wird informiert und kann ihn entfernen.</p>' : ""}`
      : "";
    return `<article class="fb-fall">
      ${a.banner ? `<img class="fb-community-banner" src="${esc(bannerBild(a))}" alt="Banner ${esc(a.titel)}" width="1600" height="900" loading="lazy" style="display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:6px;margin-bottom:12px">` : ""}
      <div class="fb-fall-kopf"><div><h3>${esc(a.titel)}</h3><p class="fb-klein">${esc(datum(a.start))}, ${esc(uhr(a.start))} · ${esc(a.strecke)} · ${esc(a.fahrzeugklasse)}</p></div><span class="fb-status ${klasse}">${esc(text)}</span></div>
      <p class="fb-klein">${esc(format)}</p>
      <p class="fb-fall-text">${esc(a.beschreibung)}</p>${entscheid}
      ${bannerTeil}
      ${a.bearbeitbar ? communityVerwaltung(a) : ""}
      ${communityErgebnisTeil(a)}
      ${a.status === "offen" ? `<p class="fb-profil-link"><button type="button" class="fb-link fb-a-weg" data-community-zurueck="${esc(a.id)}">Antrag zurückziehen</button></p>` : ""}
    </article>`;
  }

  // Eingaben sichern, bevor die Seite neu gezeichnet wird (etwa nach der Bildwahl)
  function communityEntwurfMerken() {
    const f = $("fb-community");
    if (f) communityEntwurf = Object.fromEntries([...new FormData(f).entries()].filter(([, v]) => typeof v === "string"));
  }

  function communityForm() {
    const c = stand.community || {};
    const w = communityEntwurf;
    const vorlauf = c.vorlaufTage || 5;
    const opt = (wert, liste) => liste.map(([v, t]) => `<option value="${v}"${(w[wert] || liste[0][0]) === v ? " selected" : ""}>${t}</option>`).join("");
    return `<form class="fb-profil" id="fb-community" novalidate>
      <div class="fb-feld"><label for="c-titel">Titel</label><input id="c-titel" name="titel" maxlength="60" placeholder="z. B. Spa Night Sprint" value="${esc(w.titel || "")}"></div>
      <div class="fb-feld"><label for="c-datum">Datum</label><input id="c-datum" name="datum" type="date" min="${tagPlus(vorlauf)}" value="${esc(w.datum || "")}"></div>
      <div class="fb-feld"><label for="c-uhr">Serverstart, Beginn Training (deutsche Zeit)</label><input id="c-uhr" name="uhrzeit" type="time" value="${esc(w.uhrzeit || "20:00")}"></div>
      <div class="fb-feld"><label for="c-strecke">Strecke</label><input id="c-strecke" name="strecke" maxlength="80" list="c-strecken" autocomplete="off" placeholder="Strecke und Variante" value="${esc(w.strecke || "")}"><datalist id="c-strecken">${(c.strecken || []).map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist></div>
      <div class="fb-feld"><label for="c-fz">Fahrzeugklasse oder Fahrzeug</label><input id="c-fz" name="fahrzeugklasse" maxlength="80" placeholder="z. B. GT3 oder Mazda MX-5" value="${esc(w.fahrzeugklasse || "")}"></div>
      ${ablaufFelder("c", w)}
      <div class="fb-feld"><label for="c-kategorie">iRacing-Kategorie</label><select id="c-kategorie" name="kategorie">${opt("kategorie", [["Sports_Car", "Sports Car"], ["Formula", "Formula"]])}</select><small class="fb-klein">Bestimmt, welches iRating für die Grenzen zählt.</small></div>
      <div class="fb-feld"><label for="c-art">Art</label><select id="c-art" name="art">${opt("art", [["einzel", "Einzelrennen"], ["team", "Teamrennen"]])}</select></div>
      <div class="fb-feld"><label for="c-zugang">Teilnahme</label><select id="c-zugang" name="zugang">${opt("zugang", [["offen", "Offen für alle Fahrer"], ["freigabe", "Nur mit meiner Freigabe"]])}</select></div>
      ${rahmenFelder("c", w)}
      <div class="fb-feld"><label for="c-text">Beschreibung</label><textarea id="c-text" name="beschreibung" maxlength="1000" rows="4" placeholder="Worum geht es, für wen ist das Rennen gedacht, gibt es Besonderheiten?">${esc(w.beschreibung || "")}</textarea></div>
      <div class="fb-feld"><label>Banner (freiwillig)</label>
        ${communityBanner ? `<img src="${esc(communityBanner)}" alt="Gewählter Banner" style="display:block;width:100%;max-width:480px;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:6px;margin-bottom:8px">` : ""}
        <div class="fb-kalender"><label class="fb-abmelden fb-datei">${communityBanner ? "Anderes Bild wählen" : "Bild wählen"}<input type="file" accept="image/png,image/jpeg,image/webp" data-community-banner="neu" hidden></label>${communityBanner ? '<button type="button" class="fb-abmelden fb-a-weg" data-community-banner-weg="neu">Entfernen</button>' : ""}</div>
        <small class="fb-klein">${esc(BANNER_HINWEIS)} Ohne Banner verwenden wir ein Livery-Bild.</small></div>
      <div class="fb-profil-fuss"><button type="submit" class="fb-knopf">Antrag stellen</button><p>Frühestens ${vorlauf} Tage im Voraus. Die Rennleitung prüft deinen Antrag, du bekommst die Entscheidung per Direktnachricht im Discord.</p></div>
    </form>`;
  }

  function communityPanel() {
    if (!profilFertig()) return '<section class="fb-panel"><h3>Community-Rennen</h3><p class="fb-klein">Registriere dich zuerst als Fahrer, dann kannst du ein eigenes Rennen beantragen.</p><p class="fb-profil-link"><button type="button" class="fb-link" data-profil="1">Zur Registrierung</button></p></section>';
    const antraege = (stand.community || {}).antraege || [];
    const offen = antraege.some((a) => a.status === "offen");
    const form = offen
      ? '<p class="fb-klein">Du hast einen offenen Antrag. Sobald die Rennleitung entschieden hat, kannst du den nächsten stellen.</p>'
      : communityForm();
    return `<section class="fb-panel"><h3>Eigenes Community-Rennen veranstalten</h3>${form}</section>
      <h3 class="fb-zwischen">Deine Anträge</h3>
      ${antraege.length ? `<div class="fb-faelle">${antraege.map(communityKarte).join("")}</div>` : '<p class="fb-leer">Du hast noch kein Community-Rennen beantragt.</p>'}`;
  }

  const communityHinweis = () => `<section class="fb-panel"><h3>So funktionieren Community-Rennen</h3>
    <p class="fb-klein">Jeder registrierte Fahrer kann ein eigenes Rennen vorschlagen, als Einzel- oder Teamrennen. Community-Rennen sind eine eigene Kategorie und zählen nicht für die Seasons.</p>
    <p class="fb-klein">Du hostest die Session selbst in iRacing. Die Rennleitung legt bei der Freigabe fest, ob Darkline das Stewarding übernimmt oder ob auf eigene Verantwortung gefahren wird. Besonders gute Vorschläge kann Darkline als „Darkline Sponsored“ unterstützen.</p>
    <p class="fb-klein">Nach der Freigabe erscheint dein Rennen bei „Rennen“ und auf der Ligaseite. Du legst Startplätze und iRating-Grenzen fest, trägst Session-Name und Passwort ein und entscheidest bei „Nur mit meiner Freigabe“ über jede Anfrage. Termin, Strecke oder Fahrzeug änderst du per Antrag an die Rennleitung.</p>
    <p class="fb-klein">Pro Fahrer ist immer nur ein offener Antrag möglich.</p>
  </section>`;

  /* ---------- Erste Schritte: Registrierung, Garage-61-Team, Season (freiwillig) ---------- */
  const g61Fertig = () => !!stand.g61 && (stand.g61.imTeam === true || stand.g61.gemeldet);
  const g61Knopf = (text, zweit, serie) => `<a class="fb-knopf fb-team-knopf${zweit ? " zweit" : ""}" href="${esc(stand.g61.link)}" target="_blank" rel="noopener" data-g61-beitritt="${esc(serie || "")}">${esc(text)} ↗</a>`;
  // Bestätigt, aber noch nicht im Team. Der Link hilft, wenn die Anfrage doch nicht angekommen ist.
  const g61Wartet = () => `<span class="fb-wartet">Wartet auf Freigabe</span> <a class="fb-link" href="${esc(stand.g61.link)}" target="_blank" rel="noopener">Garage 61 öffnen ↗</a>`;
  // Garage 61 geöffnet, aber noch nicht bestätigt: gemerkt, falls das Handy die Seite inzwischen neu lädt
  const G61_GEKLICKT = "dsrs-g61-geklickt";
  const g61Merken = (serie) => { try { if (serie === null) localStorage.removeItem(G61_GEKLICKT); else localStorage.setItem(G61_GEKLICKT, JSON.stringify({ zeit: Date.now(), serie })); } catch (e) { /* ohne Speicher bleibt das Fenster */ } };
  const g61Geklickt = () => { try { const g = JSON.parse(localStorage.getItem(G61_GEKLICKT) || "null"); return g && Date.now() - g.zeit < 7 * 864e5 ? g : null; } catch (e) { return null; } };
  const g61Gefragt = () => !VORSCHAU && !!stand.g61 && !g61Fertig() && !!g61Geklickt();

  // Fenster nach dem Klick auf „Team beitreten“: Garage 61 sagt uns nicht, ob eine Anfrage da ist, deshalb bestätigt sie der Fahrer.
  let g61Dialog = null;
  let g61Danach = ""; // Text, der nach dem Schließen auf der Seite steht
  function g61Fragen(serie) {
    if (!g61Dialog) {
      document.body.insertAdjacentHTML("beforeend", '<dialog class="fb-g61-dialog" aria-labelledby="fb-g61-titel"></dialog>');
      g61Dialog = document.body.lastElementChild;
      g61Dialog.addEventListener("click", (e) => {
        if (e.target.closest("[data-g61-ja]")) return g61Bestaetigen();
        if (e.target === g61Dialog || e.target.closest("[data-g61-spaeter]")) g61Dialog.close();
      });
      g61Dialog.addEventListener("close", () => { zeichne(); if (g61Danach) meldung(g61Danach, true); g61Danach = ""; });
    }
    g61Merken(serie);
    const name = ((stand.fahrer || {}).profil || {}).iracingName || "";
    g61Dialog.innerHTML = `<h3 id="fb-g61-titel">Anfrage in Garage 61 abgeschickt?</h3>
      <ol><li>Melde dich im neuen Tab in Garage 61 an.</li><li>Schick auf der Teamseite die Beitrittsanfrage ab.</li><li>Komm hierher zurück und bestätige.</li></ol>
      <p class="fb-klein">Erst nach deiner Bestätigung bekommt die Rennleitung Bescheid.${name ? ` Dein Name in Garage 61 muss zu deinem Profil passen: <b>${esc(name)}</b>` : ""}</p>
      <p class="fb-meldung" role="alert" hidden></p>
      <div class="fb-g61-knoepfe"><button type="button" class="fb-knopf" data-g61-ja="1">Ja, abgeschickt</button><a class="fb-knopf zweit" href="${esc(stand.g61.link)}" target="_blank" rel="noopener">Garage 61 nochmal öffnen ↗</a><button type="button" class="fb-link" data-g61-spaeter="1">Später</button></div>`;
    if (!g61Dialog.open) g61Dialog.showModal();
  }
  async function g61Bestaetigen() {
    if (beschaeftigt) return;
    beschaeftigt = true;
    const imFenster = g61Dialog && g61Dialog.open;
    const g = g61Geklickt() || {};
    const a = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aktion: "g61-team", bestaetigt: true, serie: g.serie || "" }) }).then((r) => r.json().catch(() => null)).catch(() => null);
    beschaeftigt = false;
    if (!a || !a.ok) {
      const text = (a && a.error) || "Das hat nicht geklappt. Bitte versuche es noch einmal.";
      if (!imFenster) return meldung(text);
      const p = g61Dialog.querySelector(".fb-meldung");
      p.textContent = text; p.hidden = false;
      return;
    }
    g61Merken(null);
    if (a.imTeam) stand.g61.imTeam = true; else stand.g61.gemeldet = true;
    const text = a.imTeam ? "Du bist schon im Garage-61-Team." : "Danke! Die Rennleitung weiß Bescheid und gibt dich in Garage 61 frei.";
    if (imFenster) { g61Danach = text; g61Dialog.close(); } else { zeichne(); meldung(text, true); }
  }

  // Garage 61 braucht nur, wer in einer Season mit Sichtung noch Strecken abgeben muss. Sonst ist der Beitritt freiwillig.
  const g61Noetig = () => !!stand.g61 && !g61Fertig() && (stand.sichtung || []).length > 0 && (stand.sichtungOffen || 0) > 0;
  const FREIWILLIG_WEG = "dsrs-freiwillig-weg";
  let freiwilligWeg = (() => { try { return localStorage.getItem(FREIWILLIG_WEG) === "1"; } catch (e) { return false; } })();

  // Vor der Registrierung: die ersten Schritte. Danach bleibt nur ein ruhiger Kasten mit Freiwilligem, der sich ausblenden lässt.
  // Was wirklich ansteht, steht immer darüber unter „Zu erledigen“.
  function erstePanel() {
    if (!stand.g61) return "";
    const registriert = profilFertig();
    if (registriert && (g61Fertig() || freiwilligWeg)) return "";
    const inSeason = stand.serien.some((s) => s.ich);
    const schritt = (klasse, zeichen, titel, text, knopf, frei) => `<li class="${klasse}"><i aria-hidden="true">${zeichen}</i><p><b>${esc(titel)}${frei ? ' <em class="fb-frei-marke">Freiwillig</em>' : ""}</b><span>${esc(text)}</span></p>${knopf ? `<div class="fb-aufgabe-aktion">${knopf}</div>` : ""}</li>`;
    const season = (zeichen, frei) => schritt("frei", zeichen, "Season oder Event wählen", "Jederzeit möglich. Deine Startnummer bleibt auch ohne Season reserviert.", '<button type="button" class="fb-knopf zweit" data-ansicht="rennen">Serien ansehen</button>', frei);
    if (!registriert) {
      return `<section class="fb-aufgaben fb-erste"><h3>Deine ersten Schritte</h3>
      <ol>
        ${schritt("", 1, "Als Fahrer registrieren", "iRacing-Name, iRacing-ID und deine Startnummer. Jede Nummer gibt es nur einmal.", '<button type="button" class="fb-knopf" data-profil="1">Jetzt registrieren</button>')}
        ${season(2, true)}
        ${schritt("frei", 3, "Garage-61-Team beitreten", "Nur für Seasons mit Sichtung nötig. Geht nach der Registrierung.", "", true)}
      </ol>
    </section>`;
    }
    const punkte = [
      inSeason ? "" : season("＋"),
      g61Noetig() ? "" : schritt("frei", "＋", "Garage-61-Team beitreten", `Nur für Seasons mit Sichtung nötig. Im Team erscheinen deine Zeiten auch in Rangliste und Wochenbericht der Community. Dein Name in Garage 61 muss zu deinem Profil passen: ${stand.fahrer.profil.iracingName}.`, g61Knopf("Team beitreten", true)),
    ].filter(Boolean);
    if (!punkte.length) return "";
    return `<section class="fb-aufgaben fb-erste fb-freiwillig"><h3>Freiwillig <button type="button" class="fb-abmelden" id="fb-freiwillig-weg">Ausblenden</button></h3><ol>${punkte.join("")}</ol></section>`;
  }

  function meldung(text, gut) {
    const el = $("fb-meldung");
    if (el) { el.textContent = text || ""; el.hidden = !text; el.classList.toggle("gut", !!gut); if (text) el.scrollIntoView({ block: "center" }); }
  }

  async function sende(daten) {
    if (VORSCHAU) { vorschauHinweis(); return false; }
    if (beschaeftigt) return;
    beschaeftigt = true;
    main.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    let fehler = "";
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(daten) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { stand = d; if (daten.aktion === "profil") profilOffen = false; }
      else fehler = d.error || "Das hat nicht geklappt. Bitte versuche es noch einmal.";
    } catch (e) {
      fehler = "Keine Verbindung. Bitte versuche es noch einmal.";
    }
    beschaeftigt = false;
    // Bei einem Fehler bleibt alles Eingetippte stehen.
    const felder = fehler && daten.aktion === "profil" ? ["p-name", "p-cust", "p-ir", "p-irf", "p-nr", "p-land", "p-team", "p-kanal"] : [];
    const eingaben = felder.map((id) => $(id).value);
    const haken = felder.length ? [$("p-bild").checked, $("p-uebersicht").checked] : [];
    zeichne();
    felder.forEach((id, i) => { $(id).value = eingaben[i]; });
    if (felder.length && $("p-grund")) { $("p-grund").value = daten.profil.nummerGrund || ""; $("p-grund").closest(".fb-grund").hidden = !nummerNeu(); }
    if (felder.length) { $("p-bild").checked = haken[0]; $("p-uebersicht").checked = haken[1]; }
    if (fehler) meldung(fehler);
    return !fehler;
  }

  // Klick auf „Team beitreten“: Garage 61 öffnet sich im neuen Tab, hier fragt ein Fenster, ob die Anfrage abgeschickt ist.
  main.addEventListener("click", (e) => {
    const g = e.target.closest("a[data-g61-beitritt]");
    if (g && !VORSCHAU && stand.g61) g61Fragen(g.dataset.g61Beitritt || (g61Geklickt() || {}).serie || "");
  });

  main.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || beschaeftigt) return;
    if (b.id === "fb-logout") { if (VORSCHAU) { location.href = "/fahrerbereich"; return; } return sende({ aktion: "logout" }).then(() => location.reload()); }
    if (b.id === "fb-freiwillig-weg") {
      freiwilligWeg = true;
      if (!VORSCHAU) { try { localStorage.setItem(FREIWILLIG_WEG, "1"); } catch (x) { /* ohne Speicher bis zum Neuladen */ } }
      zeichne();
      return meldung("Ausgeblendet. Dem Garage-61-Team kannst du weiter im Profil beitreten.", true);
    }
    if (b.dataset.kopieren) {
      const melden = (t) => { const alt = b.textContent; b.textContent = t; setTimeout(() => { b.textContent = alt; }, 1500); };
      navigator.clipboard.writeText(b.dataset.kopieren).then(() => melden("Kopiert"), () => melden("Nicht möglich"));
      return;
    }
    if (b.id === "fb-nummer-gelesen") return sende({ aktion: "nummer-gelesen" });
    if (b.dataset.teamBearbeiten) { teamBearbeiten = b.dataset.teamBearbeiten === "auf"; return zeichne(); }
    if (b.dataset.einladung === "weg") { einladungWeg(); return zeichne(); }
    if (b.dataset.einladung === "ja" && einladung) {
      const name = einladung.team.name;
      return sende({ aktion: "team-beitreten", code: einladung.code }).then((ok) => { if (ok) { einladungWeg(); ansicht = "team"; zeichne(); meldung(`Willkommen im Team ${name}!`, true); } });
    }
    if (b.dataset.communityBannerWeg === "neu") { communityEntwurfMerken(); communityBanner = ""; return zeichne(); }
    if (b.dataset.communityBannerWeg) {
      if (!window.confirm("Banner entfernen? Dann verwenden wir ein Livery-Bild.")) return;
      return sende({ aktion: "community-banner-weg", id: b.dataset.communityBannerWeg }).then((ok) => { if (ok) meldung("Banner entfernt.", true); });
    }
    if (b.dataset.communityErgebnisWeg) {
      if (!window.confirm("Ergebnis entfernen? Du kannst danach eine andere Datei hochladen.")) return;
      return sende({ aktion: "community-ergebnis-loeschen", id: b.dataset.communityErgebnisWeg }).then((ok) => { if (ok) meldung("Ergebnis entfernt.", true); });
    }
    if (b.dataset.communityTeilnahme) {
      const anfragen = b.dataset.communityTeilnahme === "anfragen";
      if (!anfragen && !window.confirm("Teilnahme-Anfrage zurückziehen?")) return;
      return sende({ aktion: anfragen ? "community-teilnahme-anfragen" : "community-teilnahme-zurueck", id: b.dataset.id }).then((ok) => { if (ok && anfragen) meldung("Deine Anfrage ist beim Veranstalter. Du bekommst eine Direktnachricht, sobald er entschieden hat.", true); });
    }
    if (b.dataset.communityAnfrage) {
      const ja = b.dataset.communityAnfrage === "ja";
      if (!ja && !window.confirm(`Anfrage von ${b.dataset.name} ablehnen?`)) return;
      return sende({ aktion: "community-teilnahme-entscheiden", id: b.dataset.id, fahrer: b.dataset.fahrer, ja }).then((ok) => { if (ok) meldung(ja ? `${b.dataset.name} ist angemeldet und bekommt eine Direktnachricht.` : `Anfrage von ${b.dataset.name} abgelehnt.`, true); });
    }
    if (b.dataset.communityRennen) { ansicht = "rennen"; filter = "alle"; auswahl = b.dataset.communityRennen; zeichne(); const h = main.querySelector(".fb-haupt"); if (h) h.scrollIntoView({ block: "start" }); return; }
    if (b.dataset.communityAenderungZurueck) {
      if (!window.confirm("Beantragte Änderung zurückziehen?")) return;
      return sende({ aktion: "community-aenderung-zurueck", id: b.dataset.communityAenderungZurueck });
    }
    if (b.dataset.communityAbsagen) {
      const grund = window.prompt(`„${b.dataset.titel}“ wirklich absagen? Alle Gemeldeten und offenen Anfragen bekommen eine Direktnachricht. Das lässt sich nicht rückgängig machen. Grund (freiwillig):`, "");
      if (grund === null) return;
      return sende({ aktion: "community-absagen", id: b.dataset.communityAbsagen, grund }).then((ok) => { if (ok) meldung("Dein Rennen ist abgesagt, alle Gemeldeten werden informiert.", true); });
    }
    if (b.dataset.communityZurueck) {
      if (!window.confirm("Antrag für dein Community-Rennen zurückziehen?")) return;
      return sende({ aktion: "community-zurueck", id: b.dataset.communityZurueck }).then((ok) => { if (ok) meldung("Dein Antrag ist zurückgezogen.", true); });
    }
    if (b.dataset.teamAktion) {
      const art = b.dataset.teamAktion;
      const t = stand.team;
      const fragen = {
        "team-verlassen": t ? `Team ${t.name} wirklich verlassen?` : "",
        "team-aufloesen": t ? `Team ${t.name} auflösen? Alle Mitglieder verlieren das Team, das lässt sich nicht rückgängig machen.` : "",
        "team-entfernen": `${b.dataset.name} aus dem Team entfernen?`,
        "team-chef": `${b.dataset.name} zum Teamchef machen? Du bist danach normales Mitglied.`,
        "team-link-neu": "Neuen Einladungslink erzeugen? Der alte Link funktioniert danach nicht mehr.",
        "team-anfrage-zurueck": "Anfrage zurückziehen?",
        "team-logo-weg": "Teamlogo entfernen?",
      };
      if (fragen[art] && !window.confirm(fragen[art])) return;
      const texte = { "team-anfragen": "Deine Anfrage ist beim Teamchef. Du bekommst eine Nachricht im Discord, sobald er entschieden hat.", "team-verlassen": "Du hast das Team verlassen.", "team-aufloesen": "Das Team ist aufgelöst.", "team-link-neu": "Neuer Einladungslink erzeugt." };
      return sende({ aktion: art, team: b.dataset.team, fahrer: b.dataset.fahrer, ja: b.dataset.ja === "1" }).then((ok) => { if (ok && texte[art]) meldung(texte[art], true); });
    }
    if (b.dataset.uebersicht) {
      const ja = b.dataset.uebersicht === "ja";
      return sende({ aktion: "uebersicht", ja }).then((ok) => { if (ok) meldung(ja ? "Du erscheinst jetzt in der Fahrerübersicht." : "Alles klar, du bleibst in der Übersicht unsichtbar, bis du dein erstes Rennen gefahren bist.", true); });
    }
    if (b.id === "p-abbrechen") { profilOffen = false; return zeichne(); }
    if (b.dataset.ansicht) { ansicht = b.dataset.ansicht; if (ansicht === "sichtung") return sichtungLaden(); return zeichne(); }
    if (b.dataset.sichtNeu) return sichtungLaden();
    if (b.dataset.sichtAbgeben) {
      if (!window.confirm(`Ergebnis für ${b.dataset.name} abgeben (${b.dataset.zeit})? Danach ist der Wert eingefroren, spätere Runden zählen dafür nicht mehr. Ändern kann es nur die Rennleitung.`)) return;
      return sende({ aktion: "sichtung-abgeben", serie: b.dataset.serie, strecke: b.dataset.sichtAbgeben }).then((ok) => { if (ok) { sichtungLaden().then(() => meldung(`Dein Ergebnis für ${b.dataset.name} ist abgegeben.`, true)); } });
    }
    if (b.dataset.g61Ja) return g61Bestaetigen();
    if (b.dataset.g61Nein) { g61Merken(null); return zeichne(); }
    if (b.dataset.starterOeffnen) {
      const liste = main.querySelector(".fb-starter-box");
      if (liste) { liste.open = true; liste.scrollIntoView({ block: "start" }); }
      return;
    }
    if (b.dataset.filter) { filter = b.dataset.filter; auswahl = null; return zeichne(); }
    if (b.dataset.gastSerie) {
      // Zur Season springen und das nächste Rennen zeigen, für das eine Gastanfrage geht
      const r = stand.rennen.find((x) => x.serie === b.dataset.gastSerie && x.gastNoetig && x.offen && !x.ohneGaeste);
      ansicht = "rennen"; filter = b.dataset.gastSerie; auswahl = r ? r.id : null; zeichne();
      const h = main.querySelector(".fb-haupt"); if (h) h.scrollIntoView({ block: "start" });
      return;
    }
    if (b.dataset.karteWahl !== undefined) { karteWahl = Number(b.dataset.karteWahl); return zeichne(); }
    if (b.dataset.waehle) { auswahl = b.dataset.waehle; zeichne(); return main.querySelector(".fb-haupt").scrollIntoView({ block: "start" }); }
    if (b.dataset.briefingOeffnen) { ansicht = "rennen"; filter = "alle"; auswahl = b.dataset.briefingOeffnen; zeichne(); return zumBriefing(); }
    if (b.dataset.briefingOk) {
      const r = stand.rennen.find((x) => x.id === b.dataset.briefingOk);
      sende({ aktion: "briefing-bestaetigen", rennen: r.id, fassung: r.briefingGeaendert || "" }).then((ok) => { if (ok) meldung("Danke, deine Bestätigung ist gespeichert.", true); });
      return;
    }
    if (b.dataset.rennenOeffnen) {
      const r = stand.rennen.find((x) => x.id === b.dataset.rennenOeffnen);
      ansicht = "rennen";
      filter = r && r.ich && filter === "meine" ? "meine" : "alle";
      auswahl = b.dataset.rennenOeffnen;
      if (b.dataset.starter) starterOffen = true;
      zeichne();
      const ziel = main.querySelector(b.dataset.starter ? ".fb-starter-box" : ".fb-haupt");
      if (ziel) ziel.scrollIntoView({ block: "start" });
      return;
    }
    // Profilkarte öffnen. „1“ kommt von älteren Knöpfen: Registrierung oder fehlende Nummer.
    if (b.dataset.profil) {
      const p = stand.fahrer.profil;
      const wahl = b.dataset.profil === "1" ? (!p ? "alle" : !p.nummer ? "nummer" : false) : b.dataset.profil;
      profilOffen = !p ? "alle" : wahl;
      ansicht = "profil";
      zeichne();
      const form = $("fb-profil");
      if (form) {
        form.scrollIntoView({ block: "center" });
        const erstes = form.querySelector(".fb-gruppe:not([hidden]) input, .fb-gruppe:not([hidden]) select");
        if (erstes) erstes.focus({ preventScroll: true });
      }
      return;
    }
    if (b.dataset.aktion === "anmelden") {
      const select = b.parentElement.querySelector("select");
      return sende({ aktion: "anmelden", rennen: b.dataset.rennen, fahrzeugklasse: select ? select.value : "" });
    }
    if (b.dataset.aktion === "gast-anfragen") {
      const select = b.parentElement.querySelector("select:not([data-modell])");
      const nachricht = window.prompt("Gastanfrage für dieses eine Rennen. Gäste fahren ohne Punkte, die Rennleitung gibt dich frei. Möchtest du ihr etwas dazu schreiben? (freiwillig)", "");
      if (nachricht === null) return;
      return sende({ aktion: "gast-anfragen", rennen: b.dataset.rennen, fahrzeugklasse: select ? select.value : "", nachricht }).then((ok) => { if (ok) meldung("Deine Gastanfrage ist bei der Rennleitung. Du bekommst eine Direktnachricht im Discord, sobald sie entschieden hat.", true); });
    }
    if (b.dataset.aktion === "gast-anfrage-zurueck") {
      if (window.confirm("Gastanfrage zurückziehen?")) sende({ aktion: "gast-anfrage-zurueck", rennen: b.dataset.rennen });
      return;
    }
    if (b.dataset.aktion === "abmelden") {
      const text = b.dataset.quelle === "serie" ? "Nur von diesem Rennen abmelden? In der Season bleibst du dabei, dein Platz geht an den Nächsten auf der Warteliste." : "Wirklich von diesem Rennen abmelden? Dein Platz geht an den Nächsten auf der Warteliste.";
      if (window.confirm(text)) sende({ aktion: "abmelden", rennen: b.dataset.rennen });
      return;
    }
    if (b.dataset.serieAktion === "serie-anmelden") {
      const select = b.parentElement.querySelector("select:not([data-modell])");
      const modell = b.parentElement.querySelector("select[data-modell]");
      if (modell && !modell.value) { modell.focus(); return window.alert("Bitte wähle zuerst dein Fahrzeug für diese Season. Ein späterer Wechsel ist nur nach den Regeln der Season möglich."); }
      if (modell && !window.confirm(`Mit dem ${modell.value} für die Season anmelden? Ein späterer Fahrzeugwechsel ist nur eingeschränkt möglich.`)) return;
      return sende({ aktion: "serie-anmelden", serie: b.dataset.serie, fahrzeugklasse: select ? select.value : "", modell: modell ? modell.value : "" });
    }
    if (b.dataset.serieAktion === "serie-anfragen") {
      const select = b.parentElement.querySelector("select:not([data-modell])");
      const modell = b.parentElement.querySelector("select[data-modell]");
      if (modell && !modell.value) { modell.focus(); return window.alert("Bitte wähle zuerst dein Fahrzeug für diese Season."); }
      const nachricht = window.prompt(`Beitrittsanfrage${modell ? ` mit dem ${modell.value}` : ""}. Möchtest du der Rennleitung etwas dazu schreiben? (freiwillig)`, "");
      if (nachricht === null) return;
      return sende({ aktion: "serie-anfragen", serie: b.dataset.serie, fahrzeugklasse: select ? select.value : "", modell: modell ? modell.value : "", nachricht });
    }
    if (b.dataset.serieAktion === "serie-anfrage-zurueck") {
      if (window.confirm("Beitrittsanfrage zurückziehen?")) sende({ aktion: "serie-anfrage-zurueck", serie: b.dataset.serie });
      return;
    }
    if (b.dataset.fahrzeugWechsel) {
      const modell = b.parentElement.querySelector("select[data-modell]");
      const f = (stand.fahrzeuge || {})[b.dataset.fahrzeugWechsel] || {};
      if (!modell || !modell.value || modell.value === (f.antrag || f.modell)) return;
      const frage = modell.value === f.modell ? "Antrag zurückziehen und beim bisherigen Fahrzeug bleiben?" : f.freiUebrig > 0 ? `Auf den ${modell.value} wechseln? Damit ist dein freier Wechsel verbraucht, er gilt ab dem nächsten Rennen.` : `Wechsel auf den ${modell.value} bei der Rennleitung beantragen?`;
      const feld = b.closest(".fb-fahrzeug").querySelector(".fb-grund textarea");
      const mitGrund = feld && modell.value !== f.modell;
      const grund = mitGrund ? grundLesen(feld) : "";
      if (grund === null) return;
      // Mit Begründung ist der Antrag schon bewusst ausgefüllt, eine Rückfrage braucht es nur ohne.
      if (!mitGrund && !window.confirm(frage)) return;
      const auto = modell.value, id = modell.dataset.modell;
      return sende({ aktion: "fahrzeug-wechseln", serie: b.dataset.fahrzeugWechsel, modell: auto, grund }).then((ok) => {
        if (!mitGrund) return;
        if (ok) return meldung(`Dein Wechsel auf den ${auto} ist beantragt. Du bekommst eine Direktnachricht, sobald die Rennleitung entschieden hat.`, true);
        // Nach einem Fehler Auswahl und Begründung wiederherstellen
        const s2 = main.querySelector(`.fb-fahrzeug select[data-modell="${CSS.escape(id)}"]`), g2 = $(`fg-${id}`);
        if (s2 && g2) { s2.value = auto; g2.value = grund; g2.closest(".fb-grund").hidden = false; }
      });
    }
    if (b.dataset.serieAktion === "serie-abmelden" && window.confirm(window.LigaKarte.verlassenFrage(b.dataset.name, b.dataset.typ))) {
      sende({ aktion: "serie-abmelden", serie: b.dataset.serie });
    }
  });

  // Suche und Klassenfilter in der Starterliste, ohne die Seite neu aufzubauen
  function starterFiltern() {
    const box = main.querySelector(".fb-starter-box");
    if (!box) return;
    const feld = box.querySelector("#fb-suche");
    const q = feld ? feld.value.trim().toLowerCase() : "";
    const knopf = box.querySelector('[data-starter-klasse][aria-pressed="true"]');
    const klasse = knopf ? knopf.dataset.starterKlasse : "";
    const alle = [...box.querySelectorAll(".fb-namen-spalten li")];
    alle.forEach((li) => li.classList.toggle("aus", (!!q && !li.querySelector("span").textContent.toLowerCase().includes(q)) || (!!klasse && li.dataset.fz !== klasse)));
    box.querySelector(".fb-starter-leer").hidden = !alle.length || alle.some((li) => !li.classList.contains("aus"));
  }
  main.addEventListener("input", (e) => { if (e.target.id === "fb-suche") starterFiltern(); });
  main.addEventListener("click", (e) => {
    const b = e.target.closest("[data-starter-klasse]");
    if (!b) return;
    b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    starterFiltern();
  });

  // Im Report-Formular gehören die Fahrer zum gewählten Rennen.
  main.addEventListener("change", (e) => {
    if (e.target.dataset.communityErgebnis && e.target.files[0]) {
      const id = e.target.dataset.communityErgebnis;
      e.target.files[0].text()
        .then((t) => JSON.parse(t))
        .then((datei) => sende({ aktion: "community-ergebnis", id, datei }), () => { meldung("Diese Datei ist kein gültiges JSON. Bitte lade die Ergebnisdatei aus iRacing hoch."); return false; })
        .then((ok) => { if (ok) meldung("Ergebnis gespeichert. Es steht jetzt auf der Ligaseite.", true); });
      return;
    }
    if (e.target.dataset.communityBanner && e.target.files[0]) {
      const ziel = e.target.dataset.communityBanner;
      const fehler = () => meldung("Dieses Bild konnte nicht gelesen werden. Bitte wähle ein anderes aus.");
      if (ziel === "neu") {
        communityEntwurfMerken();
        bannerVorbereiten(e.target.files[0]).then((daten) => { communityBanner = daten; zeichne(); }, fehler);
        return;
      }
      bannerVorbereiten(e.target.files[0])
        .then((daten) => sende({ aktion: "community-banner", id: ziel, daten }))
        .then((ok) => { if (ok) meldung("Banner gespeichert.", true); }, fehler);
      return;
    }
    if (e.target.dataset.teamLogo && e.target.files[0]) {
      const datei = e.target.files[0];
      logoVorbereiten(datei)
        .then((daten) => sende({ aktion: "team-logo", daten }))
        .then((ok) => { if (ok) meldung("Teamlogo gespeichert.", true); })
        .catch(() => meldung("Dieses Bild konnte nicht gelesen werden. Bitte wähle ein anderes aus."));
      return;
    }
    if (e.target.dataset.haken) {
      const id = e.target.dataset.rennen;
      hakenSetzen(id, { ...hakenLesen(id), [e.target.dataset.haken]: e.target.checked });
      return;
    }
    if (e.target.id !== "r-rennen") return;
    reportEntwurf = { ...reportEntwurf, rennen: e.target.value, gegen: "" };
    $("r-gegen").innerHTML = gegnerOptionen(stand.reports.meldbar.find((r) => r.id === e.target.value), "");
  });

  main.addEventListener("submit", async (e) => {
    if (e.target.id === "fb-report") {
      e.preventDefault();
      reportEntwurf = Object.fromEntries(new FormData(e.target).entries());
      if (await sende({ aktion: "report-melden", ...reportEntwurf })) { reportEntwurf = {}; zeichne(); meldung("Dein Report ist eingegangen.", true); }
      return;
    }
    if (e.target.classList.contains("fb-einspruch")) {
      e.preventDefault();
      if (await sende({ aktion: "report-einspruch", id: e.target.dataset.id, text: e.target.elements.text.value })) meldung("Dein Einspruch ist eingegangen.", true);
      return;
    }
    if (e.target.dataset.communityBearbeiten || e.target.dataset.communityAenderung) {
      e.preventDefault();
      const bearbeiten = !!e.target.dataset.communityBearbeiten;
      const werte = Object.fromEntries(new FormData(e.target).entries());
      const id = e.target.dataset.communityBearbeiten || e.target.dataset.communityAenderung;
      // Bei einem Fehler wird neu gezeichnet: Eingaben und offenes Formular wiederherstellen
      const ok = await sende({ aktion: bearbeiten ? "community-bearbeiten" : "community-aenderung", id, ...werte, dauer: werte.dauer === undefined ? undefined : Number(werte.dauer) });
      if (ok) return meldung(bearbeiten ? "Gespeichert." : "Deine Änderung ist bei der Rennleitung. Du bekommst eine Direktnachricht, sobald sie entschieden hat.", true);
      const form = main.querySelector(`form[data-community-${bearbeiten ? "bearbeiten" : "aenderung"}="${id}"]`);
      if (form) { form.closest("details").open = true; Object.entries(werte).forEach(([k, v]) => { if (form.elements[k]) form.elements[k].value = v; }); }
      return;
    }
    if (e.target.id === "fb-community") {
      e.preventDefault();
      // Der Entwurf bleibt bei einem Fehler stehen, weil die Seite nach dem Senden neu gezeichnet wird.
      communityEntwurfMerken();
      if (await sende({ aktion: "community-beantragen", ...communityEntwurf, dauer: Number(communityEntwurf.dauer), banner: communityBanner })) { communityEntwurf = {}; communityBanner = ""; zeichne(); meldung("Dein Antrag ist bei der Rennleitung. Du bekommst die Entscheidung per Direktnachricht im Discord.", true); }
      return;
    }
    if (e.target.id === "fb-team-form") {
      e.preventDefault();
      const neu = !stand.team;
      if (await sende({ aktion: neu ? "team-gruenden" : "team-bearbeiten", ...teamEingaben() })) { teamBearbeiten = false; zeichne(); meldung(neu ? "Dein Team ist gegründet. Teile jetzt den Einladungslink mit deinen Teamkollegen." : "Team gespeichert.", true); }
      return;
    }
    if (e.target.id !== "fb-profil") return;
    e.preventDefault();
    const neu = !stand.fahrer.profil;
    const alteNummer = (stand.fahrer.profil || {}).nummer;
    const nummerVorher = stand.fahrer.nummerWunsch;
    const nummerGrund = $("p-grund") && nummerNeu() ? grundLesen($("p-grund")) : "";
    if (nummerGrund === null) return;
    sende({ aktion: "profil", profil: { nummerGrund, iracingName: $("p-name").value, custId: $("p-cust").value, irating: $("p-ir").value, iratingFormula: $("p-irf").value, nummer: $("p-nr").value, land: $("p-land").value, team: $("p-team").value, kanal: $("p-kanal").value, zeigeBild: $("p-bild").checked, uebersicht: $("p-uebersicht").checked } })
      .then((ok) => {
        if (!ok) return;
        const f = stand.fahrer;
        if (neu) return meldung(`Willkommen in der Liga! Deine Startnummer #${(f.profil || {}).nummer} ist für dich reserviert.`, true);
        if (f.nummerWunsch && f.nummerWunsch !== nummerVorher) return meldung(`Deine neue Startnummer #${f.nummerWunsch} wartet auf die Bestätigung der Rennleitung. Bis dahin fährst du mit #${alteNummer}.`, true);
        meldung("Profil gespeichert.", true);
      });
  });

  // Countdown zum gewählten Rennen
  function uhrwerk() {
    main.querySelectorAll(".fb-countdown").forEach((el) => {
      const ms = new Date(el.dataset.start) - Date.now();
      if (ms <= 0) { el.innerHTML = '<span class="fb-live">Session läuft</span>'; return; }
      const teile = [[Math.floor(ms / 864e5), "Tage"], [Math.floor(ms / 36e5) % 24, "Std"], [Math.floor(ms / 6e4) % 60, "Min"]];
      el.innerHTML = teile.map(([v, l]) => `<span><b>${String(v).padStart(2, "0")}</b><small>${l}</small></span>`).join("");
    });
  }
  setInterval(uhrwerk, 30000);

  // Einladungslink (?team=<code>): Der Code überlebt den Discord-Login im Sitzungsspeicher.
  const einladungsCode = (() => {
    const ausLink = new URLSearchParams(location.search).get("team");
    try {
      if (ausLink) sessionStorage.setItem("dsrs-team-einladung", ausLink);
      return ausLink || sessionStorage.getItem("dsrs-team-einladung");
    } catch (e) { return ausLink; }
  })();
  async function einladungLaden() {
    if (!einladungsCode || !/^[0-9a-f]{16}$/.test(einladungsCode)) return;
    const d = await fetch(`${API}&nur=einladung&code=${encodeURIComponent(einladungsCode)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!d || !d.angemeldet) return;
    einladung = { code: einladungsCode, team: d.team };
    zeichne();
  }

  // Springt zum Briefing des gezeigten Rennens und klappt es auf
  function zumBriefing() {
    const ziel = $("fb-briefing");
    if (!ziel) return;
    if (ziel.tagName === "DETAILS") ziel.open = true;
    const hin = () => { const z = $("fb-briefing"); if (z) scrollBy({ top: z.getBoundingClientRect().top - document.querySelector(".bar").offsetHeight - 16, behavior: "instant" }); };
    hin();
    // Beim Laden verschieben Schriften und Bilder die Seite noch: kurz nachführen, bis der Fahrer selbst etwas tut.
    if (!window.ResizeObserver) return;
    const wache = new ResizeObserver(hin);
    const ende = () => { wache.disconnect(); ["wheel", "touchstart", "pointerdown", "keydown"].forEach((e) => removeEventListener(e, ende)); };
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach((e) => addEventListener(e, ende, { passive: true }));
    wache.observe(document.body);
    setTimeout(ende, 2500);
  }

  // Direktlink auf ein Rennen (?rennen=<id>), etwa von der Ligaseite, oder auf sein Briefing (?briefing=<id>) aus der Discord-Erinnerung. Überlebt den Discord-Login wie der Einladungslink.
  let briefingLink = false;
  const rennenAusLink = (() => {
    const p = new URLSearchParams(location.search);
    const ausLink = p.get("briefing") || p.get("rennen");
    briefingLink = p.has("briefing");
    try {
      if (ausLink) { sessionStorage.setItem("dsrs-rennen", ausLink); sessionStorage.setItem("dsrs-briefing", briefingLink ? "1" : ""); }
      else briefingLink = sessionStorage.getItem("dsrs-briefing") === "1";
      return ausLink || sessionStorage.getItem("dsrs-rennen");
    } catch (e) { return ausLink; }
  })();
  function rennenOeffnen() {
    if (!rennenAusLink || !stand.angemeldet) return;
    try { sessionStorage.removeItem("dsrs-rennen"); sessionStorage.removeItem("dsrs-briefing"); } catch (e) { /* ohne Speicher egal */ }
    const u = new URL(location.href); u.searchParams.delete("rennen"); u.searchParams.delete("briefing"); history.replaceState(null, "", u);
    if (!stand.rennen.some((r) => r.id === rennenAusLink)) return;
    ansicht = "rennen"; filter = "alle"; auswahl = rennenAusLink;
    return briefingLink;
  }

  // Vorschau: Beispieldaten laden und alle Termine um die Tage seit der Aufnahme verschieben, damit „nächstes Rennen“ immer stimmt.
  function vorschauLaden() {
    return fetch("assets/fahrerbereich-vorschau.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((j) => {
      const tage = Math.round((Date.now() - Date.parse(j._bezug)) / 864e5);
      const schieben = (w) => {
        if (Array.isArray(w)) return w.map(schieben);
        if (w && typeof w === "object") return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, schieben(v)]));
        if (typeof w === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(w)) return new Date(Date.parse(w) + tage * 864e5).toISOString();
        if (typeof w === "string" && /^\d{4}-\d{2}-\d{2}$/.test(w)) return new Date(Date.parse(`${w}T12:00:00Z`) + tage * 864e5).toISOString().slice(0, 10);
        return w;
      };
      return schieben(j.stand);
    });
  }
  // Kurzer Hinweis unten am Rand, ohne die Seite zu verschieben
  let hinweisUhr = 0;
  function vorschauHinweis() {
    let t = document.querySelector(".fb-vorschau-hinweis");
    if (!t) { t = document.createElement("div"); t.className = "fb-vorschau-hinweis"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.innerHTML = `${esc(VORSCHAU_TEXT)} <a href="/api/discord-login?ziel=liga">Jetzt anmelden →</a>`;
    t.classList.add("an");
    clearTimeout(hinweisUhr);
    hinweisUhr = setTimeout(() => t.classList.remove("an"), 4500);
  }
  function vorschauRahmen() {
    const balken = document.createElement("div");
    balken.className = "fb-vorschau";
    balken.innerHTML = '<span><b>Vorschau</b> So sieht dein Fahrerbereich aus, mit Beispieldaten. Hier wird nichts gespeichert.</span><a class="fb-knopf" href="/api/discord-login?ziel=liga">Mit Discord anmelden</a>';
    main.parentNode.insertBefore(balken, main);
    // Rückfragen wie „Wirklich abmelden?“ führen zu nichts: gleich den Hinweis zeigen.
    window.confirm = () => { vorschauHinweis(); return false; };
    window.prompt = () => { vorschauHinweis(); return null; };
    // Links auf Beispiel-Seasons, -Fahrer und -Teams gibt es live nicht: statt ins Leere zu führen, kurz erklären.
    main.addEventListener("click", (e) => {
      const a = e.target.closest("a[href]");
      if (!a) return;
      const h = a.getAttribute("href");
      if (/^\/(liga|fahrer|teams|fahrerbereich)\b.*[?&](serie|id|rennen|team)=/.test(h) || a.matches("[data-g61-beitritt]")) { e.preventDefault(); e.stopPropagation(); vorschauHinweis(); }
    }, true);
  }

  if (VORSCHAU) vorschauRahmen();
  (VORSCHAU ? vorschauLaden() : fetch(API, { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(); return r.json(); }))
    .then((d) => { stand = d; const briefing = rennenOeffnen(); zeichne(); if (briefing) zumBriefing(); if (d.angemeldet && !VORSCHAU) einladungLaden(); })
    .catch(() => { main.innerHTML = abschnitt("Fahrerbereich", "Darkline Simracing Series", '<p class="fb-leer">Der Fahrerbereich ist gerade nicht erreichbar. Bitte versuche es gleich noch einmal.</p>'); });
})();
