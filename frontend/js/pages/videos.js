// Performance videos: upload and watch our performances.
import { api, state, esc, isGov, guard, openModal, uploadForm, fmtSize, fmtDay, confetti, toast, pickFiles, $, $$ } from "../core.js";

export default async function videos(view) {
  let list = [], events = [];
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">on stage</div><h1 class="page-title">Perfor<span class="red">mances</span></h1>
    <p class="sub">Videos of our performances. Upload yours so the crew can rewatch, clean and flex.</p></div>
    <button class="btn btn-red" id="up">+ Upload video</button>
  </div>
  <div id="grid"></div>`;

  async function load() {
    [list, events] = await Promise.all([api("/videos"), api("/events?all=1")]);
    $("#grid").innerHTML = list.length ? `<div class="video-grid">${list.map((v) => `
      <div class="video-card" data-id="${v.id}">
        <div class="video-thumb" style="${v.poster ? `background-image:url('${esc(v.poster)}')` : ""}"><span class="play-big">▶</span></div>
        <div class="video-info">
          <h4>${esc(v.title)}</h4>
          <div class="small muted">${v.performance ? `<span class="tag y" style="margin-right:6px">${esc(v.performance)}</span>` : ""}${fmtDay(v.created_at.slice(0, 10))} · ${fmtSize(v.size || 0)}</div>
        </div>
      </div>`).join("")}</div>`
      : `<div class="drop" id="drop0">No videos yet. Click to upload your first performance 🎬</div>`;
    $("#drop0")?.addEventListener("click", upload);
    $$(".video-card").forEach((c) => (c.onclick = () => watch(list.find((x) => x.id === +c.dataset.id))));
  }

  function watch(v) {
    const canDel = isGov() || v.uploaded_by === state.user.id;
    openModal(`<h2 style="margin-bottom:10px">${esc(v.title)}</h2>
      <video src="${esc(v.file)}" ${v.poster ? `poster="${esc(v.poster)}"` : ""} controls autoplay playsinline style="width:100%;max-height:70vh;background:#000;border-radius:10px"></video>
      ${v.description ? `<p style="margin:10px 0 0">${esc(v.description)}</p>` : ""}
      <div class="small muted" style="margin-top:6px">Uploaded by ${esc(v.uploaded_by_name || "?")}${v.performance ? ` · ${esc(v.performance)}` : ""}</div>
      <div class="actions" style="margin-top:14px"><a class="btn btn-sm" href="${esc(v.file)}" download>⬇ Download</a>
      ${canDel ? `<button class="btn btn-sm btn-ghost" id="del">Delete</button>` : ""}<button class="btn btn-sm btn-ghost" data-close>Close</button></div>`,
    (c, close) => {
      c.querySelector("#del")?.addEventListener("click", async () => {
        if (!confirm("Delete this video?")) return;
        await guard(() => api(`/videos/${v.id}`, { method: "DELETE" }), "Video deleted"); close(); load();
      });
      const m = $("#modal"), stop = () => c.querySelector("video")?.pause();
      m.addEventListener("click", (e) => { if (e.target === m) stop(); }, { once: true });
    });
    $("#modalCard").style.width = "min(900px, 100%)";
  }

  // grab a frame from the video in the browser as the cover picture
  function makePoster(file) {
    return new Promise((res) => {
      const v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.preload = "metadata";
      v.src = URL.createObjectURL(file);
      const done = (val) => { URL.revokeObjectURL(v.src); res(val); };
      v.onloadedmetadata = () => { v.currentTime = Math.min(1.5, (v.duration || 2) / 3); };
      v.onseeked = () => {
        try {
          const k = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
          const c = document.createElement("canvas"); c.width = v.videoWidth * k; c.height = v.videoHeight * k;
          c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
          done(c.toDataURL("image/jpeg", 0.8));
        } catch { done(""); }
      };
      v.onerror = () => done("");
      setTimeout(() => done(""), 8000);
    });
  }

  function upload() {
    openModal(`<h2>Upload a performance</h2>
      <div class="drop" id="pick">🎬 Click to choose a video<br><span class="small">mp4, mov, webm · up to 1 GB</span></div>
      <img id="prev" alt="" style="display:none;width:100%;max-height:220px;object-fit:cover;border-radius:10px;margin-top:10px">
      <div class="small muted" id="chosen" style="margin:8px 0 12px"></div>
      <label class="f"><span>Title</span><input id="t" placeholder="Nauryz Festival 2027"></label>
      <label class="f"><span>Performance</span><select id="e"><option value="">— none —</option>${events.map((e) => `<option value="${e.id}">${esc(e.performance)} · ${fmtDay(e.starts_at)}</option>`).join("")}</select></label>
      <label class="f"><span>Description</span><textarea id="d" rows="2" placeholder="Front camera, full set"></textarea></label>
      <div class="progress" id="prog" hidden><i></i></div>
      <div class="actions"><button class="btn btn-red" id="go" disabled>Upload</button><button class="btn btn-ghost" data-close>Cancel</button></div>`,
    (c, close) => {
      let file = null, poster = "";
      c.querySelector("#pick").onclick = async () => {
        [file] = await pickFiles({ accept: "video/*,.mp4,.mov,.webm,.m4v,.mkv" });
        if (!file) return;
        c.querySelector("#chosen").textContent = `${file.name} · ${fmtSize(file.size)}`;
        if (!c.querySelector("#t").value) c.querySelector("#t").value = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
        c.querySelector("#go").disabled = false;
        poster = await makePoster(file);
        if (poster) { const p = c.querySelector("#prev"); p.src = poster; p.style.display = "block"; }
      };
      c.querySelector("#go").onclick = async (ev) => {
        const fd = new FormData();
        fd.append("title", c.querySelector("#t").value.trim() || file.name);
        fd.append("description", c.querySelector("#d").value.trim());
        fd.append("event_id", c.querySelector("#e").value);
        fd.append("poster", poster);
        fd.append("file", file);
        const go = ev.target; go.disabled = true;
        const prog = c.querySelector("#prog"); prog.hidden = false;
        try {
          await uploadForm("/videos", fd, (p) => { prog.firstChild.style.width = `${p * 100}%`; go.textContent = `Uploading ${Math.round(p * 100)}%`; });
          confetti(go, 40); toast("Video uploaded 🎬"); close(); load();
        } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = "Upload"; }
      };
    });
  }

  $("#up").onclick = upload;
  await load();
}
