/* Director Mode entry: runs a project script, headless for the render tool or live in the editor. */
import { Director } from "./api.js?v=dev";
import { PROJECTS } from "./projects/index.js?v=dev";

const q = new URLSearchParams(location.search);
const headless = q.has("headless") || !!window.__directorHost;
const name = q.get("project") || PROJECTS[0].id;
document.body.classList.toggle("dm-headless", headless);

async function run() {
  const entry = PROJECTS.find((p) => p.id === name) || {};
  const mod = entry.json
    ? { default: async (D) => { const { runJSON } = await import("./json.js?v=dev"); return runJSON(D, await (await fetch(`./projects/${name}.json?v=dev`)).json()); } }
    : await import(`./projects/${name}.js?v=dev`);
  const progress = (p) => { const b = document.querySelector(".dm-load-bar i"); if (b) b.style.transform = `scaleX(${p})`; };
  let editor = null;
  if (!headless) { const E = await import("./editor.js?v=dev"); editor = new E.Editor({ projects: PROJECTS, current: name }); }
  // the script creates the film, sets the scene up and calls film.render(); the editor wraps create() to take over playback
  const D = Object.assign({}, Director, {
    async create(o = {}) {
      // the editor previews at half size, or a film in several shapes in one of them (?shape=tall)
      const [w, h] = o.resolution || [1920, 1080], small = o.formats ? { preview: true, shape: new URLSearchParams(location.search).get("shape") || undefined } : { resolution: o.preview || [Math.round(w / 2), Math.round(h / 2)] };
      const film = await Director.create(Object.assign({}, o, headless ? {} : { ...small, supersample: 1 }, { progress }));
      document.body.classList.add("dm-ready");
      if (editor) editor.attach(film);
      return film;
    }
  });
  await mod.default(D, { headless, editor });
  window.__directorDone = true;
}
run().catch((e) => { console.error(e); window.__directorFailed = String(e && e.stack || e); });
