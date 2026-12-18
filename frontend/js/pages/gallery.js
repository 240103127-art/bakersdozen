// Shared club photo gallery with albums.
import { confirmBox, api, state, esc, isGov, guard, openModal, resizeImage, pickFiles, toast, fmtDay, confetti, serverLimits, $, $$ } from "../core.js";

export default async function gallery(view) {
  let photos = [], album = "All";
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">our memories</div><h1 class="page-title">The <span class="red">gallery</span></h1>
    <p class="sub">All our photos together, sorted into albums. Anyone in the club can add photos.</p></div>
    <button class="btn btn-red" id="up">+ Add photos</button>
  </div>
  <div class="albums" id="albums"></div>
  <div id="grid"></div>`;

  async function load() {
    photos = await api("/gallery");
    const counts = photos.reduce((a, p) => ((a[p.album] = (a[p.album] || 0) + 1), a), {});
    if (album !== "All" && !counts[album]) album = "All";
    $("#albums").innerHTML = [["All", photos.length], ...Object.entries(counts)]
      .map(([a, n]) => `<button data-a="${esc(a)}" class="${a === album ? "on" : ""}">${esc(a)}<small>${n}</small></button>`).join("");
    $$("#albums button").forEach((b) => (b.onclick = () => { album = b.dataset.a; load(); }));
    const shown = album === "All" ? photos : photos.filter((p) => p.album === album);
    $("#grid").innerHTML = shown.length ? `<div class="masonry">${shown.map((p, i) => `
      <div class="ph" data-i="${i}"><img src="${esc(p.thumb)}" alt="${esc(p.caption || "")}" loading="lazy"><span>${esc(p.caption || p.album)}</span></div>`).join("")}</div>`
      : `<div class="drop" id="drop0">No photos yet. Click here or drop photos to start the album 📸</div>`;
    $$(".ph").forEach((el) => (el.onclick = () => lightbox(shown, +el.dataset.i)));
    $("#drop0")?.addEventListener("click", () => upload());
  }

  function lightbox(list, i) {
    const lb = document.createElement("div");
    lb.className = "lightbox";
    document.body.appendChild(lb);
    const show = () => {
      const p = list[i];
      const canDel = isGov() || p.uploaded_by === state.user.id;
      lb.innerHTML = `<img src="${esc(p.file)}" alt="">
        <button class="lb-nav" style="left:16px" data-n="-1">‹</button><button class="lb-nav" style="right:16px" data-n="1">›</button>
        <div class="lb-bar"><span>${esc(p.caption || "")}${p.caption ? " · " : ""}${esc(p.album)} · by ${esc(p.uploaded_by_name || "?")} · ${fmtDay(p.created_at.slice(0, 10))}</span>
        <a class="btn btn-sm" href="${esc(p.file)}" download>Download</a>
        ${canDel ? `<button class="btn btn-sm btn-ghost" data-del>Delete</button>` : ""}
        <button class="btn btn-sm btn-ghost" data-x>Close</button></div>`;
    };
    const close = () => { lb.remove(); document.removeEventListener("keydown", key); };
    const key = (e) => { if (e.key === "Escape") close(); if (e.key === "ArrowRight") { i = (i + 1) % list.length; show(); } if (e.key === "ArrowLeft") { i = (i - 1 + list.length) % list.length; show(); } };
    lb.onclick = async (e) => {
      if (e.target === lb || e.target.dataset.x !== undefined) return close();
      const n = e.target.dataset.n;
      if (n) { i = (i + +n + list.length) % list.length; show(); }
      if (e.target.dataset.del !== undefined) {
        if (!(await confirmBox("Delete this photo?"))) return;
        await guard(() => api(`/gallery/${list[i].id}`, { method: "DELETE" }), "Photo deleted");
        close(); load();
      }
    };
    document.addEventListener("keydown", key);
    show();
  }

  async function upload(files = null) {
    const albums = [...new Set(photos.map((p) => p.album))];
    openModal(`<h2>Add photos</h2>
      <div class="drop" id="drop">Click to choose photos, or drop them here</div>
      <div class="small muted" id="picked" style="margin:8px 0 14px"></div>
      <label class="f"><span>Album</span><input id="alb" list="albList" value="${esc(album !== "All" ? album : albums[0] || "Us")}"><datalist id="albList">${albums.map((a) => `<option value="${esc(a)}">`).join("")}</datalist></label>
      <label class="f"><span>Caption (optional)</span><input id="cap" placeholder="After the Nauryz show"></label>
      <div class="actions"><button class="btn btn-red" id="go" disabled>Upload</button><button class="btn btn-ghost" data-close>Cancel</button></div>`,
    (c, close) => {
      let chosen = files || [];
      const upd = () => { c.querySelector("#picked").textContent = chosen.length ? `${chosen.length} photo${chosen.length > 1 ? "s" : ""} selected` : ""; c.querySelector("#go").disabled = !chosen.length; };
      upd();
      const drop = c.querySelector("#drop");
      drop.onclick = async () => { chosen = (await pickFiles({ multiple: true })).filter((f) => f.type.startsWith("image/")); upd(); };
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
      drop.ondragleave = () => drop.classList.remove("over");
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); chosen = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/")); upd(); };
      c.querySelector("#go").onclick = async () => {
        const go = c.querySelector("#go");
        go.disabled = true;
        const alb = c.querySelector("#alb").value.trim() || "Us", cap = c.querySelector("#cap").value.trim() || null;
        try {
          // the live site takes one photo per request (its server accepts at most 4.5 MB at a time)
          const per = (await serverLimits()).upload_limit_mb ? 1 : 4;
          for (let k = 0; k < chosen.length; k += per) {
            go.textContent = `Uploading ${Math.min(k + per, chosen.length)}/${chosen.length}…`;
            const images = await Promise.all(chosen.slice(k, k + per).map((f) => resizeImage(f, 2000, 0.88)));
            await api("/gallery", { method: "POST", body: { album: alb, caption: cap, images } });
          }
          toast(`${chosen.length} photo${chosen.length > 1 ? "s" : ""} added 📸`); confetti(go);
          album = alb; close(); load();
        } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = "Upload"; }
      };
    });
  }

  $("#up").onclick = () => upload();
  view.ondragover = (e) => e.preventDefault();
  view.ondrop = (e) => { e.preventDefault(); const fs = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/")); if (fs.length) upload(fs); };
  await load();
}
