// Erzeugt das Reglement als PDF aus der Fassung, die auf der Website gilt. Im Cockpit gemachte Änderungen sind also enthalten.
// Aufruf: node scripts/reglement-pdf.js   → dokumente/Reglement_DSRS_<Version>.pdf (braucht Microsoft Edge)
// Mit --lokal gilt die Fassung aus assets/liga-reglement.js, z. B. für eine neue Version vor der Veröffentlichung.
// Danach in assets/regelwerk.js bei PDF den neuen Dateinamen eintragen (dokumente/…).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const { execFileSync } = require("child_process");
const { zuAnzeige } = require("../assets/liga-reglement-format.js");
const WURZEL = path.join(__dirname, "..");
const EDGE = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find((p) => fs.existsSync(p));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`).replace(/[\w.+-]+@[\w-]+\.\w+/g, (m) => `<a href="mailto:${m}">${m}</a>`);
const bild = (src) => pathToFileURL(path.join(WURZEL, src)).href;
const block = (b) => {
  if (b.art === "ul") return `<ul>${b.items.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>`;
  if (b.art === "zeilen") return `<p>${b.items.map(inline).join("<br>")}</p>`;
  if (b.art === "tabelle") return `<table class="${b.kopf.length > 8 ? "schmal" : ""}"><thead><tr>${b.kopf.map((x) => `<th>${inline(x)}</th>`).join("")}</tr></thead><tbody>${b.zeilen.map((z) => `<tr>${z.map((x) => `<td>${inline(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  if (b.art === "bild") return `<figure><img src="${bild(b.src)}" alt="${esc(b.alt)}"><figcaption>${inline(b.text)}</figcaption></figure>`;
  return `<p>${inline(b.text)}</p>`;
};

async function reglement() {
  if (process.argv.includes("--lokal")) return zuAnzeige(require("../assets/liga-reglement.js"));
  const { reglement: imCockpit } = await fetch("https://darklineperformance.de/api/liga?r=regeln", { signal: AbortSignal.timeout(10000) }).then((r) => { if (!r.ok) throw new Error(`Website antwortet mit ${r.status}`); return r.json(); });
  return zuAnzeige(imCockpit || require("../assets/liga-reglement.js"));
}

(async () => {
  if (!EDGE) throw new Error("Microsoft Edge nicht gefunden.");
  const r = await reglement();
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${esc(r.titel)} · DSRS · Version ${esc(r.version)}</title><style>
@page{size:A4;margin:18mm 18mm 20mm;@bottom-left{content:"DSRS · ${esc(r.titel)} · Version ${esc(r.version)}";font:8pt Aptos,"Segoe UI",sans-serif;color:#666}@bottom-right{content:"Seite " counter(page) " von " counter(pages);font:8pt Aptos,"Segoe UI",sans-serif;color:#666}}
*{box-sizing:border-box}body{margin:0;font:10pt/1.42 Aptos,"Segoe UI",sans-serif;color:#111;-webkit-print-color-adjust:exact}
.logo{display:inline-block;background:#000;padding:6mm 9mm}.logo img{display:block;width:96mm}
.kopf{margin:5mm 0 6mm;line-height:1.5}h1{font-size:14pt;margin:0 0 1mm}
h2{font-size:12.5pt;margin:8mm 0 0;padding-top:4mm;border-top:.6pt solid #999;break-after:avoid}h3{font-size:10.5pt;margin:5mm 0 1.8mm;break-after:avoid}
p{margin:0 0 2mm;orphans:3;widows:3}ul{margin:0 0 2.4mm;padding-left:6mm}li{margin:.4mm 0;break-inside:avoid}a{color:#2b6580}
table{border-collapse:collapse;margin:1mm 0 3.5mm;font-size:9.5pt;break-inside:avoid}th,td{border:.5pt solid #888;padding:1.1mm 2.4mm;text-align:left}th{background:#eee}
table.schmal{width:100%;font-size:9pt}table.schmal th,table.schmal td{padding:1.1mm .6mm;text-align:center}
figure{margin:2mm 0 3mm;break-inside:avoid}figure img{display:block;max-width:130mm}figcaption{font-size:9pt;color:#444;margin-top:1mm}
</style></head><body><div class="logo"><img src="${bild("img/brand/dsrs-logo.png")}" alt="Darkline Simracing Series"></div>
<div class="kopf"><h1>${esc(r.titel)}</h1><b>Version:</b> ${esc(r.version)}<br><b>Stand:</b> ${esc(r.stand)}</div>
${r.abschnitte.map((a) => `<h2>${esc(a.nr)}. ${esc(a.titel)}</h2>${a.unter.map((u) => `<h3>${esc(u.nr)} ${esc(u.titel)}</h3>${u.bloecke.map(block).join("")}`).join("")}`).join("")}
</body></html>`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reglement-"));
  const quelle = path.join(tmp, "reglement.html");
  const ziel = path.join(WURZEL, "dokumente", `Reglement_DSRS_${r.version}.pdf`);
  fs.writeFileSync(quelle, html);
  fs.rmSync(ziel, { force: true });
  execFileSync(EDGE, ["--headless", "--disable-gpu", "--no-first-run", `--user-data-dir=${path.join(tmp, "profil")}`, "--allow-file-access-from-files", "--no-pdf-header-footer", `--print-to-pdf=${ziel}`, pathToFileURL(quelle).href], { stdio: "ignore", timeout: 60000 });
  // Edge kehrt manchmal zurück, bevor die Datei fertig ist: warten, bis sie da ist und nicht mehr wächst.
  for (let i = 0, groesse = -1; ; i++) {
    const jetzt = fs.existsSync(ziel) ? fs.statSync(ziel).size : 0;
    if (jetzt > 0 && jetzt === groesse) break;
    if (i > 60) throw new Error("Edge hat kein PDF geschrieben.");
    groesse = jetzt;
    await new Promise((ok) => setTimeout(ok, 500));
  }
  console.log(`${path.relative(WURZEL, ziel)}: ${Math.round(fs.statSync(ziel).size / 1024)} KB`);
})().catch((e) => { console.error(e.message); process.exit(1); });
