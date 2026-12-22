/* Every car in Vela Keys, as data. The browser and the online server both load this file: add an entry to MODELS (and,
   to see it in traffic, to STREET) and it drives, dents, burns and shows up for everyone online with nothing else to do. */
// outline: the side silhouette from the front bottom corner, up and over the top, to the rear bottom corner
// (the bottom edge and the wheel arches are added). cab: the cabin tub's ends (zr..zf) and the greenhouse
// (roof from zrr to zrf at roof height, belt line at belt). Physics in SI units.
export const MODELS = [
  { id: "marlin", name: "Snapper", brand: "varo", kind: "saloon", L: 4.66, W: 1.84, wheelR: 0.34, axle: [1.42, -1.36], track: 1.56, clear: 0.24, doors: 4,
    outline: [[2.33, 0.26], [2.35, 0.56], [2.28, 0.78], [1.95, 0.86], [1.0, 0.95], [-1.25, 0.95], [-2.18, 0.92], [-2.32, 0.82], [-2.34, 0.54], [-2.3, 0.26]],
    body: { nose: { z: 2.34, top: 0.79, lean: 0.12, round: 0.13, drop: 0.035, chin: 0.05, bowF: 0.06 }, tail: { z: -2.33, top: 0.93, lean: 0.07, round: 0.11, drop: 0.03, chin: 0.07, bowF: 0.05 }, top: [[2.22, 0.79], [1.7, 0.86], [1.0, 0.95], [-1.25, 0.95], [-1.6, 0.97], [-2.0, 0.975], [-2.26, 0.93]], bow: 0.035, tuck: 0.05, rs: 0.08, crown: 0.03 },
    cab: { zr: -1.25, zf: 1.0, zrr: -0.725, zrf: 0.245, belt: 0.95, roof: 1.44, zB: -0.12, inset: 0.17 },
    lamps: { head: [2.3, 0.66, 0.62], tail: [-2.33, 0.76, 0.66] }, seat: [0.38, 0.58, 0.1], wheelAt: [0.38, 1.02, 0.5],
    phys: { mass: 1450, power: 150, top: 52, grip: 1.0, cg: 0.52, drag: 0.36, brake: 1.0 } },
  { id: "skiff", name: "Skiff", brand: "pico", kind: "hatchback", L: 3.92, W: 1.74, wheelR: 0.31, axle: [1.22, -1.2], track: 1.48, clear: 0.22, doors: 4,
    outline: [[1.96, 0.24], [1.98, 0.54], [1.9, 0.76], [1.55, 0.84], [0.86, 0.93], [-1.62, 0.94], [-1.92, 0.9], [-1.97, 0.72], [-1.96, 0.46], [-1.92, 0.24]],
    body: { nose: { z: 1.98, top: 0.74, lean: 0.12, round: 0.19, drop: 0.035, chin: 0.05, bowF: 0.06 }, tail: { z: -1.97, top: 0.92, lean: 0.02, round: 0.1, drop: 0.02, chin: 0.06, bowF: 0.04 }, top: [[1.86, 0.74], [1.4, 0.84], [0.86, 0.93], [-1.62, 0.93], [-1.8, 0.93], [-1.95, 0.92]], bow: 0.035, tuck: 0.05, rs: 0.08, crown: 0.028 },
    cab: { zr: -1.62, zf: 0.86, zrr: -1.29, zrf: 0.065, belt: 0.93, roof: 1.51, zB: -0.28, inset: 0.15, hatch: true },
    lamps: { head: [1.95, 0.64, 0.58], tail: [-1.95, 0.78, 0.64] }, seat: [0.36, 0.56, -0.06], wheelAt: [0.36, 1.0, 0.34],
    phys: { mass: 1080, power: 90, top: 46, grip: 0.98, cg: 0.5, drag: 0.34, brake: 1.0 } },
  { id: "heron", name: "Heron", brand: "halvard", kind: "estate", L: 4.82, W: 1.84, wheelR: 0.34, axle: [1.48, -1.4], track: 1.56, clear: 0.24, doors: 4,
    outline: [[2.41, 0.26], [2.43, 0.56], [2.36, 0.78], [2.02, 0.86], [1.08, 0.95], [-2.22, 0.95], [-2.39, 0.9], [-2.42, 0.54], [-2.38, 0.26]],
    body: { nose: { z: 2.42, top: 0.8, lean: 0.12, round: 0.13, drop: 0.035, chin: 0.05, bowF: 0.06 }, tail: { z: -2.42, top: 0.94, lean: 0.03, round: 0.1, drop: 0.02, chin: 0.07, bowF: 0.04 }, top: [[2.3, 0.8], [1.75, 0.88], [1.08, 0.95], [-2.22, 0.95], [-2.39, 0.94]], bow: 0.035, tuck: 0.05, rs: 0.08, crown: 0.028 },
    cab: { zr: -2.22, zf: 1.08, zrr: -2.065, zrf: 0.455, belt: 0.95, roof: 1.525, zB: -0.06, zB2: -1.02, inset: 0.16, hatch: true },
    lamps: { head: [2.38, 0.66, 0.62], tail: [-2.41, 0.78, 0.68] }, seat: [0.38, 0.58, 0.16], wheelAt: [0.38, 1.02, 0.56],
    phys: { mass: 1560, power: 140, top: 50, grip: 0.97, cg: 0.55, drag: 0.37, brake: 1.0 } },
  { id: "tarpon", name: "Tarpon", brand: "bulwark", kind: "pickup", L: 5.2, W: 1.96, wheelR: 0.39, axle: [1.66, -1.62], track: 1.68, clear: 0.34, doors: 2,
    outline: [[2.6, 0.38], [2.62, 0.68], [2.56, 0.98], [2.15, 1.08], [1.05, 1.14], [-0.45, 1.14], [-2.56, 1.12], [-2.6, 0.92], [-2.6, 0.56], [-2.56, 0.38]],
    body: { nose: { z: 2.62, top: 1.04, lean: 0.1, round: 0.08, drop: 0.03, chin: 0.04, bowF: 0.04 }, tail: { z: -2.6, top: 1.12, lean: 0, round: 0.04, drop: 0, chin: 0.04, bowF: 0 }, top: [[2.52, 1.04], [1.8, 1.1], [1.05, 1.14], [-0.45, 1.14], [-2.6, 1.12]], bow: 0.02, tuck: 0.05, rs: 0.07, crown: 0.03 },
    cab: { zr: -0.45, zf: 1.05, zrr: -0.395, zrf: 0.51, belt: 1.14, roof: 1.76, zB: -0.42, inset: 0.15, flatBack: true },
    bed: { z0: -2.56, z1: -0.5, floor: 0.96 },   // the floor sits clear of the rear tyres at full bump (it was 4 cm over them)
    lamps: { head: [2.6, 0.86, 0.66], tail: [-2.6, 0.94, 0.78] }, seat: [0.42, 0.8, -0.05], wheelAt: [0.42, 1.2, 0.52],
    phys: { mass: 2050, power: 190, top: 47, grip: 0.92, cg: 0.72, drag: 0.46, brake: 0.95 } },
  { id: "barracuda", name: "Moray", brand: "ardent", kind: "coupe", L: 4.7, W: 1.9, wheelR: 0.35, axle: [1.45, -1.4], track: 1.62, clear: 0.2, doors: 2,
    outline: [[2.35, 0.22], [2.38, 0.48], [2.3, 0.64], [1.85, 0.76], [0.78, 0.86], [-1.55, 0.88], [-2.18, 0.86], [-2.34, 0.76], [-2.35, 0.48], [-2.3, 0.22]],
    body: { nose: { z: 2.38, top: 0.6, lean: 0.14, round: 0.192, drop: 0.03, chin: 0.04, bowF: 0.08 }, tail: { z: -2.36, top: 0.85, lean: 0.08, round: 0.12, drop: 0.02, chin: 0.08, bowF: 0.05 }, top: [[2.24, 0.6], [1.6, 0.74], [0.78, 0.86], [-1.55, 0.86], [-1.9, 0.88], [-2.28, 0.87]], bow: 0.045, tuck: 0.05, rs: 0.09, crown: 0.035 },
    cab: { zr: -1.55, zf: 0.78, zrr: -0.69, zrf: -0.055, belt: 0.86, roof: 1.26, zB: -0.62, inset: 0.19 },
    lamps: { head: [2.34, 0.56, 0.64], tail: [-2.35, 0.7, 0.7] }, seat: [0.4, 0.46, -0.33], wheelAt: [0.4, 0.88, 0.06],
    phys: { mass: 1480, power: 290, top: 66, grip: 1.12, cg: 0.46, drag: 0.32, brake: 1.15 } },
  { id: "pelican", name: "Pelican", brand: "ostra", kind: "van", L: 5.0, W: 1.98, wheelR: 0.37, axle: [1.62, -1.48], track: 1.7, clear: 0.28, doors: 2,
    outline: [[2.5, 0.3], [2.52, 0.6], [2.44, 0.9], [2.05, 1.02], [1.08, 1.08], [-0.15, 1.1], [-0.22, 1.98], [-2.38, 1.98], [-2.48, 1.84], [-2.5, 0.6], [-2.46, 0.3]],
    body: { nose: { z: 2.52, top: 0.92, lean: 0.14, round: 0.12, drop: 0.03, chin: 0.05, bowF: 0.06 }, tail: { z: -2.5, top: 1.95, lean: 0.03, round: 0.06, drop: 0.03, chin: 0.05, bowF: 0.02 }, top: [[2.38, 0.92], [1.7, 1.02], [1.08, 1.08], [-0.22, 1.98], [-2.47, 1.98]], bow: 0.03, tuck: 0.05, rs: 0.08, crown: 0.025 },
    cab: { zr: -0.22, zf: 1.08, zrr: -0.22, zrf: 0.545, belt: 1.08, roof: 1.98, zB: -0.2, inset: 0.1, flatBack: true },
    cargo: true,
    lamps: { head: [2.5, 0.78, 0.68], tail: [-2.51, 0.98, 0.84] }, seat: [0.44, 0.78, 0.0], wheelAt: [0.44, 1.18, 0.56],
    phys: { mass: 2250, power: 160, top: 40, grip: 0.9, cg: 0.85, drag: 0.55, brake: 0.9 } }
];
// three liveries: the island's police cruiser, tactical SWAT van, and cabs (their own colours, built in)
MODELS.push(Object.assign({}, MODELS[0], { id: "cruiser", name: "Safety Cruiser", livery: "police", phys: Object.assign({}, MODELS[0].phys, { power: 210, top: 60, grip: 1.08 }) }));
MODELS.push(Object.assign({}, MODELS[5], { id: "swat", name: "MKPD Tactical", livery: "swat", phys: Object.assign({}, MODELS[5].phys, { mass: 2800, power: 260, top: 52, grip: 1.02 }) }));
MODELS.push(Object.assign({}, MODELS[0], { id: "cab", name: "Keys Cab", livery: "taxi" }));
// Keep previous indices stable for traffic and existing saves.
MODELS.push(
  { id:"osprey", name:"Osprey", brand:"bulwark", kind:"SUV", L:4.93, W:1.99,
    wheelR:.398, axle:[1.54,-1.49], track:1.7, clear:.32, doors:4,
    outline:[[2.46,.34],[2.46,.87],[2.35,1.04],[1.1,1.16],[-2.22,1.16],[-2.45,1.08],[-2.45,.34]],
    body:{ nose:{z:2.46,top:1.05,lean:.09,round:.082,drop:.024,chin:.06,bowF:.034},
      tail:{z:-2.45,top:1.15,lean:.03,round:.068,drop:.02,chin:.05,bowF:.03},
      top:[[2.37,1.05],[1.9,1.11],[1.1,1.16],[-2.22,1.16],[-2.42,1.15]],bow:.024,tuck:.045,rs:.061,crown:.026 },
    cab:{zr:-2.22,zf:1.1,zrr:-1.92,zrf:.53,belt:1.16,roof:1.84,zB:-.06,zB2:-1.08,inset:.137,hatch:true},
    lamps:{head:[2.43,.87,.68],tail:[-2.44,.92,.76]},seat:[.42,.81,.14],wheelAt:[.42,1.23,.55],
    phys:{mass:2140,power:240,top:51,grip:.96,cg:.74,drag:.47,brake:1,
      handling:{drive:"awd",tcs:.75,esc:.8,drift:.4,rd:.56,lsd:.35,fz:1.34,zeta:.5,wbBias:.04,izScale:1.04,hLatScale:.62,latScale:.94,maxRoll:.21}} },
  { id:"manta", name:"Manta GT", brand:"halvard", kind:"coupe", L:4.98,W:1.94,
    wheelR:.354,axle:[1.58,-1.44],track:1.65,clear:.215,doors:2,
    outline:[[2.49,.22],[2.49,.65],[2.4,.81],[.71,.95],[-1.54,.95],[-2.42,.91],[-2.49,.22]],
    body:{ nose:{z:2.49,top:.81,lean:.08,round:.105,drop:.02,chin:.09,bowF:.056},
      tail:{z:-2.49,top:.91,lean:.07,round:.08,drop:.015,chin:.08,bowF:.047},
      top:[[2.41,.81],[1.81,.88],[.71,.95],[-1.54,.95],[-2.16,.975],[-2.42,.91]],bow:.05,tuck:.074,rs:.066,crown:.044 },
    cab:{zr:-1.54,zf:.71,zrr:-.91,zrf:.08,belt:.95,roof:1.365,zB:-.6,inset:.19},
    lamps:{head:[2.47,.675,.67],tail:[-2.48,.73,.69]},seat:[.41,.53,-.26],wheelAt:[.41,.95,.16],
    phys:{mass:1690,power:265,top:61,grip:1.035,cg:.49,drag:.39,brake:1.08,
      handling:{drive:"rwd",tcs:.22,esc:.36,drift:.88,rd:.49,lsd:.58,fz:1.59,zeta:.51,down:.12,wbBias:.02,izScale:.92,hLatScale:.6,latScale:1.08,maxRoll:.15}} }
);
// each model's own touches (buildModel) and its wheels (wheelGeometry): alloy, steel (with a hubcap), sport (fine spokes)
export const STYLE = {
  osprey: { wheel:"blackAlloy", rails:true }, manta: { wheel:"star", chrome:true },
  marlin: { wheel: "alloy", chrome: true, antenna: true }, cab: { wheel: "steel", antenna: true }, cruiser: { wheel: "steelBlack", antenna: true, spot: true },
  skiff: { wheel: "steel", hatch: true }, heron: { wheel: "alloy", rails: true, chrome: true }, tarpon: { wheel: "steel", truck: true, round: true },
  barracuda: { wheel: "sport", sport: true }, pelican: { wheel: "steel", van: true, round: true }, swat: { wheel: "steelBlack", van: true, round: true, spot: true }
};
// how common each is on the street, and the paints each comes in
export const STREET = [["marlin", 26], ["skiff", 22], ["heron", 12], ["tarpon", 12], ["barracuda", 7], ["pelican", 10], ["cab", 7], ["osprey", 10], ["manta", 6]];
export const PAINTS = {
  manta:[0x903437,0x193d47,0x263441,0xf0d9aa], osprey:[0x567462,0x212229,0xbcbaba,0x913c27],
  default: [0xC23B2A, 0x2F5D8C, 0xE8E2D6, 0x2a2a2e, 0x8a8d92, 0x3F7A4A, 0xD9A441, 0x6a2a4a, 0x7a9ab8, 0xa8a08a, 0x5a3a2a, 0xf0f0f0, 0x3a5a6a, 0x8a2a2a],
  pelican: [0xf0f0f0, 0xe8e2d6, 0xa8a08a, 0x2F5D8C, 0x3a5a3a, 0x8a8d92],
  tarpon: [0x8a2a2a, 0x2a2a2e, 0xf0f0f0, 0x3a5a3a, 0x5a3a2a, 0x2F5D8C, 0xa8a08a],
  barracuda: [0xC23B2A, 0xE0C030, 0x2a2a2e, 0x2F5D8C, 0xf0f0f0, 0x3F7A4A, 0xd96a1a]
};
