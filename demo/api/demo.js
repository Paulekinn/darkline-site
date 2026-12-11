// Online-Demo der Liga: dieselbe Demo wie lokal (scripts/liga-vorschau.js), alle Daten im Arbeitsspeicher.
// build.js kopiert die Website nach site/, Zugang nur mit DEMO_ZUGANG (siehe dort).
const bearbeite = require("../site/scripts/liga-vorschau.js");
module.exports = (req, res) => bearbeite(req, res);
