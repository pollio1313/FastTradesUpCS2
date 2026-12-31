// Qué se consigue jugando. Valve no publica la lista: sale de páginas que siguen el drop (SteamDB, CSDROP y Tradeit).
// Cuando una actualización la cambie, se corrige acá, con la fecha nueva. Los nombres son los del catálogo.
export const DROP = {
  fecha: '2026-12-31',
  grupos: [
    { nombre: 'Armas del drop semanal', activo: true, cols: ['The Harlequin Collection', 'The Achroma Collection', 'The Ascent Collection', 'The Boreal Collection', 'The Radiant Collection'] },
    { nombre: 'Cajas y terminales que caen', activo: true, cols: ['The Dead Hand Collection', 'The Genesis Collection', 'The Kilowatt Collection', 'The Revolution Collection', 'The Dreams & Nightmares Collection'] },
    { nombre: 'Armería', activo: false, cols: ['The Spy Tech Collection', 'The Arabesque Collection', 'The Overpass 2024 Collection', 'The Fever Collection'] },
  ],
};
