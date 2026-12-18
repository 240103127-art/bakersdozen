// Formations board, inspired by choreography apps: colored circles on a stage, one scene per formation,
// animated transitions, paths, templates. Coordinates are stage percent (x left→right, y back→front).
import { confirmBox, numberBox, api, esc, guard, toast, PALETTE, initials, textColorFor, fmtDay, avatar, canArrange, isGov, state, pickFiles, resizeImage, $, $$ } from "../core.js";
import { miniStage } from "../stage-mini.js";

const W = 160, H = 100; // svg units; x% * 1.6, y% * 1
const SHAPES = { lines: "Lines", staggered: "Staggered window", v: "V", inverted_v: "Inverted V", pyramid: "Pyramid", diagonal: "Diagonal",
  circle: "Circle", arc: "Arc", block: "Block", two_groups: "Two groups" };
// Minimal PDF writer: every page is one JPEG on an A4 landscape sheet.
function buildPdf(pages) {
  const PW = 842, PH = 595, enc = new TextEncoder(), parts = [], offsets = [];
  let len = 0;
  const push = (d) => { const u = typeof d === "string" ? enc.encode(d) : d; parts.push(u); len += u.length; };
  const obj = (n, fn) => { offsets[n] = len; push(`${n} 0 obj\n`); fn(); push("\nendobj\n"); };
  push("%PDF-1.4\n");
  obj(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => push(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`));
  pages.forEach((p, i) => {
    const pg = 3 + i * 3, k = Math.min(PW / p.w, PH / p.h), iw = (p.w * k).toFixed(2), ih = (p.h * k).toFixed(2);
    const content = `0 0 0 rg 0 0 ${PW} ${PH} re f q ${iw} 0 0 ${ih} ${((PW - iw) / 2).toFixed(2)} ${((PH - ih) / 2).toFixed(2)} cm /Im0 Do Q`;
    obj(pg, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${pg + 2} 0 R >> >> /Contents ${pg + 1} 0 R >>`));
    obj(pg + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(pg + 2, () => { push(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`); push(p.bytes); push("\nendstream"); });
  });
  const n = 3 + pages.length * 3, xref = len;
  push(`xref\n0 ${n}\n0000000000 65535 f \n` + offsets.slice(1, n).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join(""));
  push(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}

const uid = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function blank() {
  return { title: "New arrangement", event_id: null, performance_id: null, data: { dancers: [], scenes: [{ id: uid(), name: "Opening", counts: 8, pos: {} }] } };
}

export default async function formations(view) {
  let members = [], perfs = [], saved = [];
  let doc = blank(), docId = null, sceneIdx = 0, selected = null, dirty = false;
  let opts = { snap: true, paths: true, names: true };
  let playing = null;

  const edit = canArrange();
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">choreo board</div><h1 class="page-title">Forma<span class="red">tions</span></h1>
    <p class="small" style="margin:6px 0 0"><a href="#/performances" class="yellow">← Back to performances</a></p>
    <p class="sub">${edit ? "Drag the dancers around the stage, make a new formation for every part of the song, then press play to watch the transitions." : "The arrangements from the Vice Head. Pick one and press play to see where you stand."}</p></div>
  </div>
  <div class="fm-wrap ${edit ? "" : "view-only"}">
    <aside class="fm-panel">
      <h4>Arrangement</h4>
      <label class="f"><span>Title</span><input id="fTitle"></label>
      <label class="f"><span>Performance</span><select id="fEvent"><option value="">— none —</option></select></label>
      <div class="actions" style="margin-bottom:16px"><button class="btn btn-sm btn-red" id="fSave" data-edit>Save</button><button class="btn btn-sm btn-ghost" id="fNew" data-edit>New</button>
      <button class="btn btn-sm btn-ghost" id="fPng" title="Download this formation as a PNG picture">PNG</button><button class="btn btn-sm btn-y" id="fPdf" title="Download all formations of this arrangement as a PDF">⬇ PDF</button><button class="btn btn-sm btn-ghost" id="fDel" data-edit>Delete</button></div>
      ${edit ? "" : `<div class="note" style="margin-bottom:14px">Only the Vice Head (and the Head) can change arrangements.</div>`}
      <h4>Saved</h4><div class="saved-list" id="fSaved"></div>
    </aside>
    <section>
      <div class="stage-box">
        <div class="stage-toolbar">
          <select id="tpl" data-edit>${Object.entries(SHAPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
          <button class="btn btn-sm btn-y" id="applyTpl" data-edit>Apply</button>
          <span class="sep" data-edit></span>
          <label data-edit><input type="checkbox" id="oSnap" checked> snap</label>
          <label><input type="checkbox" id="oPaths" checked> paths</label>
          <label><input type="checkbox" id="oNames" checked> names</label>
          <span class="sep"></span>
          <button class="btn btn-sm btn-ghost" id="mirror" title="Mirror left/right" data-edit>⇋ Mirror</button>
          <span style="flex:1"></span>
          <button class="btn btn-sm btn-ghost" id="prevS">◀</button>
          <button class="btn btn-sm btn-red" id="play">▶ Play</button>
          <button class="btn btn-sm btn-ghost" id="nextS">▶</button>
        </div>
        <svg class="stage" id="stage" viewBox="0 0 ${W} ${H + 8}" xmlns="http://www.w3.org/2000/svg"></svg>
        <div class="scenes" id="scenes"></div>
        <div class="row" style="margin-top:8px;align-items:end" data-edit>
          <label class="f" style="margin:0"><span>Formation name</span><input id="sName"></label>
          <label class="f" style="margin:0;flex:0 0 110px"><span>Counts (8s)</span><input type="number" min="1" id="sCounts"></label>
          <div class="actions" style="flex:0 0 auto"><button class="btn btn-sm btn-ghost" id="dupS">Duplicate</button><button class="btn btn-sm btn-ghost" id="delS">Delete</button></div>
        </div>
      </div>
    </section>
    <aside class="fm-panel">
      <h4>Dancers <span id="dCount"></span></h4>
      <div data-edit>
      <div class="row" style="gap:6px;margin-bottom:8px"><select id="addMember"><option value="">+ add member…</option></select></div>
      <div class="row" style="gap:6px;margin-bottom:8px"><input id="customName" placeholder="or type a name"><button class="btn btn-sm" id="addCustom" style="flex:0 0 auto">Add</button></div>
      <div class="actions" style="margin-bottom:10px"><button class="btn btn-sm btn-ghost" id="addAll">All members</button><button class="btn btn-sm btn-ghost" id="addN">+ N dancers</button></div>
      </div>
      <div class="roster" id="roster"></div>
      <p class="small muted" style="margin-top:10px">${edit ? "Click a photo in the list to change it. Click a dancer on the stage and use the arrow keys to nudge. The audience is at the bottom." : "The audience is at the bottom."}</p>
    </aside>
  </div>`;

  const stage = $("#stage");
  const scene = () => doc.data.scenes[sceneIdx];
  const dancers = () => doc.data.dancers;
  const markDirty = () => { dirty = true; $("#fSave").textContent = "Save*"; };

  // ---------- rendering ----------
  function stageBg() {
    let g = "";
    for (let x = 0; x <= 100; x += 10) g += `<line x1="${x * 1.6}" y1="0" x2="${x * 1.6}" y2="${H}" stroke="${x === 50 ? "#4a3f36" : "#221e1a"}" stroke-width="${x === 50 ? 0.4 : 0.25}" ${x === 50 ? 'stroke-dasharray="1.5 1.5"' : ""}/>`;
    for (let y = 0; y <= 100; y += 10) g += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="${y === 50 ? "#4a3f36" : "#221e1a"}" stroke-width="${y === 50 ? 0.4 : 0.25}" ${y === 50 ? 'stroke-dasharray="1.5 1.5"' : ""}/>`;
    const lbl = (x, y, t, a = "middle") => `<text x="${x}" y="${y}" fill="#6a5d52" font-size="2.6" font-family="Barlow Condensed, sans-serif" font-weight="700" letter-spacing=".5" text-anchor="${a}">${t}</text>`;
    return `<rect width="${W}" height="${H}" fill="#141210"/>${g}
      ${lbl(W / 2, 4, "UPSTAGE")}${lbl(2, H / 2, "STAGE R", "start")}${lbl(W - 2, H / 2, "STAGE L", "end")}
      <rect x="0" y="${H}" width="${W}" height="8" fill="#000"/><rect x="0" y="${H}" width="${W}" height="1" fill="#e10600"/>
      <text x="${W / 2}" y="${H + 6}" fill="#e10600" font-size="3.8" font-family="Barlow Condensed, sans-serif" font-weight="800" letter-spacing="2" text-anchor="middle">AUDIENCE</text>`;
  }

  function posOf(d, sc = scene()) { return sc.pos[d.id] || null; }
  function photoOf(d) { return (d.memberId && members.find((m) => m.id === d.memberId)?.photo) || d.photo || null; }

  function render(livePos = null) {
    const sc = scene();
    const prev = doc.data.scenes[sceneIdx - 1];
    let paths = "";
    if (opts.paths && prev && !livePos) {
      for (const d of dancers()) {
        const a = posOf(d, prev), b = posOf(d, sc);
        if (a && b && (a[0] !== b[0] || a[1] !== b[1])) {
          paths += `<circle cx="${a[0] * 1.6}" cy="${a[1]}" r="2.6" fill="none" stroke="${d.color}" stroke-opacity=".35" stroke-width=".4" stroke-dasharray="1 .8"/>
            <line x1="${a[0] * 1.6}" y1="${a[1]}" x2="${b[0] * 1.6}" y2="${b[1]}" stroke="${d.color}" stroke-opacity=".55" stroke-width=".45" stroke-dasharray="1.2 .9" marker-end="url(#arr)"/>`;
        }
      }
    }
    const dots = dancers().map((d, i) => {
      const p = livePos ? livePos[d.id] : posOf(d);
      if (!p) return "";
      const [x, y] = [p[0] * 1.6, p[1]];
      const tc = textColorFor(d.color), ph = photoOf(d), sel = selected === d.id;
      return `<g class="dancer" data-id="${d.id}" transform="translate(${x} ${y})">
        <circle r="4.8" fill="#000" opacity=".35" cy=".8"/>
        ${ph ? `<clipPath id="cp-${d.id}"><circle r="4.2"/></clipPath>
          <circle r="4.2" fill="#222"/><image href="${esc(ph)}" x="-4.2" y="-4.2" width="8.4" height="8.4" preserveAspectRatio="xMidYMid slice" clip-path="url(#cp-${d.id})"/>`
          : `<circle r="4.2" fill="${d.color}"/><text y="1.15" font-size="3" text-anchor="middle" fill="${tc}">${esc(initials(d.name) || i + 1)}</text>`}
        <circle r="4.45" fill="none" stroke="${sel ? "#ffd60a" : d.color}" stroke-width="${sel ? 0.8 : 0.55}"/>
        ${opts.names ? `<text y="7.6" font-size="2.2" text-anchor="middle" fill="#ddd" font-weight="600">${esc(d.name.split(" ")[0].slice(0, 10))}</text>` : ""}
      </g>`;
    }).join("");
    stage.innerHTML = `<defs><marker id="arr" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="3" markerHeight="3" orient="auto"><path d="M0 0L6 3L0 6z" fill="#888"/></marker></defs>${stageBg()}${paths}${dots}`;
  }

  function renderScenes() {
    $("#scenes").innerHTML = doc.data.scenes.map((s, i) => {
      const ds = dancers().filter((d) => s.pos[d.id]);
      return `<div class="scene ${i === sceneIdx ? "on" : ""}" data-i="${i}">${miniStage(ds.map((d) => s.pos[d.id]), { colors: ds.map((d) => d.color), photos: ds.map((d) => photoOf(d)), w: 160, h: 100 })}
        <div class="nm"><span>${i + 1}. ${esc(s.name)}</span><span class="muted">${s.counts}×8</span></div></div>`;
    }).join("") + (edit ? `<div class="scene add" id="addScene">+ Formation</div>` : "");
    $$("#scenes .scene[data-i]").forEach((el) => (el.onclick = () => { stop(); sceneIdx = +el.dataset.i; syncScene(); }));
    $("#addScene")?.addEventListener("click", () => duplicateScene());
    $("#sName").value = scene().name;
    $("#sCounts").value = scene().counts;
  }

  function renderRoster() {
    $("#dCount").textContent = `(${dancers().length})`;
    $("#roster").innerHTML = dancers().map((d) => `
      <div class="roster-item ${selected === d.id ? "sel" : ""}" data-id="${d.id}">
        <span data-photo title="${edit ? "Change photo" : ""}">${avatar({ full_name: d.name, color: d.color, photo: photoOf(d) }, "sm")}</span>
        <input type="text" value="${esc(d.name)}" data-name ${edit ? "" : "readonly"}>
        ${edit ? `<input type="color" value="${esc(d.color)}" data-color title="Ring color"><button class="icon-btn" data-rm title="Remove">✕</button>` : ""}
      </div>`).join("") || `<div class="empty small">${edit ? "No dancers yet. Add members or names above." : "No dancers in this arrangement."}</div>`;
    $$("#roster .roster-item").forEach((row) => {
      const d = dancers().find((x) => x.id === row.dataset.id);
      row.onclick = (e) => { if (e.target.tagName !== "INPUT" && !e.target.dataset.rm) { selected = d.id; renderAll(); } };
      if (!edit) return;
      row.querySelector("[data-photo]").onclick = (e) => { e.stopPropagation(); setPhoto(d); };
      row.querySelector("[data-color]").oninput = (e) => { d.color = e.target.value; markDirty(); render(); renderScenes(); };
      row.querySelector("[data-name]").onchange = (e) => { d.name = e.target.value || "Dancer"; markDirty(); render(); };
      row.querySelector("[data-rm]").onclick = () => {
        doc.data.dancers = dancers().filter((x) => x.id !== d.id);
        doc.data.scenes.forEach((s) => delete s.pos[d.id]);
        markDirty(); renderAll();
      };
    });
    const used = new Set(dancers().map((d) => d.memberId).filter(Boolean));
    $("#addMember").innerHTML = `<option value="">+ add member…</option>` + members.filter((m) => !used.has(m.id)).map((m) => `<option value="${m.id}">${esc(m.full_name)}</option>`).join("");
  }

  function renderAll() { render(); renderScenes(); renderRoster(); }

  // Photo for a dancer: members get it saved to their profile, custom dancers keep a small photo in the arrangement.
  async function setPhoto(d) {
    const [f] = await pickFiles(); if (!f) return;
    if (d.memberId && (isGov() || d.memberId === state.user.id)) {
      const image = await resizeImage(f, 640, 0.9, true);
      const r = await guard(() => api(`/members/${d.memberId}/photo`, { method: "POST", body: { image } }), "Photo saved to their profile");
      const m = members.find((x) => x.id === d.memberId); if (m) m.photo = r.photo;
    } else {
      d.photo = await resizeImage(f, 160, 0.85, true);
      markDirty();
    }
    renderAll();
  }
  function syncScene() { selected = selected; render(); renderScenes(); }

  // ---------- dancers ----------
  function freeSpot() {
    const taken = Object.values(scene().pos);
    for (let y = 60; y <= 90; y += 10) for (let x = 15; x <= 85; x += 10) {
      if (!taken.some(([a, b]) => Math.abs(a - x) < 6 && Math.abs(b - y) < 6)) return [x, y];
    }
    return [50, 50];
  }
  function addDancer(name, color, memberId = null) {
    const d = { id: uid(), name, color: color || PALETTE[dancers().length % PALETTE.length], memberId };
    dancers().push(d);
    doc.data.scenes.forEach((s, i) => { s.pos[d.id] = i === sceneIdx ? freeSpot() : (s.pos[d.id] || [...freeSpot()]); });
    markDirty();
    return d;
  }

  // ---------- scenes ----------
  function duplicateScene() {
    const s = scene();
    doc.data.scenes.splice(sceneIdx + 1, 0, { id: uid(), name: `Formation ${doc.data.scenes.length + 1}`, counts: s.counts, pos: JSON.parse(JSON.stringify(s.pos)) });
    sceneIdx++; markDirty(); renderScenes(); render();
  }

  // ---------- drag ----------
  let drag = null;
  const toStage = (e) => {
    const pt = stage.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(stage.getScreenCTM().inverse());
    return [clamp(p.x / 1.6, 2, 98), clamp(p.y, 2, 98)];
  };
  stage.addEventListener("pointerdown", (e) => {
    if (playing || !edit) return;
    const g = e.target.closest(".dancer");
    if (!g) { selected = null; render(); renderRoster(); return; }
    selected = g.dataset.id;
    const [x, y] = toStage(e), p = scene().pos[selected];
    drag = { id: selected, off: [p[0] - x, p[1] - y] };
    stage.setPointerCapture(e.pointerId);
    render(); renderRoster();
  });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) return;
    let [x, y] = toStage(e);
    x += drag.off[0]; y += drag.off[1];
    if (opts.snap) { x = Math.round(x / 2.5) * 2.5; y = Math.round(y / 2.5) * 2.5; }
    scene().pos[drag.id] = [clamp(+x.toFixed(1), 2, 98), clamp(+y.toFixed(1), 2, 98)];
    render();
  });
  const endDrag = () => { if (drag) { drag = null; markDirty(); renderScenes(); } };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  const onKey = (e) => {
    if (!edit || !selected || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!k) return;
    e.preventDefault();
    const p = scene().pos[selected]; if (!p) return;
    const s = e.shiftKey ? 5 : 1;
    scene().pos[selected] = [clamp(p[0] + k[0] * s, 2, 98), clamp(p[1] + k[1] * s, 2, 98)];
    markDirty(); render();
  };
  document.addEventListener("keydown", onKey);

  // ---------- playback ----------
  function stop() { if (playing) { cancelAnimationFrame(playing.raf); playing = null; $("#play").textContent = "▶ Play"; render(); } }
  function play() {
    if (playing) return stop();
    if (doc.data.scenes.length < 2) return toast("Add at least 2 formations to play", true);
    const start = sceneIdx >= doc.data.scenes.length - 1 ? 0 : sceneIdx;
    sceneIdx = start; renderScenes();
    $("#play").textContent = "■ Stop";
    const TRANS = 1100, HOLD = 700;
    let t0 = performance.now(), i = start;
    playing = { raf: 0 };
    const step = (now) => {
      if (!playing) return;
      const el = now - t0;
      if (i >= doc.data.scenes.length - 1) { stop(); return; }
      const a = doc.data.scenes[i], b = doc.data.scenes[i + 1];
      if (el < HOLD) { render(); }
      else if (el < HOLD + TRANS) {
        const t = ease((el - HOLD) / TRANS), live = {};
        for (const d of dancers()) {
          const p = a.pos[d.id], q = b.pos[d.id] || p;
          if (p) live[d.id] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        }
        render(live);
      } else { i++; sceneIdx = i; t0 = now; renderScenes(); render(); }
      playing.raf = requestAnimationFrame(step);
    };
    playing.raf = requestAnimationFrame(step);
  }

  // ---------- persistence ----------
  async function loadSaved() {
    saved = await api("/formations");
    $("#fSaved").innerHTML = saved.map((f) => `<a href="javascript:void 0" data-id="${f.id}" class="${f.id === docId ? "on" : ""}"><b>${esc(f.title)}</b><br>
      <span class="muted small">${f.dancers} dancers · ${f.scenes} formations${f.performance ? " · " + esc(f.performance) : ""}</span></a>`).join("") || `<div class="muted small">Nothing saved yet.</div>`;
    $$("#fSaved a").forEach((a) => (a.onclick = () => open(+a.dataset.id)));
  }
  async function open(id) {
    if (edit && dirty && !(await confirmBox("Discard unsaved changes?", { ok: "Discard" }))) return;
    stop();
    const f = await api(`/formations/${id}`);
    doc = { title: f.title, event_id: f.event_id, performance_id: f.performance_id, data: f.data };
    if (!doc.data.scenes?.length) doc.data.scenes = blank().data.scenes;
    doc.data.dancers ||= [];
    docId = id; sceneIdx = 0; selected = null; dirty = false;
    syncMeta(); renderAll(); loadSaved(); $("#fSave").textContent = "Save";
  }
  function syncMeta() { $("#fTitle").value = doc.title; $("#fEvent").value = doc.performance_id || ""; }
  async function save() {
    doc.title = $("#fTitle").value.trim() || "Untitled";
    doc.performance_id = $("#fEvent").value ? +$("#fEvent").value : null;
    if (docId) await guard(() => api(`/formations/${docId}`, { method: "PUT", body: doc }), "Saved ✔");
    else { const r = await guard(() => api("/formations", { method: "POST", body: doc }), "Saved ✔"); docId = r.id; }
    dirty = false; $("#fSave").textContent = "Save"; loadSaved();
  }

  async function toDataUrl(url) {
    if (url.startsWith("data:")) return url;
    const b = await (await fetch(url)).blob();
    return new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
  }
  // Draws the current formation (stage + title + logo) on a canvas.
  async function sceneCanvas() {
    const clone = stage.cloneNode(true);
    for (const im of clone.querySelectorAll("image")) {
      try { im.setAttribute("href", await toDataUrl(im.getAttribute("href"))); } catch { /* skip */ }
    }
    clone.setAttribute("width", 1600); clone.setAttribute("height", 1080);
    const xml = new XMLSerializer().serializeToString(clone);
    const load = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
    const img = await load("data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml));
    const c = document.createElement("canvas"); c.width = 1600; c.height = 1180;
    const x = c.getContext("2d");
    x.fillStyle = "#070707"; x.fillRect(0, 0, c.width, c.height);
    if (img) x.drawImage(img, 0, 0, 1600, 1080);
    x.fillStyle = "#fff"; x.font = "800 54px 'Barlow Condensed', 'Oswald', sans-serif"; x.fillText(`${doc.title} — ${scene().name}`.toUpperCase(), 30, 1150);
    const logo = await load("/assets/logo.png");
    if (logo) x.drawImage(logo, 1600 - 110, 1080, 96, 96);
    return c;
  }
  const saveBlob = (blob, name) => { const a = document.createElement("a"); a.download = name.replace(/[^\w.-]+/g, "_"); a.href = URL.createObjectURL(blob); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  async function exportPng() {
    const c = await sceneCanvas();
    c.toBlob((b) => saveBlob(b, `${doc.title}-${sceneIdx + 1}.png`), "image/png");
  }
  // PDF with one page for every formation of the arrangement (no library: one JPEG per A4 landscape page)
  async function exportPdf() {
    if (!doc.data.scenes.length) return toast("Nothing to export yet", true);
    stop();
    const keep = sceneIdx, pages = [];
    $("#fPdf").disabled = true; toast("Making the PDF…");
    try {
      for (let i = 0; i < doc.data.scenes.length; i++) {
        sceneIdx = i; render();
        const c = await sceneCanvas();
        const bin = atob(c.toDataURL("image/jpeg", 0.9).split(",")[1]);
        pages.push({ w: c.width, h: c.height, bytes: Uint8Array.from(bin, (ch) => ch.charCodeAt(0)) });
      }
    } finally { sceneIdx = keep; renderAll(); $("#fPdf").disabled = false; }
    saveBlob(buildPdf(pages), `${doc.title}.pdf`);
  }

  // ---------- import from the AI girls ----------
  function importFromChat() {
    const raw = sessionStorage.getItem("bd_import_formation");
    if (!raw) return false;
    sessionStorage.removeItem("bd_import_formation");
    const a = JSON.parse(raw);
    doc = blank(); docId = null; sceneIdx = 0; dirty = true;
    doc.title = `${a.shape.toUpperCase()} for ${a.n}`;
    doc.data.scenes[0].name = a.shape.replace("_", " ");
    a.points.forEach((p, i) => {
      const m = members[i];
      const d = { id: uid(), name: m ? m.full_name : `Dancer ${i + 1}`, color: m ? m.color : PALETTE[i % PALETTE.length], memberId: m ? m.id : null };
      doc.data.dancers.push(d);
      doc.data.scenes[0].pos[d.id] = p;
    });
    syncMeta(); renderAll(); $("#fSave").textContent = "Save*";
    toast(edit ? "Formation from the girls loaded 💃" : "Preview from the girls (only the Vice Head can save it)");
    return true;
  }
  const onImport = () => importFromChat();
  window.addEventListener("bd-import-formation", onImport);

  // ---------- wire up ----------
  $("#oSnap").onchange = (e) => (opts.snap = e.target.checked);
  $("#oPaths").onchange = (e) => { opts.paths = e.target.checked; render(); };
  $("#oNames").onchange = (e) => { opts.names = e.target.checked; render(); };
  $("#play").onclick = play;
  $("#prevS").onclick = () => { stop(); sceneIdx = Math.max(0, sceneIdx - 1); syncScene(); };
  $("#nextS").onclick = () => { stop(); sceneIdx = Math.min(doc.data.scenes.length - 1, sceneIdx + 1); syncScene(); };
  $("#dupS").onclick = duplicateScene;
  $("#delS").onclick = () => {
    if (doc.data.scenes.length < 2) return toast("Need at least one formation", true);
    doc.data.scenes.splice(sceneIdx, 1); sceneIdx = Math.max(0, sceneIdx - 1); markDirty(); renderScenes(); render();
  };
  $("#sName").oninput = (e) => { scene().name = e.target.value; markDirty(); renderScenes(); $("#sName").focus(); };
  $("#sCounts").onchange = (e) => { scene().counts = Math.max(1, +e.target.value || 1); markDirty(); renderScenes(); };
  $("#mirror").onclick = () => { for (const k in scene().pos) scene().pos[k][0] = +(100 - scene().pos[k][0]).toFixed(1); markDirty(); render(); renderScenes(); };
  $("#applyTpl").onclick = async () => {
    const n = dancers().length;
    if (!n) return toast("Add dancers first", true);
    const { points } = await guard(() => api(`/formation-template?n=${n}&shape=${$("#tpl").value}`));
    dancers().forEach((d, i) => (scene().pos[d.id] = points[i]));
    markDirty(); render(); renderScenes();
  };
  $("#addMember").onchange = (e) => {
    const m = members.find((x) => x.id === +e.target.value);
    if (m) { addDancer(m.full_name, m.color, m.id); renderAll(); }
  };
  $("#addCustom").onclick = () => { const n = $("#customName").value.trim(); if (n) { addDancer(n); $("#customName").value = ""; renderAll(); } };
  $("#customName").onkeydown = (e) => { if (e.key === "Enter") $("#addCustom").click(); };
  $("#addAll").onclick = () => {
    const used = new Set(dancers().map((d) => d.memberId));
    members.filter((m) => !used.has(m.id)).forEach((m) => addDancer(m.full_name, m.color, m.id));
    renderAll();
  };
  $("#addN").onclick = async () => {
    const n = await numberBox("How many dancers to add?", { value: 13, min: 1, max: 40, presets: [8, 10, 13, 15, 20], ok: "Add" });
    if (n) { const base = dancers().length; for (let i = 0; i < n; i++) addDancer(`Dancer ${base + i + 1}`); renderAll(); }
  };
  $("#fTitle").oninput = markDirty;
  $("#fEvent").onchange = markDirty;
  $("#fSave").onclick = save;
  $("#fNew").onclick = async () => { if (dirty && !(await confirmBox("Discard unsaved changes?", { ok: "Discard" }))) return; stop(); doc = blank(); docId = null; sceneIdx = 0; dirty = false; syncMeta(); renderAll(); loadSaved(); };
  $("#fDel").onclick = async () => {
    if (!docId) return;
    if (!(await confirmBox("Delete this arrangement?"))) return;
    await guard(() => api(`/formations/${docId}`, { method: "DELETE" }), "Deleted");
    doc = blank(); docId = null; sceneIdx = 0; dirty = false; syncMeta(); renderAll(); loadSaved();
  };
  $("#fPng").onclick = exportPng;
  $("#fPdf").onclick = exportPdf;

  if (!edit) { $$("[data-edit]", view).forEach((el) => (el.style.display = "none")); $("#fTitle").readOnly = true; $("#fEvent").disabled = true; }
  let perfData;
  [members, perfData] = await Promise.all([api("/members"), api("/performances")]);
  perfs = perfData.performances;
  $("#fEvent").insertAdjacentHTML("beforeend", perfs.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join(""));
  await loadSaved();
  // arriving from the Performances page: ?id=<formation> opens it, ?perf=<performance> starts a new one for it
  const q = new URLSearchParams(location.hash.split("?")[1] || "");
  if (q.get("id") && saved.some((f) => f.id === +q.get("id"))) await open(+q.get("id"));
  else if (!importFromChat()) {
    if (q.get("perf") && edit) { doc.performance_id = +q.get("perf"); const p = perfs.find((x) => x.id === doc.performance_id); if (p) doc.title = p.name; syncMeta(); renderAll(); }
    else if (!edit && saved[0]) await open(saved[0].id);
    else { syncMeta(); renderAll(); }
  }

  const beforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } };
  window.addEventListener("beforeunload", beforeUnload);
  return () => {
    stop();
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("bd-import-formation", onImport);
    window.removeEventListener("beforeunload", beforeUnload);
  };
}
