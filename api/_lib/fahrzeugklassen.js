// Fahrzeugklassen für die automatische Fahrzeugliste einer Season: Name der Klasse und Erkennung am iRacing-Fahrzeugnamen (wie in Garage 61).
// Dieselbe Liste steht in assets/liga-admin.js (FAHRZEUGKLASSEN) für die Knöpfe im Formular. Bei Änderungen beide anpassen.
const KLASSEN = [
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
// Ältere Versionen, die iRacing durch ein Nachfolgemodell ersetzt hat (Legacy). Sie kommen nicht automatisch in die Liste,
// von Hand eingetragen sind sie trotzdem erlaubt. Genauer Name in Kleinbuchstaben, Liste steht auch in assets/liga-admin.js.
const VERALTET = ["audi r8 lms gt3", "bmw z4 gt3", "ferrari 488 gt3", "ferrari 488 gt3 evo 2020", "lamborghini huracán gt3 evo", "lamborghini huracan gt3 evo", "ford gt gt3", "mclaren mp4-12c gt3", "mercedes-amg gt3", "porsche 911 gt3 r", "bmw m4 f82 gt4 - 2018"];
const veraltet = (n) => /legacy/i.test(n) || VERALTET.includes(String(n).trim().toLowerCase());
// iRacing lässt in einem Hosted-Rennen höchstens so viele verschiedene Fahrzeuge zu (Angabe der Rennleitung, 12/2026).
// Steht auch in assets/liga-admin.js.
const MAX_JE_RENNEN = 17;
const NAMEN = KLASSEN.map(([k]) => k);

// Alle Fahrzeuge aus der Liste, die zu einer der Klassen gehören, alphabetisch. Veraltete und ausgeschlossene fallen weg.
function passende(klassen, fahrzeuge, ausschluss = []) {
  const regeln = KLASSEN.filter(([k]) => klassen.includes(k)).map(([, passt]) => passt);
  const raus = new Set((ausschluss || []).map((x) => String(x).trim().toLowerCase()));
  return [...new Set(fahrzeuge.map((n) => String(n || "").trim()).filter((n) => n && !veraltet(n) && !raus.has(n.toLowerCase()) && regeln.some((passt) => passt(n))))].sort((a, b) => a.localeCompare(b, "de"));
}

// Multiclass: welches erlaubte Fahrzeug zu welcher Fahrzeugklasse der Season gehört, als { Modell: Klasse }.
// Klassen, die hier keine Regel haben, und Fahrzeuge ohne Treffer fehlen in der Zuordnung, sie stehen dann bei jeder Klasse zur Wahl.
function zuordnen(klassen, modelle) {
  const regeln = KLASSEN.filter(([k]) => klassen.includes(k));
  if (klassen.length < 2 || !regeln.length) return {};
  return Object.fromEntries((modelle || []).map((m) => [m, (regeln.find(([, passt]) => passt(m)) || [])[0]]).filter(([, k]) => k));
}

// Klasse eines einzelnen Fahrzeugs, auch für veraltete Modelle. Leer, wenn keine Regel passt.
const klasseVon = (name) => (KLASSEN.find(([, passt]) => passt(String(name || ""))) || [""])[0];

module.exports = { NAMEN, klasseVon, MAX_JE_RENNEN, passende, zuordnen, veraltet };
