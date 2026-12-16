/* Hand-placed world maps, one per planet type. The seed only adds small detail on top, so every Temperate planet
   has the same continents, plains, seas and mountain ranges, and they read clearly from orbit.
   Angles in degrees: lat -90..90, lon -180..180.
   land:   [lat, lon, radius]                 continent or island (overlapping blobs make one landmass)
   sea:    [lat, lon, radius]                 carves a sea, gulf or lake out of land
   ranges: [lat1, lon1, lat2, lon2, width, height]   mountain range along the arc between two points
   hills:  [lat, lon, radius, height]         rolling uplands
   cones:  [lat, lon, radius, height]         a single volcano or peak (crater at the top when height > 0.6)
   basins: [lat, lon, radius, depth]          flat low ground (dry lake beds, lunar seas)
   landing: [lat, lon]                        where the founders come down: open flat ground
   base: 'sea' (ocean unless land says otherwise) or 'land'. */
const FIRST = {
  temperate: {
    name: 'Two continents', note: 'A western continent with wide plains, a mountainous east, islands between.',
    base: 'sea',
    land: [
      // the great western continent: wide interior plains
      [18, -48, 40.1], [36, -30, 30.7], [-4, -58, 28.3], [48, -62, 21.2], [-22, -44, 18.9],
      // the eastern continent
      [-18, 74, 33], [6, 92, 23.6], [-36, 62, 18.9], [12, 64, 16.5],
      // the northern land bridge and the small south-sea continent
      [58, 20, 18.9], [64, 52, 14.2], [-50, 168, 21.2], [-38, 152, 11.8],
      // islands
      [28, 140, 8.3], [20, 152, 5.9], [12, 160, 4.7], [-6, 8, 7.1], [2, 18, 4.7],
    ],
    sea: [[22, -40, 6], [-10, 80, 5]],
    ranges: [
      [52, -70, -20, -70, 5, 1.0],     // the western spine, along the coast
      [40, -20, 30, -6, 4, 0.7],
      [-6, 96, -30, 82, 4, 0.85],
      [62, 34, 60, 58, 4, 0.6],
      [-46, 160, -56, 176, 3, 0.7],
    ],
    hills: [[10, -30, 10, 0.18], [-28, 70, 8, 0.15]],
    cones: [[24, 146, 3, 0.9]],
    landing: [16, -42],
  },
  desert: {
    name: 'Inland sea', note: 'Dune seas around a shallow inland sea and two salt lakes.',
    base: 'land',
    land: [],
    sea: [[30, -60, 16], [-12, 40, 9], [44, 120, 7]],   // a shallow inland sea and two salt lakes
    ranges: [[40, -10, 10, 20, 5, 0.9], [-20, -100, -46, -70, 4, 0.8], [8, 130, -20, 150, 4, 0.7]],
    hills: [[-30, 30, 14, 0.35], [60, 60, 18, 0.3], [-60, -150, 20, 0.25]],   // mesa country
    basins: [[0, -20, 26, 0.0], [-10, 90, 22, 0.0], [30, 170, 18, 0.0]],      // flat dune seas
    cones: [],
    landing: [26, -48],
  },
  ice: {
    name: 'Frozen lands', note: 'Cold continents with long ranges and open water between.',
    base: 'sea',
    land: [[60, 0, 36], [40, 90, 22], [-30, -60, 26], [-70, 40, 30], [10, -140, 16], [-10, 150, 12]],
    sea: [[66, 10, 8]],
    ranges: [[72, -30, 48, 20, 5, 1.0], [-20, -76, -44, -44, 4, 0.8], [-66, 10, -72, 80, 5, 0.9]],
    hills: [[40, 96, 10, 0.25]],
    cones: [],
    landing: [38, 84],
  },
  ocean: {
    name: 'Scattered isles', note: 'A handful of islands with volcanic peaks.',
    base: 'sea',
    land: [
      [8, -30, 14.5], [14, -22, 8.7], [-2, -38, 7.2],
      [20, 40, 5.8], [16, 48, 5.1], [12, 56, 4.3], [9, 64, 5.1], [7, 72, 3.6],
      [-24, 120, 8.7], [-30, 128, 5.8], [-18, 132, 4.3],
      [36, -120, 7.2], [30, -112, 4.3], [-40, -80, 5.8], [-8, 170, 4.3], [44, 150, 5.1],
    ],
    sea: [[8, -30, 2.5]],
    ranges: [[14, -36, 2, -26, 2.5, 0.6]],
    hills: [],
    cones: [[-26, 124, 2.5, 0.8], [16, 48, 2, 0.75], [36, -120, 2.5, 0.7]],
    landing: [10, -26],
  },
  volcanic: {
    name: 'Lava seas', note: 'Lava seas and a ring of big volcanoes.',
    base: 'land',
    land: [],
    sea: [[0, -60, 22], [-40, 60, 18], [40, 120, 14], [50, -150, 10]],   // lava seas
    ranges: [[30, -20, 10, 30, 4, 0.8], [-10, 120, -40, 150, 4, 0.9]],
    hills: [[-20, -120, 20, 0.3]],
    cones: [[20, 0, 6, 1.3], [-10, 30, 4, 1.0], [10, 160, 7, 1.4], [-60, -40, 5, 1.0], [60, 60, 5, 1.1]],
    basins: [[30, 60, 18, 0.0]],
    landing: [26, 64],
  },
  moon: {
    name: 'Dark plains', note: 'Smooth dark lowlands between bright uplands.',
    base: 'land',
    land: [],
    sea: [],
    ranges: [[20, 40, -10, 70, 4, 0.7]],
    hills: [[-40, -40, 30, 0.35], [50, 150, 24, 0.3]],
    basins: [[20, -30, 26, -0.25], [-10, 60, 18, -0.2], [40, 110, 14, -0.2], [-30, 160, 20, -0.22]],   // dark plains
    cones: [],
    landing: [18, -26],
  },
};

// more hand-made maps for each kind; a planet keeps the one it was made with (old saves use the first)
const MORE = {
  temperate: [
    { name: 'One great land', note: 'A single huge continent with an inland sea, ringed by a few islands.', base: 'sea',
      land: [[10, 0, 45], [35, 30, 30], [-20, -20, 32], [-35, 25, 22], [50, -30, 20], [20, 140, 6], [-30, 150, 5], [0, -120, 8]],
      sea: [[5, 10, 7]], ranges: [[45, -40, 20, -10, 5, 0.9], [-10, 40, -40, 20, 4, 0.8], [30, 50, 40, 70, 4, 0.7]],
      hills: [[-5, -10, 12, 0.2]], cones: [[0, -120, 2.5, 0.85]], landing: [-8, -28] },
    { name: 'Island seas', note: 'Many mid-sized islands. Boats matter early.', base: 'sea',
      land: [[20, -60, 14], [30, -40, 10], [5, -30, 12], [-15, -50, 10], [40, 40, 13], [25, 60, 9], [-20, 30, 14], [-35, 50, 8], [10, 120, 12], [-10, 140, 9], [50, 150, 8], [-50, -120, 10], [60, -10, 9]],
      sea: [], ranges: [[24, -66, 14, -54, 3, 0.75], [-14, 22, -28, 36, 3, 0.7], [14, 114, 4, 126, 3, 0.8]],
      hills: [[40, 40, 6, 0.2]], cones: [[-10, 140, 2.5, 0.9]], landing: [5, -28] },
  ],
  desert: [
    { name: 'Broken mesas', note: 'High mesa country cut by flat dry basins, with a salt sea in the south.', base: 'land', land: [],
      sea: [[-50, 0, 12]], ranges: [[20, 140, -10, 170, 4, 0.9]], hills: [[10, 0, 25, 0.4], [-30, 80, 20, 0.35], [40, -100, 20, 0.4]],
      basins: [[-20, -40, 20, 0.0], [30, 60, 22, 0.0]], cones: [], landing: [-18, -42] },
    { name: 'Twin seas', note: 'Two warm seas walled in by long ranges.', base: 'land', land: [],
      sea: [[20, -30, 20], [-20, 100, 20]], ranges: [[50, -60, 50, 0, 5, 1.0], [-50, 60, -50, 140, 5, 0.9]], hills: [[0, 170, 16, 0.3]],
      basins: [[-20, -40, 16, 0.0], [30, 90, 16, 0.0]], cones: [], landing: [-14, -40] },
  ],
  ice: [
    { name: 'Frozen continent', note: 'One big cold landmass around the north pole.', base: 'sea',
      land: [[70, 0, 40], [40, 60, 25], [30, -60, 22], [-40, 0, 20]], sea: [], ranges: [[60, -40, 60, 40, 5, 1.0]],
      hills: [[30, -60, 8, 0.25]], cones: [], landing: [36, 56] },
    { name: 'Floe islands', note: 'Scattered icy islands in a cold sea.', base: 'sea',
      land: [[50, -30, 12], [40, -10, 9], [20, 60, 11], [-20, 100, 12], [-50, -60, 14], [60, 120, 10], [-10, -140, 9], [0, 20, 8]],
      sea: [], ranges: [[-46, -70, -56, -50, 3, 0.8]], hills: [], cones: [], landing: [20, 60] },
  ],
  ocean: [
    { name: 'Atoll ring', note: 'A chain of small islands strung around the equator.', base: 'sea',
      land: [[0, -150, 5], [5, -110, 6], [-3, -70, 7], [2, -30, 9], [-2, 10, 6], [4, 50, 8], [-4, 90, 6], [0, 130, 7], [30, 0, 5], [-30, 60, 5]],
      sea: [], ranges: [], hills: [], cones: [[4, 50, 2, 0.8]], landing: [2, -30] },
    { name: 'One big island', note: 'A single large island and a few far-off rocks.', base: 'sea',
      land: [[10, 40, 18], [0, 55, 10], [25, 30, 8], [-30, -100, 6], [40, -140, 4]],
      sea: [], ranges: [[20, 30, 0, 55, 3, 0.8]], hills: [], cones: [[-30, -100, 2, 0.9]], landing: [4, 30] },
  ],
  volcanic: [
    { name: 'The rift', note: 'A line of lava seas along the equator with volcanoes on both sides.', base: 'land', land: [],
      sea: [[0, 0, 15], [0, 60, 12], [0, -60, 12]], ranges: [[40, -60, 40, 40, 5, 0.8]], hills: [],
      cones: [[20, 20, 6, 1.2], [-20, 40, 5, 1.1], [15, -40, 5, 1.0], [-15, 100, 6, 1.3]], basins: [], landing: [-30, -30] },
    { name: 'Ash plains', note: 'Wide flat ash plains under a few huge volcanoes.', base: 'land', land: [],
      sea: [[60, -120, 12]], ranges: [], hills: [[-10, 0, 10, 0.25]], cones: [[40, 40, 6, 1.3], [-50, -60, 6, 1.2], [20, 150, 5, 1.0]],
      basins: [[10, -30, 30, 0.0], [-30, 90, 24, 0.0]], landing: [8, -36] },
  ],
  moon: [
    { name: 'Crater fields', note: 'Rough uplands with two dark basins.', base: 'land', land: [], sea: [],
      ranges: [[-20, -120, 10, -90, 4, 0.8]], hills: [[0, 0, 40, 0.3]], basins: [[30, -60, 20, -0.22], [-40, 100, 22, -0.25]], cones: [], landing: [26, -56] },
    { name: 'Highlands', note: 'High rolling ground with one small dark plain.', base: 'land', land: [], sea: [],
      ranges: [[50, -20, 20, 10, 4, 0.9], [-10, 150, -40, 170, 4, 0.8]], hills: [[20, 40, 30, 0.4], [-30, -80, 30, 0.35]], basins: [[-10, 40, 16, -0.2]], cones: [], landing: [-12, 36] },
  ],
};
export const LAYOUTS = Object.fromEntries(Object.entries(FIRST).map(([k, v]) => [k, [v, ...(MORE[k] || [])]]));
export const layoutOf = (type, map = 0) => { const L = LAYOUTS[type] || LAYOUTS.temperate; return L[map] || L[0]; };
