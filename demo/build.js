// Baut die Online-Demo: kopiert die Seiten, Bilder, Inhalte und den Liga-Code aus dem Repo nach demo/site.
// Läuft als eigenes Vercel-Projekt (Root Directory „demo“), getrennt von darklineperformance.de.
const fs = require("fs");
const path = require("path");
const QUELLE = path.join(__dirname, "..");
const ZIEL = path.join(__dirname, "site");
const ORDNER = ["api", "assets", "img", "content", "dokumente", "fahrer", "rennen", "news"];
const LOSE = ["scripts/liga-vorschau.js"];

fs.rmSync(ZIEL, { recursive: true, force: true });
for (const o of ORDNER) if (fs.existsSync(path.join(QUELLE, o))) fs.cpSync(path.join(QUELLE, o), path.join(ZIEL, o), { recursive: true });
for (const f of fs.readdirSync(QUELLE)) if (/\.(html|ico|png|txt)$/.test(f)) fs.copyFileSync(path.join(QUELLE, f), path.join(ZIEL, f));
for (const f of LOSE) { fs.mkdirSync(path.dirname(path.join(ZIEL, f)), { recursive: true }); fs.copyFileSync(path.join(QUELLE, f), path.join(ZIEL, f)); }

// Statischer Teil: nur robots.txt, alles andere beantwortet die Funktion
fs.rmSync(path.join(__dirname, "public"), { recursive: true, force: true });
fs.mkdirSync(path.join(__dirname, "public"));
fs.writeFileSync(path.join(__dirname, "public", "robots.txt"), "User-agent: *\nDisallow: /\n");
console.log("Demo gebaut:", fs.readdirSync(ZIEL).length, "Einträge in site/");
