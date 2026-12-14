// Vela Keys trade signs. The atlas and the studio film use these same
// 64-unit silhouettes, inks and spellings. Keep counter kinds stable for saves.
function shop(name, line, kind, ground, ink, accent, mark) {
  return Object.freeze({name,line,kind,ground,ink,accent,mark,
    lines:[name.toUpperCase(),line.toUpperCase()],
    sign:(name+" "+line).toUpperCase(), label:name+" "+line});
}

export const BRANDS=Object.freeze({
  brinebird:shop("Brinebird","Surf Shop","surf","#073344","#89f5e3","#fff0be",
    "M2 14Q24 12 33 27Q46 10 63 8Q55 18 49 24L61 22Q45 29 34 41Q25 26 2 14ZM3 50Q16 33 31 46Q46 56 62 37Q52 58 33 55Q17 44 3 50Z"),
  sunspoke:shop("Sunspoke","Orange Soda","store","#af301b","#fff0af","#ffa32e",
    "M32 0L37 11L48 4L47 17L60 16L53 27L64 32L53 37L60 48L47 47L48 60L37 53L32 64L27 53L16 60L17 47L4 48L11 37L0 32L11 27L4 16L17 17L16 4L27 11ZM31 16Q18 17 16 31H31ZM33 16V31H48Q46 17 33 16ZM16 33Q18 47 31 48V33ZM33 33V48Q46 47 48 33Z"),
  sawgrass:shop("Sawgrass","Gas","store","#19382c","#fbdb8b","#ff6b38",
    "M5 54L58 54L61 60H2ZM3 51Q6 39 1 24Q13 35 16 46L13 12Q25 27 26 42L34 1L36 42Q45 19 57 12L46 43L63 30L54 51Z"),
  moonwake:shop("Moonwake","Donuts","cafe","#281535","#ff80b5","#ffe5aa",
    "M47 8A23 23 0 1 0 55 37Q41 45 30 34Q18 19 34 7ZM41 13L45 21L55 24L45 27L41 35L38 27L29 24L38 21ZM1 51Q15 45 30 51T63 49Q50 62 31 57T1 58Z")
});

export const brandForSign=new Map(Object.values(BRANDS).map(b=>[b.sign,b]));
export function paintSign(ctx,b,x,y,glow=false) {
  ctx.save();
  ctx.translate(x,y);
  if (!glow) {
    ctx.fillStyle=b.ground;
    ctx.fillRect(0,0,128,32);
    ctx.strokeStyle=b.accent;
    ctx.strokeRect(1.5,1.5,125,29);
  }
  ctx.fillStyle=b.accent;
  ctx.save();
  ctx.translate(5,4);
  ctx.scale(.375,.375);
  ctx.fill(new Path2D(b.mark),"evenodd");
  ctx.restore();
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  ctx.font="italic bold 15px Arial, sans-serif";
  ctx.fillStyle=b.ink;
  ctx.fillText(b.lines[0],77,11,91);
  ctx.fillStyle=b.accent;
  ctx.font="bold 10px Arial, sans-serif";
  ctx.fillText(b.lines[1],77,23,90);
  ctx.restore();
}
