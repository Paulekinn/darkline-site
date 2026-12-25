/* Rennleitung der Darkline Liga: Serien, Rennen, Fahrer, Ergebnisse und Strafen. Eigener Bereich mit eigenem Login. */
(function () {
  "use strict";
  const API = "api/liga?r=admin";
  const app = document.getElementById("app");
  // Stand beim Öffnen eines Formulars. Der Server lehnt das Speichern ab, wenn jemand anderes inzwischen geändert hat.
  const kopie = (o) => (o ? JSON.parse(JSON.stringify(o)) : null);
  const esc = (s) =>String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const zahl = (n) => (n === null || n === undefined ? "–" : Number(n).toLocaleString("de-DE"));
  const zeit = (iso) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const datumKurz = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ""); return m ? `${m[3]}.${m[2]}.${m[1]}` : ""; };
  const FEHLER = {
    abgebrochen: "Die Anmeldung wurde abgebrochen.",
    ungueltig: "Die Anmeldung ist abgelaufen. Bitte versuche es noch einmal.",
    konfiguration: "Der Zugang ist noch nicht eingerichtet: In Vercel fehlt LIGA_ADMIN_ROLE_IDS.",
    discord: "Discord hat nicht geantwortet. Bitte versuche es noch einmal.",
    "kein-mitglied": "Du bist nicht auf dem Discord-Server.",
    "keine-rolle": "Dein Discord-Konto hat keine Rolle für die Rennleitung.",
    technik: "Technischer Fehler. Bitte versuche es gleich noch einmal.",
  };
  // Links stehen nur die Bereiche, ihre Seiten als Reiter über dem Inhalt. Neue Seiten kommen in einen Bereich, nicht als eigener Punkt nach links.
  // [Bereich, Symbol, Seiten]. Stewards sehen nur, was STEWARD_TABS erlaubt.
  const NAV = [
    ["Cockpit", "cockpit", [["cockpit", "Cockpit"]]],
    ["Entscheiden", "katalog", [["reports", "Reports"], ["vorfaelle", "Vorfälle"]]],
    ["Renntag", "rennen", [["rennen", "Rennen"], ["briefing", "Briefing"], ["ergebnisse", "Ergebnisse"]]],
    ["Liga", "ergebnisse", [["serien", "Seasons &amp; Events"], ["strecken", "Strecken"], ["sichtung", "Sichtung"], ["partner", "Partner"]]],
    ["Fahrer", "fahrer", [["fahrer", "Fahrer"], ["teams", "Teams"], ["strafkonto", "Strafpunkte"]]],
    ["Regeln", "reglement", [["reglement", "Reglement"], ["katalog", "Strafenkatalog"], ["flaggen", "Flaggen"]]],
    ["Protokoll", "protokoll", [["protokoll", "Protokoll"]]],
  ];
  // Strichsymbole im Menü, 24er-Raster, Farbe kommt von der Schrift
  const NAV_BILD = {
    cockpit: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/>',
    reports: '<path d="M12 4 3 20h18z"/><path d="M12 10v5M12 17.5v.1"/>',
    vorfaelle: '<path d="M5 21V4M5 5c4-2 7 2 14 0v9c-7 2-10-2-14 0"/>',
    briefing: '<path d="M6 4h12v16H6z"/><path d="M9 9h6M9 13h6M9 17h3"/>',
    ergebnisse: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H4a4 4 0 0 0 4 4M16 6h4a4 4 0 0 1-4 4M12 13v4M8 20h8"/>',
    strafkonto: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    serien: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    rennen: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
    strecken: '<path d="M7 19a3 3 0 0 1-3-3V9a4 4 0 0 1 8 0v5a4 4 0 0 0 8 0V6"/>',
    sichtung: '<circle cx="12" cy="13" r="7"/><path d="M12 13V9M10 3h4"/>',
    partner: '<path d="m12 4 2.4 5 5.6.8-4 3.9.9 5.5L12 16.6l-4.9 2.6.9-5.5-4-3.9 5.6-.8z"/>',
    fahrer: '<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>',
    teams: '<circle cx="9" cy="9" r="3.5"/><path d="M3 20a6 6 0 0 1 12 0M16 6a3.5 3.5 0 0 1 0 6.6M18 15a6 6 0 0 1 3 5"/>',
    reglement: '<path d="M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14"/>',
    katalog: '<path d="M12 4v16M6 20h12M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z"/>',
    flaggen: '<path d="M5 21V4M5 5h13l-3 4 3 4H5"/>',
    protokoll: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  };
  const navBild = (id) => `<svg class="a-nav-bild" viewBox="0 0 24 24" aria-hidden="true">${NAV_BILD[id] || ""}</svg>`;
  const STEWARD_TABS = new Set(["cockpit", "reports", "vorfaelle", "briefing", "ergebnisse", "strafkonto", "fahrer", "reglement", "katalog", "flaggen"]);
  const istSteward = () => !!d && d.rolle === "steward";
  const tabErlaubt = (id) => !istSteward() || STEWARD_TABS.has(id);
  const URTEILE = [["kein-vergehen", "Kein Vergehen"], ["verwarnung", "Verwarnung"], ["strafpunkte", "Strafpunkte"], ["zeitstrafe", "Zeitstrafe"], ["dsq", "Disqualifikation"]];
  const NEUE_SERIE = { name: "", typ: "liga", saison: "", status: "geplant", anmeldungOffen: true, farbe: "rot", beschreibung: "", uebertragung: "", kategorie: "Sports_Car", fahrzeugklassen: [], rennenGesamt: 8, gewerteteRennen: 7, anmeldeschlussMinuten: 60,
    klassen: [{ name: "Pro", min: 2500, max: null }, { name: "Pro-Am", min: 1500, max: 2499 }, { name: "Am", min: 0, max: 1499 }],
    // Vorgaben nach Reglement 1.3.1, Kapitel 4: PRO und AM bis Platz 20, eigene Punkte in der Gesamtwertung, Wertung ab 60 % der Runden, Punkte ab 5 Meldungen
    nachReglement: true, punkte: [30, 27, 24, 22, 20, 18, 16, 14, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], punkteGesamt: Array.from({ length: 20 }, (_, i) => 20 - i),
    punkteDanach: 0, bonusPole: 1, bonusSchnellsteRunde: 1, mindestRundenProzent: 60, mindestStarter: 5, punkteVerkuerztProzent: 50, strafpunkteGrenze: 12 };
  const NEUES_RENNEN = { titel: "", serie: "", status: "geplant", datum: "", startzeit: "20:00", strecke: "", fahrzeuge: "", plaetze: 40, training: "", qualifying: "", renndauer: "", wetter: "", server: "", passwort: "", briefing: "", uebertragung: "", broadcaster: "", ohneUebertragung: false };

  let d = null;
  let tab = /^#[a-z]+$/.test(location.hash) ? location.hash.slice(1) : "cockpit"; // Reiter aus der Adresse, geprüft in zeichne()
  let serieId = "";
  let form = null;        // { art: "serie"|"rennen"|"strecke", id, werte, vorher }
  let konflikt = false;   // Letztes Speichern scheiterte, weil jemand anderes inzwischen geändert hatte
  let fahrzeugListe = null; // Fahrzeugnamen aus Garage 61, geladen, sobald im Season-Formular die Fahrzeuge offen sind
  let g61Test = null;       // Ergebnis des Garage-61-Zugriffstests (Protokoll-Reiter)
  // Fahrzeugklassen zum Schnell-Hinzufügen. Garage 61 liefert keine Klasse mit, erkannt wird am iRacing-Namen.
  // Cup-Autos (etwa Porsche 911 GT3 Cup) sind keine GT3-Klasse und fallen heraus. Ergebnis immer kurz prüfen.
  // Schnellwahl „Ganze Klasse“: Sports Car und Formula. Die Muster prüfen die Fahrzeugnamen aus Garage 61.
  // Ältere Versionen (Legacy), gleiche Liste wie api/_lib/fahrzeugklassen.js: nie automatisch, von Hand möglich
  const VERALTET = ["audi r8 lms gt3", "bmw z4 gt3", "ferrari 488 gt3", "ferrari 488 gt3 evo 2020", "lamborghini huracán gt3 evo", "lamborghini huracan gt3 evo", "ford gt gt3", "mclaren mp4-12c gt3", "mercedes-amg gt3", "porsche 911 gt3 r", "bmw m4 f82 gt4 - 2018"];
  // iRacing lässt in einem Hosted-Rennen höchstens so viele verschiedene Fahrzeuge zu, gleicher Wert wie api/_lib/fahrzeugklassen.js
  const MAX_JE_RENNEN = 17;
  const veraltet = (n) => /legacy/i.test(n) || VERALTET.includes(String(n).trim().toLowerCase());
  const FAHRZEUGKLASSEN = [
    ["GT3", (n) => /\bGT3\b/i.test(n) && !/\bCup\b/i.test(n)],
    ["GT4", (n) => /\bGT4\b/i.test(n)],
    // GTP: heutige Hypercars (LMDh und LMH). Der Nissan GTP ZX-T ist ein IMSA-Klassiker und gehört nicht dazu.
    ["GTP", (n) => /\bGTP\b|Hybrid V8|\b963\b|\b499P\b|ARX-06|V-Series\.R|Valkyrie/i.test(n) && !/ZX-?T/i.test(n)],
    ["LMP2", (n) => /\bLMP2\b|\bP217\b/i.test(n)],
    ["LMP3", (n) => /\bLMP3\b|\bP320\b/i.test(n)],
    ["TCR", (n) => /\bTCR\b/i.test(n)],
    ["F4", (n) => /\bF4\b/i.test(n)],
    ["Formula Renault 2.0", (n) => /Formula Renault 2\.0|\bFR ?2\.0\b/i.test(n)],
    ["Formula Ford / FF1600", (n) => /\bFF1600\b|Formula Ford/i.test(n)],
    ["Formula Vee", (n) => /Formula Vee/i.test(n)],
    ["Super Formula Lights", (n) => /Super Formula Lights|\bSF ?Lights\b|\bSF23 Lights\b/i.test(n)],
    ["Super Formula", (n) => /Super Formula|\bSF ?23\b|\bSF ?19\b/i.test(n) && !/Lights/i.test(n)],
    ["F3", (n) => /\bF3\b|Formula 3|Dallara F3|FIA F3/i.test(n)],
    ["IndyCar (IR-18)", (n) => /\bIR-?18\b|IndyCar/i.test(n)],
    ["Formel 1", (n) => /\bW1[2-4]\b|\bFW31\b|\bMP4-30\b|\bF1\b|Formula 1/i.test(n)],
  ];
  let notizEntwurf = null; // { id, text, konflikt } solange Notizen nicht gespeichert sind
  let meldung = null;     // { text, fehler }
  let datei = null;       // eingelesene Ergebnisdatei
  let vorschau = null;
  let beschaeftigt = false;
  let reportId = null;
  let nurMeine = false;   // Reports: nur die, die ich übernommen habe
  let planer = null;      // Saisonplaner, solange er offen ist
  let rennenFilter = "alle";
  let serienReiter = "liga"; // "liga", "event", "archiv" oder "bild"
  let fahrerFilter = "alle";
  let streckenFilter = "alle";
  let streckenSuche = "";
  let streckenAlle = false;
  let akte = null;        // geöffnete Fahrer-Akte: { name, daten }
  let neuSeit = null;     // Zeitpunkt, bis zu dem Reports beim Öffnen des Bereichs schon bekannt waren
  let zugelassen = [];    // iRacing-IDs nicht gemeldeter Fahrer, die als Gast gewertet werden sollen
  let sichtung = null;    // Stand der Sichtung aus Garage 61: { serie, laedt, daten }, erst beim Öffnen des Menüpunkts geladen
  let sichtungForm = null; // Einrichtung der Sichtung, solange sie offen ist: { serie, werte, vorher }
  let communityOffen = null; // Community-Antrag, dessen Freigabe-Auswahl gerade aufgeklappt ist
  let ergebnisOffen = null; // eingelesenes Ergebnis, das gerade aufgeklappt angezeigt wird
  let cockpitFilter = "alle"; // Filter im Cockpit-Eingang „Zu entscheiden“: alle, reports, anfragen, community

  async function dateiEinlesen(file) {
    setzeMeldung("");
    try {
      datei = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
    } catch (err) {
      setzeMeldung("Das ist keine gültige JSON-Datei.", true);
      return zeichne();
    }
    zugelassen = [];
    return vorschauRechnen();
  }

  // Offene „…“-Menüs schließen, sobald daneben oder auf einen Menüpunkt geklickt wird.
  document.addEventListener("click", (e) => {
    document.querySelectorAll("details.a-menue[open]").forEach((m) => { if (!m.contains(e.target) || e.target.closest(".a-menue-liste button")) m.open = false; });
  });

  // Ergebnisdatei per Ziehen und Ablegen
  ["dragenter", "dragover"].forEach((art) => document.addEventListener(art, (e) => {
    const ab = e.target.closest && e.target.closest("#a-ablage");
    if (!ab) return;
    e.preventDefault();
    ab.classList.add("ziel");
  }));
  document.addEventListener("dragleave", (e) => { const ab = e.target.closest && e.target.closest("#a-ablage"); if (ab && !ab.contains(e.relatedTarget)) ab.classList.remove("ziel"); });
  document.addEventListener("drop", (e) => {
    const ab = e.target.closest && e.target.closest("#a-ablage");
    if (!ab) return;
    e.preventDefault();
    ab.classList.remove("ziel");
    const file = e.dataTransfer && e.dataTransfer.files[0];
    if (file) dateiEinlesen(file);
  });

  async function vorschauRechnen() {
    const a = await sende({ aktion: "ergebnis-vorschau", serie: serieId, datei, zugelassen });
    vorschau = a;
    if (!a) { datei = null; zugelassen = []; }
    zeichne();
  }

  const setzeMeldung = (text, fehler) => { meldung = text ? { text, fehler: !!fehler } : null; };

  async function lade() {
    const r = await fetch(API + (serieId ? `&serie=${encodeURIComponent(serieId)}` : ""), { cache: "no-store" });
    if (!r.ok) throw new Error();
    d = await r.json();
    if (d.angemeldet && (!serieId || !d.serien.some((s) => s.id === serieId)) && d.serien.length) {
      const jetzt = new Date().toISOString().slice(0, 10);
      const juengstes = [...(d.rennen || [])].filter((r) => r.status !== "abgesagt" && r.datum && String(r.datum) <= jetzt && d.serien.some((s) => s.id === r.serie)).sort((a, b) => `${b.datum} ${b.startzeit || ""}`.localeCompare(`${a.datum} ${a.startzeit || ""}`))[0];
      serieId = juengstes ? juengstes.serie : d.serien[0].id;
      return lade();
    }
  }

  async function sende(daten, erfolg) {
    if (beschaeftigt) return null;
    beschaeftigt = true;
    let antwort = null;
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(daten) });
      const j = await r.json().catch(() => ({}));
      konflikt = !r.ok && !!j.konflikt;
      if (r.ok) { antwort = j; setzeMeldung(erfolg && j.hinweis ? `${erfolg} ${j.hinweis}` : erfolg, !!(erfolg && j.hinweis)); }
      else setzeMeldung(j.error || "Das hat nicht geklappt.", true);
    } catch (e) {
      setzeMeldung("Keine Verbindung. Bitte versuche es noch einmal.", true);
    }
    beschaeftigt = false;
    return antwort;
  }

  async function aktion(daten, erfolg) {
    const a = await sende(daten, erfolg);
    if (a) { form = null; notizEntwurf = null; await lade().catch(() => {}); }
    else if (konflikt) {
      // Jemand anderes war schneller: neuen Stand holen, Eingaben behalten. Das nächste Speichern gilt dann bewusst gegen diesen Stand.
      await lade().catch(() => {});
      if (form && form.id) form.vorher = kopie(form.art === "serie" ? serieVon(form.id) : (form.art === "rennen" ? d.rennen : d.strecken).find((x) => x.id === form.id));
      if (notizEntwurf) notizEntwurf.konflikt = true;
    }
    zeichne();
    return a;
  }

  /* ---------- Bausteine ---------- */
  const feld = (titel, html, breit) => `<div class="a-feld${breit ? " breit" : ""}"><label>${esc(titel)}</label>${html}</div>`;
  const eingabe = (name, wert, attr) => `<input name="${name}" value="${esc(wert)}" ${attr || ""}>`;
  const auswahl = (name, wert, optionen) => `<select name="${name}">${optionen.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(wert) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  const serienName = (id) => { const s = d.serien.find((x) => x.id === id); return s ? s.name : id; };
  const serienAuswahl = () => (d.serien.length ? `<select id="a-serie" class="a-auswahl" aria-label="Serie wählen">${d.serien.map((s) => `<option value="${esc(s.id)}"${s.id === serieId ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select>` : "");
  const statusChip = (s) => (s === "laeuft" ? '<span class="a-chip gruen">Läuft</span>' : s === "beendet" ? '<span class="a-chip">Beendet</span>' : s === "abgesagt" ? '<span class="a-chip rot">Abgesagt</span>' : s === "geplant" ? '<span class="a-chip gruen">Geplant</span>' : '<span class="a-chip gelb">Anmeldung</span>');
  // Klassenfarbe: frei wählbar aus der Palette, „Automatisch“ färbt nach Position (oben rot, Mitte gelb, unten grün)
  const farbAuswahl = (wert) => {
    const hex = window.LigaKarte.klassenFarbwert(wert);
    return `<span class="a-klasse-farbe"><i class="a-farbfeld" style="${hex ? `background:${hex}` : ""}" aria-hidden="true"></i><select name="k_farbe" aria-label="Klassenfarbe"><option value="">Automatisch</option>${window.LigaKarte.KLASSEN_FARBEN.map(([n, t]) => `<option value="${n}"${n === wert ? " selected" : ""}>${t}</option>`).join("")}</select></span>`;
  };
  // Auswahl als Karten statt Aufklappliste: echte Radioknöpfe, deshalb bleiben Formularwerte und Tastatur wie gewohnt
  const wahlKarten = (name, wert, optionen) => `<div class="a-wahl" role="radiogroup">${optionen.map(([v, t, text]) => `<label><input type="radio" name="${name}" value="${esc(v)}"${String(v) === String(wert) ? " checked" : ""}><span><b>${esc(t)}</b>${text ? `<small>${esc(text)}</small>` : ""}</span></label>`).join("")}</div>`;
  // Haken als Schalter mit Titel und Erklärung
  const schalter = (name, an, titel, text, attr) => `<label class="a-schalter"><input type="checkbox" name="${name}"${an ? " checked" : ""} ${attr || ""}><span><b>${esc(titel)}</b>${text ? `<small>${esc(text)}</small>` : ""}</span></label>`;
  // Zahlenfeld mit üblichen Werten zum Anklicken
  const zahlWahl = (name, wert, titel, werte, attr, kopf) => `<div class="a-feld a-zahlwahl"${kopf || ""}><label>${esc(titel)}</label>${eingabe(name, wert, `type="number" ${attr || 'min="0"'}`)}<div class="a-chips">${werte.map(([v, t]) => `<button type="button" class="a-filter" data-setze="${esc(v)}" aria-pressed="${String(v) === String(wert)}">${esc(t)}</button>`).join("")}</div></div>`;
  // Punkte je Platz als einzelne Felder; gespeichert wird weiter die Liste im versteckten Feld „punkte“
  const punkteHtml = (punkte, liste = "punkte") => `${punkte.map((p, i) => `<label class="p${i + 1}"><span>P${i + 1}</span><input type="number" min="0" max="1000" data-punkt="${i}" value="${esc(p)}" aria-label="${liste === "punkte" ? "Punkte" : "Gesamtpunkte"} für Platz ${i + 1}"></label>`).join("")}<button type="button" class="a-knopf zweit klein" data-punkt-mehr="${liste}">+ Platz</button>${punkte.length > 1 ? `<button type="button" class="a-knopf zweit klein" data-punkt-weg="${liste}">− Platz</button>` : ""}`;
  const klasseZeile = (k) => `<div class="a-klasse"><input name="k_name" value="${esc(k.name)}" placeholder="Name" aria-label="Klassenname">${farbAuswahl(k.farbe || "")}<input name="k_min" type="number" min="0" value="${esc(k.min)}" aria-label="iRating von"><input name="k_max" type="number" min="0" value="${esc(k.max ?? "")}" placeholder="offen" aria-label="iRating bis"><button type="button" class="a-knopf weg klein" data-klasse-weg="1">Weg</button></div>`;

  /* ---------- Partner-Auswahl ---------- */
  // Inaktive Partner stehen mit Hinweis in der Liste, damit eine bestehende Zuordnung sichtbar bleibt.
  const partnerOptionen = (wert) => [["", "Kein Partner"], ...(d.partner || []).filter((p) => p.aktiv !== false || p.id === wert).map((p) => [p.id, p.aktiv === false ? `${p.name} (inaktiv)` : p.name])];
  const partnerAuswahl = (name, wert) => auswahl(name, wert || "", partnerOptionen(wert));

  /* ---------- Bilder ---------- */
  const istStrecke = (ziel) => String(ziel).startsWith("strecke:");
  const istPartner = (ziel) => String(ziel).startsWith("partner:");
  const bildSchluessel = (ziel) => (istPartner(ziel) ? `partner-${ziel.slice(8)}` : istStrecke(ziel) ? `strecke-${ziel.slice(8)}` : ziel === "uebersicht" ? "uebersicht" : `serie-${ziel}`);
  const bildVersion = (ziel) => (istPartner(ziel) ? ((d.partner || []).find((p) => p.id === ziel.slice(8)) || {}).logoVersion : istStrecke(ziel) ? (d.strecken.find((s) => s.id === ziel.slice(8)) || {}).kartenVersion : ziel === "uebersicht" ? d.kopfbildVersion : (d.serien.find((s) => s.id === ziel) || {}).bildVersion) || 0;
  function bildFeldInhalt(ziel, status, fehler) {
    const v = bildVersion(ziel);
    const klein = istPartner(ziel) ? "Helles oder weißes Logo mit transparentem Hintergrund (PNG oder WebP), am besten mindestens 600 Pixel breit. Die Liga-Seite ist dunkel." : istStrecke(ziel) ? "Am besten eine Karte mit transparentem Hintergrund als PNG oder SVG." : ziel === "uebersicht" ? "Querformat, am besten mindestens 1920 Pixel breit." : "Querformat, am besten mindestens 1200 Pixel breit. Ohne eigenes Bild wird ein Livery-Bild verwendet.";
    return `<div class="a-bild-rahmen${istStrecke(ziel) || istPartner(ziel) ? " karte" : ""}">${v ? `<img src="api/liga?r=bild&amp;k=${esc(bildSchluessel(ziel))}&amp;v=${v}" alt="Aktuelles Bild">` : `<span>${istPartner(ziel) ? "Kein Logo" : istStrecke(ziel) ? "Keine Karte" : "Standardbild"}</span>`}</div>
      <div class="a-bild-steuerung">
        <div class="a-feld"><label for="bild-${esc(ziel)}">Neues Bild (${istStrecke(ziel) ? "PNG, SVG, JPG oder WebP" : "JPG, PNG oder WebP"})</label><input type="file" id="bild-${esc(ziel)}" accept="image/jpeg,image/png,image/webp${istStrecke(ziel) ? ",image/svg+xml" : ""}" data-bild-ziel="${esc(ziel)}"></div>
        <p class="a-hinweis${fehler ? " a-bild-fehler" : ""}">${esc(status || klein)}</p>
        ${istStrecke(ziel) ? `<div><button type="button" class="a-knopf zweit klein" data-karte-erzeugen="${esc(ziel)}">Aus Team-Runde erzeugen</button></div>` : ""}
        ${v ? `<div><button type="button" class="a-knopf gefahr klein" data-bild-weg="${esc(ziel)}">Bild entfernen</button></div>` : ""}
      </div>`;
  }
  const bildFeld = (ziel) => `<div class="a-bild" data-bild-box="${esc(ziel)}">${bildFeldInhalt(ziel)}</div>`;
  // Aktualisiert nur dieses Feld, damit Eingaben in einem offenen Formular erhalten bleiben.
  function bildFeldNeu(ziel, status, fehler) {
    const box = app.querySelector(`[data-bild-box="${CSS.escape(ziel)}"]`);
    if (box) box.innerHTML = bildFeldInhalt(ziel, status, fehler);
  }

  // Verkleinert das Bild im Browser. WebP, wo es der Browser kann, sonst JPEG.
  async function bildVorbereiten(datei) {
    const url = URL.createObjectURL(datei);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      // SVG hat keine feste Auflösung und wird für eine scharfe Karte groß gerechnet.
      const breite = img.naturalWidth || 1400;
      const hoehe = img.naturalHeight || 1050;
      const faktor = datei.type === "image/svg+xml" ? 1400 / breite : Math.min(1, 1920 / breite);
      const c = document.createElement("canvas");
      c.width = Math.round(breite * faktor);
      c.height = Math.round(hoehe * faktor);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const format = c.toDataURL("image/webp", 0.8).startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
      for (const q of [0.82, 0.72, 0.6, 0.45]) {
        const daten = c.toDataURL(format, q);
        if (daten.length < 3500000) return daten;
      }
      throw new Error("zu gross");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function bildHochladen(ziel, datei) {
    bildFeldNeu(ziel, "Wird hochgeladen …");
    let daten;
    try {
      daten = await bildVorbereiten(datei);
    } catch (e) {
      return bildFeldNeu(ziel, "Dieses Bild konnte nicht gelesen werden. Bitte wähle ein anderes aus.", true);
    }
    const a = await sende({ aktion: "bild-speichern", ziel, daten });
    const fehler = a ? "" : (meldung && meldung.text) || "Das hat nicht geklappt.";
    setzeMeldung("");
    await lade().catch(() => {});
    bildFeldNeu(ziel, fehler || "Bild gespeichert.", !!fehler);
  }

  async function bildEntfernen(ziel) {
    const a = await sende({ aktion: "bild-loeschen", ziel });
    const fehler = a ? "" : (meldung && meldung.text) || "Das hat nicht geklappt.";
    setzeMeldung("");
    await lade().catch(() => {});
    bildFeldNeu(ziel, fehler || "Bild entfernt.", !!fehler);
  }

  /* ---------- Streckenkarte aus Garage 61 ---------- */
  // Umrisse, die schon für die Website gezeichnet wurden. Sie springen ein, wenn das Team auf der Strecke noch keine Runde hat.
  const WEBSITE_UMRISSE = [[/spa[- ]francorchamps/i, "spa-francorchamps"], [/road america/i, "road-america"], [/watkins glen/i, "watkins-glen"], [/le mans|24 heures/i, "circuit-des-24-heures-du-mans"]];
  const KARTE_FEHLT = {
    zuordnung: "Name und Variante passen zu keiner Strecke in Garage 61. Importiere die Streckenliste und nimm den Eintrag von dort.",
    runde: "Das Team hat auf dieser Strecke noch keine Runde mit Telemetrie. Du kannst stattdessen ein Bild hochladen.",
    telemetrie: "Die Runden des Teams enthalten keine vollständigen GPS-Daten. Du kannst stattdessen ein Bild hochladen.",
  };

  async function websiteUmriss(s) {
    const treffer = WEBSITE_UMRISSE.find(([muster]) => muster.test(s.name));
    if (!treffer) return null;
    const r = await fetch(`img/tracks/${treffer[1]}.svg`);
    if (!r.ok) return null;
    const svg = await r.text();
    const punkte = [...svg.matchAll(/[ML]\s*(-?[\d.]+)[ ,]+(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    return punkte.length > 20 ? { punkte, geschlossen: /Z\s*"/i.test(svg) } : null;
  }

  // Zeichnet die Linie auf transparentem Grund, mit roter Markierung an Start und Ziel.
  function karteAlsBild(punkte, geschlossen) {
    const c = document.createElement("canvas");
    c.width = 1400;
    c.height = 1000;
    const g = c.getContext("2d");
    const xs = punkte.map((p) => p[0]);
    const ys = punkte.map((p) => p[1]);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const breite = Math.max(...xs) - minX || 1;
    const hoehe = Math.max(...ys) - minY || 1;
    const rand = 80;
    const faktor = Math.min((c.width - 2 * rand) / breite, (c.height - 2 * rand) / hoehe);
    const dx = (c.width - breite * faktor) / 2;
    const dy = (c.height - hoehe * faktor) / 2;
    const linie = punkte.map(([x, y]) => [(x - minX) * faktor + dx, (y - minY) * faktor + dy]);
    g.lineJoin = "round";
    g.lineCap = "round";
    const ziehe = (farbe, staerke) => {
      g.beginPath();
      linie.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      if (geschlossen) g.closePath();
      g.strokeStyle = farbe;
      g.lineWidth = staerke;
      g.stroke();
    };
    ziehe("rgba(0,0,0,.5)", 22);
    ziehe("#f3f4f6", 11);
    const [x0, y0] = linie[0];
    const [x1, y1] = linie[Math.min(4, linie.length - 1)];
    const laenge = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / laenge * 30;
    const ny = (x1 - x0) / laenge * 30;
    g.beginPath();
    g.moveTo(x0 - nx, y0 - ny);
    g.lineTo(x0 + nx, y0 + ny);
    g.lineCap = "butt";
    g.strokeStyle = "#e30613";
    g.lineWidth = 14;
    g.stroke();
    const format = c.toDataURL("image/webp", 0.85).startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
    return c.toDataURL(format, 0.85);
  }

  let karteLaeuft = false;
  async function karteErzeugen(ziel) {
    const s = d.strecken.find((x) => x.id === ziel.slice(8));
    if (karteLaeuft || !s) return;
    if (s.kartenVersion && !window.confirm("Die vorhandene Karte wird ersetzt. Fortfahren?")) return;
    karteLaeuft = true;
    bildFeldNeu(ziel, "Team-Runde wird gesucht …");
    let status = "";
    let fehler = false;
    try {
      const a = await sende({ aktion: "strecke-karte", id: s.id });
      if (!a) throw new Error((meldung && meldung.text) || "Das hat nicht geklappt.");
      const website = a.punkte ? null : await websiteUmriss(s).catch(() => null);
      const linie = a.punkte ? a : website;
      if (!linie) throw new Error(KARTE_FEHLT[a.fehlt] || "Das hat nicht geklappt.");
      const gespeichert = await sende({ aktion: "bild-speichern", ziel, daten: karteAlsBild(linie.punkte, linie.geschlossen) });
      if (!gespeichert) throw new Error((meldung && meldung.text) || "Das hat nicht geklappt.");
      status = website ? "Noch keine Team-Runde, deshalb wurde der Umriss der Website übernommen. Bitte prüfe, ob er zur Variante passt." : "Karte aus einer Team-Runde erzeugt.";
    } catch (e) {
      status = e.message;
      fehler = true;
    }
    setzeMeldung("");
    await lade().catch(() => {});
    karteLaeuft = false;
    bildFeldNeu(ziel, status, fehler);
  }

  /* ---------- Hilfen für Serien, Rennen und Strecken ---------- */
  const FARBEN = [["rot", "Rot"], ["blau", "Blau"], ["lila", "Lila"], ["gruen", "Grün"], ["gelb", "Gelb"], ["tuerkis", "Türkis"]];
  // Discord-Rolle der Season: Die Auswahl kommt erst beim Öffnen des Formulars von Discord und wird dann nachgetragen.
  let discordRollen = null;
  function rollenOptionen(wert) {
    const stand = discordRollen || {};
    const liste = stand.rollen || [];
    const alt = wert && wert !== "neu" && !liste.some((r) => r.id === wert) ? (stand.alle || []).find((r) => r.id === wert) : null;
    const optionen = [["", "Keine eigene Rolle"], ["neu", "+ Neue Rolle anlegen"], ...(wert && wert !== "neu" && !liste.some((r) => r.id === wert) ? [[wert, alt ? `@${alt.name}` : stand.alle ? "Rolle in Discord gelöscht" : "Eingestellte Rolle"]] : []), ...liste.map((r) => [r.id, `@${r.name}`])];
    return optionen.map(([v, t]) => `<option value="${esc(v)}"${v === (wert || "") ? " selected" : ""}>${esc(t)}</option>`).join("");
  }
  const rollenHinweis = () => (discordRollen && discordRollen.fehler ? "Discord antwortet gerade nicht, deshalb fehlt die Liste der Rollen." : "");
  async function rollenLaden() {
    const stand = await fetch(`${API}&nur=discordrollen`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : { fehler: true })).catch(() => ({ fehler: true }));
    discordRollen = stand;
    const s = app.querySelector("#s-discord-rolle");
    if (!s) return;
    s.innerHTML = rollenOptionen(s.value);
    app.querySelector("#s-rollen-fehler").textContent = rollenHinweis();
    serienCheck();
  }
  const mindestText = (nachReglement) => (nachReglement ? "Mindestzahl an gemeldeten Fahrern" : "Mindestzahl an Startern");
  const PUNKTE_VORLAGEN = [["DSRS-Reglement 1.3.1", NEUE_SERIE.punkte], ["F1, Top 10", [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]], ["Linear, 20 bis 1", Array.from({ length: 20 }, (_, i) => 20 - i)]];
  const KLASSEN_VORLAGEN = [["PRO und AM, Grenze 2.500", [{ name: "PRO", min: 2500, max: null }, { name: "AM", min: 0, max: 2499 }]], ["Pro, Pro-Am und Am", NEUE_SERIE.klassen]];
  const MONATE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  const heute = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const plusTage = (iso, tage) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ""); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + tage)).toISOString().slice(0, 10) : ""; };
  const serieVon = (id) => d.serien.find((s) => s.id === id);
  const serienFarbe = (id) => { const s = serieVon(id); return `s-${s && s.farbe ? s.farbe : "rot"}`; };
  // Season-Auswahl im Fahrer-Menü: Liste in der Serienfarbe, Status daneben, Status auch in den Einträgen
  const SEASON_STATUS = { geplant: "Geplant", anmeldung: "Anmeldung offen", laeuft: "Läuft", beendet: "Beendet" };
  const seasonStatus = (s) => (s.entwurf ? "Entwurf" : SEASON_STATUS[s.status] || "");
  const seasonWahl = (serie) => `<div class="a-season-wahl ${serienFarbe(serie.id)}"><label for="a-serie">Season</label><span class="a-season-feld"><select id="a-serie" aria-label="Season wählen">${d.serien.map((s) => `<option value="${esc(s.id)}"${s.id === serieId ? " selected" : ""}>${esc(s.name)}${s.entwurf || s.status === "beendet" ? ` · ${esc(seasonStatus(s))}` : ""}</option>`).join("")}</select></span><span class="a-season-status st-${serie.entwurf ? "entwurf" : esc(serie.status || "")}"><i></i>${esc(seasonStatus(serie))}${serie.typ === "event" ? " · Event" : ""}</span></div>`;
  const kartenUrl = (b) => `api/liga?r=bild&k=${encodeURIComponent(b.k)}&v=${encodeURIComponent(b.v)}`;
  const streckeBild = (s) => (s.kartenVersion ? kartenUrl({ k: `strecke-${s.id}`, v: s.kartenVersion }) : "");
  const streckeLabel = (s) => [s.name, s.variante].filter(Boolean).join(" · ");
  const streckeAus = (text) => d.strecken.find((s) => streckeLabel(s).toLowerCase() === String(text || "").trim().toLowerCase());
  // Im Rennen-Formular zählt bei unverändertem Namen die gespeicherte Verknüpfung, auch wenn die Strecke inzwischen anders heißt.
  const streckeImRennen = (text) => streckeAus(text) || (form && form.vorher && form.vorher.streckeId && String(text || "").trim() === String(form.vorher.strecke || "").trim() ? d.strecken.find((s) => s.id === form.vorher.streckeId) : undefined);
  // Bekannte iRacing-Strecken als Vorschlag beim Eintippen, die eigene Bibliothek steht immer zuerst.
  const VORSCHLAEGE = ["Circuit de Spa-Francorchamps", "Autodromo Nazionale Monza", "Imola", "Nürburgring Grand-Prix-Strecke", "Nürburgring Nordschleife", "Silverstone Circuit", "Brands Hatch Circuit", "Donington Park", "Oulton Park", "Snetterton Circuit", "Circuit de Barcelona-Catalunya", "Circuit de Nevers Magny-Cours", "Circuit Paul Ricard", "Circuit des 24 Heures du Mans", "Hockenheimring", "Red Bull Ring", "Circuit Zandvoort", "Algarve International Circuit", "Mugello Circuit", "Misano World Circuit", "Suzuka International Racing Course", "Fuji International Speedway", "Okayama International Circuit", "Mount Panorama Circuit", "Phillip Island Circuit", "Sebring International Raceway", "Daytona International Speedway", "Road Atlanta", "Watkins Glen International", "Road America", "Virginia International Raceway", "Mid-Ohio Sports Car Course", "WeatherTech Raceway Laguna Seca", "Sonoma Raceway", "Long Beach Street Circuit", "Circuit of the Americas", "Indianapolis Motor Speedway", "Circuit Gilles Villeneuve", "Canadian Tire Motorsport Park", "Autodromo Jose Carlos Pace"];
  const streckenDatalist = () => `<datalist id="a-strecken">${[...d.strecken.map(streckeLabel), ...VORSCHLAEGE.filter((v) => !d.strecken.some((s) => s.name === v))].map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>`;
  const abschnittForm = (nr, titel, inhalt, hinweis) => `<section class="a-abschnitt"><h3><span>${nr}</span>${esc(titel)}</h3>${hinweis ? `<p class="a-hinweis">${esc(hinweis)}</p>` : ""}${inhalt}</section>`;
  const formLeiste = (speichern, loeschen) => `<div class="a-leiste a-klebeleiste"><button type="submit" class="a-knopf">${esc(speichern)}</button><button type="button" class="a-knopf zweit" data-abbrechen="1">Abbrechen</button>${loeschen || ""}</div>`;

  /* ---------- Cockpit ---------- */
  /* ---------- Rennbericht ---------- */
  function bildLaden(src) {
    return new Promise((fertig) => { const i = new Image(); i.onload = () => fertig(i); i.onerror = () => fertig(null); i.src = src; });
  }

  // Grafik für den Discord-Kanal, gezeichnet im Browser. Scheitert sie, geht die Nachricht ohne Bild raus.
  async function berichtBild(b) {
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 630;
    const g = c.getContext("2d");
    const schrift = getComputedStyle(document.documentElement).getPropertyValue("--a-breit").trim() || "sans-serif";
    g.fillStyle = "#0a0c0e";
    g.fillRect(0, 0, 1200, 630);
    const motiv = await bildLaden(window.LigaKarte.bildVon(b.serie, b.bildVersion));
    if (motiv) {
      const f = Math.max(1200 / motiv.width, 630 / motiv.height);
      g.drawImage(motiv, (1200 - motiv.width * f) / 2, (630 - motiv.height * f) / 2, motiv.width * f, motiv.height * f);
    }
    const verlauf = g.createLinearGradient(0, 0, 1200, 0);
    verlauf.addColorStop(0, "rgba(10,12,14,.96)");
    verlauf.addColorStop(1, "rgba(10,12,14,.72)");
    g.fillStyle = verlauf;
    g.fillRect(0, 0, 1200, 630);
    g.fillStyle = "#d3121b";
    g.fillRect(0, 0, 1200, 8);
    const text = (t, x, y, font, farbe, breite) => {
      g.font = font;
      g.fillStyle = farbe;
      let s = String(t || "");
      while (breite && s.length > 1 && g.measureText(s).width > breite) s = s.slice(0, -1);
      g.fillText(s === String(t || "") ? s : `${s.trimEnd()}…`, x, y);
    };
    text("DARKLINE SIMRACING SERIES", 56, 66, `800 20px ${schrift}`, "#ff4a54");
    text(`${b.vorlaeufig ? "VORLÄUFIGES ERGEBNIS" : "ERGEBNIS"} · ${b.serieName}`.toUpperCase(), 56, 124, `900 44px ${schrift}`, "#ffffff", 1088);
    // Viele Rennen tragen die Strecke schon im Titel.
    text(b.titel.includes(b.strecke.split(" · ")[0]) ? b.titel : `${b.titel} · ${b.strecke}`, 56, 166, `600 24px ${schrift}`, "#c4cbc8", 1088);
    const klassen = b.klassen.slice(0, 3);
    const spalte = 1088 / klassen.length;
    const PLATZ = ["#ffd966", "#d6dcd9", "#e0a06a"];
    klassen.forEach((k, s) => {
      const x = 56 + s * spalte;
      const breite = spalte - 28;
      if (b.klassen.length > 1) text(k.fahrzeugklasse, x, 228, `800 22px ${schrift}`, "#ff4a54", breite);
      k.podium.forEach((name, i) => {
        const y = 288 + i * 62;
        text(`${i + 1}`, x, y, `900 38px ${schrift}`, PLATZ[i]);
        text(name, x + 50, y, `800 ${klassen.length > 2 ? 22 : 28}px ${schrift}`, "#ffffff", breite - 50);
      });
    });
    const k = b.klassen[0];
    const unten = [k.schnellste ? ["Schnellste Runde", `${k.schnellste.name} · ${k.schnellste.zeit}`] : null, k.aufholer ? ["Fahrer des Tages", `${k.aufholer.name} · +${k.aufholer.plaetze} Plätze`] : null].filter(Boolean);
    unten.forEach(([titel, wert], i) => {
      const x = 56 + i * 544;
      text(titel.toUpperCase(), x, 540, `700 17px ${schrift}`, "#aeb6b3", 500);
      text(wert, x, 574, `800 25px ${schrift}`, "#ffffff", 500);
    });
    return c.toDataURL("image/jpeg", 0.86);
  }

  // Holt die Daten, zeichnet die Grafik und postet beides. Gibt zurück, ob es geklappt hat.
  async function rennberichtPosten(serie, id) {
    const a = await sende({ aktion: "bericht-daten", serie, id });
    if (!a) return false;
    const bild = await berichtBild(a.bericht).catch(() => "");
    return !!(await sende({ aktion: "bericht-posten", serie, id, bild }));
  }

  // Stewards: Reglement und Strafenkatalog in der öffentlichen Ansicht, nur zum Nachlesen
  // Aufgeklappte Karten im Strafenkatalog, bleiben beim Neuzeichnen offen
  const kAuf = new Set();
  const kGruppe = (nr) => String(nr || "").split(".")[0].trim();
  // Anleitung zur Auswahl der Strafe, steht nicht im öffentlichen Regelwerk
  const strafHilfe = () => { const h = d.katalog.intern; return h ? `<section class="a-karte"><details class="a-kg" data-kg="hilfe"${kAuf.has("hilfe") ? " open" : ""}><summary class="a-kg-kopf"><b class="a-kg-name">${esc(h.titel)}</b></summary><p class="a-hinweis">Nur für Rennleitung und Stewards, steht nicht im öffentlichen Regelwerk.</p><dl class="a-strafhilfe">${h.punkte.map(([t, x]) => `<div><dt>${esc(t)}</dt><dd>${esc(x)}</dd></div>`).join("")}</dl></details></section>` : ""; };
  // Der Reiter bestimmt, welcher Teil des Regelwerks offen ist
  const regelnLesen = () => { const z = `/regelwerk${{ katalog: "?teil=strafen", flaggen: "?teil=flaggen" }[tab] || ""}`; return `${tab === "katalog" ? strafHilfe() : ""}<section class="a-karte"><div class="a-kartenkopf"><h2>Reglement und Anlagen</h2><a class="a-knopf zweit klein" href="${z}" target="_blank" rel="noopener">In neuem Tab öffnen</a></div><iframe class="a-regeln-lesen" src="${z}" title="Reglement und Anlagen"></iframe></section>`; };

  // Stewards sehen im Cockpit nur, was Reports betrifft.
  // Offene Reports: der am längsten wartende oben (überall gleich: Cockpit, Reports, Stewards)
  const nachWartezeit = (liste) => [...liste].sort((a, b) => String(a.erstellt).localeCompare(String(b.erstellt)));
  /* ---------- Briefing: wer hat bestätigt? Für Rennleitung und Stewards gleich ---------- */
  const STUNDE = 3600e3;
  const uhrzeit = (iso) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  // Der Zeitplan läuft alle 10 Minuten. Bleibt er aus, kämen keine Erinnerungen.
  const briefingSteht = () => !d.briefingLauf || Date.now() - new Date(d.briefingLauf) > STUNDE / 2;
  const briefingWarnung = () => `<p class="a-hinweis a-warn-text">Die automatischen Erinnerungen laufen gerade nicht regelmäßig (${d.briefingLauf ? `zuletzt ${esc(zeit(d.briefingLauf))}` : "noch nie gelaufen"}). Bitte erinnert die Fahrer selbst im Discord.</p>`;
  // Rennen ohne oder mit nur vorläufigem Briefing in den nächsten 7 Tagen, als Zahl am Menüpunkt
  const briefingFehlend = () => (d.briefings || []).filter((b) => (b.fehlt || b.vorlaeufig) && new Date(b.start) > Date.now() && new Date(b.start) - Date.now() < 7 * 24 * STUNDE).length;
  const briefingKnopf = (id, text) => (istSteward() ? "" : `<button type="button" class="a-knopf zweit klein" data-briefing-bearbeiten="${esc(id)}">${text}</button>`);

  const briefingAuf = new Map();   // aufgeklappte Rennen, bleibt beim Neuzeichnen erhalten
  let briefingAntwort = null;      // Ergebnis von „Erinnern“ oder „Test“, steht direkt beim Rennen
  let briefingSendet = "";
  let briefingFrage = "";          // Rennen, bei dem gerade „Wirklich erinnern?“ steht
  // Formatiert wie im Fahrerbereich
  const briefingText = (text) => (window.marked && window.DOMPurify ? window.DOMPurify.sanitize(window.marked.parse(String(text))) : `<p>${esc(text)}</p>`);
  // Text direkt in der Karte ändern. Der Entwurf bleibt beim Neuzeichnen und beim Wechsel des Menüpunkts erhalten.
  let briefingEdit = null; // { id, text, vorher, vorlaeufig, warVorlaeufig }
  const briefingOffen = () => !!briefingEdit && (briefingEdit.text.trim() !== briefingEdit.vorher.trim() || briefingEdit.vorlaeufig !== briefingEdit.warVorlaeufig);
  // Vorschau der Streckenhinweise unter dem Textfeld, dieselbe Darstellung wie beim Briefing
  const hinweiseVorschau = (text) => `<div class="a-feld breit"><span class="a-beschriftung">So sehen es die Fahrer</span><div class="a-briefing-text" data-hinweise-vorschau>${briefingVorschau(text || "")}</div></div>`;
  const briefingVorschau = (text) => (text.trim() ? briefingText(text) : "<p>Noch kein Text.</p>");
  function briefingFormular(id) {
    const b = (d.briefings || []).find((x) => x.rennen === id);
    const rest = b ? new Date(b.start) - Date.now() : Infinity;
    const folge = !b || !b.bestaetigt ? "Die Fahrer sehen den Text sofort im Fahrerbereich." : rest > 24 * STUNDE ? `Achtung: ${b.bestaetigt === 1 ? "1 Fahrer hat" : `${b.bestaetigt} Fahrer haben`} schon bestätigt und ${b.bestaetigt === 1 ? "muss" : "müssen"} nach einer Änderung neu bestätigen.` : "Weniger als 24 Stunden bis zum Start: Bestätigungen gelten weiter, die Fahrer sehen nur einen Hinweis auf die Änderung.";
    return `<form class="a-br-form" data-briefing-form="${esc(id)}"><label for="a-br-text">Briefing-Text</label><textarea id="a-br-text" name="text" maxlength="10000" rows="14" placeholder="Ablauf, Besonderheiten, Regeln für dieses Rennen">${esc(briefingEdit.text)}</textarea><p class="a-hinweis">**fett**, ## Überschrift, - Aufzählung. ${briefingEdit.warVorlaeufig ? "Die Fahrer sehen den Text sofort im Fahrerbereich." : folge}</p>
      ${schalter("vorlaeufig", briefingEdit.vorlaeufig, "Vorläufig", "Die Fahrer sehen den Text, müssen aber noch nichts bestätigen und werden nicht erinnert. Ändern könnt ihr ihn beliebig oft. Ausschalten, sobald er endgültig ist", 'id="a-br-vorlaeufig"')}
      <div class="a-br-knoepfe"><button type="submit" class="a-knopf klein">Speichern</button><button type="button" class="a-knopf zweit klein" data-briefing-zu>Abbrechen</button></div>
      <h3>So sehen es die Fahrer</h3><div class="a-briefing-text" data-briefing-vorschau>${briefingVorschau(briefingEdit.text)}</div></form>`;
  }
  function bisStart(start) {
    const rest = new Date(start) - Date.now(), tage = Math.round((new Date(new Date(start).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })) - new Date(heute())) / (24 * STUNDE));
    if (rest <= 0) return tage === 0 ? "heute gestartet" : tage === -1 ? "gestern" : `vor ${-tage} Tagen`;
    return rest < STUNDE ? `in ${Math.max(1, Math.round(rest / 60e3))} Minuten` : tage === 0 ? `heute, in ${Math.floor(rest / STUNDE)} Std.` : tage === 1 ? "morgen" : `in ${tage} Tagen`;
  }
  // Kopf eines Rennens: Datum als Kachel, Titel, Serie, rechts der Stand
  const briefingKopf = (tag, titel, zeilen, rechts) => {
    const teil = (o) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", ...o }).format(new Date(tag)).replace(".", "");
    return `<span class="a-br-tag" aria-hidden="true"><small>${teil({ weekday: "short" })}</small><b>${teil({ day: "2-digit" })}</b><small>${teil({ month: "short" })}</small></span><span class="a-br-titel"><b>${esc(titel)}</b><small>${esc(zeilen.filter(Boolean).join(" · "))}</small></span><span class="a-br-stand">${rechts}</span>`;
  };
  const briefingLesen = (text) => (text ? `<details class="a-mehr"><summary>Briefing lesen</summary><div class="a-briefing-text">${briefingText(text)}</div></details>` : "");

  const briefingAntwortHtml = (id) => (briefingAntwort && briefingAntwort.rennen === id ? `<p class="a-meldung${briefingAntwort.fehler ? " fehler" : ""}" role="status">${esc(briefingAntwort.text)}</p>` : "");

  // offen: ohne Zutun aufgeklappt
  function briefingZeile(b, offen) {
    const rest = new Date(b.start) - Date.now(), kommt = rest > 0, farbe = serienFarbe(b.serie);
    const zeilen = [b.serieName, `${uhrzeit(b.start)} Uhr`, bisStart(b.start)];
    const bearbeitet = briefingEdit && briefingEdit.id === b.rennen && !istSteward();
    if (b.fehlt) return `<div class="a-br ${farbe}${kommt ? " fehlt" : ""}"><div class="a-br-kopf">${briefingKopf(b.start, b.titel, zeilen, `<em class="a-chip ${kommt ? "gelb" : ""}">Kein Briefing</em>`)}</div>${bearbeitet ? `<div class="a-br-inhalt">${briefingAntwortHtml(b.rennen)}${briefingFormular(b.rennen)}</div>` : kommt ? `<div class="a-br-fuss"><small>Ohne Text werden die Fahrer nicht erinnert.</small>${briefingKnopf(b.rennen, "Briefing eintragen")}</div>` : ""}</div>`;
    const lesen = briefingLesen((d.rennen.find((r) => r.id === b.rennen) || {}).briefing);
    if (b.vorlaeufig) {
      const eilt = kommt && rest <= 48 * STUNDE;
      return `<div class="a-br ${farbe}"><div class="a-br-kopf">${briefingKopf(b.start, b.titel, zeilen, '<em class="a-chip gelb">Vorläufig</em>')}</div><div class="a-br-inhalt">${briefingAntwortHtml(b.rennen)}
        ${bearbeitet ? briefingFormular(b.rennen) : `<p class="a-hinweis${eilt ? " a-warn-text" : ""}">${!kommt ? "Das Briefing war bis zum Start vorläufig, niemand musste es bestätigen." : eilt ? "Das Rennen startet bald, und das Briefing ist noch vorläufig. So wird kein Fahrer erinnert, und niemand kann bestätigen." : "Die Fahrer sehen den Text als vorläufig. Bestätigen und Erinnerungen starten erst, wenn ihr ihn endgültig macht."}</p>${istSteward() || !kommt ? "" : `<div class="a-br-knoepfe"><button type="button" class="a-knopf klein" data-briefing-endgueltig="${esc(b.rennen)}"${briefingSendet ? " disabled" : ""}>Endgültig machen</button>${briefingKnopf(b.rennen, "Text bearbeiten")}</div>`}${lesen}`}</div></div>`;
    }
    const knapp = kommt && rest <= 24 * STUNDE, fertig = b.gesamt && !b.offen.length;
    const ton = !b.gesamt ? "" : fertig ? "gruen" : rest <= STUNDE ? "rot" : "gelb";
    const stand = b.gesamt ? `<span class="a-br-zahl ${ton}"><b>${b.bestaetigt}</b> von ${b.gesamt} bestätigt</span><i class="a-br-balken ${ton}" aria-hidden="true"><i style="width:${Math.round((b.bestaetigt / b.gesamt) * 100)}%"></i></i>` : '<em class="a-chip">Noch keine Starter</em>';
    const person = (f, art, info) => `<li class="${art}">${akteName(f.name, "", f.discordId, esc(f.name))}${f.klasse ? `<em class="a-chip">${esc(f.klasse)}</em>` : ""}${info ? `<small>${esc(info)}</small>` : ""}</li>`;
    const gruppe = (titel, liste) => `<div class="a-br-gruppe"><h3>${titel}</h3><ul>${liste}</ul></div>`;
    const spaet = new Set(b.spaet.map((f) => f.discordId));
    const warte = briefingSendet ? " disabled" : "";
    const n = b.offen.length;
    const knoepfe = istSteward() || !kommt ? "" : briefingFrage === b.rennen && n && !briefingSendet ? `<div class="a-br-frage" role="alertdialog" aria-label="Fehlende erinnern"><b>Wirklich ${n} Fahrer anschreiben?</b><p>${n === 1 ? "Der Fahrer" : "Alle"} unter „Fehlt noch“ ${n === 1 ? "bekommt" : "bekommen"} sofort eine Direktnachricht vom Bot. Das lässt sich nicht zurückholen.</p><div class="a-br-knoepfe"><button type="button" class="a-knopf zweit klein" data-briefing-doch-nicht>Abbrechen</button><button type="button" class="a-knopf klein" data-briefing-ja="${esc(b.rennen)}">Ja, ${n} Fahrer anschreiben</button></div></div>` : `<div class="a-br-knoepfe">${b.offen.length ? `<button type="button" class="a-knopf klein" data-briefing-erinnern="${esc(b.rennen)}"${warte}>${briefingSendet === `erinnern:${b.rennen}` ? "Wird gesendet …" : `${b.offen.length} Fehlende erinnern`}</button>` : ""}${briefingKnopf(b.rennen, "Text bearbeiten")}<button type="button" class="a-knopf zweit klein" data-briefing-vorlaeufig="${esc(b.rennen)}"${warte}>Auf vorläufig setzen</button><button type="button" class="a-knopf zweit klein" data-briefing-test="${esc(b.rennen)}"${warte} title="Geht nur an dich und in den Briefing-Kanal, nicht an Fahrer">${briefingSendet === `test:${b.rennen}` ? "Test läuft …" : "Test an Rennleitung"}</button></div>`;
    const antwort = briefingAntwortHtml(b.rennen);
    const auf = briefingAuf.has(b.rennen) ? briefingAuf.get(b.rennen) : offen || (knapp && !fertig);
    return `<details class="a-br ${farbe}" data-briefing-karte="${esc(b.rennen)}"${auf ? " open" : ""}><summary class="a-br-kopf">${briefingKopf(b.start, b.titel, zeilen, stand)}</summary><div class="a-br-inhalt">
        ${antwort}
        ${bearbeitet ? briefingFormular(b.rennen) : knoepfe}
        ${b.offen.length ? gruppe(kommt ? `Fehlt noch (${b.offen.length})` : `Ohne Bestätigung (${b.offen.length})`, b.offen.map((f) => person(f, f.postStand === "zu" || f.postStand === "fehler" ? "problem" : "fehlt", f.post)).join("")) : ""}
        ${(b.ja || []).length ? gruppe(`Bestätigt (${b.ja.length})`, b.ja.map((f) => person(f, "ja", spaet.has(f.discordId) ? `erst um ${uhrzeit(f.zeit)} Uhr` : "")).join("")) : ""}
        ${bearbeitet ? "" : lesen}</div></details>`;
  }

  async function briefingSenden(art, id) {
    if (briefingSendet) return;
    briefingFrage = "";
    briefingAntwort = null; briefingSendet = `${art}:${id}`; briefingAuf.set(id, true);
    zeichne();
    const a = await sende({ aktion: `briefing-${art}`, rennen: id });
    briefingSendet = "";
    const fahrer = (n) => `${n} Fahrer`;
    if (!a) briefingAntwort = { rennen: id, text: (meldung || {}).text || "Das hat nicht geklappt.", fehler: true };
    else if (art === "test") {
      const { dm, kanal } = a.versand;
      briefingAntwort = { rennen: id, fehler: dm !== "ok" || kanal !== "bot", text: `${dm === "ok" ? "Beide Erinnerungen sind als Direktnachricht bei dir angekommen." : dm === "zu" ? "Direktnachricht nicht zustellbar: Du lässt keine Nachrichten von Servermitgliedern zu." : "Die Direktnachricht an dich hat nicht geklappt."} ${kanal === "bot" ? "Die Liste steht im Briefing-Kanal, dort kannst du auch „Archivieren“ ausprobieren." : kanal ? "Die Liste kam nur im Ersatzkanal für Anfragen an, weil der Bot im Briefing-Kanal nicht schreiben kann. Bitte seine Rechte dort prüfen." : "Die Liste ließ sich nicht in den Briefing-Kanal schreiben, bitte die Rechte des Bots dort prüfen."} Kein Fahrer wurde angeschrieben.` };
    } else {
      const { offen, gesendet, zu, fehler, gerade } = a.versand;
      briefingAntwort = { rennen: id, fehler: zu + fehler > 0, text: !offen ? "Inzwischen haben alle bestätigt." : [gesendet && `${fahrer(gesendet)} erinnert.`, zu && `${fahrer(zu)} nicht erreichbar, Direktnachrichten sind gesperrt. Bitte im Discord ansprechen.`, fehler && `Bei ${fahrer(fehler).replace("Fahrer", fehler === 1 ? "Fahrer" : "Fahrern")} hat der Versand nicht geklappt, bitte noch einmal versuchen.`, gerade && `${fahrer(gerade)} übersprungen, in den letzten 30 Minuten schon erinnert.`].filter(Boolean).join(" ") };
    }
    setzeMeldung("");
    await lade().catch(() => {});
    zeichne();
  }

  // Umschalten ohne den Text zu ändern
  async function briefingUmschalten(id, vorlaeufig) {
    const r = d.rennen.find((x) => x.id === id), b = (d.briefings || []).find((x) => x.rennen === id) || {};
    if (!r || briefingSendet) return;
    const n = b.bestaetigt || 0;
    if (!window.confirm(vorlaeufig ? `Briefing auf vorläufig setzen?\n\nBis ihr es wieder endgültig macht, kann niemand bestätigen, und es gehen keine Erinnerungen raus.${n ? ` ${n === 1 ? "1 Fahrer hat" : `${n} Fahrer haben`} schon bestätigt und ${n === 1 ? "muss" : "müssen"} danach neu bestätigen.` : ""}` : "Briefing endgültig machen?\n\nAb jetzt müssen alle Starter bestätigen, und die Erinnerungen laufen von allein. Änderst du den Text danach mehr als 24 Stunden vor dem Start, müssen alle neu bestätigen.")) return;
    briefingSendet = `status:${id}`; briefingFrage = ""; briefingAntwort = null; briefingAuf.set(id, true);
    zeichne();
    const text = r.briefing || "";
    const a = await sende({ aktion: "briefing-speichern", rennen: id, briefing: text, vorher: text, vorlaeufig, warVorlaeufig: !vorlaeufig });
    briefingSendet = "";
    briefingAntwort = a ? { rennen: id, text: vorlaeufig ? "Das Briefing ist jetzt vorläufig." : "Das Briefing ist endgültig, die Fahrer können jetzt bestätigen." } : { rennen: id, text: (meldung || {}).text || "Das hat nicht geklappt.", fehler: true };
    setzeMeldung("");
    await lade().catch(() => {});
    zeichne();
  }

  async function briefingSpeichern(id) {
    if (!briefingOffen()) { briefingEdit = null; briefingAntwort = null; return zeichne(); }
    if (!briefingEdit.text.trim() && !window.confirm("Das Briefing ist leer. Dann gibt es für dieses Rennen nichts zu bestätigen und keine Erinnerungen. Trotzdem speichern?")) return;
    const a = await sende({ aktion: "briefing-speichern", rennen: id, briefing: briefingEdit.text, vorher: briefingEdit.vorher, vorlaeufig: briefingEdit.vorlaeufig, warVorlaeufig: briefingEdit.warVorlaeufig });
    const text = (meldung || {}).text;
    if (a) briefingEdit = null;
    setzeMeldung("");
    const konfliktHier = !a && konflikt;
    await lade().catch(() => {});
    // Jemand anderes war schneller: Der eigene Text bleibt, das nächste Speichern gilt bewusst gegen den neuen Stand
    if (konfliktHier && briefingEdit) {
      const neu = d.rennen.find((r) => r.id === id) || {};
      briefingEdit.vorher = neu.briefing || ""; briefingEdit.warVorlaeufig = !!neu.briefingVorlaeufig;
    }
    briefingAntwort = a ? { rennen: id, text: "Briefing gespeichert." } : { rennen: id, text: text || "Das hat nicht geklappt.", fehler: true };
    zeichne();
  }

  // Im Cockpit nur, was in den nächsten 7 Tagen ansteht oder gerade läuft
  function briefingKarte() {
    const jetzt = Date.now();
    const liste = (d.briefings || []).filter((b) => new Date(b.start) - jetzt < 7 * 24 * STUNDE && jetzt - new Date(b.start) < 3 * STUNDE);
    if (!liste.length) return "";
    const bald = liste.some((b) => !b.fehlt && !b.vorlaeufig && new Date(b.start) - jetzt < 25 * STUNDE && new Date(b.start) > jetzt);
    return `<section class="a-karte"><div class="a-kartenkopf"><h2>Briefing bestätigt</h2><button type="button" class="a-knopf zweit klein" data-tab="briefing">Alle Briefings</button></div>${bald && briefingSteht() ? briefingWarnung() : ""}<div class="a-liste">${liste.map((b) => briefingZeile(b)).join("")}</div></section>`;
  }

  // Eigener Menüpunkt: alle kommenden Rennen, auch ohne Briefing, dazu die letzten 7 Tage
  function briefingTab() {
    const jetzt = Date.now(), alle = d.briefings || [];
    const kommend = alle.filter((b) => new Date(b.start) > jetzt - 3 * STUNDE);
    const vorbei = alle.filter((b) => new Date(b.start) <= jetzt - 3 * STUNDE).reverse();
    // Alles, was der Server nicht mitliefert: weiter weg als 30 Tage oder Season noch nicht gestartet
    const bekannt = new Set(alle.map((b) => b.rennen));
    const spaeter = d.rennen.filter((r) => !bekannt.has(r.id) && r.status !== "abgesagt" && !r.terminOffen && String(r.datum) >= heute() && (serieVon(r.serie) || {}).status !== "beendet").sort((a, b) => `${a.datum} ${a.startzeit}`.localeCompare(`${b.datum} ${b.startzeit}`));
    const spaeterZeile = (r) => `<div class="a-br ${serienFarbe(r.serie)}"><div class="a-br-kopf">${briefingKopf(`${r.datum}T12:00:00Z`, r.titel, [(serieVon(r.serie) || {}).name, r.startzeit && `${r.startzeit} Uhr`], `<em class="a-chip ${!r.briefing ? "" : r.briefingVorlaeufig ? "gelb" : "gruen"}">${!r.briefing ? "Kein Briefing" : r.briefingVorlaeufig ? "Vorläufig" : "Text steht"}</em>${briefingEdit && briefingEdit.id === r.id ? "" : briefingKnopf(r.id, r.briefing ? "Bearbeiten" : "Eintragen")}`)}</div>${briefingEdit && briefingEdit.id === r.id && !istSteward() ? `<div class="a-br-inhalt">${briefingAntwortHtml(r.id)}${briefingFormular(r.id)}</div>` : briefingAntwort && briefingAntwort.rennen === r.id ? `<div class="a-br-inhalt">${briefingAntwortHtml(r.id)}</div>` : ""}</div>`;
    const erstes = kommend.find((b) => !b.fehlt && !b.vorlaeufig);
    const schritte = [["48 Std. vorher", "Warnung an die Rennleitung, falls das Briefing noch vorläufig ist"], ["24 Std. vorher", "Erste Erinnerung an alle, die fehlen"], ["2 Std. vorher", "Letzte Erinnerung mit Hinweis auf den Ausschluss"], ["1 Std. vorher", "Liste an die Rennleitung im Discord"]];
    return `<section class="a-karte"><div class="a-kartenkopf"><h2>Briefing</h2><span class="a-chip ${briefingSteht() ? "rot" : "gruen"}">${briefingSteht() ? "Erinnerungen stehen" : `Erinnerungen laufen · zuletzt ${esc(uhrzeit(d.briefingLauf))} Uhr`}</span></div>
        ${briefingSteht() ? briefingWarnung() : ""}<ol class="a-br-ablauf">${schritte.map(([w, x]) => `<li><b>${w}</b><span>${x}</span></li>`).join("")}</ol><p class="a-hinweis">Das läuft von allein. Ausgeschlossen wird niemand automatisch, das entscheidet die Rennleitung. Kommen noch Änderungen, setzt das Briefing auf vorläufig: Bestätigen und Erinnerungen starten dann erst mit der endgültigen Fassung.</p></section>
      <section class="a-karte"><h2>Kommende Rennen</h2>${kommend.length ? `<div class="a-liste">${kommend.map((b) => briefingZeile(b, b === erstes)).join("")}</div>` : '<p class="a-leer">In den nächsten 30 Tagen steht kein Rennen an.</p>'}</section>
      ${spaeter.length ? `<section class="a-karte"><h2>Weitere geplante Rennen</h2><div class="a-liste">${spaeter.map(spaeterZeile).join("")}</div></section>` : ""}
      ${vorbei.length ? `<section class="a-karte"><h2>Letzte 7 Tage</h2><div class="a-liste">${vorbei.map((b) => briefingZeile(b)).join("")}</div></section>` : ""}`;
  }

  // Etikett vor jeder Zeile, damit man in der gemeinsamen Liste sofort sieht, worum es geht
  const art = (text, farbe) => `<em class="a-art ${farbe}">${esc(text)}</em>`;
  // Der Name öffnet die Fahrer-Akte, damit man vor der Entscheidung nachsehen kann, wer das ist
  const mitAkte = (name, cust, discord) => (cust || discord ? akteName(name || "Fahrer", cust, discord, `<b>${esc(name || "Fahrer")}</b>`) : `<b>${esc(name || "Fahrer")}</b>`);
  const knoepfe = (attr, daten, ja = "Freigeben", nein = "Ablehnen") => `<div class="a-leiste"><button type="button" class="a-knopf ja klein" ${attr}="ja" ${daten}>${ja}</button><button type="button" class="a-knopf weg klein" ${attr}="nein" ${daten}>${nein}</button></div>`;
  // Anträge auf eine andere Startnummer oder ein anderes Fahrzeug, für Rennleitung und Stewards gleich
  const EIGENER_ANTRAG = '<small>Dein eigener Antrag, darüber entscheidet jemand anderes.</small>';
  const nummernZeile = (w) => {
    const daten = `data-discord="${esc(w.discordId)}" data-name="${esc(w.name)}" data-nummer="${esc(w.nach)}"`;
    return `<div class="a-abschluss s-lila"><span>${art("Startnummer", "lila")}${mitAkte(w.name, "", w.discordId)}<span class="a-wechsel">Von <strong>#${esc(w.von)}</strong> auf <strong>#${esc(w.nach)}</strong></span><small>Beantragt am ${esc(zeit(w.seit).replace(", ", " um "))} Uhr</small>${w.grund ? `<small class="a-grund">Begründung: „${esc(w.grund)}“</small>` : ""}${w.gesperrt ? `<small class="a-warn-text">Achtung: #${esc(w.nach)} steht inzwischen auf der Sperrliste.</small>` : ""}</span>${w.eigen ? EIGENER_ANTRAG : `<div class="a-leiste"><button type="button" class="a-knopf ja klein" data-nummer-aktion="nummer-bestaetigen" ${daten}>Bestätigen</button><button type="button" class="a-knopf weg klein" data-nummer-aktion="nummer-ablehnen" ${daten}>Ablehnen</button></div>`}</div>`;
  };
  const fahrzeugZeile = (a) => {
    const daten = `data-serie="${esc(a.serie)}" data-discord="${esc(a.discordId)}"`;
    return `<div class="a-abschluss ${serienFarbe(a.serie)}"><span>${art("Fahrzeug", "tuerkis")}${mitAkte(a.name, "", a.discordId)}<span class="a-wechsel">Von <strong>${esc(a.modell)}</strong> auf <strong>${esc(a.antrag.nach)}</strong></span><small>${esc(a.serieName)} · beantragt am ${esc(zeit(a.antrag.seit).replace(", ", " um "))} Uhr${(a.wechsel || []).length ? ` · schon ${a.wechsel.length}-mal gewechselt` : ""}</small>${a.antrag.grund ? `<small class="a-grund">Begründung: „${esc(a.antrag.grund)}“</small>` : ""}</span>${a.eigen ? EIGENER_ANTRAG : knoepfe("data-fahrzeug-entscheid", daten, "Bestätigen")}</div>`;
  };

  function stewardCockpit(offene) {
    offene = nachWartezeit(offene);
    // Älteste zuerst, eigene Anträge zählen nicht mit: darüber entscheidet jemand anderes
    const antraege = [...(d.nummernWuensche || []).map((w) => ({ seit: w.seit, eigen: w.eigen, html: nummernZeile(w) })), ...(d.fahrzeugAntraege || []).map((a) => ({ seit: a.antrag.seit, eigen: a.eigen, html: fahrzeugZeile(a) }))].sort((x, y) => String(x.seit).localeCompare(String(y.seit)));
    const wartend = antraege.filter((a) => !a.eigen).length;
    const vorf = vOffenZahl();
    const offenText = [offene.length ? `${offene.length} ${offene.length === 1 ? "Report" : "Reports"}` : "", vorf ? `${vorf} ${vorf === 1 ? "Vorfall" : "Vorfälle"}` : "", wartend ? `${wartend} ${wartend === 1 ? "Antrag" : "Anträge"}` : ""].filter(Boolean).join(" und ");
    const kachel = (wert, text, art, ziel = "reports") => `<button type="button" class="a-kennzahl ${art}${+wert === 0 ? " null" : ""}" data-tab="${ziel}"><b>${wert}</b><span>${esc(text)}</span></button>`;
    return `<section class="a-held kompakt"><div class="a-held-bild" aria-hidden="true"></div><div><span class="a-kicker">Stewards · ${esc(d.name)}</span><h1>Cockpit</h1><p>${offenText ? `${offenText} ${offene.length + vorf + wartend === 1 ? "wartet" : "warten"} auf eine Entscheidung.` : "Alles erledigt, niemand wartet auf eine Entscheidung."}</p></div></section>
      <div class="a-kennzahlen">${kachel(offene.length, "Offene Reports", offene.length ? "alarm" : "")}${kachel(vorf, "Offene Vorfälle", vorf ? "warnung" : "", "vorfaelle")}</div>
      ${briefingKarte()}
      <section class="a-karte"><h2>Zu entscheiden</h2>${offene.length || antraege.length ? `<div class="a-liste">${offene.slice(0, 8).map(reportZeile).join("")}${antraege.map((a) => a.html).join("")}</div>` : '<p class="a-leer">Aktuell liegt nichts vor.</p>'}</section>
      <section class="a-karte a-karte-info"><h2>Hinweis</h2><p class="a-hinweis">Als Steward entscheidest du über Reports und über Vorfälle aus Flagline sowie über Anträge auf ein anderes Fahrzeug oder eine andere Startnummer, nur nicht über deine eigenen. Außerdem trägst du unter „Ergebnisse“ Strafen ein, zum Beispiel nach Runde 1. Fahrer-Akten, Ergebnisse, Reglement, Strafenkatalog und Flaggen kannst du nachlesen. Nach außen bleibst du anonym: Fahrer sehen bei Urteilen keinen Namen.</p></section>`;
  }

  function cockpitTab() {
    const offene = d.reports.filter(braucht);
    if (istSteward()) return stewardCockpit(offene);
    const laufend = d.serien.filter((s) => s.status !== "beendet");
    const kommend = [...d.rennen].filter((r) => r.status !== "abgesagt" && String(r.datum) >= heute()).sort((a, b) => `${a.datum} ${a.startzeit}`.localeCompare(`${b.datum} ${b.startzeit}`));
    const unfertig = kommend.filter((r) => rennenWarnungen(r).length);
    const bald = plusTage(heute(), 7);
    const communityBild = (a) => `api/liga?r=bild&k=community-${encodeURIComponent(a.id)}&v=${encodeURIComponent(a.banner)}`;
    const iratingText = (a) => (a.iratingMin != null && a.iratingMax != null ? `iRating ${a.iratingMin} bis ${a.iratingMax}` : a.iratingMin != null ? `iRating ab ${a.iratingMin}` : a.iratingMax != null ? `iRating bis ${a.iratingMax}` : "");
    const mitArt = (html, text, farbe) => html.replace("<span>", `<span>${art(text, farbe)}`);

    /* ---------- 1. Zu entscheiden: alles, wo jemand auf eine Antwort wartet ---------- */
    // Reihenfolge: betrifft ein Rennen in den nächsten 7 Tagen, dann Reports, dann der Rest. Innerhalb davon das Älteste zuerst.
    const eingang = [];
    const neu = (gruppe, html, seit, datum, report = false) => eingang.push({ gruppe, html, seit: String(seit || ""), prio: datum && String(datum) <= bald ? 0 : report ? 1 : 2 });
    offene.forEach((r) => neu("reports", reportZeile(r).replace('<span class="a-fall-kopf">', `<span class="a-fall-kopf">${art("Report", "rot")}`), r.erstellt, null, true));
    (d.beitrittsAnfragen || []).forEach((a) => {
      const daten = `data-serie="${esc(a.serie)}" data-discord="${esc(a.discordId)}" data-name="${esc(a.name || "")}"`;
      const infos = [a.serieName, a.irating ? `iRating ${a.irating}` : "", a.modell, a.fahrzeugklasse, `angefragt ${zeit(a.seit)}`].filter(Boolean).join(" · ");
      neu("anfragen", `<div class="a-abschluss ${serienFarbe(a.serie)}"><span>${art("Beitritt", "blau")}${mitAkte(a.name, a.custId, a.discordId)}<small>${esc(infos)}</small>${a.nachricht ? `<small>„${esc(a.nachricht)}“</small>` : ""}</span>${knoepfe("data-anfrage-entscheid", daten)}</div>`, a.seit);
    });
    (d.gastAnfragen || []).forEach((a) => {
      const daten = `data-rennen="${esc(a.rennen)}" data-discord="${esc(a.discordId)}" data-name="${esc(a.name || "")}"`;
      const infos = [`${a.serieName} · ${a.rennenTitel}`, datumKurz(a.datum) + (a.startzeit ? ` ${a.startzeit}` : ""), a.irating ? `iRating ${a.irating}` : "", a.fahrzeugklasse, a.plaetze ? `${a.gemeldet} von ${a.plaetze} Plätzen belegt` : "", `angefragt ${zeit(a.seit)}`].filter(Boolean).join(" · ");
      neu("anfragen", `<div class="a-abschluss ${serienFarbe(a.serie)}"><span>${art("Gast", "blau")}${mitAkte(a.name, a.custId, a.discordId)}<small>${esc(infos)}</small>${a.ohneGaeste ? '<small class="a-warn-text">Achtung: Für dieses Rennen habt ihr Gaststarter inzwischen gesperrt. Die Anfrage kam vorher.</small>' : ""}${a.nachricht ? `<small>„${esc(a.nachricht)}“</small>` : ""}</span>${knoepfe("data-gast-entscheid", daten)}</div>`, a.seit, a.datum);
    });
    (d.nummernWuensche || []).forEach((w) => neu("anfragen", nummernZeile(w), w.seit));
    (d.fahrzeugAntraege || []).forEach((a) => neu("anfragen", fahrzeugZeile(a), a.antrag.seit));
    // Community-Rennen: Bei der Freigabe legt die Rennleitung Stewarding und „Darkline Sponsored“ fest.
    (d.communityAntraege || []).forEach((a) => {
      const daten = `data-id="${esc(a.id)}" data-titel="${esc(a.titel)}" data-name="${esc(a.name)}"`;
      const infos = [`${terminLang(a.start)} Uhr`, a.strecke, a.fahrzeugklasse, [a.training ? `Training ${a.training} min` : "", a.qualiDauer ? `Quali ${a.qualiDauer} min` : a.quali ? "mit Quali" : "", `Rennen ${a.dauer} min`].filter(Boolean).join(", "), a.art === "team" ? "Teamrennen" : "Einzelrennen", a.zugang === "freigabe" ? "Veranstalter gibt Fahrer frei" : "offen für alle", `${a.plaetze} Plätze`, iratingText(a)].filter(Boolean).join(" · ");
      const parallel = (a.kollisionen || []).length ? `<small class="a-bild-fehler">Überschneidung mit: ${esc(a.kollisionen.join(", "))}</small>` : "";
      const kurz = [`${terminLang(a.start)} Uhr`, a.strecke, a.fahrzeugklasse, `${a.plaetze} Plätze`].filter(Boolean).join(" · ");
      const offen = communityOffen === a.id;
      neu("community", `<div class="a-abschluss s-gelb${offen ? " offen" : ""}" data-community="${esc(a.id)}"><span>${art("Community-Rennen", "gold")}<b>${esc(a.titel)}</b><small>von ${a.discordId ? akteName(a.name, "", a.discordId, esc(a.name)) : esc(a.name)}${a.nummer ? ` (#${esc(a.nummer)})` : ""} · ${esc(kurz)}</small>${parallel}
        <details class="a-mehr"><summary>Details</summary>${a.banner ? `<img class="a-banner-klein" src="${esc(communityBild(a))}" alt="Banner ${esc(a.titel)}" loading="lazy">` : ""}<small>${esc(infos)}</small><small>„${esc(a.beschreibung)}“</small><small>Beantragt ${esc(zeit(a.erstellt))}</small></details>
        ${offen ? `<span class="a-community-wahl"><label class="a-check">Stewarding <select data-community-stewarding aria-label="Stewarding für ${esc(a.titel)}"><option value="">Bitte wählen</option><option value="darkline">Durch Darkline</option><option value="eigene">Auf eigene Verantwortung</option></select></label>
        <label class="a-check"><input type="checkbox" data-community-sponsored> Darkline Sponsored</label></span>` : ""}</span>
        <div class="a-leiste">${offen ? `<button type="button" class="a-knopf ja klein" data-community-entscheid="ja" ${daten}>Jetzt freigeben</button><button type="button" class="a-knopf zweit klein" data-community-oeffnen="">Abbrechen</button>` : `<button type="button" class="a-knopf ja klein" data-community-oeffnen="${esc(a.id)}">Freigeben …</button><button type="button" class="a-knopf weg klein" data-community-entscheid="nein" ${daten}>Ablehnen</button>`}</div></div>`, a.erstellt, String(a.start).slice(0, 10));
    });
    (d.communityAenderungen || []).forEach((a) => {
      const daten = `data-id="${esc(a.id)}" data-titel="${esc(a.titel)}" data-name="${esc(a.name)}"`;
      const stand = (x) => `${terminLang(x.start)} Uhr · ${x.strecke} · ${x.fahrzeugklasse} · ${x.dauer} min`;
      const parallel = (a.kollisionen || []).length ? `<small class="a-bild-fehler">Überschneidung mit: ${esc(a.kollisionen.join(", "))}</small>` : "";
      neu("community", `<div class="a-abschluss s-gelb"><span>${art("Änderung", "gold")}<b>${esc(a.titel)}</b><small>von ${esc(a.name)}</small><small>Bisher: ${esc(stand(a.alt))}</small><small>Neu: ${esc(stand(a.neu))}</small>${parallel}</span>${knoepfe("data-community-aenderung", daten)}</div>`, a.seit || "", String(a.alt.start).slice(0, 10));
    });
    eingang.sort((a, b) => a.prio - b.prio || a.seit.localeCompare(b.seit));
    const GRUPPEN = [["alle", "Alle"], ["reports", "Reports"], ["anfragen", "Anfragen"], ["community", "Community"]];
    const anzahl = (g) => (g === "alle" ? eingang.length : eingang.filter((e) => e.gruppe === g).length);
    if (cockpitFilter !== "alle" && !anzahl(cockpitFilter)) cockpitFilter = "alle";
    const sichtbar = eingang.filter((e) => cockpitFilter === "alle" || e.gruppe === cockpitFilter);
    const filterLeiste = eingang.length > 3 ? `<div class="a-leiste a-filterleiste">${GRUPPEN.filter(([g]) => g === "alle" || anzahl(g)).map(([g, t]) => `<button type="button" class="a-filter" data-cockpit-filter="${g}" aria-pressed="${cockpitFilter === g}">${t} <em>${anzahl(g)}</em></button>`).join("")}</div>` : "";
    const entscheidenHtml = `<section class="a-karte a-ck-bereich"><div class="a-kartenkopf"><h2>Zu entscheiden</h2>${eingang.length ? `<span class="a-chip gelb">${eingang.length}</span>` : ""}<button type="button" class="a-knopf zweit klein" data-tab="reports">Alle Reports</button></div>
      ${eingang.length ? `${filterLeiste}<div class="a-liste">${sichtbar.map((e) => e.html).join("")}</div>` : '<p class="a-leer a-erledigt">✓ Alles erledigt, niemand wartet auf eine Entscheidung.</p>'}</section>`;

    /* ---------- 2. Fällig: Erinnerungen, die eine Handlung brauchen ---------- */
    const faellig = [];
    // person: { cust, discord } macht den Namen zum Link auf die Fahrer-Akte
    const zeileF = (text, farbe, serie, titel, info, knopf, person) => faellig.push(`<div class="a-abschluss ${serie}"><span>${art(text, farbe)}${person ? mitAkte(titel, person.cust, person.discord) : `<b>${esc(titel)}</b>`}${info}</span>${knopf}</div>`);
    const gesperrtIds = new Set((d.gesperrt || []).map((x) => String(x.cust)));
    (d.strafkonten || []).filter((k) => k.faellig && !gesperrtIds.has(String(k.cust))).forEach((k) => zeileF("Strafpunkte", "rot", serienFarbe(k.serie), k.name, `<small>${esc(k.serieName)} · ${k.punkte} Strafpunkte, Grenze ${k.grenze}. Rennsperre prüfen.</small>`, `<div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-strafkonto="${esc(k.serie)}">Konto ansehen</button>${akteKnopf(k.name, k.cust, "")}<button type="button" class="a-knopf gefahr klein" data-akte="1" data-massnahme="sperre" data-name="${esc(k.name)}" data-cust="${esc(k.cust)}" data-discord="">Sperren …</button></div>`, { cust: k.cust, discord: "" }));
    // 9. Fehlender Link zur iRacing-Liga ist eine offene Aufgabe, nicht nur eine Einstellung
    // Erst nötig, wenn eine Season über die iRacing-Liga läuft (mehr als zwei Rennen). Kurze Serien nutzen Server und Passwort.
    if (!d.iracingLigaLink && d.iracingLigaNoetig) zeileF("Einstellung", "blau", "s-blau", "Link zur iRacing-Liga fehlt", '<small>Er steht in der Direktnachricht an freigegebene Gäste. Ohne Link heißt es dort nur, dass ihr sie in die iRacing-Liga aufnehmt.</small>', `<form class="a-leiste" data-gast-link-form><input type="url" name="link" placeholder="https://members-ng.iracing.com/…" aria-label="Link zur iRacing-Liga" style="flex:1 1 220px"><button type="submit" class="a-knopf klein">Speichern</button></form>`);
    (d.fehlendeErgebnisse || []).slice(0, 6).forEach((r) => zeileF("Ergebnis fehlt", "gelb", serienFarbe(r.serie), r.titel, `<small>${esc([(serieVon(r.serie) || {}).name, datumKurz(r.datum)].filter(Boolean).join(" · "))}</small>`, `<button type="button" class="a-knopf zweit klein" data-ergebnis-import="${esc(r.serie)}">Importieren</button>`));
    // Automatische Prüfung nach dem Rennen: wer gemeldet war und fehlte, wer auffällig viele Incidents hatte, wer ein anderes Auto fuhr
    (d.pruefungen || []).forEach((p) => {
      const teile = [p.noShows.length ? `Nicht erschienen: ${p.noShows.map((f) => f.name).join(", ")}` : "", p.incidents.length ? `Viele Incidents: ${p.incidents.map((f) => `${f.name} (${f.incidents})`).join(", ")}` : ""].filter(Boolean);
      const fz = (p.fahrzeuge || []).map((f) => {
        const daten = `data-serie="${esc(p.serie)}" data-discord="${esc(f.discordId || "")}" data-name="${esc(f.name)}"`;
        return `<small class="a-pruefung">Anderes Fahrzeug: ${esc(f.name)} fuhr ${esc(f.gefahren)} statt ${esc(f.gemeldet)}</small><span class="a-pruefung-knoepfe"><button type="button" class="a-knopf ja klein" data-fahrzeug-genehmigen="1" ${daten} data-modell="${esc(f.gefahren)}">Wechsel genehmigen</button><button type="button" class="a-knopf gefahr klein" data-fahrzeug-streichen="1" ${daten} data-rennen="${esc(p.id)}" data-cust="${esc(f.cust)}">Ergebnis streichen</button></span>`;
      }).join("");
      const ir = (p.iratings || []).map((f) => `<small class="a-pruefung">Über der iRating-Grenze: ${mitAkte(f.name, f.cust, f.discordId || "")} startete mit ${zahl(f.irating)}, erlaubt sind ${zahl(f.grenze)}${f.angabe ? `, bei der Anmeldung waren es ${zahl(f.angabe)}` : ""}</small>`).join("");
      zeileF("Nach dem Rennen", "gelb", serienFarbe(p.serie), p.strecke, `<small>${esc([p.serieName, zeit(p.start)].join(" · "))}</small>${teile.map((t) => `<small class="a-pruefung">${esc(t)}</small>`).join("")}${ir}${fz}`, `<button type="button" class="a-knopf ja klein" data-pruefung-erledigt="${esc(p.id)}" data-serie="${esc(p.serie)}">Erledigt</button>`);
    });
    (d.gastHinweise || []).forEach((h) => {
      const daten = `data-rennen="${esc(h.rennen)}" data-discord="${esc(h.discordId)}" data-name="${esc(h.name || "")}"`;
      const aufnehmen = h.schritt === "aufnehmen";
      zeileF("iRacing-Liga", "blau", serienFarbe(h.serie), h.name || "Gast", `<small>${esc(`${h.rennenTitel} · ${datumKurz(h.datum)}${h.startzeit ? ` ${h.startzeit}` : ""}`)}</small><small>${esc(aufnehmen ? `Gast vor dem Rennen aufnehmen${h.custId ? `, iRacing-ID ${h.custId}` : ""}` : `Rennen vorbei: Gast wieder entfernen${h.custId ? ` (iRacing-ID ${h.custId})` : ""}`)}</small>`, `<div class="a-leiste">${h.custId ? `<button type="button" class="a-knopf zweit klein" data-kopieren="${esc(h.custId)}">ID kopieren</button>` : ""}<button type="button" class="a-knopf ja klein" data-gast-liga="${aufnehmen ? "aufgenommen" : "entfernt"}" ${daten}>${aufnehmen ? "Aufgenommen" : "Entfernt"}</button></div>`, { cust: h.custId, discord: h.discordId });
    });
    // Eine geplante Serie wechselt nicht von selbst. Rückt ihr Termin näher, erinnert das Cockpit an die Anmeldung.
    const grenze = plusTage(heute(), 14);
    d.serien.map((s) => ({ s, r: s.status === "geplant" ? kommend.find((x) => x.serie === s.id) : null })).filter((x) => x.r && String(x.r.datum) <= grenze)
      .forEach(({ s, r }) => zeileF("Anmeldung", "gelb", `s-${esc(s.farbe || "rot")}`, s.name, `<small>Erstes Rennen am ${esc(datumKurz(r.datum))}, die Season steht noch auf „Geplant“.</small>`, `<button type="button" class="a-knopf klein" data-serie-oeffnen="${esc(s.id)}">Anmeldung öffnen</button>`));
    (d.sichtungen || []).filter((x) => !x.vorbei || x.komplett < x.fahrer).forEach((x) => zeileF("Sichtung", "tuerkis", serienFarbe(x.serie), x.serieName, `<small>${x.eingerichtet ? `${x.komplett} von ${x.fahrer} Fahrern mit allen Strecken${x.teil ? `, ${x.teil} teilweise` : ""} · ${x.laeuft ? `läuft bis ${datumKurz(x.bis)}` : x.vorbei ? "vorbei" : `ab ${datumKurz(x.von)}`}` : "Noch nicht fertig eingerichtet"}</small>`, `<button type="button" class="a-knopf zweit klein" data-sichtung-oeffnen="${esc(x.serie)}">Öffnen</button>`));
    // Alle Rennen gefahren, aber noch nicht beendet: Das entscheidet die Rennleitung, wenn Reports und Strafen erledigt sind.
    laufend.filter((s) => { const eigene = d.rennen.filter((r) => r.serie === s.id && r.status !== "abgesagt"); return eigene.length >= s.rennenGesamt && eigene.every((r) => r.datum && String(r.datum) < heute()); })
      .forEach((s) => zeileF("Abschluss", "lila", `s-${esc(s.farbe || "rot")}`, s.name, "<small>Alle Rennen sind gefahren. Beende die Serie, sobald Reports und Strafen erledigt sind.</small>", `<button type="button" class="a-knopf zweit klein" data-serie-bearbeiten="${esc(s.id)}">Öffnen</button>`));
    const faelligHtml = faellig.length ? `<section class="a-karte a-ck-bereich"><div class="a-kartenkopf"><h2>Fällig</h2><span class="a-chip">${faellig.length}</span></div><div class="a-liste">${faellig.join("")}</div></section>` : "";

    /* ---------- 3. Überblick: nur zum Ansehen ---------- */
    const kachel = (wert, text, stil, ziel) => `<button type="button" class="a-kennzahl ${stil}${+wert === 0 ? " null" : ""}" data-tab="${ziel}" title="${esc(text)} öffnen"><b>${wert}</b><span>${esc(text)} →</span></button>`;
    const termine = kommend.slice(0, 6).map(terminKurz).join("");
    const gesperrt = d.gesperrt || [];
    const gesperrtHtml = gesperrt.length ? `<section class="a-karte"><div class="a-kartenkopf"><h2>Gesperrte Fahrer</h2><span class="a-chip rot">${gesperrt.length}</span></div><div class="a-liste">${gesperrt.map((x) => `<div class="a-abschluss s-rot"><span>${akteName(x.name, x.cust, x.discordId, `<b>${x.nummer ? `<span class="a-nr">#${esc(x.nummer)}</span> ` : ""}${esc(x.name)}</b>`)}<small>${x.bis ? `bis einschließlich ${esc(datumDe(x.bis))}` : "bis auf Weiteres"} · ${esc(x.grund)}</small></span>${akteKnopf(x.name, x.cust, x.discordId)}</div>`).join("")}</div></section>` : "";
    // Kommende freigegebene Community-Rennen: Banner entfernen oder absagen
    const cKommend = d.communityKommend || [];
    const communityKommendHtml = cKommend.length ? `<section class="a-karte"><div class="a-kartenkopf"><h2>Kommende Community-Rennen</h2><span class="a-chip">${cKommend.length}</span></div><div class="a-liste">${cKommend.map((a) => {
      const daten = `data-titel="${esc(a.titel)}" data-name="${esc(a.name)}"`;
      const infos = [`${terminLang(a.start)} Uhr`, a.strecke, `${a.gemeldet} von ${a.plaetze} gemeldet`, a.stewarding === "darkline" ? "Stewarding durch Darkline" : "auf eigene Verantwortung", a.sponsored ? "Darkline Sponsored" : ""].filter(Boolean).join(" · ");
      return `<div class="a-abschluss s-gelb"><span><b>${esc(a.titel)}</b><small>von ${esc(a.name)}</small><small>${esc(infos)}</small></span><div class="a-leiste">${a.banner ? `<button type="button" class="a-knopf weg klein" data-community-banner-weg="${esc(a.id)}" ${daten}>Banner entfernen</button>` : ""}<button type="button" class="a-knopf gefahr klein" data-community-absagen="${esc(a.id)}" data-gemeldet="${esc(a.gemeldet)}" ${daten}>Absagen …</button></div></div>`;
    }).join("")}</div><p class="a-hinweis">Veranstalter können ihren Banner bis zum Start ändern. Bei einer Absage bekommen Veranstalter und alle Gemeldeten eine Direktnachricht.</p></section>` : "";
    // Link zur iRacing-Liga für die Direktnachricht an freigegebene Gäste
    const ligaLinkForm = `<form class="a-leiste" data-gast-link-form><input type="url" name="link" value="${esc(d.iracingLigaLink || "")}" placeholder="https://members-ng.iracing.com/…" aria-label="Link zur iRacing-Liga" style="flex:1 1 260px"><button type="submit" class="a-knopf zweit klein">Speichern</button></form>`;
    const einstellungen = `<details class="a-karte a-einstellung"><summary><b>Gaststarter: Link zur iRacing-Liga</b> <span class="a-hinweis">${d.iracingLigaLink ? "eingetragen" : "fehlt noch"}</span></summary><p class="a-hinweis">Der Link steht in der Direktnachricht an freigegebene Gäste. Ohne Link heißt es dort, dass ihr sie in die iRacing-Liga aufnehmt.</p>${ligaLinkForm}</details>`;

    const offenGesamt = eingang.length;
    // Konkret benennen, was wartet: „2 Reports, 1 Anfrage und 1 Community-Rennen warten …“
    const jeGruppe = (g) => eingang.filter((e) => e.gruppe === g).length;
    const teile = [[jeGruppe("reports"), "Report", "Reports"], [jeGruppe("anfragen"), "Anfrage", "Anfragen"], [jeGruppe("community"), "Community-Rennen", "Community-Rennen"]].filter(([n]) => n).map(([n, eins, mehr]) => `${n} ${n === 1 ? eins : mehr}`);
    const aufzaehlung = teile.length > 1 ? `${teile.slice(0, -1).join(", ")} und ${teile[teile.length - 1]}` : teile[0] || "";
    const satz = offenGesamt ? `${aufzaehlung} ${offenGesamt === 1 ? "wartet" : "warten"} auf eine Entscheidung${faellig.length ? `, ${faellig.length} ${faellig.length === 1 ? "Erinnerung ist" : "Erinnerungen sind"} fällig` : ""}.` : faellig.length ? `Nichts zu entscheiden, ${faellig.length} ${faellig.length === 1 ? "Erinnerung ist" : "Erinnerungen sind"} fällig.` : "Alles erledigt.";
    return `<section class="a-held kompakt"><div class="a-held-bild" aria-hidden="true"></div><div><span class="a-kicker">Rennleitung · ${esc(d.name)}</span><h1>Cockpit</h1><p>${satz}</p></div></section>
      ${entscheidenHtml}
      ${faelligHtml}
      ${briefingKarte()}
      <h2 class="a-bereichskopf">Überblick</h2>
      <div class="a-kennzahlen">
        ${kachel(offene.length, "Offene Reports", offene.length ? "alarm" : "", "reports")}
        ${kachel(vOffenZahl(), "Offene Vorfälle", vOffenZahl() ? "warnung" : "", "vorfaelle")}
        ${unfertig.length ? kachel(unfertig.length, unfertig.length === 1 ? "Rennen unvollständig" : "Rennen unvollständig", "warnung", "rennen") : ""}
        ${gesperrt.length ? kachel(gesperrt.length, gesperrt.length === 1 ? "Fahrer gesperrt" : "Fahrer gesperrt", "alarm", "fahrer") : ""}
        ${kachel(laufend.length, "Aktive Serien", "", "serien")}
        ${kachel(kommend.length, "Geplante Rennen", "", "rennen")}
      </div>
      <div class="a-zwei">
        <section class="a-karte"><div class="a-kartenkopf"><h2>Nächste Rennen</h2><button type="button" class="a-knopf zweit klein" data-tab="rennen">Alle Rennen</button></div>${termine ? `<div class="a-liste">${termine}</div>` : '<p class="a-leer">Keine Rennen geplant.</p>'}</section>
        ${communityKommendHtml || '<section class="a-karte"><h2>Kommende Community-Rennen</h2><p class="a-leer">Keine freigegebenen Community-Rennen geplant.</p></section>'}
      </div>
      ${gesperrtHtml}
      ${d.iracingLigaLink ? einstellungen : ""}`;
  }

  // Lange Terminangabe für Community-Rennen, z. B. „Fr., 20.11.2026, 20:00“
  const terminLang = (iso) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  // Ergebnisse der Community-Rennen der letzten 14 Tage, im Reiter „Ergebnisse“: fehlt eins, oder ist eins falsch hochgeladen?
  function communityErgebnisseKarte() {
    const liste = d.communityErgebnisse || [];
    if (!liste.length) return "";
    return `<section class="a-karte"><div class="a-kartenkopf"><h2>Community-Ergebnisse</h2><span class="a-chip">${liste.length}</span></div><p class="a-hinweis">Der Veranstalter lädt das Ergebnis hoch. Ein falsches Ergebnis entfernt ihr hier, danach kann er ein neues hochladen.</p><div class="a-liste">${liste.map((a) => {
      const stand = !a.hochgeladen ? "Ergebnis fehlt" : `${a.stand === "vorlaeufig" ? "Vorläufig" : "Endgültig"} · ${a.podium.map((n, i) => `P${i + 1} ${n}`).join(", ")}`;
      return `<div class="a-abschluss s-gelb"><span><b>${esc(a.titel)}</b><small>von ${esc(a.name)} · ${esc(terminLang(a.start))} Uhr${a.team ? " · Teamrennen" : ""}${a.stewarding === "darkline" ? " · Stewarding durch Darkline" : ""}</small><small${a.hochgeladen ? "" : ' class="a-bild-fehler"'}>${esc(stand)}</small></span>${a.hochgeladen ? `<button type="button" class="a-knopf weg klein" data-community-ergebnis-weg="${esc(a.id)}" data-titel="${esc(a.titel)}">Ergebnis entfernen</button>` : ""}</div>`;
    }).join("")}</div></section>`;
  }

  /* ---------- Serien ---------- */
  function klassenKontrolle() {
    const ziel = document.getElementById("a-klassen-check");
    const box = document.getElementById("a-klassen");
    if (!ziel || !box) return;
    const zeilen = [...box.querySelectorAll(".a-klasse")].map((z) => ({ name: z.querySelector('[name="k_name"]').value.trim(), farbe: z.querySelector('[name="k_farbe"]').value, min: z.querySelector('[name="k_min"]').value, max: z.querySelector('[name="k_max"]').value })).map((k) => ({ ...k, min: k.min === "" ? null : Number(k.min), max: k.max === "" ? null : Number(k.max) })).sort((a, b) => (a.min ?? 0) - (b.min ?? 0));
    let fehler = "";
    zeilen.forEach((k, i) => {
      if (fehler) return;
      if (!k.name || k.min === null) fehler = "Jede Klasse braucht einen Namen und einen Startwert.";
      else if (i === 0 && k.min !== 0) fehler = "Die unterste Klasse muss bei 0 beginnen.";
      else if (i === zeilen.length - 1 && k.max !== null) fehler = "Bei der obersten Klasse bleibt „bis“ leer. Das höchste erlaubte iRating stellst du in Abschnitt 2 ein.";
      else if (i < zeilen.length - 1 && (k.max === null || k.max + 1 !== zeilen[i + 1].min)) fehler = `Zwischen ${k.name || "dieser Klasse"} und ${zeilen[i + 1].name || "der nächsten"} ist eine Lücke oder Überschneidung.`;
    });
    // Vorschau mit der gewählten Farbe, sonst automatisch nach Position
    const farbwert = (k) => window.LigaKarte.klassenFarbwert(k.farbe);
    ziel.innerHTML = `<div class="a-klassen-balken">${zeilen.map((k, i) => `<span class="${i === zeilen.length - 1 ? "pro" : i === 0 ? "am" : "mid"}"${farbwert(k) ? ` style="--k:${farbwert(k)}"` : ""}><b>${esc(k.name || "?")}</b><small>${k.min ?? "?"} bis ${k.max ?? "offen"}</small></span>`).join("")}</div><p class="a-hinweis ${fehler ? "a-bild-fehler" : "a-gut"}">${esc(fehler || "Die Klassen sind lückenlos.")}</p>`;
  }

  // Fahrzeugklassen für Multiclass: Auswahl der gängigen iRacing-Klassen, passend zur Kategorie, dazu freie Eingabe für Seltenes.
  const KLASSEN_AUSWAHL = {
    Sports_Car: ["GTP", "LMP2", "LMP3", "GT3", "GT4", "TCR", "Porsche Cup", "MX-5"],
    Formula: ["F1", "Super Formula", "IR-18", "F3", "Super Formula Lights", "FR2.0", "F4", "FF1600", "Formula Vee"],
    Oval: ["Cup", "Xfinity", "Trucks", "Late Model", "Modified", "IndyCar"],
    Dirt_Road: ["Pro 4", "Pro 2", "Rallycross", "Rally"],
    Dirt_Oval: ["Sprint Car", "Late Model", "Modified", "Street Stock", "Midget"],
  };
  // Fahrzeugwahl der Season: jedes Auto ist eine Kachel, an = erlaubt. Der Stand liegt in form.fz, nicht in Formularfeldern,
  // deshalb übersteht er ein Neuzeichnen. Autos kommen aus Garage 61, die Klasse wird am iRacing-Namen erkannt.
  // Manche Klassen heißen in der Auswahl kürzer als in FAHRZEUGKLASSEN.
  const KLASSE_AUTO = { F1: "Formel 1", "IR-18": "IndyCar (IR-18)", "FR2.0": "Formula Renault 2.0", FF1600: "Formula Ford / FF1600" };
  const autoKlasse = (k) => (FAHRZEUGKLASSEN.find(([n]) => n === (KLASSE_AUTO[k] || k)) || [null])[0];
  const passtZu = (k, n) => { const r = FAHRZEUGKLASSEN.find(([x]) => x === (KLASSE_AUTO[k] || k)); return !!r && r[1](n); };
  const klein = (n) => String(n).trim().toLowerCase();
  const namensKarte = (v) => new Map((Array.isArray(v) ? v : String(v || "").split("\n")).map((x) => String(x).trim()).filter(Boolean).map((n) => [klein(n), n]));
  let fzLaedt = false, fzFehler = "", fzSuche = "";

  // Stand aus den gespeicherten Werten: an = erlaubt, aus = gesperrt, neu = wartet auf einen Platz, hand = von Hand dazugenommen
  function fzStand(w) {
    const auto = w.modelleKlassen || [], fk = w.fahrzeugklassen || [], liste = namensKarte(w.modelle);
    const kurz = (k) => (Object.entries(KLASSE_AUTO).find(([, v]) => v === k) || [k])[0];
    const hand = auto.length ? namensKarte(w.modelleZusatz) : new Map(liste);
    const ohneAlles = !auto.length && !liste.size;
    fzSuche = "";
    return {
      frei: ohneAlles && (!!form.id || fk.length > 0), auto: auto.length > 0 || !liste.size, multi: fk.length > 0 || ohneAlles,
      klassen: [...new Set([...fk, ...auto.map(kurz)])], autoVorher: auto, an: new Map([...liste, ...hand]), aus: namensKarte(w.modelleAusschluss),
      neu: new Map([...namensKarte(w.modelleWartend)].filter(([, n]) => !veraltet(n))), hand, plaetze: { ...(w.klassenPlaetze || {}) }, gesamt: w.startplaetze || "", platzArt: w.startplaetze > 0 ? "gesamt" : Object.keys(w.klassenPlaetze || {}).length ? "klasse" : "ohne",
      merk: {}, fuellen: new Set(), beruehrt: false, hinweis: "",
    };
  }
  const fzKlasseVon = (fz, n) => fz.klassen.find((k) => passtZu(k, n)) || "";
  const inGarage = (n) => !!fahrzeugListe && fahrzeugListe.some((x) => klein(x) === klein(n));
  const sortiert = (l) => l.sort((a, b) => a.localeCompare(b, "de"));
  // Alle Autos, die unter einer Klasse stehen: erlaubte immer, ältere Versionen nur, wenn sie erlaubt sind
  function fzAutos(fz, k) {
    const alle = new Map();
    for (const n of [...fz.an.values(), ...[...fz.aus.values(), ...fz.neu.values(), ...(fahrzeugListe || [])].filter((x) => !veraltet(x))]) if (!alle.has(klein(n)) && fzKlasseVon(fz, n) === k) alle.set(klein(n), n);
    return sortiert([...alle.values()]);
  }
  // Ganze Klasse erlauben, so weit Platz ist. nur = gemerkte Auswahl, wenn die Klasse eben erst ausgeschaltet wurde.
  function fzFuellen(fz, k, nur) {
    let ohnePlatz = 0;
    for (const n of fzAutos(fz, k)) {
      if (fz.an.has(klein(n)) || (nur && !nur.has(klein(n)))) continue;
      if (fz.an.size < MAX_JE_RENNEN) { fz.an.set(klein(n), n); fz.aus.delete(klein(n)); fz.neu.delete(klein(n)); } else ohnePlatz++;
    }
    fz.hinweis = ohnePlatz ? `${ohnePlatz} ${ohnePlatz === 1 ? "Auto passt" : "Autos passen"} nicht mehr in die ${MAX_JE_RENNEN} Plätze. Klicke an, welche Autos dabei sein sollen.` : "";
  }
  // Sobald die Liste aus Garage 61 da ist: weggefallene Autos raus, neue dazu, solange Platz ist. So rechnet auch der tägliche Abgleich.
  function fzAbgleich(fz) {
    if (fz.frei || !fahrzeugListe) return;
    if (fz.auto && fz.autoVorher.length) {
      for (const [s, n] of [...fz.an]) if (!fz.hand.has(s) && fzKlasseVon(fz, n) && (veraltet(n) || !inGarage(n))) fz.an.delete(s);
      for (const k of fz.klassen.filter((x) => fz.autoVorher.includes(autoKlasse(x)) && !fz.fuellen.has(x))) for (const n of fzAutos(fz, k)) {
        const s = klein(n);
        if (fz.an.has(s) || fz.aus.has(s)) continue;
        if (fz.an.size < MAX_JE_RENNEN) fz.an.set(s, n);
        fz.neu.set(s, n);
      }
    }
    for (const k of fz.fuellen) fzFuellen(fz, k);
    fz.fuellen.clear();
  }
  async function fzLaden() {
    if (fzLaedt || !form || !form.fz) return;
    if (!fahrzeugListe) {
      fzLaedt = true; fzFehler = ""; fzZeichnen();
      try {
        const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aktion: "fahrzeugliste" }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && Array.isArray(j.fahrzeuge)) fahrzeugListe = j.fahrzeuge; else fzFehler = j.error || "Garage 61 hat nicht geantwortet.";
      } catch (e) { fzFehler = "Keine Verbindung zu Garage 61."; }
      fzLaedt = false;
    }
    if (!form || !form.fz) return;
    if (!form.fz.abgeglichen && fahrzeugListe) { fzAbgleich(form.fz); form.fz.abgeglichen = true; }
    fzZeichnen(); serienCheck();
  }

  const fzKachel = (n, an, zusatz) => `<button type="button" class="a-auto" data-fz="auto" data-wert="${esc(n)}" aria-pressed="${an}"><i aria-hidden="true">${an ? "✓" : "+"}</i><span>${esc(n)}${zusatz ? `<small>${esc(zusatz)}</small>` : ""}</span></button>`;
  const fzSchalter = (art, wert, text, an) => `<button type="button" class="a-filter" data-fz="${art}" data-wert="${esc(wert)}" aria-pressed="${!!an}">${esc(text)}</button>`;
  function fzKopfHtml(fz) {
    const kat = (document.querySelector('#f-serie [name="kategorie"]:checked') || {}).value || form.werte.kategorie;
    const angebot = KLASSEN_AUSWAHL[kat] || KLASSEN_AUSWAHL.Sports_Car;
    const n = fz.an.size, zuViel = n - MAX_JE_RENNEN;
    return `<div class="a-feld breit"><label>Wer darf was fahren?</label><div class="a-chips">${fzSchalter("modus", "wahl", "Nur ausgewählte Autos", !fz.frei)}${fzSchalter("modus", "frei", "Freie Fahrzeugwahl", fz.frei)}</div>${fz.frei ? '<small class="a-hinweis">Fahrer melden bei der Anmeldung kein Auto.</small>' : ""}</div>
      <div class="a-feld breit"><label>Klassen</label><div class="a-chips">${[...angebot, ...fz.klassen.filter((k) => !angebot.includes(k))].map((k) => fzSchalter("klasse", k, k, fz.klassen.includes(k))).join("")}</div></div>
      ${fz.klassen.length > 1 ? `<label class="a-check breit"><input type="checkbox" data-fz-feld="multi"${fz.multi ? " checked" : ""}> Multiclass: Jeder Fahrer wählt seine Klasse, und jede Klasse hat eine eigene Wertung</label>` : ""}
      ${fz.frei ? "" : `<div class="a-auto-stand breit${zuViel > 0 ? " voll" : ""}"><p><b>${n} von ${MAX_JE_RENNEN} Autos</b><span>${zuViel > 0 ? `${zuViel} zu viel, iRacing lässt nicht mehr zu` : zuViel === 0 ? "Liste voll" : `noch ${-zuViel} frei`}</span></p><div aria-hidden="true">${Array.from({ length: MAX_JE_RENNEN }, (_, i) => `<i${i < n ? ' class="an"' : ""}></i>`).join("")}</div><small role="status"${fz.hinweis || fzFehler ? ' class="a-warn-text"' : ""}>${fzLaedt ? "Autos werden aus Garage 61 geladen …" : fzFehler ? `${esc(fzFehler)} Es fehlen vielleicht Autos. <button type="button" class="a-knopf zweit klein" data-fz="laden">Noch einmal laden</button>` : esc(fz.hinweis)}</small></div>`}`;
  }
  function fzKlassenHtml(fz) {
    if (fz.frei) return "";
    const karten = fz.klassen.map((k) => {
      const autos = fzAutos(fz, k), an = autos.filter((n) => fz.an.has(klein(n))).length;
      const kacheln = autos.map((n) => fzKachel(n, fz.an.has(klein(n)), veraltet(n) ? "Älteres Modell" : fz.neu.has(klein(n)) ? "Neu" : "")).join("");
      return `<section class="a-autoklasse breit"><header><h4>${esc(k)}</h4><span>${an} von ${autos.length} erlaubt</span>${autos.length ? `<button type="button" class="a-knopf zweit klein" data-fz="alle" data-wert="${esc(k)}">Alle</button><button type="button" class="a-knopf zweit klein" data-fz="keine" data-wert="${esc(k)}">Keine</button>` : ""}</header>${kacheln ? `<div class="a-autos">${kacheln}</div>` : fzLaedt ? "" : `<p class="a-hinweis">${autoKlasse(k) ? "Für diese Klasse wurden keine Autos gefunden." : "Die Autos dieser Klasse lassen sich nicht automatisch erkennen. Füge sie unten über die Suche hinzu."}</p>`}</section>`;
    }).join("");
    const weitere = sortiert([...fz.an.values()].filter((n) => !fzKlasseVon(fz, n)));
    return `${karten}${weitere.length ? `<section class="a-autoklasse breit"><header><h4>Weitere Autos</h4><span>${weitere.length} erlaubt</span></header><div class="a-autos">${weitere.map((n) => fzKachel(n, true)).join("")}</div></section>` : ""}`;
  }
  function fzTrefferHtml(fz) {
    const teile = klein(fzSuche).normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).filter(Boolean);
    if (!teile.length) return "";
    const glatt = (n) => klein(n).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const alle = (fahrzeugListe || []).filter((n) => !fz.an.has(klein(n)) && teile.every((t) => glatt(n).includes(t)));
    const genau = [...(fahrzeugListe || []), ...fz.an.values()].some((n) => glatt(n) === teile.join(" "));
    return `${alle.slice(0, 12).map((n) => fzKachel(n, false, veraltet(n) ? "Älteres Modell" : "")).join("")}${!genau && fzSuche.trim().length > 2 && !alle.length ? fzKachel(fzSuche.trim().replace(/\s+/g, " ").slice(0, 60), false, "Steht nicht in Garage 61, trotzdem hinzufügen") : ""}${alle.length > 12 ? `<p class="a-hinweis">${alle.length - 12} weitere Treffer, bitte genauer suchen.</p>` : ""}`;
  }
  // Startplätze an einer Stelle: gemeinsam für die Season, je Klasse oder ohne Grenze. Der Stand liegt wie die Autos in form.fz.
  const istEvent = () => ((document.querySelector('#f-serie [name="typ"]:checked') || {}).value || form.werte.typ) === "event";
  // Was gerade wirklich gilt: Events haben keine gemeinsame Zahl, Plätze je Klasse gibt es nur bei Multiclass.
  const platzArt = (fz) => (fz.platzArt === "gesamt" ? (istEvent() ? "ohne" : "gesamt") : fz.platzArt === "klasse" && fz.multi && fz.klassen.length > 1 ? "klasse" : "ohne");
  const platzSumme = (fz) => fz.klassen.reduce((t, k) => t + (Number(fz.plaetze[k]) || 0), 0);
  // Fehlt die gemeinsame Zahl, geht -1 raus: Der Server lehnt das ab, statt still ohne Grenze zu speichern.
  const plaetzeWerte = (fz, fk) => {
    const art = platzArt(fz);
    return { startplaetze: art === "gesamt" ? Number(fz.gesamt) || -1 : 0, klassenPlaetze: art === "klasse" ? Object.fromEntries(fk.filter((k) => Number(fz.plaetze[k]) > 0).map((k) => [k, Number(fz.plaetze[k])])) : {} };
  };
  function plaetzeHtml(fz) {
    const event = istEvent(), mehrere = fz.multi && fz.klassen.length > 1, art = platzArt(fz);
    const karten = [
      ...(event ? [] : [["gesamt", mehrere ? "Gemeinsam für alle Klassen" : "Feste Zahl", mehrere ? "Eine Zahl für die ganze Season, die Klasse ist egal" : "Eine Zahl für die ganze Season"]]),
      ...(mehrere ? [["klasse", "Je Klasse", "Jede Klasse hat eigene Plätze und eine eigene Warteliste"]] : []),
      ["ohne", "Ohne Grenze", "Nur die Startplätze der einzelnen Rennen zählen"],
    ];
    const felder = art === "gesamt"
      ? `<div class="a-felder">${zahlWahl("startplaetze", fz.gesamt, "Plätze insgesamt", [[40, "40"], [50, "50"], [60, "60"]], 'min="1" max="200" data-platz="gesamt"')}</div><p class="a-hinweis">Es zählt nur die Reihenfolge der Anmeldung. Wer danach kommt, steht auf der Warteliste und rückt automatisch nach.</p>`
      : art === "klasse"
        ? `<div class="a-felder">${fz.klassen.map((k) => `<div class="a-feld"><label>${esc(k)}</label><input type="number" min="1" max="200" step="1" data-platz="klasse" data-klasse="${esc(k)}" value="${esc(fz.plaetze[k] ?? "")}" placeholder="Ohne Grenze" aria-label="Plätze in der Klasse ${esc(k)}"></div>`).join("")}</div><p class="a-hinweis">Ist eine Klasse voll, kommen weitere Fahrer auf ihre Warteliste und rücken nach. Ein leeres Feld heißt: keine Grenze für diese Klasse.</p>`
        : `<p class="a-hinweis">${event ? "Wie viele starten, trägst du beim Rennen ein." : "Für die Season kann sich jeder anmelden. Wie viele je Rennen starten, trägst du beim Rennen ein."}</p>`;
    return `${karten.length > 1 ? wahlKarten("platzArt", art, karten) : ""}${felder}`;
  }
  function plaetzeZeichnen() {
    const ziel = document.getElementById("s-plaetze");
    if (ziel && form && form.fz) ziel.innerHTML = plaetzeHtml(form.fz);
  }
  function fzZeichnen() {
    const fz = form && form.fz, kopf = document.getElementById("fz-kopf");
    if (!fz || !kopf) return;
    // Nach dem Neuzeichnen bleibt der Tastatur-Fokus auf derselben Kachel
    const a = document.activeElement, merke = a && a.dataset && a.dataset.fz && a.closest("#s-fz") ? [a.dataset.fz, a.dataset.wert, (a.closest("[id]") || {}).id] : null;
    kopf.innerHTML = fzKopfHtml(fz);
    document.getElementById("fz-klassen").innerHTML = fzKlassenHtml(fz);
    document.getElementById("fz-mehr").hidden = fz.frei;
    plaetzeZeichnen();
    document.getElementById("fz-treffer").innerHTML = fzTrefferHtml(fz);
    if (merke) { const z = [...document.querySelectorAll(`#${merke[2]} [data-fz="${merke[0]}"]`)].find((x) => x.dataset.wert === merke[1]); if (z) z.focus({ preventScroll: true }); }
  }
  function fzFeld(w) {
    if (!form.fz) form.fz = fzStand(w);
    const fz = form.fz;
    return `<div id="s-fz"><div id="fz-kopf" class="a-felder unten">${fzKopfHtml(fz)}</div><div id="fz-klassen" class="a-autoklassen">${fzKlassenHtml(fz)}</div>
      <div id="fz-mehr" class="a-felder"${fz.frei ? " hidden" : ""}>
        <div class="a-feld breit"><label for="fz-suche">Anderes Auto suchen</label><input id="fz-suche" type="search" autocomplete="off" placeholder="Name aus iRacing" value="${esc(fzSuche)}"><div id="fz-treffer" class="a-autos">${fzTrefferHtml(fz)}</div></div>
        <label class="a-check breit"><input type="checkbox" data-fz-feld="auto"${fz.auto ? " checked" : ""}> Neue Autos dieser Klassen automatisch aufnehmen, solange Platz ist</label>
        <small class="a-hinweis breit">Wer schon gemeldet ist, behält sein Auto, auch wenn du es hier sperrst.</small>
      </div></div>`;
  }
  function fzKlick(b) {
    const fz = form && form.fz, art = b.dataset.fz, wert = b.dataset.wert;
    if (!fz) return;
    if (art === "laden") return fzLaden();
    fz.beruehrt = true; fz.hinweis = "";
    if (art === "modus") {
      fz.frei = wert === "frei";
      // Erste Auswahl nach „Freie Fahrzeugwahl“: Klassen ohne eine einzige Entscheidung starten mit allen Autos
      if (!fz.frei) for (const k of fz.klassen) {
        if ([...fz.an.values(), ...fz.aus.values()].some((n) => fzKlasseVon(fz, n) === k)) continue;
        if (fahrzeugListe) fzFuellen(fz, k); else fz.fuellen.add(k);
      }
    }
    if (art === "klasse") {
      if (fz.klassen.includes(wert)) {
        const eigene = [...fz.an].filter(([, n]) => fzKlasseVon(fz, n) === wert);
        fz.merk[wert] = new Set(eigene.map(([s]) => s));
        for (const [s] of eigene) fz.an.delete(s);
        fz.klassen = fz.klassen.filter((k) => k !== wert); fz.fuellen.delete(wert);
      } else {
        fz.klassen = [...fz.klassen, wert];
        if (!fz.frei) { if (fahrzeugListe) fzFuellen(fz, wert, fz.merk[wert]); else fz.fuellen.add(wert); }
      }
    }
    if (art === "alle") fzFuellen(fz, wert);
    if (art === "keine") for (const n of fzAutos(fz, wert)) { fz.an.delete(klein(n)); if (!veraltet(n)) fz.aus.set(klein(n), n); }
    if (art === "auto") {
      const s = klein(wert);
      if (fz.an.has(s)) { fz.an.delete(s); fz.hand.delete(s); if (fzKlasseVon(fz, wert)) fz.aus.set(s, wert); }
      else if (fz.an.size >= MAX_JE_RENNEN) fz.hinweis = `Alle ${MAX_JE_RENNEN} Plätze sind belegt. Sperre zuerst ein anderes Auto.`;
      else { fz.an.set(s, wert); fz.aus.delete(s); if (veraltet(wert) || !inGarage(wert) || !fzKlasseVon(fz, wert)) fz.hand.set(s, wert); if (b.closest("#fz-treffer")) { fzSuche = ""; document.getElementById("fz-suche").value = ""; } }
    }
    fzZeichnen();
    // Der Hinweis steht oben am Zähler. Liegt der außerhalb des Bildes, kurz auch am Knopf zeigen.
    if (fz.hinweis) { const st = document.querySelector("#s-fz .a-auto-stand"); if (st && st.getBoundingClientRect().top < 0) st.scrollIntoView({ block: "center" }); }
  }
  // Werte fürs Speichern. Wurde nichts angefasst, gehen die gespeicherten Werte unverändert zurück.
  function fzWerte(fz, w) {
    const fk = fz.multi ? fz.klassen : [];
    const basis = { fahrzeugklassen: fk, ...plaetzeWerte(fz, fk), modelleKlassen: [], modelle: [], modelleZusatz: [], modelleAusschluss: [] };
    if (!fz.beruehrt) return { fahrzeugklassen: w.fahrzeugklassen || [], ...plaetzeWerte(fz, w.fahrzeugklassen || []), modelleKlassen: w.modelleKlassen || [], modelle: w.modelle || [], modelleZusatz: w.modelleZusatz || [], modelleAusschluss: w.modelleAusschluss || [] };
    if (fz.frei) return basis;
    const klassen = fz.auto ? fz.klassen.map(autoKlasse).filter(Boolean) : [];
    const an = [...fz.an.values()];
    if (!klassen.length) return { ...basis, modelle: an };
    const zusatz = an.filter((n) => (fahrzeugListe ? !autoKlasse(fzKlasseVon(fz, n)) || veraltet(n) || !inGarage(n) : fz.hand.has(klein(n)) || !fzKlasseVon(fz, n)));
    // Gesperrt ist jede ausgeschaltete Kachel. Ein neues Auto wartet nur weiter, wenn die Liste voll ist, sonst käme es beim Speichern von selbst dazu.
    const aus = new Map([...fz.aus].filter(([s, n]) => !fz.an.has(s) && fzKlasseVon(fz, n)));
    for (const k of fz.klassen) for (const n of fzAutos(fz, k)) if (!fz.an.has(klein(n)) && !(fz.neu.has(klein(n)) && !fz.aus.has(klein(n)) && fz.an.size >= MAX_JE_RENNEN)) aus.set(klein(n), n);
    return { ...basis, modelleKlassen: klassen, modelle: an, modelleZusatz: zusatz, modelleAusschluss: sortiert([...aus.values()]), ...(fahrzeugListe ? { modelleWahl: an } : {}) };
  }
  // Zahl der erlaubten Autos für die Checkliste; null, solange eine Klasse noch auf die Liste aus Garage 61 wartet
  const fzZahl = (fz) => (fz.frei ? 0 : fz.fuellen.size ? null : fz.an.size);

  // Plätze je Klasse einer Season (nur bei mehreren Klassen); summe nur, wenn jede Klasse begrenzt ist
  function klassenGrenzen(s) {
    const kl = (s && s.fahrzeugklassen) || [];
    const kp = (kl.length > 1 && s.klassenPlaetze) || {};
    const begrenzt = kl.filter((k) => kp[k] > 0);
    const teil = begrenzt.reduce((t, k) => t + kp[k], 0);
    return { begrenzt: begrenzt.length, alle: kl.length, teil, summe: begrenzt.length && begrenzt.length === kl.length ? teil : null };
  }
  // Startplätze für ein neues Rennen: Platzzahl der Season, sonst die Summe der Klassen, sonst 40
  const startplaetzeVorschlag = (s) => (s && s.startplaetze) || klassenGrenzen(s).summe || 40;
  // Passen Startplätze und Klassenplätze nicht zusammen? Liefert einen Hinweis oder ""
  function plaetzeAbweichung(s, plaetze) {
    const g = klassenGrenzen(s), season = (s && s.startplaetze) || 0;
    if (season && plaetze && plaetze < season) return `Die Season hat ${season} Plätze, das Rennen nur ${plaetze}. Nicht jeder aus der Season bekommt einen Startplatz.`;
    if (season && plaetze > season) return `Die Season hat ${season} Plätze, das Rennen ${plaetze}. Es starten trotzdem höchstens ${season}, der Rest bleibt auf der Warteliste.`;
    if (!plaetze || !g.begrenzt) return "";
    if (g.summe !== null && plaetze < g.summe) return `Die Klassen erlauben zusammen ${g.summe} Fahrer, das Rennen hat nur ${plaetze} Startplätze. Nicht jede Klasse kann voll werden.`;
    if (g.summe !== null && plaetze > g.summe) return `Die Klassen erlauben zusammen nur ${g.summe} Fahrer, ${plaetze - g.summe} der ${plaetze} Startplätze bleiben leer.`;
    if (g.summe === null && g.teil >= plaetze) return `Die begrenzten Klassen allein füllen schon alle ${plaetze} Startplätze, für die übrigen Klassen bleibt nichts.`;
    return "";
  }
  // Checkliste unter dem Season-Formular: was fehlt (rot), was freiwillig ist (gelb), was passt (grün)
  function serienCheck() {
    const f = document.getElementById("f-serie");
    const ziel = document.getElementById("a-serie-check");
    if (!f || !ziel) return;
    const el = f.elements;
    const wert = (n) => (el[n] ? String(el[n].value || "").trim() : "");
    const event = wert("typ") === "event";
    const ohneKlassen = wert("einstufungArt") === "keine";
    const klassenText = (document.querySelector("#a-klassen-check .a-hinweis") || {}).textContent || "";
    const fz = form.fz, fk = fz.multi ? fz.klassen.length : 0;
    const modelle = fzZahl(fz);
    const leer = fz.frei || modelle === null || (form.id && !fz.beruehrt) ? [] : fz.klassen.filter((k) => ![...fz.an.values()].some((n) => fzKlasseVon(fz, n) === k) && (autoKlasse(k) || !modelle));
    const gesamt = Number(wert("rennenGesamt")), gewertet = Number(wert("gewerteteRennen"));
    const punkte = wert("punkte").split(/[\s,;]+/).filter(Boolean).length;
    const pruefungen = [
      ["Name", wert("name") ? "ok" : "fehlt", wert("name") || "Bitte einen Namen eintragen"],
      ["Kategorie", "ok", (window.LigaKarte.KATEGORIEN[wert("kategorie")] || "Sports Car")],
      ...(event ? [] : [["Rennen", gesamt >= 1 && gewertet >= 1 && gewertet <= gesamt ? "ok" : "fehlt", gesamt >= 1 && gewertet >= 1 && gewertet <= gesamt ? `${gewertet} von ${gesamt} gewertet` : "Gewertete Rennen müssen zwischen 1 und Rennen gesamt liegen"]]),
      ["Klassen", ohneKlassen ? "ok" : /lückenlos/.test(klassenText) ? "ok" : "fehlt", ohneKlassen ? "Keine Klassen, eine gemeinsame Wertung" : klassenText || "Bitte Klassen prüfen"],
      ...(wert("kategorie") === "Formula" && !ohneKlassen && wert("einstufungArt") !== "sichtung" ? [["Formula-iRating", "info", "Fahrer brauchen für die Anmeldung ihr Formula-iRating im Profil"]] : []),
      ["Fahrzeugklassen", "ok", fk > 1 ? `${fk} Klassen, Multiclass` : fk === 1 ? "Eine Klasse" : "Keine Multiclass"],
      ["Fahrzeuge", modelle === null ? "info" : modelle > MAX_JE_RENNEN || leer.length ? "fehlt" : modelle ? "ok" : "frei", modelle === null ? "Ganze Klassen, die Zahl steht nach dem Speichern fest" : modelle > MAX_JE_RENNEN ? `${modelle} erlaubt, iRacing lässt nur ${MAX_JE_RENNEN} je Rennen zu` : leer.length ? `Noch kein Auto erlaubt in: ${leer.join(", ")}` : modelle ? `${modelle} erlaubte Fahrzeuge` : "Keine Fahrzeugliste, jeder fährt, was erlaubt ist"],
      ...(platzArt(fz) === "gesamt" ? [["Startplätze", Number(fz.gesamt) > 0 ? "ok" : "fehlt", Number(fz.gesamt) > 0 ? `${fz.gesamt} Plätze für die ganze Season, danach Warteliste` : "Bitte die Zahl der Plätze eintragen"]] : []),
      ...(event ? [] : [["Punkte", punkte ? "ok" : "fehlt", punkte ? `${punkte} Plätze mit Punkten` : "Bitte eine Punktetabelle eintragen oder eine Vorlage wählen"]]),
      ["Briefing-Vorlage", wert("briefingVorlage") ? "ok" : "frei", wert("briefingVorlage") ? "Wird in jedes neue Rennen übernommen" : "Leer, Briefings schreibt ihr je Rennen"],
      ["Streaming", wert("streamArt") !== "ja" ? "frei" : wert("uebertragung") ? "ok" : "fehlt", wert("streamArt") !== "ja" ? "Kein Stream" : wert("uebertragung") || "Bitte den Link zum Kanal eintragen"],
      ["Status", wert("status") === "geplant" ? "info" : "ok", wert("status") === "geplant" ? "Geplant: Die Anmeldung bleibt geschlossen, bis ihr sie öffnet" : ({ anmeldung: "Anmeldung offen", laeuft: "Läuft", beendet: "Beendet" })[wert("status")] || wert("status")],
    ];
    const zeichen = { ok: "✓", fehlt: "!", frei: "○", info: "i" };
    // Jeder Punkt führt zu seinem Abschnitt; fehlt dort etwas, bekommt die Kopfzeile des Abschnitts eine Markierung.
    const teilVon = { Name: "grund", Kategorie: "grund", Rennen: "rennen", Klassen: "klassen", "Formula-iRating": "klassen", Fahrzeugklassen: "fahrzeuge", Fahrzeuge: "fahrzeuge", Startplätze: "plaetze", Punkte: "punkte", "Briefing-Vorlage": "briefing", Streaming: "streaming", Status: "anmeldung" };
    ziel.innerHTML = pruefungen.map(([t, art, text]) => `<li class="${art}"><button type="button" data-teil-zeigen="${teilVon[t] || "grund"}"><b aria-hidden="true">${zeichen[art]}</b><span><strong>${esc(t)}</strong> ${esc(text)}</span></button></li>`).join("");
    const fehlend = new Set(pruefungen.filter(([, art]) => art === "fehlt").map(([t]) => teilVon[t]));
    f.querySelectorAll("details[data-teil]").forEach((x) => x.classList.toggle("fehlt", fehlend.has(x.dataset.teil)));
    serienKurz(f);
  }

  // Season-Formular in Klapp-Abschnitten: Kopfzeile mit Kurzfassung der Werte, aufgeklappt wird nur, was man gerade braucht.
  // Welche Abschnitte offen sind, merkt sich form.offen, damit ein Neuzeichnen (etwa nach einem Fehler) nichts zuklappt.
  const SERIE_TEILE = ["grund", "anmeldung", "rennen", "fahrzeuge", "plaetze", "klassen", "punkte", "briefing", "streaming", "extras"];
  function serieTeil(nr, id, titel, inhalt, hinweis) {
    const offen = (form.offen || []).includes(id);
    return `<details class="a-abschnitt a-klapp" data-teil="${id}"${offen ? " open" : ""}><summary><span>${nr}</span><b>${esc(titel)}</b><small data-zus="${id}"></small></summary><div class="a-klapp-inhalt">${hinweis ? `<p class="a-hinweis">${esc(hinweis)}</p>` : ""}${inhalt}</div></details>`;
  }
  // Kurzfassung je Abschnitt, steht zugeklappt in der Kopfzeile
  function serienKurz(f) {
    f.querySelectorAll("[data-setze]").forEach((b) => b.setAttribute("aria-pressed", String(b.closest(".a-zahlwahl").querySelector("input").value === b.dataset.setze)));
    const el = f.elements;
    const an = (n) => !!(el[n] && el[n].checked);
    const streicher = document.getElementById("s-streicher"), weg = Number(f.elements.rennenGesamt.value) - Number(f.elements.gewerteteRennen.value);
    if (streicher) streicher.textContent = weg > 0 ? `${weg === 1 ? "Das schlechteste Ergebnis" : `Die ${weg} schlechtesten Ergebnisse`} jedes Fahrers ${weg === 1 ? "wird" : "werden"} gestrichen${an("nachReglement") ? ", aber erst am Saisonende. Disqualifikationen und Rennsperren lassen sich nicht streichen" : ""}.` : weg < 0 ? "Es können nicht mehr Rennen gewertet werden, als gefahren werden." : "Alle Rennen zählen, es gibt kein Streichergebnis.";
    const wert = (n) => (el[n] ? String(el[n].value || "").trim() : "");
    const event = wert("typ") === "event";
    const text = (s) => (s.options ? (s.options[s.selectedIndex] || {}).text || "" : (([...s].find((x) => x.checked) || { closest: () => null }).closest("label") || document.createElement("i")).querySelector("b")?.textContent || "");
    const fz = form.fz, autos = fzZahl(fz), art = platzArt(fz);
    const klassen = [...f.querySelectorAll('#a-klassen [name="k_name"]')].map((x) => x.value.trim()).filter(Boolean);
    const punkte = wert("punkte").split(/[\s,;]+/).filter(Boolean);
    const partner = [...f.querySelectorAll('select[name="partnerTitel"], select[name^="pk__"]')].filter((s) => s.value).length;
    const zahlDe = (n) => Number(n).toLocaleString("de-DE");
    const zahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
    const kurz = {
      grund: [wert("name") || "Noch ohne Namen", event ? `Event${wert("eventReihe") ? ` · ${wert("eventReihe")}` : ""}` : wert("saison"), text(el.kategorie)],
      anmeldung: [text(el.status), /^(anmeldung|laeuft)$/.test(wert("status")) && !an("anmeldungOffen") && "Anmeldung gestoppt", an("entwurf") && "Entwurf", an("testlauf") && "Testlauf", !event && wert("discordRolle") && (wert("discordRolle") === "neu" ? `Neue Rolle ${wert("discordRolleNeu") || "ohne Namen"}` : `Rolle ${text(el.discordRolle)}`), !event && an("aufAnfrage") && "Privat", Number(wert("iratingGrenze")) > 0 && /^(Sports_Car|Formula)$/.test(wert("kategorie")) && `Bis ${zahlDe(wert("iratingGrenze"))} iRating`, Number(wert("anmeldeschlussMinuten")) ? `Schluss ${((m) => (m % 1440 === 0 ? `${m / 1440} ${m === 1440 ? "Tag" : "Tage"}` : m % 60 === 0 ? `${m / 60} Std.` : `${m} Min.`))(Number(wert("anmeldeschlussMinuten")))} vor Start` : "Anmeldung bis zum Start"],
      rennen: [!event && `${wert("gewerteteRennen")} von ${wert("rennenGesamt")} gewertet`, `Report-Frist ${wert("reportStunden")} h`, Number(wert("strafpunkteGrenze")) ? `Strafpunkte-Grenze ${wert("strafpunkteGrenze")}` : "Strafpunkte-Grenze aus"],
      streaming: [wert("streamArt") !== "ja" ? "Kein Stream" : wert("uebertragung") ? wert("uebertragung").replace(/^https?:\/\/(www\.)?/, "") : "Link fehlt noch"],
      fahrzeuge: [fz.klassen.length > 1 && fz.multi ? `Multiclass: ${fz.klassen.join(", ")}` : fz.klassen.join(", "), autos ? zahl(autos, "Auto erlaubt", "Autos erlaubt") : fz.frei ? "Freie Fahrzeugwahl" : "", Number(wert("freieWechsel")) ? zahl(Number(wert("freieWechsel")), "freier Wechsel", "freie Wechsel") : ""],
      plaetze: art === "gesamt" ? [Number(fz.gesamt) > 0 ? `${fz.gesamt} Plätze${fz.multi && fz.klassen.length > 1 ? " für alle Klassen zusammen" : ""}` : "Zahl fehlt noch"] : art === "klasse" ? [fz.klassen.map((k) => `${k} ${Number(fz.plaetze[k]) > 0 ? fz.plaetze[k] : "ohne Grenze"}`).join(", "), fz.klassen.every((k) => Number(fz.plaetze[k]) > 0) && `zusammen ${platzSumme(fz)}`] : ["Ohne Grenze"],
      klassen: wert("einstufungArt") === "keine" ? ["Keine Klassen, eine gemeinsame Wertung"] : [text(el.einstufungArt), klassen.length ? `${zahl(klassen.length, "Klasse", "Klassen")}: ${klassen.join(", ")}` : "Noch keine Klasse angelegt"],
      punkte: [an("nachReglement") && "Nach Reglement 1.3.1", punkte.length ? `${punkte.slice(0, 3).join(", ")}${punkte.length > 3 ? " …" : ""} (${zahl(punkte.length, "Platz", "Plätze")})` : "Keine Punkte", Number(wert("bonusPole")) && `Pole +${wert("bonusPole")}`, Number(wert("bonusSchnellsteRunde")) && `Schnellste Runde +${wert("bonusSchnellsteRunde")}`],
      briefing: [wert("briefingVorlage") ? `${wert("briefingVorlage").split("\n").find((z) => z.trim()).replace(/[#*_>`]/g, "").trim().slice(0, 60)}${/\[[^\]]+\]/.test(wert("briefingVorlage")) ? " · enthält noch Platzhalter [ ]" : ""}` : "Leer"],
      extras: [!form.id && "Bild nach dem Speichern", partner ? zahl(partner, "Partner", "Partner") : "Kein Partner"],
    };
    for (const [id, teile] of Object.entries(kurz)) {
      const ziel = f.querySelector(`[data-zus="${id}"]`);
      if (ziel) ziel.textContent = teile.filter(Boolean).join(" · ");
    }
  }

  function serienForm() {
    const w = form.werte;
    if (!form.offen) form.offen = form.id ? [] : ["grund"];
    const farbe = w.farbe || "rot";
    const farben = `<div class="a-feld"><label>Farbe</label><div class="a-farben">${FARBEN.map(([v, t]) => `<label class="s-${v}" title="${t}"><input type="radio" name="farbe" value="${v}"${v === farbe ? " checked" : ""} aria-label="${t}"><i aria-hidden="true"></i></label>`).join("")}</div></div>`;
    const loeschen = form.id ? '<button type="button" class="a-knopf gefahr" data-serie-loeschen="1">Löschen</button>' : "";
    const nurLiga = w.typ === "event" ? " hidden" : "";
    return `<form class="a-karte a-form" id="f-serie" novalidate>
      <div class="a-kartenkopf"><h2>${form.id ? `${esc(w.name)} bearbeiten` : w.typ === "event" ? "Neues Event" : "Neue Season"}</h2>${form.id ? statusChip(w.status) : ""}<span class="a-klapp-alle"><button type="button" class="a-knopf zweit klein" data-teile="auf">Alle aufklappen</button><button type="button" class="a-knopf zweit klein" data-teile="zu">Alle zuklappen</button></span></div>
      <p class="a-hinweis">Tippe auf einen Abschnitt, um ihn aufzuklappen. Die graue Zeile zeigt, was gerade eingestellt ist.</p>
      <div class="a-klapp-liste">
      ${serieTeil(1, "grund", "Grundlagen", `${wahlKarten("typ", w.typ, [["liga", "Season", "Mehrere Rennen mit Punkten und Tabelle"], ["event", "Event", "Ein einzelnes Rennen, es zählt die Platzierung"]])}
      <div class="a-felder unten">
        <div class="a-feld zweispaltig"><label>Name</label>${eingabe("name", w.name, 'maxlength="60"')}</div>
        <div class="a-feld" data-nur-event${w.typ === "event" ? "" : " hidden"}><label>Eventreihe</label>${eingabe("eventReihe", w.eventReihe || "", 'maxlength="60" list="a-eventreihen" autocomplete="off" placeholder="z. B. 6h Nürburgring"')}<datalist id="a-eventreihen">${[...new Set(d.serien.map((s) => s.eventReihe).filter(Boolean))].map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist></div>
        <div class="a-feld" data-nur-liga${nurLiga}><label>Saison</label>${eingabe("saison", w.saison, 'maxlength="40" placeholder="Saison 1"')}</div>
        ${farben}
        <div class="a-feld breit"><label>iRacing-Kategorie</label>${wahlKarten("kategorie", w.kategorie, [["Sports_Car", "Sports Car"], ["Formula", "Formula"], ["Oval", "Oval"], ["Dirt_Road", "Dirt Road"], ["Dirt_Oval", "Dirt Oval"]]).replace("a-wahl", "a-wahl kurz")}</div>
        ${feld("Beschreibung", `<textarea name="beschreibung" maxlength="400" style="min-height:60px">${esc(w.beschreibung)}</textarea>`, true)}
      </div>`)}
      ${serieTeil(2, "anmeldung", "Anmeldung und Sichtbarkeit", `${wahlKarten("status", w.status, [["geplant", "Geplant", "Sichtbar, Anmeldung noch zu"], ["anmeldung", "Anmeldung", "Fahrer können sich anmelden"], ["laeuft", "Läuft", "Kommt mit dem ersten Rennen von selbst"], ["beendet", "Beendet", "Wandert ins Archiv"]])}
      <div class="a-schalter-liste">
        <div id="s-anmeldung-offen"${/^(anmeldung|laeuft)$/.test(w.status) ? "" : " hidden"}>${schalter("anmeldungOffen", w.anmeldungOffen !== false, "Anmeldung offen", "Ausschalten stoppt neue Anmeldungen, auch während die Season läuft")}</div>
        ${schalter("entwurf", w.entwurf, "Entwurf", "Nur die Rennleitung sieht die Season, nicht die Liga-Seite, der Fahrerbereich oder Discord")}
        ${schalter("testlauf", w.testlauf, "Testlauf", "Zum Beispiel ein Pre-Test: zählt nicht für Abzeichen und nicht als erste Season der Liga")}
        <div data-nur-liga${nurLiga}>${schalter("tippspiel", !w.ohneTippspiel, "Tippspiel", "Fahrer und Zuschauer tippen unter /tippspiel das Podium jeder Wertung")}</div>
        <div data-nur-liga${nurLiga}>${schalter("aufAnfrage", w.aufAnfrage, "Private Season", "Anmeldung nur auf Anfrage, ihr gebt jeden Fahrer frei. Gäste gibt es dann nicht", 'id="s-auf-anfrage"')}</div>
      </div>
      <div data-nur-liga${nurLiga}>
      <div class="a-felder" id="s-voraussetzungen"${w.aufAnfrage ? "" : " hidden"}>${feld("Voraussetzungen (öffentlich sichtbar, leer lassen ohne)", `<textarea name="voraussetzungen" maxlength="400" style="min-height:60px" placeholder="z. B. iRating ab 1.500, Teilnahme am Pre-Test">${esc(w.voraussetzungen || "")}</textarea>`, true)}</div>
      </div>
      <div class="a-felder zwei">${zahlWahl("anmeldeschlussMinuten", w.anmeldeschlussMinuten, "Anmeldeschluss in Minuten vor dem Start", [[0, "Zum Start"], [30, "30 Min."], [60, "1 Std."], [1440, "1 Tag"]])}
        ${zahlWahl("iratingGrenze", w.iratingGrenze || 0, "iRating höchstens", [[0, "Ohne Grenze"], [4000, "4.000"], [5500, "5.500"]], 'min="0" max="20000" step="1"')}</div>
      <p class="a-hinweis">Wer mehr iRating im Profil hat, kann sich nicht anmelden. Es zählt der Wert bei der Anmeldung, danach darf er steigen. Gäste prüft ihr selbst. Gilt für Sports Car und Formula, bei Oval und Dirt gibt es kein iRating im Profil.</p>
      <div data-nur-liga${nurLiga}><div class="a-felder unten">
        <div class="a-feld"><label for="s-discord-rolle">Discord-Rolle der Season</label><select name="discordRolle" id="s-discord-rolle">${rollenOptionen(w.discordRolle || "")}</select></div>
        <div class="a-feld" id="s-rolle-neu"${w.discordRolle === "neu" ? "" : " hidden"}><label for="s-rolle-name">Name der neuen Rolle</label>${eingabe("discordRolleNeu", w.discordRolleNeu || "", 'id="s-rolle-name" maxlength="40" placeholder="z. B. GT S1" autocomplete="off"')}</div>
      </div><p class="a-hinweis">Wer sich für die Season anmeldet, bekommt die Rolle in Discord automatisch, beim Abmelden ist sie wieder weg. Nach dem Saisonende bleibt sie. Zur Auswahl stehen nur Rollen ohne Rechte. <span id="s-rollen-fehler">${esc(rollenHinweis())}</span></p></div>`)}
      ${serieTeil(3, "rennen", "Rennen und Fristen", `<div class="a-felder" data-nur-liga${nurLiga}>
        <div class="a-feld"><label>Rennen gesamt</label>${eingabe("rennenGesamt", w.rennenGesamt, 'type="number" min="1"')}</div>
        <div class="a-feld"><label>Gewertete Rennen</label>${eingabe("gewerteteRennen", w.gewerteteRennen, 'type="number" min="1"')}</div>
        <p class="a-hinweis breit" id="s-streicher"></p>
      </div>
      <div class="a-felder zwei">
        ${zahlWahl("reportStunden", w.reportStunden ?? 24, "Report-Frist in Stunden nach dem Rennen", [[24, "24 Std."], [48, "48 Std."], [72, "72 Std."]], 'min="1"')}
        ${zahlWahl("strafpunkteGrenze", w.strafpunkteGrenze ?? 0, "Strafpunkte-Grenze", [[0, "Aus"], [8, "8"], [10, "10"], [12, "12"]])}
        ${eingabe("einspruchStunden", w.einspruchStunden ?? 48, 'type="hidden"')}
      </div>`, "Das gilt für die ganze Season. Termin, Strecke, Uhrzeit und Ablauf trägst du danach bei den Rennen ein.")}
      ${serieTeil(4, "fahrzeuge", "Fahrzeuge", `${fzFeld(w)}
      <div class="a-felder">
        ${zahlWahl("freieWechsel", w.freieWechsel ?? 0, "Freie Fahrzeugwechsel je Fahrer", [[0, "Keine"], [1, "1"], [2, "2"], [3, "3"]], 'min="0" max="10"')}
      </div><p class="a-hinweis">Mit ausgewählten Autos meldet jeder Fahrer bei der Anmeldung sein Modell. Weitere Wechsel als die freien nur mit eurer Zustimmung. Fährt jemand ein anderes Auto als gemeldet, erscheint das nach dem Einlesen im Cockpit.</p>`)}
      ${serieTeil(5, "plaetze", "Startplätze", `<div id="s-plaetze" class="a-spalte">${plaetzeHtml(form.fz)}</div>`)}
      ${serieTeil(6, "klassen", "Klasseneinteilung", `${wahlKarten("einstufungArt", w.ohneKlassen ? "keine" : w.einstufungArt || "irating", [["irating", "Nach iRating", "Das iRating aus dem Profil entscheidet"], ["sichtung", "Nach Sichtung", "Rundenzeiten aus Garage 61 entscheiden"], ["keine", "Keine Klassen", "Alle fahren in einer Wertung, bei Multiclass je Fahrzeugklasse"]])}
        <div class="a-spalte" id="a-klassen-bereich"${w.ohneKlassen ? " hidden" : ""}><div class="a-leiste"><span class="a-beschriftung">Vorlage</span>${KLASSEN_VORLAGEN.map(([t], i) => `<button type="button" class="a-knopf zweit klein" data-klassen-vorlage="${i}">${esc(t)}</button>`).join("")}</div><div class="a-klassen-kopf"><span>Name</span><span>Farbe</span><span>iRating von</span><span>iRating bis</span><span></span></div><div class="a-klassen" id="a-klassen">${w.klassen.map(klasseZeile).join("")}</div><div><button type="button" class="a-knopf zweit klein" data-klasse-neu="1">Klasse hinzufügen</button></div><div id="a-klassen-check"></div>
          <p class="a-hinweis" data-nur-sichtung${w.einstufungArt === "sichtung" ? "" : " hidden"}>Zeitraum, Strecken, Runden, Wertung, Pace-Grenzen und Steckbrief richtest du nach dem Speichern im Menüpunkt „Sichtung“ ein. Wer nicht alle Strecken abgibt, wird nach den iRating-Grenzen oben eingestuft.</p></div>`)}
      <div data-nur-liga${nurLiga}>${serieTeil(7, "punkte", "Punkte", `<div class="a-leiste"><span class="a-beschriftung">Vorlage</span>${PUNKTE_VORLAGEN.map(([t], i) => `<button type="button" class="a-knopf zweit klein" data-punkte-vorlage="${i}">${esc(t)}</button>`).join("")}</div>
      <div class="a-schalter-liste">${schalter("nachReglement", w.nachReglement, "Wertung nach Reglement 1.3.1", "Eigene Punkte in der Gesamtwertung, das schlechteste Rennen fällt erst am Saisonende weg, Strafpunkte kosten keine Meisterschaftspunkte", 'id="s-reglement"')}</div>
      <h4 class="a-klapp-unter">Punkte in den Klassen, zum Beispiel PRO und AM</h4><input type="hidden" name="punkte" value="${esc(w.punkte.join(", "))}"><div class="a-punkte" id="s-punkte">${punkteHtml(w.punkte)}</div>
      <div class="a-spalte" data-nur-reglement${w.nachReglement ? "" : " hidden"}><h4 class="a-klapp-unter">Punkte in der Gesamtwertung</h4><input type="hidden" name="punkteGesamt" value="${esc((w.punkteGesamt || []).join(", "))}"><div class="a-punkte" id="s-punkteGesamt">${punkteHtml(w.punkteGesamt || [], "punkteGesamt")}</div><p class="a-hinweis">Je Fahrzeugklasse eine Gesamtwertung über alle Fahrer. Pole und schnellste Runde zählen hier nicht.</p></div>
      <h4 class="a-klapp-unter">Zusatzpunkte in den Klassen</h4><div class="a-felder unten">
        ${feld("Jeder Platz danach", eingabe("punkteDanach", w.punkteDanach, 'type="number" min="0"'))}
        ${feld("Pole-Position", eingabe("bonusPole", w.bonusPole, 'type="number" min="0"'))}
        ${feld("Schnellste Runde", eingabe("bonusSchnellsteRunde", w.bonusSchnellsteRunde, 'type="number" min="0"'))}
      </div>
      <h4 class="a-klapp-unter">Wann gibt es Punkte?</h4><div class="a-felder unten">
        ${feld("Mindestrunden (% der Siegerrunden)", eingabe("mindestRundenProzent", w.mindestRundenProzent, 'type="number" min="0" max="100"'))}
        <div class="a-feld"><label id="s-mindest-text">${esc(mindestText(w.nachReglement))}</label>${eingabe("mindestStarter", w.mindestStarter ?? 5, 'type="number" min="0"')}</div>
        ${feld("Bei verkürztem Rennen (% der Punkte)", eingabe("punkteVerkuerztProzent", w.punkteVerkuerztProzent ?? 50, 'type="number" min="0" max="100"'))}
      </div>`)}</div>
      ${serieTeil(8, "briefing", "Briefing-Vorlage", `<textarea name="briefingVorlage" maxlength="10000" placeholder="Wird bei jedem neuen Rennen automatisch eingefügt">${esc(w.briefingVorlage || "")}</textarea>`, "Der Text steht automatisch in jedem neuen Rennen und lässt sich dort anpassen. Bereits angelegte Rennen bleiben unverändert. Markdown ist möglich.")}
      ${serieTeil(9, "streaming", "Streaming", `${wahlKarten("streamArt", w.uebertragung ? "ja" : "nein", [["nein", "Kein Stream", "Die Rennen werden nicht übertragen"], ["ja", "Mit Stream", "Auf Twitch oder YouTube"]])}
        <div id="s-stream"${w.uebertragung ? "" : " hidden"}>${feld("Link zum Kanal", eingabe("uebertragung", w.uebertragung || "", 'maxlength="150" placeholder="https://www.twitch.tv/…" autocomplete="off"'), true)}</div>`, "Gilt für alle Rennen. Einen anderen Link, keinen Stream oder die Kommentatoren trägst du beim einzelnen Rennen ein.")}
      ${serieTeil(10, "extras", "Bild und Partner", `<h4 class="a-klapp-unter">Bild der Serie</h4>${form.id ? bildFeld(form.id) : '<p class="a-hinweis">Ein eigenes Bild kannst du hinzufügen, sobald die Serie gespeichert ist.</p>'}
        <h4 class="a-klapp-unter">Partner</h4><p class="a-hinweis">Erscheint auf der Serienkarte, im Kopf der Serienseite und an der Tabelle der jeweiligen Klasse. Neue Klassen bekommen ihren Partner nach dem Speichern.</p>${(d.partner || []).length ? `<div class="a-felder unten">
        ${feld("Partner dieser Season („Season supported by“)", partnerAuswahl("partnerTitel", w.partnerTitel))}
        ${w.ohneKlassen ? "" : (w.klassen || []).filter((k) => k.name).map((k) => feld(`Klassenpartner ${k.name}`, partnerAuswahl(`pk__${k.name}`, (w.partnerKlassen || {})[k.id] || (w.partnerKlassen || {})[k.name] || ""))).join("")}
      </div>` : '<p class="a-leer">Noch keine Partner angelegt. Das geht unter „Partner“.</p>'}`)}
      </div>
      <section class="a-checkliste" aria-live="polite"><h3>Vor dem Speichern</h3><ul id="a-serie-check"></ul></section>
      ${formLeiste("Serie speichern", loeschen)}
    </form>`;
  }

  // Pfeile zum Umsortieren innerhalb der angezeigten Liste (Seasons, Events oder Archiv).
  function serieKarte(s, i, liste) {
    const pfeile = liste && liste.length > 1 ? `<span class="a-sortier"><button type="button" class="a-knopf zweit klein" data-serie-schieben="${esc(s.id)}" data-richtung="-1" aria-label="${esc(s.name)} nach vorne"${i === 0 ? " disabled" : ""}>↑</button><button type="button" class="a-knopf zweit klein" data-serie-schieben="${esc(s.id)}" data-richtung="1" aria-label="${esc(s.name)} nach hinten"${i === liste.length - 1 ? " disabled" : ""}>↓</button></span>` : "";
    const eigene = d.rennen.filter((r) => r.serie === s.id).sort(nachTermin);
    const anzahl = eigene.length;
    const anteil = Math.min(100, Math.round((anzahl / Math.max(1, s.rennenGesamt)) * 100));
    const istEvent = s.typ === "event";
    const offen = s.status !== "beendet";
    const termin = eigene[0];
    const info = istEvent
      ? `<p class="a-serie-termin">${termin ? esc([termin.datum ? datumKurz(termin.datum) : "Termin folgt", termin.startzeit && `${termin.startzeit} Uhr`, termin.strecke].filter(Boolean).join(" · ")) : "Noch kein Termin"}</p>`
      : `<div class="a-fortschritt" role="img" aria-label="${anzahl} von ${s.rennenGesamt} Rennen geplant"><i style="width:${anteil}%"></i></div><p class="a-hinweis">${anzahl} von ${s.rennenGesamt} Rennen geplant</p>`;
    const aktionen = istEvent
      ? `${offen ? (termin ? `<button type="button" class="a-knopf zweit klein" data-rennen-bearbeiten="${esc(termin.id)}">Termin bearbeiten</button>` : `<button type="button" class="a-knopf zweit klein" data-termin-neu="${esc(s.id)}">Termin anlegen</button>`) : ""}<button type="button" class="a-knopf zweit klein" data-serie-kopie="${esc(s.id)}">Duplizieren</button>`
      : `${offen ? `<button type="button" class="a-knopf zweit klein" data-planer="${esc(s.id)}">Rennen planen</button>` : ""}<button type="button" class="a-knopf zweit klein" data-serie-kopie="${esc(s.id)}">Neue Season</button>`;
    return `<article class="a-serie s-${esc(s.farbe || "rot")}${s.status === "beendet" ? " beendet" : ""}">
      <div class="a-serie-bild" style="background-image:url('${esc(window.LigaKarte.bildVon(s.id, s.bildVersion))}')" aria-hidden="true"></div>
      <div class="a-serie-inhalt">
        <div class="a-leiste">${istEvent ? '<span class="a-chip gold">★ Event</span>' : '<span class="a-chip hell">Season</span>'}${s.status === "geplant" ? '<span class="a-chip">Geplant</span>' : statusChip(s.status)}${s.anmeldungOffen === false && s.status !== "geplant" ? '<span class="a-chip">Anmeldung zu</span>' : ""}${s.aufAnfrage ? '<span class="a-chip">Privat</span>' : ""}${s.testlauf ? '<span class="a-chip">Testlauf</span>' : ""}${s.entwurf ? '<span class="a-chip gold">Entwurf · nur Rennleitung</span>' : ""}</div>
        <h3>${esc(s.name)}</h3>
        <p class="a-hinweis">${esc([window.LigaKarte.KATEGORIEN[s.kategorie] || "Sports Car", istEvent ? "" : s.saison, s.ohneKlassen ? "Keine Klassen" : `${(s.klassen || []).length} Klassen`, istEvent ? "" : `${s.gewerteteRennen} von ${s.rennenGesamt} Rennen gewertet`].filter(Boolean).join(" · "))}</p>
        ${info}
        <div class="a-leiste">${s.status === "geplant" ? `<button type="button" class="a-knopf klein" data-serie-oeffnen="${esc(s.id)}">Anmeldung öffnen</button>` : ""}<button type="button" class="a-knopf${s.status === "geplant" ? " zweit" : ""} klein" data-serie-bearbeiten="${esc(s.id)}">Bearbeiten</button>${aktionen}<a class="a-knopf zweit klein" href="/liga?serie=${encodeURIComponent(s.id)}">Ansehen</a>${pfeile}</div>
      </div>
    </article>`;
  }

  function serienTab() {
    const aktiv = d.serien.filter((s) => s.status !== "beendet");
    const listen = { liga: aktiv.filter((s) => s.typ !== "event"), event: aktiv.filter((s) => s.typ === "event"), archiv: d.serien.filter((s) => s.status === "beendet") };
    const reiter = [["liga", "Seasons", listen.liga.length], ["event", "Events", listen.event.length], ["archiv", "Archiv", listen.archiv.length], ["bild", "Titelbild", null]];
    const kopf = `<nav class="a-reiter" aria-label="Seasons und Events">${reiter.map(([id, t, n]) => `<button type="button" class="${id === "event" ? "ist-event" : ""}" data-serien-reiter="${id}" aria-pressed="${serienReiter === id}">${t}${n === null ? "" : `<small>${n}</small>`}</button>`).join("")}</nav>`;
    const formular = form && form.art === "serie" ? serienForm() : "";
    if (serienReiter === "bild") return `${kopf}<section class="a-karte"><h2>Titelbild der Liga-Übersicht</h2>${bildFeld("uebersicht")}</section>`;
    const texte = { liga: ["Seasons", "Neue Season", "Noch keine laufende Season. Leg die erste an."], event: ["Events", "Neues Event", "Noch kein Event geplant."], archiv: ["Archiv", "", "Noch nichts beendet."] }[serienReiter];
    const liste = listen[serienReiter];
    return `${kopf}${formular}
      <section class="a-karte"><div class="a-kartenkopf"><h2>${texte[0]}</h2>${texte[1] ? `<button type="button" class="a-knopf" data-serie-neu="${serienReiter}">${texte[1]}</button>` : ""}</div>
      ${liste.length ? `${liste.length > 1 ? '<p class="a-hinweis">Mit ↑ und ↓ legst du fest, in welcher Reihenfolge die Serien auf der Liga-Seite erscheinen.</p>' : ""}<div class="a-serien">${liste.map(serieKarte).join("")}</div>` : `<p class="a-leer">${texte[2]}</p>`}</section>`;
  }

  /* ---------- Rennen ---------- */
  // Ligen laufen über die iRacing-Liga, nur Events und Serien mit ein oder zwei Rennen brauchen eigene Zugangsdaten.
  const brauchtZugang = (s) => !s || s.typ === "event" || !(s.rennenGesamt > 2);
  const rennenWarnungen = (r) => [!r.passwort && brauchtZugang(serieVon(r.serie)) && "Kein Passwort", !r.briefing && "Kein Briefing", !r.strecke && "Keine Strecke"].filter(Boolean);

  // Wetter als feste Auswahl (iRacing-Einstellungen in Worten). Ein älterer, frei eingetippter Wert bleibt als eigene Option erhalten.
  const WETTER = ["Realistisch (dynamisch)", "Dynamisch, trocken", "Dynamisch, Regen möglich", "Fest, sonnig", "Fest, bewölkt", "Fest, Regen"];
  const wetterAuswahl = (wert) => {
    const w = String(wert || "");
    const optionen = [["", "Noch offen"], ...WETTER.map((x) => [x, x]), ...(w && !WETTER.includes(w) ? [[w, `Bisher: ${w}`]] : [])];
    return auswahl("wetter", w, optionen);
  };
  // Dauer: Eingabe in Minuten. Gespeichert wird lesbar („45 min“, „6 h“), so wie die Seite es auch auswertet.
  const minutenAus = (text) => {
    const t = String(text ?? "").toLowerCase().replace(",", ".").trim();
    if (!t) return "";
    let m;
    if ((m = /^(\d+)$/.exec(t))) return +m[1];
    if ((m = /^(\d+)\s*[:.]\s*(\d{1,2})\s*h?/.exec(t))) return +m[1] * 60 + +m[2];
    if ((m = /^(\d+(?:\.\d+)?)\s*h[a-z]*\s*(\d+)?/.exec(t))) return Math.round(+m[1] * 60) + (+m[2] || 0);
    if ((m = /^(\d+)\s*m/.exec(t))) return +m[1];
    return "";
  };
  const alsDauer = (wert) => { const n = Number(wert); return !String(wert ?? "").trim() || !Number.isFinite(n) || n <= 0 ? "" : n >= 120 && n % 60 === 0 ? `${n / 60} h` : `${Math.round(n)} min`; };
  const minutenFeld = (name, titel, wert, platzhalter) => feld(`${titel} (Minuten)`, eingabe(name, minutenAus(wert), `type="number" min="0" max="1440" step="5" inputmode="numeric" placeholder="${platzhalter}"`));
  const ablaufFelder = (w) => `
            ${minutenFeld("training", "Training", w.training, "z. B. 30")}
            ${minutenFeld("qualifying", "Qualifying", w.qualifying, "z. B. 15")}
            ${minutenFeld("renndauer", "Renndauer", w.renndauer, "z. B. 60")}
            ${feld("Wetter", wetterAuswahl(w.wetter))}`;
  // Vor dem Speichern: Minuten zurück in lesbare Dauer
  const dauernSetzen = (w) => { ["training", "qualifying", "renndauer"].forEach((k) => { if (k in w) w[k] = alsDauer(w[k]); }); return w; };

  // Was die Fahrer ohne Angabe am Rennen sehen: Fahrzeugklassen der Season, sonst ihre erlaubten Fahrzeuge (wie auf dem Server)
  const seasonFahrzeuge = (s) => {
    if (!s) return "";
    if ((s.fahrzeugklassen || []).length) return s.fahrzeugklassen.join(", ");
    const m = s.modelle || [];
    return m.length > 3 ? `${m.slice(0, 3).join(", ")} + ${m.length - 3} weitere` : m.join(", ");
  };

  // Checkliste unter dem Rennen-Formular
  function rennenCheck() {
    const f = document.getElementById("f-rennen");
    const ziel = document.getElementById("a-rennen-check");
    if (!f || !ziel) return;
    const wert = (n) => (f.elements[n] ? String(f.elements[n].value || "").trim() : "");
    const s = serieVon(wert("serie"));
    const strecke = wert("strecke");
    const ausBibliothek = strecke && streckeImRennen(strecke);
    const zugang = brauchtZugang(s);
    const pruefungen = [
      ["Titel", wert("titel") ? "ok" : "fehlt", wert("titel") || "Bitte einen Titel eintragen"],
      f.elements.terminOffen && f.elements.terminOffen.checked ? ["Termin", "info", "Termin folgt: ohne Anmeldung, Discord-Event und Erinnerung, bis das Datum steht"] :
      ["Termin", wert("datum") && wert("startzeit") ? "ok" : "fehlt", wert("datum") && wert("startzeit") ? `${datumKurz(wert("datum"))}, ${wert("startzeit")} Uhr` : "Bitte Datum und Serverstart eintragen"],
      ["Strecke", !strecke ? "fehlt" : ausBibliothek ? "ok" : "info", !strecke ? "Bitte eine Strecke wählen" : ausBibliothek ? `${strecke}, mit Streckenkarte aus der Bibliothek` : `${strecke}, nicht in der Bibliothek, also ohne Streckenkarte`],
      (() => {
        const n = Number(wert("plaetze"));
        if (!(n > 0)) return ["Startplätze", "fehlt", "Bitte die Zahl der Startplätze eintragen"];
        const abw = plaetzeAbweichung(s, n);
        return ["Startplätze", abw ? "info" : "ok", abw || `${n} Plätze${klassenGrenzen(s).summe ? ", passend zu den Plätzen je Klasse" : ""}`];
      })(),
      ["Renndauer", wert("renndauer") ? "ok" : "info", wert("renndauer") ? `${alsDauer(wert("renndauer"))}` : "Ohne Angabe rechnet die Seite mit 2 Stunden (Kalender, Überschneidungen, Report-Frist)"],
      ["Ablauf", wert("training") || wert("qualifying") ? "ok" : "frei", [wert("training") && `Training ${alsDauer(wert("training"))}`, wert("qualifying") && `Quali ${alsDauer(wert("qualifying"))}`].filter(Boolean).join(", ") || "Kein Training und kein Qualifying angegeben"],
      ["Wetter", wert("wetter") ? "ok" : "frei", wert("wetter") || "Noch offen"],
      // Fahrzeuge: Abweichung am Rennen, sonst das, was die Fahrer aus der Season sehen
      (() => {
        const eigene = wert("fahrzeuge");
        const ausSeason = seasonFahrzeuge(s);
        return ["Fahrzeuge", eigene || ausSeason ? "ok" : "frei", eigene ? `Abweichend: ${eigene}` : ausSeason ? `Aus der Season: ${ausSeason}` : "Weder hier noch in der Season angegeben"];
      })(),
      ...(zugang ? [["Zugang", wert("server") && wert("passwort") ? "ok" : "info", wert("server") && wert("passwort") ? "Session-Name und Passwort eingetragen" : "Session-Name oder Passwort fehlt, Fahrer sehen dann „Kommt im Discord“"]] : []),
      ["Briefing", wert("briefing") ? "ok" : "info", wert("briefing") ? "Eingetragen, vorläufig oder endgültig stellst du unter „Briefing“ ein" : "Noch kein Briefing"],
      ...(ausBibliothek ? [["Streckenhinweise", wert("streckenHinweise") ? "ok" : "info", wert("streckenHinweise") ? "Eingetragen" : "Für diese Strecke gibt es noch keine Hinweise"]] : []),
      ...(wert("status") === "abgesagt" ? [["Status", "info", "Abgesagt: Gemeldete sehen das Rennen als abgesagt"]] : []),
    ];
    const zeichen = { ok: "✓", fehlt: "!", frei: "○", info: "i" };
    // Jeder Punkt führt zu seinem Abschnitt; fehlt dort etwas, bekommt die Kopfzeile des Abschnitts eine Markierung.
    const teilVon = { Name: "grund", Kategorie: "grund", Rennen: "rennen", Klassen: "klassen", "Formula-iRating": "klassen", Fahrzeugklassen: "fahrzeuge", Fahrzeuge: "fahrzeuge", Punkte: "punkte", "Briefing-Vorlage": "briefing", Streaming: "streaming", Status: "anmeldung" };
    ziel.innerHTML = pruefungen.map(([t, art, text]) => `<li class="${art}"><button type="button" data-teil-zeigen="${teilVon[t] || "grund"}"><b aria-hidden="true">${zeichen[art]}</b><span><strong>${esc(t)}</strong> ${esc(text)}</span></button></li>`).join("");
    const fehlend = new Set(pruefungen.filter(([, art]) => art === "fehlt").map(([t]) => teilVon[t]));
    f.querySelectorAll("details[data-teil]").forEach((x) => x.classList.toggle("fehlt", fehlend.has(x.dataset.teil)));
  }

  // Neues Rennen: Titel, Uhrzeit und Ablauf kommen vom letzten Rennen der Season, Briefing und Plätze aus der Season selbst
  function rennenVorgabe(id) {
    const s = serieVon(id);
    if (!s) return { hinweis: "" };
    const alle = d.rennen.filter((r) => r.serie === id && !r.sichtung), letztes = [...alle].filter((r) => r.status !== "abgesagt").sort(nachTermin).pop();
    const v = { titel: s.typ === "event" ? s.name : `Rennen ${alle.length + 1}`, briefing: s.briefingVorlage || "", plaetze: startplaetzeVorschlag(s), hinweis: "" };
    if (!letztes) return v;
    return { ...v, plaetze: s.startplaetze || klassenGrenzen(s).summe || letztes.plaetze || v.plaetze, startzeit: letztes.startzeit || "20:00", training: letztes.training || "", qualifying: letztes.qualifying || "", renndauer: letztes.renndauer || "", hinweis: `Uhrzeit und Ablauf sind von „${letztes.titel}“ übernommen.` };
  }
  function neuesRennen(serie) {
    const id = serie || serieId || (d.serien[0] || {}).id, { hinweis, ...v } = rennenVorgabe(id);
    return { art: "rennen", id: null, hinweis, werte: { ...NEUES_RENNEN, ...v, serie: id } };
  }

  function rennenForm() {
    const w = form.werte;
    const season = serieVon(w.serie || serieId) || {};
    const uebArt = w.ohneUebertragung ? "keine" : w.uebertragung ? "eigen" : "season";
    const karte = (streckeImRennen(w.strecke) || {});
    return `<form class="a-karte a-form" id="f-rennen" novalidate>
      <div class="a-kartenkopf"><h2>${form.id ? `${esc(w.titel)} bearbeiten` : "Neues Rennen"}</h2></div>
      ${streckenDatalist()}
      <div class="a-rennen-form">
        <div class="a-spalte">
          ${abschnittForm(1, "Termin", `<p class="a-hinweis a-gut" id="r-uebernommen">${esc(form.hinweis || "")}</p><div class="a-felder unten">
            ${feld("Titel", eingabe("titel", w.titel, 'maxlength="80" placeholder="Rennen 1 · Spa"'))}
            ${feld("Serie oder Event", auswahl("serie", w.serie || serieId, d.serien.map((s) => [s.id, s.name])))}
            ${feld("Status", auswahl("status", w.status, [["geplant", "Geplant"], ["abgesagt", "Abgesagt"]]))}
            ${feld("Datum", eingabe("datum", w.datum, `type="date"${w.terminOffen ? " disabled" : ""}`))}
            ${feld("Serverstart, Beginn Training (deutsche Zeit)", eingabe("startzeit", w.startzeit, 'type="time"'))}
            ${feld("Startplätze gesamt", eingabe("plaetze", w.plaetze, 'type="number" min="1" title="Für alle Klassen zusammen, z. B. Boxenplätze der Strecke"'))}
          </div><div class="a-schalter-liste">${schalter("terminOffen", w.terminOffen, "Datum steht noch nicht fest", "Das Rennen erscheint mit Strecke und „Termin folgt“. Anmeldung, Discord-Event und Erinnerung kommen erst mit dem Datum")}${season.typ === "event" ? "" : schalter("ohneGaeste", w.ohneGaeste, "Keine Gaststarter", "Nur Fahrer der Season können starten, zum Beispiel beim Auftakt oder Finale")}</div>${w.sichtung ? '<label class="a-check"><input type="checkbox" name="sichtung" checked> Altes Sichtungsrennen: zählt nicht für die Tabelle. Die Sichtung läuft inzwischen über Garage 61.</label>' : ""}`)}
          ${abschnittForm(2, "Ablauf", `<div class="a-felder unten">
            ${ablaufFelder(w)}
          </div>${schalter("andereAutos", !!w.fahrzeuge, "Andere Fahrzeuge als in der Season", "Nur einschalten, wenn dieses Rennen eine Ausnahme ist. Sonst gelten Klassen und Autos der Season")}
          <div id="r-autos"${w.fahrzeuge ? "" : " hidden"}>${feld("Fahrzeuge in diesem Rennen", eingabe("fahrzeuge", w.fahrzeuge, 'maxlength="80" placeholder="z. B. Mazda MX-5"'), true)}</div>`)}
          ${abschnittForm(3, "Zugang und Briefing", `<div class="a-felder unten">
            ${feld("Session-Name in iRacing", eingabe("server", w.server))}
            ${feld("Session-Passwort", eingabe("passwort", w.passwort, 'autocomplete="off"'))}
            ${feld("Briefing und Renninfos (Markdown)", `<textarea name="briefing" maxlength="10000">${esc(w.briefing)}</textarea>`, true)}
          </div>`, "Session-Name und Passwort braucht es nur bei Events und Serien mit ein oder zwei Rennen, Ligen laufen über die iRacing-Liga. Das Passwort sehen nur Fahrer mit Startplatz und erst ab 1 Stunde vor dem Start, ihr könnt es also schon vorher eintragen. Das Briefing sehen alle angemeldeten Fahrer, und jeder Starter muss es bestätigen. Änderst du es mehr als 24 Stunden vor dem Start, müssen alle neu bestätigen. Danach gelten die Bestätigungen weiter, die Fahrer sehen nur einen Hinweis.")}
        </div>
        <aside class="a-spalte">
          ${abschnittForm(4, "Strecke", `${feld("Strecke", eingabe("strecke", w.strecke, 'maxlength="80" list="a-strecken" id="r-strecke" autocomplete="off" placeholder="Name eintippen"'))}<div id="a-karte-vorschau">${kartenVorschau(karte)}</div><div id="r-hinweise" data-fuer="${esc(karte.id || "")}">${hinweiseFeld(karte)}</div>`, "Strecken aus der Bibliothek bringen Streckenkarte und Streckenhinweise automatisch mit. Die Fahrer sehen die Hinweise unter dem Briefing.")}
          ${abschnittForm(5, "Streaming", `<div id="r-ueb">${wahlKarten("uebArt", uebArt, [["season", "Wie in der Season", season.uebertragung ? season.uebertragung.replace(/^https?:\/\/(www\.)?/, "") : "Dort ist kein Stream eingetragen"], ["eigen", "Eigener Link", "Dieses Rennen läuft woanders"], ["keine", "Kein Stream", "Dieses Rennen wird nicht übertragen"]])}</div>
            <div id="r-ueb-link"${uebArt === "eigen" ? "" : " hidden"}>${feld("Stream-Link (Twitch oder YouTube)", eingabe("uebertragung", w.uebertragung || "", 'maxlength="150" placeholder="https://www.twitch.tv/…"'), true)}</div>
            <div id="r-ueb-wer"${uebArt === "keine" ? " hidden" : ""}>${feld("Broadcaster oder Kommentatoren", eingabe("broadcaster", w.broadcaster || "", 'maxlength="80" placeholder="z. B. Max Muster & Lisa Beispiel"'), true)}</div>`)}
          ${(d.partner || []).length ? abschnittForm(6, "Rennpartner", feld("Partner dieses Rennens („Rennen supported by“)", partnerAuswahl("partnerRennen", w.partnerRennen)), "Erscheint beim nächsten Rennen im Kopf der Serienseite und auf der Rennkarte.") : ""}
        </aside>
      </div>
      <section class="a-checkliste" aria-live="polite"><h3>Vor dem Speichern</h3><ul id="a-rennen-check"></ul></section>
      ${formLeiste("Rennen speichern", form.id ? '<button type="button" class="a-knopf gefahr" data-rennen-loeschen="1">Löschen</button>' : "")}
    </form>`;
  }
  const kartenVorschau = (s) => (s && s.id ? (s.kartenVersion ? `<img class="a-karten-bild" src="${esc(streckeBild(s))}" alt="Streckenkarte ${esc(streckeLabel(s))}">` : '<p class="a-leer">Für diese Strecke gibt es noch keine Karte. Du kannst sie unter „Strecken“ erzeugen oder hochladen.</p>') : '<p class="a-leer">Noch keine Strecke aus der Bibliothek gewählt.</p>');

  // Streckenhinweise direkt im Rennen: gespeichert werden sie an der Strecke, damit jedes Rennen dort dasselbe zeigt.
  // form.hinweise merkt sich Eingaben je Strecke, bis das Rennen gespeichert ist.
  const hinweiseFeld = (s) => {
    if (!s || !s.id) return '<p class="a-hinweis">Streckenhinweise (Eventnotes) kannst du eintragen, sobald eine Strecke aus der Bibliothek gewählt ist. Fehlt sie dort, lege sie unter „Strecken“ an.</p>';
    const eigene = (form.hinweise || {})[s.id], anzahl = d.rennen.filter((r) => r.streckeId === s.id && r.id !== form.id).length;
    return `${feld("Streckenhinweise (Eventnotes, Markdown)", `<textarea name="streckenHinweise" style="min-height:170px" data-strecke="${esc(s.id)}" maxlength="4000" placeholder="**Track Limits:** z. B. Ausgang Kurve 4 und letzte Schikane&#10;&#10;**Boxeneinfahrt:** z. B. durchgezogene Linie nicht überfahren">${esc(eigene ? eigene.text : s.hinweise || "")}</textarea>`, true)}${hinweiseVorschau(eigene ? eigene.text : s.hinweise)}
      <p class="a-hinweis">Die Hinweise gehören zur Strecke und gelten für alle Rennen hier${anzahl ? `, zurzeit auch für ${anzahl} ${anzahl === 1 ? "weiteres" : "weitere"} Rennen` : ""}. Was nur für dieses Rennen gilt, schreibst du ins Briefing.</p>`;
  };

  // Nach Datum und Uhrzeit, Rennen ohne Datum („Termin folgt“) zuletzt
  const nachTermin = (a, b) => (!a.datum - !b.datum) || `${a.datum} ${a.startzeit}`.localeCompare(`${b.datum} ${b.startzeit}`);
  // Kompakte Zeile fürs Cockpit: Datum, Titel, Serie und Strecke, fehlende Angaben als Hinweis. Verschieben, Duplizieren und Löschen gibt es im Reiter „Rennen“.
  function terminKurz(r) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(r.datum || "");
    const s = serieVon(r.serie);
    const warnungen = r.status === "abgesagt" ? [] : rennenWarnungen(r);
    return `<div class="a-termin-kurz ${serienFarbe(r.serie)}"><span class="a-tk-datum">${m ? `<b>${m[3]}</b>${MONATE[+m[2] - 1]}` : "<b>?</b>offen"}</span><span class="a-tk-text"><b>${esc(r.titel)}</b><small>${esc([s ? s.name : "", r.startzeit ? `${r.startzeit} Uhr` : "", r.strecke].filter(Boolean).join(" · "))}</small>${warnungen.length ? `<span class="a-leiste">${warnungen.map((w) => `<span class="a-chip gelb">${esc(w)}</span>`).join("")}</span>` : ""}</span><button type="button" class="a-knopf zweit klein" data-rennen-bearbeiten="${esc(r.id)}">Bearbeiten</button></div>`;
  }

  function terminZeile(r) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(r.datum || "");
    const vorbei = !!r.datum && String(r.datum) < heute();
    const s = serieVon(r.serie);
    const warnungen = vorbei || r.status === "abgesagt" ? [] : rennenWarnungen(r);
    return `<article class="a-termin ${serienFarbe(r.serie)}${vorbei ? " vorbei" : ""}">
      <div class="a-datum${m ? "" : " offen"}"><b>${m ? m[3] : "?"}</b><small>${m ? MONATE[+m[2] - 1] : "Termin folgt"}</small></div>
      <div class="a-termin-karte">${r.streckenBild ? `<img src="${esc(kartenUrl(r.streckenBild))}" alt="" loading="lazy">` : ""}</div>
      <div class="a-termin-text"><b>${esc(r.titel)}</b><small>${esc([s ? s.name : "", r.startzeit ? `${r.startzeit} Uhr` : "", r.strecke, r.plaetze ? `${r.plaetze} Plätze` : ""].filter(Boolean).join(" · "))}</small><span class="a-leiste">${r.sichtung ? '<span class="a-chip hell">Sichtung</span>' : ""}${r.ohneGaeste ? '<span class="a-chip rot" title="Gastanfragen sind für dieses Rennen gesperrt">Ohne Gäste</span>' : ""}${r.status === "abgesagt" ? statusChip("abgesagt") : ""}${warnungen.map((w) => `<span class="a-chip gelb">${esc(w)}</span>`).join("")}</span></div>
      <div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-rennen-bearbeiten="${esc(r.id)}">Bearbeiten</button><details class="a-menue"><summary class="a-knopf zweit klein" aria-label="Weitere Aktionen für ${esc(r.titel)}">…</summary><div class="a-menue-liste">
        ${r.datum ? `<button type="button" data-rennen-schieben="${esc(r.id)}" data-titel="${esc(r.titel)}">Verschieben</button>` : ""}
        <button type="button" data-rennen-kopie="${esc(r.id)}">Duplizieren</button>
        <button type="button" class="gefahr" data-rennen-weg="${esc(r.id)}" data-titel="${esc(r.titel)}">Löschen</button></div></details></div>
    </article>`;
  }

  const planerZeilenHtml = () => {
    const vorhanden = d.rennen.filter((r) => r.serie === planer.serie).length;
    return planer.zeilen.map((z, i) => `<div class="a-plan-zeile"><b>R${vorhanden + i + 1}</b><input type="date" name="p_datum" value="${esc(z.datum)}" aria-label="Datum Rennen ${vorhanden + i + 1}"><input name="p_strecke" value="${esc(z.strecke)}" list="a-strecken" autocomplete="off" placeholder="Strecke" aria-label="Strecke Rennen ${vorhanden + i + 1}"></div>`).join("");
  };

  function planerForm() {
    const s = serieVon(planer.serie);
    return `<form class="a-karte a-form" id="f-plan" novalidate>
      <div class="a-kartenkopf"><h2>Saison planen: ${esc(s.name)}</h2></div>
      ${streckenDatalist()}
      <div class="a-rennen-form">
        <div class="a-spalte">
          ${abschnittForm(1, "Rhythmus", `<div class="a-felder unten">
            ${feld("Erstes Rennen", `<input type="date" id="p-start" value="${esc(planer.start)}">`)}
            ${feld("Abstand in Tagen", `<input type="number" id="p-abstand" min="1" max="60" value="${esc(planer.abstand)}">`)}
            ${feld("Anzahl Rennen", `<input type="number" id="p-anzahl" min="1" max="60" value="${planer.zeilen.length}">`)}
            ${feld("Serverstart, Beginn Training", eingabe("startzeit", planer.startzeit, 'type="time"'))}
          </div>`, "Die Termine rechnen sich automatisch, jeder lässt sich einzeln ändern.")}
          ${abschnittForm(2, "Gilt für alle Rennen", `<div class="a-felder unten">
            ${feld("Startplätze gesamt", eingabe("plaetze", planer.plaetze, 'type="number" min="1" title="Für alle Klassen zusammen, z. B. Boxenplätze der Strecke"'))}
            ${ablaufFelder(planer)}
          </div><p class="a-warnung a-plaetze-hinweis" id="p-plaetze-hinweis">${esc(plaetzeAbweichung(serieVon(planer.serie), Number(planer.plaetze)))}</p>`)}
        </div>
        <div class="a-spalte">${abschnittForm(3, "Rennkalender", `<div class="a-plan" id="a-plan-zeilen">${planerZeilenHtml()}</div>`, s.briefingVorlage ? "Die Briefing-Vorlage der Season steht automatisch in jedem Rennen. Fahrzeuge und Stream kommen ebenfalls aus der Season." : "Das Briefing trägst du später je Rennen ein. Fahrzeuge und Stream kommen aus der Season.")}</div>
      </div>
      ${formLeiste("Rennen anlegen")}
    </form>`;
  }

  function neuerPlaner(serie) {
    const s = serieVon(serie);
    const anzahl = Math.max(1, s.rennenGesamt - d.rennen.filter((r) => r.serie === serie).length);
    const start = plusTage(heute(), 7);
    const v = rennenVorgabe(serie);
    return { serie, start, abstand: 7, startzeit: v.startzeit || "20:00", plaetze: v.plaetze, fahrzeuge: "", training: v.training || "", qualifying: v.qualifying || "", renndauer: v.renndauer || "", wetter: "", zeilen: Array.from({ length: anzahl }, (_, i) => ({ datum: plusTage(start, i * 7), strecke: "" })) };
  }

  // Merkt sich die Zeilen, bevor sie neu aufgebaut werden.
  function planerLesen() {
    const f = document.getElementById("f-plan");
    if (!f) return;
    const fd = new FormData(f);
    const daten = fd.getAll("p_datum");
    const strecken = fd.getAll("p_strecke");
    planer.zeilen = daten.map((datum, i) => ({ datum, strecke: strecken[i] }));
    ["startzeit", "plaetze", "training", "qualifying", "renndauer", "wetter"].forEach((k) => { planer[k] = fd.get(k); });
    planer.start = document.getElementById("p-start").value;
    planer.abstand = Number(document.getElementById("p-abstand").value) || 7;
  }

  function rennenTab() {
    const nachZeit = nachTermin;
    const gefiltert = d.rennen.filter((r) => rennenFilter === "alle" || r.serie === rennenFilter);
    // Rennen ohne Datum („Termin folgt“) stehen bei den kommenden ganz hinten.
    const kommend = gefiltert.filter((r) => !r.datum || String(r.datum) >= heute()).sort(nachZeit);
    const vorbei = gefiltert.filter((r) => r.datum && String(r.datum) < heute()).sort((a, b) => nachZeit(b, a));
    const chips = [["alle", "Alle"], ...d.serien.map((s) => [s.id, s.name])].map(([id, n]) => `<button type="button" class="a-filter" data-rennen-filter="${esc(id)}" aria-pressed="${rennenFilter === id}">${esc(n)}</button>`).join("");
    const offeneSerien = d.serien.filter((s) => s.status !== "beendet");
    const knoepfe = d.serien.length ? `<div class="a-leiste">${offeneSerien.length ? `<button type="button" class="a-knopf zweit" data-planer="${esc((serieVon(rennenFilter) || offeneSerien[0]).id)}">Saison planen</button>` : ""}<button type="button" class="a-knopf" data-rennen-neu="1">Neues Rennen</button></div>` : "";
    return `${form && form.art === "rennen" ? rennenForm() : ""}${planer ? planerForm() : ""}
      <section class="a-karte"><div class="a-kartenkopf"><h2>Rennen</h2>${knoepfe}</div>
      ${d.serien.length ? `<div class="a-leiste">${chips}${serieVon(rennenFilter) && serieVon(rennenFilter).status !== "beendet" && brauchtZugang(serieVon(rennenFilter)) ? `<button type="button" class="a-knopf zweit klein a-rechts" data-passwort-alle="${esc(rennenFilter)}">Passwort für alle kommenden Rennen</button>` : ""}</div>` : ""}
      ${!d.serien.length ? '<p class="a-leer">Leg zuerst eine Serie an.</p>' : kommend.length ? `<div class="a-liste">${kommend.map(terminZeile).join("")}</div>` : '<p class="a-leer">Keine kommenden Rennen.</p>'}</section>
      ${vorbei.length ? `<section class="a-karte"><div class="a-kartenkopf"><h2>Vergangene Rennen</h2><span class="a-chip">${vorbei.length}</span></div><div class="a-liste">${vorbei.map(terminZeile).join("")}</div></section>` : ""}`;
  }

  /* ---------- Strecken ---------- */
  function streckenForm() {
    const w = form.werte;
    const laender = [["", "Keine Angabe"], ...window.LigaFlaggen.LAENDER];
    return `<form class="a-karte a-form" id="f-strecke" novalidate>
      <div class="a-kartenkopf"><h2>${form.id ? `${esc(streckeLabel(w))} bearbeiten` : "Neue Strecke"}</h2></div>
      ${streckenDatalist()}
      ${abschnittForm(1, "Angaben", `<div class="a-felder">
        ${feld("Name", eingabe("name", w.name, 'maxlength="80" list="a-strecken" autocomplete="off"'))}
        ${feld("Variante", eingabe("variante", w.variante, 'maxlength="60" placeholder="Grand Prix"'))}
        ${feld("Land", auswahl("land", w.land || "", laender))}
        ${feld("Länge in km", eingabe("laengeKm", w.laengeKm ?? "", 'inputmode="decimal" placeholder="7,004"'))}
        ${feld("Kurven", eingabe("kurven", w.kurven ?? "", 'type="number" min="1"'))}
        ${feld("Notiz für die Rennleitung", eingabe("notiz", w.notiz, 'maxlength="300"'), true)}
      </div>`)}
      ${abschnittForm(2, "Hinweise für Fahrer", `${feld("Streckenhinweise (Eventnotes, Markdown)", `<textarea name="hinweise" style="min-height:170px" maxlength="4000" placeholder="**Track Limits:** z. B. Ausgang Kurve 4 und letzte Schikane, alle vier Räder neben der weißen Linie gelten als Verstoß.&#10;&#10;**Boxeneinfahrt:** z. B. durchgezogene Linie nicht überfahren.">${esc(w.hinweise || "")}</textarea>`, true)}${hinweiseVorschau(w.hinweise)}
        <p class="a-hinweis">Erscheinen öffentlich bei jedem Rennen auf dieser Strecke unter dem Briefing, in Seasons, Events und Community-Rennen. Eine Änderung gilt sofort für alle Rennen hier.</p>`)}
      ${abschnittForm(3, "Streckenkarte", form.id ? bildFeld(`strecke:${form.id}`) : '<p class="a-hinweis">Nach dem Speichern kannst du direkt die Karte hochladen.</p>')}
      ${formLeiste("Strecke speichern", form.id ? '<button type="button" class="a-knopf gefahr" data-strecke-loeschen="1">Löschen</button>' : "")}
    </form>`;
  }

  const STRECKEN_SEITE = 48;
  const einsaetzeJeStrecke = () => d.rennen.reduce((m, r) => (r.streckeId ? m.set(r.streckeId, (m.get(r.streckeId) || 0) + 1) : m), new Map());
  const STRECKEN_FILTER = { alle: () => true, karte: (s) => !!s.kartenVersion, ohne: (s) => !s.kartenVersion, hinweise: (s) => !!s.hinweise };

  function streckenListe() {
    const einsaetze = einsaetzeJeStrecke();
    const passt = streckenFilter === "kalender" ? (s) => einsaetze.has(s.id) : STRECKEN_FILTER[streckenFilter];
    const woerter = streckenSuche.trim().toLowerCase().split(/\s+/).filter(Boolean);
    // Was schon genutzt wird, steht vorne, damit es in der langen Importliste nicht untergeht.
    const wichtig = (s) => (s.kartenVersion || einsaetze.has(s.id) ? 0 : 1);
    const treffer = d.strecken.filter((s) => passt(s) && woerter.every((w) => streckeLabel(s).toLowerCase().includes(w))).sort((a, b) => wichtig(a) - wichtig(b) || streckeLabel(a).localeCompare(streckeLabel(b), "de"));
    if (!d.strecken.length) return '<p class="a-leer">Noch keine Strecke angelegt. Importiere die Liste aus Garage 61 oder lege eine Strecke von Hand an.</p>';
    if (!treffer.length) return '<p class="a-leer">Keine Strecke gefunden.</p>';
    const karten = (streckenAlle ? treffer : treffer.slice(0, STRECKEN_SEITE)).map((s) => {
      const anzahl = einsaetze.get(s.id) || 0;
      const daten = [s.laengeKm ? `${String(s.laengeKm).replace(".", ",")} km` : "", s.kurven ? `${s.kurven} Kurven` : "", anzahl ? `${anzahl}× im Kalender` : "", s.hinweise ? "Mit Fahrerhinweisen" : ""].filter(Boolean).join(" · ");
      return `<button type="button" class="a-strecke" data-strecke-bearbeiten="${esc(s.id)}">
        <span class="a-strecke-karte">${s.kartenVersion ? `<img src="${esc(streckeBild(s))}" alt="" loading="lazy">` : "<em>Keine Karte</em>"}</span>
        <span class="a-strecke-text"><b>${window.LigaKarte.flagge(s.land)}${esc(s.name)}</b>${s.variante ? `<small>${esc(s.variante)}</small>` : ""}${daten ? `<small>${esc(daten)}</small>` : ""}</span>
      </button>`;
    }).join("");
    const rest = streckenAlle ? 0 : treffer.length - STRECKEN_SEITE;
    return `<div class="a-strecken">${karten}</div>${rest > 0 ? `<div class="a-mehr"><button type="button" class="a-knopf zweit" data-strecken-alle="1">Alle ${treffer.length} anzeigen</button></div>` : ""}`;
  }
  const streckenListeNeu = () => { document.getElementById("a-strecken-liste").innerHTML = streckenListe(); };

  function streckenTab() {
    const einsaetze = einsaetzeJeStrecke();
    const anzahl = (f) => d.strecken.filter(f).length;
    const chips = [["alle", "Alle", d.strecken.length], ["karte", "Mit Karte", anzahl(STRECKEN_FILTER.karte)], ["ohne", "Ohne Karte", anzahl(STRECKEN_FILTER.ohne)], ["hinweise", "Mit Hinweisen", anzahl(STRECKEN_FILTER.hinweise)], ["kalender", "Im Kalender", anzahl((s) => einsaetze.has(s.id))]].map(([id, t, n]) => `<button type="button" class="a-filter" data-strecken-filter="${id}" aria-pressed="${streckenFilter === id}">${t} ${n}</button>`).join("");
    return `${form && form.art === "strecke" ? streckenForm() : ""}
      <section class="a-karte"><div class="a-kartenkopf"><h2>Streckenbibliothek</h2><div class="a-leiste"><button type="button" class="a-knopf zweit" data-strecken-import="1">Aus Garage 61 importieren</button><button type="button" class="a-knopf" data-strecke-neu="1">Neue Strecke</button></div></div>
      <p class="a-hinweis">Einmal anlegen, in jeder Saison wiederverwenden. Die Karte erscheint automatisch beim Rennen und im Fahrerbereich. Öffne eine Strecke, um ihre Karte aus einer Team-Runde zu erzeugen.</p>
      <div class="a-leiste">${chips}<input type="search" id="a-strecken-suche" class="a-suche" value="${esc(streckenSuche)}" placeholder="Strecke oder Variante suchen" aria-label="Strecke suchen"></div>
      <div id="a-strecken-liste">${streckenListe()}</div></section>`;
  }

  /* ---------- Partner ---------- */
  const partnerLogo = (p) => (p.logoVersion ? `<img src="api/liga?r=bild&amp;k=partner-${esc(p.id)}&amp;v=${p.logoVersion}" alt="">` : `<em>${esc(p.name)}</em>`);
  // Wo ein Partner eingesetzt ist: Serien (Titel, Klassen) und kommende Rennen
  function partnerEinsatz(id) {
    const orte = [];
    d.serien.forEach((s) => {
      if (s.partnerTitel === id) orte.push(s.name);
      Object.entries(s.partnerKlassen || {}).forEach(([k, v]) => { if (v === id) orte.push(`${((s.klassen || []).find((x) => x.id === k) || {}).name || k} in ${s.name}`); });
    });
    const rennen = d.rennen.filter((r) => r.partnerRennen === id).length;
    if (rennen) orte.push(`${rennen} ${rennen === 1 ? "Rennen" : "Rennen"}`);
    return orte;
  }
  function partnerForm() {
    const w = form.werte;
    return `<form class="a-karte a-form" id="f-partner" novalidate>
      <div class="a-kartenkopf"><h2>${form.id ? `${esc(w.name)} bearbeiten` : "Neuer Partner"}</h2></div>
      ${abschnittForm(1, "Angaben", `<div class="a-felder">
        ${feld("Name", eingabe("name", w.name, 'maxlength="60" required'))}
        ${feld("Link", eingabe("link", w.link, 'maxlength="200" placeholder="https://beispiel.de"'))}
        ${feld("Rolle", auswahl("rolle", w.rolle || "partner", [["partner", "Partner"], ["titel", "Hauptsponsor"]]))}
        ${feld("Kurzer Text (nur beim Hauptsponsor sichtbar)", `<textarea name="text" maxlength="240" placeholder="Ein Satz zum Unternehmen">${esc(w.text || "")}</textarea>`, true)}
      </div>
      <label class="a-check"><input type="checkbox" name="startseite"${w.startseite ? " checked" : ""}> Auf der Liga-Startseite zeigen (Partner-Abschnitt und Leiste über der Fußzeile)</label>
      <label class="a-check"><input type="checkbox" name="kopf"${w.kopf ? " checked" : ""}> Ganz oben auf der Startseite zeigen („Supported by“, direkt unter dem DSRS-Logo): Platz für einen Partner der ganzen DSRS, über allen Seasons. Bei mehreren zählt der oberste in der Liste. Den Partner einer einzelnen Season wählst du im Formular der Season</label>
      <label class="a-check"><input type="checkbox" name="aktiv"${w.aktiv !== false ? " checked" : ""}> Aktiv: Ohne Haken erscheint der Partner nirgends, bleibt aber gespeichert</label>`)}
      ${abschnittForm(2, "Logo", form.id ? bildFeld(`partner:${form.id}`) : '<p class="a-hinweis">Nach dem Speichern kannst du direkt das Logo hochladen.</p>')}
      ${formLeiste("Partner speichern", form.id ? '<button type="button" class="a-knopf gefahr" data-partner-loeschen="1">Löschen</button>' : "")}
    </form>`;
  }
  function partnerTab() {
    const liste = d.partner || [];
    const zeile = (p, i) => {
      const orte = partnerEinsatz(p.id);
      const chips = [p.rolle === "titel" ? '<span class="a-chip">Hauptsponsor</span>' : "", p.startseite ? '<span class="a-chip">Startseite</span>' : "", p.kopf ? '<span class="a-chip">Oben im Kopf</span>' : "", p.aktiv === false ? '<span class="a-chip">Inaktiv</span>' : "", p.logoVersion ? "" : '<span class="a-chip">Ohne Logo</span>'].join("");
      return `<div class="a-partner${p.aktiv === false ? " inaktiv" : ""}">
        <span class="a-partner-logo">${partnerLogo(p)}</span>
        <span class="a-partner-text"><b>${esc(p.name)}</b><small>${chips}</small><small>${orte.length ? esc(`Eingesetzt: ${orte.join(" · ")}`) : "Noch keiner Serie und keinem Rennen zugeordnet"}</small></span>
        <span class="a-leiste"><button type="button" class="a-knopf zweit klein" data-partner-hoch="${esc(p.id)}"${i === 0 ? " disabled" : ""} aria-label="Nach oben">▲</button><button type="button" class="a-knopf zweit klein" data-partner-runter="${esc(p.id)}"${i === liste.length - 1 ? " disabled" : ""} aria-label="Nach unten">▼</button><button type="button" class="a-knopf zweit klein" data-partner-bearbeiten="${esc(p.id)}">Bearbeiten</button></span>
      </div>`;
    };
    return `${form && form.art === "partner" ? partnerForm() : ""}
      <section class="a-karte"><div class="a-kartenkopf"><h2>Partner</h2><div class="a-leiste"><button type="button" class="a-knopf" data-partner-neu="1">Neuer Partner</button></div></div>
      <p class="a-hinweis">Einmal anlegen, dann zuordnen: Serienpartner und Klassenpartner im Formular der Season, Rennpartner im Formular des Rennens. Die Reihenfolge hier gilt auch auf der Liga-Seite.</p>
      ${liste.length ? `<div class="a-liste">${liste.map(zeile).join("")}</div>` : '<p class="a-leer">Noch keine Partner angelegt.</p>'}</section>`;
  }

  /* ---------- Protokoll ---------- */
  let protokoll = null;
  let protokollLaedt = false;
  // Zwei Ansichten: was die Rennleitung im Cockpit und was Fahrer im Fahrerbereich geändert haben
  let protokollSeite = "leitung";
  let fahrerProtokoll = null; // null: noch nicht geladen, false: Laden fehlgeschlagen
  let fahrerProtokollLaedt = false;
  let fahrerProtokollArt = "";
  let fahrerProtokollSuche = "";
  const PROTOKOLL_ARTEN = [["", "Alle"], ["meldung", "An- und Abmeldungen"], ["profil", "Profil"], ["fahrzeug", "Fahrzeug"], ["team", "Teams"], ["report", "Reports"], ["community", "Community-Rennen"]];
  async function fahrerProtokollLaden() {
    fahrerProtokollLaedt = true;
    const a = await fetch(`${API}&nur=fahrerprotokoll`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    fahrerProtokollLaedt = false;
    fahrerProtokoll = (a && a.eintraege) || false;
    if (tab === "protokoll" && protokollSeite === "fahrer") zeichne();
  }
  function fahrerProtokollFiltern() {
    const q = fahrerProtokollSuche.trim().toLowerCase();
    let n = 0;
    app.querySelectorAll("tr[data-protokoll-art]").forEach((z) => {
      z.hidden = (!!fahrerProtokollArt && z.dataset.protokollArt !== fahrerProtokollArt) || (!!q && !z.dataset.suche.includes(q));
      if (!z.hidden) n++;
    });
    const leer = document.getElementById("a-protokoll-leer");
    if (leer) leer.hidden = n > 0;
  }
  function fahrerProtokollKarte() {
    if (fahrerProtokoll === null && !fahrerProtokollLaedt) fahrerProtokollLaden();
    const kopf = '<div class="a-kartenkopf"><h2>Fahrer-Protokoll</h2><span class="a-chip">Letzte 90 Tage</span></div>';
    const fuss = '<p class="a-hinweis">Hier steht, was Fahrer im Fahrerbereich geändert haben, erfasst seit dem 18.12.2026. Logins und Seitenaufrufe werden nicht erfasst. Einträge werden nach 90 Tagen gelöscht.</p>';
    if (!fahrerProtokoll) return `<section class="a-karte">${kopf}<p class="${fahrerProtokoll === false ? "a-meldung fehler" : "a-leer"}">${fahrerProtokoll === false ? "Das Fahrer-Protokoll konnte nicht geladen werden. Öffne den Bereich noch einmal." : "Wird geladen …"}</p></section>`;
    if (!fahrerProtokoll.length) return `<section class="a-karte">${kopf}<p class="a-leer">Noch keine Änderungen von Fahrern.</p>${fuss}</section>`;
    const q = fahrerProtokollSuche.trim().toLowerCase();
    const weg = (e, suche) => (fahrerProtokollArt && e.art !== fahrerProtokollArt) || (q && !suche.includes(q));
    let sichtbar = 0;
    const zeilen = fahrerProtokoll.map((e) => {
      const suche = `${e.wer} ${e.text}`.toLowerCase();
      const versteckt = weg(e, suche);
      if (!versteckt) sichtbar++;
      return `<tr data-protokoll-art="${esc(e.art)}" data-suche="${esc(suche)}"${versteckt ? " hidden" : ""}><td>${esc(zeit(e.zeit))}</td><td>${akteName(e.wer, "", e.id, esc(e.wer))}</td><td class="umbruch">${esc(e.text)}</td></tr>`;
    }).join("");
    const chips = PROTOKOLL_ARTEN.filter(([id]) => !id || id === fahrerProtokollArt || fahrerProtokoll.some((e) => e.art === id)).map(([id, t]) => `<button type="button" class="a-filter" data-protokoll-filter="${id}" aria-pressed="${fahrerProtokollArt === id}">${esc(t)}</button>`).join("");
    return `<section class="a-karte">${kopf}<div class="a-leiste">${chips}<input type="search" id="a-protokoll-suche" class="a-suche" value="${esc(fahrerProtokollSuche)}" placeholder="Fahrer oder Änderung suchen" aria-label="Fahrer-Protokoll durchsuchen"></div>
      <div class="a-scroll"><table><thead><tr><th>Zeit</th><th>Fahrer</th><th>Was</th></tr></thead><tbody>${zeilen}</tbody></table></div><p class="a-leer" id="a-protokoll-leer"${sichtbar ? " hidden" : ""}>Keine Einträge zu dieser Auswahl.</p>${fuss}</section>`;
  }
  let zugang = null; // Wer Zugriff auf die Rennleitung hat, frisch aus Discord beim Öffnen des Protokolls
  let aktivitaet = {}; // Letzter Login und zuletzt gesehen im Cockpit, je Discord-ID
  async function protokollLaden() {
    protokollLaedt = true;
    zugang = null;
    const holen = (nur) => fetch(`${API}&nur=${nur}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [a, z] = await Promise.all([holen("protokoll"), holen("zugang")]);
    protokollLaedt = false;
    protokoll = (a && a.protokoll) || [];
    zugang = (z && z.zugang) || { fehler: "discord" };
    aktivitaet = (z && z.aktivitaet) || {};
    if (tab === "protokoll") zeichne();
  }

  // Karte „Zugriff auf die Rennleitung“: nur zum Ansehen, vergeben wird der Zugriff über die Rollen in Discord.
  const ZUGANG_FEHLER = {
    zugang: "Für die Abfrage fehlen DISCORD_BOT_TOKEN oder DISCORD_GUILD_ID in Vercel.",
    rollen: "In Vercel ist LIGA_ADMIN_ROLE_IDS nicht eingetragen.",
    intent: "Discord gibt die Mitgliederliste nicht heraus. Schalte beim Bot im Discord Developer Portal unter Bot → Privileged Gateway Intents den „Server Members Intent“ ein, dann erscheint hier die Liste.",
    discord: "Discord hat nicht geantwortet. Öffne das Protokoll später noch einmal.",
  };
  function zugangKarte() {
    const kopf = '<div class="a-kartenkopf"><h2>Zugriff auf die Rennleitung</h2><span class="a-chip">Aus Discord</span></div>';
    if (zugang === null) return `<section class="a-karte">${kopf}<p class="a-leer">Wird aus Discord geladen …</p></section>`;
    if (zugang.fehler) return `<section class="a-karte">${kopf}<p class="a-hinweis">${esc(ZUGANG_FEHLER[zugang.fehler] || ZUGANG_FEHLER.discord)}</p></section>`;
    // Letzte Änderung im Protokoll: neuere Einträge tragen die Discord-ID, ältere nur den Namen
    const zuletzt = (m) => (protokoll || []).find((e) => (e.id ? e.id === m.id : e.wer === m.name));
    const bild = (m) => (m.avatar ? `<img src="https://cdn.discordapp.com/avatars/${esc(m.id)}/${esc(m.avatar)}.png?size=64" alt="" width="36" height="36" loading="lazy">` : `<span aria-hidden="true">${esc((m.name || "?").slice(0, 1).toUpperCase())}</span>`);
    // „heute, 19:42 Uhr“ oder mit Datum
    const wann = (iso) => { const tag = (d) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(d); const d = new Date(iso); const h = new Date(); const t = tag(d) === tag(h) ? "heute" : tag(d) === tag(new Date(h - 864e5)) ? "gestern" : tag(d); return `${t}, ${new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(d)} Uhr`; };
    const person = (m) => {
      const z = zuletzt(m), a = aktivitaet[m.id] || null;
      // Grün: in den letzten 15 Minuten im Cockpit gesehen
      const live = a && a.gesehen && Date.now() - Date.parse(a.gesehen) < 15 * 60e3;
      const zeile = (titel, wert) => `<span><em>${titel}</em> ${wert}</span>`;
      const daten = m.bot ? "" : `<div class="a-zugang-zeiten">${zeile("Gesehen", a && a.gesehen ? esc(wann(a.gesehen)) : "noch nie")}${zeile("Login", a && a.login ? esc(wann(a.login)) : "noch nie")}${zeile("Änderung", z ? esc(wann(z.zeit)) : "keine")}</div>`;
      return `<li class="${live ? "live" : ""}"><span class="a-zugang-bild">${bild(m)}${live ? '<i class="a-zugang-punkt" title="Gerade im Cockpit"></i>' : ""}</span><div><b>${esc(m.name)}${m.bot ? ' <span class="a-chip">Bot</span>' : ""}${live ? ' <span class="a-chip gruen">Gerade im Cockpit</span>' : ""}</b><small>${esc(m.rollen.join(", "))}</small>${daten}</div></li>`;
    };
    const gruppe = (titel, art, text) => { const l = zugang.mitglieder.filter((m) => m.art === art); return `<div class="a-zugang-gruppe"><h3>${titel} <span class="a-chip">${l.length}</span></h3><p class="a-hinweis">${text}</p>${l.length ? `<ul class="a-zugang">${l.map(person).join("")}</ul>` : '<p class="a-leer">Niemand.</p>'}</div>`; };
    const stewards = zugang.rollen.stewards.length ? gruppe("Stewards", "steward", `Reports sowie Fahrzeug- und Nummernwechsel entscheiden, Strafen eintragen, alles andere lesen. Rolle: ${esc(zugang.rollen.stewards.join(", "))}`) : "";
    return `<section class="a-karte">${kopf}<div class="a-zugang-raster">${gruppe("Rennleitung", "leitung", `Voller Zugriff. Rolle: ${esc(zugang.rollen.leitung.join(", "))}`)}${stewards}</div>
      <p class="a-hinweis">Zugriff gebt ihr über die Rollen in Discord, nicht hier. Ein Login gilt 12 Stunden: Wird eine Rolle entzogen, endet der Zugriff spätestens dann. „Gesehen“ wird höchstens alle 10 Minuten aktualisiert, erfasst seit dem 15.12.2026.</p></section>`;
  }

  // Wer hat im Rennen über Flagline was ausgelöst? Nur zum Lesen und als PDF.
  let flaglineProtokoll = null; // null: noch nicht geladen, false: Laden fehlgeschlagen
  let flaglineProtokollLaedt = false;
  let flaglineProtokollRennen = "";
  async function flaglineProtokollLaden() {
    flaglineProtokollLaedt = true;
    const a = await fetch(`${API}&nur=flaglineprotokoll`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    flaglineProtokollLaedt = false;
    flaglineProtokoll = (a && a.rennen) || false;
    if (tab === "protokoll" && protokollSeite === "flagline") zeichne();
  }
  function flaglineProtokollKarte() {
    if (flaglineProtokoll === null && !flaglineProtokollLaedt) flaglineProtokollLaden();
    const kopf = '<div class="a-kartenkopf"><h2>Befehle aus Flagline</h2><span class="a-chip">Letzte 180 Tage</span></div>';
    const fuss = '<p class="a-hinweis">Der Name kommt aus der Anmeldung mit Discord. Einträge lassen sich hier weder ändern noch löschen. Tippt jemand einen Befehl direkt in iRacing, steht dort „Unbekannt“, denn iRacing verrät nicht, wer es war.</p>';
    if (!flaglineProtokoll) return `<section class="a-karte">${kopf}<p class="${flaglineProtokoll === false ? "a-meldung fehler" : "a-leer"}">${flaglineProtokoll === false ? "Das Protokoll konnte nicht geladen werden. Öffne den Bereich noch einmal." : "Wird geladen …"}</p></section>`;
    if (!flaglineProtokoll.length) return `<section class="a-karte">${kopf}<p class="a-leer">Noch keine Einträge. Sie entstehen, sobald ein angemeldeter Steward im Rennen etwas über Flagline auslöst.</p>${fuss}</section>`;
    const r = flaglineProtokoll.find((x) => x.aufzeichnung === flaglineProtokollRennen) || flaglineProtokoll[0];
    const name = (x) => `${datumKurz(new Date(x.beginn).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }))} · ${x.titel}${x.serie ? ` · ${x.serie}` : ""}${x.strecke && x.strecke !== x.titel ? ` · ${x.strecke}` : ""}`;
    const uhr = (iso) => new Date(iso).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin" });
    const zeilen = r.zeilen.map((z) => `<tr><td>${esc(uhr(z.zeit))}</td><td>${esc(z.t)}<br><small>${esc(z.session)}</small></td><td>${z.wer ? `<b>${esc(z.wer)}</b>${z.rolle ? `<br><small>${esc(z.rolle)}</small>` : ""}` : "–"}</td><td class="umbruch">${["gelb", "fremd", "strafe"].includes(z.art) ? `<span class="a-chip ${z.art === "gelb" ? "gelb" : "rot"}">${esc(z.was)}</span>` : esc(z.was)}</td><td class="umbruch">${esc(z.hinweis)}</td></tr>`).join("");
    return `<section class="a-karte">${kopf}<div class="a-leiste"><select id="a-flp-rennen" aria-label="Rennen">${flaglineProtokoll.map((x) => `<option value="${esc(x.aufzeichnung)}"${x === r ? " selected" : ""}>${esc(name(x))}</option>`).join("")}</select><a class="a-knopf klein" href="${API}&nur=flaglineprotokoll-pdf&aufzeichnung=${esc(r.aufzeichnung)}" download>Als PDF herunterladen</a></div>
      <div class="a-scroll"><table><thead><tr><th>Uhrzeit</th><th>Zeit in Session</th><th>Wer</th><th>Was</th><th>Hinweis</th></tr></thead><tbody>${zeilen}</tbody></table></div>${fuss}</section>`;
  }

  function protokollTab() {
    const reiter = `<div class="a-unterreiter" role="tablist" aria-label="Protokoll">${[["leitung", "Rennleitung"], ["fahrer", "Fahrer"], ["flagline", "Flagline"]].map(([id, t]) => `<button type="button" role="tab" data-protokoll-seite="${id}" aria-selected="${protokollSeite === id}">${t}</button>`).join("")}</div>`;
    if (protokollSeite === "fahrer") return reiter + fahrerProtokollKarte();
    if (protokollSeite === "flagline") return reiter + flaglineProtokollKarte();
    if (protokoll === null && !protokollLaedt) protokollLaden();
    const zeilen = (protokoll || []).map((e) => `<tr><td>${esc(zeit(e.zeit))}</td><td>${esc(e.wer)}</td><td class="umbruch">${esc(e.text)}</td></tr>`).join("");
    // Ergebnis des Garage-61-Zugriffstests für die Sichtung: je Schritt ok oder Fehler, dazu die gelieferten Daten
    const g61 = g61Test ? `<section class="a-karte"><div class="a-kartenkopf"><h2>Garage 61 · Sichtungs-Team</h2><span class="a-chip">${esc(g61Test.team)}</span></div>${g61Test.schritte.map((s) => `<h3>${s.ok ? "✅" : "❌"} ${esc(s.name)}</h3>${s.ok ? `<pre class="a-notiz-stand">${esc(JSON.stringify(s.daten, null, 2))}</pre>` : `<p class="a-meldung fehler">${esc(s.fehler)}</p>`}`).join("")}</section>` : "";
    return `${reiter}${g61}${zugangKarte()}<section class="a-karte"><div class="a-kartenkopf"><h2>Änderungsprotokoll</h2><div class="a-leiste"><span class="a-chip">Letzte 300 Einträge</span><button type="button" class="a-knopf zweit klein" data-discord-test="1">Discord testen</button><button type="button" class="a-knopf zweit klein" data-knopf-test="1" title="Schickt nur ein Beispiel mit Knöpfen in den Anfragen-Kanal, ohne Ping">Knöpfe testen</button><button type="button" class="a-knopf zweit klein" data-report-test="1" title="Schickt nur einen Beispiel-Report mit „Ich übernehme“ in den Report-Kanal, ohne Ping">Reports testen</button><button type="button" class="a-knopf zweit klein" data-g61-test="1">Garage 61 testen</button></div></div>${zeilen ? `<div class="a-scroll"><table><thead><tr><th>Zeit</th><th>Wer</th><th>Was</th></tr></thead><tbody>${zeilen}</tbody></table></div>` : `<p class="a-leer">${protokoll === null ? "Wird geladen …" : "Noch keine Änderungen protokolliert."}</p>`}</section>`;
  }

  /* ---------- Fahrer-Akte ---------- */
  const akteKnopf = (name, cust, discord) => `<button type="button" class="a-knopf zweit klein" data-akte="1" data-name="${esc(name)}" data-cust="${esc(cust || "")}" data-discord="${esc(discord || "")}">Akte</button>`;
  // Der Fahrername selbst öffnet die Akte
  const akteName = (name, cust, discord, inhalt) => `<button type="button" class="a-akte-name" data-akte="1" data-name="${esc(name)}" data-cust="${esc(cust || "")}" data-discord="${esc(discord || "")}" title="Akte von ${esc(name)} öffnen">${inhalt}</button>`;
  async function akteLaden(name, cust, discord) {
    const r = await fetch(`${API}&akte=1&cust=${encodeURIComponent(cust)}&discord=${encodeURIComponent(discord)}`, { cache: "no-store" }).catch(() => null);
    const daten = r && r.ok ? await r.json() : null;
    if (!daten) { setzeMeldung("Die Akte konnte nicht geladen werden.", true); return zeichne(); }
    akte = { name, cust, discord: discord || daten.discordId || "", daten, bearbeiten: false, werte: null, massnahme: null };
    tab = "fahrer"; reportId = null;
    zeichne();
    window.scrollTo(0, 0);
  }
  // Maßnahme aus der Akte: ausführen, dann die Akte neu laden. Die Fahrerliste wird beim nächsten Öffnen frisch geholt.
  async function akteAktion(daten, erfolg) {
    const stand = akte;
    const a = await aktion(daten, erfolg);
    if (!a || !stand) return a;
    const hinweis = meldung;
    alleFahrer = null;
    await akteLaden(stand.name, stand.cust, stand.discord);
    meldung = hinweis;
    zeichne();
    return a;
  }
  // Aus dem Cockpit geöffnet: In der Akte gibt es dann „Zurück zum Cockpit“, um direkt weiter zu entscheiden.
  let akteAusCockpit = false;
  const akteOeffnen = async (b) => {
    setzeMeldung(""); akteAusCockpit = tab === "cockpit";
    await akteLaden(b.dataset.name, b.dataset.cust, b.dataset.discord);
    // „Sperren …“ aus dem Cockpit öffnet die Akte mit dem Sperr-Formular
    if (akte && b.dataset.massnahme && akte.discord && !akte.daten.sperre) { akte.massnahme = b.dataset.massnahme; zeichne(); }
  };

  function akteProfilForm() {
    const w = akte.werte || akte.daten.profil;
    return `<form id="f-akte-profil" class="a-abschnitt" novalidate><h3>Profil bearbeiten</h3>
      <div class="a-felder">
        ${feld("iRacing-Name", eingabe("iracingName", w.iracingName, 'maxlength="40" autocomplete="off"'))}
        ${feld("iRacing-ID", eingabe("custId", w.custId, 'inputmode="numeric" maxlength="9" autocomplete="off"'))}
        ${feld("Sports-Car-iRating", eingabe("irating", w.irating, 'inputmode="numeric" maxlength="5" autocomplete="off"'))}
        ${feld("Formula-iRating (freiwillig)", eingabe("iratingFormula", w.iratingFormula ?? "", 'inputmode="numeric" maxlength="5" autocomplete="off"'))}
        ${feld("Startnummer", eingabe("nummer", w.nummer ?? "", 'inputmode="numeric" maxlength="3" placeholder="1 bis 999"'))}
        ${feld("Land", auswahl("land", w.land || "", [["", "Keine Angabe"], ...window.LigaFlaggen.LAENDER]))}
        ${feld("Team oder Club", eingabe("team", w.team || "", 'maxlength="40"'))}
        ${feld("Twitch- oder YouTube-Link", eingabe("kanal", w.kanal || "", 'maxlength="150" placeholder="https://"'), true)}
      </div>
      ${akte.daten.profil.hatBild ? '<label class="a-check"><input type="checkbox" name="bildEntfernen"> Discord-Profilbild entfernen</label>' : ""}
      <p class="a-hinweis">Eine geänderte iRacing-ID gilt erst ab dem nächsten Import. In bestehenden Starterlisten bleibt der alte Name, bis sich der Fahrer neu anmeldet.</p>
      <div class="a-leiste"><button type="submit" class="a-knopf">Profil speichern</button><button type="button" class="a-knopf zweit" data-akte-bearbeiten="zu">Abbrechen</button></div>
    </form>`;
  }

  // Maßnahmen der Rennleitung: Strafe ohne Report, aus einer Season nehmen, sperren, Profil löschen
  const datumDe = (iso) => String(iso || "").split("-").reverse().join(".");
  function akteMassnahmen() {
    if (istSteward()) return "";
    const { sperre, seasons = [], rennen = [], profil } = akte.daten;
    const m = akte.massnahme;
    const knopf = (art, text, extra = "") => `<button type="button" class="a-knopf ${m === art ? "" : "zweit "}klein" data-akte-massnahme="${art}" ${extra}>${text}</button>`;
    const knoepfe = [
      rennen.length ? knopf("strafe", "Strafe eintragen") : "",
      seasons.length ? knopf("season", "Aus Season entfernen") : "",
      akte.discord && !sperre ? knopf("sperre", "Sperren") : "",
      profil ? '<button type="button" class="a-knopf gefahr klein" data-akte-loeschen="1">Profil löschen</button>' : "",
    ].join("");
    const sperrBox = sperre ? `<div class="a-sperre"><div><b>Gesperrt ${sperre.bis ? `bis einschließlich ${esc(datumDe(sperre.bis))}` : "bis auf Weiteres"}</b><small>${esc(sperre.grund)}${sperre.von ? ` · von ${esc(sperre.von)}` : ""}, seit ${esc(zeit(sperre.seit))}</small></div><button type="button" class="a-knopf zweit klein" data-akte-entsperren="1">Sperre aufheben</button></div>` : "";
    let formular = "";
    if (m === "strafe") {
      formular = `<form id="f-akte-strafe" class="a-abschnitt" novalidate><h3>Strafe eintragen</h3>
        <div class="a-felder">
          ${feld("Rennen", `<select name="rennen">${rennen.map((r) => `<option value="${esc(r.serie)}|${esc(r.id)}">${esc(r.serieName)} · ${esc(r.strecke)} · ${esc(zeit(r.start))}</option>`).join("")}</select>`, true)}
          ${strafKatalogFeld()}
          ${feld("Strafe", auswahl("art", "punkte", [["punkte", "Strafpunkte"], ["zeit", "Zeitstrafe"], ["dsq", "Disqualifikation"], ["verwarnung", "Verwarnung"]]))}
          ${feld("Punkte oder Sekunden", '<input name="menge" type="number" min="1" max="3600" placeholder="bei DSQ und Verwarnung leer">')}
          ${feld("Grund (nur intern)", '<input name="grund" maxlength="200">', true)}
        </div>
        <p class="a-hinweis">Die Tabelle wird sofort neu berechnet. Bei Events gibt es keine Strafpunkte. Wieder löschen kannst du die Strafe hier in der Akte oder unter „Ergebnisse“.</p>
        <div class="a-leiste"><button type="submit" class="a-knopf">Strafe eintragen</button><button type="button" class="a-knopf zweit" data-akte-massnahme="">Abbrechen</button></div>
      </form>`;
    } else if (m === "season") {
      formular = `<form id="f-akte-season" class="a-abschnitt" novalidate><h3>Aus Season entfernen</h3>
        <div class="a-felder">${feld("Season", `<select name="serie">${seasons.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.status === "beendet" ? " (beendet)" : ""}</option>`).join("")}</select>`, true)}</div>
        <p class="a-hinweis">Der Fahrer verliert die Season und alle Meldungen für ihre Rennen. Der Nächste auf der Warteliste wird benachrichtigt. Gefahrene Ergebnisse bleiben in der Tabelle.</p>
        <div class="a-leiste"><button type="submit" class="a-knopf gefahr">Aus Season entfernen</button><button type="button" class="a-knopf zweit" data-akte-massnahme="">Abbrechen</button></div>
      </form>`;
    } else if (m === "sperre") {
      formular = `<form id="f-akte-sperre" class="a-abschnitt" novalidate><h3>Fahrer sperren</h3>
        <div class="a-felder">
          ${feld("Grund (sieht der Fahrer)", '<input name="grund" maxlength="300" required>', true)}
          ${feld("Gesperrt bis einschließlich", '<input name="bis" type="date">')}
        </div>
        <p class="a-hinweis">Leer lassen heißt: bis auf Weiteres. Der Fahrer kann sich nicht mehr zu Seasons, Rennen oder Community-Rennen anmelden und bekommt eine Direktnachricht. Bestehende Anmeldungen bleiben, nimm ihn bei Bedarf aus der Season. Die Sperre gilt auch, wenn das Profil gelöscht wird.</p>
        <div class="a-leiste"><button type="submit" class="a-knopf gefahr">Sperren</button><button type="button" class="a-knopf zweit" data-akte-massnahme="">Abbrechen</button></div>
      </form>`;
    }
    if (!knoepfe && !sperrBox) return "";
    return `${sperrBox}${knoepfe ? `<div class="a-leiste a-massnahmen"><span class="a-massnahmen-titel">Maßnahmen</span>${knoepfe}</div>` : ""}${formular}`;
  }

  function akteHtml() {
    if (!akte) return "";
    const { faelle, strafen, summen: s } = akte.daten;
    const zahl_ = (w, t, art) => `<div class="a-kennzahl ${w && art ? art : ""}${+w === 0 ? " null" : ""}"><b>${w}</b><span>${t}</span></div>`;
    const fall = (f) => `<button type="button" class="a-fall" data-report="${esc(f.id)}"><span class="a-fall-kopf"><span class="a-chip ${f.rolle === "gemeldet" ? "rot" : ""}">${f.rolle === "gemeldet" ? "Gemeldet" : "Hat gemeldet"}</span>${f.urteil ? `<span class="a-chip">${esc(urteilKurz(f.urteil))}</span>` : '<span class="a-chip gelb">Offen</span>'}<time>${esc(zeit(f.erstellt))}</time></span><b>${esc(f.von)} <span>meldet</span> ${esc(f.gegen)}</b><small>${esc([f.serieName, f.rennenTitel].filter(Boolean).join(" · "))}</small></button>`;
    const strafeZeile = (x) => `<tr><td>${esc(x.serieName)}</td><td class="rechts">${esc(strafeKurz(x))}</td><td class="umbruch">${esc(x.grund)}</td><td class="rechts">${x.ausReport ? '<span class="a-chip">aus Report</span>' : istSteward() || !x.id ? "" : `<button type="button" class="a-knopf gefahr klein" data-akte-strafe-weg="${esc(x.id)}" data-serie="${esc(x.serie)}">Löschen</button>`}</td></tr>`;
    return `<section class="a-karte a-form"><div class="a-kartenkopf"><h2>Akte: ${esc(akte.name)}</h2><div class="a-leiste">${akte.daten.profil && !akte.bearbeiten && !istSteward() ? '<button type="button" class="a-knopf klein" data-akte-bearbeiten="auf">Profil bearbeiten</button>' : ""}${akteAusCockpit ? '<button type="button" class="a-knopf klein" data-akte-cockpit="1">Zurück zum Cockpit</button>' : ""}<button type="button" class="a-knopf zweit klein" data-akte-zu="1">Schließen</button></div></div>
      ${akte.bearbeiten ? akteProfilForm() : ""}
      ${akte.daten.profil ? "" : '<p class="a-hinweis">Kein Fahrerprofil (nie registriert oder gelöscht). Reports und Strafen bleiben erhalten.</p>'}
      ${akteMassnahmen()}
      <div class="a-kennzahlen">${zahl_(s.gemeldet, "Gemeldet worden", "warnung")}${zahl_(s.selbstGemeldet, "Selbst gemeldet")}${zahl_(s.verwarnungen, "Verwarnungen", "warnung")}${zahl_(s.strafpunkte, "Strafpunkte eingetragen", "alarm")}${zahl_(s.zeitstrafen, "Zeitstrafen", "alarm")}${zahl_(s.disqualifikationen, "Disqualifikationen", "alarm")}</div>
      ${(akte.daten.konten || []).length ? `<p class="a-hinweis">Strafpunktekonto: ${akte.daten.konten.map((k) => `<b>${esc(k.serieName)}:</b> ${standText(k)}${k.faellig ? ", Rennsperre fällig" : ""}`).join(" · ")}</p>` : ""}
      ${faelle.length ? `<h3>Fälle</h3><div class="a-liste">${faelle.map(fall).join("")}</div>` : '<p class="a-leer">Keine Reports zu diesem Fahrer.</p>'}
      ${strafen.length ? `<h3>Strafen</h3><div class="a-scroll"><table><thead><tr><th>Serie</th><th class="rechts">Strafe</th><th>Grund</th><th></th></tr></thead><tbody>${strafen.map(strafeZeile).join("")}</tbody></table></div>` : ""}
    </section>`;
  }

  /* ---------- Fahrer ---------- */
  const fahrzeugChip = (name) => (name ? `<span class="a-fz" style="--fz:${window.LigaKarte.fahrzeugFarbe(name)}">${esc(name)}</span>` : "");
  const abweichung = (f) => f.iratingAngabe !== null && f.iratingErgebnis !== null && Math.abs(f.iratingAngabe - f.iratingErgebnis) > 150;

  // PRO/AM nur als interne Übersicht nach iRating. Unabhängig von den Klassen einer Season, ändert keine Einstufung.
  const PRO_AB = 2500;
  const iratingVon = (f) => f.irating ?? f.iratingErgebnis ?? f.iratingAngabe ?? null;
  const proAmVon = (f) => { const w = iratingVon(f); return w === null ? "ohneirating" : w >= PRO_AB ? "pro" : "am"; };
  const PRO_AM = [["pro", "PRO", `ab ${zahl(PRO_AB)} iRating`], ["am", "AM", `bis ${zahl(PRO_AB - 1)} iRating`], ["ohneirating", "Ohne iRating", ""]];
  const proAmGruppen = (liste) => Object.fromEntries(PRO_AM.map(([id]) => [id, liste.filter((f) => proAmVon(f) === id)]));
  // Tabellenkörper je Gruppe mit Zwischenzeile, leere Gruppen entfallen
  const proAmTabelle = (liste, spalten, zeile) => {
    const g = proAmGruppen(liste);
    return PRO_AM.filter(([id]) => g[id].length).map(([id, name, text]) => `<tbody data-proam="${id}"><tr class="a-proam"><th colspan="${spalten}" scope="rowgroup"><b>${name}</b> ${g[id].length} Fahrer${text ? ` · ${text}` : ""}</th></tr>${g[id].map(zeile).join("")}</tbody>`).join("");
  };

  // Liga-Team mit Kürzel, ein abweichender Club dahinter. Ohne Liga-Team nur der Club.
  const teamZeile = (f) => {
    const t = f.ligaTeam;
    const club = f.team && (!t || f.team.trim().toLowerCase() !== t.name.trim().toLowerCase()) ? `Club: ${esc(f.team)}` : "";
    const teil = [t ? `<span class="a-team">${esc(t.kuerzel)}</span>${esc(t.name)}` : "", club].filter(Boolean).join(" · ");
    return teil ? `<small>${teil}</small>` : "";
  };
  const teamSuche = (f) => `${f.team || ""} ${f.ligaTeam ? `${f.ligaTeam.name} ${f.ligaTeam.kuerzel}` : ""}`;

  function fahrerZeile(f, serie) {
    const klassenOption = (auto, fest) => `<option value="">${serie.einstufungArt === "sichtung" ? "Nach iRating" : "Automatisch"}${auto ? ` (${esc((serie.klassen.find((k) => k.id === auto) || {}).name || auto)})` : ""}</option>${serie.klassen.map((k) => `<option value="${esc(k.id)}"${k.id === fest ? " selected" : ""}>${esc(k.name)}</option>`).join("")}`;
    const bild = f.bild && f.pid ? `<img class="a-avatar" src="${esc(window.LigaKarte.avatarVon(f.pid, f.bild))}" alt="" width="34" height="34" loading="lazy">` : `<span class="a-avatar leer" aria-hidden="true">${esc(String(f.name).trim().charAt(0).toUpperCase())}</span>`;
    const klasse = f.custId && !serie.ohneKlassen ? `<select data-einstufung="${esc(f.custId)}" aria-label="Klasse von ${esc(f.name)}">${klassenOption(f.klasseAuto, f.klasseFest)}</select>` : "–";
    const abw = abweichung(f);
    return `<tr data-suche="${esc(`${f.name} ${f.custId} ${teamSuche(f)} ${f.nummer || ""}`.toLowerCase())}">
      <td><div class="a-fahrer">${bild}<div>${akteName(f.name, f.custId, f.discordId, `<b>${f.nummer ? `<span class="a-nr">#${esc(f.nummer)}</span> ` : ""}${window.LigaKarte.flagge(f.land)}${esc(f.name)}</b>`)}${teamZeile(f)}</div>${fahrzeugChip(f.fahrzeugklasse)}</div></td>
      <td>${f.mitglied ? '<span class="a-chip hell">Season</span>' : '<span class="a-chip">Einzeln</span>'}${f.warteliste ? ` <span class="a-chip gold">Warteliste${(serie.klassenPlaetze || {})[f.fahrzeugklasse] > 0 ? ` ${esc(f.fahrzeugklasse)}` : ""} · Platz ${f.warteliste}</span>` : ""}${f.custId ? "" : ' <span class="a-chip rot">Kein Profil</span>'}</td>
      <td>${esc(f.custId) || "–"}</td>
      <td class="rechts">${zahl(f.iratingAngabe)}</td>
      <td class="rechts ${abw ? "a-abweichung" : ""}">${zahl(f.iratingErgebnis)}${abw ? " !" : ""}</td>
      <td>${klasse}</td>
      ${(serie.modelle || []).length ? `<td><select data-fahrzeug-von="${esc(f.discordId)}" aria-label="Fahrzeug von ${esc(f.name)}">${f.modell ? "" : '<option value="">– nicht gewählt –</option>'}${serie.modelle.map((m) => `<option value="${esc(m)}"${m === f.modell ? " selected" : ""}>${esc(m)}</option>`).join("")}</select>${f.wechsel ? `<small class="a-unter">${f.wechsel} Wechsel</small>` : ""}</td>` : ""}
      <td class="rechts"><button type="button" class="a-knopf gefahr klein" data-aus-serie="${esc(f.discordId)}" data-name="${esc(f.name)}">Entfernen</button></td>
    </tr>`;
  }

  /* ---------- Sichtung über Garage 61 ---------- */
  // Rundenzeit in Sekunden → 2:17,345
  const rundenzeit = (s) => { if (!(s > 0)) return "–"; return `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0").replace(".", ",")}`; };
  const prozentText = (p) => (p === null || p === undefined ? "–" : `${String(Number(p).toFixed(1)).replace(".", ",")} %`);
  // „Circuit de Spa-Francorchamps · Grand Prix“ → „Spa-Francorchamps“, damit drei Strecken nebeneinander passen
  const kurzerStreckenname = (s) => { const n = s.split(" · ")[0].replace(/^(Circuit de |Circuit |Autodromo Nazionale |Autodromo Internazionale |Autodromo |Autódromo |Circuito de |Circuito )/i, "").replace(/ (Circuit|Raceway|Speedway|Motorsport Park)$/i, ""); return n.length > 16 ? `${n.slice(0, 15)}…` : n; };
  // Ort eines Vorfalls: Session, Zeit im Replay und Stelle. Ältere Reports haben nur die Stelle.
  const SESSIONEN = { training: "im Training", qualifying: "im Qualifying", rennen: "im Rennen" };
  const vorfallOrt = (r) => [SESSIONEN[r.session], r.zeitstempel && `im Replay bei ${r.zeitstempel}`, r.stelle].filter(Boolean).join(" · ");
  const WERTUNG = { beste: "Beste Runde", schnitt: "Durchschnitt der sauberen Runden" };
  // Feste Auswahl statt Freitext, damit alle Fahrer dasselbe einstellen. In Klammern der Begriff aus iRacing.
  const STECKBRIEF = [
    ["uhrzeit", "Uhrzeit", "Tageszeit in der Testfahrt", Array.from({ length: 13 }, (_, i) => `${String(8 + i).padStart(2, "0")}:00 Uhr`)],
    ["wetter", "Wetter", "Himmel bei statischem Wetter, ohne Regen", ["Klar (Clear), statisch", "Leicht bewölkt (Partly Cloudy), statisch", "Überwiegend bewölkt (Mostly Cloudy), statisch", "Bedeckt (Overcast), statisch"]],
    ["zustand", "Track State (freiwillig)", "Empfehlung für die Fahrer, wird nicht geprüft", Array.from({ length: 21 }, (_, i) => `${i * 5} %`)],
    ["setup", "Setup", "Welches Setup gefahren wird", ["iRacing-Baseline-Setup", "Freies Setup"]],
    ["temperatur", "Lufttemperatur", "Wird geprüft, ein Grad Spielraum",Array.from({ length: 26 }, (_, i) => `${10 + i} °C`)],
  ];
  // Auswahlfeld eines Steckbrief-Punkts. Ein älterer Freitext bleibt als eigene Option sichtbar, bis er ersetzt wird.
  const steckbriefAuswahl = (k, liste, wert) => `<select name="sb_${k}" id="sb-${k}"><option value="">– keine Vorgabe –</option>${wert && !liste.includes(wert) ? `<option value="${esc(wert)}" selected>${esc(wert)} (bisher, bitte neu wählen)</option>` : ""}${liste.map((o) => `<option value="${esc(o)}"${o === wert ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`;

  // Liest das Einrichtungsformular. Leere Streckenzeilen bleiben für die Anzeige stehen, der Server ignoriert sie.
  function sichtungAusFormular(f) {
    const fd = new FormData(f);
    const w = Object.fromEntries(fd.entries());
    const ir = fd.getAll("sb_ir"), namen = fd.getAll("sb_name");
    const strecken = fd.getAll("sb_bib").map((bib, i) => {
      const s = d.strecken.find((x) => x.id === bib);
      return s ? { bib: s.id, name: streckeLabel(s), g61: s.g61, iracing: ir[i] } : { bib: "", name: String(namen[i] || "").trim(), iracing: ir[i] };
    });
    return { sichtungVon: w.sichtungVon, sichtungBis: w.sichtungBis, sichtungRunden: w.sichtungRunden, sichtungWertung: w.sichtungWertung, sichtungGrenzen: w.sichtungGrenzen, sichtungTempMin: w.sichtungTempMin, sichtungTempMax: w.sichtungTempMax, sichtungTankMin: w.sichtungTankMin, sichtungStrecken: strecken, sichtungSteckbrief: Object.fromEntries(STECKBRIEF.map(([k]) => [k, w[`sb_${k}`] || ""])) };
  }

  async function sichtungLaden() {
    const id = serieId;
    sichtung = { serie: id, laedt: true, daten: sichtung && sichtung.serie === id ? sichtung.daten : null };
    zeichne();
    // Eine Erfolgsmeldung der vorigen Aktion bleibt stehen.
    const vorher = meldung;
    const a = await sende({ aktion: "sichtung-stand", serie: id }, "");
    if (a && vorher && !vorher.fehler) meldung = vorher;
    if (serieId !== id) return;
    sichtung = { serie: id, laedt: false, daten: a ? a.sichtung : sichtung.daten };
    zeichne();
  }

  function sichtungEinrichtung(serie) {
    const w = sichtungForm.werte;
    const bib = [...d.strecken].filter((s) => s.g61).sort((a, b) => streckeLabel(a).localeCompare(streckeLabel(b), "de"));
    const zeilen = [...(w.sichtungStrecken || [])];
    while (zeilen.length < 3) zeilen.push({});
    const zeile = (s) => `<div class="a-sicht-strecke"><select name="sb_bib" aria-label="Strecke aus der Bibliothek"><option value="">– aus der Bibliothek –</option>${bib.map((x) => `<option value="${esc(x.id)}"${x.id === s.bib ? " selected" : ""}>${esc(streckeLabel(x))}</option>`).join("")}</select><input name="sb_ir" type="number" min="1" value="${esc(s.iracing ?? "")}" placeholder="iRacing-ID" aria-label="iRacing-Strecken-ID"><input name="sb_name" value="${esc(s.bib ? "" : s.name || "")}" maxlength="80" placeholder="Name (nur ohne Bibliothek)" aria-label="Name der Strecke"></div>`;
    return `<form class="a-karte a-form" id="f-sichtung" novalidate>
      <div class="a-kartenkopf"><h2>Sichtung einrichten: ${esc(serie.name)}</h2></div>
      ${abschnittForm(1, "Zeitraum und Wertung", `<div class="a-felder unten">
        ${feld("Von", eingabe("sichtungVon", w.sichtungVon || "", 'type="date"'))}
        ${feld("Bis (letzter Tag)", eingabe("sichtungBis", w.sichtungBis || "", 'type="date"'))}
        ${feld("Runden am Stück", eingabe("sichtungRunden", w.sichtungRunden ?? 7, 'type="number" min="1" max="50"'))}
        ${feld("Wertung", auswahl("sichtungWertung", w.sichtungWertung || "beste", Object.entries(WERTUNG)))}
        ${feld("Pace-Grenzen (%)", eingabe("sichtungGrenzen", Array.isArray(w.sichtungGrenzen) ? w.sichtungGrenzen.join(" / ").replace(/\./g, ",") : w.sichtungGrenzen || "", 'placeholder="101,5 / 103" autocomplete="off"'))}
      </div><p class="a-hinweis">Je eine Grenze zwischen zwei Klassen, von oben nach unten (${esc(serie.klassen.map((k) => k.name).join(", "))}). „101,5 / 103“ heißt: bis 101,5 % die oberste Klasse, bis 103 % die zweite, darüber die nächste. Leer lassen für die Standardwerte. Es zählt der Mittelwert über alle Strecken.</p>`)}
      ${abschnittForm(2, "Strecken", `<div class="a-spalte">${zeilen.map(zeile).join("")}</div><button type="button" class="a-knopf zweit klein" data-sicht-strecke-neu="1"${zeilen.length >= 5 ? " hidden" : ""}>Strecke hinzufügen</button>`, "Wähle die Strecke aus der Bibliothek (Import aus Garage 61). Fehlt sie dort, trag die iRacing-Strecken-ID und einen Namen ein. Leere Zeilen werden ignoriert.")}
      ${abschnittForm(3, "Server-Vorgaben für die Fahrer", `<div class="a-felder zwei">
        ${STECKBRIEF.map(([k, t, hilfe, liste]) => `<div class="a-feld"><label for="sb-${k}">${esc(t)}</label>${steckbriefAuswahl(k, liste, (w.sichtungSteckbrief || {})[k] || "")}<small class="a-hinweis">${esc(hilfe)}</small></div>`).join("")}
      </div>`, "Die Fahrer sehen diese Vorgaben im Fahrerbereich und stellen damit in iRacing ihre Testfahrt ein. „Keine Vorgabe“ heißt: frei wählbar.")}
      ${abschnittForm(4, "Automatische Prüfung der Runden", `<div class="a-feld"><label for="sb-temp-von">Streckentemperatur in °C</label><div class="a-bereich">${eingabe("sichtungTempMin", w.sichtungTempMin ?? "", 'id="sb-temp-von" type="number" min="-20" max="80" placeholder="von" aria-label="Streckentemperatur von"')}<span>bis</span>${eingabe("sichtungTempMax", w.sichtungTempMax ?? "", 'type="number" min="-20" max="80" placeholder="bis" aria-label="Streckentemperatur bis"')}</div></div>
        <div class="a-feld"><label for="sb-tank">Mindest-Tank beim Start in Litern</label><div class="a-bereich">${eingabe("sichtungTankMin", w.sichtungTankMin ?? "", 'id="sb-tank" type="number" min="1" max="200" placeholder="egal"')}<span>Liter</span></div><small class="a-hinweis">Zählt der Tankstand zu Beginn des Stints (Outlap). Verhindert schnelle Runden mit fast leerem Tank. Leer lassen, wenn egal.</small></div>
        <ul class="a-regeln"><li>Runden außerhalb dieses Bereichs zählen nicht. Leer lassen, wenn die Temperatur egal ist.</li><li>Runden mit Regen oder nasser Strecke zählen nie.</li><li>Ist oben eine Lufttemperatur vorgegeben, zählen nur Runden mit höchstens einem Grad Abweichung.</li><li>Den Track State prüft die Website nicht: Garage 61 meldet ihn anders als in iRacing eingestellt (eingestellt 50 %, gemeldet 57 %). Der gemessene Wert beim Start steht beim Versuch.</li><li>Die gemessenen Werte stehen im Stand bei jedem Versuch.</li><li>Nur Runden mit dem in der Season gemeldeten Auto und auf den Strecken oben zählen.</li><li>Das Setup lässt sich nicht prüfen.</li></ul>`, "Diese Regeln wendet die Website selbst auf die Runden aus Garage 61 an.")}
      ${formLeiste("Einrichtung speichern")}
    </form>`;
  }

  function sichtungTab() {
    const serie = d.serien.find((s) => s.id === serieId);
    const kopf = (inhalt) => `<section class="a-karte"><div class="a-kartenkopf"><h2>Sichtung</h2>${serienAuswahl()}</div>${inhalt}</section>`;
    if (!serie) return kopf('<p class="a-leer">Leg zuerst eine Season an.</p>');
    if (serie.typ === "event" || serie.ohneKlassen) return kopf('<p class="a-leer">Diese Serie hat keine Klassen, eine Sichtung braucht sie nicht.</p>');
    if (sichtungForm && sichtungForm.serie === serie.id) return sichtungEinrichtung(serie);
    if (serie.einstufungArt !== "sichtung") return kopf(`<p class="a-leer">${esc(serie.name)} wird nach iRating eingestuft.</p><div class="a-leiste"><button type="button" class="a-knopf" data-sichtung-einrichten="1">Sichtung einrichten</button></div><p class="a-hinweis">Mit Sichtung bestimmen Trainingsrunden aus Garage 61 die Klassen: Die Fahrer bauen einen festen Server als Offline-Testfahrt nach und geben je Strecke ihr bestes Ergebnis ab.</p>`);
    if (!sichtung || sichtung.serie !== serie.id) setTimeout(sichtungLaden);
    const v = sichtung && sichtung.serie === serie.id ? sichtung.daten : null;
    const laedt = !v || (sichtung && sichtung.laedt);
    const strecken = serie.sichtungStrecken || [];
    const b = serie.sichtungSteckbrief || {};
    const temp = serie.sichtungTempMin !== null && serie.sichtungTempMin !== undefined || serie.sichtungTempMax !== null && serie.sichtungTempMax !== undefined ? `${serie.sichtungTempMin ?? "?"} bis ${serie.sichtungTempMax ?? "?"} °C` : "egal";
    const fakten = [["Zeitraum", serie.sichtungVon && serie.sichtungBis ? `${datumKurz(serie.sichtungVon)} bis ${datumKurz(serie.sichtungBis)}` : "noch offen"], ["Strecken", strecken.length ? strecken.map((s, i) => `${i + 1}. ${s.name}`) : "noch keine"], ["Gültig", `${serie.sichtungRunden || 7} saubere Runden am Stück`], ["Wertung", WERTUNG[serie.sichtungWertung] || WERTUNG.beste], ["Grenzen", serie.klassen.map((k, i) => (i < (serie.sichtungGrenzen || []).length ? `${k.name} bis ${String(serie.sichtungGrenzen[i]).replace(".", ",")} %` : `${k.name} darüber`)).join(" · ")], ["Streckentemperatur", temp], ["Tank beim Start", serie.sichtungTankMin ? `mindestens ${serie.sichtungTankMin} Liter` : "egal"], ...STECKBRIEF.map(([k, t]) => [t, b[k]]).filter(([, x]) => x)];
    const fehltEinrichtung = !(serie.sichtungVon && serie.sichtungBis && strecken.length);
    const einrichtung = `<section class="a-karte"><div class="a-kartenkopf"><h2>Sichtung: ${esc(serie.name)}</h2><div class="a-leiste">${serienAuswahl()}<button type="button" class="a-knopf zweit klein" data-sichtung-einrichten="1">Einrichtung ändern</button></div></div>
      ${fehltEinrichtung ? '<p class="a-meldung fehler">Die Sichtung ist noch nicht fertig eingerichtet: Es fehlen Zeitraum oder Strecken.</p>' : ""}
      <dl class="a-fakten">${fakten.map(([t, x]) => `<div${Array.isArray(x) ? ' class="breit"' : ""}><dt>${esc(t)}</dt><dd>${Array.isArray(x) ? x.map(esc).join("<br>") : esc(x)}</dd></div>`).join("")}</dl>
      <p class="a-hinweis">Garage-61-Team: <a href="${esc((v && v.teamLink) || "https://garage61.net")}" target="_blank" rel="noopener">${esc((v && v.teamLink) || "wird geladen")}</a> · Beitritt nur mit Freigabe. Die Sichtung ist intern, Fahrer sehen nur ihre eigenen Werte.</p></section>`;
    if (laedt && !v) return `${einrichtung}<section class="a-karte"><h2>Stand</h2><p class="a-leer">Lade Runden aus Garage 61 …</p></section>`;
    if (!v) return einrichtung;
    const name = (id) => (v.klassen.find((k) => k.id === id) || {}).name || "–";
    const offen = v.fahrer.filter((f) => f.vorschlag && f.vorschlag !== f.fest).length;
    // Gemessene Bedingungen des Versuchs, zum Vergleich mit den Vorgaben
    const spanne = (w, e) => (w ? `${String(w[0]).replace(".", ",")}${w[1] !== w[0] ? `–${String(w[1]).replace(".", ",")}` : ""} ${e}` : "");
    // Messwerte eingeklappt, damit alle Zeilen gleich hoch bleiben
    const messung = (b) => (b ? `<details class="a-messung"><summary>Messwerte</summary>${[b.strecke && `Strecke ${spanne(b.strecke, "°C")}`, b.luft && `Luft ${spanne(b.luft, "°C")}`, b.gummiStart ? `Track State ${spanne(b.gummiStart, "%")}` : b.gummi && `Track State ${spanne(b.gummi, "%")}`, b.tank && `Tank ${spanne(b.tank, "l")}`].filter(Boolean).map((x) => `<small>${esc(x)}</small>`).join("")}</details>` : "");
    // Jede Strecken-Zelle gleich aufgebaut: Status (mit Zurücksetzen), darunter Zeit und Abstand, darunter Messwerte oder Grund
    const sz = (chip, rest = "", knopf = "") => `<td class="a-sz"><div class="a-sz-kopf">${chip}${knopf}</div>${rest}</td>`;
    const zelle = (z, s, f) => {
      if (z.status === "abgegeben") return sz('<span class="a-chip gruen">abgegeben</span>', `<div class="a-sz-werte"><b>${rundenzeit(z.wert)}</b><span>${prozentText(z.prozent)}</span></div>${messung(z.bedingungen)}`, `<button type="button" class="a-weg" data-sicht-zurueck="${esc(s.key)}" data-discord="${esc(f.discordId)}" data-name="${esc(f.name)}" data-strecke-name="${esc(s.name)}" title="Abgabe zurücksetzen" aria-label="Abgabe von ${esc(f.name)} für ${esc(s.name)} zurücksetzen">×</button>`);
      if (z.status === "gefahren") return sz('<span class="a-chip gelb">gefahren</span>', `<div class="a-sz-werte"><b>${rundenzeit(z.wert)}</b><span>nicht abgegeben</span></div>${messung(z.bedingungen)}`);
      if ((z.warum || []).length) return sz(`<span class="a-chip rot" title="${esc(z.warum.join("\n"))}">ungültig</span>`, `<small class="a-sz-grund" title="${esc(z.warum.join("\n"))}">${esc(z.warum[0])}</small>`);
      return sz(`<span class="a-chip">${v.vorbei ? "fehlt" : "offen"}</span>`);
    };
    const team = (f) => (f.imTeam === null ? "?" : f.imTeam ? '<span class="a-chip gruen">ja</span>' : f.teamAnfrage ? `<span class="a-chip gelb" title="Hat am ${esc(zeit(f.teamAnfrage))} bestätigt, dass die Anfrage abgeschickt ist. Bitte in Garage 61 freigeben.">angefragt</span>` : '<span class="a-chip rot">nein</span>');
    const zeile = (f) => `<tr><td><b>${esc(f.name)}</b>${f.modell ? `<small class="a-unter">${esc(f.modell)}</small>` : (serie.modelle || []).length ? '<small class="a-unter a-abweichung">kein Auto gemeldet</small>' : ""}</td><td>${team(f)}</td>${f.strecken.map((z, i) => zelle(z, v.strecken[i], f)).join("")}<td class="rechts"><b>${prozentText(f.prozent)}</b></td><td>${f.vollstaendig ? `<b>${esc(name(f.vorschlag))}</b>` : `<span class="a-chip gelb" title="Nicht jede Strecke abgegeben, es gilt iRating oder deine Einstufung">${f.strecken.filter((z) => z.status === "abgegeben").length} von ${v.strecken.length}</span>`}</td><td>${esc(name(f.nachIrating))}<small class="a-unter">${zahl(f.irating)}</small></td><td>${f.fest ? (f.fest === f.vorschlag ? '<span class="a-chip gruen">Übernommen</span>' : `<span class="a-chip gelb">${esc(name(f.fest))}</span>`) : '<span class="a-chip">nach iRating</span>'}</td></tr>`;
    // Eine Tabelle je Fahrzeugklasse und Fahrerklasse, etwa „GT3 PM“, „GT3 AM“, „GT4 PM“, „GT4 AM“. Maßgeblich ist die aktuell gültige Klasse.
    const fzListe = (serie.fahrzeugklassen || []).length > 1 ? serie.fahrzeugklassen : [null];
    const klasseVon = (f) => f.fest || f.nachIrating || "";
    const gruppen = fzListe.flatMap((fz) => v.klassen.map((k) => ({ titel: [fz, k.name].filter(Boolean).join(" "), fahrer: v.fahrer.filter((f) => (fz === null || f.fahrzeugklasse === fz) && klasseVon(f) === k.id) })));
    const zugeteilt = new Set(gruppen.flatMap((g) => g.fahrer));
    const rest = v.fahrer.filter((f) => !zugeteilt.has(f));
    if (rest.length) gruppen.push({ titel: "Ohne Einstufung", fahrer: rest });
    const tabellenKopf = `<thead><tr><th>Fahrer</th><th>Team</th>${v.strecken.map((s) => `<th class="a-sz" title="${esc(s.name)}">${esc(kurzerStreckenname(s.name))}</th>`).join("")}<th class="rechts">Schnitt</th><th>Vorschlag</th><th>Nach iRating</th><th>Aktuell</th></tr></thead>`;
    const tabellen = gruppen.map((g) => `<div class="a-sicht-gruppe"><h3>${esc(g.titel)}<span class="a-chip">${g.fahrer.length} Fahrer</span></h3>${g.fahrer.length ? `<div class="a-scroll"><table class="a-sicht-tabelle">${tabellenKopf}<tbody>${g.fahrer.map(zeile).join("")}</tbody></table></div>` : '<p class="a-leer">Noch niemand in dieser Klasse.</p>'}</div>`).join("");
    const zaehlen = (st) => v.fahrer.reduce((n, f) => n + f.strecken.filter((z) => z.status === st).length, 0);
    const kachel = (w, t, art) => `<div class="a-kennzahl ${w && art ? art : ""}${+w === 0 ? " null" : ""}"><b>${w}</b><span>${esc(t)}</span></div>`;
    const auswahlFahrer = `<option value="">Fahrer wählen</option>${v.fahrer.map((f) => `<option value="${esc(f.discordId)}">${esc(f.name)}</option>`).join("")}`;
    const unbekannt = v.unbekannt.length ? `<section class="a-karte a-karte-info"><div class="a-kartenkopf"><h2>Nicht zugeordnet</h2><span class="a-chip gelb">${v.unbekannt.length}</span></div><p class="a-hinweis">Diese Garage-61-Fahrer sind auf den Sichtungsstrecken gefahren, ihr Name passt aber zu keinem oder zu mehreren Fahrern der Season. Ordne sie von Hand zu.</p><div class="a-liste">${v.unbekannt.map((u) => `<div class="a-abschluss"><span><b>${esc(u.name || u.slug)}</b><small>${esc(u.slug)} · ${u.runden} Runden</small></span><div class="a-leiste"><select data-sicht-fahrer="${esc(u.slug)}" aria-label="Season-Fahrer für ${esc(u.name || u.slug)}">${auswahlFahrer}</select><button type="button" class="a-knopf klein" data-sicht-zuordnen="${esc(u.slug)}">Zuordnen</button></div></div>`).join("")}</div></section>` : "";
    const zuordnung = v.zuordnung.length ? `<details class="a-rennen"><summary>Von Hand zugeordnet (${v.zuordnung.length})</summary><ol class="a-namen">${v.zuordnung.map((z) => `<li><span>${esc(z.slug)} → ${esc(z.name || z.discordId)}</span><button type="button" class="a-weg" data-sicht-loesen="${esc(z.slug)}" aria-label="Zuordnung lösen">×</button></li>`).join("")}</ol></details>` : "";
    return `${einrichtung}
      <section class="a-karte"><div class="a-kartenkopf"><h2>Stand</h2><div class="a-leiste">${v.laeuft ? '<span class="a-chip gruen">Läuft</span>' : v.vorbei ? '<span class="a-chip">Vorbei</span>' : '<span class="a-chip gelb">Noch nicht begonnen</span>'}<button type="button" class="a-knopf zweit klein" data-sichtung-neu="1"${laedt ? " disabled" : ""}>${laedt ? "Lädt …" : "Neu laden"}</button></div></div>
        ${v.fehler ? `<p class="a-meldung fehler">${esc(v.fehler)}</p>` : ""}
        <div class="a-kennzahlen">${kachel(v.fahrer.length, "Fahrer")}${kachel(v.fahrer.filter((f) => f.vollstaendig).length, "Alle Strecken abgegeben")}${kachel(zaehlen("abgegeben"), "Abgaben")}${kachel(zaehlen("gefahren"), "Gefahren, nicht abgegeben", "warnung")}${kachel(v.fahrer.filter((f) => f.imTeam === false).length, "Nicht im Garage-61-Team", "alarm")}</div>
        ${v.fahrer.length ? tabellen : '<p class="a-leer">Noch niemand für die Season gemeldet.</p>'}
        <div class="a-leiste"><button type="button" class="a-knopf${offen ? "" : " zweit"}" data-sichtung-uebernehmen="1">${offen ? `Vorschläge übernehmen (${offen} ${offen === 1 ? "Änderung" : "Änderungen"})` : "Vorschläge erneut übernehmen"}</button></div>
        <p class="a-hinweis">„Gefahren“ ist der beste gültige Versuch, den der Fahrer noch nicht abgegeben hat. Gewertet wird nur, was abgegeben ist, Abstand und Schnitt beziehen sich auf den schnellsten abgegebenen Wert je Strecke${fzListe.length > 1 ? " in derselben Fahrzeugklasse" : ""}. Jeder Fahrer steht in der Tabelle seiner aktuellen Klasse und wechselt sie, wenn du Vorschläge übernimmst. Übernommen werden nur Fahrer mit allen Strecken. Alle anderen bleiben nach iRating eingestuft, bis du sie im Reiter „Fahrer“ von Hand setzt. Mit × setzt du eine Abgabe zurück, der Fahrer kann dann neu abgeben.</p>
        ${zuordnung}
      </section>${unbekannt}`;
  }

  /* ---------- Alle registrierten Fahrer, unabhängig von Seasons ---------- */
  let fahrerAnsicht = "alle";   // "alle" (Standard) oder "serie"; Stewards sehen immer „alle“
  let fahrerSeite = "liste";    // in „Nach Season“: "liste", "fahrzeuge" oder "starter"
  let alleFilter = "alle";
  let alleFahrer = null;
  let alleFahrerLaedt = false;
  let nummernSperren = null;    // nur für die Rennleitung, null = nicht geladen
  let nummernForm = null;       // offene Karte mit Eingaben, damit sie ein Neuzeichnen übersteht
  async function alleFahrerLaden() {
    alleFahrerLaedt = true;
    const a = await fetch(`${API}&nur=fahrer`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    alleFahrerLaedt = false;
    alleFahrer = (a && a.fahrer) || [];
    nummernSperren = (a && a.nummernSperren) || null;
    if (tab === "fahrer" && fahrerAnsicht === "alle") zeichne();
  }
  const ansichtSchalter = () => `<div class="a-leiste">${[["alle", "Alle registrierten"], ["serie", "Nach Season"]].map(([id, t]) => `<button type="button" class="a-filter" data-fahrer-ansicht="${id}" aria-pressed="${fahrerAnsicht === id}">${t}</button>`).join("")}</div>`;
  const aktiveSerien = (f) => f.serien.filter((s) => !s.beendet);

  function alleFahrerZeile(f) {
    const bild = f.bild && f.pid ? `<img class="a-avatar" src="${esc(window.LigaKarte.avatarVon(f.pid, f.bild))}" alt="" width="34" height="34" loading="lazy">` : `<span class="a-avatar leer" aria-hidden="true">${esc(String(f.name).trim().charAt(0).toUpperCase())}</span>`;
    const serien = aktiveSerien(f).map((s) => `<span class="a-chip a-chip-season ${serienFarbe(s.id)}">${esc(s.name)}</span>`).join(" ") || '<span class="a-chip">Keine</span>';
    const uebersicht = f.uebersicht === true ? '<span class="a-chip gruen">Sichtbar</span>' : f.uebersicht === false ? '<span class="a-chip">Nein</span>' : '<span class="a-chip gelb">Nicht gefragt</span>';
    // Eine offene Anfrage lässt sich von Hand schließen, etwa nach einer Ablehnung oder wenn jemand nie beigetreten ist
    const erledigtKnopf = f.g61 === "gemeldet" && !istSteward() ? ` <button type="button" class="a-knopf zweit klein" data-g61-erledigt="${esc(f.discordId)}" data-name="${esc(f.name)}" title="Anfrage schließen, Status zurücksetzen">Erledigt</button>` : "";
    const g61 = ({ team: '<span class="a-chip gruen">Im Team</span>', gemeldet: `<span class="a-chip gelb"${f.g61Anfrage ? ` title="Angefragt am ${esc(datumKurz(f.g61Anfrage))}"` : ""}>Wartet</span>`, ausgetreten: '<span class="a-chip" title="War im Team, ist jetzt nicht mehr drin">Ausgetreten</span>', unbekannt: '<span class="a-chip">?</span>' }[f.g61] || '<span class="a-chip">–</span>') + erledigtKnopf;
    const discord = f.discord.rolle ? `<span class="a-chip gruen" title="${esc(f.discord.name ? `Servername: ${f.discord.name}` : "Servername noch nicht gesetzt")}">${f.discord.fahrerRolle ? "Fahrer" : "Interessent"}${f.discord.name ? " · Name" : ""}</span>` : '<span class="a-chip gelb">Offen</span>';
    return `<tr data-suche="${esc(`${f.name} ${f.custId} ${teamSuche(f)} ${f.nummer || ""} ${f.serien.map((s) => s.name).join(" ")}`.toLowerCase())}">
      <td><div class="a-fahrer">${bild}<div>${akteName(f.name, f.custId, f.discordId, `<b>${f.nummer ? `<span class="a-nr">#${esc(f.nummer)}</span> ` : ""}${window.LigaKarte.flagge(f.land)}${esc(f.name)}</b>`)}${teamZeile(f)}${f.nummerWunsch ? `<small>Nummernwunsch #${esc(f.nummerWunsch)}</small>` : ""}${f.gesperrt ? ' <span class="a-chip rot">Gesperrt</span>' : ""}</div></div></td>
      <td>${esc(f.custId) || "–"}</td>
      <td class="rechts">${zahl(f.irating)}</td>
      <td class="a-zelle-seasons">${serien}</td>
      <td>${uebersicht}</td>
      <td class="a-zelle-g61">${g61}</td>
      <td>${discord}</td>
      <td>${f.gespeichert ? esc(datumKurz(f.gespeichert)) : "–"}</td>
    </tr>`;
  }

  // Gesperrte Startnummern: Liste mit Fahrern, die eine davon schon haben, und Formular
  function nummernKarte() {
    if (istSteward() || !nummernSperren) return "";
    const zeilen = nummernSperren.map((e) => {
      const nr = e.von === e.bis ? `#${e.von}` : `#${e.von} bis #${e.bis}`;
      const drin = (n) => n && Number(n) >= e.von && Number(n) <= e.bis;
      const hat = alleFahrer.filter((f) => drin(f.nummer)).map((f) => akteName(f.name, f.custId, f.discordId, `#${esc(f.nummer)} ${esc(f.name)}`));
      return `<div class="a-abschluss s-rot"><span><b><span class="a-nr">${esc(nr)}</span></b>${e.grund ? `<small>${esc(e.grund)}</small>` : ""}${hat.length ? `<small class="a-warn-text">Fährt schon damit: ${hat.join(", ")}</small>` : ""}</span><button type="button" class="a-knopf zweit klein" data-nummern-frei="${esc(e.von)}" data-bis="${esc(e.bis)}" data-text="${esc(nr)}">Freigeben</button></div>`;
    }).join("");
    const w = nummernForm || {};
    return `<details class="a-karte a-einstellung" data-nummern-karte${nummernForm ? " open" : ""}><summary><b>Gesperrte Startnummern</b> <span class="a-hinweis">${nummernSperren.length ? `${nummernSperren.length} ${nummernSperren.length === 1 ? "Eintrag" : "Einträge"}` : "keine"}</span></summary>
      <p class="a-hinweis">Diese Nummern können Fahrer nicht selbst wählen. Wer eine davon schon hat, behält sie. Über „Profil bearbeiten“ in der Akte könnt ihr sie trotzdem vergeben.</p>
      <form class="a-leiste" data-nummern-form><input name="nummern" value="${esc(w.nummern || "")}" placeholder="Nummern, z. B. 1, 88, 100-110" aria-label="Startnummern" maxlength="200" autocomplete="off" required style="flex:1 1 200px"><input name="grund" value="${esc(w.grund || "")}" placeholder="Grund (freiwillig, nur intern)" aria-label="Grund, nur intern sichtbar" maxlength="120" autocomplete="off" style="flex:1 1 200px"><button type="submit" class="a-knopf klein">Sperren</button></form>
      ${zeilen ? `<div class="a-liste">${zeilen}</div>` : ""}</details>`;
  }

  function alleFahrerTab() {
    if (alleFahrer === null && !alleFahrerLaedt) alleFahrerLaden();
    const kopf = `<div class="a-kartenkopf"><h2>Fahrer</h2>${istSteward() ? "" : ansichtSchalter()}</div>`;
    if (alleFahrer === null) return `${akteHtml()}<section class="a-karte">${kopf}<p class="a-leer">Lade alle registrierten Fahrer …</p></section>`;
    const liste = alleFahrer;
    const gruppen = {
      alle: liste,
      ohne: liste.filter((f) => !aktiveSerien(f).length),
      season: liste.filter((f) => aktiveSerien(f).length),
      offen: liste.filter((f) => f.uebersicht === null),
      sichtbar: liste.filter((f) => f.uebersicht === true),
      g61team: liste.filter((f) => f.g61 === "team"),
      g61wartet: liste.filter((f) => f.g61 === "gemeldet"),
      ...proAmGruppen(liste),
    };
    const gezeigt = gruppen[alleFilter] || liste;
    const chips = [["alle", `Alle ${liste.length}`], ["season", `In einer Season ${gruppen.season.length}`], ["ohne", `Ohne Season ${gruppen.ohne.length}`], ["offen", `Übersicht nicht gefragt ${gruppen.offen.length}`]].map(([id, t]) => `<button type="button" class="a-filter" data-alle-filter="${id}" aria-pressed="${alleFilter === id}">${esc(t)}</button>`).join("");
    // Jede Kachel filtert die Liste darunter, ein zweiter Klick zeigt wieder alle.
    const kachel = (filter, t, art) => { const w = gruppen[filter].length; return `<button type="button" class="a-kennzahl ${w && art ? art : ""}${w === 0 ? " null" : ""}" data-alle-filter="${filter}" aria-pressed="${alleFilter === filter}"><b>${w}</b><span>${esc(t)}</span></button>`; };
    return `${akteHtml()}${nummernKarte()}<section class="a-karte">${kopf}
      <div class="a-kennzahlen">${kachel("alle", "Registriert")}${kachel("pro", `PRO ab ${zahl(PRO_AB)}`)}${kachel("am", `AM bis ${zahl(PRO_AB - 1)}`)}${kachel("season", "In einer Season")}${kachel("ohne", "Ohne Season")}${kachel("sichtbar", "In der Fahrerübersicht")}${kachel("g61team", "Im Garage-61-Team")}${kachel("g61wartet", "Garage 61 wartet", "warnung")}</div>
      ${liste.length ? `<div class="a-leiste">${chips}<input type="search" id="a-fahrer-suche" class="a-suche" placeholder="Fahrer, ID, Team oder Season suchen" aria-label="Fahrer suchen"></div>
      ${gezeigt.length ? `<div class="a-scroll"><table><thead><tr><th>Fahrer</th><th>iRacing-ID</th><th class="rechts">iRating</th><th>Seasons</th><th>Fahrerübersicht</th><th>Garage 61</th><th>Discord</th><th>Gespeichert</th></tr></thead><tbody>${gezeigt.map(alleFahrerZeile).join("")}</tbody></table></div>` : '<p class="a-leer">Keine Fahrer in dieser Ansicht.</p>'}
      <p class="a-hinweis">Alle Fahrer mit Profil im Fahrerbereich, auch ohne Season. Die Kacheln PRO und AM filtern nach dem Sports-Car-iRating, nur hier im Cockpit. „Gespeichert“ ist die letzte Änderung am Profil. Garage 61 wird über den Namen erkannt. Die Fahrerübersicht entscheidet jeder Fahrer selbst.</p>` : '<p class="a-leer">Noch niemand registriert.</p>'}
    </section>`;
  }

  /* ---------- Teams: Übersicht und Eingriffe der Rennleitung ---------- */
  const TEAMFARBEN = [["rot", "Rot"], ["blau", "Blau"], ["lila", "Lila"], ["gruen", "Grün"], ["gelb", "Gelb"], ["tuerkis", "Türkis"]];
  let teamsDaten = null;
  let teamsLaedt = false;
  let teamEdit = null;
  async function teamsLaden() {
    teamsLaedt = true;
    const a = await fetch(`${API}&nur=teams`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    teamsLaedt = false;
    teamsDaten = (a && a.teams) || [];
    if (tab === "teams") zeichne();
  }
  function teamKarte(t) {
    const mitglieder = t.mitglieder.map((m) => `<li><span>${m.nummer ? `<span class="a-nr">#${esc(m.nummer)}</span> ` : ""}${esc(m.name)}${m.chef ? ' <span class="a-chip gold">Chef</span>' : ""}</span><button type="button" class="a-weg" data-team-raus="${esc(t.id)}" data-fahrer="${esc(m.discordId)}" data-fahrer-name="${esc(m.name)}" data-name="${esc(t.name)}" aria-label="${esc(m.name)} aus dem Team entfernen">×</button></li>`).join("");
    const form = teamEdit === t.id ? `<form class="a-form" id="a-team-form" data-team="${esc(t.id)}"><div class="a-raster">${feld("Name", eingabe("name", t.name, 'maxlength="40"'))}${feld("Kürzel", eingabe("kuerzel", t.kuerzel, 'maxlength="4"'))}${feld("Farbe", auswahl("farbe", t.farbe, TEAMFARBEN))}</div><div class="a-leiste"><button type="submit" class="a-knopf">Speichern</button><button type="button" class="a-knopf zweit" data-team-edit="">Abbrechen</button></div></form>` : "";
    const logo = t.logo ? `<img class="a-team-logo" src="api/liga?r=bild&k=team-${encodeURIComponent(t.id)}&v=${encodeURIComponent(t.logo)}" alt="" width="36" height="36">` : "";
    return `<section class="a-karte"><div class="a-kartenkopf"><h2>${logo || `<span class="a-chip hell">${esc(t.kuerzel)}</span> `}${esc(t.name)}</h2><div class="a-leiste">${t.anfragen ? `<span class="a-chip gelb">${t.anfragen} offene Anfrage${t.anfragen === 1 ? "" : "n"}</span>` : ""}${t.logo ? `<button type="button" class="a-knopf weg klein" data-team-logo-weg="${esc(t.id)}" data-name="${esc(t.name)}">Logo entfernen</button>` : ""}<a class="a-knopf zweit klein" href="/teams?id=${encodeURIComponent(t.id)}" target="_blank" rel="noopener">Teamseite</a><button type="button" class="a-knopf zweit klein" data-team-edit="${esc(t.id)}">Bearbeiten</button><button type="button" class="a-knopf gefahr klein" data-team-loeschen="${esc(t.id)}" data-name="${esc(t.name)}">Löschen</button></div></div>
      ${form}
      <ol class="a-namen">${mitglieder}</ol>
      <p class="a-hinweis">Gegründet am ${esc(datumKurz(t.erstellt))} · ${t.mitglieder.length} ${t.mitglieder.length === 1 ? "Fahrer" : "Fahrer"}</p>
    </section>`;
  }
  function teamsTab() {
    if (teamsDaten === null && !teamsLaedt) teamsLaden();
    const kopf = `<section class="a-karte"><div class="a-kartenkopf"><h2>Teams</h2>${teamsDaten ? `<span class="a-chip">${teamsDaten.length} ${teamsDaten.length === 1 ? "Team" : "Teams"} · ${teamsDaten.reduce((n, t) => n + t.mitglieder.length, 0)} Fahrer</span>` : ""}</div>`;
    if (teamsDaten === null) return `${kopf}<p class="a-leer">Lade Teams …</p></section>`;
    return `${kopf}<p class="a-hinweis">Fahrer gründen Teams im Fahrerbereich und laden per Link ein oder nehmen Anfragen an. Hier kann die Rennleitung umbenennen, Fahrer entfernen und Teams löschen.</p>${teamsDaten.length ? "" : '<p class="a-leer">Noch keine Teams.</p>'}</section>${teamsDaten.map(teamKarte).join("")}`;
  }

  // Welche Fahrzeuge die Fahrer der Season gewählt haben, je Fahrzeugklasse. Klick auf ein Fahrzeug zeigt die Fahrer.
  function fahrzeugeImFeld(serie, fahrer) {
    if (!(serie.modelle || []).length || !fahrer.length) return "";
    const reihe = serie.fahrzeugklassen || [];
    const je = new Map();
    fahrer.forEach((f) => { const k = f.fahrzeugklasse || ""; if (!je.has(k)) je.set(k, []); je.get(k).push(f); });
    const rang = (k) => (reihe.includes(k) ? reihe.indexOf(k) : k ? reihe.length : reihe.length + 1);
    const name = (f) => `${f.nummer ? `#${f.nummer} ` : ""}${f.name}`;
    const block = ([k, liste]) => {
      const autos = new Map();
      liste.filter((f) => f.modell).forEach((f) => { if (!autos.has(f.modell)) autos.set(f.modell, []); autos.get(f.modell).push(f); });
      const sortiert = [...autos].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "de"));
      const ohne = liste.filter((f) => !f.modell);
      const zeile = ([m, fs]) => `<li><details><summary><span>${esc(m)}</span><b>${fs.length}</b><i aria-hidden="true" style="width:${Math.round((fs.length / liste.length) * 100)}%"></i></summary><p>${fs.map((f) => akteName(f.name, f.custId, f.discordId, esc(name(f)))).join(", ")}</p></details></li>`;
      return `<div class="a-fzf-klasse" style="--fz:${k ? window.LigaKarte.fahrzeugFarbe(k) : "var(--a-leise)"}">
        <header>${k ? fahrzeugChip(k) : "<b>Ohne Klasse</b>"}<small>${liste.length} ${liste.length === 1 ? "Fahrer" : "Fahrer"} · ${sortiert.length} ${sortiert.length === 1 ? "Modell" : "Modelle"}</small></header>
        ${sortiert.length ? `<ul>${sortiert.map(zeile).join("")}</ul>` : ""}
        ${ohne.length ? `<p class="a-fzf-ohne"><span>Noch kein Fahrzeug: ${ohne.map((f) => esc(name(f))).join(", ")}</span></p>` : ""}
      </div>`;
    };
    const gewaehlt = fahrer.filter((f) => f.modell).length;
    const offen = fahrer.length - gewaehlt;
    return `<div class="a-leiste a-fzf-kopf"><span class="a-chip${offen ? "" : " gruen"}">${gewaehlt} von ${fahrer.length} gewählt</span>${offen ? `<button type="button" class="a-knopf zweit klein" data-fahrer-filter="ohneauto">${offen} ohne Fahrzeug in der Liste zeigen</button>` : ""}</div>
      <div class="a-fzf">${[...je].sort((a, b) => rang(a[0]) - rang(b[0])).map(block).join("")}</div>
      <p class="a-hinweis">Klick auf ein Fahrzeug zeigt, wer es fährt. Ändern kann die Rennleitung das Fahrzeug in der Fahrerliste in der Spalte „Fahrzeug“, Wechselanträge der Fahrer erscheinen im Cockpit unter „Zu entscheiden“.</p>`;
  }

  function fahrerTab() {
    if (fahrerAnsicht === "alle" || istSteward()) return alleFahrerTab();
    if (!d.serien.length) return `<section class="a-karte">${ansichtSchalter()}<p class="a-leer">Leg zuerst eine Serie an.</p></section>`;
    const serie = d.serien.find((s) => s.id === serieId);
    const det = d.details;
    const ohneProfil = det.fahrer.filter((f) => !f.custId);
    const abweichend = det.fahrer.filter(abweichung);
    const ohneAuto = (serie.modelle || []).length ? det.fahrer.filter((f) => !f.modell) : [];
    const gruppen = { alle: det.fahrer, season: det.fahrer.filter((f) => f.mitglied), einzeln: det.fahrer.filter((f) => !f.mitglied), profil: ohneProfil, abweichung: abweichend, ohneauto: ohneAuto, ...proAmGruppen(det.fahrer) };
    const filter = gruppen[fahrerFilter] || det.fahrer;
    const chips = [["alle", `Alle ${det.fahrer.length}`], ["profil", `Ohne Profil ${ohneProfil.length}`], ["abweichung", `iRating-Abweichung ${abweichend.length}`], ...((serie.modelle || []).length ? [["ohneauto", `Ohne Fahrzeug ${ohneAuto.length}`]] : [])].map(([id, t]) => `<button type="button" class="a-filter" data-fahrer-filter="${id}" aria-pressed="${fahrerFilter === id}">${esc(t)}</button>`).join("");
    // Jede Kachel filtert die Liste, ein zweiter Klick zeigt wieder alle.
    const kachel = (_, t, art, id) => { const w = gruppen[id].length; return `<button type="button" class="a-kennzahl ${w && art ? art : ""}${w === 0 ? " null" : ""}" data-fahrer-filter="${id}" aria-pressed="${fahrerFilter === id}"><b>${w}</b><span>${esc(t)}</span></button>`; };
    const liste = (r, l) => l.map((f, i) => `<li><span>${i + 1}. ${esc(f.name)}</span>${fahrzeugChip(f.fahrzeugklasse)}<button type="button" class="a-weg" data-aus-rennen="${esc(r.id)}" data-fahrer="${esc(f.discordId)}" data-name="${esc(f.name)}" aria-label="${esc(f.name)} aus dem Rennen nehmen">×</button></li>`).join("");
    const rennen = det.rennen.map((r) => `<details class="a-rennen"><summary>${esc(r.titel)} · ${esc(zeit(r.start))} · ${r.starter.length}/${r.plaetze}${r.warteliste.length ? ` · ${r.warteliste.length} warten` : ""}</summary>
        ${r.starter.length ? `<ol class="a-namen">${liste(r, r.starter)}</ol>` : '<p class="a-hinweis" style="padding:0 12px 10px">Noch niemand gemeldet.</p>'}
        ${r.warteliste.length ? `<h4>Warteliste</h4><ol class="a-namen">${liste(r, r.warteliste)}</ol>` : ""}</details>`).join("");
    // Unterseiten statt einer langen Seite: Fahrerliste, Fahrzeuge im Feld, Starterlisten
    const mitAutos = (serie.modelle || []).length > 0;
    if (fahrerSeite === "fahrzeuge" && !mitAutos) fahrerSeite = "liste";
    const gewaehlt = det.fahrer.filter((f) => f.modell).length;
    const unterReiter = [["liste", "Fahrerliste", det.fahrer.length], ...(mitAutos ? [["fahrzeuge", "Fahrzeuge im Feld", `${gewaehlt}/${det.fahrer.length}`]] : []), ["starter", "Starterlisten", det.rennen.length]];
    const reiterLeiste = `<div class="a-unterreiter" role="tablist" aria-label="Ansicht der Season">${unterReiter.map(([id, t, n]) => `<button type="button" role="tab" data-fahrer-seite="${id}" aria-selected="${fahrerSeite === id}">${t}<em>${n}</em></button>`).join("")}</div>`;
    // Umschalter an derselben Stelle wie in „Alle registrierten“, die Season-Auswahl darunter: So springt oben nichts beim Wechsel.
    const kopf = `${akteHtml()}<section class="a-karte"><div class="a-kartenkopf"><h2>Fahrer</h2>${ansichtSchalter()}</div>${seasonWahl(serie)}${reiterLeiste}`;
    if (fahrerSeite === "fahrzeuge") return `${kopf}${det.fahrer.length ? fahrzeugeImFeld(serie, det.fahrer) : '<p class="a-leer">Noch keine Fahrer gemeldet.</p>'}</section>`;
    if (fahrerSeite === "starter") return `${kopf}${rennen || '<p class="a-leer">Keine kommenden Rennen.</p>'}</section>`;
    return `${kopf}
      <div class="a-kennzahlen">${kachel(0, "Gemeldet", "", "alle")}${kachel(0, `PRO ab ${zahl(PRO_AB)}`, "", "pro")}${kachel(0, `AM bis ${zahl(PRO_AB - 1)}`, "", "am")}${kachel(0, "In der Season", "", "season")}${kachel(0, "Einzelmeldungen", "", "einzeln")}${kachel(0, "Ohne Profil", "alarm", "profil")}${kachel(0, "iRating-Abweichung", "warnung", "abweichung")}</div>
      ${det.fahrer.length ? `<div class="a-leiste">${chips}<input type="search" id="a-fahrer-suche" class="a-suche" placeholder="Fahrer, ID oder Team suchen" aria-label="Fahrer suchen"></div>
      ${filter.length ? `<div class="a-scroll"><table><thead><tr><th>Fahrer</th><th>Meldung</th><th>iRacing-ID</th><th class="rechts" title="Vom Fahrer im Profil angegeben">iRating Profil</th><th class="rechts" title="Aus dem zuletzt eingelesenen Rennergebnis">iRating letztes Rennen</th><th>Klasse</th>${(serie.modelle || []).length ? "<th>Fahrzeug</th>" : ""}<th></th></tr></thead>${proAmTabelle(filter, mitAutos ? 8 : 7, (f) => fahrerZeile(f, serie))}</table></div>` : '<p class="a-leer">Keine Fahrer in dieser Ansicht.</p>'}
      <p class="a-hinweis">„iRating Profil“ hat der Fahrer selbst angegeben. „iRating letztes Rennen“ stammt aus dem zuletzt eingelesenen Ergebnis und ist leer, solange kein Ergebnis dieses Fahrers vorliegt. Ein „!“ zeigt mehr als 150 Punkte Unterschied. PRO und AM richten sich hier nur nach dem iRating (letztes Rennen, sonst Profil) und sind nur im Cockpit zu sehen, gewertet wird nach der Spalte „Klasse“.</p>` : '<p class="a-leer">Noch keine Fahrer gemeldet.</p>'}
    </section>
    ${serie.einstufungArt === "sichtung" ? '<section class="a-karte a-karte-info"><div class="a-kartenkopf"><h2>Sichtung</h2><button type="button" class="a-knopf zweit klein" data-tab="sichtung">Zum Stand der Sichtung</button></div><p class="a-hinweis">Einrichtung, Stand je Strecke und Klassenvorschläge stehen im Menüpunkt „Sichtung“.</p></section>' : ""}`;
  }

  /* ---------- Ergebnisse und Strafen ---------- */
  const EINLESE_SCHRITTE = ["Datei einlesen", "Prüfen", "Veröffentlichen"];
  const einleseAblauf = (jetzt) => `<ol class="a-ablauf" aria-label="Ablauf beim Einlesen">${EINLESE_SCHRITTE.map((t, i) => `<li class="${i < jetzt ? "fertig" : i === jetzt ? "jetzt" : ""}"${i === jetzt ? ' aria-current="step"' : ""}><b>${i < jetzt ? "✓" : i + 1}</b>${t}</li>`).join("")}</ol>`;

  // Was an der Datei zu prüfen ist: ok, info, warn (ansehen) oder stopp (passt wahrscheinlich nicht), je mit einem Satz, was zu tun ist.
  function vorschauPruefung(v) {
    const event = (serieVon(serieId) || {}).typ === "event", p = [];
    const gemeldetDabei = v.rennen.gesamt - v.fremde.length, gemeldet = gemeldetDabei + v.fehlend.length;
    const andereDatei = '<button type="button" class="a-knopf zweit klein" data-datei-waehlen="1">Andere Datei wählen</button>';
    if (v.planRennen) p.push(["ok", `Gehört zu „${v.planRennen.titel || v.planRennen.strecke}“`, `Geplant: ${zeit(v.planRennen.start)} Uhr${v.planRennen.strecke ? `, ${v.planRennen.strecke}` : ""}. In der Datei: ${v.rennen.strecke}. Vergleiche kurz die Strecke.`]);
    else if (v.andereSeason) p.push(["stopp", "Falsche Season gewählt?", `Zu dieser Zeit war „${v.andereSeason.titel}“ in „${v.andereSeason.name}“ geplant.`, `<button type="button" class="a-knopf klein" data-vorschau-season="${esc(v.andereSeason.id)}">Zu ${esc(v.andereSeason.name)} wechseln</button>`]);
    else p.push(["stopp", "Kein Rennen zu dieser Zeit geplant", `Die Datei ist vom ${zeit(v.rennen.start)} Uhr. Nimm die richtige Datei, oder lege das Rennen zuerst unter „Rennen“ an.`, andereDatei]);
    if (v.offiziell) p.push(["stopp", "Offizielles iRacing-Rennen", "Das ist keine Ligasession. Exportiere in iRacing das Ergebnis eures eigenen Rennens.", v.planRennen || v.andereSeason ? andereDatei : ""]);
    if (!v.rennen.gewertet) p.push(["stopp", "Kein gemeldeter Fahrer in der Datei", "Prüfe, ob Season und Datei zusammenpassen."]);
    else if (gemeldet && gemeldetDabei < gemeldet / 2) p.push(["warn", `Nur ${gemeldetDabei} von ${gemeldet} gemeldeten Fahrern dabei`, "Das ist wenig. Prüfe, ob es wirklich die richtige Datei ist."]);
    else p.push(["ok", gemeldet ? `${gemeldetDabei} von ${gemeldet} gemeldeten Fahrern dabei` : "Fahrer zugelassen", "Sie werden über ihre iRacing-ID erkannt."]);
    if (v.ersetzt) p.push(["warn", "Dieses Rennen ist schon eingelesen", "Beim Veröffentlichen wird das alte Ergebnis ersetzt. Richtig ist das nur bei einer korrigierten Datei."]);
    const ohne = v.fremde.filter((f) => !f.gast).length;
    if (ohne) p.push(["info", `${ohne} Fahrer ohne Anmeldung`, `${ohne === 1 ? "Wird" : "Sie werden"} weggelassen. Soll jemand ${event ? "mitgewertet werden" : "als Gast dabei sein"}, tippe ihn unten an.`]);
    if (v.sichtung) p.push(["info", "Sichtungsrennen", "Es zählt nicht für die Tabelle. Die Rundenzeiten erscheinen danach im Reiter „Fahrer“ als Klassenvorschlag."]);
    if (v.warnungen.length) p.push(["warn", v.warnungen.length === 1 ? "Hinweis aus der Wertung" : `${v.warnungen.length} Hinweise aus der Wertung`, v.warnungen.join("\n")]);
    return p;
  }

  // Das Rennen aus der Datei: je Klasse mit Punkten und neuem Stand in der Season, Gäste darunter
  function vorschauTabellen(v) {
    const event = (serieVon(serieId) || {}).typ === "event";
    const roh = new Map(v.fahrer.map((f) => [f.name, f]));
    // Das neue Rennen steht bei gleicher Startzeit hinten.
    const nr = (v.tabelle.rennen || []).map((r) => r.start).lastIndexOf(v.rennen.start);
    const tabelle = (titel, zeilen, punkte) => `<div class="a-vs-klasse"><h4>${esc(titel)} <span class="a-chip">${zeilen.length}</span></h4><div class="a-scroll"><table><thead><tr><th class="rechts">Platz</th><th>Fahrer</th><th class="rechts a-nur-breit-zelle">Start</th><th class="rechts a-nur-breit-zelle">Runden</th><th class="rechts">Incidents</th>${punkte ? '<th class="rechts">Punkte</th><th class="rechts">Season danach</th>' : ""}</tr></thead><tbody>${zeilen.map(({ platz, name, l, f }) => {
      const x = roh.get(name) || {};
      return `<tr><td class="rechts"><b class="a-vs-platz p${platz}">${esc(platz || "–")}</b></td><td class="umbruch">${esc(name)}${l && l.pole ? ' <span class="a-chip hell">Pole</span>' : ""}${l && l.schnellsteRunde ? ' <span class="a-chip hell">Schnellste Runde</span>' : ""}${l && l.zeitstrafe ? ` <span class="a-chip rot">+${esc(l.zeitstrafe)} s</span>` : ""}</td><td class="rechts a-nur-breit-zelle">${x.start ?? "–"}</td><td class="rechts a-nur-breit-zelle">${x.runden ?? "–"}</td><td class="rechts">${x.incidents ?? "–"}</td>${punkte ? `<td class="rechts">${l.status === "OK" ? `<b>+${pkt(l.punkte)}</b>` : esc(l.status)}</td><td class="rechts">P${f.pos} · ${pkt(f.punkte)}</td>` : ""}</tr>`;
    }).join("")}</tbody></table></div></div>`;
    const alsZeile = (f) => ({ platz: f.gesamt, name: f.name });
    if (nr < 0) return v.fahrer.length ? tabelle(v.sichtung ? "Sichtung, ohne Punkte" : "Ergebnis", v.fahrer.map(alsZeile), false) : "";
    const gruppen = v.tabelle.klassen.map((k) => [k.name, k.fahrer.filter((f) => f.rennen[nr]).map((f) => ({ f, l: f.rennen[nr], name: f.name, platz: f.rennen[nr].status === "OK" ? f.rennen[nr].platz : event ? f.rennen[nr].status : "–" })).sort((a, b) => (Number(a.platz) || 999) - (Number(b.platz) || 999) || (roh.get(a.name) || {}).gesamt - (roh.get(b.name) || {}).gesamt)]).filter(([, l]) => l.length);
    const gaeste = v.fahrer.filter((f) => f.gast);
    return gruppen.map(([n, l]) => tabelle(n, l, !event)).join("") + (gaeste.length ? tabelle("Gäste, ohne Punkte", gaeste.map(alsZeile), false) : "");
  }

  function vorschauHtml() {
    if (!vorschau) return "";
    const v = vorschau, event = (serieVon(serieId) || {}).typ === "event";
    const p = vorschauPruefung(v), stopp = p.filter(([a]) => a === "stopp").length, warn = p.filter(([a]) => a === "warn").length;
    const [lage, text, rat] = stopp ? ["stopp", "Passt so nicht", "Kläre zuerst die roten Punkte. Es ist noch nichts gespeichert."] : warn ? ["warn", "Bitte kurz prüfen", "Sieh dir die gelben Punkte an. Stimmt alles, kannst du veröffentlichen."] : ["ok", "Alles passt", "Wirf einen Blick auf das Ergebnis und veröffentliche es dann."];
    const zeichen = { ok: "✓", info: "i", warn: "!", stopp: "✕" };
    const rang = { stopp: 0, warn: 1, info: 2, ok: 3 };
    const zahlen = [[v.rennen.gesamt, "in der Datei"], [v.rennen.gewertet - (v.gaeste || []).length, "gewertet"], [(v.gaeste || []).length, "als Gast"], [v.fehlend.length, "nicht dabei"]];
    const fremde = v.fremde.length ? `<section class="a-vs-teil"><h3>Fahrer ohne Anmeldung</h3><p class="a-hinweis">Ohne Auswahl werden sie nicht gewertet und nicht gespeichert. Tippe an, wer ${event ? "mitgewertet werden soll" : "als Gast ohne Punkte im Ergebnis stehen soll"}.</p>
        <div class="a-vs-gaeste">${v.fremde.map((f) => `<label><input type="checkbox" data-gast="${esc(f.cust)}"${f.gast ? " checked" : ""}><span><i>P${f.gesamt}</i><b>${esc(f.name)}</b><em>${f.gast ? (event ? "Zählt mit" : "Gast") : "Weglassen"}</em></span></label>`).join("")}</div></section>` : "";
    const fehlend = v.fehlend.length ? `<details class="a-vs-fehlend"><summary>${v.fehlend.length} ${v.fehlend.length === 1 ? "gemeldeter Fahrer ist" : "gemeldete Fahrer sind"} nicht im Ergebnis</summary><p class="a-hinweis">Wer nicht gefahren ist: nichts zu tun. War jemand doch dabei, stimmt die iRacing-ID in seinem Profil nicht. Korrigiere sie unter „Fahrer“ in der Akte und lies die Datei noch einmal ein.</p><ul>${v.fehlend.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></details>` : "";
    const knopf = v.rennen.gewertet ? `<button type="button" class="a-knopf${stopp ? " gefahr" : ""}" data-veroeffentlichen="1"${stopp ? ' data-trotzdem="1"' : ""}>${stopp ? "Trotzdem veröffentlichen" : "Ergebnis veröffentlichen"}</button>` : "";
    return `<section class="a-karte a-vs" id="a-vorschau">
      <div class="a-vs-kopf ${lage}"><div><small>${esc((serieVon(serieId) || {}).name || "")} · ${esc(zeit(v.rennen.start))} Uhr</small><h2>${esc(v.rennen.strecke)}</h2></div><div class="a-vs-lage"><b>${zeichen[lage]} ${text}</b><span>${rat}</span></div></div>
      <div class="a-vs-zahlen">${zahlen.map(([n, t]) => `<div><b>${n}</b><span>${t}</span></div>`).join("")}</div>
      <section class="a-vs-teil"><h3>Passt die Datei?</h3><ul class="a-vs-liste">${[...p].sort((a, b) => rang[a[0]] - rang[b[0]]).map(([art, titel, was, aktion]) => `<li class="${art}"><i aria-hidden="true">${zeichen[art]}</i><div><b>${esc(titel)}</b><span>${esc(was)}</span></div>${aktion || ""}</li>`).join("")}</ul></section>
      ${fremde}
      ${v.rennen.gewertet ? `<section class="a-vs-teil"><h3>So wird gewertet</h3>${vorschauTabellen(v)}</section>` : ""}
      ${fehlend}
      <div class="a-vs-fuss"><p class="a-hinweis">${v.rennen.gewertet ? `Mit dem Veröffentlichen ${v.sichtung ? "wird das Ergebnis gespeichert" : "ändert sich die öffentliche Tabelle"}. Ist der Rennbericht noch nicht im Discord, wird er gleich mit gepostet.` : "Ohne gewertete Fahrer lässt sich nichts veröffentlichen."}</p><div class="a-leiste"><button type="button" class="a-knopf zweit" data-verwerfen="1">Verwerfen</button>${knopf}</div></div>
    </section>`;
  }

  function ergebnisTab() {
    if (!d.serien.length) return '<section class="a-karte"><p class="a-leer">Leg zuerst eine Serie an.</p></section>';
    const det = d.details;
    const lesen = istSteward();
    const istEvent = (serieVon(serieId) || {}).typ === "event";
    const titelVon = (e) => e.titel || [e.strecke, e.variante].filter(Boolean).join(" · ");
    const standChips = (e) => `${e.sichtung ? '<span class="a-chip hell" title="Zählt nicht für die Tabelle">Sichtung</span>' : ""}${e.stand === "vorlaeufig" ? '<span class="a-chip gelb" title="Wird 72 Stunden nach Rennende automatisch endgültig">Vorläufig</span>' : '<span class="a-chip gruen">Endgültig</span>'}${e.ohnePunkte ? '<span class="a-chip rot" title="Unter 25 % der Renndauer: keine Punkte">Ohne Punkte</span>' : e.verkuerzt ? '<span class="a-chip rot" title="Unter 75 % der Renndauer: anteilige Punkte">Verkürzt</span>' : ""}`;
    const menue = (e) => `<details class="a-menue"><summary class="a-knopf zweit klein" aria-label="Weitere Aktionen">…</summary><div class="a-menue-liste">
        ${DISTANZEN.filter(([w]) => w !== (e.ohnePunkte ? "keine" : e.verkuerzt ? "halb" : "voll")).map(([w, t]) => `<button type="button" data-ergebnis-distanz="${esc(e.id)}" data-wert="${w}">${t}</button>`).join("")}
        <button type="button" data-bericht-posten="${esc(e.id)}">Rennbericht in Discord posten</button>
        <button type="button" class="gefahr" data-ergebnis-loeschen="${esc(e.id)}" data-titel="${esc(titelVon(e))}">Ergebnis löschen</button></div></details>`;
    const ansicht = (e) => {
      const strafenHier = det.strafen.filter((x) => x.rennen === e.id);
      const zeilen = [...e.fahrer].sort((a, b) => (a.gesamt || 999) - (b.gesamt || 999)).map((f) => {
        const st = strafenHier.filter((x) => String(x.cust) === String(f.cust)).map(strafeKurz);
        return `<tr><td class="rechts">${f.gesamt ? `P${f.gesamt}` : "–"}</td><td class="umbruch">${esc(f.name)}${f.gast ? ' <span class="a-chip hell">Gast</span>' : ""}</td><td class="rechts a-nur-breit-zelle">${f.start ?? "–"}</td><td class="rechts a-nur-breit-zelle">${f.runden ?? "–"}</td><td class="rechts">${f.incidents ?? "–"}</td><td class="rechts">${f.punkte === undefined || f.punkte === null ? "–" : pkt(f.punkte)}${f.status && f.status !== "OK" ? ` <small>${esc(f.status)}</small>` : ""}</td><td>${st.length ? `<span class="a-chip rot">${esc(st.join(", "))}</span>` : ""}</td></tr>`;
      }).join("");
      return `<div class="a-erg-ansicht"><div class="a-scroll"><table><thead><tr><th class="rechts">Ziel</th><th>Fahrer</th><th class="rechts a-nur-breit-zelle">Start</th><th class="rechts a-nur-breit-zelle">Runden</th><th class="rechts">Incidents</th><th class="rechts">Punkte</th><th>Strafe</th></tr></thead><tbody>${zeilen}</tbody></table></div><a class="a-knopf zweit klein" href="/liga?serie=${encodeURIComponent(serieId)}" target="_blank" rel="noopener">Öffentliche Tabelle ↗</a></div>`;
    };
    const fehlendHtml = (det.fehlend || []).map((r) => `<li class="a-erg a-erg-fehlt"><div class="a-erg-kopf"><div class="a-erg-text"><b>${esc(r.titel || r.strecke)}</b><small>${esc(zeit(r.start))}</small></div><span class="a-chip rot">Ergebnis fehlt</span>${lesen ? "" : '<button type="button" class="a-knopf klein" data-datei-waehlen="1">Ergebnis einlesen</button>'}</div></li>`).join("");
    const ergebnisse = [...det.ergebnisse].reverse().map((e) => {
      const offen = ergebnisOffen === e.id;
      const haupt = !lesen && e.stand === "vorlaeufig" ? `<button type="button" class="a-knopf ja klein" data-ergebnis-endgueltig="${esc(e.id)}">Endgültig freigeben</button>` : "";
      return `<li class="a-erg${offen ? " offen" : ""}"><div class="a-erg-kopf"><div class="a-erg-text"><b>${esc(titelVon(e))}</b><small>${esc([zeit(e.start), e.titel ? [e.strecke, e.variante].filter(Boolean).join(" · ") : "", `${e.fahrer.length} Fahrer`].filter(Boolean).join(" · "))}</small></div><div class="a-erg-chips">${standChips(e)}</div><div class="a-leiste a-erg-aktionen"><button type="button" class="a-knopf zweit klein" data-ergebnis-ansehen="${esc(e.id)}" aria-expanded="${offen}">${offen ? "Schließen" : "Ansehen"}</button>${haupt}${lesen ? "" : menue(e)}</div></div>${offen ? ansicht(e) : ""}</li>`;
    }).join("");
    const rennenListe = fehlendHtml || ergebnisse ? `<ul class="a-erg-liste">${fehlendHtml}${ergebnisse}</ul>` : '<p class="a-leer">Noch kein Ergebnis eingelesen.</p>';
    const strafen = det.strafen.map((s) => {
      const e = det.ergebnisse.find((x) => x.id === s.rennen);
      const wert = strafeKurz(s);
      const aktion = s.reportId ? '<span class="a-chip">aus Report</span>' : lesen ? "" : `<button type="button" class="a-knopf gefahr klein" data-strafe-loeschen="${esc(s.id)}">Löschen</button>`;
      return `<tr><td>${esc(s.name)}</td><td class="umbruch">${e ? esc(titelVon(e)) : '<span class="a-chip hell" title="Das Ergebnis dieses Rennens wurde gelöscht. Die Strafe zählt erst wieder, wenn es neu eingelesen ist.">Ergebnis gelöscht</span>'}</td><td class="rechts">${esc(wert)}</td><td class="umbruch">${esc(s.grund || "")}</td><td class="rechts">${aktion}</td></tr>`;
    }).join("");
    const juengstes = det.ergebnisse[det.ergebnisse.length - 1];
    const artOptionen = [...(istEvent ? [] : [["punkte", "Strafpunkte"]]), ["zeit", "Zeitstrafe"], ["dsq", "Disqualifikation"], ["verwarnung", "Verwarnung"], ...((serieVon(serieId) || {}).nachReglement ? [["sperre", "Rennsperre verbüßt"], ["gespraech", "Pflichtgespräch offen, durfte nicht starten"]] : [])];
    const strafKatalog = strafKatalogFeld();
    const strafForm = det.ergebnisse.length ? `${istEvent ? '<p class="a-hinweis">Bei Events zählt nur die Platzierung, deshalb gibt es hier keine Strafpunkte. Zeitstrafen und Disqualifikationen verändern das Ergebnis.</p>' : ""}<form class="a-felder" id="f-strafe" novalidate>
        ${feld("Rennen", `<select name="rennen" id="s-rennen">${[...det.ergebnisse].reverse().map((e) => `<option value="${esc(e.id)}">${esc(titelVon(e))} · ${esc(datumKurz(e.start))}</option>`).join("")}</select>`)}
        ${feld("Fahrer", `<select name="cust" id="s-fahrer">${fahrerOptionen(juengstes)}</select>`)}
        ${strafKatalog}
        ${feld("Strafe", `<select name="art" id="s-art" required>${artOptionen.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select>`)}
        <div class="a-feld" id="s-wert"${artOptionen[0][0] === "dsq" ? " hidden" : ""}><label>${artOptionen[0][0] === "zeit" ? "Sekunden" : "Strafpunkte"}</label><input name="wert" type="number" min="1"></div>
        ${feld("Grund (nur intern, bei DSQ Pflicht)", '<input name="grund" maxlength="200">', true)}
        <div class="breit"><button type="submit" class="a-knopf">Strafe eintragen</button></div>
      </form>` : '<p class="a-leer">Strafen sind möglich, sobald ein Ergebnis eingelesen ist.</p>';
    if (lesen) {
      return `<section class="a-karte"><div class="a-kartenkopf"><h2>Rennen und Ergebnisse</h2>${serienAuswahl()}</div>${rennenListe}</section>
      <section class="a-karte"><h2>Strafen</h2>${strafForm}<p class="a-hinweis">Deine Strafe gilt sofort und ändert die Tabelle. Löschen kann sie nur ein Liga-Admin. Geht es um einen Report, entscheide ihn bitte dort.</p>${strafen ? `<div class="a-scroll"><table><thead><tr><th>Fahrer</th><th>Rennen</th><th class="rechts">Strafe</th><th>Grund</th><th></th></tr></thead><tbody>${strafen}</tbody></table></div>` : '<p class="a-leer">Keine Strafen in dieser Serie.</p>'}</section>`;
    }
    return `<section class="a-karte"><div class="a-kartenkopf"><h2>Ergebnis einlesen</h2>${serienAuswahl()}</div>
      ${einleseAblauf(vorschau ? 1 : 0)}
      <label class="a-ablage${vorschau ? " schmal" : ""}" for="a-datei" id="a-ablage"><svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 15V4M8 8l4-4 4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg><b>${vorschau ? "Andere Datei wählen" : "Ergebnisdatei hierher ziehen oder anklicken"}</b>${vorschau ? "" : "<small>So bekommst du sie: In iRacing das Rennergebnis öffnen, „Export Results“ wählen und die JSON-Datei speichern. Achte darauf, dass oben rechts die richtige Season steht. Veröffentlicht wird erst nach deiner Prüfung.</small>"}<input type="file" id="a-datei" accept=".json,application/json" aria-label="Ergebnisdatei wählen"></label>
    </section>
    ${vorschauHtml()}
    <section class="a-karte"><div class="a-kartenkopf"><h2>Rennen und Ergebnisse</h2>${(det.fehlend || []).length ? `<span class="a-chip rot">${det.fehlend.length} fehlt</span>` : ""}</div>${rennenListe}</section>
    <section class="a-karte"><h2>Strafen</h2>${strafForm}${strafen ? `<div class="a-scroll"><table><thead><tr><th>Fahrer</th><th>Rennen</th><th class="rechts">Strafe</th><th>Grund</th><th></th></tr></thead><tbody>${strafen}</tbody></table></div>` : ""}</section>
    ${communityErgebnisseKarte()}`;
  }
  /* ---------- Strafpunktekonto (Reglement 8.5) ---------- */
  const standText = (k) => (k.grenze ? `${k.punkte} von ${k.grenze}` : String(k.punkte));
  const KONTO_TYP = (x) => (x.typ === "punkte" ? "Strafpunkte" : x.typ === "zeit" ? `Zeitstrafe ${x.sekunden} s` : x.typ === "dsq" ? "Disqualifikation" : x.typ === "sperre" ? "Rennsperre verbüßt" : `Verwarnung${x.frei ? ", die erste ist frei" : ""}`);
  const strafKonto = { offen: "" };

  function strafkontoTab() {
    if (!d.serien.length) return '<section class="a-karte"><p class="a-leer">Leg zuerst eine Serie an.</p></section>';
    const serie = serieVon(serieId) || {}, det = d.details, liste = det.strafkonten || [];
    const grenze = Number(serie.strafpunkteGrenze) || 0;
    const kopf = `<div class="a-kartenkopf"><h2>Strafpunktekonto</h2>${serienAuswahl()}</div>`;
    if (serie.typ === "event") return `<section class="a-karte">${kopf}<p class="a-leer">Bei Events gibt es keine Strafpunkte.</p></section>`;
    const hinweise = [
      !serie.nachReglement && "In dieser Season zählen nur von Hand eingetragene Strafpunkte. Verwarnungen und Zeitstrafen rechnet das Konto erst mit, wenn beim Bearbeiten der Season unter „Punkte“ die Wertung nach Reglement eingeschaltet ist.",
      !grenze && "Die Strafpunkte-Grenze ist aus, deshalb gibt es keinen Hinweis auf eine Rennsperre. Laut Reglement liegt sie bei 12. Du stellst sie beim Bearbeiten der Season unter „Rennen und Fristen“ ein.",
    ].filter(Boolean).map((t) => `<p class="a-hinweis">${t}</p>`).join("");
    const konto = (k) => {
      const anteil = grenze ? Math.min(100, Math.round((k.punkte / grenze) * 100)) : 0;
      const farbe = k.faellig ? "rot" : anteil >= 50 ? "gelb" : "gruen";
      const gefehlt = det.ergebnisse.filter((e) => !e.sichtung && new Date(e.start) > new Date(k.seit) && !e.fahrer.some((f) => String(f.cust) === k.cust) && !det.strafen.some((s) => s.typ === "sperre" && s.rennen === e.id && String(s.cust) === k.cust));
      const sperre = !k.faellig || !serie.nachReglement ? "" : gefehlt.length && !istSteward()
        ? `<form class="a-leiste a-konto-sperre" data-sperre-verbuesst="${esc(k.cust)}"><label for="ks-${esc(k.cust)}">Ausgesetzt hat der Fahrer bei</label><select name="rennen" id="ks-${esc(k.cust)}">${[...gefehlt].reverse().map((e) => `<option value="${esc(e.id)}">${esc(e.titel || e.strecke)} · ${esc(datumKurz(e.start))}</option>`).join("")}</select><button type="submit" class="a-knopf klein">Rennsperre verbüßt</button></form>`
        : '<p class="a-hinweis">Der Fahrer setzt das nächste Rennen aus. Ist dessen Ergebnis eingelesen, trägt ein Liga-Admin die Sperre hier als verbüßt ein.</p>';
      const verlauf = [...k.verlauf].reverse().map((x) => `<tr${x.verfallen ? ' class="a-konto-weg"' : ""}><td>${x.zeit ? esc(datumKurz(x.zeit)) : "–"}</td><td class="umbruch">${esc(KONTO_TYP(x))}${x.verfallen ? ' <span class="a-chip">verfallen</span>' : ""}<small>${esc([x.strecke, x.grund].filter(Boolean).join(" · "))}</small></td><td class="rechts">${x.typ === "sperre" ? "" : x.punkte ? `+${x.punkte}` : "0"}</td></tr>`).join("");
      return `<details class="a-konto"${strafKonto.offen === k.cust || k.faellig ? " open" : ""}><summary><b>${esc(k.name)}</b><span class="a-konto-balken" aria-hidden="true"><i class="${farbe}" style="width:${anteil}%"></i></span><strong>${standText(k)}</strong>${k.faellig ? '<span class="a-chip rot">Rennsperre fällig</span>' : k.verwarnungen ? `<span class="a-chip">${k.verwarnungen} ${k.verwarnungen === 1 ? "Verwarnung" : "Verwarnungen"}</span>` : ""}</summary>
        <div class="a-konto-inhalt">${sperre}<div class="a-scroll"><table><thead><tr><th>Datum</th><th>Eintrag</th><th class="rechts">Punkte</th></tr></thead><tbody>${verlauf}</tbody></table></div>${akteKnopf(k.name, k.cust, "")}</div></details>`;
    };
    return `<section class="a-karte">${kopf}${hinweise}
      ${liste.length ? `<div class="a-liste">${liste.map(konto).join("")}</div>` : '<p class="a-leer">In dieser Season hat noch niemand eine Strafe oder Verwarnung.</p>'}
      ${serie.nachReglement ? '<p class="a-hinweis">Die erste Verwarnung der Season ist frei, jede weitere bringt 1 Punkt. Zeitstrafen und Disqualifikationen bringen die Punkte aus dem Strafenkatalog, trag sie nicht zusätzlich als Strafpunkte ein. Nach einer verbüßten Rennsperre verfallen die Punkte, die dazu geführt haben.</p>' : ""}</section>`;
  }

  const fahrerOptionen = (e, gewaehlt) => e.fahrer.map((f) => `<option value="${esc(f.cust)}"${f.cust === gewaehlt ? " selected" : ""}>${esc(f.name)}</option>`).join("");

  /* ---------- Reports ---------- */
  // Halbe Punkte in deutscher Schreibweise
  const pkt = (n) => Number(n).toLocaleString("de-DE", { maximumFractionDigits: 2 });
  const DISTANZEN = [["voll", "Volle Punkte (ab 75 % der Renndauer)"], ["halb", "Verkürzt werten (25 bis unter 75 %)"], ["keine", "Keine Punkte (unter 25 %)"]];
  // Ein Einspruch ist laut Reglement 8.6 ausgeschlossen: Ein gespeichertes Urteil gilt sofort.
  const braucht = (r) => r.status !== "entschieden";
  const strafeKurz = (s) => (s.typ === "zeit" ? `+${s.sekunden} s` : s.typ === "dsq" ? "DSQ" : s.typ === "verwarnung" ? "Verwarnung" : s.typ === "sperre" ? (s.anlass === "gespraech" ? "Pflichtgespräch offen" : "Rennsperre verbüßt") : `${s.punkte} Strafpunkt${s.punkte === 1 ? "" : "e"}`);
  const urteilKurz = (u) => (u.art === "strafpunkte" ? `${u.punkte} Strafpunkt${u.punkte === 1 ? "" : "e"}` : u.art === "zeitstrafe" ? `+${u.sekunden} s` : (URTEILE.find(([a]) => a === u.art) || [])[1] || "");
  function reportChip(r) {
    if (r.urteil) return `<span class="a-chip">${esc(urteilKurz(r.urteil))}</span>`;
    // Übernommen heißt: jemand ist federführend. Ohne Namen (ältere Reports) bleibt es „In Prüfung“.
    if (r.bearbeiter) return `<span class="a-chip blau" title="Übernommen ${esc(zeit(r.bearbeiter.zeit))}">${r.ichBearbeiter ? "Bei dir" : `Bei ${esc(r.bearbeiter.name)}`}</span>`;
    return r.status === "pruefung" ? '<span class="a-chip blau">In Prüfung</span>' : '<span class="a-chip gelb" title="Noch hat niemand diesen Fall übernommen">Offen · noch niemand dran</span>';
  }

  // Stand der Abstimmung in Worten statt „2 von 2“: Für eine Mehrheit braucht es mindestens 2 gleiche Stimmen.
  // Die Mehrheit sieht man erst nach der eigenen Stimme, vorher nur die Anzahl.
  const stimmenWort = (n) => (n === 1 ? "1 Stimme" : `${n} Stimmen`);
  function stimmStand(s) {
    const art = s.mehrheit && urteilKurz(s.mehrheit);
    if (!s.anzahl) return ["Noch keine Stimme", ""];
    if (s.mehrheit) return [`Mehrheit: ${art} (${s.mehrheit.anzahl} von ${stimmenWort(s.anzahl)})`, "gruen"];
    if (!s.eigene) return [`${stimmenWort(s.anzahl)} · Ergebnis nach deiner Stimme`, ""];
    if (s.anzahl < s.noetig) return [`${stimmenWort(s.anzahl)} · ${s.noetig} gleiche nötig`, ""];
    return [`${stimmenWort(s.anzahl)} · keine Mehrheit`, "gelb"];
  }
  // Stand der Abstimmung aus Sicht des Angemeldeten: fehlt die eigene Stimme, steht die Mehrheit oder gibt es keine
  function stimmChip(r) {
    if (!braucht(r) || r.ichBeteiligt || !r.stimmen) return "";
    const s = r.stimmen;
    // Liga-Admins müssen nicht abstimmen, für sie ist es nur ein Hinweis
    if (!s.eigene) return istSteward() ? '<span class="a-chip rot" title="Du hast bei diesem Report noch nicht abgestimmt">Deine Stimme fehlt</span>' : `<span class="a-chip" title="Du hast noch nicht abgestimmt. Als Liga-Admin kannst du auch direkt entscheiden.">Nicht abgestimmt${s.anzahl ? ` · ${s.anzahl} ${s.anzahl === 1 ? "Stimme" : "Stimmen"}` : ""}</span>`;
    if (s.mehrheit) return '<span class="a-chip gruen" title="Mindestens 2 Stimmen sind gleich, das Urteil kann gespeichert werden">Mehrheit steht</span>';
    if (s.anzahl >= s.noetig) return `<span class="a-chip gelb" title="Genug Stimmen, aber keine gleiche Mehrheit">${istSteward() ? "Keine Mehrheit" : "Keine Mehrheit · du entscheidest"}</span>`;
    return `<span class="a-chip" title="Abgestimmt, für eine Mehrheit braucht es ${s.noetig} gleiche Stimmen">${stimmenWort(s.anzahl)} · ${s.noetig} gleiche nötig</span>`;
  }

  function reportZeile(r) {
    // Im Bereich Reports zählt, was beim Öffnen neu war, sonst der zuletzt gesehene Stand.
    const grenze = tab === "reports" && neuSeit !== null ? neuSeit : gesehenLesen();
    const neu = braucht(r) && String(r.erstellt) > grenze;
    const tage = Math.floor((Date.now() - new Date(r.erstellt).getTime()) / 864e5);
    const alter = braucht(r) ? `<span class="a-chip${tage >= 3 ? " rot" : ""}" title="Eingang ${esc(zeit(r.erstellt))}">${tage < 1 ? "seit heute" : tage === 1 ? "seit 1 Tag" : `seit ${tage} Tagen`}</span>` : "";
    return `<button type="button" class="a-fall ${serienFarbe(r.serie)}" data-report="${esc(r.id)}">
      <span class="a-fall-kopf">${neu ? '<span class="a-chip neu">Neu</span>' : ""}${reportChip(r)}${stimmChip(r)}${alter}<time>${esc(zeit(r.erstellt))}</time></span>
      <b>${esc(r.von.name)} <span>meldet</span> ${esc(r.gegen.name)}</b>
      <small>${esc([r.serieName, r.rennenTitel, vorfallOrt(r)].filter(Boolean).join(" · "))}</small>
    </button>`;
  }

  function reportListe() {
    const sortiert = [...d.reports].sort((a, b) => String(b.erstellt).localeCompare(String(a.erstellt)));
    const alleOffen = nachWartezeit(sortiert.filter(braucht));
    const meine = alleOffen.filter((r) => r.ichBearbeiter);
    if (!meine.length) nurMeine = false;
    const offen = nurMeine ? meine : alleOffen;
    const erledigt = sortiert.filter((r) => !braucht(r));
    const umschalter = meine.length ? `<div class="a-leiste" role="group" aria-label="Offene Reports filtern"><button type="button" class="a-filter" data-nur-meine="" aria-pressed="${!nurMeine}">Alle</button><button type="button" class="a-filter" data-nur-meine="1" aria-pressed="${nurMeine}">Von mir übernommen · ${meine.length}</button></div>` : "";
    const suchText = (r) => esc(`${r.von.name} ${r.gegen.name} ${r.rennenTitel} ${r.serieName}`.toLowerCase());
    // Entschiedene Fälle wie die Ligatabellen: Gemeldeter vorn, Rennen mit Serie darunter, Entscheidung nach Schwere gefärbt, die ganze Zeile öffnet den Fall
    const tag = (iso) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
    const SCHWERE = { "kein-vergehen": "gruen", verwarnung: "", strafpunkte: "rot", zeitstrafe: "orange", dsq: "rot stark" };
    const entscheidung = (r) => r.urteil ? `<span class="a-chip a-urteil ${SCHWERE[r.urteil.art] ?? ""}">${esc(urteilKurz(r.urteil))}</span>` : reportChip(r);
    const zeilen = erledigt.map((r) => `<tr class="a-r-zeile" data-r-oeffnen data-r-suche="${suchText(r)}" data-r-serie="${esc(r.serie)}"><td><div class="a-r-zwei"><b>${esc(r.gegen.name)}</b><small>${r.quelle ? "Vorfall aus Flagline" : `gemeldet von ${esc(r.von.name)}`}</small></div></td><td><div class="a-r-rennen ${serienFarbe(r.serie)}"><i aria-hidden="true"></i><div class="a-r-zwei"><b>${esc(r.rennenTitel)}</b><small>${esc(r.serieName)}</small></div></div></td><td><div class="a-r-urteil">${entscheidung(r)}</div></td><td><div class="a-r-zwei a-r-datum"><b>${esc(tag(r.erstellt))}</b><small>${esc(uhrzeit(r.erstellt))} Uhr</small></div></td><td class="rechts"><button type="button" class="a-knopf zweit klein" data-report="${esc(r.id)}">Öffnen</button></td></tr>`).join("");
    return `<section class="a-karte ${offen.length ? "a-karte-alarm" : ""}"><div class="a-kartenkopf"><h2>Zu entscheiden</h2><div class="a-leiste">${umschalter}<span class="a-chip ${alleOffen.length ? "rot" : "gruen"}">${alleOffen.length} offen</span></div></div>${offen.length ? `<div class="a-liste">${offen.map(reportZeile).join("")}</div>` : '<p class="a-leer">Alles entschieden, aktuell liegt kein Report vor.</p>'}</section>
      ${erledigt.length ? `<section class="a-karte" id="a-entschieden"><div class="a-kartenkopf"><h2>Entschieden</h2><span class="a-chip" id="a-entschieden-zahl">${erledigt.length}</span></div>
        <div class="a-filter"><input type="search" id="r-suche" placeholder="Fahrer oder Rennen suchen" aria-label="Entschiedene Reports durchsuchen">${new Set(erledigt.map((r) => r.serie)).size > 1 ? `<select id="r-serie" aria-label="Season filtern"><option value="">Alle Seasons</option>${[...new Map(erledigt.map((r) => [r.serie, r.serieName])).entries()].map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join("")}</select>` : ""}</div>
        <div class="a-liste a-nur-handy">${erledigt.map((r) => `<button type="button" class="a-fall klein ${serienFarbe(r.serie)}" data-report="${esc(r.id)}" data-r-suche="${suchText(r)}" data-r-serie="${esc(r.serie)}"><span class="a-fall-kopf">${entscheidung(r)}<time>${esc(datumKurz(r.erstellt))}</time></span><b>${esc(r.gegen.name)} ${r.quelle ? "<span>Vorfall aus Flagline</span>" : `<span>gemeldet von</span> ${esc(r.von.name)}`}</b><small>${esc([r.serieName, r.rennenTitel].filter(Boolean).join(" · "))}</small></button>`).join("")}</div>
        <p class="a-leer" id="r-keine" hidden>Kein Report passt zur Suche.</p>
        <div class="a-scroll a-nur-breit"><table class="a-r-tabelle"><thead><tr><th>Gemeldet</th><th>Rennen</th><th>Entscheidung</th><th>Eingang</th><th></th></tr></thead><tbody>${zeilen}</tbody></table></div></section>` : ""}`;
  }

  // Für die Auswahl beim Urteil: Vorlagen nach Vergehen gruppiert, damit man nicht durch 40 Zeilen scrollen muss
  // Suchfeld über der eigentlichen Auswahl. Das versteckte <select> behält den Wert, damit Formulare und Vorbelegung wie gewohnt laufen.
  const katalogAuswahl = (name, id, gewaehlt) => `<div class="a-ks"><input type="text" class="a-ks-feld" role="combobox" aria-expanded="false" aria-controls="${id}-liste" aria-autocomplete="list" aria-label="Strafenkatalog durchsuchen" autocomplete="off" spellcheck="false" placeholder="${KS_TEXT}" value="${esc(katalogName(gewaehlt))}"><ul class="a-ks-liste" id="${id}-liste" role="listbox" aria-label="Vergehen" hidden></ul><select hidden name="${name}" id="${id}"><option value="">Keins ausgewählt</option>${katalogGruppen().map(([gruppe, liste]) => `<optgroup label="${esc(gruppe)}">${liste.map((k) => `<option value="${esc(k.id)}"${k.id === gewaehlt ? " selected" : ""}>${esc(`${k.nr} ${k.vergehen}`)}</option>`).join("")}</optgroup>`).join("")}</select></div>`;
  const katalogName = (id) => { const k = id && katalogVorlagen().find((x) => x.id === id); return k ? `${k.nr} ${k.vergehen}` : ""; };
  // Jedes Wort muss vorkommen. Treffer in Nummer und Name stehen vor denen, die es nur in der Erklärung haben. Genauso sucht Flagline.
  function katalogSuche(suche) {
    const einfach = (t) => t.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
    const w = einfach(suche).split(/\s+/).filter(Boolean), mit = (...t) => { const x = einfach(t.filter(Boolean).join(" ")); return w.every((y) => x.includes(y)); };
    const stufe = (k) => (mit(k.nr, k.vergehen) ? 0 : mit(k.nr, k.vergehen, katalogGruppe(k), k.min, k.max) ? 1 : mit(k.nr, k.vergehen, katalogGruppe(k), k.min, k.max, k.erklaerung, k.hinweis) ? 2 : 3);
    return katalogVorlagen().map((k) => [stufe(k), k]).filter(([s]) => s < 3).sort((a, b) => a[0] - b[0]).map(([, k]) => k);
  }
  // Beim Öffnen ist das Feld leer, damit man gleich tippen kann. Das Gewählte steht so lange blass darin.
  const KS_TEXT = "Suchen: Wort, Nummer oder Strafe";
  function ksAuf(ks) {
    const feld = ks.querySelector("input");
    feld.placeholder = katalogName(ks.querySelector("select").value) || KS_TEXT;
    feld.value = "";
    ksZeichnen(ks, "");
  }
  function ksZeichnen(ks, suche) {
    const wahl = ks.querySelector("select").value, liste = ks.querySelector("ul"), feld = ks.querySelector("input");
    const zeile = (k) => `<li role="option" id="${liste.id}-${esc(k.id)}" data-ks="${esc(k.id)}" aria-selected="${k.id === wahl}"><b>${esc(k.nr)}</b><span>${esc(k.vergehen)}</span><small>${esc([k.min, k.max].filter(Boolean).join(" / "))}</small></li>`;
    const treffer = suche ? katalogSuche(suche) : [];
    liste.innerHTML = suche ? treffer.map(zeile).join("") || '<li class="a-ks-leer">Dazu steht nichts im Strafenkatalog. Versuch ein anderes Wort.</li>'
      : `${wahl ? '<li role="option" data-ks="" aria-selected="false"><b></b><span>Auswahl entfernen</span></li>' : ""}${katalogGruppen().map(([g, l]) => `<li class="a-ks-gruppe" role="presentation">${esc(g)}</li>${l.map(zeile).join("")}`).join("")}`;
    liste.hidden = false;
    ks.classList.add("offen");
    feld.setAttribute("aria-expanded", "true");
    liste.scrollTop = 0;
    ksAktiv(ks, liste.querySelector(suche ? "[data-ks]" : '[aria-selected="true"]'));
  }
  function ksAktiv(ks, li) {
    ks.querySelectorAll(".aktiv").forEach((x) => x.classList.remove("aktiv"));
    const feld = ks.querySelector("input");
    if (!li) return feld.removeAttribute("aria-activedescendant");
    li.classList.add("aktiv");
    feld.setAttribute("aria-activedescendant", li.id);
    const l = li.parentElement, oben = li.offsetTop, unten = oben + li.offsetHeight;
    if (oben < l.scrollTop || unten > l.scrollTop + l.clientHeight) l.scrollTop = oben - l.clientHeight / 3;
  }
  // Ohne Auswahl bleibt, was vorher gewählt war
  function ksZu(ks) {
    ks.classList.remove("offen");
    ks.querySelector("ul").hidden = true;
    const feld = ks.querySelector("input");
    feld.setAttribute("aria-expanded", "false");
    feld.removeAttribute("aria-activedescendant");
    feld.placeholder = KS_TEXT;
    feld.value = katalogName(ks.querySelector("select").value);
  }
  function ksWaehlen(ks, id) {
    const s = ks.querySelector("select"), neu = s.value !== id;
    s.value = id;
    ksZu(ks);
    if (neu) s.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const katalogGruppen = () => [...katalogVorlagen().reduce((m, k) => { const g = `${String(k.nr).split(".")[0]} ${katalogGruppe(k)}`; m.set(g, [...(m.get(g) || []), k]); return m; }, new Map())];
  const katalogGruppe = (k) => (d.katalog.gruppen || {})[String(k.nr).split(".")[0].trim()] || k.vergehen;
  // „Verweis“ zeigt nur auf eine andere Nummer, „Straffrei“ ist kein Verstoß: beides lässt sich nicht als Strafe wählen
  const katalogVorlagen = () => d.katalog.eintraege.filter((k) => (k.min || k.max) && !/^(verweis|straffrei)/i.test(k.min));
  // Nur Verwarnung, Sekunden und DQ lassen sich als Urteil abbilden. Alles andere zeigt der Strafrahmen, die Rennleitung wählt selbst.
  const vorlageAus = (k) => window.LigaReglementFormat.strafeAus(k.min);
  const strafrahmen = (k) => `${k.nr} ${k.vergehen}: ${k.erklaerung} Regelstrafe: ${k.min || "–"}${k.max ? `, erhöhte Strafe: ${k.max}` : ""}${k.sp ? ` · Strafpunkte: ${k.sp}` : ""}${k.hinweis ? ` · Erhöht, wenn: ${k.hinweis}` : ""}`;

  // Direkte Strafe (Ergebnisse und Akte): Das Vergehen aus dem Katalog füllt Strafe, Wert und Grund vor, alles bleibt änderbar.
  const STRAF_HINWEIS = "Füllt Strafe, Wert und Grund mit der Regelstrafe vor. Du kannst alles noch ändern.";
  const strafKatalogFeld = () => `<div class="a-feld breit"><label>Vergehen laut Strafenkatalog (optional)</label>${katalogAuswahl("katalog", "straf-katalog")}<small class="a-hinweis" id="straf-rahmen">${STRAF_HINWEIS}</small></div>`;
  function strafeVorbelegen(t) {
    const k = katalogVorlagen().find((x) => x.id === t.value), v = k && vorlageAus(k), el = t.form.elements, wert = el.wert || el.menge;
    document.getElementById("straf-rahmen").textContent = k ? `${strafrahmen(k)}${v ? "" : " · Diese Strafe lässt sich nicht automatisch eintragen, bitte Strafe und Wert selbst wählen."}` : STRAF_HINWEIS;
    wert.value = (v && v.sekunden) || "";
    // Lässt sich die Strafe nicht abbilden, bleibt das Feld leer, damit nicht die vorige Auswahl gespeichert wird.
    if (k) { el.art.value = v ? { zeitstrafe: "zeit" }[v.art] || v.art : ""; el.art.dispatchEvent(new Event("change", { bubbles: true })); }
    // Eigener Text bleibt stehen, ersetzt wird nur ein leeres Feld oder der Text der vorigen Auswahl.
    if (!el.grund.value.trim() || el.grund.dataset.vorlage === el.grund.value) { el.grund.value = k ? `${k.nr} ${k.vergehen}` : ""; el.grund.dataset.vorlage = el.grund.value; }
  }

  function aehnlicheFaelle(vergehen, reportId) {
    const faelle = vergehen ? d.reports.filter((x) => x.id !== reportId && x.urteil && x.urteil.vergehen === vergehen).slice(0, 3) : [];
    const vorlage = vergehen ? katalogVorlagen().find((k) => k.id === vergehen) : null;
    return `${vorlage ? `<b>${esc(strafrahmen(vorlage))}</b>` : ""}${faelle.length ? `<b>Frühere Fälle dieser Art</b>${faelle.map((x) => `<span>${esc(urteilKurz(x.urteil))} · ${esc(x.gegen.name)} · ${esc(x.rennenTitel)}</span>`).join("")}` : ""}`;
  }

  /* ---------- Reglement und Strafenkatalog: gemeinsame Teile ---------- */
  // Ungespeicherte Änderungen je Editor. Ein Wechsel des Reiters behält den Entwurf, beim Schließen der Seite warnt der Browser.
  const regelnOffen = { reglement: false, katalog: false, flaggen: false };
  let rgSuche = "", kSuche = "";
  const MUELL = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
  const speicherLeiste = (art, knopf) => `<div class="a-speicherleiste${regelnOffen[art] ? " offen" : ""}" data-leiste="${art}"><span class="a-speicherstatus"><i aria-hidden="true"></i><b class="ja">Ungespeicherte Änderungen</b><b class="nein">Alles gespeichert</b></span><div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-verwerfen="${art}">Verwerfen</button><button type="submit" class="a-knopf">${knopf}</button></div></div>`;
  const suchFeld = (id, wert, text) => `<div class="a-regel-suche"><input type="search" id="${id}" value="${esc(wert)}" placeholder="${text}" aria-label="${text}" autocomplete="off"><small id="${id}-treffer" aria-live="polite"></small></div>`;
  function alsGeaendert(art) {
    regelnOffen[art] = true;
    const l = app.querySelector(`[data-leiste="${art}"]`);
    if (l) l.classList.add("offen");
    for (const nav of app.querySelectorAll(`.a-unternav [data-tab="${art}"], .a-nav [aria-current]`)) if (!nav.querySelector(".a-ungespeichert")) nav.insertAdjacentHTML("beforeend", '<i class="a-ungespeichert" title="Ungespeicherte Änderungen"></i>');
  }
  // Textfelder wachsen mit dem Inhalt, statt in sich zu scrollen
  const textHoehe = (t) => { if (!t.offsetParent) return; t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; };
  const alleTextHoehen = (wurzel) => wurzel.querySelectorAll("textarea.a-wachsen").forEach(textHoehe);
  // Vor einem Wechsel des Reiters: Eingaben in den Entwurf übernehmen, sonst gingen sie beim Neuzeichnen verloren
  function regelnSichern() {
    const r = document.getElementById("f-reglement");
    if (r && regelnOffen.reglement) reglementEntwurf = { ...reglementAusFormular(r), stand: reglementAktuell().stand };
    const k = document.getElementById("f-katalog");
    if (k && regelnOffen.katalog) katalogEntwurf = { ...katalogAusFormular(k), stand: d.katalog.stand };
    const fl = document.getElementById("f-flaggen");
    if (fl && regelnOffen.flaggen) flaggenEntwurf = flaggenAusFormular(fl);
  }

  /* ---------- Anlage C: Flaggensignale bearbeiten ---------- */
  // Eine gemeinsame Fassung für alle Seasons. Die Nummern C.2 … ergeben sich aus der Reihenfolge.
  let flaggenEntwurf = null;
  const FLAGGEN_ARTEN = [["gruen", "Grün"], ["gelb", "Gelb"], ["blau", "Blau"], ["rot", "Rot"], ["schwarzweiss", "Schwarz-Weiß"], ["schwarz", "Schwarz"], ["orange", "Schwarz-Orange"], ["weiss", "Weiß"], ["ziel", "Zielflagge"], ["sc", "SC-Tafel"]];
  const flaggenAktuell = () => flaggenEntwurf || d.flaggen || { allgemein: "", flaggen: [], missachtung: "" };
  function flaggenAusFormular(f) {
    const feld = (w, n) => (w.querySelector(`[data-feld="${n}"]`) || {}).value || "";
    return { allgemein: feld(f, "allgemein"), missachtung: feld(f, "missachtung"), flaggen: [...f.querySelectorAll("[data-f-zeile]")].map((z) => ({ art: feld(z, "art"), titel: feld(z, "titel"), text: feld(z, "text") })) };
  }
  function flaggenTab() {
    const fl = flaggenAktuell();
    const stand = (d.flaggen || {}).stand;
    const n = fl.flaggen.length;
    const karten = fl.flaggen.map((x, i) => `<section class="a-kg a-fg" data-f-zeile="${i}">
      <div class="a-kg-kopf"><span class="a-kg-nr">C.${i + 2}</span><span class="a-flagge ${esc(x.art)}" aria-hidden="true"></span>
        <select data-feld="art" aria-label="Flaggenbild">${FLAGGEN_ARTEN.map(([w, t]) => `<option value="${w}"${w === x.art ? " selected" : ""}>${t}</option>`).join("")}</select>
        <input class="a-kg-name" data-feld="titel" value="${esc(x.titel)}" maxlength="80" placeholder="Name der Flagge, z. B. Gelbe Flagge" aria-label="Name der Flagge">
        <button type="button" class="a-knopf zweit klein" data-f-hoch="${i}"${i ? "" : " disabled"} aria-label="Nach oben">↑</button><button type="button" class="a-knopf zweit klein" data-f-runter="${i}"${i < n - 1 ? "" : " disabled"} aria-label="Nach unten">↓</button>
        <button type="button" class="a-loeschen" data-f-weg="${i}" title="Flagge löschen" aria-label="Flagge ${esc(x.titel)} löschen">${MUELL}</button></div>
      <label class="a-kf"><span>Bedeutung und was zu tun ist</span><textarea class="a-wachsen" rows="2" data-feld="text" maxlength="2000">${esc(x.text)}</textarea></label>
    </section>`).join("");
    setTimeout(() => alleTextHoehen(app));
    return `<form id="f-flaggen" novalidate>
      <section class="a-karte"><div class="a-kartenkopf"><h2>Anlage C · Flaggensignale</h2><div class="a-leiste"><span class="a-chip">${n} ${n === 1 ? "Flagge" : "Flaggen"}</span><span class="a-chip">${stand ? `Stand ${esc(datumKurz(stand))}` : "Stand des PDFs"}</span><a class="a-knopf zweit klein" href="/regelwerk?teil=flaggen" target="_blank" rel="noopener">Öffentliche Ansicht</a></div></div>
        <p class="a-hinweis">Anlage C gilt für alle Seasons und Events gleich. Änderungen erscheinen nach dem Speichern sofort im Regelwerk. Die Nummern vergibt die Seite selbst aus der Reihenfolge. „Anlage A“ im Text wird zum Link auf den Strafenkatalog, **fett** wird fett.</p>
        <label class="a-kf"><span>C.1 Allgemeines</span><textarea class="a-wachsen" rows="2" data-feld="allgemein" maxlength="3000">${esc(fl.allgemein)}</textarea></label>
      </section>
      <section class="a-karte"><h2>Flaggen</h2>
        <div class="a-kg-liste">${karten}</div>
        <div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-f-neu="1">Flagge hinzufügen</button></div>
      </section>
      <section class="a-karte"><label class="a-kf"><span>C.${n + 2} Missachtung von Flaggensignalen</span><textarea class="a-wachsen" rows="2" data-feld="missachtung" maxlength="3000">${esc(fl.missachtung)}</textarea></label></section>
      ${speicherLeiste("flaggen", "Anlage C speichern")}
    </form>`;
  }

  /* ---------- Strafenkatalog bearbeiten ---------- */
  let katalogEntwurf = null;
  const KATALOG_LEER = { id: "", nr: "", vergehen: "", abschnitt: "", erklaerung: "", min: "", max: "", sp: "", hinweis: "" };

  // Felder tragen data-k (Zeile) und data-feld.
  function katalogAusFormular(f) {
    const je = new Map();
    f.querySelectorAll("[data-k][data-feld]").forEach((x) => { const i = x.dataset.k; if (!je.has(i)) je.set(i, { ...KATALOG_LEER }); je.get(i)[x.dataset.feld] = x.value; });
    const strafpunkte = [...f.querySelectorAll("tr[data-p-zeile]")].map((z) => Object.fromEntries([...z.querySelectorAll("input")].map((i) => [i.dataset.feld, i.value])));
    const { fassung, gruppen, hinweise, intern } = katalogEntwurf || d.katalog;
    return { fassung, gruppen, hinweise, intern, eintraege: [...je.values()], strafpunkte };
  }
  // Feste Kennung für neue Einträge, damit sie nie mit einer alten zusammenfällt
  const neueKennung = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  // Löscht eine ganze Gruppe und lässt die folgenden nachrücken
  function katalogGruppeLoeschen(k, g) {
    const F = window.LigaReglementFormat, weg = k.eintraege.filter((x) => kGruppe(x.nr) === g);
    const titel = (k.gruppen || {})[g] || (weg[0] || {}).vergehen || "";
    const danach = k.eintraege.some((x) => Number(kGruppe(x.nr)) > Number(g));
    if (!window.confirm(`Gruppe ${g} „${titel}“ mit ${weg.length} ${weg.length === 1 ? "Eintrag" : "Einträgen"} löschen?${danach ? " Die folgenden Gruppen rücken nach." : ""}\n\nEndgültig wird es erst mit „Strafenkatalog speichern“.`)) return null;
    kAufLeeren();
    return F.katalogNachruecken({ ...k, eintraege: k.eintraege.filter((x) => kGruppe(x.nr) !== g) });
  }
  // Nach dem Nachrücken gehören die gemerkten Nummern zu anderen Gruppen
  const kAufLeeren = () => [...kAuf].forEach((x) => { if (x !== "hilfe" && x !== "punkte") kAuf.delete(x); });
  // 01.2 → 01.3, 7 → 7.1
  const naechsteStufe = (nr) => { const m = /^(.*?)(\d+)$/.exec(String(nr || "").trim()); return m && m[1] ? `${m[1]}${String(Number(m[2]) + 1).padStart(m[2].length, "0")}` : `${String(nr || "").trim() || "0"}.1`; };
  function naechstesVergehen(liste) {
    const h = Math.max(0, ...liste.map((x) => parseInt(String(x.nr || "").split(".")[0], 10) || 0)) + 1;
    return `${String(h).padStart(2, "0")}.0`;
  }
  const kZu = () => [...document.querySelectorAll("#k-gruppen .a-kg:not([hidden])")].filter((g) => !g.open);
  const kAlleKnopf = () => { const b = document.querySelector("[data-k-alle]"); if (b) b.textContent = kZu().length ? "Alle aufklappen" : "Alle zuklappen"; };
  function kFiltern() {
    const f = document.getElementById("f-katalog");
    if (!f) return;
    const q = kSuche.trim().toLowerCase();
    let n = 0;
    // Ausgeblendete Zeilen bleiben im Formular und werden mitgespeichert
    f.querySelectorAll("#k-gruppen .a-kg").forEach((g) => {
      let treffer = 0;
      g.querySelectorAll(".a-kz").forEach((z) => {
        z.hidden = !!q && ![...z.querySelectorAll("input:not([type=hidden]),textarea")].some((x) => x.value.toLowerCase().includes(q));
        if (!z.hidden) treffer++;
      });
      g.hidden = !treffer;
      g.open = q ? treffer > 0 : kAuf.has(g.dataset.kg);
      n += treffer;
    });
    kAlleKnopf();
    const t = document.getElementById("k-suche-treffer");
    if (t) t.textContent = q ? (n ? `${n} Vergehen gefunden` : "Nichts gefunden") : "";
    if (q) alleTextHoehen(f);
  }

  /* ---------- Reglement bearbeiten ---------- */
  const NR = window.LigaReglementFormat.nummerVergleich;
  let reglementEntwurf = null;
  const reglementAktuell = () => reglementEntwurf || window.LigaReglementFormat.zuBearbeitung(d.reglement || window.LigaReglement);
  const nachNummer = (liste) => liste.sort((a, b) => NR(a.nr, b.nr));

  function reglementAusFormular(f) {
    return {
      titel: f.elements.rg_titel.value, version: f.elements.rg_version.value,
      abschnitte: [...f.querySelectorAll("details[data-rg-haupt]")].map((h) => ({
        offen: h.open && !h.dataset.suchAuf,
        nr: h.querySelector("[data-rg='nr']").value, titel: h.querySelector("[data-rg='titel']").value,
        unter: [...h.querySelectorAll("[data-rg-unter]")].map((u) => ({ offen: u.open && !u.dataset.suchAuf, nr: u.querySelector("[data-rgu='nr']").value, titel: u.querySelector("[data-rgu='titel']").value, text: u.querySelector("textarea").value })),
      })),
    };
  }

  // Vorschau wie im öffentlichen Regelwerk (Fett, Aufzählung, Zeilen, Tabelle, Bild)
  const rgFormat = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  function rgVorschau(text) {
    const bloecke = window.LigaReglementFormat.textZuBloecke(text);
    if (!bloecke.length) return '<p class="a-leer">Noch kein Text.</p>';
    return bloecke.map((b) => {
      if (b.art === "ul") return `<ul>${b.items.map((x) => `<li>${rgFormat(x)}</li>`).join("")}</ul>`;
      if (b.art === "zeilen") return `<p>${b.items.map(rgFormat).join("<br>")}</p>`;
      if (b.art === "tabelle") return `<div class="a-scroll"><table><thead><tr>${b.kopf.map((k) => `<th>${esc(k)}</th>`).join("")}</tr></thead><tbody>${b.zeilen.map((z) => `<tr>${z.map((w) => `<td>${esc(w)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      if (b.art === "bild") return `<figure><img src="${esc(b.src)}" alt="${esc(b.alt)}" loading="lazy"><figcaption>${esc(b.text)}</figcaption></figure>`;
      return `<p>${rgFormat(b.text)}</p>`;
    }).join("");
  }
  // Erste Zeile ohne Zeichen für die Formatierung, für den zugeklappten Punkt
  const anriss = (text) => { const z = String(text || "").split("\n").map((x) => x.replace(/\*\*/g, "").replace(/^[-|]\s*/, "").replace(/\|/g, " ").trim()).find(Boolean) || "Noch kein Text"; return z.length > 110 ? `${z.slice(0, 108)}…` : z; };
  function rgFiltern() {
    const f = document.getElementById("f-reglement");
    if (!f) return;
    const q = rgSuche.trim().toLowerCase();
    let n = 0;
    const auf = (el, ja) => { if (ja && !el.open) { el.dataset.suchAuf = "1"; el.open = true; } if (!ja && el.dataset.suchAuf) { delete el.dataset.suchAuf; el.open = false; } };
    f.querySelectorAll("details[data-rg-haupt]").forEach((h) => {
      const kopf = !!q && [...h.querySelectorAll("[data-rg]")].some((x) => x.value.toLowerCase().includes(q));
      let treffer = 0;
      h.querySelectorAll("[data-rg-unter]").forEach((u) => {
        const ok = !q || kopf || [...u.querySelectorAll("input,textarea")].some((x) => x.value.toLowerCase().includes(q));
        u.hidden = !ok;
        // Bei einem Treffer im Text den Punkt aufklappen, damit man die Stelle sieht
        auf(u, !!q && ok && !kopf);
        if (ok && q) treffer++;
      });
      h.hidden = !!q && !treffer;
      auf(h, !!q && treffer > 0);
      n += q ? treffer : 0;
    });
    const t = document.getElementById("rg-suche-treffer");
    if (t) t.textContent = q ? (n ? `${n} ${n === 1 ? "Punkt" : "Punkte"} gefunden` : "Nichts gefunden") : "";
    alleTextHoehen(f);
  }
  const WERKZEUGE = [["fett", "<b>F</b> Fett", "Markierten Text fett machen"], ["liste", "• Aufzählung", "Markierte Zeilen als Aufzählung"], ["tabelle", "▦ Tabelle", "Tabelle einfügen"], ["absatz", "¶ Absatz", "Neuen Absatz beginnen"]];

  function reglementTab() {
    const r = reglementAktuell();
    const punkt = (u, i, j) => `<details class="a-rg-punkt" data-rg-unter="${j}"${u.offen ? " open" : ""}>
      <summary><b data-rg-sum="nr">${esc(u.nr)}</b><span data-rg-sum="titel">${esc(u.titel)}</span><small data-rg-sum="text">${esc(anriss(u.text))}</small></summary>
      <div class="a-rg-body">
        <div class="a-rg-kopf"><input data-rgu="nr" value="${esc(u.nr)}" aria-label="Nummer"><input data-rgu="titel" value="${esc(u.titel)}" aria-label="Titel"><button type="button" class="a-loeschen" data-rgu-weg="${i}:${j}" title="Punkt ${esc(u.nr)} löschen" aria-label="Punkt ${esc(u.nr)} löschen">${MUELL}</button></div>
        <div class="a-rg-editor">
          <div class="a-rg-schreiben"><div class="a-werkzeuge" role="toolbar" aria-label="Formatierung">${WERKZEUGE.map(([w, t, titel]) => `<button type="button" data-rg-werkzeug="${w}" title="${titel}">${t}</button>`).join("")}</div><textarea class="a-wachsen" rows="4" maxlength="20000" aria-label="Text von ${esc(u.nr)}">${esc(u.text)}</textarea></div>
          <div class="a-rg-vorschau"><span class="a-beschriftung">Vorschau</span><div data-rg-vorschau>${rgVorschau(u.text)}</div></div>
        </div>
      </div>
    </details>`;
    const abschnitte = r.abschnitte.map((h, i) => `<details class="a-rennen a-rg" data-rg-haupt="${i}"${h.offen ? " open" : ""}>
      <summary><span data-rg-sum="h-nr">${esc(h.nr)}</span>. <span data-rg-sum="h-titel">${esc(h.titel)}</span> <small>${h.unter.length} Punkte</small></summary>
      <div class="a-rg-inhalt">
        <div class="a-rg-kopf"><input data-rg="nr" value="${esc(h.nr)}" aria-label="Nummer des Abschnitts"><input data-rg="titel" value="${esc(h.titel)}" aria-label="Titel des Abschnitts"><button type="button" class="a-loeschen mit-text" data-rg-weg="${i}" title="Abschnitt ${esc(h.nr)} mit allen Punkten löschen">${MUELL}<span>Abschnitt löschen</span></button></div>
        ${h.unter.map((u, j) => punkt(u, i, j)).join("")}
        <div><button type="button" class="a-knopf zweit klein" data-rgu-neu="${i}">Punkt hinzufügen</button></div>
      </div>
    </details>`).join("");
    setTimeout(rgFiltern);
    return `<form id="f-reglement" novalidate><section class="a-karte">
      <div class="a-kartenkopf"><h2>Reglement bearbeiten</h2><div class="a-leiste"><span class="a-chip">Stand ${esc(r.stand || "")}</span><a class="a-knopf zweit klein" href="/regelwerk" target="_blank" rel="noopener">Öffentliche Ansicht</a></div></div>
      <div class="a-felder">${feld("Titel", `<input name="rg_titel" value="${esc(r.titel)}" maxlength="120">`, true)}${feld("Version", `<input name="rg_version" value="${esc(r.version)}" maxlength="20">`)}</div>
      <p class="a-hinweis">Klick auf einen Punkt öffnet ihn: links schreiben, rechts siehst du, wie es im Regelwerk aussieht. Fett, Aufzählung und Tabelle gehen über die Knöpfe über dem Text. Änderst du eine Nummer, rutscht der Punkt automatisch an die richtige Stelle. Der Stand wird beim Speichern gesetzt.</p>
      ${suchFeld("rg-suche", rgSuche, "Im Reglement suchen, z. B. Safety Car")}
      ${abschnitte}
      <div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-rg-neu="1">Abschnitt hinzufügen</button></div>
      ${speicherLeiste("reglement", "Reglement speichern")}
    </section></form>`;
  }

  function katalogTab() {
    const k = katalogEntwurf || d.katalog;
    const zelle = (feld, wert, breite, art) => `<td><input data-feld="${feld}" value="${esc(wert ?? "")}" size="${breite}"${art ? ` type="${art}" min="0"` : ""} aria-label="${esc(feld)}"></td>`;
    // Eine Karte je Gruppe, das ist die Zahl vor dem Punkt.
    const gruppen = [];
    k.eintraege.forEach((x, i) => { if (!i || String(k.eintraege[i - 1].nr).split(".")[0] !== String(x.nr).split(".")[0]) gruppen.push([]); gruppen[gruppen.length - 1].push(i); });
    // Vorschläge für die Strafen: was im Katalog schon steht, dazu die Strafen aus der Punkte-Tabelle
    const strafen = [...new Set([...k.eintraege.flatMap((x) => [x.min, x.max]), ...k.strafpunkte.map((x) => x.strafe)].map((s) => String(s || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "de", { numeric: true }));
    const kf = (i, f, titel, wert, art, max) => `<label class="a-kf a-kf-${f}"><span>${titel}</span>${art === "text"
      ? `<textarea class="a-wachsen" rows="1" data-k="${i}" data-feld="${f}" maxlength="${max}">${esc(wert ?? "")}</textarea>`
      : `<input data-k="${i}" data-feld="${f}" value="${esc(wert ?? "")}" maxlength="${max}"${art === "strafe" ? ' list="k-strafen" autocomplete="off"' : ""}>`}</label>`;
    const zeile = (i) => { const x = k.eintraege[i]; return `<div class="a-kz"><input type="hidden" data-k="${i}" data-feld="id" value="${esc(x.id || "")}">${kf(i, "nr", "Nr", x.nr, "", 10)}${kf(i, "vergehen", "Vergehen", x.vergehen, "", 80)}${kf(i, "abschnitt", "Abschnitt", x.abschnitt, "", 30)}${kf(i, "erklaerung", "Wann liegt ein Verstoß vor?", x.erklaerung, "text", 500)}${kf(i, "min", "Regelstrafe", x.min, "strafe", 40)}${kf(i, "max", "Erhöhte Strafe", x.max, "strafe", 40)}${kf(i, "sp", "SP", x.sp, "", 12)}${kf(i, "hinweis", "Wann gilt die erhöhte Strafe?", x.hinweis, "text", 300)}<button type="button" class="a-loeschen" data-k-weg="${i}" title="Zeile ${esc(x.nr)} löschen" aria-label="Zeile ${esc(x.nr)} löschen">${MUELL}</button></div>`; };
    const luecken = window.LigaReglementFormat.katalogLuecken(k.eintraege);
    const karten = gruppen.map((g) => { const e = k.eintraege[g[0]]; const nr = kGruppe(e.nr); return `<details class="a-kg" data-kg="${esc(nr)}"${kAuf.has(nr) ? " open" : ""}>
      <summary class="a-kg-kopf"><span class="a-kg-nr">${esc(nr || "–")}</span><span class="a-kg-name"><b>${esc((k.gruppen || {})[nr] || e.vergehen || "Neues Vergehen")}</b><small>${esc(g.map((i) => k.eintraege[i].vergehen).filter(Boolean).join(" · "))}</small></span><span class="a-chip">${g.length} ${g.length === 1 ? "Eintrag" : "Einträge"}</span><button type="button" class="a-loeschen" data-kg-weg="${esc(nr)}" title="Gruppe ${esc(nr)} löschen" aria-label="Gruppe ${esc(nr)} löschen">${MUELL}</button></summary>
      <div class="a-kg-zeilen">${g.map(zeile).join("")}</div>
      <div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-k-stufe="${g[g.length - 1]}">Eintrag hinzufügen</button></div>
    </details>`; }).join("");
    const punkte = k.strafpunkte.map((x, i) => `<tr data-p-zeile="${i}">${zelle("strafe", x.strafe, 20)}${zelle("punkte", x.punkte, 5, "number")}<td><button type="button" class="a-loeschen" data-p-weg="${i}" title="Strafe löschen" aria-label="Strafe löschen">${MUELL}</button></td></tr>`).join("");
    setTimeout(() => { kFiltern(); alleTextHoehen(app); });
    return `${strafHilfe()}<form id="f-katalog" novalidate>
      <section class="a-karte"><div class="a-kartenkopf"><h2>Vergehen und Strafen</h2><div class="a-leiste"><span class="a-chip">${k.eintraege.length} Vergehen</span><span class="a-chip">Stand ${esc(datumKurz(k.stand || d.katalog.stand))}</span><a class="a-knopf zweit klein" href="/regelwerk?teil=strafen" target="_blank" rel="noopener">Öffentliche Ansicht</a></div></div>
        <p class="a-hinweis">Klick auf eine Gruppe, um ihre Einträge zu bearbeiten. SP in derselben Reihenfolge wie die Strafen, 0* heißt ab der zweiten Verwarnung 1 SP. Änderungen erscheinen nach dem Speichern im Regelwerk und in den Vorlagen bei Urteilen. Bereits gesprochene Urteile bleiben unverändert. Bei den Strafen schlägt das Feld die bisher verwendeten Strafen vor.</p>
        ${suchFeld("k-suche", kSuche, "Im Strafenkatalog suchen, z. B. Kollision")}
        <datalist id="k-strafen">${strafen.map((s) => `<option value="${esc(s)}">`).join("")}</datalist>
        ${luecken.length ? `<p class="a-meldung">${luecken.length === 1 ? `Nummer ${luecken[0]} ist nicht belegt.` : `Die Nummern ${luecken.join(", ")} sind nicht belegt.`} <button type="button" class="a-knopf zweit klein" data-k-ruecken="1">Folgende nachrücken lassen</button></p>` : ""}
        <div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-k-alle="1">Alle aufklappen</button></div>
        <div class="a-kg-liste" id="k-gruppen">${karten}</div>
        <div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-k-neu="1">Vergehen hinzufügen</button></div>
      </section>
      <section class="a-karte"><details class="a-kg" data-kg="punkte"${kAuf.has("punkte") ? " open" : ""}><summary class="a-kg-kopf"><b class="a-kg-name">Strafpunkte je Strafe</b><span class="a-chip">${k.strafpunkte.length} Strafen</span></summary>
        <div class="a-scroll a-katalog a-katalog-klein"><table><thead><tr><th>Strafe</th><th>Punkte</th><th></th></tr></thead><tbody>${punkte}</tbody></table></div>
        <div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-p-neu="1">Strafe hinzufügen</button></div>
      </details></section>
      ${speicherLeiste("katalog", "Strafenkatalog speichern")}
    </form>`;
  }

  // Bei Events zählt nur die Platzierung, dort gibt es keine Strafpunkte.
  // Keine Strafpunkte bei Events und Community-Rennen (dort gibt es keine Season-Tabelle)
  const urteileFuer = (r) => URTEILE.filter(([a]) => a !== "strafpunkte" || ((serieVon(r.serie) || {}).typ !== "event" && !String(r.serie).startsWith("c-")));

  const strafWert = (x) => String((x.art === "zeitstrafe" ? x.sekunden : x.art === "strafpunkte" ? x.punkte : "") || "");
  const nurMehrheit = (m) => (istSteward() && m ? `${m.art}:${strafWert(m)}` : "");
  const ohnePunkte = (r) => urteileFuer(r).length < URTEILE.length;
  // Strafpunkte zu einer Strafe, nur in Seasons mit Wertung nach Reglement. Steht der Fahrer fest (cust), zählt seine bisherige Zahl an Verwarnungen.
  function strafPunkteText(x, serie, cust) {
    if (!(serieVon(serie) || {}).nachReglement) return "";
    const wort = (n) => (n === 1 ? "1 Strafpunkt" : `${n} Strafpunkte`);
    if (x.art !== "verwarnung") return ` · ${wort(window.LigaReglementFormat.punkteAusKatalog(d.katalog, x.art, x.sekunden))}`;
    if (!cust) return " · 0 Strafpunkte, ab der 2. Verwarnung 1";
    const n = ((d.strafkonten || []).find((k) => k.serie === serie && String(k.cust) === String(cust)) || {}).verwarnungen || 0;
    return n ? ` · 1 Strafpunkt (${n + 1}. Verwarnung)` : " · 0 Strafpunkte (erste Verwarnung)";
  }
  // Zur Wahl stehen nur die Strafen des gewählten Vergehens: Regelstrafe und erhöhte Strafe. Beide sind oft Zeitstrafen, die Sekunden hängen deshalb an der Option.
  // Lässt sich keine davon eintragen (z. B. Startplätze), bleibt die freie Wahl. nurArt: Stewards entscheiden im Sinn der Mehrheit. bisher: Beim Ändern bleibt das alte Urteil wählbar.
  function strafOptionen(k, e, ohneP, nurArt, bisher, serie, cust) {
    const kein = { art: "kein-vergehen", titel: "Kein Vergehen" }, stufen = k ? window.LigaReglementFormat.strafenZu(k) : [];
    let liste = !k ? [kein] : stufen.length ? [...stufen.map((x) => ({ ...x, titel: `${x.stufe}: ${x.text}${/^dt$/i.test(x.text.trim()) ? " (nach dem Rennen 30 Sek.)" : ""}${strafPunkteText(x, serie, cust)}`, fest: true })), kein]
      : URTEILE.filter(([a]) => !(ohneP && a === "strafpunkte")).map(([art, titel]) => ({ art, titel }));
    const gleich = (x) => x.art === e.art && (!x.fest || x.art !== "zeitstrafe" || x.sekunden === Number(e.sekunden));
    if (bisher && e.art && !liste.some(gleich)) liste = [{ art: e.art, sekunden: e.sekunden, punkte: e.punkte, titel: `Bisher: ${urteilKurz(e)}`, fest: true }, ...liste];
    if (nurArt) liste = liste.filter((x) => x.art === nurArt.split(":")[0] && (!x.fest || strafWert(x) === nurArt.split(":")[1]));
    const da = liste.find(gleich);
    return `${da ? "" : `<option value="" selected disabled>${!liste.length ? "Passt nicht zur Mehrheit der Stimmen" : k ? "Bitte wählen" : "Zuerst ein Vergehen auswählen"}</option>`}${liste.map((x) => `<option value="${x.art}"${x === da ? " selected" : ""}${x.fest ? ` data-fest="${x.sekunden || x.punkte || ""}"` : ""}>${esc(x.titel)}</option>`).join("")}`;
  }
  const zahlFeld = (k, art) => ["strafpunkte", "zeitstrafe"].includes(art) && !!k && !window.LigaReglementFormat.strafenZu(k).length;
  // Nach dem Wechsel des Vergehens: passende Strafen anbieten, die Regelstrafe ist vorgewählt
  function strafenNeu(f, k) {
    const a = f.elements.art, kein = a.value === "kein-vergehen";
    a.innerHTML = strafOptionen(k, (k && vorlageAus(k)) || (!k && kein ? { art: "kein-vergehen" } : {}), !!a.dataset.ohnePunkte, a.dataset.nurArt, false, a.dataset.serie, a.dataset.cust);
    a.dispatchEvent(new Event("change", { bubbles: true }));
  }
  // Feste Strafen aus dem Katalog brauchen kein Zahlenfeld
  const strafeFest = (a) => a.selectedOptions[0] && a.selectedOptions[0].dataset.fest;

  // Stimmen der Stewards. Solange man nicht selbst abgestimmt hat, bleiben die anderen verborgen.
  function abstimmung(r) {
    if (r.ichBeteiligt) return "";
    const s = r.stimmen;
    const vergehenText = (id) => { const k = id && katalogVorlagen().find((x) => x.id === id); return id ? `nach ${k ? `${k.nr} ${k.vergehen}` : id}` : ""; };
    const stimmeText = (x) => [(URTEILE.find(([a]) => a === x.art) || [])[1], x.punkte ? `${x.punkte} Punkte` : "", x.sekunden ? `${x.sekunden} s` : "", vergehenText(x.vergehen)].filter(Boolean).join(", ");
    const liste = s.liste ? `<ul class="a-stimmen">${s.liste.map((x) => `<li><b>${esc(x.name)}</b><span>${esc(stimmeText(x))}</span>${x.notiz ? `<small>${esc(x.notiz)}</small>` : ""}</li>`).join("")}</ul>` : `<p class="a-hinweis">${s.anzahl ? "Die anderen Stimmen siehst du, sobald du selbst abgestimmt hast." : "Noch keine Stimme abgegeben."}</p>`;
    const ergebnis = s.mehrheit ? `<p class="a-meldung">Mehrheit: ${esc(stimmeText(s.mehrheit))} (${s.mehrheit.anzahl} Stimmen). Die Entscheidung unten ist damit vorbelegt.</p>` : "";
    const e = s.eigene || {};
    const erklaerung = r.urteil ? "" : `<p class="a-hinweis">Jeder Steward gibt eine Stimme ab und kann sie bis zum Urteil ändern. Die Stimmen der anderen siehst du erst nach deiner eigenen. Ab ${s.noetig} gleichen Stimmen ist das Urteil vorbelegt. Gleich heißt: exakt dieselbe Strafe.</p>`;
    const form = r.urteil ? "" : `<form id="f-stimme" class="a-felder" novalidate>
        ${feld("Vergehen laut Strafenkatalog", katalogAuswahl("vergehen", "s-katalog", e.vergehen), true)}
        <div class="a-feld breit"><small class="a-hinweis" id="s-rahmen">${(() => { const k = e.vergehen && katalogVorlagen().find((x) => x.id === e.vergehen); return k ? esc(strafrahmen(k)) : "Wähle ein Vergehen, dann siehst du die möglichen Strafen."; })()}</small></div>
        ${feld("Deine Stimme", `<select name="art" data-ohne-punkte="${ohnePunkte(r) ? 1 : ""}" data-nur-art="" data-serie="${esc(r.serie)}" data-cust="${esc(r.gegen.cust || "")}">${strafOptionen(vKatalog(e.vergehen), e, ohnePunkte(r), "", false, r.serie, r.gegen.cust)}</select>`, true)}
        <div class="a-feld" data-stimme-wert${zahlFeld(vKatalog(e.vergehen), e.art) ? "" : " hidden"}><label>${e.art === "zeitstrafe" ? "Sekunden" : "Strafpunkte"}</label><input name="wert" type="number" min="1" value="${esc(e.punkte ?? e.sekunden ?? "")}"></div>
        ${feld("Kurze Notiz (optional, nur intern)", `<input name="notiz" maxlength="300" value="${esc(e.notiz || "")}">`, true)}
        <p class="a-meldung fehler breit" data-art-fehler hidden>Bitte wähle zuerst deine Stimme.</p>
        <div><button type="submit" class="a-knopf zweit klein">${s.eigene ? "Stimme ändern" : "Stimme abgeben"}</button></div>
      </form>`;
    return `<section class="a-karte"><div class="a-kartenkopf"><h2>Abstimmung</h2>${((([text, farbe]) => `<span class="a-chip${farbe ? ` ${farbe}` : ""}">${esc(text)}</span>`)(stimmStand(s)))}</div>${erklaerung}${liste}${ergebnis}${form}</section>`;
  }

  function rennKontextHtml(r) {
    const k = r.kontext;
    if (!k || (!k.von && !k.gegen)) return "";
    const karte = (rolle, person, f) => {
      const kopf = `<div class="a-bet-kopf"><span class="a-chip${rolle === "Gemeldet" ? " rot" : ""}">${rolle}</span><b>${esc(person.name)}</b></div>`;
      if (!f) return `<div class="a-bet${rolle === "Gemeldet" ? " gemeldet" : ""}">${kopf}<p class="a-hinweis">Steht nicht im eingelesenen Ergebnis.</p></div>`;
      const plus = f.start ? f.start - f.ziel : null;
      const wort = Math.abs(plus) === 1 ? "Platz" : "Plätze";
      const bilanz = plus === null ? "" : `<span class="a-bet-bilanz ${plus > 0 ? "plus" : plus < 0 ? "minus" : ""}">${plus > 0 ? `▲ ${plus} ${wort}` : plus < 0 ? `▼ ${-plus} ${wort}` : "gleicher Platz"}</span>`;
      return `<div class="a-bet${rolle === "Gemeldet" ? " gemeldet" : ""}">${kopf}
        <div class="a-bet-weg"><span><small>Start</small><b>${f.start ? `P${f.start}` : "–"}</b></span><i aria-hidden="true">→</i><span><small>Ziel</small><b>P${f.ziel}</b></span>${bilanz}</div>
        <div class="a-bet-werte"><span><b>${f.runden}</b> ${f.runden === 1 ? "Runde" : "Runden"}</span><span><b>${f.incidents}</b> Incidents</span>${f.fuehrungsrunde === false ? "<span>Nicht in der Führungsrunde</span>" : ""}</div>
        ${rolle === "Gemeldet" && f.fuehrungsrunde === false && !r.urteil ? '<p class="a-hinweis">Überrundet: Eine Zeitstrafe ändert hier die Platzierung nicht.</p>' : ""}</div>`;
    };
    return `<div class="a-bet-block"><span class="a-beschriftung">Die Beteiligten im Rennen</span><div class="a-bet-karten">${r.quelle ? "" : karte("Melder", r.von, k.von)}${karte("Gemeldet", r.gegen, k.gegen)}</div></div>`;
  }

  function urteilForm(r) {
    if (r.ichBeteiligt) return '<p class="a-meldung fehler">Du bist an diesem Vorfall beteiligt. Die Entscheidung muss jemand anderes aus dem League Team treffen.</p>';
    const m = r.urteil ? null : r.stimmen.mehrheit;
    // Stewards entscheiden nur nach einer Mehrheit und in deren Sinn. Direkt oder nachträglich ändern darf nur ein Liga-Admin.
    if (istSteward() && (r.urteil || !m)) {
      const text = r.urteil ? "Ein gesprochenes Urteil kann nur ein Liga-Admin ändern."
        : `Als Steward kannst du entscheiden, sobald mindestens ${r.stimmen.noetig} Stimmen gleich sind. ${r.stimmen.eigene ? "Bisher gibt es keine Mehrheit." : "Gib zuerst deine Stimme ab, dann siehst du, ob es eine Mehrheit gibt."} Ohne Mehrheit entscheidet ein Liga-Admin.`;
      return `<section class="a-karte"><h2>Urteil</h2><p class="a-hinweis">${esc(text)}</p></section>`;
    }
    const u = r.urteil || (m ? { art: m.art, punkte: m.punkte, sekunden: m.sekunden, vergehen: m.vergehen } : {});
    const art = u.art || "";
    // Community-Rennen: das vom Veranstalter hochgeladene Ergebnis
    const det = r.communityErgebnis ? { ergebnisse: [r.communityErgebnis] } : d.details && d.details.serie === r.serie ? d.details : { ergebnisse: [] };
    const naechstes = u.rennen ? det.ergebnisse.find((e) => e.id === u.rennen) : [...det.ergebnisse].sort((a, b) => Math.abs(new Date(a.start) - new Date(r.start)) - Math.abs(new Date(b.start) - new Date(r.start)))[0];
    const strafend = art === "strafpunkte" || art === "zeitstrafe" || art === "dsq";
    return `<form id="f-urteil" class="a-karte" novalidate>
      <h2>${r.urteil ? "Urteil ändern" : "Urteil"}</h2>
      <p class="a-hinweis">${r.urteil ? "Eine Änderung gilt sofort und ändert auch die Tabelle." : `${m ? (istSteward() ? "Vorbelegt mit der Mehrheit der Stimmen. Als Steward entscheidest du so, wie die Mehrheit abgestimmt hat." : "Vorbelegt mit der Mehrheit der Stimmen. Du kannst davon abweichen.") : "Noch keine Mehrheit der Stimmen. Als Liga-Admin kannst du trotzdem direkt entscheiden."} Das Urteil gilt sofort, ein Einspruch ist nicht möglich.`}</p>
      <div class="a-felder">
        ${feld("Vergehen laut Strafenkatalog", katalogAuswahl("vergehen", "u-katalog", u.vergehen), true)}
        <div class="a-aehnlich breit" id="u-aehnlich">${aehnlicheFaelle(u.vergehen, r.id)}</div>
        ${feld("Urteil", `<select name="art" id="u-art" data-ohne-punkte="${ohnePunkte(r) ? 1 : ""}" data-nur-art="${nurMehrheit(m)}" data-serie="${esc(r.serie)}" data-cust="${esc((!r.urteil && r.gegen.cust) || "")}">${strafOptionen(vKatalog(u.vergehen), u, ohnePunkte(r), nurMehrheit(m), !!r.urteil, r.serie, !r.urteil && r.gegen.cust)}</select>`, true)}
        <div class="a-feld" data-nur="strafpunkte"${art === "strafpunkte" && zahlFeld(vKatalog(u.vergehen), art) ? "" : " hidden"}><label>Strafpunkte</label><input name="punkte" type="number" min="1" value="${esc(u.punkte ?? "")}"></div>
        <div class="a-feld" data-nur="zeitstrafe"${art === "zeitstrafe" && zahlFeld(vKatalog(u.vergehen), art) ? "" : " hidden"}><label>Sekunden</label><input name="sekunden" type="number" min="1" value="${esc(u.sekunden ?? "")}"></div>
        <div class="a-feld" data-nur="strafe"${strafend ? "" : " hidden"}><label>Eingelesenes Ergebnis</label><select name="ergebnis" id="u-ergebnis">${det.ergebnisse.map((e) => `<option value="${esc(e.id)}"${naechstes && e.id === naechstes.id ? " selected" : ""}>${esc(e.strecke)} · ${esc(zeit(e.start))}</option>`).join("")}</select></div>
        <div class="a-feld" data-nur="strafe"${strafend ? "" : " hidden"}><label>Fahrer</label><select name="cust" id="u-fahrer">${naechstes ? fahrerOptionen(naechstes, u.cust || r.gegen.cust) : ""}</select></div>
        ${feld("Begründung (sehen alle angemeldeten Fahrer, deinen Namen nicht)", `<textarea name="begruendung" maxlength="2000">${esc(u.begruendung || "")}</textarea>`, true)}
      </div>
      <p class="a-hinweis" data-nur="strafe"${strafend ? "" : " hidden"}>${String(r.serie).startsWith("c-") ? (det.ergebnisse.length ? "Community-Rennen: Die Strafe ändert das Ergebnis des Rennens. Zeitstrafen wirken nur in der Führungsrunde." : "Für eine Strafe muss der Veranstalter zuerst das Ergebnis hochladen.") : det.ergebnisse.length ? "Zeitstrafen wirken nur bei Fahrern in der Führungsrunde. Bei Überrundeten ändert sich die Platzierung nicht." : "Für eine Strafe muss das Rennergebnis zuerst unter „Ergebnisse“ eingelesen werden."}</p>
      <p class="a-meldung fehler" data-art-fehler hidden>Bitte wähle zuerst das Urteil.</p>
      <div class="a-leiste"><button type="submit" class="a-knopf">Urteil speichern</button></div>
    </form>`;
  }

  // Bisherige Urteile gegen einen Fahrer in derselben Season, aus den entschiedenen Reports.
  function vorgeschichte(r, p) {
    if (!p || !p.cust) return "";
    const urteile = d.reports.filter((x) => x.id !== r.id && x.serie === r.serie && x.urteil && String(x.urteil.cust || x.gegen.cust) === String(p.cust) && x.urteil.art !== "kein-vergehen").map((x) => x.urteil);
    const zahl = (art) => urteile.filter((u) => u.art === art).length;
    const punkte = urteile.reduce((n, u) => n + (u.art === "strafpunkte" ? Number(u.punkte) || 0 : 0), 0);
    const teile = [zahl("verwarnung") && `${zahl("verwarnung")} Verwarnung${zahl("verwarnung") > 1 ? "en" : ""}`, punkte && `${punkte} Strafpunkte`, zahl("zeitstrafe") && `${zahl("zeitstrafe")} Zeitstrafe${zahl("zeitstrafe") > 1 ? "n" : ""}`, zahl("dsq") && `${zahl("dsq")} DSQ`].filter(Boolean);
    const konto = (d.strafkonten || []).find((k) => String(k.cust) === String(p.cust) && k.serie === r.serie);
    return `<li><b>${esc(p.name)}</b><span>${teile.length ? esc(teile.join(", ")) : "bisher ohne Urteil"}${konto ? ` · <em>Strafpunktekonto: ${standText(konto)}</em>` : ""}</span></li>`;
  }

  // YouTube- und Twitch-Links lassen sich direkt abspielen. Geladen wird erst auf Klick.
  function clipEinbettung(url) {
    let u;
    try { u = new URL(url); } catch (e) { return ""; }
    const host = u.hostname.replace(/^www\.|^m\./, "");
    const sek = (t) => { if (!t) return 0; if (/^\d+$/.test(t)) return Number(t); const m = /(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/.exec(t); return m ? (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0) : 0; };
    let id = "";
    if (host === "youtu.be") id = u.pathname.slice(1);
    else if (host.endsWith("youtube.com")) id = u.searchParams.get("v") || (/^\/(?:shorts|embed|live)\/([\w-]+)/.exec(u.pathname) || [])[1] || "";
    if (id && /^[\w-]{6,}$/.test(id)) { const t = sek(u.searchParams.get("t") || u.searchParams.get("start")); return `https://www.youtube-nocookie.com/embed/${id}${t ? `?start=${t}` : ""}`; }
    const eltern = `parent=${encodeURIComponent(location.hostname)}`;
    const clipId = host === "clips.twitch.tv" ? u.pathname.slice(1) : host.endsWith("twitch.tv") ? (/\/clip\/([\w-]+)/.exec(u.pathname) || [])[1] : "";
    if (clipId) return `https://clips.twitch.tv/embed?clip=${encodeURIComponent(clipId)}&${eltern}`;
    const video = host.endsWith("twitch.tv") && (/^\/videos\/(\d+)/.exec(u.pathname) || [])[1];
    if (video) return `https://player.twitch.tv/?video=${video}&${eltern}&autoplay=false${u.searchParams.get("t") ? `&time=${encodeURIComponent(u.searchParams.get("t"))}` : ""}`;
    return "";
  }

  const naechsterOffener = (r) => {
    const offen = [...d.reports].filter((x) => braucht(x) && x.id !== r.id && !x.ichBeteiligt).sort((a, b) => String(a.erstellt).localeCompare(String(b.erstellt)));
    return offen[0] || null;
  };

  function reportDetail(r) {
    const entwurf = notizEntwurf && notizEntwurf.id === r.id ? notizEntwurf : null;
    const einbettung = r.clip ? clipEinbettung(r.clip) : "";
    const clip = r.clip ? `<div class="a-clip">${einbettung ? `<div class="a-clip-rahmen" data-clip-rahmen><button type="button" class="a-knopf zweit" data-clip-laden="${esc(einbettung)}">▶ Clip hier abspielen</button><small>Lädt den Player von ${einbettung.includes("youtube") ? "YouTube" : "Twitch"}.</small></div>` : ""}<a href="${esc(r.clip)}" target="_blank" rel="noopener noreferrer">Clip in neuem Tab öffnen ↗</a></div>` : "";
    const naechster = naechsterOffener(r);
    const weiter = naechster ? `<button type="button" class="a-knopf zweit klein" data-report="${esc(naechster.id)}" title="${esc(`${naechster.von.name} meldet ${naechster.gegen.name}`)}">Nächster offener →</button>` : "";
    const historie = `<div class="a-vorgeschichte"><span class="a-beschriftung">Bisherige Urteile in dieser Season</span><ul>${vorgeschichte(r, r.gegen)}${vorgeschichte(r, r.von)}</ul></div>`;
    const urteil = r.urteil ? `<p class="a-hinweis">Aktuelles Urteil: ${esc(urteilKurz(r.urteil))} · von ${esc(r.urteil.von)} · ${esc(zeit(r.urteil.zeit))}</p>` : "";
    // Übernehmen statt „In Prüfung nehmen“: Der Name ist nur intern im Cockpit zu sehen.
    const b = r.bearbeiter;
    const status = r.urteil || r.ichBeteiligt ? ""
      : r.ichBearbeiter ? `<button type="button" class="a-knopf zweit klein" data-report-uebernehmen="abgeben" data-bisher="${esc(b.id)}">Abgeben</button>`
        : `<button type="button" class="a-knopf klein" data-report-uebernehmen="nehmen" data-bisher="${esc(b ? b.id : "")}"${b ? ` data-bisher-name="${esc(b.name)}"` : ""}>${b ? "Selbst übernehmen" : "Übernehmen"}</button>`;
    const bearbeiterHinweis = b && !r.urteil ? `<p class="a-hinweis a-bearbeiter">${r.ichBearbeiter ? "Du hast diesen Report" : `<b>${esc(b.name)}</b> hat diesen Report`} am ${esc(zeit(b.zeit))} übernommen. Abstimmen und Notizen bleiben für alle offen. Nur intern sichtbar.</p>`
      : b && r.urteil ? `<p class="a-hinweis a-bearbeiter">Federführend war ${r.ichBearbeiter ? "du" : `<b>${esc(b.name)}</b>`}. Nur intern sichtbar.</p>`
        : !r.urteil && !r.ichBeteiligt ? '<p class="a-hinweis a-bearbeiter">Noch hat niemand diesen Fall übernommen. Wer übernimmt, kümmert sich darum, dass er entschieden wird. Abstimmen können trotzdem alle.</p>' : "";
    // Ablauf für Neulinge: was ist schon passiert, was kommt als Nächstes
    const schritte = [["Übernehmen (freiwillig)", !!b], ["Clip und Ergebnis ansehen", !!(b || r.stimmen.eigene)], ["Abstimmen", !!r.stimmen.eigene], [istSteward() ? "Urteil nach Mehrheit" : "Urteil speichern", false]];
    // Übernehmen ist freiwillig: Hat man schon abgestimmt, geht es mit dem Urteil weiter
    const zuletzt = schritte.map(([, fertig]) => fertig).lastIndexOf(true);
    let jetzt = schritte.findIndex(([, fertig], i) => !fertig && i > zuletzt);
    if (jetzt === 3 && istSteward() && !r.stimmen.mehrheit) jetzt = -1;
    const ablauf = r.urteil || r.ichBeteiligt ? "" : `<ol class="a-ablauf" aria-label="Ablauf eines Reports">${schritte.map(([t, fertig], i) => `<li class="${fertig ? "fertig" : i === jetzt ? "jetzt" : ""}"${i === jetzt ? ' aria-current="step"' : ""}><b>${fertig ? "✓" : i + 1}</b>${esc(t)}</li>`).join("")}</ol>`;
    const notizen = r.ichBeteiligt ? "" : `<form id="f-notiz" class="a-karte" novalidate><h2>Interne Notizen</h2><textarea name="notizen" maxlength="5000" aria-label="Interne Notizen">${esc(entwurf ? entwurf.text : r.notizen)}</textarea>${entwurf && entwurf.konflikt ? `<p class="a-hinweis">Neuer Stand von jemand anderem:</p><pre class="a-notiz-stand">${esc(r.notizen || "(leer)")}</pre>` : ""}<div><button type="submit" class="a-knopf zweit">Notizen speichern</button></div></form>`;
    const fertig = r.urteil && naechster ? `<div class="a-weiter"><span>Entschieden. ${((n) => (n === 1 ? "Noch 1 Report ist offen." : `Noch ${n} Reports sind offen.`))(d.reports.filter((x) => braucht(x) && !x.ichBeteiligt).length)}</span><button type="button" class="a-knopf" data-report="${esc(naechster.id)}">Nächster offener Report →</button></div>` : "";
    const fall = `<section class="a-karte"><div class="a-kartenkopf"><div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-report-zurueck="1">Zurück</button><h2>${esc(r.rennenTitel)}</h2>${reportChip(r)}</div><div class="a-leiste">${status}${weiter}</div></div>
      <p class="a-hinweis">${esc(r.serieName)} · Eingang ${esc(zeit(r.erstellt))}</p>${ablauf}${bearbeiterHinweis}
      <p>${r.quelle ? `Vorfall aus Flagline gegen <b>${esc(r.gegen.name)}</b>` : `<b>${esc(r.von.name)}</b> meldet <b>${esc(r.gegen.name)}</b>`} · ${esc(vorfallOrt(r))}${r.quelle && (d.vorfaelle || []).some((v) => v.id === r.vorfall) ? ` <button type="button" class="a-knopf zweit klein" data-vorfall="${esc(r.vorfall)}">Vorfall ansehen</button>` : ""}</p>
      <div class="a-leiste"><span class="a-beschriftung">Vorgeschichte ansehen</span>${r.quelle ? "" : akteKnopf(r.von.name, r.von.cust, r.von.discordId).replace(">Akte<", `>${esc(r.von.name)}<`)}${akteKnopf(r.gegen.name, r.gegen.cust, r.gegen.discordId).replace(">Akte<", `>${esc(r.gegen.name)}<`)}</div>
      <p class="a-text">${esc(r.beschreibung)}</p>${clip}${rennKontextHtml(r)}${historie}${urteil}</section>`;
    return `${fertig}<div class="a-report-raster"><div class="a-report-spalte">${fall}${notizen}</div><div class="a-report-spalte">${abstimmung(r)}${urteilForm(r)}</div></div>`;
  }

  function reportsTab() {
    const r = reportId && d.reports.find((x) => x.id === reportId);
    return r ? reportDetail(r) : reportListe();
  }

  /* ---------- Vorfälle aus Flagline ---------- */
  // Von Stewards ins Cockpit geschickt, Fahrer sehen davon nichts. Erst eine Verwarnung oder Strafe wird zum entschiedenen Report.
  let vorfallId = null;
  let fallId = "";         // offener Fall, wenn ein Vorfall mehrere hat
  let vRennen = "";
  let vStand = "offen";
  const vorfaelleAlle = () => d.vorfaelle || [];
  const vOffen = (v) => !v.entschieden && !v.ichBeteiligt;
  const vOffenZahl = () => vorfaelleAlle().filter(vOffen).length;
  const vFahrer = (v, nr) => v.beteiligte.find((x) => x.nr === nr) || { nr, name: "Unbekannt" };
  const vNamen = (v) => v.beteiligte.filter((x) => !x.nahe);
  const vNr = (nr) => `<span class="a-v-nr">${esc(nr)}</span>`;
  const V_SESSION = { training: "Training", qualifying: "Qualifying", rennen: "Rennen" };
  const vOrt = (v) => [V_SESSION[v.art], v.runde > 0 ? `Runde ${v.runde}` : ""].filter(Boolean).join(", ");
  const vUrteil = (v, f) => `${urteilKurz(f.urteil)}${f.gegen ? ` · ${f.gegen}` : ""}`;
  // Ein Fall mit eigener offener Stimme geht vor
  const vFall = (v) => v.faelle.find((f) => f.id === fallId) || v.faelle.find((f) => !f.urteil && !f.stimmen.eigene) || v.faelle.find((f) => !f.urteil) || v.faelle[0];
  function vChip(v) {
    if (v.ichBeteiligt) return '<span class="a-chip" title="Darüber entscheiden die anderen">Du bist beteiligt</span>';
    const fertig = v.faelle.filter((f) => f.urteil).map((f) => `<span class="a-chip a-urteil ${{ "kein-vergehen": "gruen", strafpunkte: "rot", zeitstrafe: "orange", dsq: "rot stark" }[f.urteil.art] || ""}"${f.gegen ? ` title="gegen ${esc(vFahrer(v, f.gegen).name)}"` : ""}>${esc(vUrteil(v, f))}</span>`).join("");
    return fertig + v.faelle.filter((f) => !f.urteil).map(({ stimmen: s }) => {
      const fehlt = istSteward() && !s.eigene ? '<span class="a-chip rot">Deine Stimme fehlt</span>' : "";
      if (!s.anzahl) return `<span class="a-chip gelb">Offen</span>${fehlt}`;
      if (s.mehrheit) return '<span class="a-chip gruen" title="Mindestens 2 Stimmen sind gleich, das Urteil kann gespeichert werden">Mehrheit steht</span>';
      if (s.eigene && s.anzahl >= s.noetig) return '<span class="a-chip gelb" title="Genug Stimmen, aber keine gleiche Mehrheit">Keine Mehrheit</span>';
      return `<span class="a-chip">${s.anzahl < s.noetig ? `${s.anzahl} von ${s.noetig} Stimmen` : stimmenWort(s.anzahl)}</span>${fehlt}`;
    }).join("");
  }

  /* ---------- Flagline, das PC-Programm der Stewards ---------- */
  let flagline;            // undefined: noch nicht geholt, null: noch nichts veröffentlicht
  let flaglineLaeuft = "";
  async function flaglineLaden() {
    if (flaglineLaeuft) return;
    flaglineLaeuft = "Wird geladen …";
    const a = await fetch(`${API}&nur=flagline`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    flaglineLaeuft = "";
    flagline = (a && a.flagline) || null;
    if (tab === "vorfaelle" && !vorfallId) zeichne();
  }
  function flaglineKarte() {
    if (flagline === undefined) flaglineLaden();
    const f = flagline, lauf = flaglineLaeuft ? `<p class="a-hinweis" id="fl-lauf" role="status">${esc(flaglineLaeuft)}</p>` : '<p class="a-hinweis" id="fl-lauf" role="status" hidden></p>';
    const stand = f ? `<p class="a-hinweis">${f.version ? `<b>Version ${esc(f.version)}</b>, ` : ""}Stand vom ${esc(zeit(f.am))}, veröffentlicht von ${esc(f.von)}. Wer Flagline schon hat, bekommt die neue Version dort angeboten.</p>${(f.neu || []).length ? `<details class="a-fl-neu"><summary>Was ist neu?</summary><ul>${f.neu.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>` : ""}`
      : flagline === null ? '<p class="a-hinweis">Hier ist noch keine Version veröffentlicht.</p>' : "";
    const neu = istSteward() ? "" : `<label class="a-knopf zweit klein" for="fl-datei">Neue Version veröffentlichen</label><input type="file" id="fl-datei" accept=".flagline" hidden${flaglineLaeuft ? " disabled" : ""}>`;
    return `<section class="a-karte"><h2 class="a-fl-logo"><img src="/img/brand/flagline.svg" alt="Flagline" width="190" height="30"></h2>${stand}<div class="a-leiste">${f ? `<button type="button" class="a-knopf klein" data-flagline-laden="1"${flaglineLaeuft ? " disabled" : ""}>Herunterladen</button>` : ""}${neu}</div>${lauf}</section>`;
  }
  function flaglineSagt(text) {
    flaglineLaeuft = text;
    const p = document.getElementById("fl-lauf");
    if (p) { p.textContent = text; p.hidden = !text; }
  }
  async function flaglineHolen() {
    const f = flagline, teile = [];
    try {
      for (let i = 0; i < f.teile; i++) {
        flaglineSagt(`Flagline wird geladen, ${Math.round((100 * i) / f.teile)} %`);
        const r = await fetch(`${API}&nur=flagline-teil&nr=${f.nr}&teil=${i}`, { cache: "no-store" });
        if (!r.ok) throw new Error();
        teile.push(await r.blob());
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(teile, { type: "application/octet-stream" }));
      a.download = "Flagline.exe";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      flaglineSagt("");
    } catch (e) {
      flaglineSagt("");
      setzeMeldung("Das Herunterladen hat nicht geklappt. Lade die Seite neu und versuche es noch einmal.", true);
    }
    zeichne();
  }
  // Aufbau der Datei: Kennung, unterschriebener Kopf und Unterschrift in je einer Zeile, danach die Exe
  async function flaglineVeroeffentlichen(datei) {
    if (!datei || flaglineLaeuft) return;
    const roh = new Uint8Array(await datei.arrayBuffer()), zeilen = [];
    let ab = 0;
    while (zeilen.length < 3) {
      const ende = roh.indexOf(10, ab);
      if (ende < 0 || ende - ab > 20000) break;
      zeilen.push(new TextDecoder().decode(roh.subarray(ab, ende)));
      ab = ende + 1;
    }
    if (zeilen.length < 3 || zeilen[0] !== "FLAGLINE1") { setzeMeldung("Das ist keine Update-Datei. Nimm die Datei „Flagline-Update.flagline“ aus dem Ordner „fertig“.", true); return zeichne(); }
    const [, kopf, signatur] = zeilen, exe = roh.subarray(ab), STUECK = 2400000, teile = Math.ceil(exe.length / STUECK);
    if (!window.confirm("Diese Version jetzt für alle Stewards veröffentlichen? Flagline bietet sie ihnen dann zum Aktualisieren an.")) return zeichne();
    let gut = true;
    for (let i = 0; gut && i < teile; i++) {
      flaglineSagt(`Wird hochgeladen, ${Math.round((100 * i) / teile)} %. Bitte lass die Seite offen.`);
      const daten = await new Promise((ja) => { const l = new FileReader(); l.onload = () => ja(String(l.result).split(",")[1]); l.readAsDataURL(new Blob([exe.subarray(i * STUECK, (i + 1) * STUECK)])); });
      gut = await sende({ aktion: "flagline-teil", kopf, signatur, teil: i, daten }, "");
    }
    if (gut) { flaglineSagt("Wird geprüft …"); gut = await sende({ aktion: "flagline-fertig", kopf, signatur }, "Die neue Version ist veröffentlicht."); }
    flaglineSagt("");
    if (gut) flagline = undefined;
    zeichne();
  }

  function vorfallListe() {
    const alle = vorfaelleAlle();
    if (!alle.length) return `<section class="a-karte"><h2>Vorfälle</h2><p class="a-leer">Hier liegt noch nichts. Öffne in Flagline einen Vorfall und drücke „Ins Cockpit“, dann erscheint er hier und ihr könnt darüber abstimmen. Die Fahrer sehen davon nichts.</p></section>` + flaglineKarte();
    const rennen = [...new Map(alle.map((v) => [v.rennen, v])).values()];
    if (!rennen.some((r) => r.rennen === vRennen)) vRennen = (alle.find(vOffen) || alle[0]).rennen;
    const hier = alle.filter((v) => v.rennen === vRennen), offen = hier.filter((v) => !v.entschieden), fertig = hier.filter((v) => v.entschieden);
    const liste = vStand === "offen" ? offen : vStand === "fertig" ? fertig : hier;
    const knopf = (k, t, n) => `<button type="button" class="a-filter" data-v-stand="${k}" aria-pressed="${vStand === k}">${t} <em>${n}</em></button>`;
    const wer = (v) => vNamen(v).slice(0, 4).map((x) => `<span class="a-v-wer">${vNr(x.nr)}${esc(x.name)}</span>`).join("") + (vNamen(v).length > 4 ? `<span class="a-v-wer">und ${vNamen(v).length - 4} mehr</span>` : "");
    const hinweis = (v) => (v.reports.length ? '<span class="a-chip blau" title="Ein Fahrer hat wohl denselben Vorfall gemeldet">Report vorhanden</span>' : "");
    const zeilen = liste.map((v) => `<tr class="a-r-zeile" data-r-oeffnen><td class="a-v-zeit">${esc(v.zeit)}</td><td>${v.art === "rennen" ? (v.runde > 0 ? v.runde : "–") : esc(V_SESSION[v.art])}</td><td><b>${esc(v.titel)}</b></td><td><div class="a-v-alle">${wer(v)}</div></td><td>${v.notizen.length || "–"}</td><td><div class="a-r-urteil">${vChip(v)}${hinweis(v)}</div></td><td class="rechts"><button type="button" class="a-knopf zweit klein" data-vorfall="${esc(v.id)}">Öffnen</button></td></tr>`).join("");
    return `<section class="a-karte"><div class="a-kartenkopf"><h2>Vorfälle</h2><span class="a-chip ${offen.length ? "gelb" : "gruen"}">${offen.length} offen</span></div>
      <p class="a-hinweis">Von Stewards aus Flagline geschickt. Fahrer sehen davon nichts, bis ihr eine Verwarnung oder Strafe aussprecht.</p>
      <div class="a-leiste a-v-filter">${rennen.length > 1 ? `<select id="v-rennen" aria-label="Rennen">${rennen.map((r) => `<option value="${esc(r.rennen)}"${r.rennen === vRennen ? " selected" : ""}>${esc(`${r.serieName}, ${r.rennenTitel} (${datumKurz(r.start)})`)}</option>`).join("")}</select>` : `<b>${esc(hier[0].serieName)}, ${esc(hier[0].rennenTitel)}</b>`}${knopf("offen", "Offen", offen.length)}${knopf("fertig", "Entschieden", fertig.length)}${knopf("alle", "Alle", hier.length)}</div>
      ${liste.length ? `<div class="a-liste a-nur-handy">${liste.map((v) => `<button type="button" class="a-fall ${serienFarbe(v.serie)}" data-vorfall="${esc(v.id)}"><span class="a-fall-kopf">${vChip(v)}${hinweis(v)}<time>${esc(v.zeit)}</time></span><b>${esc(v.titel)}</b><small>${esc([vOrt(v), vNamen(v).map((x) => `${x.nr} ${x.name}`).join(", ")].filter(Boolean).join(" · "))}</small></button>`).join("")}</div>
      <div class="a-scroll a-nur-breit"><table class="a-r-tabelle"><thead><tr><th>Zeit</th><th>Runde</th><th>Vergehen</th><th>Fahrer</th><th>Notizen</th><th>Stand</th><th></th></tr></thead><tbody>${zeilen}</tbody></table></div>`
    : `<p class="a-leer">${vStand === "offen" ? "Alles entschieden, zu diesem Rennen ist kein Vorfall offen." : "Hier ist noch nichts entschieden."}</p>`}</section>` + flaglineKarte();
  }

  const vNaechster = (v) => {
    const l = vorfaelleAlle().filter((x) => x.rennen === v.rennen), i = l.findIndex((x) => x.id === v.id), rest = [...l.slice(i + 1), ...l.slice(0, Math.max(0, i))].filter(vOffen);
    return rest.find((x) => x.faelle.some((f) => !f.urteil && !f.stimmen.eigene)) || rest[0] || null;
  };
  // Auswahl des Fahrers. nur: Stewards sprechen das Urteil gegen den Fahrer, für den die Mehrheit gestimmt hat.
  function vGegen(v, id, gewaehlt, frei, nur) {
    const erlaubt = v.beteiligte.filter((x) => !nur || x.nr === nur);
    const opt = (x) => `<option value="${esc(x.nr)}"${x.nr === gewaehlt ? " selected" : ""}>${esc(`${x.nr} ${x.name}`)}</option>`, nah = erlaubt.filter((x) => x.nahe);
    return `<div class="a-feld breit" data-nicht-frei${frei ? " hidden" : ""}><label for="${id}">Gegen welchen Fahrer?</label><select name="gegen" id="${id}">${gewaehlt ? "" : '<option value="" selected disabled>Bitte wählen</option>'}${erlaubt.filter((x) => !x.nahe).map(opt).join("")}${nah.length ? `<optgroup label="In der Nähe">${nah.map(opt).join("")}</optgroup>` : ""}</select></div>`;
  }

  // Ein Eintrag ist ein Vergehen von einem Fahrer. Der Fahrer steht fest, das Vergehen ist nur vorbelegt.
  const vKatalog = (id) => id && katalogVorlagen().find((x) => x.id === id);
  const vVergehen = (v) => v.vergehen && (katalogVorlagen().find((k) => k.nr === v.vergehen.nr && k.vergehen === v.vergehen.name) || katalogVorlagen().find((k) => k.nr === v.vergehen.nr));
  const vThema = (v) => `<input type="hidden" name="gegen" value="${esc(v.vergehen.fahrer)}"><p class="a-v-thema breit">${vNr(v.vergehen.fahrer)}<b>${esc(vFahrer(v, v.vergehen.fahrer).name)}</b></p>`;

  // iRacing-ID nur, wenn der Fahrer feststeht. Bei freier Auswahl bleibt sie leer.
  const vCust = (v) => (v.vergehen && vFahrer(v, v.vergehen.fahrer).cust) || "";

  function vAbstimmung(v, f) {
    const s = f.stimmen, e = s.eigene || {};
    const vergehen = (id) => { const k = id && katalogVorlagen().find((x) => x.id === id); return k ? `${k.nr} ${k.vergehen}` : ""; };
    const wort = (x) => [(URTEILE.find(([a]) => a === x.art) || [])[1], x.punkte ? `${x.punkte} Punkte` : "", x.sekunden ? `${x.sekunden} s` : "", x.gegen ? `gegen ${x.gegen} ${vFahrer(v, x.gegen).name}` : "", vergehen(x.vergehen)].filter(Boolean).join(", ");
    const liste = s.liste ? (s.liste.length ? `<ul class="a-stimmen">${s.liste.map((x) => `<li><b>${esc(x.name)}</b><span>${esc(wort(x))}</span>${x.notiz ? `<small>${esc(x.notiz)}</small>` : ""}</li>`).join("")}</ul>` : '<p class="a-hinweis">Ohne Abstimmung entschieden.</p>') : s.anzahl ? '<p class="a-hinweis">Die anderen Stimmen siehst du, sobald du selbst abgestimmt hast.</p>' : "";
    const nur = vNamen(v), k = s.eigene ? vKatalog(e.vergehen) : vVergehen(v), regel = !s.eigene && k && vorlageAus(k);
    if (!s.eigene && k) Object.assign(e, { vergehen: k.id }, regel ? { art: regel.art, sekunden: regel.sekunden } : {});      // wie beim Auswählen: vorbelegt mit der Regelstrafe
    const form = f.urteil ? "" : `<p class="a-hinweis">Jeder stimmt für sich ab. Ab ${s.noetig} gleichen Stimmen kann das Urteil gesprochen werden. Gleich heißt: exakt dieselbe Strafe${v.vergehen ? "" : " gegen denselben Fahrer"}.</p><form id="f-vstimme" class="a-felder" novalidate>
        ${v.vergehen ? vThema(v) : vGegen(v, "vs-gegen", e.gegen || (nur.length === 1 ? nur[0].nr : ""), e.art === "kein-vergehen")}
        ${feld("Vergehen laut Strafenkatalog", katalogAuswahl("vergehen", "s-katalog", e.vergehen), true)}
        <div class="a-feld breit"><small class="a-hinweis" id="s-rahmen">${k ? esc(strafrahmen(k)) : "Wähle ein Vergehen, dann siehst du die möglichen Strafen."}</small></div>
        ${feld("Deine Stimme", `<select name="art" data-ohne-punkte="${ohnePunkte(v) ? 1 : ""}" data-nur-art="" data-serie="${esc(v.serie)}" data-cust="${esc(vCust(v))}">${strafOptionen(k, e, ohnePunkte(v), "", false, v.serie, vCust(v))}</select>`, true)}
        <div class="a-feld" data-stimme-wert${zahlFeld(k, e.art) ? "" : " hidden"}><label>${e.art === "zeitstrafe" ? "Sekunden" : "Strafpunkte"}</label><input name="wert" type="number" min="1" value="${esc(e.punkte ?? e.sekunden ?? "")}"></div>
        ${feld("Kurze Notiz zur Stimme (optional, nur intern)", `<input name="notiz" maxlength="300" value="${esc(e.notiz || "")}">`, true)}
        <p class="a-meldung fehler breit" data-art-fehler hidden>Bitte wähle zuerst deine Stimme.</p><p class="a-meldung fehler breit" data-gegen-fehler hidden>Bitte wähle aus, gegen welchen Fahrer.</p>
        <div><button type="submit" class="a-knopf${s.eigene ? " zweit klein" : ""}">${s.eigene ? "Stimme ändern" : "Stimme abgeben"}</button></div>
      </form>`;
    const [stand, farbe] = stimmStand(s);
    return `<section class="a-karte"><div class="a-kartenkopf"><h2>Abstimmung</h2>${f.urteil ? "" : `<span class="a-chip${farbe ? ` ${farbe}` : ""}">${esc(stand)}</span>`}</div>${liste}${form}</section>`;
  }

  function vUrteilForm(v, f) {
    const m = f.stimmen.mehrheit, u = f.urteil;
    if (u) {
      const text = `${urteilKurz(u)}${f.gegen ? ` gegen ${f.gegen} ${vFahrer(v, f.gegen).name}` : ""}`;
      const folge = u.art === "kein-vergehen" ? "Das bleibt intern, die Fahrer erfahren davon nichts." : "Der Fahrer sieht das Urteil in seinem Fahrerbereich. Es steht auch bei den entschiedenen Reports.";
      return `<section class="a-karte"><h2>Urteil</h2><p class="a-meldung">${esc(text)}</p>${u.art === "kein-vergehen" ? "" : `<p class="a-text">${esc(u.begruendung)}</p>`}<p class="a-hinweis">Von ${esc(u.von)}, ${esc(zeit(u.zeit))}. ${folge}</p>${f.report && d.reports.some((r) => r.id === f.report) ? `<div><button type="button" class="a-knopf zweit klein" data-report="${esc(f.report)}">${istSteward() ? "Report ansehen" : "Im Report ändern"}</button></div>` : ""}</section>`;
    }
    if (istSteward() && !m) return `<section class="a-karte"><h2>Urteil</h2><p class="a-hinweis">${f.stimmen.eigene ? `Das Urteil kannst du sprechen, sobald ${f.stimmen.noetig} Stimmen gleich sind.` : "Gib zuerst deine Stimme ab."} Ohne Mehrheit entscheidet ein Liga-Admin.</p></section>`;
    const w = { ...m }, k = vKatalog(w.vergehen) || vVergehen(v), frei = w.art === "kein-vergehen", nur = istSteward() ? w.gegen : "";
    const strafend = ["strafpunkte", "zeitstrafe", "dsq"].includes(w.art);
    return `<form id="f-vurteil" class="a-karte" novalidate><h2>Urteil</h2>
      <p class="a-hinweis">${m ? `Vorbelegt mit der Mehrheit der Stimmen.${istSteward() ? "" : " Als Liga-Admin kannst du davon abweichen."}` : "Noch keine Mehrheit der Stimmen. Als Liga-Admin kannst du trotzdem direkt entscheiden."}</p>
      <div class="a-felder">
        ${v.vergehen ? vThema(v) : vGegen(v, "vu-gegen", w.gegen || "", frei, nur)}
        ${feld("Vergehen laut Strafenkatalog", katalogAuswahl("vergehen", "u-katalog", (k || {}).id), true)}
        <div class="a-aehnlich breit" id="u-aehnlich">${aehnlicheFaelle((k || {}).id, f.report)}</div>
        ${feld("Urteil", `<select name="art" id="u-art" data-ohne-punkte="${ohnePunkte(v) ? 1 : ""}" data-nur-art="${nurMehrheit(m)}" data-serie="${esc(v.serie)}" data-cust="${esc(vCust(v))}">${strafOptionen(k, w, ohnePunkte(v), nurMehrheit(m), false, v.serie, vCust(v))}</select>`, true)}
        <div class="a-feld" data-nur="strafpunkte"${w.art === "strafpunkte" && zahlFeld(k, w.art) ? "" : " hidden"}><label>Strafpunkte</label><input name="punkte" type="number" min="1" value="${esc(w.punkte ?? "")}"></div>
        <div class="a-feld" data-nur="zeitstrafe"${w.art === "zeitstrafe" && zahlFeld(k, w.art) ? "" : " hidden"}><label>Sekunden</label><input name="sekunden" type="number" min="1" value="${esc(w.sekunden ?? "")}"></div>
        <div class="a-feld breit" data-nicht-frei${frei ? " hidden" : ""}><label>Begründung (sehen alle angemeldeten Fahrer, deinen Namen nicht)</label><textarea name="begruendung" maxlength="2000" data-vorlage="${esc(k ? `${k.nr} ${k.vergehen}.` : "")}">${esc(k ? `${k.nr} ${k.vergehen}.` : "")}</textarea></div>
      </div>
      <p class="a-hinweis" data-nur="strafe"${strafend ? "" : " hidden"}>Die Strafe gilt sofort und ändert die Tabelle. Dafür muss das Rennergebnis eingelesen sein. Zeitstrafen wirken nur bei Fahrern in der Führungsrunde.</p>
      <p class="a-hinweis" data-frei${frei ? "" : " hidden"}>„Kein Vergehen“ bleibt intern, die Fahrer erfahren davon nichts.</p>
      <p class="a-meldung fehler" data-art-fehler hidden>Bitte wähle zuerst das Urteil.</p><p class="a-meldung fehler" data-gegen-fehler hidden>Bitte wähle aus, gegen welchen Fahrer.</p>
      <div class="a-leiste"><button type="submit" class="a-knopf">Urteil speichern</button></div></form>`;
  }

  function vorfallDetail(v) {
    const f = vFall(v), naechster = vNaechster(v), alt = v.notizen.find((n) => n.ich), stimmen = v.faelle.some((x) => x.stimmen.anzahl), urteil = v.faelle.some((x) => x.urteil);
    const kopf = `<div class="a-kartenkopf"><div class="a-leiste"><button type="button" class="a-knopf zweit klein" data-vorfall-zurueck="1">Zurück</button><h2>${esc(v.titel)}</h2>${vChip(v)}</div>${naechster ? `<button type="button" class="a-knopf zweit klein" data-vorfall="${esc(naechster.id)}">Nächster offener →</button>` : ""}</div>
      <div class="a-leiste"><p class="a-v-ort"><b>${esc(v.zeit)}</b> ${esc(vOrt(v))}</p><button type="button" class="a-knopf klein" data-v-sprung="${esc(vNamen(v)[0].nr)}">▶ Im Replay ansehen</button></div><p class="a-hinweis" id="v-sprung" role="status">Der Knopf springt auf diesem PC direkt an die Stelle. Dafür müssen Flagline und das Replay dieses Rennens offen sein.</p><p class="a-hinweis">${esc(v.serieName)}, ${esc(v.rennenTitel)} · geschickt von ${esc(v.von)}, ${esc(zeit(v.erstellt))}</p>`;
    const zeile = (x) => `<li>${vNr(x.nr)}<b>${esc(x.name)}</b>${x.nahe ? "<small>in der Nähe</small>" : ""}${x.cust ? "" : "<small>ohne iRacing-ID</small>"}<span class="a-leiste"><button type="button" class="a-knopf zweit klein" data-v-sprung="${esc(x.nr)}" title="Stelle mit der Kamera dieses Fahrers ansehen">▶ Kamera</button>${x.cust ? akteKnopf(x.name, x.cust, x.discordId) : ""}</span></li>`;
    const beteiligte = `<ul class="a-v-liste">${v.beteiligte.map(zeile).join("")}</ul>${(v.dabei || []).length ? `<p class="a-hinweis">Im selben Vorfall dabei: ${esc(v.dabei.map((x) => `${x.nr} ${x.name}`).join(", "))}</p>` : ""}`;
    if (v.ichBeteiligt) return `<section class="a-karte">${kopf}${beteiligte}<p class="a-meldung">Du bist an diesem Vorfall beteiligt. Notizen und Stimmen siehst du deshalb nicht, darüber entscheiden die anderen.</p></section>`;
    const reports = v.reports.length ? `<div class="a-meldung a-v-report"><b>${v.reports.length === 1 ? "Dazu gibt es wohl schon einen Report" : "Dazu gibt es wohl schon Reports"}</b><span>Entscheidet nur an einer Stelle, damit niemand doppelt bestraft wird.</span>${v.reports.map((r) => `<span class="a-leiste">${esc(r.von)} meldet ${esc(r.gegen)}${r.ort ? `, ${esc(r.ort)}` : ""}${r.urteil ? ` · entschieden: ${esc(r.urteil)}` : ""}<button type="button" class="a-knopf zweit klein" data-report="${esc(r.id)}">Report öffnen</button></span>`).join("")}</div>` : "";
    const historie = vNamen(v).some((x) => x.cust) ? `<div class="a-vorgeschichte"><span class="a-beschriftung">Bisherige Urteile in dieser Season</span><ul>${vNamen(v).map((x) => vorgeschichte({ id: "", serie: v.serie }, x)).join("")}</ul></div>` : "";
    const weg = !urteil && (!stimmen || !istSteward()) ? `<div><button type="button" class="a-knopf gefahr klein" data-vorfall-weg="1" title="In Flagline bleibt der Vorfall stehen">Aus dem Cockpit entfernen</button></div>` : "";
    const fall = `<section class="a-karte">${kopf}${reports}${beteiligte}${historie}${weg}</section>`;
    const zeilen = v.notizen.filter((n) => n.text || Object.keys(n.autos).length || (n.cockpit && !n.ich)).map((n) => `<li><b>${esc(n.name)}</b>${[n.text, n.ich ? "" : n.cockpit].filter(Boolean).map((t) => `<span class="a-text">${esc(t)}</span>`).join("")}${Object.entries(n.autos).map(([nr, t]) => `<span class="a-text">${vNr(nr)}${esc(vFahrer(v, nr).name)}: ${esc(t)}</span>`).join("")}</li>`).join("");
    const notizen = `<form id="f-vnotiz" class="a-karte" novalidate><h2>Notizen der Stewards</h2>${zeilen ? `<ul class="a-stimmen a-v-notizen">${zeilen}</ul>` : '<p class="a-hinweis">Aus Flagline gibt es noch keine Notiz zu diesem Vorfall.</p>'}
      <label class="a-beschriftung" for="v-notiz">Deine Notiz im Cockpit</label><textarea id="v-notiz" name="notiz" maxlength="1000" placeholder="Nur intern, die anderen Stewards sehen sie mit deinem Namen">${esc((alt && alt.cockpit) || "")}</textarea><div><button type="submit" class="a-knopf zweit">Notiz speichern</button></div></form>`;
    // Nur ältere Einträge haben mehrere Fälle
    const name = (x, i) => (x.urteil ? vUrteil(v, x) : x.stimmen.eigene && x.stimmen.eigene.gegen ? `Gegen ${x.stimmen.eigene.gegen}` : `Fall ${i + 1}`);
    const faelle = v.faelle.length > 1 ? `<div class="a-leiste a-v-faelle">${v.faelle.map((x, i) => `<button type="button" class="a-filter" data-fall="${esc(x.id)}" aria-pressed="${x === f}">${esc(name(x, i))}</button>`).join("")}</div>` : "";
    return `<div class="a-report-raster"><div class="a-report-spalte">${fall}${notizen}</div><div class="a-report-spalte">${faelle}${vAbstimmung(v, f)}${vUrteilForm(v, f)}</div></div>`;
  }

  // Springt in Flagline auf diesem PC an die Stelle. Meldungen stehen direkt am Knopf, damit ein halb ausgefülltes Formular stehen bleibt.
  const RACEWARDEN = "http://127.0.0.1:8765/cockpit-sprung";
  async function imReplay(v, nummer) {
    const platz = document.getElementById("v-sprung"), sag = (t, fehler) => { platz.textContent = t; platz.classList.toggle("a-warn-text", !!fehler); };
    sag("Springt …");
    try {
      const r = await fetch(RACEWARDEN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aufzeichnung: v.aufzeichnung, session: v.session, t: v.t, nummer }) });
      if (r.ok) return sag(`iRacing zeigt die Stelle kurz vor ${v.zeit}, mit der Kamera von ${nummer} ${vFahrer(v, nummer).name}.`);
      sag((await r.json().catch(() => ({}))).fehler || "Das hat nicht geklappt. Bitte nimm die neueste Version von Flagline.", true);
    } catch (e) {
      sag("Flagline antwortet nicht. Starte Flagline auf diesem PC und öffne in iRacing das Replay dieses Rennens. Fragt der Browser nach dem Zugriff auf dein lokales Netzwerk, erlaube ihn.", true);
    }
  }

  function vorfaelleTab() {
    const v = vorfallId && vorfaelleAlle().find((x) => x.id === vorfallId);
    if (vorfallId && !v) vorfallId = null;
    return v ? vorfallDetail(v) : vorfallListe();
  }
  const vAktion = (aktionName, daten, erfolg) => { const v = vorfaelleAlle().find((x) => x.id === vorfallId); return aktion({ aktion: aktionName, rennen: v.rennen, id: v.id, ...daten }, erfolg); };

  /* ---------- Seite ---------- */
  function zeigeLogin() {
    const fehler = FEHLER[new URLSearchParams(location.search).get("fehler")];
    app.innerHTML = `<main class="a-login"><div class="a-login-karte"><img class="a-login-logo" src="img/brand/dsrs-logo.png" alt="Darkline Simracing Series" width="660" height="165"><h1><span>Rennleitung</span></h1><p>Zugang nur mit der Discord-Rolle der Rennleitung.</p>${fehler ? `<p class="a-meldung fehler" role="alert">${esc(fehler)}</p>` : ""}<a class="a-knopf" href="/api/discord-login?ziel=liga-admin">Mit Discord anmelden</a></div></main>`;
  }

  /* ---------- Hinweis auf neue Reports ---------- */
  const GESEHEN = "dsrs-reports-gesehen";
  const gesehenLesen = () => { try { return localStorage.getItem(GESEHEN) || ""; } catch (e) { return ""; } };
  const gesehenSetzen = (w) => { try { localStorage.setItem(GESEHEN, w); } catch (e) { /* ohne Speicher zählt nur die Anzeige dieser Sitzung */ } };

  function reportsAlsGesehen() {
    neuSeit = gesehenLesen();
    const neuester = d.reports.map((r) => String(r.erstellt)).sort().pop();
    if (neuester) gesehenSetzen(neuester);
  }

  function alarmHtml() {
    const offene = d.reports.filter(braucht).length;
    if (!offene || tab === "reports" || (tab === "cockpit" && !akte)) return '<div id="a-alarm" hidden></div>';
    const neu = tab === "reports" ? 0 : d.reports.filter((r) => braucht(r) && String(r.erstellt) > gesehenLesen()).length;
    const teile = [`${offene} ${offene === 1 ? "offener Report" : "offene Reports"}`, neu ? `${neu} neu` : ""].filter(Boolean).join(" · ");
    return `<div id="a-alarm" class="a-alarm${neu ? " neu" : ""}" role="status"><i aria-hidden="true"></i><span>${esc(teile)}</span><button type="button" class="a-knopf klein" data-tab="reports">Jetzt ansehen</button></div>`;
  }

  // Ändert nur Hinweis, Zähler und Fenstertitel, damit nichts in einem offenen Formular verloren geht.
  function alarmAktualisieren() {
    const offene = d.reports.filter(braucht).length;
    document.title = `${offene ? `(${offene}) ` : ""}Rennleitung · Darkline Simracing Series`;
    const platz = document.getElementById("a-alarm");
    if (platz) platz.outerHTML = alarmHtml();
    app.querySelectorAll(".a-zaehler").forEach((z) => {
      const n = z.dataset.von.split(" ").reduce((s, id) => s + (id === "reports" ? offene : vOffenZahl()), 0);
      z.textContent = n; z.hidden = !n;
      z.parentElement.classList.toggle("a-dringend", n > 0);
    });
  }

  let reportStand = null;
  let reportsGeprueft = 0;
  async function reportsPruefen() {
    if (document.hidden || !d || !d.angemeldet || beschaeftigt || Date.now() - reportsGeprueft < 60000) return;
    reportsGeprueft = Date.now();
    const a = await fetch(`${API}&nur=stand`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!a || !a.angemeldet) return;
    const geaendert = reportStand !== null && a.stand !== reportStand;
    reportStand = a.stand;
    if (!geaendert) return;
    await lade().catch(() => {});
    const offenesFormular = form || planer || reportId || vorfallId;
    if (!offenesFormular && (tab === "cockpit" || tab === "reports" || tab === "vorfaelle")) { if (tab === "reports") reportsAlsGesehen(); zeichne(); } else alarmAktualisieren();
  }

  /* ---------- Rahmen ---------- */
  // Browser-Verlauf: neuer Eintrag bei anderem Reiter und beim Öffnen einer Fahrerakte, damit „Zurück“ dorthin führt
  let verlaufStand = null;
  function verlaufMerken() {
    const z = { tab, akte: !!akte };
    const key = JSON.stringify(z);
    if (key === verlaufStand) return;
    const alt = verlaufStand ? JSON.parse(verlaufStand) : null;
    const neu = alt && (alt.tab !== z.tab || (z.akte && !alt.akte));
    history[neu ? "pushState" : "replaceState"](z, "", location.pathname + location.search + (tab === "cockpit" ? "" : "#" + tab));
    verlaufStand = key;
  }
  window.addEventListener("popstate", (e) => {
    if (!d || !d.angemeldet) return;
    const z = e.state || { tab: /^#[a-z]+$/.test(location.hash) ? location.hash.slice(1) : "cockpit", akte: false };
    // Eine geschlossene Akte lässt sich ohne neues Laden nicht zurückholen: dann gilt der Reiter
    if (!z.akte || !akte) { akte = null; akteAusCockpit = false; }
    regelnSichern();
    tab = z.tab; form = null; planer = null; reportId = null; vorfallId = null; setzeMeldung("");
    verlaufStand = JSON.stringify({ tab, akte: !!akte });
    zeichne();
  });

  function zeichne() {
    if (!d || !d.angemeldet) return zeigeLogin();
    setTimeout(verlaufMerken);
    const inhalte = { strafkonto: strafkontoTab, reglement: reglementTab, katalog: katalogTab, flaggen: flaggenTab, protokoll: protokollTab, cockpit: cockpitTab, briefing: briefingTab, serien: serienTab, rennen: rennenTab, strecken: streckenTab, partner: partnerTab, fahrer: fahrerTab, teams: teamsTab, sichtung: sichtungTab, reports: reportsTab, vorfaelle: vorfaelleTab, ergebnisse: ergebnisTab };
    if (!tabErlaubt(tab)) tab = "cockpit";
    if (tab !== "briefing" && tab !== "cockpit") briefingFrage = "";
    const steward = istSteward();
    const inhalt = steward && (tab === "reglement" || tab === "katalog" || tab === "flaggen") ? regelnLesen() : inhalte[tab]();
    const offene = d.reports.filter(braucht).length;
    // Zahlen an den Punkten, wo etwas wartet
    const zahlen = { reports: offene, vorfaelle: vOffenZahl(), fahrer: steward ? 0 : (d.nummernWuensche || []).length, briefing: steward ? 0 : briefingFehlend() };
    // Offene Reports und Vorfälle leuchten, links am Bereich und oben am Reiter
    const eilig = (ids) => ids.filter((id) => id === "reports" || id === "vorfaelle");
    const marken = (ids) => {
      const n = ids.reduce((s, id) => s + (zahlen[id] || 0), 0);
      return `${ids.some((id) => regelnOffen[id]) ? '<i class="a-ungespeichert" title="Ungespeicherte Änderungen"></i>' : ""}${n || eilig(ids).length ? `<em${eilig(ids).length ? ` class="a-zaehler" data-von="${eilig(ids).join(" ")}"` : ""}${n ? "" : " hidden"}>${n}</em>` : ""}`;
    };
    const dringend = (id) => (eilig([id]).length && zahlen[id] ? ' class="a-dringend"' : "");
    const bereiche = NAV.map(([titel, bild, seiten]) => [titel, bild, seiten.filter(([id]) => tabErlaubt(id))]).filter(([, , seiten]) => seiten.length);
    const bereich = bereiche.find(([, , seiten]) => seiten.some(([id]) => id === tab));
    const nav = bereiche.map((b) => `<button type="button" data-tab="${b[2][0][0]}"${b === bereich ? ' aria-current="true"' : ""}>${navBild(b[1])}<span>${b[0]}</span>${marken(b[2].map(([id]) => id))}</button>`).join("");
    const unternav = bereich[2].length < 2 ? "" : `<nav class="a-unternav" aria-label="Seiten in ${bereich[0]}">${bereich[2].map(([id, t]) => `<button type="button" data-tab="${id}"${dringend(id)}${tab === id ? ' aria-current="page"' : ""}>${navBild(id)}<span>${t}</span>${marken([id])}</button>`).join("")}</nav>`;
    // Handy: Kopfzeile mit aktuellem Bereich und Menüknopf, die Bereiche klappen als Liste auf. Die Zahl am Knopf zählt alles, was wartet.
    const wartet = offene + zahlen.vorfaelle + zahlen.fahrer + zahlen.briefing;
    document.body.classList.remove("a-menue-sperre");
    app.innerHTML = `<div class="a-rahmen">
      <aside class="a-seite">
        <a class="a-marke" href="/liga"><img src="img/brand/dsrs-logo.png" alt="Darkline Simracing Series" width="660" height="165"><span>${steward ? "Stewards" : "Rennleitung"}</span></a>
        <button type="button" class="a-menue-knopf" aria-expanded="false" aria-controls="a-nav"><span class="a-menue-ort">${bereich[0]}</span><span class="a-menue-wort">Menü${wartet ? `<em>${wartet}</em>` : ""}</span><i aria-hidden="true"></i></button>
        <nav class="a-nav" id="a-nav" aria-label="Bereiche">${nav}</nav>
        <div class="a-nutzer"><b>${esc(d.name)}</b><a href="/liga">Zur Liga</a><a href="/fahrerbereich">Fahrerbereich</a><button type="button" id="a-logout">Ausloggen</button></div>
      </aside>
      <main class="a-inhalt">${unternav}${alarmHtml()}${meldung ? `<p class="a-meldung${meldung.fehler ? " fehler" : ""}" role="status">${esc(meldung.text)}</p>` : ""}${inhalt}</main>
    </div>`;
    document.title = `${offene ? `(${offene}) ` : ""}Rennleitung · Darkline Simracing Series`;
    klassenKontrolle();
    serienCheck();
    rennenCheck();
    tabellenSortierbar();
  }

  /* ---------- Tabellen per Klick auf die Überschrift sortieren ---------- */
  // Gilt für alle Listen im Cockpit, nicht für Reglement, Strafenkatalog und Flaggen. Die Wahl bleibt beim Neuzeichnen erhalten.
  const sortierWahl = new Map();
  const ZAHL_ZELLE = /^([+−-])?(P)?\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*(?:s|P\.|!|·.*)?$/;
  function zellWert(td) {
    if (!td) return null;
    const wahl = td.querySelector("select");
    const k = td.cloneNode(true);
    k.querySelectorAll(".a-avatar,.a-nr,small").forEach((x) => x.remove());
    const text = (wahl ? (wahl.selectedOptions[0] || {}).textContent || "" : k.textContent).replace(/\s+/g, " ").trim().replace(/^Automatisch \((.+)\)$/, "$1");
    if (!text || text === "–" || text === "?" || text === "Keine") return null;
    const datum = /^(\d{2})\.(\d{2})\.(\d{4})(?:, (\d{2}:\d{2}))?/.exec(text);
    if (datum) return { art: "datum", text: `${datum[3]}-${datum[2]}-${datum[1]} ${datum[4] || ""}` };
    const z = ZAHL_ZELLE.exec(text);
    return z ? { art: "zahl", text, platz: !!z[2], zahl: (z[1] && z[1] !== "+" ? -1 : 1) * Number(`${z[3].replace(/\./g, "")}.${z[4] || 0}`) } : { art: "text", text };
  }
  // Die Fahrerliste hat je Gruppe (PRO, AM) einen eigenen Abschnitt mit Zwischenzeile, alle anderen Tabellen nur einen.
  const sortZeilen = (tabelle) => [...tabelle.tBodies].flatMap((k) => [...k.rows]).filter((tr) => !tr.classList.contains("a-proam"));
  function spalteLesen(tabelle, spalte) {
    const zeilen = sortZeilen(tabelle).map((tr) => ({ tr, w: zellWert(tr.cells[spalte]) }));
    const voll = zeilen.filter((z) => z.w);
    return { zeilen, art: voll.length && voll.every((z) => z.w.art === voll[0].w.art) ? voll[0].w.art : "text", platz: voll.some((z) => z.w.platz) };
  }
  function tabelleSortieren(tabelle, { spalte, richtung }) {
    const { zeilen, art } = spalteLesen(tabelle, spalte);
    const vergleich = (a, b) => (art === "zahl" ? a.zahl - b.zahl : a.text.localeCompare(b.text, "de", { numeric: true }));
    // Leere Felder stehen immer unten, egal in welche Richtung sortiert wird.
    zeilen.sort((a, b) => (a.w && b.w ? vergleich(a.w, b.w) * richtung : (a.w ? 0 : 1) - (b.w ? 0 : 1)));
    // Jede Zeile bleibt in ihrem Abschnitt: PRO und AM werden getrennt sortiert, die Zwischenzeile bleibt oben.
    zeilen.forEach((z) => z.tr.parentNode.append(z.tr));
    [...tabelle.tHead.rows[0].cells].forEach((th, i) => { if (i === spalte) th.setAttribute("aria-sort", richtung === 1 ? "ascending" : "descending"); else th.removeAttribute("aria-sort"); });
  }
  function tabellenSortierbar() {
    if (["reglement", "katalog", "flaggen"].includes(tab)) return;
    const gezaehlt = new Map();
    app.querySelectorAll(".a-scroll > table").forEach((t) => {
      if (!t.tHead || (t.tBodies.length !== 1 && !t.querySelector("tbody[data-proam]")) || sortZeilen(t).length < 2 || t.querySelector("tbody tr:not(.a-proam) [colspan]")) return;
      const koepfe = [...t.tHead.rows[0].cells];
      const name = `${tab}|${koepfe.map((th) => th.textContent).join("|")}`;
      const nr = gezaehlt.get(name) || 0;
      gezaehlt.set(name, nr + 1);
      t.dataset.sortierung = `${name}|${nr}`;
      koepfe.forEach((th, i) => { if (th.textContent.trim()) th.innerHTML = `<button type="button" class="a-sortkopf" data-sortspalte="${i}">${th.innerHTML}</button>`; });
      const wahl = sortierWahl.get(t.dataset.sortierung);
      if (wahl) tabelleSortieren(t, wahl);
    });
  }
  app.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-sortspalte]");
    if (!b) return;
    const t = b.closest("table"), spalte = Number(b.dataset.sortspalte), alt = sortierWahl.get(t.dataset.sortierung);
    // Erster Klick: Namen von A bis Z, Plätze ab P1, andere Zahlen und Daten mit dem höchsten zuerst. Nochmal klicken dreht um.
    const { art, platz } = spalteLesen(t, spalte);
    const aufsteigend = art === "text" || platz || /^(Platz|Ziel|Start|iRacing-ID)$/.test(b.textContent.trim());
    const wahl = { spalte, richtung: alt && alt.spalte === spalte ? -alt.richtung : aufsteigend ? 1 : -1 };
    sortierWahl.set(t.dataset.sortierung, wahl);
    tabelleSortieren(t, wahl);
  });

  // Öffnet ein Formular oder den Planer und bringt es in den sichtbaren Bereich.
  function zeigeFormular() {
    zeichne();
    const f = app.querySelector(".a-form");
    if (f) f.scrollIntoView({ block: "start" });
    if (f && f.id === "f-serie") rollenLaden();
  }

  const werte = (f) => Object.fromEntries(new FormData(f).entries());

  // Knöpfe im Season-Formular (Punkte-Vorlage, Fahrzeuge, Klassen) setzen Werte ohne Eingabe-Ereignis: Checkliste danach neu prüfen.
  app.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("#f-serie")) setTimeout(serienCheck, 0); });
  // Klapp-Abschnitte im Season-Formular: alle auf/zu, aus der Checkliste zum Abschnitt springen, offenen Stand merken
  app.addEventListener("click", (e) => {
    const knopf = e.target.closest && e.target.closest("#f-serie [data-teile], #f-serie [data-teil-zeigen]");
    if (!knopf) return;
    const f = knopf.closest("#f-serie");
    if (knopf.dataset.teile) { f.querySelectorAll("details[data-teil]").forEach((x) => { x.open = knopf.dataset.teile === "auf"; }); return; }
    const teil = f.querySelector(`details[data-teil="${knopf.dataset.teilZeigen}"]`);
    if (!teil || teil.closest("[hidden]")) return;
    teil.open = true;
    teil.scrollIntoView({ block: "start", behavior: "smooth" });
  });
  // Reglement und Strafenkatalog: Vorschau, Kopfzeilen, wachsende Felder, Suche, ungespeicherte Änderungen
  app.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "rg-suche") { rgSuche = t.value; return rgFiltern(); }
    if (t.id === "k-suche") { kSuche = t.value; return kFiltern(); }
    const f = t.closest && t.closest("#f-reglement, #f-katalog, #f-flaggen");
    if (!f) return;
    alsGeaendert(f.id.slice(2));
    if (f.id === "f-flaggen" && t.dataset.feld === "art") t.parentNode.querySelector(".a-flagge").className = `a-flagge ${t.value}`;
    if (t.tagName === "TEXTAREA") textHoehe(t);
    const p = t.closest("[data-rg-unter]");
    if (p) {
      if (t.tagName === "TEXTAREA") { p.querySelector("[data-rg-vorschau]").innerHTML = rgVorschau(t.value); p.querySelector('[data-rg-sum="text"]').textContent = anriss(t.value); }
      if (t.dataset.rgu) p.querySelector(`[data-rg-sum="${t.dataset.rgu}"]`).textContent = t.value;
      return;
    }
    const h = t.dataset.rg && t.closest("details[data-rg-haupt]");
    if (h) h.querySelector(`[data-rg-sum="h-${t.dataset.rg}"]`).textContent = t.value;
  });
  app.addEventListener("toggle", (e) => { if (e.target.dataset && e.target.dataset.briefingKarte) briefingAuf.set(e.target.dataset.briefingKarte, e.target.open); }, true);
  // Strafenkatalog: offene Karten merken. Was nur die Suche aufklappt, zählt nicht.
  app.addEventListener("toggle", (e) => {
    const kg = e.target.dataset && e.target.dataset.kg;
    if (kg === undefined) return;
    if (!kSuche.trim() || kg === "hilfe" || kg === "punkte") { if (e.target.open) kAuf.add(kg); else kAuf.delete(kg); }
    if (e.target.open) alleTextHoehen(e.target);
    kAlleKnopf();
  }, true);
  app.addEventListener("toggle", (e) => { if (e.target.closest && e.target.closest("#f-reglement")) alleTextHoehen(e.target); }, true);
  app.addEventListener("click", (e) => {
    const v = e.target.closest && e.target.closest("[data-verwerfen]");
    if (v) {
      if (!window.confirm("Alle ungespeicherten Änderungen verwerfen?")) return;
      if (v.dataset.verwerfen === "reglement") reglementEntwurf = null; else if (v.dataset.verwerfen === "flaggen") flaggenEntwurf = null; else katalogEntwurf = null;
      regelnOffen[v.dataset.verwerfen] = false;
      return zeichne();
    }
    const w = e.target.closest && e.target.closest("[data-rg-werkzeug]");
    if (!w) return;
    const t = w.closest(".a-rg-schreiben").querySelector("textarea");
    const v0 = t.value, a = t.selectionStart, z = t.selectionEnd;
    let neu = v0, von = a, bis = z;
    if (w.dataset.rgWerkzeug === "fett") {
      const innen = v0.slice(a, z) || "Text";
      neu = `${v0.slice(0, a)}**${innen}**${v0.slice(z)}`; von = a + 2; bis = von + innen.length;
    } else if (w.dataset.rgWerkzeug === "liste") {
      // Ganze Zeilen der Auswahl. Sind schon alle Aufzählung, wird sie wieder entfernt.
      const s = v0.lastIndexOf("\n", a - 1) + 1;
      let ende = v0.indexOf("\n", z > a && v0[z - 1] === "\n" ? z - 1 : z); if (ende < 0) ende = v0.length;
      const zeilen = v0.slice(s, ende).split("\n");
      const alle = zeilen.every((l) => l.startsWith("- "));
      const block = zeilen.map((l) => (alle ? l.slice(2) : l.startsWith("- ") ? l : `- ${l}`)).join("\n");
      neu = v0.slice(0, s) + block + v0.slice(ende); von = s; bis = s + block.length;
    } else if (w.dataset.rgWerkzeug === "tabelle") {
      const vor = v0.slice(0, a), nach = v0.slice(z);
      const davor = !vor || vor.endsWith("\n\n") ? "" : vor.endsWith("\n") ? "\n" : "\n\n";
      const danach = !nach || nach.startsWith("\n\n") ? "" : nach.startsWith("\n") ? "\n" : "\n\n";
      const tabelle = "| Spalte 1 | Spalte 2 |\n| Wert | Wert |";
      neu = vor + davor + tabelle + danach + nach; von = a + davor.length; bis = von + tabelle.length;
    } else if (w.dataset.rgWerkzeug === "absatz") {
      neu = `${v0.slice(0, a)}\n\n${v0.slice(z)}`; von = bis = a + 2;
    }
    t.value = neu;
    t.focus();
    t.setSelectionRange(von, bis);
    t.dispatchEvent(new Event("input", { bubbles: true }));
  });
  window.addEventListener("beforeunload", (e) => { if (regelnOffen.reglement || regelnOffen.katalog || regelnOffen.flaggen || briefingOffen()) { e.preventDefault(); e.returnValue = ""; } });
  app.addEventListener("toggle", (e) => {
    const x = e.target;
    if (!form || !x.matches || !x.matches("#f-serie details[data-teil]")) return;
    form.offen = [...x.closest("#f-serie").querySelectorAll("details[data-teil][open]")].map((t) => t.dataset.teil);
  }, true);
  // Handy-Menü auf- und zuklappen. Ein Punkt darin zeichnet die Seite neu, dann ist es wieder zu.
  const menueSetzen = (auf) => {
    const seite = app.querySelector(".a-seite"), knopf = app.querySelector(".a-menue-knopf");
    if (!seite || !knopf) return;
    seite.classList.toggle("menue-offen", auf);
    knopf.setAttribute("aria-expanded", String(auf));
    document.body.classList.toggle("a-menue-sperre", auf);
  };
  app.addEventListener("click", (e) => { if (e.target.closest && e.target.closest(".a-menue-knopf")) menueSetzen(!app.querySelector(".a-seite.menue-offen")); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && app.querySelector(".a-seite.menue-offen")) { menueSetzen(false); app.querySelector(".a-menue-knopf").focus(); } });
  // Rennen-Formular: Checkliste bei jeder Eingabe neu prüfen (auch wenn spätere Handler früh aussteigen)
  app.addEventListener("input", (e) => { if (e.target.closest && e.target.closest("#f-rennen")) rennenCheck(); });
  // Planer: Hinweis, wenn Startplätze und Plätze je Klasse nicht zusammenpassen
  app.addEventListener("input", (e) => { if (e.target.name === "plaetze" && e.target.closest("#f-plan") && planer) { const h = document.getElementById("p-plaetze-hinweis"); if (h) h.textContent = plaetzeAbweichung(serieVon(planer.serie), Number(e.target.value)); } });
  // Entschiedene Reports filtern, ohne neu zu zeichnen (sonst springt der Fokus aus dem Suchfeld).
  function reportFilter() {
    const q = ((document.getElementById("r-suche") || {}).value || "").trim().toLowerCase();
    const serie = (document.getElementById("r-serie") || {}).value || "";
    let treffer = 0;
    app.querySelectorAll("#a-entschieden [data-r-suche]").forEach((el) => {
      const passt = (!q || el.dataset.rSuche.includes(q)) && (!serie || el.dataset.rSerie === serie);
      el.hidden = !passt;
      if (passt && el.tagName === "TR") treffer++;
    });
    const zahl = document.getElementById("a-entschieden-zahl");
    if (zahl) zahl.textContent = treffer;
    document.getElementById("r-keine").hidden = treffer > 0;
  }
  app.addEventListener("input", (e) => { if (e.target.id === "r-suche") reportFilter(); });
  // Suche im Strafenkatalog
  const ksVon = (e) => e.target.closest && e.target.closest(".a-ks");
  app.addEventListener("focusin", (e) => { const ks = ksVon(e); if (ks && e.target.matches(".a-ks-feld")) ksAuf(ks); });
  app.addEventListener("focusout", (e) => { const ks = ksVon(e); if (ks) ksZu(ks); });
  app.addEventListener("input", (e) => { const ks = ksVon(e); if (ks && e.target.matches(".a-ks-feld")) ksZeichnen(ks, e.target.value.trim()); });
  app.addEventListener("mousedown", (e) => { const ks = ksVon(e); if (ks && e.target.closest(".a-ks-liste")) e.preventDefault(); });
  app.addEventListener("click", (e) => {
    const ks = ksVon(e), li = ks && e.target.closest("[data-ks]");
    if (li) ksWaehlen(ks, li.dataset.ks);
    else if (ks && e.target.matches(".a-ks-feld") && !ks.classList.contains("offen")) ksAuf(ks);
  });
  app.addEventListener("keydown", (e) => {
    const ks = ksVon(e);
    if (!ks || !e.target.matches(".a-ks-feld")) return;
    const offen = ks.classList.contains("offen"), alle = [...ks.querySelectorAll("[data-ks]")], i = alle.findIndex((x) => x.classList.contains("aktiv"));
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!offen) return ksAuf(ks);
      if (alle.length) ksAktiv(ks, alle[e.key === "ArrowDown" ? Math.min(i + 1, alle.length - 1) : Math.max(i - 1, 0)]);
    } else if (e.key === "Enter") { e.preventDefault(); if (offen && i >= 0) ksWaehlen(ks, alle[i].dataset.ks); }
    else if (e.key === "Escape" && offen) { e.stopPropagation(); ksZu(ks); }
  });
  app.addEventListener("input", (e) => {
    if (e.target.id === "a-br-vorlaeufig" && briefingEdit) briefingEdit.vorlaeufig = e.target.checked;
    if (e.target.id !== "a-br-text" || !briefingEdit) return;
    briefingEdit.text = e.target.value;
    e.target.form.querySelector("[data-briefing-vorschau]").innerHTML = briefingVorschau(briefingEdit.text);
  });
  // Fahrzeugwahl im Season-Formular: Liste laden, sobald der Abschnitt offen ist; Suche, Plätze und Haken
  app.addEventListener("toggle", (e) => { if (e.target.open && e.target.dataset && e.target.dataset.teil === "fahrzeuge") fzLaden(); }, true);
  app.addEventListener("input", (e) => {
    const t = e.target, fz = form && form.fz;
    if (!fz || !t.closest("#s-fz")) return;
    if (t.id === "fz-suche") { fzSuche = t.value; document.getElementById("fz-treffer").innerHTML = fzTrefferHtml(fz); return; }
    if (!t.dataset.fzFeld) return;
    fz.beruehrt = true;
    if (t.dataset.fzFeld === "auto") fz.auto = t.checked;
    if (t.dataset.fzFeld === "multi") { fz.multi = t.checked; fzZeichnen(); const n = document.querySelector('#s-fz [data-fz-feld="multi"]'); if (n) n.focus(); }
  });
  // Startplätze: Art wählen oder Zahl eintragen
  app.addEventListener("input", (e) => {
    const t = e.target, fz = form && form.fz;
    if (!fz || !t.closest("#s-plaetze")) return;
    if (t.dataset.platz === "gesamt") fz.gesamt = t.value;
    if (t.dataset.platz === "klasse") fz.plaetze[t.dataset.klasse] = t.value;
    if (t.name === "platzArt") {
      fz.platzArt = t.value;
      if (t.value === "gesamt" && !(Number(fz.gesamt) > 0)) fz.gesamt = platzSumme(fz) || 60;
      plaetzeZeichnen();
      const n = document.querySelector('#s-plaetze [name="platzArt"]:checked'); if (n) n.focus({ preventScroll: true });
      serienCheck();
    }
  });
  // Eingabetaste in Suche oder Plätzen soll nicht die ganze Season speichern
  app.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.closest("#s-fz,#s-plaetze")) { e.preventDefault(); if (e.target.id === "fz-suche") { const k = document.querySelector("#fz-treffer [data-fz]"); if (k) k.click(); } } });
  // Klick irgendwo in die Zeile eines entschiedenen Reports öffnet ihn wie der Knopf „Öffnen“
  app.addEventListener("click", (e) => { const z = e.target.closest("[data-r-oeffnen]"); if (z && !e.target.closest("button,a,input,select")) { const k = z.querySelector("[data-report],[data-vorfall]"); if (k) k.click(); } });
  app.addEventListener("change", (e) => {
    if (e.target.id === "r-serie") return reportFilter();
    if (e.target.id === "v-rennen") { vRennen = e.target.value; return zeichne(); }
    // „Kein Vergehen“ gilt für den ganzen Vorfall, dann braucht es keinen Fahrer und keine Begründung
    if (e.target.name === "art" && e.target.form && ["f-vstimme", "f-vurteil"].includes(e.target.form.id)) {
      e.target.form.querySelectorAll("[data-nicht-frei]").forEach((x) => { x.hidden = e.target.value === "kein-vergehen"; });
      e.target.form.querySelectorAll("[data-frei]").forEach((x) => { x.hidden = e.target.value !== "kein-vergehen"; });
    }
    // Stimme: Feld für Punkte oder Sekunden nur, wenn die Stimme eines braucht.
    if (e.target.name === "art" && e.target.form && ["f-stimme", "f-vstimme"].includes(e.target.form.id)) {
      const feldW = e.target.form.querySelector("[data-stimme-wert]");
      const v = e.target.value;
      const fest = strafeFest(e.target);
      feldW.hidden = fest !== undefined || (v !== "strafpunkte" && v !== "zeitstrafe");
      if (fest !== undefined) e.target.form.elements.wert.value = fest;
      feldW.querySelector("label").textContent = v === "zeitstrafe" ? "Sekunden" : "Strafpunkte";
    }
  });
  app.addEventListener("change", (e) => {
    // „Datum steht noch nicht fest“ sperrt das Datumsfeld
    if (e.target.name === "terminOffen" && e.target.form) { const d = e.target.form.elements.datum; d.disabled = e.target.checked; if (e.target.checked) d.value = ""; }
    if (e.target.closest && e.target.closest("#f-rennen")) rennenCheck();
  });

  app.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "a-logout") {
      // Auch den Fahrer-Login beenden, damit nach dem Abmelden niemand mehr angemeldet ist (geteilte Rechner)
      await Promise.all([sende({ aktion: "logout" }), fetch("api/liga?r=fahrer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aktion: "logout" }) }).catch(() => null)]);
      d = { angemeldet: false }; return zeichne();
    }
    if (b.dataset.g61Test) {
      b.disabled = true;
      b.textContent = "Teste Garage 61 …";
      const a = await sende({ aktion: "g61-sichtung-test" }, "");
      if (a && a.g61Test) { g61Test = a.g61Test; window.scrollTo(0, 0); }
      return zeichne();
    }
    if (b.dataset.knopfTest) return aktion({ aktion: "discord-knopf-test" }, "Test im Anfragen-Kanal gepostet. Probiert dort die Knöpfe aus.");
    if (b.dataset.reportTest) return aktion({ aktion: "discord-report-test" }, "Test-Report im Report-Kanal gepostet. Probiert dort „Ich übernehme“ aus.");
    if (b.dataset.discordTest) {
      const a = await aktion({ aktion: "discord-test" }, "");
      if (a && a.discord) {
        const text = { ok: "gesendet", fehlt: "nicht eingerichtet", fehler: "abgelehnt, Webhook prüfen" };
        setzeMeldung(`Discord-Test: ${a.discord.map((x) => `${x.kanal} ${text[x.stand]}`).join(" · ")}`, a.discord.some((x) => x.stand !== "ok"));
        zeichne();
      }
      return;
    }
    if (b.dataset.akte) return akteOeffnen(b);
    if (b.dataset.fahrerSeite) { fahrerSeite = b.dataset.fahrerSeite; return zeichne(); }
    // Ein Filter gilt der Fahrerliste: von den anderen Unterseiten dorthin wechseln
    if (b.dataset.fahrerFilter) { fahrerSeite = "liste"; fahrerFilter = fahrerFilter === b.dataset.fahrerFilter && b.classList.contains("a-kennzahl") ? "alle" : b.dataset.fahrerFilter; return zeichne(); }
    if (b.dataset.fahrerAnsicht) { fahrerAnsicht = b.dataset.fahrerAnsicht; alleFahrer = null; teamsDaten = null; teamEdit = null; return zeichne(); }
    if (b.dataset.teamEdit !== undefined) { teamEdit = b.dataset.teamEdit || null; return zeichne(); }
    if (b.dataset.teamLoeschen) {
      if (!window.confirm(`Team ${b.dataset.name} löschen? Alle Mitglieder verlieren das Team. Das lässt sich nicht rückgängig machen.`)) return;
      return aktion({ aktion: "team-admin-loeschen", team: b.dataset.teamLoeschen, name: b.dataset.name }, "Team gelöscht.").then((ok) => { if (ok) { teamsDaten = null; zeichne(); } });
    }
    if (b.dataset.teamLogoWeg) {
      if (!window.confirm(`Logo von ${b.dataset.name} entfernen?`)) return;
      return aktion({ aktion: "team-admin-logo-weg", team: b.dataset.teamLogoWeg, name: b.dataset.name }, "Teamlogo entfernt.").then((ok) => { if (ok) { teamsDaten = null; zeichne(); } });
    }
    if (b.dataset.teamRaus) {
      if (!window.confirm(`${b.dataset.fahrerName} aus ${b.dataset.name} entfernen?`)) return;
      return aktion({ aktion: "team-admin-entfernen", team: b.dataset.teamRaus, discordId: b.dataset.fahrer, fahrerName: b.dataset.fahrerName, name: b.dataset.name }, "Fahrer aus dem Team entfernt.").then((ok) => { if (ok) { teamsDaten = null; zeichne(); } });
    }
    // Zweiter Klick auf denselben Filter (etwa eine Kachel) zeigt wieder alle
    if (b.dataset.alleFilter) { alleFilter = alleFilter === b.dataset.alleFilter && b.classList.contains("a-kennzahl") ? "alle" : b.dataset.alleFilter; return zeichne(); }
    if (b.dataset.akteZu) { akte = null; akteAusCockpit = false; return zeichne(); }
    if (b.dataset.akteCockpit) { akte = null; akteAusCockpit = false; tab = "cockpit"; zeichne(); return window.scrollTo(0, 0); }
    if (b.dataset.akteBearbeiten) { akte.bearbeiten = b.dataset.akteBearbeiten === "auf"; akte.werte = null; akte.massnahme = null; setzeMeldung(""); return zeichne(); }
    if (b.dataset.akteMassnahme !== undefined) { akte.massnahme = akte.massnahme === b.dataset.akteMassnahme ? null : b.dataset.akteMassnahme || null; akte.bearbeiten = false; setzeMeldung(""); return zeichne(); }
    if (b.dataset.akteEntsperren) {
      if (!window.confirm(`Sperre von ${akte.name} aufheben? Der Fahrer bekommt eine Direktnachricht.`)) return;
      return akteAktion({ aktion: "fahrer-entsperren", discordId: akte.discord, name: akte.name }, "Sperre aufgehoben.");
    }
    if (b.dataset.akteStrafeWeg) {
      if (!window.confirm("Diese Strafe wirklich löschen? Die Tabelle wird neu berechnet.")) return;
      return akteAktion({ aktion: "strafe-loeschen", serie: b.dataset.serie, id: b.dataset.akteStrafeWeg }, "Strafe gelöscht, die Tabelle ist aktualisiert.");
    }
    if (b.dataset.akteLoeschen) {
      const name = akte.name;
      if (!window.confirm(`Profil von ${name} endgültig löschen?\n\nWeg sind: Fahrerprofil, Startnummer, alle Season- und Rennanmeldungen, offene Anfragen und die Teammitgliedschaft. Gefahrene Ergebnisse, Strafen, Reports und eine Sperre bleiben.\n\nDas lässt sich nicht rückgängig machen.`)) return;
      if (window.prompt(`Zur Sicherheit: Tippe den Namen ${name} ein.`, "") !== name) { setzeMeldung("Nicht gelöscht: Der Name stimmte nicht.", true); return zeichne(); }
      return akteAktion({ aktion: "fahrer-loeschen", discordId: akte.discord, name }, "Profil gelöscht.");
    }
    if (b.dataset.ergebnisImport) {
      serieId = b.dataset.ergebnisImport; tab = "ergebnisse"; form = null; vorschau = null; datei = null; zugelassen = []; setzeMeldung("");
      await lade().catch(() => setzeMeldung("Die Daten konnten nicht geladen werden.", true));
      zeichne();
      return window.scrollTo(0, 0);
    }
    if (b.dataset.rennenSchieben) {
      const eingabe = window.prompt(`„${b.dataset.titel}“ verschieben: um wie viele Tage? Negative Zahl für früher.`, "7");
      if (eingabe === null) return;
      const folgende = window.confirm("Auch alle folgenden Rennen dieser Serie um dieselbe Anzahl Tage verschieben?\n\nOK = alle folgenden, Abbrechen = nur dieses Rennen.");
      return aktion({ aktion: "rennen-verschieben", id: b.dataset.rennenSchieben, tage: Number(eingabe), folgende }, folgende ? "Rennen verschoben, die folgenden Termine sind mitgewandert." : "Rennen verschoben.");
    }
    if (b.dataset.rennenKopie) return aktion({ aktion: "rennen-duplizieren", id: b.dataset.rennenKopie }, "Rennen dupliziert, eine Woche später. Bitte Titel und Termin prüfen.");
    if (b.dataset.g61Erledigt) {
      if (!window.confirm(`Garage-61-Anfrage von ${b.dataset.name} schließen? Der Status steht dann nicht mehr auf „Wartet auf Freigabe“.`)) return;
      const ok = await aktion({ aktion: "g61-anfrage-erledigt", discordId: b.dataset.g61Erledigt, name: b.dataset.name }, "Anfrage geschlossen.");
      if (ok) { alleFahrer = null; zeichne(); }
      return;
    }
    if (b.dataset.nummernFrei) {
      if (!window.confirm(`${b.dataset.text} wieder freigeben? Fahrer können die Nummer dann wieder wählen.`)) return;
      nummernForm = nummernForm || {};
      const a = await aktion({ aktion: "nummern-freigeben", von: Number(b.dataset.nummernFrei), bis: Number(b.dataset.bis) }, `${b.dataset.text} freigegeben.`);
      if (a && a.nummernSperren) { nummernSperren = a.nummernSperren; zeichne(); }
      return;
    }
    if (b.dataset.passwortAlle) {
      const passwort = window.prompt("Session-Passwort für alle kommenden Rennen dieser Serie. Leer lassen löscht es.");
      if (passwort === null) return;
      return aktion({ aktion: "passwort-setzen", serie: b.dataset.passwortAlle, passwort }, "Passwort für alle kommenden Rennen gesetzt.");
    }
    if (b.dataset.nummerAktion) {
      const ablehnen = b.dataset.nummerAktion === "nummer-ablehnen";
      const grund = ablehnen ? window.prompt("Grund für die Ablehnung (freiwillig). Der Fahrer bekommt ihn zu sehen.", "") : "";
      if (grund === null) return;
      return aktion({ aktion: b.dataset.nummerAktion, discordId: b.dataset.discord, name: b.dataset.name, nummer: b.dataset.nummer, grund }, ablehnen ? "Antrag abgelehnt, der Fahrer wird informiert." : `Startnummer #${b.dataset.nummer} bestätigt, der Fahrer wird informiert.`);
    }
    if (b.dataset.sichtungEinrichten) { const s = serieVon(serieId); sichtungForm = { serie: s.id, werte: kopie(s), vorher: kopie(s) }; setzeMeldung(""); return zeigeFormular(); }
    if (b.dataset.sichtStreckeNeu) { const f = b.closest("form"); sichtungForm.werte = sichtungAusFormular(f); sichtungForm.werte.sichtungStrecken.push({}); return zeichne(); }
    if (b.dataset.sichtungNeu) return sichtungLaden();
    if (b.dataset.sichtungOeffnen) {
      serieId = b.dataset.sichtungOeffnen; tab = "sichtung"; sichtung = null; sichtungForm = null; setzeMeldung("");
      await lade().catch(() => setzeMeldung("Die Daten konnten nicht geladen werden.", true));
      zeichne();
      return window.scrollTo(0, 0);
    }
    if (b.dataset.sichtZurueck) {
      if (!window.confirm(`Abgabe von ${b.dataset.name} für ${b.dataset.streckeName} zurücksetzen? Der Fahrer kann danach neu abgeben, solange die Sichtung läuft.`)) return;
      if (await aktion({ aktion: "sichtung-zuruecksetzen", serie: serieId, discordId: b.dataset.discord, strecke: b.dataset.sichtZurueck, name: b.dataset.name, streckeName: b.dataset.streckeName }, "Abgabe zurückgesetzt.")) sichtungLaden();
      return;
    }
    if (b.dataset.sichtZuordnen || b.dataset.sichtLoesen) {
      const slug = b.dataset.sichtZuordnen || b.dataset.sichtLoesen;
      const wahl = b.dataset.sichtZuordnen ? b.parentElement.querySelector("select").value : "";
      if (b.dataset.sichtZuordnen && !wahl) return;
      if (await aktion({ aktion: "sichtung-zuordnen", serie: serieId, slug, discordId: wahl }, wahl ? "Zugeordnet." : "Zuordnung gelöst.")) sichtungLaden();
      return;
    }
    if (b.dataset.flaglineLaden) return flaglineHolen();
    if (b.dataset.protokollSeite) { protokollSeite = b.dataset.protokollSeite; if (protokollSeite === "fahrer") fahrerProtokoll = null; if (protokollSeite === "flagline") flaglineProtokoll = null; return zeichne(); }
    if (b.dataset.protokollFilter !== undefined) {
      fahrerProtokollArt = b.dataset.protokollFilter;
      app.querySelectorAll("[data-protokoll-filter]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      return fahrerProtokollFiltern();
    }
    if (b.dataset.tab) { regelnSichern(); tab = b.dataset.tab; protokoll = null; fahrerProtokoll = null; flaglineProtokoll = null; alleFahrer = null; teamsDaten = null; teamEdit = null; sichtung = null; sichtungForm = null; form = null; planer = null; reportId = null; vorfallId = null; akte = null; setzeMeldung(""); if (tab === "reports") reportsAlsGesehen(); zeichne(); return window.scrollTo(0, 0); }
    if (b.dataset.vorfall) { tab = "vorfaelle"; vorfallId = b.dataset.vorfall; fallId = ""; setzeMeldung(""); zeichne(); return window.scrollTo({ top: 0, behavior: "instant" }); }
    if (b.dataset.vorfallZurueck) { vorfallId = null; setzeMeldung(""); return zeichne(); }
    if (b.dataset.vSprung) return imReplay(vorfaelleAlle().find((x) => x.id === vorfallId), b.dataset.vSprung);
    if (b.dataset.vStand) { vStand = b.dataset.vStand; return zeichne(); }
    if (b.dataset.fall) { fallId = b.dataset.fall; return zeichne(); }
    if (b.dataset.vorfallWeg) {
      if (!window.confirm("Diesen Vorfall aus dem Cockpit entfernen? Abgegebene Stimmen und Notizen im Cockpit gehen verloren. In Flagline bleibt er stehen.")) return;
      await vAktion("vorfall-entfernen", { titel: (vorfaelleAlle().find((x) => x.id === vorfallId) || {}).titel }, "Vorfall aus dem Cockpit entfernt.");
      return;
    }
    if (b.dataset.report) {
      const r = d.reports.find((x) => x.id === b.dataset.report);
      tab = "reports"; reportId = r.id; setzeMeldung("");
      // Für die Strafe werden die Ergebnisse der passenden Serie gebraucht.
      if (serieId !== r.serie) { serieId = r.serie; await lade().catch(() => setzeMeldung("Die Daten konnten nicht geladen werden.", true)); }
      zeichne();
      return window.scrollTo({ top: 0, behavior: "instant" });
    }
    if (b.dataset.clipLaden) {
      const rahmen = b.closest("[data-clip-rahmen]");
      rahmen.innerHTML = `<iframe src="${esc(b.dataset.clipLaden)}" title="Clip zum Vorfall" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
      rahmen.classList.add("geladen");
      return;
    }
    if (b.dataset.reportZurueck) { reportId = null; setzeMeldung(""); return zeichne(); }
    if (b.dataset.reportStatus) return aktion({ aktion: "report-status", id: reportId, status: b.dataset.reportStatus }, "Status geändert.");
    if (b.dataset.reportUebernehmen) {
      const abgeben = b.dataset.reportUebernehmen === "abgeben";
      if (!abgeben && b.dataset.bisherName && !window.confirm(`${b.dataset.bisherName} hat diesen Report übernommen. Trotzdem selbst übernehmen?`)) return;
      return aktion({ aktion: "report-uebernehmen", id: reportId, bisher: b.dataset.bisher || "", abgeben }, abgeben ? "Report abgegeben." : "Du hast den Report übernommen.");
    }
    if (b.dataset.nurMeine !== undefined) { nurMeine = !!b.dataset.nurMeine; return zeichne(); }
    if (b.dataset.abbrechen) { form = null; planer = null; sichtungForm = null; return zeichne(); }
    if (b.dataset.serienReiter) { serienReiter = b.dataset.serienReiter; form = null; setzeMeldung(""); return zeichne(); }
    if (b.dataset.strafkonto) {
      serieId = b.dataset.strafkonto; tab = "strafkonto"; form = null; setzeMeldung("");
      await lade().catch(() => setzeMeldung("Die Daten konnten nicht geladen werden.", true));
      return zeichne();
    }
    if (b.dataset.serieNeu) { form = { art: "serie", id: null, werte: b.dataset.serieNeu === "event" ? { ...NEUE_SERIE, typ: "event", rennenGesamt: 1, gewerteteRennen: 1 } : NEUE_SERIE }; planer = null; return zeigeFormular(); }
    if (b.dataset.terminNeu) { const s = serieVon(b.dataset.terminNeu); rennenFilter = s.id; tab = "rennen"; planer = null; form = neuesRennen(s.id); return zeigeFormular(); }
    if (b.dataset.serieSchieben) {
      // Nur innerhalb der sichtbaren Liste tauschen, die Gesamtreihenfolge der übrigen Serien bleibt gleich.
      const sichtbar = d.serien.filter((s) => (serienReiter === "archiv" ? s.status === "beendet" : s.status !== "beendet" && (serienReiter === "event") === (s.typ === "event")));
      const i = sichtbar.findIndex((s) => s.id === b.dataset.serieSchieben), j = i + Number(b.dataset.richtung);
      if (i < 0 || j < 0 || j >= sichtbar.length) return;
      const ids = d.serien.map((s) => s.id), a = ids.indexOf(sichtbar[i].id), z = ids.indexOf(sichtbar[j].id);
      [ids[a], ids[z]] = [ids[z], ids[a]];
      return aktion({ aktion: "serien-reihenfolge", ids }, "Reihenfolge gespeichert.");
    }
    if (b.dataset.serieOeffnen) {
      const { id, bildVersion: bild, ...s } = serieVon(b.dataset.serieOeffnen);
      return aktion({ aktion: "serie-speichern", id, serie: { ...s, status: "anmeldung", anmeldungOffen: true }, vorher: serieVon(id) }, "Anmeldung geöffnet.");
    }
    if (b.dataset.serieBearbeiten) {
      const s = serieVon(b.dataset.serieBearbeiten);
      form = { art: "serie", id: s.id, werte: s, vorher: kopie(s) };
      planer = null;
      tab = "serien";
      serienReiter = s.status === "beendet" ? "archiv" : s.typ === "event" ? "event" : "liga";
      return zeigeFormular();
    }
    if (b.dataset.serieKopie) {
      // Neue Saison: Regeln und Klassen bleiben, Status, Bild und Discord-Rolle beginnen neu.
      const { id, bildVersion: bild, ...s } = serieVon(b.dataset.serieKopie);
      const saison = /\d+/.test(s.saison || "") ? s.saison.replace(/\d+/, (n) => Number(n) + 1) : "";
      form = { art: "serie", id: null, werte: { ...s, discordRolle: "", name: saison ? `${s.name} ${saison}` : `${s.name} Neu`, saison, status: "geplant", anmeldungOffen: true } };
      serienReiter = s.typ === "event" ? "event" : "liga";
      planer = null;
      return zeigeFormular();
    }
    if (b.dataset.planer) { planer = neuerPlaner(b.dataset.planer); tab = "rennen"; form = null; return zeigeFormular(); }
    if (b.dataset.rennenFilter) { rennenFilter = b.dataset.rennenFilter; return zeichne(); }
    if (b.dataset.setze !== undefined) { const i = b.closest(".a-zahlwahl").querySelector("input"); i.value = b.dataset.setze; i.dispatchEvent(new Event("input", { bubbles: true })); return; }
    if (b.dataset.punkteVorlage || b.dataset.punktMehr || b.dataset.punktWeg) {
      const liste = b.dataset.punktMehr || b.dataset.punktWeg || "punkte";
      const feldPunkte = app.querySelector(`#f-serie [name="${liste}"]`), jetzt = feldPunkte.value.split(/[\s,;]+/).filter(Boolean);
      const neu = b.dataset.punkteVorlage ? PUNKTE_VORLAGEN[Number(b.dataset.punkteVorlage)][1] : b.dataset.punktMehr ? [...jetzt, Math.max(0, (Number(jetzt[jetzt.length - 1]) || 0) - 1)] : jetzt.slice(0, -1);
      const art = b.dataset.punktMehr ? "[data-punkt-mehr]" : b.dataset.punktWeg ? "[data-punkt-weg]" : "";
      feldPunkte.value = neu.join(", ");
      document.getElementById(`s-${liste}`).innerHTML = punkteHtml(neu, liste);
      // Die Vorlage des Reglements stellt alle Regeln aus Kapitel 4 ein, die anderen Vorlagen nur die Punkte je Platz.
      if (b.dataset.punkteVorlage === "0") {
        const el = feldPunkte.form.elements;
        for (const k of ["punkteDanach", "bonusPole", "bonusSchnellsteRunde", "mindestRundenProzent", "mindestStarter", "punkteVerkuerztProzent"]) el[k].value = NEUE_SERIE[k];
        el.punkteGesamt.value = NEUE_SERIE.punkteGesamt.join(", ");
        document.getElementById("s-punkteGesamt").innerHTML = punkteHtml(NEUE_SERIE.punkteGesamt, "punkteGesamt");
        el.nachReglement.checked = true;
        el.strafpunkteGrenze.value = NEUE_SERIE.strafpunkteGrenze;
        el.strafpunkteGrenze.dispatchEvent(new Event("input", { bubbles: true }));
      }
      feldPunkte.form.elements.nachReglement.dispatchEvent(new Event("change", { bubbles: true }));
      const wieder = art && document.querySelector(`#s-${liste} ${art}`);
      if (wieder) wieder.focus({ preventScroll: true });
      return;
    }
    if (b.dataset.klassenVorlage) { document.getElementById("a-klassen").innerHTML = KLASSEN_VORLAGEN[Number(b.dataset.klassenVorlage)][1].map(klasseZeile).join(""); return klassenKontrolle(); }
    if (b.dataset.rgNeu || b.dataset.rgWeg || b.dataset.rguNeu || b.dataset.rguWeg) {
      const stand = reglementAktuell().stand;
      reglementEntwurf = { ...reglementAusFormular(b.form), stand };
      const liste = reglementEntwurf.abschnitte;
      if (b.dataset.rgNeu) liste.push({ nr: String(Math.max(0, ...liste.map((h) => Number(h.nr) || 0)) + 1), titel: "Neuer Abschnitt", offen: true, unter: [] });
      if (b.dataset.rgWeg) { if (!window.confirm("Diesen Abschnitt mit allen Punkten löschen?")) return; liste.splice(Number(b.dataset.rgWeg), 1); }
      if (b.dataset.rguNeu) { const h = liste[Number(b.dataset.rguNeu)]; h.unter.push({ nr: `${h.nr}.${h.unter.length + 1}`, titel: "Neuer Punkt", text: "" }); }
      if (b.dataset.rguWeg) { const [i, j] = b.dataset.rguWeg.split(":").map(Number); if (!window.confirm("Diesen Punkt löschen?")) return; liste[i].unter.splice(j, 1); }
      if (b.dataset.rguNeu) { const h = liste[Number(b.dataset.rguNeu)]; h.offen = true; h.unter[h.unter.length - 1].offen = true; }
      regelnOffen.reglement = true;
      return zeichne();
    }
    if (b.dataset.fNeu || b.dataset.fWeg || b.dataset.fHoch || b.dataset.fRunter) {
      // Eingaben zuerst übernehmen, sonst gingen sie beim Neuzeichnen verloren.
      flaggenEntwurf = flaggenAusFormular(b.form);
      const liste = flaggenEntwurf.flaggen;
      if (b.dataset.fNeu) liste.push({ art: "gelb", titel: "", text: "" });
      if (b.dataset.fWeg) { const i = Number(b.dataset.fWeg); if ((liste[i].titel || liste[i].text) && !window.confirm(`Die Flagge „${liste[i].titel || "ohne Namen"}“ löschen?`)) return; liste.splice(i, 1); }
      const tausch = (i, j) => { [liste[i], liste[j]] = [liste[j], liste[i]]; };
      if (b.dataset.fHoch) tausch(Number(b.dataset.fHoch), Number(b.dataset.fHoch) - 1);
      if (b.dataset.fRunter) tausch(Number(b.dataset.fRunter), Number(b.dataset.fRunter) + 1);
      regelnOffen.flaggen = true;
      return zeichne();
    }
    if (b.dataset.kAlle) { const auf = kZu().length > 0; document.querySelectorAll("#k-gruppen .a-kg").forEach((g) => { g.open = auf; }); return; }
    if (b.dataset.kgWeg || b.dataset.kRuecken) {
      // Der Papierkorb steht in der Kopfzeile, ohne das klappte die Gruppe beim Klick auf oder zu
      e.preventDefault();
      const k = { ...katalogAusFormular(document.getElementById("f-katalog")), stand: d.katalog.stand };
      const neu = b.dataset.kgWeg ? katalogGruppeLoeschen(k, b.dataset.kgWeg) : (kAufLeeren(), window.LigaReglementFormat.katalogNachruecken(k));
      if (!neu) return;
      katalogEntwurf = neu;
      regelnOffen.katalog = true;
      return zeichne();
    }
    if (b.dataset.kNeu || b.dataset.kStufe || b.dataset.kWeg || b.dataset.pNeu || b.dataset.pWeg) {
      // Eingaben zuerst übernehmen, sonst gingen sie beim Neuzeichnen verloren.
      katalogEntwurf = { ...katalogAusFormular(b.form), stand: d.katalog.stand };
      const liste = katalogEntwurf.eintraege;
      if (b.dataset.kNeu) { const nr = naechstesVergehen(liste); liste.push({ ...KATALOG_LEER, id: neueKennung(), nr, vergehen: "Neues Vergehen" }); kAuf.add(kGruppe(nr)); }
      // Die neue Zeile passt noch zu keiner Suche, ohne Leeren bliebe sie unsichtbar
      if (b.dataset.kNeu || b.dataset.kStufe) { kSuche = ""; if (b.dataset.kStufe) kAuf.add(kGruppe(liste[Number(b.dataset.kStufe)].nr)); }
      if (b.dataset.kStufe) { const i = Number(b.dataset.kStufe); liste.splice(i + 1, 0, { ...KATALOG_LEER, id: neueKennung(), nr: naechsteStufe(liste[i].nr) }); }
      if (b.dataset.kWeg) {
        const i = Number(b.dataset.kWeg), x = liste[i];
        // Letzter Eintrag seiner Gruppe: dann fällt die ganze Gruppe weg
        if (liste.filter((y) => kGruppe(y.nr) === kGruppe(x.nr)).length === 1) {
          const neu = katalogGruppeLoeschen(katalogEntwurf, kGruppe(x.nr));
          if (neu) { katalogEntwurf = neu; regelnOffen.katalog = true; }
          return neu ? zeichne() : undefined;
        }
        if ((x.vergehen || x.erklaerung) && !window.confirm(`Zeile ${x.nr || ""} löschen?`)) return;
        liste.splice(i, 1);
      }
      regelnOffen.katalog = true;
      if (b.dataset.pNeu) katalogEntwurf.strafpunkte.push({ strafe: "", punkte: 0 });
      if (b.dataset.pWeg) katalogEntwurf.strafpunkte.splice(Number(b.dataset.pWeg), 1);
      return zeichne();
    }
    if (b.dataset.karteErzeugen) return karteErzeugen(b.dataset.karteErzeugen);
    if (b.dataset.streckenFilter) {
      streckenFilter = b.dataset.streckenFilter;
      streckenAlle = false;
      app.querySelectorAll("[data-strecken-filter]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.streckenFilter === streckenFilter)));
      return streckenListeNeu();
    }
    if (b.dataset.streckenAlle) { streckenAlle = true; return streckenListeNeu(); }
    if (b.dataset.streckenImport) {
      setzeMeldung("Streckenliste wird aus Garage 61 geladen …");
      zeichne();
      const a = await sende({ aktion: "strecken-import" });
      if (a) setzeMeldung(`${a.gelesen} Strecken aus Garage 61 gelesen, davon ${a.neu} neu in der Bibliothek.`);
      await lade().catch(() => {});
      return zeichne();
    }
    if (b.dataset.partnerNeu) { form = { art: "partner", id: null, werte: { name: "", link: "", text: "", rolle: "partner", startseite: true, aktiv: true } }; return zeigeFormular(); }
    if (b.dataset.partnerBearbeiten) { const p = (d.partner || []).find((x) => x.id === b.dataset.partnerBearbeiten); form = { art: "partner", id: p.id, werte: p, vorher: kopie(p) }; return zeigeFormular(); }
    if (b.dataset.partnerLoeschen && window.confirm("Diesen Partner wirklich löschen? Er verschwindet überall von der Liga-Seite.")) return aktion({ aktion: "partner-loeschen", id: form.id }, "Partner gelöscht.");
    if (b.dataset.partnerHoch || b.dataset.partnerRunter) return aktion({ aktion: "partner-verschieben", id: b.dataset.partnerHoch || b.dataset.partnerRunter, richtung: b.dataset.partnerHoch ? "hoch" : "runter" }, "Reihenfolge gespeichert.");
    if (b.dataset.streckeNeu) { form = { art: "strecke", id: null, werte: { name: "", variante: "", land: "", laengeKm: "", kurven: "", notiz: "" } }; return zeigeFormular(); }
    if (b.dataset.streckeBearbeiten) { const st = d.strecken.find((s) => s.id === b.dataset.streckeBearbeiten); form = { art: "strecke", id: b.dataset.streckeBearbeiten, werte: st, vorher: kopie(st) }; return zeigeFormular(); }
    if (b.dataset.streckeLoeschen && window.confirm("Diese Strecke wirklich löschen? Geplante Rennen behalten den Namen, die Karte entfällt.")) return aktion({ aktion: "strecke-loeschen", id: form.id }, "Strecke gelöscht.");
    if (b.dataset.rennenNeu) {
      form = neuesRennen(rennenFilter === "alle" ? "" : rennenFilter);
      planer = null;
      return zeigeFormular();
    }
    if (b.dataset.briefingTest) return briefingSenden("test", b.dataset.briefingTest);
    // Erst die Rückfrage in der Karte, dann noch die Sicherheitsfrage des Browsers
    if (b.dataset.briefingErinnern) {
      briefingFrage = b.dataset.briefingErinnern; briefingAntwort = null; zeichne();
      const nein = document.querySelector("[data-briefing-doch-nicht]");
      if (nein) nein.focus({ preventScroll: true });
      return;
    }
    if ("briefingDochNicht" in b.dataset) { briefingFrage = ""; return zeichne(); }
    if (b.dataset.briefingJa) {
      const x = (d.briefings || []).find((y) => y.rennen === b.dataset.briefingJa);
      if (!x || !window.confirm(`${x.offen.length} Fahrer ohne Bestätigung jetzt per Direktnachricht erinnern?\n\n${x.titel} · ${x.serieName}`)) return;
      return briefingSenden("erinnern", x.rennen);
    }
    if (b.dataset.briefingBearbeiten) {
      const re = d.rennen.find((r) => r.id === b.dataset.briefingBearbeiten);
      if (!re) return;
      if (briefingOffen() && briefingEdit.id !== re.id && !window.confirm("Ein anderes Briefing hat ungespeicherte Änderungen. Verwerfen?")) return;
      if (!briefingEdit || briefingEdit.id !== re.id) briefingEdit = { id: re.id, text: re.briefing || "", vorher: re.briefing || "", vorlaeufig: !!re.briefingVorlaeufig, warVorlaeufig: !!re.briefingVorlaeufig };
      briefingAntwort = null; briefingFrage = ""; briefingAuf.set(re.id, true); zeichne();
      const f = document.getElementById("a-br-text");
      if (f) { f.focus({ preventScroll: true }); f.scrollIntoView({ block: "center" }); }
      return;
    }
    if (b.dataset.briefingVorlaeufig) return briefingUmschalten(b.dataset.briefingVorlaeufig, true);
    if (b.dataset.briefingEndgueltig) return briefingUmschalten(b.dataset.briefingEndgueltig, false);
    if ("briefingZu" in b.dataset) {
      if (briefingOffen() && !window.confirm("Änderungen am Briefing verwerfen?")) return;
      briefingEdit = null; briefingAntwort = null; return zeichne();
    }
    if (b.dataset.rennenBearbeiten) { const re = d.rennen.find((r) => r.id === b.dataset.rennenBearbeiten); form = { art: "rennen", id: b.dataset.rennenBearbeiten, werte: re, vorher: kopie(re) }; planer = null; tab = "rennen"; return zeigeFormular(); }
    if (b.dataset.rennenWeg && window.confirm(`„${b.dataset.titel}“ wirklich löschen? Anmeldungen zu diesem Rennen werden mit gelöscht, eingelesene Ergebnisse bleiben erhalten.`)) return aktion({ aktion: "rennen-loeschen", id: b.dataset.rennenWeg }, "Rennen gelöscht.");
    if (b.dataset.klasseNeu) { document.getElementById("a-klassen").insertAdjacentHTML("beforeend", klasseZeile({ name: "", min: "", max: "" })); return klassenKontrolle(); }
    if (b.dataset.klasseWeg) { b.closest(".a-klasse").remove(); return klassenKontrolle(); }
    if (b.dataset.bildWeg && window.confirm("Dieses Bild wirklich entfernen?")) return bildEntfernen(b.dataset.bildWeg);
    if (b.dataset.serieLoeschen) {
      const s = serieVon(form.id);
      if (s.status !== "beendet") {
        if (window.confirm("Diese Serie wirklich löschen?")) return aktion({ aktion: "serie-loeschen", id: form.id }, "Serie gelöscht.");
        return;
      }
      const eingabe = window.prompt(`„${s.name}“ endgültig löschen, mit allen Rennen, Meldungen, Ergebnissen, Strafen und Reports? Das lässt sich nicht rückgängig machen.\n\nZum Bestätigen den Namen der Serie eintippen:`);
      if (eingabe !== null) return aktion({ aktion: "serie-loeschen", id: form.id, bestaetigung: eingabe.trim() }, "Serie gelöscht.");
      return;
    }
    if (b.dataset.rennenLoeschen && window.confirm("Dieses Rennen wirklich löschen? Anmeldungen zu diesem Rennen werden mit gelöscht, eingelesene Ergebnisse bleiben erhalten.")) return aktion({ aktion: "rennen-loeschen", id: form.id }, "Rennen gelöscht.");
    if (b.dataset.ausSerie && window.confirm(`${b.dataset.name} aus der Serie und ihren Rennen entfernen?`)) return aktion({ aktion: "fahrer-aus-serie", serie: serieId, discordId: b.dataset.ausSerie }, "Fahrer entfernt.");
    if (b.dataset.ausRennen && window.confirm(`${b.dataset.name} aus diesem Rennen nehmen?`)) return aktion({ aktion: "fahrer-aus-rennen", rennen: b.dataset.ausRennen, discordId: b.dataset.fahrer }, "Fahrer aus dem Rennen genommen.");
    if (b.dataset.verwerfen) { vorschau = null; datei = null; zugelassen = []; return zeichne(); }
    if (b.dataset.vorschauSeason) {
      serieId = b.dataset.vorschauSeason; zugelassen = []; ergebnisOffen = null; setzeMeldung("");
      await lade().catch(() => {});
      return vorschauRechnen();
    }
    if (b.dataset.veroeffentlichen) {
      if (b.dataset.trotzdem && !window.confirm("Die Datei passt wahrscheinlich nicht zu dieser Season. Das Ergebnis wird öffentlich und kann auch im Discord gepostet werden. Trotzdem veröffentlichen?")) return;
      const a = await aktion({ aktion: "ergebnis-veroeffentlichen", serie: serieId, datei, zugelassen }, "Ergebnis veröffentlicht, die Tabelle ist aktualisiert.");
      if (!a) return;
      vorschau = null; datei = null; zugelassen = [];
      if (a.berichtOffen) {
        const gepostet = await rennberichtPosten(serieId, a.ergebnisId);
        setzeMeldung(gepostet ? "Ergebnis veröffentlicht, Rennbericht im Discord gepostet." : `Ergebnis veröffentlicht. Der Rennbericht konnte nicht gepostet werden: ${(meldung && meldung.text) || "Discord hat nicht geantwortet."}`, !gepostet);
      }
      return zeichne();
    }
    if (b.dataset.berichtPosten) {
      if (!window.confirm("Rennbericht in den Discord-Kanal der Liga posten?")) return;
      const gepostet = await rennberichtPosten(serieId, b.dataset.berichtPosten);
      if (gepostet) setzeMeldung("Rennbericht im Discord gepostet.");
      return zeichne();
    }
    if (b.dataset.ergebnisDistanz) {
      const distanz = b.dataset.wert;
      if (!window.confirm({ halb: "Dieses Rennen als verkürzt werten? Es gibt dann nur noch anteilige Platzpunkte, die Tabelle wird neu berechnet.", keine: "Für dieses Rennen keine Punkte vergeben? Die Tabelle wird neu berechnet.", voll: "Wieder volle Punkte für dieses Rennen vergeben?" }[distanz])) return;
      return aktion({ aktion: "ergebnis-distanz", serie: serieId, id: b.dataset.ergebnisDistanz, distanz }, "Renndistanz geändert, die Tabelle ist aktualisiert.");
    }
    if (b.dataset.fz) return fzKlick(b);
    if (b.dataset.anfrageEntscheid) {
      const ja = b.dataset.anfrageEntscheid === "ja";
      if (ja && !window.confirm(`${b.dataset.name || "Diesen Fahrer"} für die Season freigeben? Er ist danach angemeldet und bekommt eine Direktnachricht.`)) return;
      const grund = ja ? "" : window.prompt("Grund für die Ablehnung (freiwillig). Der Fahrer bekommt ihn per Direktnachricht.", "");
      if (grund === null) return;
      return aktion({ aktion: "anfrage-entscheiden", serie: b.dataset.serie, discordId: b.dataset.discord, name: b.dataset.name, ja, grund }, ja ? "Freigegeben, der Fahrer ist angemeldet und wird informiert." : "Abgelehnt, der Fahrer wird informiert.");
    }
    if (b.dataset.cockpitFilter) { cockpitFilter = b.dataset.cockpitFilter; return zeichne(); }
    if (b.dataset.gastEntscheid) {
      const ja = b.dataset.gastEntscheid === "ja";
      if (ja && !window.confirm(`${b.dataset.name || "Diesen Fahrer"} als Gast für dieses Rennen freigeben? Er ist danach gemeldet (ohne Punkte) und bekommt eine Direktnachricht.`)) return;
      const grund = ja ? "" : window.prompt("Grund für die Ablehnung (freiwillig). Der Fahrer bekommt ihn per Direktnachricht.", "");
      if (grund === null) return;
      return aktion({ aktion: "gast-entscheiden", rennen: b.dataset.rennen, discordId: b.dataset.discord, name: b.dataset.name, ja, grund }, ja ? "Freigegeben, der Gast ist gemeldet und wird informiert. Denkt an die iRacing-Liga." : "Abgelehnt, der Fahrer wird informiert.");
    }
    if (b.dataset.gastLiga) {
      return aktion({ aktion: "gast-liga", rennen: b.dataset.rennen, discordId: b.dataset.discord, name: b.dataset.name, schritt: b.dataset.gastLiga }, b.dataset.gastLiga === "entfernt" ? "Abgehakt: aus der iRacing-Liga entfernt." : "Abgehakt: in die iRacing-Liga aufgenommen.");
    }
    if (b.dataset.kopieren) {
      try { await navigator.clipboard.writeText(b.dataset.kopieren); setzeMeldung("iRacing-ID kopiert."); zeichne(); } catch (err) { window.prompt("iRacing-ID zum Kopieren:", b.dataset.kopieren); }
      return;
    }
    if (b.dataset.communityErgebnisWeg) {
      if (!window.confirm(`Ergebnis von „${b.dataset.titel}“ entfernen? Strafen aus Urteilen werden dabei mit entfernt. Der Veranstalter kann danach ein neues hochladen.`)) return;
      return aktion({ aktion: "community-ergebnis-loeschen", id: b.dataset.communityErgebnisWeg, titel: b.dataset.titel }, "Ergebnis entfernt.");
    }
    if (b.dataset.communityAenderung) {
      const ja = b.dataset.communityAenderung === "ja";
      if (ja && !window.confirm(`Änderung an „${b.dataset.titel}“ übernehmen? ${b.dataset.name} und alle Gemeldeten bekommen eine Direktnachricht.`)) return;
      const grund = ja ? "" : window.prompt("Grund für die Ablehnung (freiwillig). Der Veranstalter bekommt ihn per Direktnachricht.", "");
      if (grund === null) return;
      return aktion({ aktion: "community-aenderung-entscheiden", id: b.dataset.id, titel: b.dataset.titel, ja, grund }, ja ? "Änderung übernommen, alle Gemeldeten werden informiert." : "Änderung abgelehnt, der Veranstalter wird informiert.");
    }
    if (b.dataset.communityAbsagen) {
      const n = Number(b.dataset.gemeldet) || 0;
      if (!window.confirm(`„${b.dataset.titel}“ wirklich absagen?\n\n${b.dataset.name}${n ? ` und ${n} gemeldete ${n === 1 ? "Fahrer" : "Fahrer"}` : ""} bekommen eine Direktnachricht. Das lässt sich nicht rückgängig machen.`)) return;
      const grund = window.prompt("Grund für die Absage (freiwillig, steht in der Nachricht):", "");
      if (grund === null) return;
      return aktion({ aktion: "community-absagen", id: b.dataset.communityAbsagen, titel: b.dataset.titel, grund }, "Rennen abgesagt, alle werden informiert.");
    }
    if (b.dataset.communityBannerWeg) {
      if (!window.confirm(`Banner von „${b.dataset.titel}“ entfernen? ${b.dataset.name} bekommt eine Direktnachricht und kann einen anderen hochladen.`)) return;
      return aktion({ aktion: "community-banner-weg", id: b.dataset.communityBannerWeg, titel: b.dataset.titel }, "Banner entfernt, der Fahrer wird informiert.");
    }
    if (b.dataset.communityOeffnen !== undefined) { communityOffen = b.dataset.communityOeffnen || null; return zeichne(); }
    if (b.dataset.communityEntscheid) {
      const ja = b.dataset.communityEntscheid === "ja";
      const zeile = b.closest("[data-community]");
      const wahl = zeile.querySelector("[data-community-stewarding]") || { value: "", focus() {} };
      const sponsored = !!(zeile.querySelector("[data-community-sponsored]") || {}).checked;
      if (ja && !wahl.value) { wahl.focus(); return window.alert("Bitte wähle zuerst aus, wer das Stewarding übernimmt."); }
      if (ja && !window.confirm(`„${b.dataset.titel}“ freigeben? ${wahl.value === "darkline" ? "Darkline übernimmt das Stewarding." : "Gefahren wird auf eigene Verantwortung."}${sponsored ? " Das Rennen wird als Darkline Sponsored markiert." : ""} ${b.dataset.name} bekommt eine Direktnachricht.`)) return;
      const grund = ja ? "" : window.prompt("Grund für die Ablehnung (freiwillig). Der Fahrer bekommt ihn per Direktnachricht.", "");
      if (grund === null) return;
      return aktion({ aktion: "community-entscheiden", id: b.dataset.id, titel: b.dataset.titel, ja, stewarding: wahl.value, sponsored, grund }, ja ? "Freigegeben, der Fahrer wird informiert." : "Abgelehnt, der Fahrer wird informiert.");
    }
    if (b.dataset.fahrzeugEntscheid) {
      const ja = b.dataset.fahrzeugEntscheid === "ja";
      const grund = ja ? "" : window.prompt("Grund für die Ablehnung (freiwillig). Der Fahrer bekommt ihn zu sehen.", "");
      if (grund === null) return;
      return aktion({ aktion: "fahrzeug-entscheiden", serie: b.dataset.serie, discordId: b.dataset.discord, ja, grund }, ja ? "Wechsel bestätigt, der Fahrer wird informiert." : "Wechsel abgelehnt, der Fahrer wird informiert.");
    }
    if (b.dataset.fahrzeugGenehmigen) {
      if (!window.confirm(`${b.dataset.name} fährt ab jetzt offiziell den ${b.dataset.modell}. Das Ergebnis zählt. Fortfahren?`)) return;
      return aktion({ aktion: "fahrzeug-setzen", serie: b.dataset.serie, discordId: b.dataset.discord, modell: b.dataset.modell }, "Fahrzeug übernommen. Markiere die Prüfung als erledigt, wenn sonst nichts offen ist.");
    }
    if (b.dataset.fahrzeugStreichen) {
      if (!window.confirm(`Das Ergebnis von ${b.dataset.name} in diesem Rennen streichen? Es wird wie eine Disqualifikation gewertet und lässt sich unter „Ergebnisse“ bei den Strafen wieder löschen.`)) return;
      return aktion({ aktion: "fahrzeug-streichen", serie: b.dataset.serie, rennen: b.dataset.rennen, cust: b.dataset.cust }, "Ergebnis gestrichen, die Tabelle ist aktualisiert.");
    }
    if (b.dataset.sichtungUebernehmen) {
      if (!window.confirm("Alle Fahrer, die jede Strecke abgegeben haben, bekommen die vorgeschlagene Klasse. Von Hand gesetzte Klassen dieser Fahrer werden überschrieben. Fortfahren?")) return;
      if (await aktion({ aktion: "sichtung-uebernehmen", serie: serieId }, "Klassen aus der Sichtung übernommen, die Tabelle ist aktualisiert.") && tab === "sichtung") sichtungLaden();
      return;
    }
    if (b.dataset.ergebnisEndgueltig) {
      if (!window.confirm("Ergebnis jetzt endgültig freigeben? Sonst geschieht das automatisch 72 Stunden nach Rennende.")) return;
      return aktion({ aktion: "ergebnis-endgueltig", serie: serieId, id: b.dataset.ergebnisEndgueltig }, "Ergebnis ist endgültig.");
    }
    if (b.dataset.pruefungErledigt) return aktion({ aktion: "pruefung-erledigt", serie: b.dataset.serie, id: b.dataset.pruefungErledigt }, "Als erledigt markiert.");
    if (b.dataset.ergebnisAnsehen) { ergebnisOffen = ergebnisOffen === b.dataset.ergebnisAnsehen ? null : b.dataset.ergebnisAnsehen; return zeichne(); }
    if (b.dataset.dateiWaehlen) { const ab = document.getElementById("a-ablage"); ab.scrollIntoView({ behavior: "instant", block: "center" }); return document.getElementById("a-datei").click(); }
    if (b.dataset.ergebnisLoeschen && window.confirm(`Ergebnis „${b.dataset.titel || ""}“ wirklich löschen? Punkte und Strafen dieses Rennens fallen aus der Tabelle, sie wird neu berechnet. Das lässt sich nur durch erneutes Einlesen der Datei rückgängig machen.`)) return aktion({ aktion: "ergebnis-loeschen", serie: serieId, id: b.dataset.ergebnisLoeschen }, "Ergebnis gelöscht.");
    if (b.dataset.strafeLoeschen && window.confirm("Diese Strafe wirklich löschen?")) return aktion({ aktion: "strafe-loeschen", serie: serieId, id: b.dataset.strafeLoeschen }, "Strafe gelöscht.");
  });

  app.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.dataset.briefingForm) return briefingSpeichern(f.dataset.briefingForm);
    if (f.hasAttribute("data-gast-link-form")) return aktion({ aktion: "gast-liga-link", link: f.elements.link.value }, f.elements.link.value.trim() ? "Link zur iRacing-Liga gespeichert." : "Link zur iRacing-Liga entfernt.");
    if (f.hasAttribute("data-nummern-form")) {
      nummernForm = { nummern: f.elements.nummern.value.trim(), grund: f.elements.grund.value.trim() };
      const a = await aktion({ aktion: "nummern-sperren", ...nummernForm }, "Startnummern gesperrt.");
      if (a && a.nummernSperren) { nummernSperren = a.nummernSperren; nummernForm = {}; zeichne(); }
      return;
    }
    const w = werte(f);
    if (f.id === "a-team-form") {
      if (await aktion({ aktion: "team-admin-bearbeiten", team: f.dataset.team, ...w }, "Team gespeichert.")) { teamEdit = null; teamsDaten = null; zeichne(); }
      return;
    }
    if (["f-strafe", "f-akte-strafe"].includes(f.id) && !w.art) { f.elements.art.required = true; f.elements.art.reportValidity(); return; }
    // Stewards können eine Strafe nicht selbst löschen, deshalb fragt die Seite vorher nach.
    if (f.id === "f-strafe" && istSteward() && !window.confirm(`${f.elements.art.selectedOptions[0].textContent}${w.art === "zeit" ? ` ${w.wert} s` : w.art === "punkte" ? ` (${w.wert})` : ""} für ${(f.elements.cust.selectedOptions[0] || {}).textContent} eintragen? Löschen kann das nur ein Liga-Admin.`)) return;
    if (f.dataset.sperreVerbuesst) {
      if (!window.confirm("Rennsperre als verbüßt eintragen? Die Punkte, die zu der Sperre geführt haben, verfallen dann. Das Rennen zählt nicht als Streichergebnis.")) return;
      strafKonto.offen = f.dataset.sperreVerbuesst;
      return aktion({ aktion: "strafe-hinzufuegen", serie: serieId, rennen: w.rennen, cust: f.dataset.sperreVerbuesst, art: "sperre", grund: "Rennsperre nach Strafpunkten", name: ((d.details.strafkonten || []).find((k) => k.cust === f.dataset.sperreVerbuesst) || {}).name }, "Rennsperre eingetragen, das Konto ist aktualisiert.");
    }
    if (f.id === "f-akte-strafe") {
      const [serie, rennen] = String(w.rennen || "").split("|");
      const r = (akte.daten.rennen || []).find((x) => x.serie === serie && x.id === rennen);
      if (w.art === "dsq" && !window.confirm(`${akte.name} in diesem Rennen disqualifizieren? Das Ergebnis wird gestrichen.`)) return;
      return akteAktion({ aktion: "strafe-hinzufuegen", serie, rennen, cust: akte.daten.profil ? akte.daten.profil.custId : akte.cust, art: w.art, punkte: w.art === "punkte" ? Number(w.menge) : undefined, sekunden: w.art === "zeit" ? Number(w.menge) : undefined, grund: w.grund, name: akte.name, strecke: r ? r.strecke : "" }, w.art === "verwarnung" ? "Verwarnung eingetragen." : "Strafe eingetragen, die Tabelle ist aktualisiert.");
    }
    if (f.id === "f-akte-season") {
      const x = (akte.daten.seasons || []).find((y) => y.id === w.serie);
      if (!x || !window.confirm(`${akte.name} aus ${x.name} und allen Rennen dieser Season entfernen?`)) return;
      return akteAktion({ aktion: "fahrer-aus-serie", serie: x.id, discordId: akte.discord }, "Aus der Season entfernt.");
    }
    if (f.id === "f-akte-sperre") {
      if (!window.confirm(`${akte.name} ${w.bis ? `bis einschließlich ${datumDe(w.bis)}` : "bis auf Weiteres"} sperren? Der Fahrer bekommt eine Direktnachricht.`)) return;
      return akteAktion({ aktion: "fahrer-sperren", discordId: akte.discord, name: akte.name, grund: w.grund, bis: w.bis }, "Fahrer gesperrt.");
    }
    if (f.id === "f-akte-profil") {
      const { bildEntfernen, ...profil } = w;
      akte.werte = profil; // Bei einem Fehler bleibt alles Eingetippte stehen.
      const stand = akte;
      const a = await aktion({ aktion: "profil-bearbeiten", discordId: stand.discord, profil, bildEntfernen: !!bildEntfernen }, "Profil gespeichert.");
      if (a) { const hinweis = meldung; await akteLaden(profil.iracingName, a.custId, stand.discord); meldung = hinweis; zeichne(); }
      return;
    }
    if (f.id === "f-notiz") {
      notizEntwurf = { id: reportId, text: w.notizen };
      return aktion({ aktion: "report-notiz", id: reportId, notizen: w.notizen, notizenVorher: ((d.reports || []).find((r) => r.id === reportId) || {}).notizen || "" }, "Notizen gespeichert.");
    }
    if (f.id === "f-reglement") {
      const reglement = reglementAusFormular(f);
      reglementEntwurf = { ...reglement, stand: reglementAktuell().stand };
      const a = await aktion({ aktion: "reglement-speichern", reglement }, "Reglement gespeichert.");
      if (a) { reglementEntwurf = null; regelnOffen.reglement = false; zeichne(); }
      return;
    }
    if (f.id === "f-flaggen") {
      const flaggen = flaggenAusFormular(f);
      flaggenEntwurf = flaggen;
      const a = await aktion({ aktion: "flaggen-speichern", flaggen }, "Anlage C gespeichert.");
      if (a) { flaggenEntwurf = null; regelnOffen.flaggen = false; zeichne(); }
      return;
    }
    if (f.id === "f-katalog") {
      const katalog = katalogAusFormular(f);
      katalogEntwurf = { ...katalog, stand: d.katalog.stand };
      const a = await aktion({ aktion: "katalog-speichern", katalog }, "Strafenkatalog gespeichert.");
      if (a) { katalogEntwurf = null; regelnOffen.katalog = false; zeichne(); }
      return;
    }
    if (["f-stimme", "f-urteil", "f-vstimme", "f-vurteil"].includes(f.id) && !w.art) {
      const h = f.querySelector("[data-art-fehler]");
      if (h) h.hidden = false;
      f.elements.art.focus();
      return;
    }
    if ((f.id === "f-vstimme" || f.id === "f-vurteil") && w.art !== "kein-vergehen" && !w.gegen) {
      f.querySelector("[data-gegen-fehler]").hidden = false;
      f.elements.gegen.focus();
      return;
    }
    if (f.id === "f-vnotiz") return vAktion("vorfall-notiz", { notiz: w.notiz }, "Notiz gespeichert.");
    if (f.id === "f-vstimme" || f.id === "f-vurteil") {
      const v = vorfaelleAlle().find((x) => x.id === vorfallId), fall = vFall(v), wert = Number(w.wert) || undefined;
      fallId = fall.id;
      if (f.id === "f-vstimme") return vAktion("vorfall-stimme", { fall: fall.id, stimme: { art: w.art, gegen: w.gegen, vergehen: w.vergehen, notiz: w.notiz, punkte: w.art === "strafpunkte" ? wert : undefined, sekunden: w.art === "zeitstrafe" ? wert : undefined } }, "Stimme gespeichert.");
      if (!fall.stimmen.mehrheit && !window.confirm("Es gibt noch keine Mehrheit der Stewards. Trotzdem entscheiden?")) return;
      const a = await vAktion("vorfall-urteil", { fall: fall.id, urteil: w }, w.art === "kein-vergehen" ? "Urteil gespeichert." : "Urteil gespeichert, der Fahrer sieht es in seinem Fahrerbereich.");
      if (a && a.warnungen && a.warnungen.length) { setzeMeldung(a.warnungen.join(" "), true); zeichne(); }
      return;
    }
    if (f.id === "f-stimme") {
      const wert = Number(w.wert) || undefined;
      return aktion({ aktion: "report-stimme", id: reportId, stimme: { art: w.art, vergehen: w.vergehen, notiz: w.notiz, punkte: w.art === "strafpunkte" ? wert : undefined, sekunden: w.art === "zeitstrafe" ? wert : undefined } }, "Stimme gespeichert.");
    }
    if (f.id === "f-urteil") {
      const offen = d.reports.find((x) => x.id === reportId);
      if (offen && !offen.urteil && !offen.stimmen.mehrheit && !window.confirm("Es gibt noch keine Mehrheit der Stewards. Trotzdem entscheiden?")) return;
      const { ergebnis, cust, ...urteil } = w;
      const a = await aktion({ aktion: "report-urteil", id: reportId, urteil, ergebnis, cust }, "Urteil gespeichert, die Tabelle ist aktualisiert.");
      if (a && a.warnungen && a.warnungen.length) { setzeMeldung(a.warnungen.join(" "), true); zeichne(); }
      return;
    }
    if (f.id === "f-sichtung") {
      const einrichtung = sichtungAusFormular(f);
      sichtungForm.werte = einrichtung; // Bei einem Fehler bleibt alles Eingetippte stehen.
      const a = await aktion({ aktion: "sichtung-einrichten", serie: sichtungForm.serie, einrichtung, vorher: sichtungForm.vorher }, "Sichtung gespeichert.");
      if (a) { sichtungForm = null; sichtung = null; zeichne(); } else if (konflikt && sichtungForm) sichtungForm.vorher = kopie(serieVon(sichtungForm.serie));
      return;
    }
    if (f.id === "f-serie") {
      const fd = new FormData(f);
      const namen = fd.getAll("k_name"), min = fd.getAll("k_min"), max = fd.getAll("k_max"), farben = fd.getAll("k_farbe");
      w.klassen = namen.map((name, i) => ({ name, min: min[i], max: max[i], farbe: farben[i] || "" }));
      w.anmeldungOffen = f.elements.anmeldungOffen.checked;
      w.entwurf = f.elements.entwurf.checked;
      w.testlauf = f.elements.testlauf.checked;
      w.ohneTippspiel = !f.elements.tippspiel.checked;
      delete w.tippspiel;
      w.nachReglement = f.elements.nachReglement.checked;
      w.aufAnfrage = f.elements.aufAnfrage.checked;
      w.ohneKlassen = w.einstufungArt === "keine";
      if (w.ohneKlassen) w.einstufungArt = "irating";
      if (w.streamArt !== "ja") w.uebertragung = "";
      delete w.streamArt;
      w.partnerKlassen = {};
      for (const k of Object.keys(w).filter((x) => x.startsWith("pk__"))) { if (w[k]) w.partnerKlassen[k.slice(4)] = w[k]; delete w[k]; }
      // Klassen, Plätze und erlaubte Autos kommen aus der Kachel-Auswahl
      delete w.platzArt;
      Object.assign(w, fzWerte(form.fz, form.werte));
      // Eingaben merken, damit sie bei einem Fehler im Formular stehen bleiben
      form.werte = { ...w, punkte: String(w.punkte).split(/[\s,;]+/).filter(Boolean), punkteGesamt: String(w.punkteGesamt || "").split(/[\s,;]+/).filter(Boolean) };
      // Nach dem Speichern steht man im Reiter, in den die Serie jetzt gehört.
      if (await aktion({ aktion: "serie-speichern", id: form.id, serie: w, vorher: form.vorher }, w.typ === "event" ? "Event gespeichert." : "Season gespeichert.")) { serienReiter = w.status === "beendet" ? "archiv" : w.typ === "event" ? "event" : "liga"; zeichne(); }
    } else if (f.id === "f-rennen") {
      w.sichtung = f.elements.sichtung ? f.elements.sichtung.checked : false;
      w.terminOffen = f.elements.terminOffen.checked;
      // Stream wie in der Season, eigener Link oder keiner. Ein versteckter Link zählt nicht mit.
      w.ohneUebertragung = w.uebArt === "keine";
      if (w.uebArt !== "eigen") w.uebertragung = "";
      if (!f.elements.andereAutos.checked) w.fahrzeuge = "";
      delete w.uebArt; delete w.andereAutos;
      w.ohneGaeste = f.elements.ohneGaeste ? f.elements.ohneGaeste.checked : false;
      if (w.terminOffen) w.datum = "";
      dauernSetzen(w);
      delete w.streckenHinweise;
      form.werte = w;
      // Geänderte Streckenhinweise gehen im selben Schritt mit, gespeichert werden sie an der Strecke.
      const streckeId = (streckeImRennen(w.strecke) || {}).id || "", notiz = (form.hinweise || {})[streckeId];
      const hinweise = notiz && notiz.text.trim() !== notiz.vorher.trim() ? { text: notiz.text, vorher: notiz.vorher } : null;
      const a = await aktion({ aktion: "rennen-speichern", id: form.id, rennen: { ...w, streckeId }, vorher: form.vorher, ...(hinweise ? { hinweise } : {}) }, hinweise ? "Rennen und Streckenhinweise gespeichert." : "Rennen gespeichert.");
      if (!a && konflikt && notiz) notiz.vorher = (d.strecken.find((s) => s.id === streckeId) || {}).hinweise || "";
    } else if (f.id === "f-partner") {
      const neu = !form.id;
      w.startseite = f.elements.startseite.checked;
      w.kopf = f.elements.kopf.checked;
      w.aktiv = f.elements.aktiv.checked;
      form.werte = w;
      const a = await aktion({ aktion: "partner-speichern", id: form.id, partner: w, vorher: form.vorher }, neu ? "Partner angelegt, jetzt kannst du das Logo hochladen." : "Partner gespeichert.");
      if (a && neu) { const p = (d.partner || []).find((x) => x.id === a.id); form = { art: "partner", id: a.id, werte: p || w, vorher: kopie(p) }; zeigeFormular(); }
    } else if (f.id === "f-strecke") {
      const neu = !form.id;
      form.werte = w;
      const a = await aktion({ aktion: "strecke-speichern", id: form.id, strecke: w, vorher: form.vorher },neu ? "Strecke angelegt, jetzt kannst du die Karte hochladen." : "Strecke gespeichert.");
      // Bei einer neuen Strecke geht es direkt mit dem Hochladen der Karte weiter.
      if (a && neu) { const st = d.strecken.find((s) => s.id === a.id); form = { art: "strecke", id: a.id, werte: st || w, vorher: kopie(st) }; zeigeFormular(); }
    } else if (f.id === "f-plan") {
      planerLesen();
      const vorhanden = d.rennen.filter((r) => r.serie === planer.serie).length;
      const gemeinsam = { status: "geplant", briefing: serieVon(planer.serie).briefingVorlage || "", startzeit: planer.startzeit, plaetze: planer.plaetze, fahrzeuge: planer.fahrzeuge, training: alsDauer(planer.training), qualifying: alsDauer(planer.qualifying), renndauer: alsDauer(planer.renndauer), wetter: planer.wetter };
      const rennen = planer.zeilen.map((z, i) => ({ ...gemeinsam, datum: z.datum, strecke: z.strecke.trim(), streckeId: (streckeAus(z.strecke) || {}).id || "", titel: `Rennen ${vorhanden + i + 1}${z.strecke.trim() ? ` · ${z.strecke.trim()}` : ""}` }));
      const a = await aktion({ aktion: "saison-planen", serie: planer.serie, rennen }, `${rennen.length} ${rennen.length === 1 ? "Rennen" : "Rennen"} angelegt.`);
      if (a) { planer = null; zeichne(); }
    } else if (f.id === "f-strafe") {
      const wert = Number(w.wert) || undefined;
      aktion({ aktion: "strafe-hinzufuegen", serie: serieId, rennen: w.rennen, cust: w.cust, art: w.art, grund: w.grund, name: (f.elements.cust.selectedOptions[0] || {}).textContent, punkte: w.art === "punkte" ? wert : undefined, sekunden: w.art === "zeit" ? wert : undefined }, w.art === "verwarnung" ? "Verwarnung eingetragen." : "Strafe eingetragen, die Tabelle ist aktualisiert.");
    }
  });

  app.addEventListener("change", async (e) => {
    if (e.target.id === "fl-datei") return flaglineVeroeffentlichen(e.target.files[0]);
    const t = e.target;
    if (t.id === "a-serie") {
      serieId = t.value; vorschau = null; datei = null; zugelassen = []; sichtungForm = null; ergebnisOffen = null; setzeMeldung("");
      await lade().catch(() => setzeMeldung("Die Daten konnten nicht geladen werden.", true));
      return zeichne();
    }
    if (t.dataset.bildZiel && t.files[0]) return bildHochladen(t.dataset.bildZiel, t.files[0]);
    if (t.name === "serie" && t.closest("#f-rennen") && !form.id) {
      // Andere Serie: Vorgaben tauschen, soweit sie noch unverändert sind. Eigene Eingaben bleiben stehen.
      const el = t.form.elements, alt = form.vorgabe || rennenVorgabe(form.werte.serie), neu = rennenVorgabe(t.value);
      const dauer = (k, v) => (["training", "qualifying", "renndauer"].includes(k) ? String(minutenAus(v)) : String(v ?? ""));
      for (const k of ["titel", "briefing", "plaetze", "startzeit", "training", "qualifying", "renndauer"]) {
        const vorher = alt[k] ?? NEUES_RENNEN[k];
        if (!el[k].value.trim() || el[k].value === dauer(k, vorher)) el[k].value = dauer(k, neu[k] ?? NEUES_RENNEN[k]);
      }
      form.vorgabe = neu; form.hinweis = neu.hinweis;
      document.getElementById("r-uebernommen").textContent = neu.hinweis;
      const s = serieVon(t.value) || {}, zeile = document.querySelector('#r-ueb input[value="season"] + span small');
      if (zeile) zeile.textContent = s.uebertragung ? s.uebertragung.replace(/^https?:\/\/(www\.)?/, "") : "Dort ist kein Stream eingetragen";
      rennenCheck();
      return;
    }
    if (t.name === "status" && t.closest("#f-serie")) { document.getElementById("s-anmeldung-offen").hidden = !/^(anmeldung|laeuft)$/.test(t.value); return; }
    if (t.name === "streamArt") { const z = document.getElementById("s-stream"); z.hidden = t.value !== "ja"; if (!z.hidden) z.querySelector("input").focus(); return; }
    if (t.name === "uebArt") { const f = t.form; f.querySelector("#r-ueb-link").hidden = t.value !== "eigen"; f.querySelector("#r-ueb-wer").hidden = t.value === "keine"; return; }
    if (t.name === "andereAutos") { const z = document.getElementById("r-autos"); z.hidden = !t.checked; if (t.checked) z.querySelector("input").focus(); return; }
    if (t.id === "s-discord-rolle") { const neu = document.getElementById("s-rolle-neu"); neu.hidden = t.value !== "neu"; if (!neu.hidden) neu.querySelector("input").focus(); serienCheck(); return; }
    if (t.id === "s-auf-anfrage") { document.getElementById("s-voraussetzungen").hidden = !t.checked; return; }
    if (t.name === "einstufungArt" && t.closest("#f-serie")) {
      document.getElementById("a-klassen-bereich").hidden = t.value === "keine";
      t.closest("#f-serie").querySelectorAll("[data-nur-sichtung]").forEach((el) => { el.hidden = t.value !== "sichtung"; });
      return;
    }
    if (t.name === "typ" && t.closest("#f-serie")) {
      const f = t.closest("#f-serie");
      f.querySelectorAll("[data-nur-liga]").forEach((el) => { el.hidden = t.value === "event"; });
      f.querySelectorAll("[data-nur-event]").forEach((el) => { el.hidden = t.value !== "event"; });
      // Ein Event ist ein einzelnes Rennen.
      if (t.value === "event") { f.elements.rennenGesamt.value = 1; f.elements.gewerteteRennen.value = 1; f.elements.saison.value = ""; }
      plaetzeZeichnen(); serienCheck();
      return;
    }
    if (t.id === "p-start" || t.id === "p-abstand" || t.id === "p-anzahl") {
      planerLesen();
      const anzahl = Math.max(1, Math.min(60, Number(document.getElementById("p-anzahl").value) || 1));
      planer.zeilen = Array.from({ length: anzahl }, (_, i) => ({ datum: plusTage(planer.start, i * planer.abstand), strecke: (planer.zeilen[i] || {}).strecke || "" }));
      document.getElementById("a-plan-zeilen").innerHTML = planerZeilenHtml();
      return;
    }
    // Geänderte Nummern rutschen sofort an die richtige Stelle.
    if (t.dataset.feld === "nr" && t.form && t.form.id === "f-katalog") {
      katalogEntwurf = { ...katalogAusFormular(t.form), stand: d.katalog.stand };
      nachNummer(katalogEntwurf.eintraege);
      kAuf.add(kGruppe(t.value));
      regelnOffen.katalog = true;
      return zeichne();
    }
    if ((t.dataset.rg === "nr" || t.dataset.rgu === "nr") && t.form && t.form.id === "f-reglement") {
      const stand = reglementAktuell().stand;
      reglementEntwurf = window.LigaReglementFormat.ordneReglement({ ...reglementAusFormular(t.form), stand });
      regelnOffen.reglement = true;
      return zeichne();
    }
    if (t.id === "straf-katalog") return strafeVorbelegen(t);
    if (t.id === "s-katalog") {
      const k = katalogVorlagen().find((x) => x.id === t.value);
      document.getElementById("s-rahmen").textContent = k ? strafrahmen(k) : "Wähle ein Vergehen, dann siehst du die möglichen Strafen.";
      strafenNeu(t.form, k);
      return;
    }
    if (t.id === "u-katalog") {
      const k = katalogVorlagen().find((x) => x.id === t.value);
      document.getElementById("u-aehnlich").innerHTML = aehnlicheFaelle(t.value, reportId);
      const f = t.form;
      f.elements.punkte.value = f.elements.sekunden.value = "";
      strafenNeu(f, k);
      if (!k) return;
      if (!window.LigaReglementFormat.strafenZu(k).length) document.getElementById("u-aehnlich").insertAdjacentHTML("afterbegin", '<span class="a-hinweis">Diese Strafe lässt sich nicht automatisch eintragen: Entscheidung und Wert bitte selbst wählen.</span>');
      // Eigene Begründung bleibt stehen. Ersetzt wird nur ein leeres Feld oder der Text einer früheren Vorlage.
      const b = f.elements.begruendung;
      const vorlageText = `${k.nr} ${k.vergehen}.`;
      if (!b.value.trim() || b.dataset.vorlage === b.value) { b.value = vorlageText; b.dataset.vorlage = vorlageText; }
      return;
    }
    if (t.id === "u-art") {
      const strafend = ["strafpunkte", "zeitstrafe", "dsq"].includes(t.value);
      const fest = strafeFest(t);
      app.querySelectorAll("[data-nur]").forEach((el) => { el.hidden = el.dataset.nur === "strafe" ? !strafend : fest !== undefined || el.dataset.nur !== t.value; });
      if (fest !== undefined && t.value === "zeitstrafe") t.form.elements.sekunden.value = fest;
      if (fest !== undefined && t.value === "strafpunkte") t.form.elements.punkte.value = fest;
      return;
    }
    if (t.id === "u-ergebnis") {
      const r = d.reports.find((x) => x.id === reportId);
      const er = d.details.ergebnisse.find((x) => x.id === t.value);
      document.getElementById("u-fahrer").innerHTML = er ? fahrerOptionen(er, r.gegen.cust) : "";
      return;
    }
    if (t.id === "s-reglement") {
      app.querySelector("[data-nur-reglement]").hidden = !t.checked;
      document.getElementById("s-mindest-text").textContent = mindestText(t.checked);
      // Wer den Schalter ohne Vorlage einschaltet, bekommt die Gesamtpunkte des Reglements als Vorschlag.
      const g = t.form.elements.punkteGesamt;
      if (t.checked && !g.value) { g.value = NEUE_SERIE.punkteGesamt.join(", "); document.getElementById("s-punkteGesamt").innerHTML = punkteHtml(NEUE_SERIE.punkteGesamt, "punkteGesamt"); }
      return;
    }
    if (t.id === "s-art" || t.id === "s-rennen") {
      // Rennsperre und offenes Pflichtgespräch gelten für gemeldete Fahrer, die gefehlt haben, alle anderen Strafen für die Starter.
      const el = t.form.elements, er = d.details.ergebnisse.find((x) => x.id === el.rennen.value), vorher = el.cust.value;
      const liste = !er ? [] : !["sperre", "gespraech"].includes(el.art.value) ? er.fahrer : (d.details.fahrer || []).filter((x) => x.custId && x.mitglied && !er.fahrer.some((y) => String(y.cust) === String(x.custId))).map((x) => ({ cust: String(x.custId), name: x.name }));
      document.getElementById("s-fahrer").innerHTML = liste.length ? fahrerOptionen({ fahrer: liste }, vorher) : '<option value="">Niemand hat gefehlt</option>';
    }
    if (t.id === "s-art") {
      const box = document.getElementById("s-wert");
      box.hidden = ["dsq", "verwarnung", "sperre", "gespraech"].includes(t.value);
      box.querySelector("label").textContent = t.value === "zeit" ? "Sekunden" : "Strafpunkte";
      return;
    }
    if (t.id === "s-rennen") return;
    if (t.dataset.fahrzeugVon !== undefined) {
      if (!t.value || !window.confirm(`Fahrzeug auf ${t.value} setzen? Der Wechsel wird als Entscheidung der Rennleitung eingetragen.`)) return zeichne();
      return aktion({ aktion: "fahrzeug-setzen", serie: serieId, discordId: t.dataset.fahrzeugVon, modell: t.value }, "Fahrzeug gespeichert.");
    }
    if (t.dataset.einstufung !== undefined) return aktion({ aktion: "einstufung-setzen", serie: serieId, cust: t.dataset.einstufung, klasse: t.value }, "Klasse gespeichert.");
    if (t.id === "a-datei" && t.files[0]) return dateiEinlesen(t.files[0]);
    if (t.dataset.gast !== undefined) {
      zugelassen = t.checked ? [...zugelassen, t.dataset.gast] : zugelassen.filter((c) => c !== t.dataset.gast);
      return vorschauRechnen();
    }
  });

  app.addEventListener("input", (e) => {
    const t = e.target;
    if (t.name === "k_farbe") { const feld = t.parentElement.querySelector(".a-farbfeld"); if (feld) feld.style.background = window.LigaKarte.klassenFarbwert(t.value) || ""; }
    // Andere Kategorie: passende Klassen anbieten, Gewähltes bleibt erhalten
    if (t.name === "kategorie" && t.form && t.form.id === "f-serie") fzZeichnen();
    if (t.dataset.punkt !== undefined) t.form.elements[t.closest(".a-punkte").id.slice(2)].value = [...t.closest(".a-punkte").querySelectorAll("[data-punkt]")].map((x) => Number(x.value) || 0).join(", ");
    if (t.closest && t.closest("#a-klassen")) { klassenKontrolle(); return serienCheck(); }
    if (t.closest && t.closest("#f-serie")) serienCheck();
    if (t.id === "a-strecken-suche") { streckenSuche = t.value; streckenAlle = false; return streckenListeNeu(); }
    if (t.id === "a-flp-rennen") { flaglineProtokollRennen = t.value; return zeichne(); }
    if (t.id === "a-protokoll-suche") { fahrerProtokollSuche = t.value; return fahrerProtokollFiltern(); }
    if (t.id === "a-fahrer-suche") {
      const q = t.value.trim().toLowerCase();
      app.querySelectorAll("tr[data-suche]").forEach((z) => { z.hidden = !!q && !z.dataset.suche.includes(q); });
      app.querySelectorAll("tbody[data-proam]").forEach((g) => { g.hidden = !g.querySelector("tr[data-suche]:not([hidden])"); });
      return;
    }
    if (t.name === "streckenHinweise" || t.name === "hinweise") {
      const v = t.form && t.form.querySelector("[data-hinweise-vorschau]");
      if (v) v.innerHTML = briefingVorschau(t.value);
    }
    if (t.name === "streckenHinweise") {
      const id = t.dataset.strecke, bisher = (form.hinweise || {})[id];
      form.hinweise = { ...form.hinweise, [id]: { text: t.value, vorher: bisher ? bisher.vorher : (d.strecken.find((s) => s.id === id) || {}).hinweise || "" } };
    }
    if (t.id === "r-strecke") {
      const s = streckeImRennen(t.value), feldHinweise = document.getElementById("r-hinweise");
      document.getElementById("a-karte-vorschau").innerHTML = kartenVorschau(s);
      if (feldHinweise.dataset.fuer !== ((s || {}).id || "")) { feldHinweise.dataset.fuer = (s || {}).id || ""; feldHinweise.innerHTML = hinweiseFeld(s); rennenCheck(); }
    }
  });

  lade().catch(() => { d = null; }).then(() => {
    if (!d) { app.innerHTML = '<p class="a-laden">Die Rennleitung ist gerade nicht erreichbar.</p>'; return; }
    zeichne();
    // Neue Reports erscheinen ohne Neuladen. Im Hintergrund wird nicht abgefragt.
    reportsPruefen();
    setInterval(reportsPruefen, 60000);
    document.addEventListener("visibilitychange", reportsPruefen);
  });
})();
