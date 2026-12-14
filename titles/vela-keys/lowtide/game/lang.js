/* Strong language. A line can carry two wordings, "{rough|clean}": with the Strong language setting on (the
   default) people say the first, with it off the second. Applied once, where speech and subtitles go out
   (main.js wraps voice.speak and hud.subtitle), so every pool of lines can use it. No slurs anywhere: the
   rough side is everyday cursing only. */
export const rough = () => !(window.LT_SET && LT_SET.get("language") === "off");
const ALT = /\{([^{}|]*)\|([^{}]*)\}/g;
export function lang(s) { return typeof s === "string" && s.includes("|") ? s.replace(ALT, (_, a, b) => (rough() ? a : b)) : s; }
