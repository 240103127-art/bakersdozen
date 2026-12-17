// Music & style (government): write the idea for a performance, get example songs from Spotify.
import { api, esc, guard, fmtDay, toast, $, $$ } from "../core.js";

const GENRES = ["phonk", "hip hop", "trap", "krump", "afrobeats", "amapiano", "dancehall", "house", "k-pop", "r&b", "funk", "jersey club"];

export default async function style(view) {
  let picked = [], genre = "", results = [];
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">government only</div><h1 class="page-title">Style <span class="red">&</span> sound</h1>
    <p class="sub">Write down the idea for a performance. Pick a genre if you want song examples from Spotify.</p></div>
  </div>
  <div class="card slash" style="max-width:860px">
    <form id="sf">
      <div class="row">
        <label class="f"><span>Name of the idea</span><input name="title" required placeholder="Nauryz opener"></label>
        <label class="f"><span>For which performance</span><select name="event_id" id="evSel"><option value="">— not decided —</option></select></label>
      </div>
      <label class="f"><span>Style</span><input name="style" required placeholder="Hip-hop with krump parts, hard hits, girly ending"></label>
      <label class="f"><span>The idea</span><textarea name="description" rows="4" placeholder="Start in a clump in the dark, explode on the drop, V for the chorus, everyone in black with red details…"></textarea></label>
      <label class="f" style="margin-bottom:6px"><span>Music genre</span></label>
      <div class="genre-chips" id="gchips">${GENRES.map((g) => `<button type="button" data-g="${g}">${g}</button>`).join("")}<input id="gOwn" placeholder="other…" style="width:130px;padding:5px 12px;border-radius:20px;font-size:13px"></div>
      <div id="songs"></div>
      <div class="actions" style="margin-top:14px"><button class="btn btn-red">Save idea</button><span class="small muted" id="pickedN"></span></div>
    </form>
  </div>
  <h3 class="card-title" style="margin:30px 0 12px;font-size:26px">Saved ideas</h3>
  <div class="grid grid-2" id="ideas"></div>`;

  const evs = await api("/events");
  $("#evSel").insertAdjacentHTML("beforeend", evs.map((e) => `<option value="${e.id}">${esc(e.performance)} · ${fmtDay(e.starts_at)}</option>`).join(""));

  function setGenre(g) {
    genre = g;
    $$("#gchips button").forEach((b) => b.classList.toggle("on", b.dataset.g === g));
    if (g) find();
    else $("#songs").innerHTML = "";
  }
  $("#gchips").onclick = (e) => { const b = e.target.closest("button"); if (b) { $("#gOwn").value = ""; setGenre(genre === b.dataset.g ? "" : b.dataset.g); } };
  $("#gOwn").onchange = (e) => setGenre(e.target.value.trim());

  async function find() {
    $("#songs").innerHTML = `<div class="note">Looking for ${esc(genre)} songs…</div>`;
    const res = await guard(() => api("/spotify?genre=" + encodeURIComponent(genre))).catch(() => null);
    if (!res) return ($("#songs").innerHTML = "");
    if (!res.configured) {
      $("#songs").innerHTML = `<div class="note">Spotify isn't connected yet (the keys go in backend/.env). <a class="yellow" target="_blank" rel="noopener" href="${esc(res.search_url)}">Open “${esc(genre)}” on Spotify ↗</a></div>`;
      return;
    }
    results = res.tracks;
    if (!results.length) return ($("#songs").innerHTML = `<div class="note">No songs found for “${esc(genre)}”.</div>`);
    $("#songs").innerHTML = `<div class="small muted" style="margin-bottom:6px">Tap ▶ to listen, + to add to the idea</div><div class="songs">${results.map((t, i) => `
      <div class="song ${picked.some((p) => p.id === t.id) ? "picked" : ""}" data-i="${i}">
        <img src="${esc(t.image || "")}" alt=""><div style="min-width:0"><b>${esc(t.name)}</b><span class="small muted">${esc(t.artists)}</span></div>
        <div class="actions"><button type="button" class="icon-btn" data-play>▶</button><button type="button" class="btn btn-sm" data-add>${picked.some((p) => p.id === t.id) ? "✓" : "+"}</button></div>
      </div>`).join("")}</div>`;
    $$(".song").forEach((row) => {
      const t = results[+row.dataset.i];
      row.querySelector("[data-play]").onclick = () => {
        const f = row.querySelector("iframe");
        if (f) f.remove(); else row.insertAdjacentHTML("beforeend", `<iframe src="${esc(t.embed)}?autoplay=1" allow="autoplay; encrypted-media"></iframe>`);
      };
      row.querySelector("[data-add]").onclick = (e) => {
        const k = picked.findIndex((p) => p.id === t.id);
        k >= 0 ? picked.splice(k, 1) : picked.push(t);
        row.classList.toggle("picked", k < 0); e.target.textContent = k < 0 ? "✓" : "+";
        $("#pickedN").textContent = picked.length ? `${picked.length} song${picked.length > 1 ? "s" : ""} added` : "";
      };
    });
  }

  async function loadIdeas() {
    const list = await api("/styles");
    $("#ideas").innerHTML = list.length ? list.map((s) => `
      <div class="card idea">
        <div class="actions" style="justify-content:space-between;flex-wrap:nowrap"><h4>${esc(s.title)}</h4><button class="icon-btn" data-del="${s.id}">✕</button></div>
        <div class="actions" style="margin:6px 0">${s.event_performance ? `<span class="tag">${esc(s.event_performance)}</span>` : ""}${s.genre ? `<span class="tag l">${esc(s.genre)}</span>` : ""}</div>
        <div class="small"><b style="font-weight:500">${esc(s.style)}</b></div>
        ${s.description ? `<p class="small">${esc(s.description)}</p>` : ""}
        ${s.tracks.map((t) => `<a class="small" style="display:block;color:var(--sage);text-decoration:none" target="_blank" rel="noopener" href="${esc(t.url)}">♪ ${esc(t.name)} — ${esc(t.artists)}</a>`).join("")}
      </div>`).join("") : `<div class="empty">No ideas saved yet.</div>`;
    $$("[data-del]", $("#ideas")).forEach((b) => (b.onclick = async () => {
      if (!confirm("Delete this idea?")) return;
      await guard(() => api(`/styles/${b.dataset.del}`, { method: "DELETE" }), "Deleted"); loadIdeas();
    }));
  }

  $("#sf").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const body = { title: f.get("title"), style: f.get("style"), description: f.get("description") || null, genre: genre || null,
      event_id: f.get("event_id") ? +f.get("event_id") : null,
      tracks: picked.map(({ id, name, artists, url, embed, image }) => ({ id, name, artists, url, embed, image })) };
    await guard(() => api("/styles", { method: "POST", body }), "Idea saved ✨");
    e.target.reset(); picked = []; setGenre(""); $("#pickedN").textContent = ""; loadIdeas();
  };
  await loadIdeas();
  void toast;
}
