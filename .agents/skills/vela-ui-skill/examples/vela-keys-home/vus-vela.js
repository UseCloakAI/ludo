/* ============================================================================
   THE VELA KEYS — GTA 6-Faithful Browser Console UI Controller (VUS v2.2)
   - Uses the current game's verbatim audio engine (Red-Light-Riviera/lowtide/js/
     cues.js + audio.js -> window.LT) and real theme.mp3 / pause.mp3 tracks.
   - Full-Bleed Vela Keys Cartography (world.js & roads.js exact coastline)
   - Authentic Vela Keys Colors, Logos, Dusk Settings & Control Scheme
   - Tactile Black-Outlined Four-Corner HUD + Light-Frosted 3D Perspective Minimap
   ============================================================================ */

const GLYPHS = {
  ps:   { ok: "✕", back: "○", aux: "□", reset: "△", prev: "L1", next: "R1", center: "L3", view: "R3", label: "PS5" },
  xbox: { ok: "A", back: "B", aux: "X", reset: "Y", prev: "LB", next: "RB", center: "LS", view: "RS", label: "XBOX" },
  kb:   { ok: "ENTER", back: "ESC", aux: "F", reset: "R", prev: "Q", next: "E", center: "C", view: "V", label: "KB" }
};

/* ============================================================================
   1. CURRENT GAME AUDIO BRIDGE (Verbatim Red-Light-Riviera/lowtide/js/audio.js)
   ============================================================================ */
class VelaGameAudio {
  constructor() {
    this.unlocked = false;
    this.muted = false;
    this.masterPct = 100;
    this.musicPct = 70;
    this.sfxPct = 100;
    this.lowAudioOn = false;
    this.deckTheme = document.getElementById("deck-theme");
    this.deckPause = document.getElementById("deck-pause");
    this.musicWired = false;
    this.themeGain = null;
    this.pauseGain = null;
    this.musicBus = null;
  }

  get lt() {
    return window.LT || null;
  }

  async unlock() {
    const LT = this.lt;
    if (!LT) return;
    const ctx = LT.init();
    if (ctx && ctx.state === "suspended") {
      try { await ctx.resume(); } catch (_) {}
    }
    if (!this.musicWired && ctx) {
      this.musicWired = true;
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 1;
      this.musicBus.connect(ctx.destination);

      this.themeGain = ctx.createGain();
      this.themeGain.gain.value = 0.0001;
      this.themeGain.connect(this.musicBus);

      this.pauseGain = ctx.createGain();
      this.pauseGain.gain.value = 0.0001;
      this.pauseGain.connect(this.musicBus);

      if (!window.__VUS_STANDALONE__ && this.deckTheme && this.deckPause) {
        try {
          ctx.createMediaElementSource(this.deckTheme).connect(this.themeGain);
          ctx.createMediaElementSource(this.deckPause).connect(this.pauseGain);
        } catch (_) {}
      }
    }
    this.unlocked = true;
    this.applyMix();
  }

  applyMix() {
    const LT = this.lt;
    const master = this.muted ? 0 : this.masterPct;
    const music = this.muted ? 0 : this.musicPct;
    const sfx = this.muted ? 0 : this.sfxPct;
    if (LT && LT.ctx) {
      LT.mix({ master, music, sfx, voices: sfx });
      if (this.musicBus) {
        const lvl = (master / 100) * (music / 100);
        this.musicBus.gain.setTargetAtTime(Math.max(0.0001, lvl), LT.ctx.currentTime, 0.04);
      }
    }
  }

  setMuted(m) {
    this.muted = Boolean(m);
    this.applyMix();
  }

  setMasterPct(p) {
    this.masterPct = p;
    this.muted = p === 0;
    this.applyMix();
  }

  setMusicPct(p) {
    this.musicPct = p;
    this.applyMix();
  }

  setSfxPct(p) {
    this.sfxPct = p;
    this.applyMix();
  }

  setLowAudio(on) {
    this.lowAudioOn = Boolean(on);
    if (this.lt && this.lt.ctx) this.lt.lowAudio(this.lowAudioOn);
  }

  setMusicContext(screen) {
    const LT = this.lt;
    if (!LT || !LT.ctx || !this.unlocked) return;
    const t = LT.now();
    const standalone = Boolean(window.__VUS_STANDALONE__);

    // Keep the game's real coastal ocean surf running under Title / Home / HUD
    if (screen === "intro" || screen === "home" || screen === "hud") {
      if (!LT.amb.on) LT.amb.start(t, screen === "hud" ? 0.55 : 0.35);
    }

    if (standalone) {
      // Standalone HTML: use the game's own live D-minor Offshore Rhodes track from audio.js
      if (screen === "hud") {
        if (LT.music.on) LT.music.stop(t + 0.05);
      } else if (!LT.music.on) {
        LT.music.start(t + 0.02, "drop");
      }
      return;
    }

    // Live Preview server: play the current game's exact theme.mp3 & pause.mp3 tracks
    const wantTheme = screen === "intro" || screen === "home" || screen === "photo";
    const wantPause = screen === "map" || screen === "settings";

    if (wantTheme && this.deckTheme && this.deckTheme.paused) {
      this.deckTheme.play().catch(() => {});
    }
    if (wantPause && this.deckPause && this.deckPause.paused) {
      this.deckPause.play().catch(() => {});
    }

    if (this.themeGain && this.pauseGain) {
      this.themeGain.gain.setTargetAtTime(wantTheme ? 0.34 : 0.0001, t, 0.28);
      this.pauseGain.gain.setTargetAtTime(wantPause ? 0.36 : 0.0001, t, 0.28);
    }
  }

  /* ---- 1-to-1 Delegated Current-Game SFX (Red-Light-Riviera/lowtide/js/audio.js) ---- */
  move()       { if (this.unlocked && !this.muted && this.sfxPct > 0 && this.lt) this.lt.ui.move(); }
  tab()        { if (this.unlocked && !this.muted && this.sfxPct > 0 && this.lt) this.lt.ui.tab(); }
  confirm()    { if (this.unlocked && !this.muted && this.sfxPct > 0 && this.lt) this.lt.ui.select(); }
  back()       { if (this.unlocked && !this.muted && this.sfxPct > 0 && this.lt) this.lt.ui.back(); }
  error()      { if (this.unlocked && !this.muted && this.sfxPct > 0 && this.lt) this.lt.ui.error(); }

  toggle(isOn) {
    if (!this.unlocked || this.muted || this.sfxPct === 0 || !this.lt) return;
    this.lt.sfx.wheel(Boolean(isOn));
    this.lt.ui.move();
  }

  marker() {
    if (!this.unlocked || this.muted || this.sfxPct === 0 || !this.lt) return;
    this.lt.sfx.snap("set");
  }

  transition() {
    if (!this.unlocked || this.muted || this.sfxPct === 0 || !this.lt) return;
    this.lt.sfx.whoosh(undefined, 0.48, -0.35, 0.35);
    this.lt.ui.select();
  }

  introSlam() {
    if (!this.unlocked || this.muted || this.sfxPct === 0 || !this.lt) return;
    const t = this.lt.now();
    this.lt.sfx.slam(t + 0.02);
    this.lt.sfx.blink(t + 0.65, 180, 86, 0.9);
  }

  titleDrop() {
    if (!this.unlocked || this.muted || this.sfxPct === 0 || !this.lt) return;
    this.lt.sfx.hit(this.lt.now() + 0.02);
  }

  wanted(level) {
    if (!this.unlocked || this.muted || this.sfxPct === 0 || !this.lt) return;
    if (level > 0) this.lt.sfx.wantedUp(level);
    else this.lt.ui.back();
  }

  vitals() {
    if (!this.unlocked || this.muted || this.sfxPct === 0 || !this.lt) return;
    this.lt.sfx.impact("flesh", 2, 0);
  }

  hit(tier = "white") {
    if (!this.unlocked || this.muted || this.sfxPct === 0 || !this.lt) return;
    if (tier === "red") {
      this.lt.sfx.cineImpact();
    } else if (tier === "yellow") {
      this.lt.sfx.impact("flesh", 0, 0);
      this.lt.sfx.pop(0);
    } else {
      this.lt.sfx.impact("flesh", 0, 0);
    }
  }
}

const audio = new VelaGameAudio();

/* ============================================================================
   2. LIVE WEBGL TWILIGHT OCEAN SHADER (Intro / Title / Home Backdrop)
   ============================================================================ */
class TwilightOcean {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = null;
    this.running = false;
    this.t0 = performance.now();
    this.dprScale = 0.72;
    this.frameAvg = 16;
    this.lastFrame = performance.now();
    this._init();
  }

  _init() {
    if (!this.canvas) return;
    const gl = this.canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
    if (!gl) return;
    this.gl = gl;

    const vs = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
    const fs = `
      precision mediump float;
      uniform vec2 u_res;
      uniform float u_t;

      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f*f*(3. - 2.*f);
        return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x),
                   mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y);
      }

      void main(){
        vec2 uv = gl_FragCoord.xy / u_res;
        float horiz = 0.455;
        vec3 col;

        if (uv.y >= horiz) {
          float sy = (uv.y - horiz) / (1.0 - horiz);
          vec3 zenith = vec3(0.07, 0.08, 0.19);   // #121230 deep dusk
          vec3 mid    = vec3(0.23, 0.13, 0.32);   // #3B2150 Vela dusk plum
          vec3 glow   = vec3(0.94, 0.45, 0.34);   // #F07257 coral sunset horizon
          col = mix(glow, mid, smoothstep(0.0, 0.40, sy));
          col = mix(col, zenith, smoothstep(0.28, 1.0, sy));

          // Soft sunset cloud bands
          float c = noise(vec2(uv.x * 3.8 + u_t * 0.012, sy * 6.5));
          float c2 = noise(vec2(uv.x * 7.5 - u_t * 0.008, sy * 11.0));
          float clouds = smoothstep(0.46, 0.82, c * 0.65 + c2 * 0.35) * (1.0 - smoothstep(0.55, 0.95, sy));
          col += vec3(0.32, 0.16, 0.14) * clouds * 0.50;

          // Warm golden-coral sun haze off-right
          float sunD = length(vec2((uv.x - 0.62) * (u_res.x / u_res.y), sy - 0.04));
          col += vec3(1.0, 0.72, 0.42) * exp(-sunD * 3.2) * 0.46;
        } else {
          float wy = (horiz - uv.y) / horiz;
          float z = 1.0 / (wy + 0.045);
          vec2 wp = vec2((uv.x - 0.5) * z * 0.85, z * 0.35 - u_t * 0.52);
          float w1 = noise(wp * 2.2) - 0.5;
          float w2 = noise(wp * 5.6 + vec2(u_t * 0.28, -u_t * 0.18)) - 0.5;
          float wave = w1 * 0.6 + w2 * 0.4;

          vec3 deepWater = vec3(0.043, 0.118, 0.176); // #0B1E2D Atlantic Night
          vec3 nearHoriz = vec3(0.24, 0.14, 0.26);
          col = mix(nearHoriz, deepWater, smoothstep(0.0, 0.68, wy));

          // Warm Sunset Gold & Coral shimmer path over deep Atlantic swells
          float shimmer = exp(-abs(uv.x - 0.62 + wave * 0.09) * 7.5);
          float glint = smoothstep(0.16, 0.46, wave + 0.26) * shimmer * (1.0 - wy * 0.65);
          col += vec3(1.0, 0.80, 0.45) * glint * 0.68;
          col += vec3(0.10, 0.48, 0.46) * smoothstep(0.08, 0.38, -wave) * (0.28 * (1.0 - wy));
        }

        // Crisp distant dark island silhouette line on horizon
        float sil = smoothstep(0.008, 0.0, abs(uv.y - horiz)) *
                    smoothstep(0.18, 0.78, noise(vec2(uv.x * 16.0, 2.0)));
        col = mix(col, vec3(0.08, 0.09, 0.16), sil * 0.62);

        gl_FragColor = vec4(col, 1.0);
      }
    `;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.uRes = gl.getUniformLocation(prog, "u_res");
    this.uT = gl.getUniformLocation(prog, "u_t");
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    if (!this.gl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * this.dprScale;
    this.canvas.width = Math.max(320, Math.floor(window.innerWidth * dpr));
    this.canvas.height = Math.max(180, Math.floor(window.innerHeight * dpr));
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  setRunning(on) {
    if (on && !this.running) {
      this.running = true;
      this.lastFrame = performance.now();
      requestAnimationFrame((t) => this._tick(t));
    } else if (!on) {
      this.running = false;
    }
  }

  _tick(now) {
    if (!this.running || !this.gl || document.body.classList.contains("low-ui")) {
      this.running = false;
      return;
    }
    const dt = now - this.lastFrame;
    this.lastFrame = now;
    this.frameAvg = this.frameAvg * 0.94 + dt * 0.06;
    if (this.frameAvg > 28 && this.dprScale > 0.42) {
      this.dprScale *= 0.78;
      this.resize();
      this.frameAvg = 16;
    }

    const sec = (now - this.t0) * 0.001;
    this.gl.uniform2f(this.uRes, this.canvas.width, this.canvas.height);
    this.gl.uniform1f(this.uT, sec);
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);
    requestAnimationFrame((t) => this._tick(t));
  }
}

/* ============================================================================
   3. VELA KEYS AUTHENTIC WORLD DATA (Ported from world.js & roads.js)
   ============================================================================ */
const promenade = (x) => 302 + 8 * Math.sin(x * 0.0075 + 0.5) + 3 * Math.sin(x * 0.021 + 1.7);
const MARINA = { x0: 192, x1: 342, z0: 204 };
const PIER = { x0: 36, x1: 48, z0: promenade(42) - 2, z1: 520 };
const BRIDGE = { x0: 398, x1: 685, zc: -150 };

function buildVelaIslandOutline() {
  const P = [];
  const north = (x) => -386 + 10 * Math.sin(x * 0.016 + 1.0) + 6 * Math.sin(x * 0.041);
  const east = (z) => 414 + 8 * Math.sin(z * 0.014 + 2.0) + 4 * Math.sin(z * 0.044);
  for (let x = -422; x <= 416; x += 14) P.push([x, north(x)]);
  for (let z = north(416) + 12; z < promenade(416) - 2; z += 14) P.push([east(z), z]);
  for (let x = 416; x > MARINA.x1; x -= 10) P.push([x, promenade(x)]);
  P.push([MARINA.x1, promenade(MARINA.x1)]);
  P.push([MARINA.x1, MARINA.z0]);
  P.push([MARINA.x0, MARINA.z0]);
  P.push([MARINA.x0, promenade(MARINA.x0)]);
  for (let x = MARINA.x0 - 10; x >= -422; x -= 10) P.push([x, promenade(x)]);
  for (let z = promenade(-422) - 12; z > north(-422); z -= 22) P.push([-422, z]);
  return P;
}

const VELA_OUTLINE = buildVelaIslandOutline();

const VELA_ARTERIES = [
  // Tideline Avenue (south coast)
  [[-390, promenade(-390) - 10], [-270, promenade(-270) - 10], [-175, promenade(-175) - 10], [-40, promenade(-40) - 10], [42, promenade(42) - 10], [162, promenade(162) - 10]],
  // Marina Quay Drive wrapping carved Marina Basin
  [[162, promenade(162) - 10], [166, 240], [168, 190], [218, 184], [268, 186], [318, 186], [365, 192], [368, 240], [368, promenade(368) - 10]],
  // Harbor Road (west port)
  [[-270, promenade(-270) - 10], [-282, 215], [-276, 140], [-264, 75], [-268, 12], [-278, -60], [-272, -130], [-270, -230], [-284, -330]],
  // North Shore Drive & East Shore Road
  [[-284, -330], [-220, -346], [-155, -352], [-72, -360], [10, -360], [88, -360], [165, -352], [260, -346], [348, -330], [368, -245], [374, -150], [381, -106], [383, -62], [384, -14], [378, 35], [376, 118], [365, 192]],
  // Ashby Boulevard (North-South Central Spine through Palm Square)
  [[10, -360], [10, -210], [10, -10], [10, 38], [10, 150], [42, promenade(42) - 10]],
  // Crosstown Boulevard (West Port -> Palm Square -> Bellwether -> Mainland Viaduct)
  [[-395, 14], [-268, 12], [-135, 14], [-14, 14]],
  [[34, 14], [155, 8], [260, -22], [383, -62]],
  // Midtown Causeway -> Mainland Viaduct Bridge
  [[-272, -130], [-140, -142], [10, -150], [180, -150], [374, -150], [685, -150]],
  // Downtown Upper Cross
  [[-155, -352], [-148, -220], [10, -210], [165, -215], [368, -245]]
];

const VELA_STREETS = [
  [[-395, -126], [-272, -130]],
  [[-395, -245], [-396, -185], [-395, -126]],
  [[-284, -330], [-342, -290], [-395, -245]],
  [[-175, promenade(-175) - 10], [-168, 150], [-158, 14], [-148, -142]],
  [[-40, promenade(-40) - 10], [-48, 150], [-44, 14], [-40, -148], [-38, -280]],
  [[162, promenade(162) - 10], [158, 95], [155, 8], [162, -150], [165, -352]],
  [[268, 186], [270, 70], [260, -22], [266, -150], [268, -270]],
  [[-276, 140], [-168, 150], [-48, 150], [10, 150], [158, 150]],
  [[-278, -60], [-152, -62], [10, -64], [158, -66], [264, -70], [381, -62]],
  [[-150, -282], [10, -282], [165, -282], [356, -282]]
];

const VELA_POIS = [
  {
    id: "ruelas",
    name: "RUELAS BAIT & ICE",
    desc: "End-of-pier bait shack and ice locker at the southern tip of Tideline Pier.",
    cat: "DOCKS", sub: "BAIT & TACKLE", filter: "docks",
    x: 42, z: 486, dist: "0.18 mi", glyph: "anchor",
    route: [[-86, 294], [-40, 296], [42, 294], [42, 486]]
  },
  {
    id: "velvet",
    name: "CLUB VELVET",
    desc: "Late-night waterfront lounge off Tideline Avenue. Live sets past midnight.",
    cat: "NIGHTLIFE", sub: "LOUNGE", filter: "nightlife",
    x: -18, z: 274, dist: "0.09 mi", glyph: "glass",
    route: [[-86, 294], [-40, 296], [-18, 274]]
  },
  {
    id: "marina",
    name: "MARLOWE MARINA",
    desc: "Carved southeast basin with fuel slips, dry racks, and moored day cruisers.",
    cat: "DOCKS", sub: "MARINA BASIN", filter: "docks",
    x: 268, z: 224, dist: "0.42 mi", glyph: "anchor",
    route: [[-86, 294], [-40, 296], [42, 294], [162, 292], [168, 190], [268, 186], [268, 224]]
  },
  {
    id: "guns",
    name: "KEYS GUN & TACKLE",
    desc: "Licensed firearms counter and offshore charter gear west of Palm Square.",
    cat: "WEAPONS", sub: "AMMO & GEAR", filter: "weapons",
    x: -102, z: 148, dist: "0.24 mi", glyph: "gun",
    route: [[-86, 294], [-170, 294], [-168, 150], [-102, 148]]
  },
  {
    id: "chopshop",
    name: "SALT LINE CHOP SHOP",
    desc: "Repaints, plates, and quiet engine swaps behind the Port Salt freighter slips.",
    cat: "VEHICLES", sub: "GARAGE", filter: "vehicles",
    x: -332, z: -128, dist: "0.61 mi", glyph: "car",
    route: [[-86, 294], [-270, 294], [-276, 140], [-268, 12], [-272, -130], [-332, -128]]
  },
  {
    id: "ashby",
    name: "ASHBY TIDEWATER",
    desc: "Art-deco glass tower anchoring Downtown and Marlowe County financial offices.",
    cat: "JOBS", sub: "HEIST TARGET", filter: "cash",
    x: 16, z: -212, dist: "0.55 mi", glyph: "dollar",
    route: [[-86, 294], [-40, 296], [10, 150], [10, 38], [10, -210], [16, -212]]
  },
  {
    id: "seagrape",
    name: "SEAGRAPE MOTOR INN",
    desc: "Low-rise roadside motel along Tideline Avenue. Cash rooms, back-alley parking.",
    cat: "SAFEHOUSE", sub: "MOTEL", filter: "safehouse",
    x: -134, z: 278, dist: "0.06 mi", glyph: "home",
    route: [[-86, 294], [-134, 278]]
  },
  {
    id: "bellwether",
    name: "BELLWETHER HOUSE",
    desc: "Hollis Vane's hillside residence overlooking Marlowe Marina and the east channel.",
    cat: "SAFEHOUSE", sub: "RESIDENCE", filter: "safehouse",
    x: 274, z: -18, dist: "0.52 mi", glyph: "home",
    route: [[-86, 294], [-40, 296], [10, 150], [10, 14], [155, 8], [260, -22], [274, -18]]
  },
  {
    id: "pd",
    name: "VELA KEYS PD",
    desc: "Marlowe County precinct and impound lot off Ashby Boulevard.",
    cat: "LAW", sub: "PRECINCT", filter: "law",
    x: 48, z: -182, dist: "0.49 mi", glyph: "shield",
    route: [[-86, 294], [-40, 296], [10, 150], [10, 14], [10, -150], [48, -182]]
  },
  {
    id: "hospital",
    name: "MARLOWE GENERAL",
    desc: "County emergency center and trauma wing serving Midtown and Port Salt.",
    cat: "MEDICAL", sub: "HOSPITAL", filter: "law",
    x: -135, z: 32, dist: "0.31 mi", glyph: "shield",
    route: [[-86, 294], [-170, 294], [-168, 150], [-158, 14], [-135, 32]]
  }
];

const VELA_PLAYER_POS = { x: -86, z: 294 };

/* ============================================================================
   4. FULL-BLEED INTERACTIVE MAP RENDERER (image_2.png Exact Style)
   ============================================================================ */
class VelaMapRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.cx = 22;
    this.cz = 212;
    this.zoom = 1.05;
    this.is3D = true;
    this.canvas.classList.add("is-3d");
    this.filter = "all";
    this.selectedId = "ruelas";
    this.waypointId = "ruelas";
    this.customMarkers = [];
    this.dragging = false;
    this.dragStart = null;
    this.buildings = this._generateBuildings();
    this._bindEvents();
  }

  _generateBuildings() {
    const blocks = [];
    let seed = 90210;
    const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    for (let i = 0; i < 420; i++) {
      const x = -395 + rand() * 785;
      const z = -348 + rand() * 628;
      // Exclude Marina Basin, Central Park, Palm Square, beach
      if (x > MARINA.x0 - 14 && x < MARINA.x1 + 14 && z > MARINA.z0 - 14) continue;
      if (x > -246 && x < -152 && z > -326 && z < -180) continue;
      if (Math.hypot(x - 10, z - 14) < 38) continue;
      if (z > promenade(x) - 18) continue;
      const w = 12 + rand() * 24;
      const h = 10 + rand() * 22;
      blocks.push({ x, z, w, h });
    }
    return blocks;
  }

  _bindEvents() {
    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => {
      if (state.screen !== "map" || state.mapTab !== "map") return;
      this.dragging = true;
      this.dragMoved = false;
      this.dragStart = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove", (e) => {
      if (!this.dragging || !this.dragStart) return;
      const dx = e.clientX - this.dragStart.x;
      const dy = e.clientY - this.dragStart.y;
      if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
      const scale = this._scale();
      this.cx = Math.max(-440, Math.min(480, this.dragStart.cx - dx / scale));
      this.cz = Math.max(-360, Math.min(460, this.dragStart.cz - dy / scale));
      this.draw();
    });
    c.addEventListener("pointerup", (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      if (!this.dragMoved) this._handleClick(e.clientX, e.clientY);
    });
    c.addEventListener("wheel", (e) => {
      if (state.screen !== "map" || state.mapTab !== "map") return;
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.90 : 1.11;
      this.zoom = Math.max(0.55, Math.min(2.2, this.zoom * factor));
      this.draw();
    }, { passive: false });
  }

  _scale() {
    return (Math.min(this.canvas.width, this.canvas.height) / 960) * this.zoom;
  }

  worldToScreen(wx, wz) {
    const s = this._scale();
    return [
      this.canvas.width * 0.48 + (wx - this.cx) * s,
      this.canvas.height * 0.50 + (wz - this.cz) * s
    ];
  }

  screenToWorld(sx, sy) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const s = this._scale();
    return [
      this.cx + (sx * dpr - this.canvas.width * 0.48) / s,
      this.cz + (sy * dpr - this.canvas.height * 0.50) / s
    ];
  }

  _handleClick(clientX, clientY) {
    audio.unlock();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = clientX * dpr;
    const py = clientY * dpr;

    let hit = null;
    let best = 36 * dpr;
    for (const poi of VELA_POIS) {
      if (this.filter !== "all" && this.filter !== "player" && poi.filter !== this.filter) continue;
      const [sx, sy] = this.worldToScreen(poi.x, poi.z);
      const d = Math.hypot(px - sx, py - sy);
      if (d < best) { best = d; hit = poi; }
    }
    if (hit) {
      this.selectedId = hit.id;
      this.waypointId = hit.id;
      audio.marker();
      this.draw();
    }
  }

  recenter() {
    this.cx = 22;
    this.cz = 212;
    this.zoom = 1.05;
    audio.move();
    this.draw();
  }

  toggle3D() {
    this.is3D = !this.is3D;
    this.canvas.classList.toggle("is-3d", this.is3D);
    const lbl = document.getElementById("map-view-label");
    if (lbl) lbl.textContent = this.is3D ? "2D VIEW" : "3D VIEW";
    audio.toggle(this.is3D);
    this.draw();
  }

  addCustomMarker() {
    this.customMarkers.push({ x: this.cx + 12, z: this.cz - 12 });
    if (this.customMarkers.length > 6) this.customMarkers.shift();
    audio.marker();
    this.draw();
  }

  setWaypointSelected() {
    this.waypointId = this.selectedId;
    audio.confirm();
    this.draw();
  }

  setFilter(f) {
    this.filter = f;
    if (f === "player") {
      this.cx = VELA_PLAYER_POS.x + 40;
      this.cz = VELA_PLAYER_POS.z - 20;
      this.zoom = 1.25;
    } else if (f !== "all") {
      const first = VELA_POIS.find(p => p.filter === f);
      if (first) {
        this.selectedId = first.id;
        this.waypointId = first.id;
      }
    }
    audio.move();
    this.draw();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(640, Math.floor(window.innerWidth * dpr));
    this.canvas.height = Math.max(400, Math.floor(window.innerHeight * dpr));
    if (state.screen === "map") this.draw();
  }

  draw() {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const s = this._scale();

    // 1. Vela Keys Offshore Ocean (#0E3048 from lowtide/index.html)
    ctx.fillStyle = "#0E3048";
    ctx.fillRect(0, 0, W, H);

    // 2. Soft coastal reef bathymetric shoals around the island
    const drawPoly = (pts) => {
      ctx.beginPath();
      pts.forEach(([x, z], i) => {
        const [sx, sy] = this.worldToScreen(x, z);
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
    };

    ctx.save();
    ctx.lineJoin = "round";
    drawPoly(VELA_OUTLINE);
    ctx.strokeStyle = "#133F5C";
    ctx.lineWidth = 175 * s;
    ctx.stroke();
    ctx.strokeStyle = "#1A5272";
    ctx.lineWidth = 74 * s;
    ctx.stroke();

    // Organic emerald satellite cays off west & southeast coast
    const cays = [
      [[-560, 80], [-515, 48], [-495, 92], [-530, 148], [-575, 132]],
      [[-535, -180], [-498, -210], [-480, -172], [-512, -140]],
      [[480, 260], [528, 224], [546, 276], [506, 338], [468, 312]],
      [[190, 440], [238, 424], [255, 460], [202, 476]]
    ];
    for (const cay of cays) {
      drawPoly(cay);
      ctx.strokeStyle = "#164A68";
      ctx.lineWidth = 42 * s;
      ctx.stroke();
      ctx.fillStyle = "#16634D";
      ctx.fill();
    }
    ctx.restore();

    // 3. Vela Keys Landmass (#0B1E2D Atlantic Night)
    ctx.save();
    drawPoly(VELA_OUTLINE);
    ctx.fillStyle = "#0B1E2D";
    ctx.fill();
    ctx.strokeStyle = "#1C3C52";
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
    ctx.clip();

    // 4. Tideline Beach warm sand strip along south shore (Vela Keys --sand muted for map)
    ctx.beginPath();
    for (let x = -420; x <= 192; x += 12) {
      const [sx, sy] = this.worldToScreen(x, promenade(x) - 2);
      if (x === -420) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    for (let x = 192; x >= -420; x -= 12) {
      const [sx, sy] = this.worldToScreen(x, promenade(x) + 34);
      ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = "#6F644C";
    ctx.fill();

    // 5. Coastal Emerald Parks (Marlowe Central Park + Palm Square)
    const [cpX, cpY] = this.worldToScreen(-246, -325);
    ctx.fillStyle = "#16634D";
    ctx.fillRect(cpX, cpY, 94 * s, 143 * s);

    const [psX, psY] = this.worldToScreen(10, 14);
    ctx.beginPath();
    ctx.arc(psX, psY, 22 * s, 0, Math.PI * 2);
    ctx.fillStyle = "#16634D";
    ctx.fill();

    // 6. Deterministic City Building Footprints (#132C40)
    ctx.fillStyle = "#132C40";
    for (const b of this.buildings) {
      const [bx, by] = this.worldToScreen(b.x, b.z);
      ctx.fillRect(bx, by, b.w * s, b.h * s);
    }

    // 7. Secondary local street grid (#1C3E56)
    ctx.strokeStyle = "#1E4159";
    ctx.lineWidth = Math.max(1.2, 4.5 * s);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const line of VELA_STREETS) {
      ctx.beginPath();
      line.forEach(([x, z], i) => {
        const [sx, sy] = this.worldToScreen(x, z);
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
    }

    // 8. Crisp Salt-Sand Arterial Avenues (#B9C0C6)
    ctx.strokeStyle = "#B9C0C6";
    ctx.lineWidth = Math.max(2.2, 8.2 * s);
    for (const line of VELA_ARTERIES) {
      ctx.beginPath();
      line.forEach(([x, z], i) => {
        const [sx, sy] = this.worldToScreen(x, z);
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
    }

    // Palm Square roundabout ring
    ctx.beginPath();
    ctx.arc(psX, psY, 26 * s, 0, Math.PI * 2);
    ctx.strokeStyle = "#B9C0C6";
    ctx.lineWidth = Math.max(2, 7.5 * s);
    ctx.stroke();
    ctx.restore();

    // 9. Outside-clip structures: 220m Tideline Pier + Mainland Viaduct Bridge + Marina Finger Slips
    const [p0x, p0y] = this.worldToScreen(PIER.x0, PIER.z0);
    ctx.fillStyle = "#9BA5AC";
    ctx.fillRect(p0x, p0y, (PIER.x1 - PIER.x0) * s, (PIER.z1 - PIER.z0) * s);

    // Mainland Viaduct Bridge stretching east
    const [br0x, br0y] = this.worldToScreen(BRIDGE.x0, BRIDGE.zc);
    const [br1x, br1y] = this.worldToScreen(BRIDGE.x1, BRIDGE.zc);
    ctx.strokeStyle = "#B9C0C6";
    ctx.lineWidth = Math.max(3, 12 * s);
    ctx.beginPath();
    ctx.moveTo(br0x, br0y);
    ctx.lineTo(br1x, br1y);
    ctx.stroke();

    // Marina Basin finger piers
    ctx.strokeStyle = "#5B788E";
    ctx.lineWidth = Math.max(1.2, 3.2 * s);
    for (let mx = MARINA.x0 + 22; mx < MARINA.x1 - 12; mx += 28) {
      const [fx, fy] = this.worldToScreen(mx, MARINA.z0);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx, fy + 48 * s);
      ctx.stroke();
    }

    // 10. Active Vela Tide Teal GPS Route (#19C3B1)
    const activePoi = VELA_POIS.find(p => p.id === this.waypointId) || VELA_POIS[0];
    if (activePoi && activePoi.route) {
      ctx.save();
      ctx.strokeStyle = "#19C3B1";
      ctx.lineWidth = Math.max(3, 5.2 * dpr);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      activePoi.route.forEach(([x, z], i) => {
        const [sx, sy] = this.worldToScreen(x, z);
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 11. Custom user markers (Sunset Gold)
    for (const m of this.customMarkers) {
      const [mx, my] = this.worldToScreen(m.x, m.z);
      ctx.beginPath();
      ctx.arc(mx, my, 6 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = "#FFD36E";
      ctx.fill();
      ctx.strokeStyle = "#0B1E2D";
      ctx.lineWidth = 2 * dpr;
      ctx.stroke();
    }

    // 12. Player Arrow Marker (white chevron in Atlantic Night circle)
    const [plx, ply] = this.worldToScreen(VELA_PLAYER_POS.x, VELA_PLAYER_POS.z);
    ctx.save();
    ctx.beginPath();
    ctx.arc(plx, ply, 8 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = "#0B1E2D";
    ctx.fill();
    ctx.strokeStyle = "#F7F2EA";
    ctx.lineWidth = 1.6 * dpr;
    ctx.stroke();
    ctx.fillStyle = "#F7F2EA";
    ctx.beginPath();
    ctx.moveTo(plx, ply - 4.5 * dpr);
    ctx.lineTo(plx + 4 * dpr, ply + 3.8 * dpr);
    ctx.lineTo(plx, ply + 1.8 * dpr);
    ctx.lineTo(plx - 4 * dpr, ply + 3.8 * dpr);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 13. POI Blips + Selected Double-Bracket Target Ring & Distance
    const selPoi = VELA_POIS.find(p => p.id === this.selectedId) || VELA_POIS[0];
    for (const poi of VELA_POIS) {
      if (this.filter !== "all" && this.filter !== "player" && poi.filter !== this.filter) continue;
      const [sx, sy] = this.worldToScreen(poi.x, poi.z);
      const isDest = poi.id === this.waypointId;
      const isSel = poi.id === this.selectedId;

      ctx.save();
      // Active destination Sunset Coral circle + Tide Teal halo
      if (isDest) {
        ctx.beginPath();
        ctx.arc(sx, sy, 18 * dpr, 0, Math.PI * 2);
        ctx.strokeStyle = "#19C3B1";
        ctx.lineWidth = 2.2 * dpr;
        ctx.setLineDash([7 * dpr, 5 * dpr]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(sx, sy, 12.5 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = "#FF6B4A";
        ctx.fill();
        ctx.strokeStyle = "#0B1E2D";
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, 9.5 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = "#F7F2EA";
        ctx.fill();
        ctx.strokeStyle = "#0B1E2D";
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();
      }

      // Crisp inner symbol
      ctx.fillStyle = "#0B1E2D";
      ctx.font = `700 ${11 * dpr}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const sym = { anchor: "⚓", glass: "✦", gun: "▪", car: "▲", dollar: "$", home: "⌂", shield: "★" }[poi.glyph] || "•";
      ctx.fillText(sym, sx, sy + 0.5 * dpr);

      // Selected white parentheses target ring + distance beneath
      if (isSel) {
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.arc(sx, sy, 23 * dpr, -0.65, 0.65);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sx, sy, 23 * dpr, Math.PI - 0.65, Math.PI + 0.65);
        ctx.stroke();

        ctx.font = `700 ${13 * dpr}px "Barlow Condensed", sans-serif`;
        ctx.fillStyle = "#FFFFFF";
        ctx.strokeStyle = "#0E1019";
        ctx.lineWidth = 3 * dpr;
        ctx.strokeText(poi.dist, sx, sy + 35 * dpr);
        ctx.fillText(poi.dist, sx, sy + 35 * dpr);
      }
      ctx.restore();
    }

    // 14. Position Sharp 0px Floating POI Card cleanly beside selected POI
    const card = document.getElementById("map-poi-card");
    if (card && selPoi) {
      const [sx, sy] = this.worldToScreen(selPoi.x, selPoi.z);
      const cssX = sx / dpr;
      const cssY = sy / dpr;
      let left = cssX + 36;
      let top = cssY - 46;
      if (left + 300 > window.innerWidth - 20) left = cssX - 324;
      left = Math.max(70, Math.min(window.innerWidth - 310, left));
      top = Math.max(66, Math.min(window.innerHeight - 165, top));
      card.style.left = `${Math.round(left)}px`;
      card.style.top = `${Math.round(top)}px`;
      document.getElementById("poi-card-title").textContent = selPoi.name;
      document.getElementById("poi-card-desc").textContent = selPoi.desc;
      document.getElementById("poi-card-cat").textContent = selPoi.cat;
      document.getElementById("poi-card-sub").textContent = selPoi.sub;
    }
  }
}

/* ============================================================================
   5. SUNSET-PLUM SETTINGS DATA (Control Scheme + 7 Authentic Hairline Tabs)
   ============================================================================ */
const CONTROL_SCHEMES = ["Default", "Standard FPS", "Classic"];
const CONTROL_PREVIEW_MODES = [
  {
    id: "onfoot", label: "On Foot", title: "ON FOOT",
    left: [
      ["MAP", "TOUCH"], ["LOADOUT", "L1"], ["AIM / INTERACT", "L2"],
      ["VELA PHONE", "D-UP"], ["RADIO MENU", "D-L"], ["QUICK NAVIGATION", "D-R"],
      ["PARTNER MENU", "D-DN"], ["RUN", "L3"], ["MOVE", "L"]
    ],
    right: [
      ["PAUSE", "OPT"], ["COVER", "R1"], ["SHOOT", "R2"],
      ["INTERACT", "△"], ["MELEE", "□"], ["REST", "○"],
      ["JUMP / CLIMB", "✕"], ["LOOK BEHIND", "R3"], ["LOOK", "R"]
    ]
  },
  {
    id: "aiming", label: "Aiming", title: "AIMING",
    left: [
      ["MAP", "TOUCH"], ["SHOULDER SWAP", "L1"], ["HOLD TO AIM", "L2"],
      ["FLASHLIGHT", "D-UP"], ["FIRE MODE", "D-L"], ["PING TARGET", "D-R"],
      ["FOCUS MODE", "L3"], ["STRAFE", "L"]
    ],
    right: [
      ["PAUSE", "OPT"], ["THROW ITEM", "R1"], ["FIRE WEAPON", "R2"],
      ["RELOAD", "□"], ["DODGE ROLL", "✕"], ["CANCEL AIM", "○"],
      ["ZOOM SCOPE", "R3"], ["AIM RETICLE", "R"]
    ]
  },
  {
    id: "melee", label: "Melee", title: "MELEE",
    left: [
      ["MAP", "TOUCH"], ["LOCK TARGET", "L2"], ["EQUIP UNARMED", "L1"],
      ["TAUNT", "D-UP"], ["STANCE", "L3"], ["FOOTWORK", "L"]
    ],
    right: [
      ["PAUSE", "OPT"], ["GRAPPLE", "R1"], ["HEAVY STRIKE", "R2"],
      ["COUNTER / DODGE", "✕"], ["LIGHT STRIKE", "□"], ["BLOCK", "○"],
      ["CAMERA", "R"]
    ]
  },
  {
    id: "vehicles", label: "Land / Water Vehicles", title: "LAND / WATER VEHICLES",
    left: [
      ["MAP", "TOUCH"], ["DRIVE-BY AIM", "L1"], ["BRAKE / REVERSE", "L2"],
      ["VELA PHONE", "D-UP"], ["RADIO STATION", "D-L"], ["HEADLIGHTS", "D-R"],
      ["HORN", "L3"], ["STEER", "L"]
    ],
    right: [
      ["PAUSE", "OPT"], ["HANDBRAKE", "R1"], ["ACCELERATE", "R2"],
      ["ENTER / EXIT", "△"], ["CHANGE WEAPON", "□"], ["CINEMATIC CAM", "○"],
      ["DUCK", "✕"], ["LOOK BEHIND", "R3"], ["LOOK", "R"]
    ]
  },
  {
    id: "aircraft", label: "Aircraft", title: "AIRCRAFT",
    left: [
      ["MAP", "TOUCH"], ["YAW LEFT", "L1"], ["DECELERATE", "L2"],
      ["LANDING GEAR", "L3"], ["PITCH / ROLL", "L"]
    ],
    right: [
      ["PAUSE", "OPT"], ["YAW RIGHT", "R1"], ["THROTTLE UP", "R2"],
      ["EXIT AIRCRAFT", "△"], ["COUNTERMEASURES", "□"], ["FIRE", "✕"],
      ["LOOK", "R"]
    ]
  },
  {
    id: "bicycle", label: "Bicycle", title: "BICYCLE",
    left: [
      ["MAP", "TOUCH"], ["FRONT BRAKE", "L2"], ["BELL", "L3"], ["STEER", "L"]
    ],
    right: [
      ["PAUSE", "OPT"], ["BUNNY HOP", "R1"], ["PEDAL", "✕"],
      ["DISMOUNT", "△"], ["REAR BRAKE", "R2"], ["LOOK", "R"]
    ]
  }
];

const SETTINGS_SCHEMA = {
  controller: [
    { head: "INPUT & VIBRATION" },
    { id: "ctrl_vib", label: "Controller Vibration", type: "toggle", value: true },
    { id: "ctrl_triggers", label: "Adaptive Trigger Resistance", type: "cycle", options: ["Off", "Light", "Standard"], index: 2 },
    { id: "ctrl_deadzone", label: "Stick Deadzone", type: "cycle", options: ["Narrow", "Default", "Wide"], index: 1 },
    { id: "ctrl_glyphs", label: "Prompt Icons", type: "cycle", options: ["PlayStation", "Xbox", "Keyboard"], index: 0, onChange: (i) => setInputMode(["ps", "xbox", "kb"][i]) },
    { head: "SENSITIVITY" },
    { id: "ctrl_look", label: "Look Sensitivity", type: "cycle", options: ["Low", "Default", "Fast", "Max"], index: 1 },
    { id: "ctrl_aim", label: "Aim Assist Strength", type: "cycle", options: ["Free Aim", "Partial", "Full"], index: 1 }
  ],
  gameplay: [
    { head: "COMBAT & TRAVERSAL" },
    { id: "gp_cover", label: "Auto-Snap to Cover", type: "toggle", value: true },
    { id: "gp_sprint", label: "Hold to Sprint", type: "toggle", value: false },
    { id: "gp_aim_mode", label: "Targeting Mode", type: "cycle", options: ["Free Aim", "Assisted Partial", "Assisted Full"], index: 1 },
    { id: "gp_hit", label: "Combat Hitmarkers", type: "toggle", value: true },
    { head: "WORLD & DISPATCH" },
    { id: "gp_gps", label: "Voice GPS Guidance", type: "toggle", value: true },
    { id: "gp_autosave", label: "Cloud Autosave", type: "toggle", value: true }
  ],
  display: [
    { head: "GRAPHICS & CHROMEBOOK" },
    { id: "disp_lowui", label: "Chromebook Lite Mode", type: "toggle", value: false, onChange: (v) => setLowUI(v) },
    { id: "disp_grain", label: "Coastal Film Grain", type: "toggle", value: true, onChange: (v) => { document.getElementById("world-grain").style.display = v ? "" : "none"; } },
    { id: "disp_fps", label: "Frame Pacing Target", type: "cycle", options: ["Adaptive", "30 FPS Lock", "60 FPS"], index: 0 },
    { id: "disp_bright", label: "Twilight Gamma", type: "cycle", options: ["Moody", "Balanced", "Bright"], index: 1 },
    { head: "SAFE ZONE" },
    { id: "disp_hudscale", label: "HUD Safe Margin", type: "cycle", options: ["Edge", "Default", "TV Safe"], index: 1 }
  ],
  ui: [
    { head: "MINIMAP & RADAR" },
    { id: "ui_mm_3d", label: "Minimap Perspective", type: "cycle", options: ["3D Tilted", "2D Flat"], index: 0, onChange: (i) => { minimap.set3D(i === 0); } },
    { id: "ui_map_blip", label: "Map Blip Size", type: "cycle", options: ["Default", "Large"], index: 0 },
    { id: "ui_mm_blip", label: "Minimap Blip Size", type: "cycle", options: ["Default", "Large"], index: 0 },
    { id: "ui_marker", label: "In-World Marker Size", type: "cycle", options: ["Default", "Large"], index: 0 },
    { head: "SUBTITLES & CAPTIONS" },
    { id: "ui_subs", label: "Subtitles", type: "cycle", options: ["Off", "Mission Only", "Always"], index: 1, onChange: () => updateSubtitlePreview() },
    { id: "ui_cc", label: "Closed Captions", type: "cycle", options: ["Off", "SFX Only", "Dialogue", "Full"], index: 0 },
    { id: "ui_sub_size", label: "Size", type: "cycle", options: ["Small", "Medium", "Large"], index: 0, onChange: () => updateSubtitlePreview() },
    { id: "ui_speaker", label: "Speaker Names", type: "toggle", value: false, onChange: () => updateSubtitlePreview() },
    { id: "ui_sub_bg", label: "Background", type: "cycle", options: ["Off", "Translucent", "Opaque"], index: 0, onChange: () => updateSubtitlePreview() }
  ],
  camera: [
    { head: "ON FOOT & VEHICLE" },
    { id: "cam_fov", label: "Field of View", type: "cycle", options: ["Narrow", "Default", "Wide"], index: 1 },
    { id: "cam_veh", label: "Vehicle Camera Height", type: "cycle", options: ["Low", "High"], index: 1 },
    { id: "cam_center", label: "Auto-Center Behind Vehicle", type: "toggle", value: true },
    { id: "cam_shake", label: "Camera Shake", type: "cycle", options: ["Off", "Reduced", "Full"], index: 2 }
  ],
  audio: [
    { head: "GAME AUDIO MIX" },
    { id: "aud_master", label: "Master Volume", type: "cycle", options: ["Mute", "50%", "85%", "100%"], index: 3, onChange: (i) => { audio.setMasterPct([0, 50, 85, 100][i]); updateUtilLabels(); } },
    { id: "aud_music", label: "Music Volume", type: "cycle", options: ["Off", "40%", "70%", "100%"], index: 2, onChange: (i) => { audio.setMusicPct([0, 40, 70, 100][i]); audio.setMusicContext(state.screen); } },
    { id: "aud_sfx", label: "SFX Volume", type: "cycle", options: ["Off", "50%", "85%", "100%"], index: 3, onChange: (i) => { audio.setSfxPct([0, 50, 85, 100][i]); } },
    { id: "aud_low", label: "Low Audio Reverb", type: "toggle", value: false, onChange: (v) => { audio.setLowAudio(v); } },
    { head: "PLAYBACK PROFILE" },
    { id: "aud_mix", label: "Dynamic Range", type: "cycle", options: ["Night Mode", "Headphones", "Home Theater"], index: 1 }
  ],
  accessibility: [
    { head: "COMFORT & READABILITY" },
    { id: "acc_motion", label: "Reduce Motion", type: "toggle", value: false, onChange: (v) => { document.body.classList.toggle("low-ui", v); } },
    { id: "acc_contrast", label: "High Contrast Highlights", type: "toggle", value: false },
    { id: "acc_hold", label: "Tap Assist for Holds", type: "toggle", value: false },
    { id: "acc_flash", label: "Reduce Combat Screen Flashes", type: "toggle", value: false }
  ]
};

const DUALSENSE_SVG = `
<svg viewBox="0 0 320 220" aria-label="DualSense Controller">
  <!-- Triggers L2/R2 -->
  <path d="M58,42 C62,24 94,22 106,36 L104,50 L54,50 Z" fill="#2A2D38" stroke="#14151E" stroke-width="2"/>
  <path d="M262,42 C258,24 226,22 214,36 L216,50 L266,50 Z" fill="#2A2D38" stroke="#14151E" stroke-width="2"/>
  <!-- Main White Ergonomic Shell -->
  <path d="M62,46 C86,38 112,42 126,46 L194,46 C208,42 234,38 258,46 C278,54 290,78 296,122 C302,162 292,194 274,196 C258,198 242,174 226,154 L94,154 C78,174 62,198 46,196 C28,194 18,162 24,122 C30,78 42,54 62,46 Z" fill="#F2F3F7" stroke="#222431" stroke-width="2.2"/>
  <!-- Dark Lower Center Chin & Grips -->
  <path d="M98,116 L222,116 L236,162 C218,150 202,148 160,148 C118,148 102,150 84,162 Z" fill="#2B2E39"/>
  <!-- Touchpad with subtle PlayStation blue lightbar edge -->
  <path d="M112,47 L208,47 L202,102 C201,106 198,108 194,108 L126,108 C122,108 119,106 118,102 Z" fill="#F9FAFC" stroke="#C5CBD8" stroke-width="1.5"/>
  <line x1="112" y1="50" x2="117" y2="98" stroke="#19C3B1" stroke-width="2.6" stroke-linecap="round"/>
  <line x1="208" y1="50" x2="203" y2="98" stroke="#19C3B1" stroke-width="2.6" stroke-linecap="round"/>
  <!-- D-Pad -->
  <g fill="#E1E4EC" stroke="#7A8094" stroke-width="1.2">
    <rect x="65" y="70" width="14" height="14" rx="2"/>
    <rect x="65" y="98" width="14" height="14" rx="2"/>
    <rect x="51" y="84" width="14" height="14" rx="2"/>
    <rect x="79" y="84" width="14" height="14" rx="2"/>
  </g>
  <!-- Face Buttons -->
  <g fill="#E8EBF2" stroke="#6E7488" stroke-width="1.3">
    <circle cx="248" cy="75" r="9"/>
    <circle cx="248" cy="107" r="9"/>
    <circle cx="232" cy="91" r="9"/>
    <circle cx="264" cy="91" r="9"/>
  </g>
  <text x="248" y="79" text-anchor="middle" font-size="10" fill="#464B5E" font-family="sans-serif">△</text>
  <text x="248" y="111" text-anchor="middle" font-size="10" fill="#464B5E" font-family="sans-serif">✕</text>
  <text x="232" y="95" text-anchor="middle" font-size="10" fill="#464B5E" font-family="sans-serif">□</text>
  <text x="264" y="95" text-anchor="middle" font-size="10" fill="#464B5E" font-family="sans-serif">○</text>
  <!-- Dual Analog Sticks -->
  <circle cx="116" cy="132" r="20" fill="#1D202A" stroke="#43485B" stroke-width="2"/>
  <circle cx="116" cy="132" r="13" fill="#2D3140" stroke="#4B5166" stroke-width="1.4"/>
  <circle cx="204" cy="132" r="20" fill="#1D202A" stroke="#43485B" stroke-width="2"/>
  <circle cx="204" cy="132" r="13" fill="#2D3140" stroke="#4B5166" stroke-width="1.4"/>
  <!-- Speaker Dots & Center Mark -->
  <g fill="#5B6175">
    <circle cx="154" cy="118" r="1.4"/><circle cx="160" cy="118" r="1.4"/><circle cx="166" cy="118" r="1.4"/>
    <circle cx="157" cy="123" r="1.4"/><circle cx="163" cy="123" r="1.4"/>
  </g>
  <circle cx="160" cy="136" r="6" fill="#40465A"/>
</svg>`;

const KEYBOARD_SVG = `
<svg viewBox="0 0 320 190" aria-label="Keyboard and Mouse">
  <!-- Keyboard Frame -->
  <rect x="14" y="34" width="212" height="114" rx="8" fill="#F2F3F7" stroke="#222431" stroke-width="2.2"/>
  <!-- Keycaps -->
  <g fill="#2C303D" stroke="#181A24" stroke-width="1">
    <rect x="26" y="48" width="20" height="18" rx="3"/><rect x="52" y="48" width="20" height="18" rx="3" fill="#FFD36E"/>
    <rect x="78" y="48" width="20" height="18" rx="3"/><rect x="104" y="48" width="20" height="18" rx="3"/>
    <rect x="130" y="48" width="20" height="18" rx="3"/><rect x="156" y="48" width="20" height="18" rx="3"/>
    <rect x="182" y="48" width="32" height="18" rx="3"/>
    <rect x="26" y="72" width="20" height="18" rx="3" fill="#FFD36E"/><rect x="52" y="72" width="20" height="18" rx="3" fill="#FFD36E"/>
    <rect x="78" y="72" width="20" height="18" rx="3" fill="#FFD36E"/><rect x="104" y="72" width="20" height="18" rx="3"/>
    <rect x="130" y="72" width="20" height="18" rx="3"/><rect x="156" y="72" width="20" height="18" rx="3"/>
    <rect x="182" y="72" width="32" height="18" rx="3"/>
    <rect x="26" y="96" width="34" height="18" rx="3"/><rect x="66" y="96" width="20" height="18" rx="3"/>
    <rect x="92" y="96" width="20" height="18" rx="3"/><rect x="118" y="96" width="20" height="18" rx="3"/>
    <rect x="144" y="96" width="70" height="18" rx="3"/>
    <rect x="56" y="120" width="108" height="16" rx="3"/>
  </g>
  <g fill="#161824" font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="11" text-anchor="middle">
    <text x="62" y="61">W</text><text x="36" y="85">A</text><text x="62" y="85">S</text><text x="88" y="85">D</text>
  </g>
  <!-- Mouse -->
  <rect x="244" y="44" width="60" height="96" rx="28" fill="#F2F3F7" stroke="#222431" stroke-width="2.2"/>
  <line x1="274" y1="44" x2="274" y2="86" stroke="#222431" stroke-width="1.8"/>
  <line x1="244" y1="86" x2="304" y2="86" stroke="#222431" stroke-width="1.8"/>
  <rect x="270" y="56" width="8" height="18" rx="4" fill="#2C303D"/>
</svg>`;

/* ============================================================================
   6. TRANSLUCENT LIGHT-FROSTED 3D PERSPECTIVE MINIMAP (image_4.png bottom)
   ============================================================================ */
class VelaMinimap3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.is3D = true;
    this.scroll = 0;
    this.distMiles = 1.68;
    this.running = false;
    this.lastDraw = 0;
  }

  set3D(flag) {
    this.is3D = flag;
    const chip = document.getElementById("chip-mm");
    if (chip) chip.textContent = flag ? "3D Radar" : "2D Radar";
    this.draw();
  }

  setRunning(on) {
    if (on && !this.running) {
      this.running = true;
      this.startTime = performance.now();
      this.distMiles = 1.68;
      const dEl = document.getElementById("minimap-dist");
      if (dEl) dEl.textContent = "1.68 mi";
      requestAnimationFrame((t) => this._loop(t));
    } else if (!on) {
      this.running = false;
    }
  }

  _loop(now) {
    if (!this.running) return;
    const minInterval = document.body.classList.contains("low-ui") ? 55 : 16;
    if (now - this.lastDraw >= minInterval) {
      this.lastDraw = now;
      this.scroll = (this.scroll + 0.011) % 1;
      const elapsed = Math.max(0, now - (this.startTime || now));
      this.distMiles = Math.max(0.24, 1.68 - ((elapsed * 0.000014) % 1.2));
      const dEl = document.getElementById("minimap-dist");
      if (dEl) dEl.textContent = `${this.distMiles.toFixed(2)} mi`;
      this.draw();
    }
    requestAnimationFrame((t) => this._loop(t));
  }

  draw() {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Light frosted slate base
    ctx.fillStyle = "rgba(186, 192, 206, 0.36)";
    ctx.fillRect(0, 0, W, H);

    if (this.is3D) {
      // 3D Perspective receding Tideline Avenue + city blocks (matching image_4.png!)
      const vx = W * 0.52;
      const vy = -H * 0.24;

      const project = (worldX, depth01) => {
        const y = depth01 * H;
        const spread = 0.26 + depth01 * 0.92;
        return [vx + worldX * spread, y];
      };

      // Subtle translucent building blocks flanking the avenue
      ctx.fillStyle = "rgba(136, 144, 162, 0.42)";
      for (let i = 0; i < 6; i++) {
        const d0 = ((i / 5) + this.scroll * 0.2) % 1.15 - 0.1;
        const d1 = d0 + 0.14;
        if (d1 < 0 || d0 > 1.05) continue;

        // Left block
        const [lx0, ly0] = project(-215, d0);
        const [lx1, ly1] = project(-66, d0);
        const [lx2, ly2] = project(-66, d1);
        const [lx3, ly3] = project(-215, d1);
        ctx.beginPath();
        ctx.moveTo(lx0, ly0); ctx.lineTo(lx1, ly1); ctx.lineTo(lx2, ly2); ctx.lineTo(lx3, ly3);
        ctx.closePath();
        ctx.fill();

        // Right block
        const [rx0, ry0] = project(72, d0);
        const [rx1, ry1] = project(235, d0);
        const [rx2, ry2] = project(235, d1);
        const [rx3, ry3] = project(72, d1);
        ctx.beginPath();
        ctx.moveTo(rx0, ry0); ctx.lineTo(rx1, ry1); ctx.lineTo(rx2, ry2); ctx.lineTo(rx3, ry3);
        ctx.closePath();
        ctx.fill();
      }

      // Main pale-silver perspective avenue
      const [al0, ay0] = project(-58, 0);
      const [ar0] = project(58, 0);
      const [ar1, ay1] = project(68, 1);
      const [al1] = project(-68, 1);
      ctx.fillStyle = "rgba(232, 236, 244, 0.72)";
      ctx.beginPath();
      ctx.moveTo(al0, ay0);
      ctx.lineTo(ar0, ay0);
      ctx.lineTo(ar1, ay1);
      ctx.lineTo(al1, ay1);
      ctx.closePath();
      ctx.fill();

      // Perspective cross streets gliding toward bottom
      ctx.fillStyle = "rgba(228, 232, 240, 0.56)";
      for (let i = 0; i < 4; i++) {
        const d = ((i * 0.28) + this.scroll * 0.28) % 1.08;
        const hBand = 8 + d * 18;
        const y = d * H;
        ctx.fillRect(0, y, W, hBand);
      }

      // Subtle left curving slip ramp (echoing image_4.png silhouette)
      ctx.beginPath();
      ctx.moveTo(0, H * 0.60);
      ctx.quadraticCurveTo(W * 0.22, H * 0.56, W * 0.36, H * 0.20);
      ctx.strokeStyle = "rgba(232, 236, 244, 0.58)";
      ctx.lineWidth = 28;
      ctx.stroke();

      // Vivid Vela Keys Sunset Coral Perspective GPS Route Ribbon
      const grad = ctx.createLinearGradient(0, 0, 0, H * 0.85);
      grad.addColorStop(0, "#FF6B4A");
      grad.addColorStop(0.65, "#F28B50");
      grad.addColorStop(1, "rgba(255, 211, 110, 0.28)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(W * 0.486, 0);
      ctx.lineTo(W * 0.510, 0);
      ctx.lineTo(W * 0.526, H * 0.80);
      ctx.lineTo(W * 0.474, H * 0.80);
      ctx.closePath();
      ctx.fill();
    } else {
      // Crisp 2D Flat Frosted Radar Mode
      ctx.fillStyle = "rgba(136, 144, 162, 0.38)";
      const shift = this.scroll * 90;
      for (let row = -1; row < 5; row++) {
        const y = row * 90 + shift;
        ctx.fillRect(24, y, 160, 56);
        ctx.fillRect(344, y, 168, 56);
      }
      ctx.fillStyle = "rgba(235, 239, 246, 0.74)";
      ctx.fillRect(W * 0.5 - 38, 0, 76, H);
      for (let row = 0; row < 4; row++) {
        const y = (row * 90 + shift) % (H + 90) - 24;
        ctx.fillRect(0, y, W, 24);
      }
      ctx.fillStyle = "#FF6B4A";
      ctx.fillRect(W * 0.5 - 7, 0, 14, H * 0.78);
    }
  }
}

/* ============================================================================
   7. GLOBAL UI STATE & NAVIGATION ORCHESTRATOR
   ============================================================================ */
const HUD_SCENES = [
  { img: "assets/img/port.jpg",     street: "Tideline Boardwalk", district: "TIDELINE BEACH" },
  { img: "assets/img/art.jpg",      street: "Tideline Pier", district: "TIDELINE" },
  { img: "assets/img/downtown.jpg", street: "Ashby Boulevard", district: "DOWNTOWN" },
  { img: "assets/img/marina.jpg",   street: "Marina Quay Drive", district: "MARLOWE MARINA" },
  { img: "assets/img/midtown.jpg",  street: "Palm Square", district: "MIDTOWN" }
];

const PHOTO_GALLERY = [
  { img: "assets/img/art.jpg",      title: "TIDELINE PIER SKYLINE", loc: "Tideline Pier · Sunset" },
  { img: "assets/img/port.jpg",     title: "TIDELINE BEACH", loc: "South Shore · Dusk" },
  { img: "assets/img/downtown.jpg", title: "ASHBY TIDEWATER", loc: "Downtown · Evening" },
  { img: "assets/img/marina.jpg",   title: "MARLOWE MARINA", loc: "Southeast Basin · High Tide" },
  { img: "assets/img/midtown.jpg",  title: "MIDTOWN BODEGA", loc: "Palm Square · Dusk" },
  { img: "assets/img/tideline.jpg", title: "PALM CANOPY", loc: "Bellwether Bluff · Twilight" }
];

const state = {
  screen: "intro",      // intro | home | map | settings | hud | photo
  input: "ps",          // ps | xbox | kb
  lowUI: false,
  homeIndex: 0,
  homeSub: false,       // true when inside nested Game sidebar list
  homeGameIndex: 0,
  mapTab: "map",        // character | map | brief | progress
  settingsTab: "controls",
  schemeIndex: 0,
  previewModeIndex: 0,
  settingsRowIndex: 0,
  hudWanted: 3,
  hudHealth: 0.86,
  hudStamina: 0.74,
  hudFocus: 0.62,
  hudSceneIndex: 0,
  photoIndex: 0,
  introTimers: []
};

const ocean = new TwilightOcean(document.getElementById("ocean-gl"));
const mapRenderer = new VelaMapRenderer(document.getElementById("map-canvas"));
const minimap = new VelaMinimap3D(document.getElementById("minimap-canvas"));

/* ---- Screen Router ---- */
function setScreen(next) {
  if (state.screen === next && document.body.classList.contains(`state-${next}`)) return;
  clearIntroTimers();
  state.screen = next;

  document.body.classList.remove("state-intro", "state-home", "state-map", "state-settings", "state-hud", "state-photo");
  document.body.classList.add(`state-${next}`);

  document.querySelectorAll(".screen").forEach((el) => el.classList.remove("active"));
  const target = document.getElementById(`screen-${next}`);
  if (target) target.classList.add("active");

  // World backdrop & GPU lifecycle
  ocean.setRunning(next === "intro" || next === "home");
  minimap.setRunning(next === "hud");

  const photoEl = document.getElementById("world-photo");
  if (next === "home") {
    photoEl.src = "assets/img/art.jpg";
    setHomeSubmenu(false);
    renderHomeFocus();
  } else if (next === "map") {
    mapRenderer.resize();
    mapRenderer.draw();
    setMapTab("map", true);
  } else if (next === "settings") {
    renderSettingsTab();
  } else if (next === "hud") {
    applyHudScene();
    renderHudWanted();
    minimap.draw();
  } else if (next === "photo") {
    renderPhotoStudio();
  }

  audio.setMusicContext(next);
}

/* ---- Cold Open Intro Choreography ---- */
function clearIntroTimers() {
  state.introTimers.forEach((id) => clearTimeout(id));
  state.introTimers = [];
}

function playColdOpen() {
  clearIntroTimers();
  state.screen = "intro";
  document.body.classList.remove("state-home", "state-map", "state-settings", "state-hud", "state-photo");
  document.body.classList.add("state-intro");
  document.querySelectorAll(".screen").forEach((el) => el.classList.remove("active"));
  document.getElementById("screen-intro").classList.add("active");

  ocean.setRunning(true);
  minimap.setRunning(false);
  audio.setMusicContext("intro");

  const beatStudio = document.getElementById("intro-studio");
  const beatTitle = document.getElementById("intro-title");
  const prompt = document.getElementById("title-prompt");

  beatStudio.classList.add("is-visible");
  beatTitle.classList.remove("is-visible");
  prompt.classList.remove("is-ready");
  if (audio.unlocked) audio.introSlam();

  const fast = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  state.introTimers.push(setTimeout(() => {
    beatStudio.classList.remove("is-visible");
    beatTitle.classList.add("is-visible");
    if (audio.unlocked) audio.titleDrop();
  }, fast ? 180 : 1200));

  state.introTimers.push(setTimeout(() => {
    prompt.classList.add("is-ready");
  }, fast ? 320 : 2100));
}

function enterHomeFromTitle() {
  audio.unlock().then(() => {
    audio.transition();
    setScreen("home");
  });
}

/* ---- Input Glyph & Chromebook Lite Helpers ---- */
function setInputMode(mode) {
  state.input = mode;
  document.documentElement.dataset.input = mode;
  const g = GLYPHS[mode] || GLYPHS.ps;
  document.querySelectorAll("[data-glyph]").forEach((el) => {
    const key = el.dataset.glyph;
    if (g[key]) el.textContent = g[key];
  });
  updateUtilLabels();
  if (state.screen === "settings" && state.settingsTab === "controls") {
    renderControlsDiagram();
  }
}

function setLowUI(on) {
  state.lowUI = Boolean(on);
  document.body.classList.toggle("low-ui", state.lowUI);
  ocean.setRunning(!state.lowUI && (state.screen === "intro" || state.screen === "home"));
  audio.setLowAudio(state.lowUI);
  const row = SETTINGS_SCHEMA.display.find((r) => r.id === "disp_lowui");
  if (row) row.value = state.lowUI;
  updateUtilLabels();
}

function updateUtilLabels() {
  const bIn = document.getElementById("btn-cycle-input");
  const bLow = document.getElementById("btn-toggle-lowui");
  const bMute = document.getElementById("btn-toggle-mute");
  if (bIn) bIn.textContent = GLYPHS[state.input].label;
  if (bLow) bLow.textContent = state.lowUI ? "LITE" : "FULL";
  if (bMute) bMute.textContent = audio.muted ? "MUTED" : "AUDIO ON";
}

/* ---- Home Sidebar Logic ---- */
function setHomeSubmenu(inGameSub) {
  state.homeSub = inGameSub;
  document.getElementById("home-main-nav").classList.toggle("is-hidden", inGameSub);
  document.getElementById("home-game-nav").classList.toggle("is-hidden", !inGameSub);
  if (inGameSub) state.homeGameIndex = 0;
  renderHomeFocus();
}

function getActiveHomeRows() {
  return Array.from(document.querySelectorAll(state.homeSub ? "#home-game-nav .home-row" : "#home-main-nav .home-row"));
}

function renderHomeFocus() {
  const rows = getActiveHomeRows();
  const idx = state.homeSub ? state.homeGameIndex : state.homeIndex;
  rows.forEach((r, i) => r.classList.toggle("is-active", i === idx));
}

function activateHomeRow() {
  const rows = getActiveHomeRows();
  const row = rows[state.homeSub ? state.homeGameIndex : state.homeIndex];
  if (!row) return;

  if (!state.homeSub) {
    const act = row.dataset.action;
    if (act === "map") { audio.confirm(); setScreen("map"); }
    else if (act === "story") { audio.transition(); setScreen("hud"); }
    else if (act === "game") { audio.confirm(); setHomeSubmenu(true); }
    else if (act === "photo") { audio.confirm(); setScreen("photo"); }
    else if (act === "settings") { audio.confirm(); state.settingsTab = "ui"; setScreen("settings"); }
    else if (act === "help") { audio.confirm(); state.settingsTab = "controls"; setScreen("settings"); }
  } else {
    const act = row.dataset.gameAction;
    if (act === "resume") { audio.transition(); setScreen("hud"); }
    else if (act === "replay-intro") { audio.transition(); playColdOpen(); }
    else if (act === "title") { audio.back(); playColdOpen(); }
    else if (act === "back") { audio.back(); setHomeSubmenu(false); }
  }
}

/* ---- Map Sub-Tabs (HOLLIS VANE / MAP / BRIEF / PROGRESS) ---- */
const MAP_TAB_ORDER = ["character", "map", "brief", "progress"];

function setMapTab(tab, silent = false) {
  state.mapTab = tab;
  document.querySelectorAll(".map-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.mapTab === tab));

  const sub = document.getElementById("map-subview");
  const poiCard = document.getElementById("map-poi-card");
  if (tab === "map") {
    sub.classList.add("is-hidden");
    poiCard.classList.remove("is-hidden");
    mapRenderer.draw();
  } else {
    sub.classList.remove("is-hidden");
    poiCard.classList.add("is-hidden");
    if (tab === "character") {
      sub.innerHTML = `
        <div class="subview-head">HOLLIS VANE</div>
        <div class="subview-list">
          <div class="subview-row"><span class="subview-key">Current District</span><span class="subview-val">TIDELINE</span></div>
          <div class="subview-row"><span class="subview-key">Safehouse</span><span class="subview-val">BELLWETHER HOUSE</span></div>
          <div class="subview-row"><span class="subview-key">Cash on Hand</span><span class="subview-val">$4,820</span></div>
          <div class="subview-row"><span class="subview-key">Marlowe Trust</span><span class="subview-val">18%</span></div>
          <div class="subview-row"><span class="subview-key">Active Vehicle</span><span class="subview-val">1986 SOLANA COUPE</span></div>
        </div>`;
    } else if (tab === "brief") {
      sub.innerHTML = `
        <div class="subview-head">RECENT BRIEF</div>
        <div class="subview-list">
          <div class="subview-row"><div><div class="subview-key">Ruelas Bait &amp; Ice</div><div class="subview-note">Meet Mateo at the end of Tideline Pier before low tide clears the reef.</div></div><span class="subview-val">7:05 PM</span></div>
          <div class="subview-row"><div><div class="subview-key">Salt Line Chop Shop</div><div class="subview-note">Fresh plates are ready behind the Port Salt freighter slips.</div></div><span class="subview-val">6:42 PM</span></div>
          <div class="subview-row"><div><div class="subview-key">Marlowe PD Advisory</div><div class="subview-note">Viaduct checkpoint patrols increase after dusk along East Shore Road.</div></div><span class="subview-val">6:10 PM</span></div>
        </div>`;
    } else if (tab === "progress") {
      sub.innerHTML = `
        <div class="subview-head">VELA KEYS PROGRESS</div>
        <div class="subview-list">
          <div class="subview-row"><span class="subview-key">Story Chapters</span><span class="subview-val">4 / 18</span></div>
          <div class="subview-row"><span class="subview-key">Districts Discovered</span><span class="subview-val">9 / 11</span></div>
          <div class="subview-row"><span class="subview-key">Marina Slips Unlocked</span><span class="subview-val">2 / 6</span></div>
          <div class="subview-row"><span class="subview-key">Pier Stashes</span><span class="subview-val">7 / 20</span></div>
        </div>`;
    }
  }
  if (!silent) audio.tab(1);
}

/* ---- Sunset-Plum Settings Logic ---- */
const SETTINGS_TABS = ["controls", "controller", "gameplay", "display", "ui", "camera", "audio", "accessibility"];

function setSettingsTab(tab, dir = 0) {
  state.settingsTab = tab;
  state.settingsRowIndex = 0;
  if (dir !== 0) audio.tab(dir);
  renderSettingsTab();
}

function renderSettingsTab() {
  document.querySelectorAll(".skew-tab").forEach((b) => {
    const active = b.dataset.stab === state.settingsTab;
    b.classList.toggle("is-active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });

  const isControls = state.settingsTab === "controls";
  document.getElementById("settings-controls-view").classList.toggle("is-hidden", !isControls);
  document.getElementById("settings-list-view").classList.toggle("is-hidden", isControls);

  if (isControls) {
    renderControlsView();
  } else {
    renderSettingsRows();
  }
}

function renderControlsView() {
  document.getElementById("scheme-val").textContent = CONTROL_SCHEMES[state.schemeIndex];
  document.getElementById("scheme-frac").textContent = `${state.schemeIndex + 1} / ${CONTROL_SCHEMES.length}`;

  const list = document.getElementById("preview-mode-list");
  list.innerHTML = CONTROL_PREVIEW_MODES.map((m, i) => `
    <button class="radio-row ${i === state.previewModeIndex ? "is-selected" : ""}" type="button" data-pmode="${i}">
      <span>${m.label}</span>
      <span class="radio-dot"></span>
    </button>
  `).join("");

  list.querySelectorAll(".radio-row").forEach((btn) => {
    btn.addEventListener("click", () => {
      audio.unlock();
      state.previewModeIndex = Number(btn.dataset.pmode);
      audio.toggle(true);
      renderControlsView();
    });
  });

  document.getElementById("controls-counter").textContent = `${state.previewModeIndex + 1} / ${CONTROL_PREVIEW_MODES.length}`;
  renderControlsDiagram();
}

function mapButtonForInput(psKey) {
  if (state.input === "ps") return psKey;
  if (state.input === "xbox") {
    const m = { "✕": "A", "○": "B", "□": "X", "△": "Y", "L1": "LB", "R1": "RB", "L2": "LT", "R2": "RT", "L3": "LS", "R3": "RS", "TOUCH": "VIEW", "OPT": "MENU" };
    return m[psKey] || psKey;
  }
  const kb = {
    "TOUCH": "M", "OPT": "ESC", "L1": "TAB", "L2": "RMB", "R1": "Q", "R2": "LMB",
    "△": "E", "□": "R", "○": "C", "✕": "SPACE", "L3": "SHIFT", "R3": "B",
    "L": "WASD", "R": "MOUSE", "D-UP": "↑", "D-L": "←", "D-R": "→", "D-DN": "↓"
  };
  return kb[psKey] || psKey;
}

function renderControlsDiagram() {
  const mode = CONTROL_PREVIEW_MODES[state.previewModeIndex];
  const scheme = CONTROL_SCHEMES[state.schemeIndex];
  document.getElementById("diagram-mode-label").textContent = mode.title;
  document.getElementById("diagram-hardware").innerHTML = state.input === "kb" ? KEYBOARD_SVG : DUALSENSE_SVG;

  const swapFps = (arr) => {
    if (scheme !== "Standard FPS" || mode.id !== "onfoot") return arr;
    return arr.map(([label, key]) => {
      if (label === "RUN") return ["CROUCH / DUCK", key];
      if (label === "JUMP / CLIMB") return ["SPRINT / RUN", key];
      return [label, key];
    });
  };

  const leftItems = swapFps(mode.left);
  const rightItems = swapFps(mode.right);

  document.getElementById("callouts-left").innerHTML = leftItems.map(([label, key]) => `
    <div class="callout-item">
      <span>${label}</span>
      <span class="g-circle">${mapButtonForInput(key)}</span>
    </div>
  `).join("");

  document.getElementById("callouts-right").innerHTML = rightItems.map(([label, key]) => `
    <div class="callout-item">
      <span class="g-circle">${mapButtonForInput(key)}</span>
      <span>${label}</span>
    </div>
  `).join("");
}

function getInteractiveSettingRows() {
  return (SETTINGS_SCHEMA[state.settingsTab] || []).filter((r) => !r.head);
}

function renderSettingsRows() {
  const schema = SETTINGS_SCHEMA[state.settingsTab] || [];
  const rowsOnly = getInteractiveSettingRows();
  if (state.settingsRowIndex >= rowsOnly.length) state.settingsRowIndex = 0;

  const container = document.getElementById("settings-rows");
  let itemIdx = 0;
  container.innerHTML = schema.map((entry) => {
    if (entry.head) {
      return `<div class="settings-group-head">${entry.head}</div>`;
    }
    const idx = itemIdx++;
    const active = idx === state.settingsRowIndex ? "is-active" : "";
    if (entry.type === "toggle") {
      return `
        <div class="set-row ${active}" data-sidx="${idx}" role="option" aria-selected="${active ? "true" : "false"}">
          <span class="set-label">${entry.label}</span>
          <span class="set-picker-ctrl">
            <span class="set-val">${entry.value ? "On" : "Off"}</span>
            <span class="gta-pill ${entry.value ? "is-on" : ""}"></span>
          </span>
        </div>`;
    }
    const val = entry.options[entry.index];
    return `
      <div class="set-row ${active}" data-sidx="${idx}" role="option" aria-selected="${active ? "true" : "false"}">
        <span class="set-label">${entry.label}</span>
        <span class="set-picker-ctrl">
          <span class="set-val">${val}</span>
          <span class="set-frac">${entry.index + 1} / ${entry.options.length}</span>
          <button class="chev-btn" type="button" data-step="-1" aria-label="Previous">&lsaquo;</button>
          <button class="chev-btn" type="button" data-step="1" aria-label="Next">&rsaquo;</button>
        </span>
      </div>`;
  }).join("");

  container.querySelectorAll(".set-row").forEach((el) => {
    const idx = Number(el.dataset.sidx);
    el.addEventListener("pointerenter", () => {
      if (state.settingsRowIndex !== idx) {
        state.settingsRowIndex = idx;
        audio.move();
        updateSettingsRowFocus();
      }
    });
    el.addEventListener("click", (e) => {
      audio.unlock();
      state.settingsRowIndex = idx;
      const stepBtn = e.target.closest(".chev-btn");
      adjustSettingRow(stepBtn ? Number(stepBtn.dataset.step) : 1);
    });
  });

  document.getElementById("list-counter").textContent = `${state.settingsRowIndex + 1} / ${rowsOnly.length}`;
  updateSubtitlePreview();
}

function updateSettingsRowFocus() {
  const rowsOnly = getInteractiveSettingRows();
  document.querySelectorAll("#settings-rows .set-row").forEach((el) => {
    const active = Number(el.dataset.sidx) === state.settingsRowIndex;
    el.classList.toggle("is-active", active);
    el.setAttribute("aria-selected", active ? "true" : "false");
    if (active) el.scrollIntoView({ block: "nearest" });
  });
  document.getElementById("list-counter").textContent = `${state.settingsRowIndex + 1} / ${rowsOnly.length}`;
}

function adjustSettingRow(dir = 1) {
  const rowsOnly = getInteractiveSettingRows();
  const row = rowsOnly[state.settingsRowIndex];
  if (!row) return;
  if (row.type === "toggle") {
    row.value = !row.value;
    audio.toggle(row.value);
    if (row.onChange) row.onChange(row.value);
  } else {
    row.index = (row.index + dir + row.options.length) % row.options.length;
    audio.move();
    if (row.onChange) row.onChange(row.index);
  }
  renderSettingsRows();
}

function updateSubtitlePreview() {
  const preview = document.getElementById("subtitle-preview");
  if (!preview) return;
  const show = state.settingsTab === "ui";
  preview.style.visibility = show ? "visible" : "hidden";
  if (!show) return;

  const ui = SETTINGS_SCHEMA.ui;
  const subs = ui.find((r) => r.id === "ui_subs").index;
  const size = ui.find((r) => r.id === "ui_sub_size").index;
  const speaker = ui.find((r) => r.id === "ui_speaker").value;
  const bg = ui.find((r) => r.id === "ui_sub_bg").index;

  preview.style.opacity = subs === 0 ? "0.22" : "1";
  preview.className = "subtitle-preview" +
    (size === 1 ? " sub-med" : size === 2 ? " sub-lg" : "") +
    (bg === 1 ? " sub-bg-soft" : bg === 2 ? " sub-bg-solid" : "");
  document.getElementById("sub-prev-speaker").textContent = speaker ? "Hollis Vane:" : "";
  document.getElementById("sub-prev-text").textContent = "This is a subtitle. Tide turns before midnight.";
}

function restoreCurrentSettingsTab() {
  if (state.settingsTab === "controls") {
    state.schemeIndex = 0;
    state.previewModeIndex = 0;
    audio.back();
    renderControlsView();
    return;
  }
  const rowsOnly = getInteractiveSettingRows();
  rowsOnly.forEach((r) => {
    if (r.type === "toggle") r.value = r.id === "disp_grain" || r.id === "ctrl_vib" || r.id === "gp_cover" || r.id === "gp_hit" || r.id === "gp_gps" || r.id === "gp_autosave" || r.id === "cam_center";
    else r.index = r.id === "aud_master" || r.id === "aud_sfx" ? 3 : (r.id === "aud_music" ? 2 : 0);
  });
  setLowUI(false);
  minimap.set3D(true);
  audio.setMasterPct(100);
  audio.setMusicPct(70);
  audio.setSfxPct(100);
  audio.setLowAudio(false);
  audio.back();
  renderSettingsRows();
}

/* ---- Live In-Game HUD & Minimap Logic ---- */
const POLICE_INTEL_ICONS = [
  { id: "armed",   minW: 1, title: "Armed",    svg: `<path d="M4 8.5h15v3.5h-4.8l-1.2 2.4h-2.3l-1.3 3.6H6l1.5-5.8H4V8.5z" fill="currentColor"/>` },
  { id: "cctv",    minW: 1, title: "CCTV",     svg: `<path d="M5 7l12 3.2-1.4 5.2L6 12.6V17h3v2H4v-7l1-5zm12.8 4.4l2.2.6-.7 2.6-2.2-.6.7-2.6z" fill="currentColor"/>` },
  { id: "clothes", minW: 2, title: "Clothing", svg: `<path d="M12 6.5a2 2 0 1 1 2 2c0 .9-.7 1.4-2 2.1L4.5 15.5A1.2 1.2 0 0 0 5.2 17.5h13.6a1.2 1.2 0 0 0 .7-2L12 10.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` },
  { id: "witness", minW: 2, title: "Witness",  svg: `<circle cx="9.2" cy="8.2" r="2.7" fill="currentColor"/><path d="M4.2 17.8c.4-3 2.2-4.6 5-4.6s4.6 1.6 5 4.6H4.2z" fill="currentColor"/><circle cx="15.8" cy="9" r="2.1" fill="currentColor"/><path d="M15.2 13.6c2.2.2 3.8 1.5 4.2 4.2h-3.8" fill="currentColor"/>` },
  { id: "vehicle", minW: 3, title: "Vehicle",  svg: `<path d="M5 12.5l1.8-4.8h10.4L19 12.5v4.8h-2v-1.6H7v1.6H5v-4.8zm2.4-3.3l-.9 2.4h11l-.9-2.4H7.4z" fill="currentColor"/>` },
  { id: "face",    minW: 4, title: "Identity", svg: `<circle cx="12" cy="8.4" r="3.4" fill="currentColor"/><path d="M5.5 18.5c.7-3.4 3-5.2 6.5-5.2s5.8 1.8 6.5 5.2h-13z" fill="currentColor"/>` }
];

function renderHudWanted() {
  const starsEl = document.getElementById("hud-wanted-stars");
  const intelEl = document.getElementById("hud-police-intel");
  const mentalEl = document.getElementById("hud-mental");
  const chipEl = document.getElementById("chip-wanted");
  if (chipEl) chipEl.textContent = String(state.hudWanted);

  // 5 bold black-outlined stars (unlit = crisp white rim inside black stroke matching image.png; active = crimson heat)
  starsEl.innerHTML = Array.from({ length: 5 }, (_, i) => {
    const active = i < state.hudWanted;
    const pts = "14,2.5 17.5,10 25.5,10.8 19.3,16.2 21.1,24.2 14,20 6.9,24.2 8.7,16.2 2.5,10.8 10.5,10";
    if (!active) {
      return `<svg class="w-star" viewBox="0 0 28 28" aria-hidden="true">
        <polygon points="${pts}" fill="#12141C" stroke="#08090D" stroke-width="3.4" stroke-linejoin="round"/>
        <polygon points="${pts}" fill="#12141C" stroke="#FFFFFF" stroke-width="1.35" stroke-linejoin="round"/>
      </svg>`;
    }
    const fill = state.hudWanted >= 3 ? "#C4291D" : "#F7F2EA";
    return `<svg class="w-star is-active" viewBox="0 0 28 28" aria-hidden="true">
      <polygon points="${pts}" fill="${fill}" stroke="#08090D" stroke-width="2.6" stroke-linejoin="round"/>
    </svg>`;
  }).join("");

  // 6 Crimson Police Awareness circular badges
  intelEl.innerHTML = POLICE_INTEL_ICONS.map((ic) => {
    const on = state.hudWanted >= ic.minW;
    return `<div class="intel-badge ${on ? "" : "is-off"}" title="${ic.title}">
      <svg viewBox="0 0 24 24">${ic.svg}</svg>
    </div>`;
  }).join("");

  // Mental State Icon (Cream smile -> Yellow neutral -> Orange devil)
  if (state.hudWanted === 0) {
    mentalEl.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8" fill="#FAF6CE" stroke="#0B0C10" stroke-width="2"/><ellipse cx="12" cy="3.8" rx="4.5" ry="1.5" fill="none" stroke="#FAF6CE" stroke-width="1.8"/><circle cx="9.2" cy="11.5" r="1.1" fill="#0B0C10"/><circle cx="14.8" cy="11.5" r="1.1" fill="#0B0C10"/><path d="M8.8 15.2c1 1.4 5.4 1.4 6.4 0" fill="none" stroke="#0B0C10" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  } else if (state.hudWanted <= 2) {
    mentalEl.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8" fill="#F8E26A" stroke="#0B0C10" stroke-width="2"/><circle cx="9.2" cy="11.8" r="1.1" fill="#0B0C10"/><circle cx="14.8" cy="11.8" r="1.1" fill="#0B0C10"/><line x1="9" y1="15.8" x2="15" y2="15.8" stroke="#0B0C10" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  } else {
    mentalEl.innerHTML = `<svg viewBox="0 0 24 24"><path d="M5 7l3 2.5M19 7l-3 2.5" stroke="#FF922B" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="13" r="8" fill="#FF922B" stroke="#0B0C10" stroke-width="2"/><path d="M8 10.6l2.5 1.2M16 10.6l-2.5 1.2" stroke="#0B0C10" stroke-width="1.8" stroke-linecap="round"/><path d="M9 16.6c1-1.3 5-1.3 6 0" fill="none" stroke="#0B0C10" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  }
}

let hitTimer = null;
function triggerHitmarker(tier = "white") {
  audio.unlock();
  audio.hit(tier);
  const hm = document.getElementById("hud-hitmarker");
  const inner = document.getElementById("hitmarker-inner");
  const colors = { white: "#FFFFFF", yellow: "#FFE14D", red: "#E81E25" };
  inner.setAttribute("stroke", colors[tier] || "#FFFFFF");
  hm.classList.remove("is-flash");
  void hm.offsetWidth;
  hm.classList.add("is-flash");
  clearTimeout(hitTimer);
  hitTimer = setTimeout(() => hm.classList.remove("is-flash"), 420);
}

function cycleHudVitals() {
  audio.unlock();
  audio.vitals();
  state.hudHealth = state.hudHealth > 0.45 ? +(state.hudHealth - 0.22).toFixed(2) : 0.96;
  state.hudStamina = state.hudStamina > 0.35 ? +(state.hudStamina - 0.18).toFixed(2) : 0.92;
  state.hudFocus = state.hudFocus > 0.3 ? +(state.hudFocus - 0.2).toFixed(2) : 0.88;
  document.getElementById("hud-bar-health").style.transform = `scaleX(${state.hudHealth})`;
  document.getElementById("hud-bar-stamina").style.transform = `scaleX(${state.hudStamina})`;
  document.getElementById("hud-bar-focus").style.transform = `scaleX(${state.hudFocus})`;
}

function applyHudScene() {
  const s = HUD_SCENES[state.hudSceneIndex];
  document.getElementById("world-photo").src = s.img;
  document.getElementById("hud-street").textContent = s.street;
  document.getElementById("hud-district").textContent = s.district;
}

/* ---- Photo Studio ---- */
function renderPhotoStudio() {
  const p = PHOTO_GALLERY[state.photoIndex];
  document.getElementById("world-photo").src = p.img;
  document.getElementById("photo-title").textContent = p.title;
  document.getElementById("photo-loc").textContent = p.loc;
}

/* ============================================================================
   8. DOM EVENT WIRING, KEYBOARD, GAMEPAD & LUDO IFRAME BRIDGE
   ============================================================================ */
function wireEvents() {
  // Title & Intro interactions
  document.getElementById("btn-enter-game").addEventListener("click", enterHomeFromTitle);
  document.getElementById("screen-intro").addEventListener("click", (e) => {
    if (e.target.closest("#btn-replay-intro")) return;
    enterHomeFromTitle();
  });
  document.getElementById("btn-replay-intro").addEventListener("click", (e) => {
    e.stopPropagation();
    audio.unlock().then(() => { audio.transition(); playColdOpen(); });
  });

  // Home sidebar rows
  document.querySelectorAll("#home-main-nav .home-row").forEach((row, idx) => {
    row.addEventListener("pointerenter", () => {
      if (state.homeSub || state.homeIndex === idx) return;
      state.homeIndex = idx;
      audio.move();
      renderHomeFocus();
    });
    row.addEventListener("click", () => {
      audio.unlock();
      state.homeIndex = idx;
      renderHomeFocus();
      activateHomeRow();
    });
  });

  document.querySelectorAll("#home-game-nav .home-row").forEach((row, idx) => {
    row.addEventListener("pointerenter", () => {
      if (!state.homeSub || state.homeGameIndex === idx) return;
      state.homeGameIndex = idx;
      audio.move();
      renderHomeFocus();
    });
    row.addEventListener("click", () => {
      audio.unlock();
      state.homeGameIndex = idx;
      renderHomeFocus();
      activateHomeRow();
    });
  });

  // Quiet top-right hardware toggles
  document.getElementById("btn-cycle-input").addEventListener("click", () => {
    audio.unlock();
    const order = ["ps", "xbox", "kb"];
    const next = order[(order.indexOf(state.input) + 1) % order.length];
    setInputMode(next);
    audio.toggle(true);
  });
  document.getElementById("btn-toggle-lowui").addEventListener("click", () => {
    audio.unlock();
    setLowUI(!state.lowUI);
    audio.toggle(state.lowUI);
  });
  document.getElementById("btn-toggle-mute").addEventListener("click", () => {
    audio.unlock();
    audio.setMuted(!audio.muted);
    updateUtilLabels();
  });

  // Map tabs, filters & legend buttons
  document.querySelectorAll(".map-tab").forEach((b) => {
    b.addEventListener("click", () => { audio.unlock(); setMapTab(b.dataset.mapTab); });
  });
  document.querySelectorAll(".filter-btn").forEach((b) => {
    b.addEventListener("click", () => {
      audio.unlock();
      document.querySelectorAll(".filter-btn").forEach((x) => x.classList.remove("is-active"));
      b.classList.add("is-active");
      mapRenderer.setFilter(b.dataset.filter);
    });
  });
  document.querySelectorAll("[data-map-act]").forEach((b) => {
    b.addEventListener("click", () => {
      audio.unlock();
      const act = b.dataset.mapAct;
      if (act === "recenter") mapRenderer.recenter();
      else if (act === "toggle2d") mapRenderer.toggle3D();
      else if (act === "marker") mapRenderer.addCustomMarker();
      else if (act === "waypoint") mapRenderer.setWaypointSelected();
      else if (act === "exit") { audio.back(); setScreen("home"); }
    });
  });

  // Settings skewed tabs & Control Scheme controls
  document.querySelectorAll(".skew-tab").forEach((b) => {
    b.addEventListener("click", () => {
      audio.unlock();
      const oldI = SETTINGS_TABS.indexOf(state.settingsTab);
      const newI = SETTINGS_TABS.indexOf(b.dataset.stab);
      setSettingsTab(b.dataset.stab, newI >= oldI ? 1 : -1);
    });
  });
  document.querySelectorAll("[data-scheme-step]").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      audio.unlock();
      const step = Number(b.dataset.schemeStep);
      state.schemeIndex = (state.schemeIndex + step + CONTROL_SCHEMES.length) % CONTROL_SCHEMES.length;
      audio.move();
      renderControlsView();
    });
  });
  document.getElementById("scheme-picker").addEventListener("click", () => {
    audio.unlock();
    state.schemeIndex = (state.schemeIndex + 1) % CONTROL_SCHEMES.length;
    audio.move();
    renderControlsView();
  });
  document.getElementById("btn-set-restore").addEventListener("click", () => {
    audio.unlock();
    restoreCurrentSettingsTab();
  });
  document.getElementById("btn-set-back").addEventListener("click", () => {
    audio.unlock();
    audio.back();
    setScreen("home");
  });

  // HUD interactive controls
  document.querySelectorAll("[data-hud-act]").forEach((b) => {
    b.addEventListener("click", () => {
      audio.unlock();
      const act = b.dataset.hudAct;
      if (act === "wanted") {
        state.hudWanted = (state.hudWanted + 1) % 6;
        audio.wanted(state.hudWanted);
        renderHudWanted();
      } else if (act === "hit-white") triggerHitmarker("white");
      else if (act === "hit-yellow") triggerHitmarker("yellow");
      else if (act === "hit-red") triggerHitmarker("red");
      else if (act === "damage") cycleHudVitals();
      else if (act === "minimap-mode") { audio.toggle(!minimap.is3D); minimap.set3D(!minimap.is3D); }
      else if (act === "scene") {
        state.hudSceneIndex = (state.hudSceneIndex + 1) % HUD_SCENES.length;
        audio.tab(1);
        applyHudScene();
      } else if (act === "map") { audio.confirm(); setScreen("map"); }
      else if (act === "pause") { audio.back(); setScreen("home"); }
    });
  });

  // Photo Studio controls
  document.querySelectorAll("[data-photo-act]").forEach((b) => {
    b.addEventListener("click", () => {
      audio.unlock();
      const act = b.dataset.photoAct;
      if (act === "prev") {
        state.photoIndex = (state.photoIndex - 1 + PHOTO_GALLERY.length) % PHOTO_GALLERY.length;
        audio.tab(-1);
        renderPhotoStudio();
      } else if (act === "next") {
        state.photoIndex = (state.photoIndex + 1) % PHOTO_GALLERY.length;
        audio.tab(1);
        renderPhotoStudio();
      } else {
        audio.back();
        setScreen("home");
      }
    });
  });

  // Keyboard navigation across all 5 screens
  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    audio.unlock();
    const k = e.key;

    if (state.screen === "intro") {
      if (k === "Enter" || k === " " || k === "Escape") { e.preventDefault(); enterHomeFromTitle(); }
      else if (k === "r" || k === "R") { e.preventDefault(); audio.transition(); playColdOpen(); }
      return;
    }

    if (state.screen === "home") {
      const rows = getActiveHomeRows();
      if (k === "ArrowDown" || k === "s" || k === "S") {
        e.preventDefault();
        if (state.homeSub) state.homeGameIndex = (state.homeGameIndex + 1) % rows.length;
        else state.homeIndex = (state.homeIndex + 1) % rows.length;
        audio.move();
        renderHomeFocus();
      } else if (k === "ArrowUp" || k === "w" || k === "W") {
        e.preventDefault();
        if (state.homeSub) state.homeGameIndex = (state.homeGameIndex - 1 + rows.length) % rows.length;
        else state.homeIndex = (state.homeIndex - 1 + rows.length) % rows.length;
        audio.move();
        renderHomeFocus();
      } else if (k === "Enter" || k === " ") {
        e.preventDefault();
        activateHomeRow();
      } else if (k === "Escape" || k === "Backspace") {
        e.preventDefault();
        if (state.homeSub) { audio.back(); setHomeSubmenu(false); }
        else { audio.transition(); setScreen("hud"); }
      } else if (k === "m" || k === "M") {
        e.preventDefault();
        audio.confirm();
        setScreen("map");
      } else if (k === "h" || k === "H") {
        e.preventDefault();
        audio.transition();
        setScreen("hud");
      }
      return;
    }

    if (state.screen === "map") {
      if (k === "Escape" || k === "Backspace" || k === "m" || k === "M") { e.preventDefault(); audio.back(); setScreen("home"); }
      else if (k === "q" || k === "Q") {
        const i = (MAP_TAB_ORDER.indexOf(state.mapTab) - 1 + MAP_TAB_ORDER.length) % MAP_TAB_ORDER.length;
        setMapTab(MAP_TAB_ORDER[i]);
      } else if (k === "e" || k === "E") {
        const i = (MAP_TAB_ORDER.indexOf(state.mapTab) + 1) % MAP_TAB_ORDER.length;
        setMapTab(MAP_TAB_ORDER[i]);
      } else if (k === "v" || k === "V") { mapRenderer.toggle3D(); }
      else if (k === "c" || k === "C") { mapRenderer.recenter(); }
      else if (k === "f" || k === "F") { mapRenderer.addCustomMarker(); }
      else if (k === "Enter") { mapRenderer.setWaypointSelected(); }
      else if (k === "ArrowLeft" || k === "a" || k === "A") { mapRenderer.cx -= 40; mapRenderer.draw(); }
      else if (k === "ArrowRight" || k === "d" || k === "D") { mapRenderer.cx += 40; mapRenderer.draw(); }
      else if (k === "ArrowUp" || k === "w" || k === "W") { mapRenderer.cz -= 40; mapRenderer.draw(); }
      else if (k === "ArrowDown" || k === "s" || k === "S") { mapRenderer.cz += 40; mapRenderer.draw(); }
      return;
    }

    if (state.screen === "settings") {
      if (k === "Escape" || k === "Backspace") { e.preventDefault(); audio.back(); setScreen("home"); }
      else if (k === "q" || k === "Q") {
        const i = (SETTINGS_TABS.indexOf(state.settingsTab) - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
        setSettingsTab(SETTINGS_TABS[i], -1);
      } else if (k === "e" || k === "E") {
        const i = (SETTINGS_TABS.indexOf(state.settingsTab) + 1) % SETTINGS_TABS.length;
        setSettingsTab(SETTINGS_TABS[i], 1);
      } else if (state.settingsTab === "controls") {
        if (k === "ArrowDown" || k === "s" || k === "S") {
          e.preventDefault();
          state.previewModeIndex = (state.previewModeIndex + 1) % CONTROL_PREVIEW_MODES.length;
          audio.move();
          renderControlsView();
        } else if (k === "ArrowUp" || k === "w" || k === "W") {
          e.preventDefault();
          state.previewModeIndex = (state.previewModeIndex - 1 + CONTROL_PREVIEW_MODES.length) % CONTROL_PREVIEW_MODES.length;
          audio.move();
          renderControlsView();
        } else if (k === "ArrowLeft" || k === "ArrowRight") {
          e.preventDefault();
          const step = k === "ArrowRight" ? 1 : -1;
          state.schemeIndex = (state.schemeIndex + step + CONTROL_SCHEMES.length) % CONTROL_SCHEMES.length;
          audio.move();
          renderControlsView();
        }
      } else {
        const rowsOnly = getInteractiveSettingRows();
        if (k === "ArrowDown" || k === "s" || k === "S") {
          e.preventDefault();
          state.settingsRowIndex = (state.settingsRowIndex + 1) % rowsOnly.length;
          audio.move();
          updateSettingsRowFocus();
        } else if (k === "ArrowUp" || k === "w" || k === "W") {
          e.preventDefault();
          state.settingsRowIndex = (state.settingsRowIndex - 1 + rowsOnly.length) % rowsOnly.length;
          audio.move();
          updateSettingsRowFocus();
        } else if (k === "ArrowLeft") { e.preventDefault(); adjustSettingRow(-1); }
        else if (k === "ArrowRight" || k === "Enter" || k === " ") { e.preventDefault(); adjustSettingRow(1); }
      }
      return;
    }

    if (state.screen === "hud") {
      if (k === "Escape" || k === "Backspace") { e.preventDefault(); audio.back(); setScreen("home"); }
      else if (k === "m" || k === "M") { e.preventDefault(); audio.confirm(); setScreen("map"); }
      else if (k === "1") triggerHitmarker("white");
      else if (k === "2") triggerHitmarker("yellow");
      else if (k === "3") triggerHitmarker("red");
      else if (k === "+" || k === "=") { state.hudWanted = Math.min(5, state.hudWanted + 1); audio.wanted(state.hudWanted); renderHudWanted(); }
      else if (k === "-") { state.hudWanted = Math.max(0, state.hudWanted - 1); audio.wanted(state.hudWanted); renderHudWanted(); }
      else if (k === "v" || k === "V") { audio.toggle(!minimap.is3D); minimap.set3D(!minimap.is3D); }
      else if (k === "Tab") { e.preventDefault(); state.hudSceneIndex = (state.hudSceneIndex + 1) % HUD_SCENES.length; audio.tab(1); applyHudScene(); }
      return;
    }

    if (state.screen === "photo") {
      if (k === "Escape" || k === "Backspace") { e.preventDefault(); audio.back(); setScreen("home"); }
      else if (k === "ArrowLeft" || k === "q" || k === "Q") {
        state.photoIndex = (state.photoIndex - 1 + PHOTO_GALLERY.length) % PHOTO_GALLERY.length;
        audio.tab(-1);
        renderPhotoStudio();
      } else if (k === "ArrowRight" || k === "e" || k === "E") {
        state.photoIndex = (state.photoIndex + 1) % PHOTO_GALLERY.length;
        audio.tab(1);
        renderPhotoStudio();
      }
    }
  });

  window.addEventListener("resize", () => {
    if (state.screen === "map") mapRenderer.resize();
  });

  // Ludo Shell iframe bridge
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent || !e.data) return;
    if (e.data.ludo === "pause") setScreen("home");
    if (e.data.ludo === "resume") setScreen("hud");
  });

  // Gamepad polling (DualSense / Xbox parity)
  let prevButtons = [];
  let lastNav = 0;
  function pollGamepad(now) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[0];
    if (pad) {
      const id = (pad.id || "").toLowerCase();
      const targetMode = (id.includes("xbox") || id.includes("xinput")) ? "xbox" : "ps";
      if (state.input === "kb") setInputMode(targetMode);

      const pressed = (i) => pad.buttons[i]?.pressed && !prevButtons[i];
      if (pressed(0)) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      if (pressed(1)) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      if (pressed(4)) window.dispatchEvent(new KeyboardEvent("keydown", { key: "q" }));
      if (pressed(5)) window.dispatchEvent(new KeyboardEvent("keydown", { key: "e" }));

      const ay = pad.axes[1] || 0;
      const ax = pad.axes[0] || 0;
      if (now - lastNav > 190) {
        if (pad.buttons[12]?.pressed || ay < -0.5) { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" })); lastNav = now; }
        else if (pad.buttons[13]?.pressed || ay > 0.5) { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" })); lastNav = now; }
        else if (pad.buttons[14]?.pressed || ax < -0.5) { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" })); lastNav = now; }
        else if (pad.buttons[15]?.pressed || ax > 0.5) { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })); lastNav = now; }
      }
      prevButtons = pad.buttons.map((b) => b.pressed);
    }
    requestAnimationFrame(pollGamepad);
  }
  requestAnimationFrame(pollGamepad);
}

/* ---- Boot ---- */
setInputMode("ps");
wireEvents();
renderHudWanted();
playColdOpen();
