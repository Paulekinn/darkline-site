// Länder und Flaggen fürs Fahrerprofil. Die Flaggen stammen aus flag-icons (MIT, siehe img/flaggen/LICENSE) und liegen bei uns, es lädt also kein fremder Dienst mit.
// Läuft im Browser (window.LigaFlaggen) und in Node (Prüfung der Eingaben).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LigaFlaggen = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const CODES = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
  const MENGE = new Set(CODES);
  const namen = new Intl.DisplayNames(["de"], { type: "region" });
  const gueltig = (code) => MENGE.has(code);
  // Gebräuchliche Kurznamen statt der amtlichen (sonst steht die USA unter „Vereinigte Staaten“)
  const KURZ = { US: "USA", GB: "Großbritannien" };
  const name = (code) => (gueltig(code) ? KURZ[code] || namen.of(code) : "");
  // Die häufigsten Länder zuerst, danach alle alphabetisch
  const OBEN = ["DE", "AT", "CH"];
  const LAENDER = [...OBEN, ...CODES.filter((c) => !OBEN.includes(c)).sort((a, b) => name(a).localeCompare(name(b), "de"))].map((c) => [c, name(c)]);
  const quelle = (code) => (gueltig(code) ? `img/flaggen/${code.toLowerCase()}.svg` : "");
  return { LAENDER, gueltig, name, quelle };
});
