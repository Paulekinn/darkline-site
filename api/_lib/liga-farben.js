// Farbwert einer Wertungsklasse (PRO, AM …) wie auf der Ligaseite: gewählte Farbe, sonst nach Lage im iRating.
// Dieselben Werte wie KLASSEN_FARBEN und klassenFarbe in assets/liga-karte.js, das nur im Browser läuft.
const FARBEN = { rot: "#ff4a54", orange: "#ff8a4c", gelb: "#ffb020", gruen: "#3fd277", tuerkis: "#2fd6c3", blau: "#62bdff", lila: "#c58bff", pink: "#ff6fb5", weiss: "#e8ecea" };
const klassenFarbwert = (k) => FARBEN[k.farbe] || (k.max == null ? FARBEN.rot : k.min === 0 ? FARBEN.gruen : FARBEN.gelb);
module.exports = { FARBEN, klassenFarbwert };
