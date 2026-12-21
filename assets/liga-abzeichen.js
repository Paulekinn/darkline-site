/* Abzeichen-Medaillen der Darkline Liga: auf dem Fahrerprofil und auf der Übersicht /abzeichen */
(function () {
  "use strict";
  // Abzeichen als Medaillen: Form je Gruppe, eigenes Symbol und eigene Farbe je Abzeichen.
  // Titel und Stufen (Champion, Vize, Stammgast) sind volle Medaillen in Gold, Silber oder Bronze.
  const FORM = {
    meilenstein: '<circle cx="32" cy="32" r="27"/>',
    fahrkoennen: '<path d="M32 4 56.2 18v28L32 60 7.8 46V18z"/>',
    saison: '<path d="M32 4 55 12v18c0 15.5-10 25.5-23 30C19 55.5 9 45.5 9 30V12z"/>',
    gemeinschaft: '<rect x="8" y="8" width="48" height="48" rx="15" transform="rotate(45 32 32)"/>',
  };
  const ICON = {
    "erster-start": '<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="7" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="17" r="1.6"/>',
    stammgast: '<path d="M4 17a8 8 0 0 1 16-4v4z"/><path d="M12 13h8"/><path d="M4 20h16"/>',
    "erste-punkte": '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    "erstes-podium": '<path d="M3 21v-7h6v7M9 21V9h6v12M15 21v-5h6v5M2 21h20"/>',
    "erster-sieg": '<path d="M5 21V4h14v9H5"/><path d="M5 8.5h14M9.7 4v9M14.3 4v9"/>',
    "volle-season": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4"/>',
    "saubere-weste": '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    "weisse-weste": '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
    "schnellste-runde": '<circle cx="12" cy="13" r="8"/><path d="M12 13l3-3M10 2h4M12 2v3"/>',
    aufholjagd: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    "start-ziel-sieg": '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    hattrick: '<path d="M6 19l6-5 6 5M6 13.5l6-5 6 5M6 8l6-5 6 5"/>',
    ankommer: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
    champion: '<path d="M3 19h18M4 16 3 7l5 4 4-7 4 7 5-4-1 9z"/>',
    vizemeister: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4m8-4h3a3 3 0 0 1-3 4M12 13v4m-4 4h8m-6-4h4"/>',
    rookie: '<path d="M12 21v-9"/><path d="M12 12c0-4 3-7 8-7 0 5-3 7-8 7zM12 14c0-3-2-5-6-5 0 4 2 5 6 5z"/>',
    fairplay: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
    teamplayer: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20a6 6 0 0 1 12 0m1-5a5 5 0 0 1 5 5"/>',
    veranstalter: '<path d="M3 10v4h4l8 5V5l-8 5z"/><path d="M18.5 9a4 4 0 0 1 0 6M7 14l1 6h3l-1-5"/>',
    tippkoenig: '<circle cx="11" cy="13" r="8"/><circle cx="11" cy="13" r="3.5"/><path d="M11 13 21 3M16.5 3H21v4.5"/>',
    gruendungsmitglied: '<path d="M3 21h18M4 18h16M12 3l9 5H3zM6 10v8M10 10v8M14 10v8M18 10v8"/>',
  };
  const FARBE = {
    "erster-start": "#4cc3ff", "erste-punkte": "#2fd6c3", "erstes-podium": "#c58bff", "erster-sieg": "#ffd966", "volle-season": "#7aa2ff",
    "saubere-weste": "#8ef0ff", "weisse-weste": "#eef3f1", "schnellste-runde": "#b388ff", aufholjagd: "#3fd277", "start-ziel-sieg": "#ffb020", hattrick: "#ff4a54", ankommer: "#2fd6c3",
    rookie: "#7ee081", fairplay: "#ff7ab6", teamplayer: "#62bdff", veranstalter: "#ff8a3d", tippkoenig: "#3fd277", gruendungsmitglied: "#e0b25e",
  };
  const METALL = { gold: ["#fff1b8", "#e2b23c"], silber: ["#ffffff", "#9aa6ad"], bronze: ["#ffd2a8", "#b4693a"] };
  const STUFE = { champion: "gold", vizemeister: "silber" };
  const STUFE_NAME = { bronze: "Bronze", silber: "Silber", gold: "Gold" };
  // Eine Medaille als SVG. metall: volle Medaille, sonst getönt mit farbigem Rand. gesperrt: grau.
  function medaille(x, gesperrt) {
    const metall = !gesperrt && METALL[x.stufe || STUFE[x.id]];
    const f = gesperrt ? "#6b757d" : FARBE[x.id] || "#62bdff";
    const g = `abz-${x.id}-${gesperrt ? "grau" : metall ? x.stufe || STUFE[x.id] : "farbe"}`;
    const form = FORM[x.gruppe] || FORM.meilenstein;
    const fuell = metall
      ? `<linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${metall[0]}"/><stop offset="1" stop-color="${metall[1]}"/></linearGradient>`
      : `<radialGradient id="${g}" cx=".35" cy=".25" r=".9"><stop offset="0" stop-color="${f}" stop-opacity=".42"/><stop offset="1" stop-color="${f}" stop-opacity=".08"/></radialGradient>`;
    const icon = metall ? "#1a1408" : gesperrt ? "#8a949b" : f;
    return `<svg class="fa-abz-medaille" viewBox="0 0 64 64" aria-hidden="true"><defs>${fuell}</defs>
      <g fill="url(#${g})" stroke="${metall ? metall[1] : f}" stroke-width="2.5">${form}</g>
      <g fill="none" stroke="${metall ? "rgba(255,255,255,.55)" : f}" stroke-opacity="${metall ? 1 : 0.35}" stroke-width="1" transform="translate(32 32) scale(.84) translate(-32 -32)">${form}</g>
      <g transform="translate(17.6 17.6) scale(1.2)" fill="none" stroke="${icon}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[x.id] || ""}</g></svg>`;
  }
  window.LigaAbzeichen = { medaille, FARBE, METALL, STUFE, STUFE_NAME };
})();
