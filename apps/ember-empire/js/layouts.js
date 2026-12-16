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
export const LAYOUTS = {
  temperate: {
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
    base: 'sea',
    land: [[60, 0, 36], [40, 90, 22], [-30, -60, 26], [-70, 40, 30], [10, -140, 16], [-10, 150, 12]],
    sea: [[66, 10, 8]],
    ranges: [[72, -30, 48, 20, 5, 1.0], [-20, -76, -44, -44, 4, 0.8], [-66, 10, -72, 80, 5, 0.9]],
    hills: [[40, 96, 10, 0.25]],
    cones: [],
    landing: [38, 84],
  },
  ocean: {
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
