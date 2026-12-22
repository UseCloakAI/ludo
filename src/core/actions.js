/* Buttons name what they do (data-act="play:vela-keys") and one listener runs it, whether it came from a click,
   a tap, Enter or a controller. Same for options menus (data-menu: right click, a long press, X / Square). */
export const actions = {}, menus = {}, adjusts = {}, fields = {};
export const on = (o) => Object.assign(actions, o);
export const onMenu = (o) => Object.assign(menus, o);       // name -> (arg) => { title, items }
export const onAdjust = (o) => Object.assign(adjusts, o);   // name -> (arg, step): Left / Right on a slider or picker
export const onField = (o) => Object.assign(fields, o);     // name -> { input(arg, value), enter(arg, value) }
export const split = (s) => { const i = s.indexOf(':'); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)]; };
export function run(s, el, ev) {
  const [name, arg] = split(s), f = actions[name];
  if (!f) { console.warn('Ludo: no action', name); return; }
  return f(arg, el, ev);
}
