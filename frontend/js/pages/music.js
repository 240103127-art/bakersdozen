// Our music: the club's own audio files (performance mixes, cuts, rehearsal tracks).
import { api, state, esc, isGov, guard, openModal, uploadForm, fmtSize, fmtDay, confetti, toast, pickFiles, $, $$ } from "../core.js";

export default async function music(view) {
  let list = [], events = [], filter = "all";
  const player = new Audio();
  let playing = null, raf = 0;

  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">our tracks</div><h1 class="page-title">Our <span class="red">music</span></h1>
    <p class="sub">Performance mixes, cuts and rehearsal tracks — all in one place. Anyone can upload.</p></div>
    <button class="btn btn-red" id="up">+ Upload music</button>
  </div>
  <div class="albums" id="filters"></div>
  <div id="list"></div>`;

  async function load() {
    [list, events] = await Promise.all([api("/music"), api("/events?all=1")]);
    const perfs = [...new Set(list.map((m) => m.performance).filter(Boolean))];
    $("#filters").innerHTML = [["all", "All", list.length], ...perfs.map((p) => [p, p, list.filter((m) => m.performance === p).length])]
      .map(([k, l, n]) => `<button data-f="${esc(k)}" class="${k === filter ? "on" : ""}">${esc(l)}<small>${n}</small></button>`).join("");
    $$("#filters button").forEach((b) => (b.onclick = () => { filter = b.dataset.f; load(); }));
    const shown = filter === "all" ? list : list.filter((m) => m.performance === filter);
    $("#list").innerHTML = shown.length ? `<div class="tracklist">${shown.map((m) => `
      <div class="track-row ${playing === m.id ? "playing" : ""}" data-id="${m.id}">
        <button class="play-btn" data-play="${m.id}" aria-label="Play">${playing === m.id && !player.paused ? "❚❚" : "▶"}</button>
        <div class="track-main">
          <div class="track-title"><b>${esc(m.title)}</b>${m.artist ? `<span class="muted"> — ${esc(m.artist)}</span>` : ""}
            <span class="eq"><i></i><i></i><i></i><i></i></span></div>
          <div class="track-bar" data-seek="${m.id}"><i style="width:${playing === m.id ? (player.currentTime / (player.duration || 1)) * 100 : 0}%"></i></div>
          <div class="small muted">${m.performance ? `<span class="tag y" style="margin-right:6px">${esc(m.performance)}</span>` : ""}by ${esc(m.uploaded_by_name || "?")} · ${fmtDay(m.created_at.slice(0, 10))} · ${fmtSize(m.size || 0)}
            <span class="time" data-time="${m.id}"></span></div>
        </div>
        <div class="actions" style="flex-wrap:nowrap">
          <a class="icon-btn" href="${esc(m.file)}" download title="Download">⬇</a>
          ${isGov() || m.uploaded_by === state.user.id ? `<button class="icon-btn" data-del="${m.id}" title="Delete">✕</button>` : ""}
        </div>
      </div>`).join("")}</div>`
      : `<div class="drop" id="drop0">No music yet. Click to upload the first mix 🎧</div>`;
    $("#drop0")?.addEventListener("click", upload);
    $$("[data-play]").forEach((b) => (b.onclick = () => toggle(list.find((x) => x.id === +b.dataset.play))));
    $$("[data-seek]").forEach((bar) => (bar.onclick = (e) => {
      if (playing !== +bar.dataset.seek || !player.duration) return;
      const r = bar.getBoundingClientRect(); player.currentTime = ((e.clientX - r.left) / r.width) * player.duration;
    }));
    $$("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!confirm("Delete this track?")) return;
      if (playing === +b.dataset.del) { player.pause(); playing = null; }
      await guard(() => api(`/music/${b.dataset.del}`, { method: "DELETE" }), "Deleted"); load();
    }));
  }

  function toggle(m) {
    if (playing === m.id) { player.paused ? player.play() : player.pause(); }
    else { player.src = m.file; player.play().catch((e) => toast("Can't play this file: " + e.message, true)); playing = m.id; }
  }
  const mmss = (t) => (isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}` : "");
  function tick() {
    raf = requestAnimationFrame(tick);
    $$(".track-row").forEach((row) => {
      const on = +row.dataset.id === playing;
      row.classList.toggle("playing", on && !player.paused);
      const btn = row.querySelector(".play-btn"); if (btn) btn.textContent = on && !player.paused ? "❚❚" : "▶";
      const bar = row.querySelector(".track-bar i"); if (bar) bar.style.width = on ? `${(player.currentTime / (player.duration || 1)) * 100}%` : "0%";
      const t = row.querySelector(".time"); if (t) t.textContent = on ? ` · ${mmss(player.currentTime)} / ${mmss(player.duration)}` : "";
    });
  }
  tick();

  function upload() {
    openModal(`<h2>Upload music</h2>
      <div class="drop" id="pick">🎵 Click to choose an audio file<br><span class="small">mp3, wav, m4a, aac, ogg, flac</span></div>
      <div class="small muted" id="chosen" style="margin:8px 0 12px"></div>
      <label class="f"><span>Title</span><input id="t" placeholder="Nauryz mix v2"></label>
      <label class="f"><span>Artist / notes</span><input id="a" placeholder="mixed by Aruzhan"></label>
      <label class="f"><span>For which performance</span><select id="e"><option value="">— none —</option>${events.map((e) => `<option value="${e.id}">${esc(e.performance)} · ${fmtDay(e.starts_at)}</option>`).join("")}</select></label>
      <div class="progress" id="prog" hidden><i></i></div>
      <div class="actions"><button class="btn btn-red" id="go" disabled>Upload</button><button class="btn btn-ghost" data-close>Cancel</button></div>`,
    (c, close) => {
      let file = null;
      c.querySelector("#pick").onclick = async () => {
        [file] = await pickFiles({ accept: "audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac" });
        if (!file) return;
        c.querySelector("#chosen").textContent = `${file.name} · ${fmtSize(file.size)}`;
        if (!c.querySelector("#t").value) c.querySelector("#t").value = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
        c.querySelector("#go").disabled = false;
      };
      c.querySelector("#go").onclick = async (ev) => {
        const fd = new FormData();
        fd.append("title", c.querySelector("#t").value.trim() || file.name);
        fd.append("artist", c.querySelector("#a").value.trim());
        fd.append("event_id", c.querySelector("#e").value);
        fd.append("file", file);
        const go = ev.target; go.disabled = true;
        const prog = c.querySelector("#prog"); prog.hidden = false;
        try {
          await uploadForm("/music", fd, (p) => { prog.firstChild.style.width = `${p * 100}%`; go.textContent = `Uploading ${Math.round(p * 100)}%`; });
          confetti(go); toast("Track uploaded 🎧"); close(); load();
        } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = "Upload"; }
      };
    });
  }

  $("#up").onclick = upload;
  await load();
  return () => { player.pause(); cancelAnimationFrame(raf); };
}
