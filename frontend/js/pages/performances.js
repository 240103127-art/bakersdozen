// Performances: one card per performance. Its name, then the video, then the song and the formation.
import { confirmBox, api, state, esc, isGov, canArrange, guard, openModal, uploadForm, fmtSize, confetti, toast, pickFiles, ico, $, $$ } from "../core.js";

export default async function performances(view) {
  const gov = isGov(), arrange = canArrange();
  let data = { performances: [], unsorted: null }, perfList = [];
  const player = new Audio();
  let playing = null, raf = 0;

  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">on stage</div><h1 class="page-title">Perfor<span class="red">mances</span></h1>
    <p class="sub">Every performance in one place: watch the video, play the song, see the formation.${gov ? "" : " The government adds and changes them."}</p></div>
    ${gov ? `<button class="btn btn-red" id="addP">+ New performance</button>` : ""}
  </div>
  <div id="perfs"></div>`;

  const mmss = (t) => (isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}` : "");

  const videoBlock = (p) => p.videos.map((v) => `
      <div class="perf-video" data-watch="${v.id}">
        <div class="video-thumb" style="${v.poster ? `background-image:url('${esc(v.poster)}')` : ""}"><span class="play-big" aria-hidden="true">▶</span></div>
        <div class="small"><b>${esc(v.title)}</b></div>
      </div>`).join("") || `<div class="muted small">No video yet.</div>`;

  const songBlock = (p) => p.music.map((m) => `
      <div class="track-row" data-id="${m.id}">
        <button class="play-btn" data-play="${m.id}" aria-label="Play ${esc(m.title)}">▶</button>
        <div class="track-main">
          <div class="track-title"><b>${esc(m.title)}</b>${m.artist ? `<span class="muted"> — ${esc(m.artist)}</span>` : ""}<span class="eq"><i></i><i></i><i></i><i></i></span></div>
          <div class="track-bar" data-seek="${m.id}"><i style="width:0"></i></div>
          <div class="small muted"><span class="time"></span></div>
        </div>
        <div class="actions" style="flex-wrap:nowrap"><a class="icon-btn" href="${esc(m.file)}" download aria-label="Download">⬇</a>
        ${gov ? `<button class="icon-btn" data-delm="${m.id}" aria-label="Delete song">${ico("close")}</button>` : ""}</div>
      </div>`).join("") || `<div class="muted small">No song yet.</div>`;

  const fileKind = (f) => (f.file.split(".").pop() || "file").toUpperCase();
  const formBlock = (p) => {
    const files = (p.formation_files || []).map((f) => `
      <div class="perf-form perf-file">
        <b>${esc(f.title)}</b>
        <span class="small muted">${fileKind(f)} · ${fmtSize(f.size || 0)}</span>
        <span class="perf-file-actions"><button class="btn btn-sm btn-ghost" data-viewff="${f.id}">View</button>
          <a class="btn btn-sm btn-ghost" href="${esc(f.file)}" download>⬇ Download</a>
          ${arrange ? `<button class="btn btn-sm btn-ghost" data-delff="${f.id}" aria-label="Delete file ${esc(f.title)}">${ico("close")}</button>` : ""}</span>
      </div>`).join("");
    const boards = p.formations.map((f) => `
      <a class="perf-form" href="#/formations?id=${f.id}">
        <b>${esc(f.title)}</b><span class="small muted">${f.dancers} dancers · ${f.scenes} formations · ${arrange ? "open" : "view"} →</span>
      </a>`).join("");
    return files + boards || `<div class="muted small">No formation yet.</div>`;
  };

  function card(p, loose) {
    return `<article class="card slash perf" data-pid="${p.id ?? ""}">
      <header class="perf-head">
        <h2 class="perf-name">${loose ? "Not in a performance yet" : esc(p.name)}</h2>
        ${!loose && gov ? `<div class="actions"><button class="btn btn-sm btn-ghost" data-editp="${p.id}">Rename</button><button class="btn btn-sm btn-ghost" data-delp="${p.id}">Delete</button></div>` : ""}
      </header>
      ${!loose && p.notes ? `<p class="muted perf-notes">${esc(p.notes)}</p>` : ""}
      <div class="perf-grid">
        <section><h4>Video</h4>${videoBlock(p)}
          ${gov ? `<button class="btn btn-sm btn-ghost" data-upv="${p.id ?? ""}">+ Video</button>` : ""}</section>
        <section><h4>Song</h4><div class="tracklist">${songBlock(p)}</div>
          ${gov ? `<button class="btn btn-sm btn-ghost" data-upm="${p.id ?? ""}">+ Song</button>` : ""}</section>
        <section><h4>Formation</h4>${formBlock(p)}
          ${arrange ? `<button class="btn btn-sm btn-ghost" data-upf="${p.id ?? ""}">+ Formation file</button>` : ""}
          ${arrange && !loose ? `<p class="small" style="margin:8px 0 0"><a class="yellow" href="#/formations?perf=${p.id}">or draw one on the board →</a></p>` : ""}</section>
      </div>
    </article>`;
  }

  async function load() {
    data = await api("/performances");
    perfList = data.performances;
    const cards = data.performances.map((p) => card(p, false));
    if (data.unsorted) cards.push(card(data.unsorted, true));
    $("#perfs").innerHTML = cards.length ? `<div class="perf-list">${cards.join("")}</div>`
      : `<div class="empty">No performances yet.${gov ? " Press “New performance” to add the first one." : " The government adds them here."}</div>`;
    const find = (key, id) => data.performances.flatMap((p) => p[key]).concat(data.unsorted?.[key] || []).find((x) => x.id === +id);
    $$("[data-watch]").forEach((el) => (el.onclick = () => watch(find("videos", el.dataset.watch))));
    $$("[data-play]").forEach((b) => (b.onclick = () => toggle(find("music", b.dataset.play))));
    $$("[data-seek]").forEach((bar) => (bar.onclick = (e) => {
      if (playing !== +bar.dataset.seek || !player.duration) return;
      const r = bar.getBoundingClientRect(); player.currentTime = ((e.clientX - r.left) / r.width) * player.duration;
    }));
    $$("[data-delm]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Delete this song?"))) return;
      if (playing === +b.dataset.delm) { player.pause(); playing = null; }
      await guard(() => api(`/music/${b.dataset.delm}`, { method: "DELETE" }), "Deleted"); load();
    }));
    $$("[data-upv]").forEach((b) => (b.onclick = () => uploadVideo(b.dataset.upv)));
    $$("[data-upm]").forEach((b) => (b.onclick = () => uploadMusic(b.dataset.upm)));
    $$("[data-upf]").forEach((b) => (b.onclick = () => uploadFormationFile(b.dataset.upf)));
    $$("[data-viewff]").forEach((b) => (b.onclick = () => viewFormationFile(find("formation_files", b.dataset.viewff))));
    $$("[data-delff]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Delete this formation file?"))) return;
      await guard(() => api(`/formation-files/${b.dataset.delff}`, { method: "DELETE" }), "Deleted"); load();
    }));
    $$("[data-editp]").forEach((b) => (b.onclick = () => perfForm(perfList.find((p) => p.id === +b.dataset.editp))));
    $$("[data-delp]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Delete this performance? Its video, song and formation stay in the club's files."))) return;
      await guard(() => api(`/performances/${b.dataset.delp}`, { method: "DELETE" }), "Performance deleted"); load();
    }));
  }

  function toggle(m) {
    if (!m) return;
    if (playing === m.id) { player.paused ? player.play() : player.pause(); }
    else { player.src = m.file; player.play().catch((e) => toast("Can't play this file: " + e.message, true)); playing = m.id; }
  }
  function tick() {
    raf = requestAnimationFrame(tick);
    $$(".track-row").forEach((row) => {
      const on = +row.dataset.id === playing;
      row.classList.toggle("playing", on && !player.paused);
      const btn = row.querySelector(".play-btn"); if (btn) btn.textContent = on && !player.paused ? "❚❚" : "▶";
      const bar = row.querySelector(".track-bar i"); if (bar) bar.style.width = on ? `${(player.currentTime / (player.duration || 1)) * 100}%` : "0%";
      const t = row.querySelector(".time"); if (t) t.textContent = on ? `${mmss(player.currentTime)} / ${mmss(player.duration)}` : "";
    });
  }
  tick();

  function perfForm(p) {
    openModal(`<h2>${p ? "Rename performance" : "New performance"}</h2>
      <form id="pf"><label class="f"><span>Performance name</span><input name="name" value="${esc(p?.name || "")}" placeholder="Nauryz Showcase" required maxlength="120"></label>
      <label class="f"><span>Notes (optional)</span><textarea name="notes" rows="2">${esc(p?.notes || "")}</textarea></label>
      <div class="actions"><button class="btn btn-red">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
    (c, close) => { c.querySelector("#pf").onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      await guard(() => api(p ? `/performances/${p.id}` : "/performances", { method: p ? "PUT" : "POST", body }), "Saved");
      close(); load();
    }; });
  }

  function watch(v) {
    if (!v) return;
    const canDel = gov;
    const yt = v.source === "youtube" ? new URL(v.file).searchParams.get("v") : null;
    openModal(`<h2 style="margin-bottom:10px">${esc(v.title)}</h2>
      ${yt ? `<div class="yt-frame"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(yt)}?autoplay=1&rel=0" title="${esc(v.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
        : `<video src="${esc(v.file)}" ${v.poster ? `poster="${esc(v.poster)}"` : ""} controls autoplay playsinline style="width:100%;max-height:70vh;background:#000;border-radius:10px"></video>`}
      ${v.description ? `<p style="margin:10px 0 0">${esc(v.description)}</p>` : ""}
      <div class="small muted" style="margin-top:6px">Uploaded by ${esc(v.uploaded_by_name || "?")}</div>
      <div class="actions" style="margin-top:14px">${yt ? `<a class="btn btn-sm" href="${esc(v.file)}" target="_blank" rel="noopener noreferrer">Open on YouTube</a>` : `<a class="btn btn-sm" href="${esc(v.file)}" download>⬇ Download</a>`}
      ${canDel ? `<button class="btn btn-sm btn-ghost" id="del">Delete</button>` : ""}<button class="btn btn-sm btn-ghost" data-close>Close</button></div>`,
    (c, close) => {
      c.querySelector("#del")?.addEventListener("click", async () => {
        if (!(await confirmBox("Delete this video?"))) return;
        await guard(() => api(`/videos/${v.id}`, { method: "DELETE" }), "Video deleted"); close(); load();
      });
      // stop the video when the window closes (an iframe is removed with the window, a <video> must be paused)
      const m = $("#modal"), stop = () => { c.querySelector("video")?.pause(); c.querySelector("iframe")?.remove(); };
      m.addEventListener("click", (e) => { if (e.target === m) stop(); }, { once: true });
      c.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", stop));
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

  const perfSelect = (pid) => `<label class="f"><span>Performance</span><select id="pp"><option value="">— none —</option>${perfList.map((p) => `<option value="${p.id}" ${String(p.id) === String(pid) ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>`;

  function uploadVideo(pid) {
    openModal(`<h2>Add a video</h2>
      <div class="albums" role="tablist" style="margin-bottom:14px"><button type="button" class="on" data-tab="file" role="tab">Upload a file</button><button type="button" data-tab="yt" role="tab">YouTube link</button></div>
      <div id="ytPane" hidden>
        <label class="f"><span>YouTube link</span><input id="ytUrl" type="url" placeholder="https://www.youtube.com/watch?v=..." autocomplete="off"></label>
        <label class="f"><span>Title</span><input id="ytTitle" placeholder="Full set, front camera" maxlength="120"></label>
        <label class="f"><span>Performance</span><select id="ytPerf"><option value="">— none —</option>${perfList.map((p) => `<option value="${p.id}" ${String(p.id) === String(pid) ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
        <p class="small muted" style="margin:0 0 12px">The video stays on YouTube and plays here on the site. Set it to Public or Unlisted, or the crew can't watch it.</p>
        <div class="actions"><button class="btn btn-red" id="ytGo">Add video</button><button class="btn btn-ghost" data-close>Cancel</button></div>
      </div>
      <div id="filePane">
      <div class="drop" id="pick">Click to choose a video<br><span class="small">mp4, mov, webm · up to 1 GB</span></div>
      <img id="prev" alt="" style="display:none;width:100%;max-height:220px;object-fit:cover;border-radius:10px;margin-top:10px">
      <div class="small muted" id="chosen" style="margin:8px 0 12px"></div>
      <label class="f"><span>Title</span><input id="t" placeholder="Full set, front camera"></label>
      ${perfSelect(pid)}
      <div class="progress" id="prog" hidden><i></i></div>
      <div class="actions"><button class="btn btn-red" id="go" disabled>Upload</button><button class="btn btn-ghost" data-close>Cancel</button></div>
      </div>`,
    (c, close) => {
      c.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => {
        c.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b));
        c.querySelector("#ytPane").hidden = b.dataset.tab !== "yt"; c.querySelector("#filePane").hidden = b.dataset.tab === "yt";
      }));
      c.querySelector("#ytGo").onclick = async (ev) => {
        const url = c.querySelector("#ytUrl").value.trim(), title = c.querySelector("#ytTitle").value.trim();
        if (!url || !title) { toast("Paste the link and give the video a title", true); return; }
        const btn = ev.target; btn.disabled = true;
        try {
          await api("/videos/link", { method: "POST", body: { url, title, performance_id: c.querySelector("#ytPerf").value ? +c.querySelector("#ytPerf").value : null } });
          toast("Video added"); close(); load();
        } catch (e) { toast(e.message, true); btn.disabled = false; }
      };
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
        fd.append("performance_id", c.querySelector("#pp").value);
        fd.append("poster", poster); fd.append("file", file);
        const go = ev.target; go.disabled = true;
        const prog = c.querySelector("#prog"); prog.hidden = false;
        try {
          await uploadForm("/videos", fd, (p) => { prog.firstChild.style.width = `${p * 100}%`; go.textContent = `Uploading ${Math.round(p * 100)}%`; });
          confetti(go, 40); toast("Video uploaded"); close(); load();
        } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = "Upload"; }
      };
    });
  }

  function uploadMusic(pid) {
    openModal(`<h2>Add a song</h2>
      <div class="drop" id="pick">Click to choose an audio file<br><span class="small">mp3, wav, m4a, aac, ogg, flac</span></div>
      <div class="small muted" id="chosen" style="margin:8px 0 12px"></div>
      <label class="f"><span>Title</span><input id="t" placeholder="Nauryz mix v2"></label>
      <label class="f"><span>Artist / notes</span><input id="a" placeholder="mixed by Aruzhan"></label>
      ${perfSelect(pid)}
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
        fd.append("performance_id", c.querySelector("#pp").value);
        fd.append("file", file);
        const go = ev.target; go.disabled = true;
        const prog = c.querySelector("#prog"); prog.hidden = false;
        try {
          await uploadForm("/music", fd, (p) => { prog.firstChild.style.width = `${p * 100}%`; go.textContent = `Uploading ${Math.round(p * 100)}%`; });
          confetti(go); toast("Song uploaded"); close(); load();
        } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = "Upload"; }
      };
    });
  }

  // Shows a formation file inside the site: PDF in a viewer, picture as an image, clip in a player.
  function viewFormationFile(f) {
    if (!f) return;
    const ext = f.file.split(".").pop().toLowerCase();
    const body = ext === "pdf"
      ? `<iframe class="ff-pdf" src="${esc(f.file)}#view=FitH" title="${esc(f.title)}"></iframe>
         <p class="small muted" style="margin:8px 0 0">If the PDF does not show here (some phones), use Open in a new tab or Download.</p>`
      : ["mp4", "mov", "webm"].includes(ext)
        ? `<video src="${esc(f.file)}" controls autoplay playsinline style="width:100%;max-height:72vh;background:#000;border-radius:10px"></video>`
        : `<img src="${esc(f.file)}" alt="${esc(f.title)}" style="display:block;max-width:100%;max-height:72vh;margin:0 auto;border-radius:10px">`;
    openModal(`<h2 style="margin-bottom:10px">${esc(f.title)}</h2>${body}
      <div class="actions" style="margin-top:14px"><a class="btn btn-sm" href="${esc(f.file)}" download>⬇ Download</a>
      <a class="btn btn-sm btn-ghost" href="${esc(f.file)}" target="_blank" rel="noopener noreferrer">Open in a new tab</a>
      <button class="btn btn-sm btn-ghost" data-close>Close</button></div>`,
    (c) => {
      const m = $("#modal"), stop = () => c.querySelector("video")?.pause();
      m.addEventListener("click", (e) => { if (e.target === m) stop(); }, { once: true });
      c.querySelectorAll("[data-close]").forEach((x) => x.addEventListener("click", stop));
    });
    $("#modalCard").style.width = "min(1000px, 100%)";
  }

  function uploadFormationFile(pid) {
    openModal(`<h2>Add a formation file</h2>
      <div class="drop" id="pick">Click to choose a file<br><span class="small">PDF, image (png, jpg, webp) or short video · up to 100 MB</span></div>
      <div class="small muted" id="chosen" style="margin:8px 0 12px"></div>
      <label class="f"><span>Title</span><input id="t" placeholder="Nauryz formations, all parts" maxlength="120"></label>
      ${perfSelect(pid)}
      <div class="progress" id="prog" hidden><i></i></div>
      <div class="actions"><button class="btn btn-red" id="go" disabled>Upload</button><button class="btn btn-ghost" data-close>Cancel</button></div>`,
    (c, close) => {
      let file = null;
      c.querySelector("#pick").onclick = async () => {
        [file] = await pickFiles({ accept: ".pdf,.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm,application/pdf,image/*,video/*" });
        if (!file) return;
        c.querySelector("#chosen").textContent = `${file.name} · ${fmtSize(file.size)}`;
        if (!c.querySelector("#t").value) c.querySelector("#t").value = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
        c.querySelector("#go").disabled = false;
      };
      c.querySelector("#go").onclick = async (ev) => {
        const fd = new FormData();
        fd.append("title", c.querySelector("#t").value.trim() || file.name);
        fd.append("performance_id", c.querySelector("#pp").value);
        fd.append("file", file);
        const go = ev.target; go.disabled = true;
        const prog = c.querySelector("#prog"); prog.hidden = false;
        try {
          await uploadForm("/formation-files", fd, (p) => { prog.firstChild.style.width = `${p * 100}%`; go.textContent = `Uploading ${Math.round(p * 100)}%`; });
          toast("Formation file added"); close(); load();
        } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = "Upload"; }
      };
    });
  }

  $("#addP")?.addEventListener("click", () => perfForm(null));
  await load();
  return () => { player.pause(); cancelAnimationFrame(raf); };
}
