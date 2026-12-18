// Photobooth: camera → layout + frame + filter + effects → stickers / text → small logo → PNG / PDF / gallery / share.
import { toast, api, state, esc, pickFiles, confetti, $, $$ } from "../core.js";

// ---------------- options ----------------
const LAYOUTS = {
  strip3: { label: "Strip ×3", shots: 3 },
  strip4: { label: "Strip ×4", shots: 4 },
  grid4: { label: "Grid 2×2", shots: 4 },
  single: { label: "Big one", shots: 1 },
  polaroid: { label: "Polaroid", shots: 1 },
  film: { label: "Film strip", shots: 3 },
  cover: { label: "Magazine cover", shots: 1 },
};
const FILTERS = {
  none: "Raw", noir: "Noir", red: "Savage red", pink: "Pink duo", vintage: "Vintage", fade: "Film fade",
  grain: "Grain", pop: "Pop", y2k: "Y2K glow", cool: "Ice", sunset: "Sunset", comic: "Comic",
};
const EFFECTS = {
  hearts: "💕 Hearts", sparkles: "✨ Sparkles", confetti: "🎊 Confetti", stars: "⭐ Stars", kisses: "💋 Kisses", butterflies: "🦋 Butterflies",
  snow: "❄️ Snow", glitter: "💎 Glitter", bokeh: "🔆 Bokeh", leak: "🌅 Light leak", dust: "🎞 Film dust", flames: "🔥 Flames",
};
const FRAME_STYLES = {
  solid: "Solid", checker: "Checker", dots: "Dots", hearts: "Hearts", flames: "Flames", film: "Film", gradient: "Red fade", tape: "Tape",
};
const FRAME_COLORS = ["#0a0a0a", "#f4f1ea", "#e10600", "#ffd60a", "#ff4d8d", "#4cc9f0", "#7209b7", "#06d6a0"];
const INK = ["#e10600", "#ffd60a", "#ffffff", "#000000", "#ff4d8d", "#4cc9f0", "#06d6a0", "#9d4edd"];
const EMOJI = ["🔥", "⭐", "👑", "⚡", "💀", "😈", "🖤", "❤️", "💋", "✨", "🎀", "💯", "🍩", "🥖", "😎", "🤘", "💅", "🦋", "🌹", "🍒", "💎", "🫶", "😜", "🥵", "🎧", "🎤", "💃", "🕺", "📸", "🌙", "☁️", "🌸", "🍓", "🎉", "👀", "🫦"];
const WORDS = ["13", "SAVAGE", "BD", "XIII", "SDU", "SLAY", "OMG", "ICONIC", "CREW", "LOVE U", "BESTIES", "NO. 1"];
const FONTS = {
  bold: { label: "Bold", css: "italic 800 SIZEpx 'Barlow Condensed', sans-serif" },
  script: { label: "Script", css: "SIZEpx 'Pacifico', cursive" },
  marker: { label: "Marker", css: "SIZEpx 'Permanent Marker', cursive" },
  clean: { label: "Clean", css: "600 SIZEpx 'Barlow', sans-serif" },
};
const TIMERS = [3, 5, 10];

export default async function photobooth(view) {
  const S = {
    layout: "strip3", filter: "noir", frameStyle: "solid", frameColor: FRAME_COLORS[0], timer: 3, mirror: true, sound: true,
    ink: INK[0], font: "bold", outline: true, textSize: 60, radius: 28, logoBand: "none",
    effects: new Set(["hearts"]), amount: 1, seed: 13,
  };
  let shots = [], stream = null, busy = false, logo = null;
  let out = null, objects = [], selObj = null, mode = "sticker", sticker = EMOJI[0];
  let undo = [], redo = [];
  const fcache = new Map();

  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">say thirteen</div><h1 class="page-title">Photo<span class="red">booth</span></h1>
    <p class="sub">Pick a layout, a filter and some effects, strike a pose. Then add stickers and text — our logo goes on the bottom.</p></div>
  </div>
  <div id="pbStep" class="pb"></div>`;

  logo = await loadImg("/assets/logo.png");
  await Promise.all(["800 60px 'Barlow Condensed'", "italic 800 60px 'Barlow Condensed'", "60px Pacifico", "60px 'Permanent Marker'", "600 40px Barlow"]
    .map((f) => document.fonts.load(f).catch(() => {})));

  // =============== STEP 1: capture ===============
  async function stepCapture() {
    shots = [];
    $("#pbStep").innerHTML = `
    <div class="pb-wrap">
      <div>
        <div class="pb-cam"><video id="vid" autoplay playsinline muted class="${S.mirror ? "mirror" : ""}"></video>
          <div class="pb-fx" id="liveFx"></div>
          <div class="pb-count" id="count"></div><div class="pb-flash" id="flash"></div><div class="pb-shotno" id="shotno" hidden></div></div>
        <div class="pb-thumbs" id="thumbs"></div>
        <p class="small muted">Tip: press <span class="kbd">Space</span> to shoot.</p>
      </div>
      <div class="card slash pb-side">
        <h3>Layout</h3><div class="opt-group" id="oLayout">${opts(LAYOUTS, S.layout, (v) => v.label)}</div>
        <h3>Filter</h3><div class="opt-group" id="oFilter">${opts(FILTERS, S.filter)}</div>
        <h3>Effects</h3><div class="opt-group" id="oFx">${fxButtons()}</div>
        <h3>Timer</h3><div class="opt-group" id="oTimer">${TIMERS.map((t) => `<button data-v="${t}" class="${t === S.timer ? "on" : ""}">${t}s</button>`).join("")}
          <button data-x="mirror" class="${S.mirror ? "on" : ""}">Mirror</button><button data-x="sound" class="${S.sound ? "on" : ""}">Sound</button></div>
        <button class="btn btn-red" id="shoot" style="width:100%;justify-content:center;font-size:22px;padding:12px">📸 SHOOT</button>
        <button class="btn btn-ghost btn-sm" id="upl" style="width:100%;justify-content:center;margin-top:10px">or upload photos</button>
        <p class="small muted" id="camMsg" style="margin-bottom:0"></p>
      </div>
    </div>`;
    const vid = $("#vid");
    stream = await startCam(vid);
    const refreshMsg = () => {
      $("#camMsg").innerHTML = stream ? `Camera on · <b>${LAYOUTS[S.layout].shots}</b> shot${LAYOUTS[S.layout].shots > 1 ? "s" : ""}, ${S.timer}s countdown each.`
        : `<span class="red">No camera access.</span> Allow the camera in your browser, or upload photos instead.`;
    };
    refreshMsg();
    vid.style.filter = cssFilter(S.filter);
    liveFx();
    pick("#oLayout", (v) => { S.layout = v; refreshMsg(); });
    pick("#oFilter", (v) => { S.filter = v; vid.style.filter = cssFilter(v); });
    $("#oFx").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; toggleFx(b.dataset.v); b.classList.toggle("on", S.effects.has(b.dataset.v)); liveFx(); };
    $("#oTimer").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.x) { S[b.dataset.x] = !S[b.dataset.x]; b.classList.toggle("on", S[b.dataset.x]); vid.classList.toggle("mirror", S.mirror); return; }
      S.timer = +b.dataset.v; $$("#oTimer button[data-v]").forEach((x) => x.classList.toggle("on", x === b)); refreshMsg();
    };
    $("#shoot").onclick = shootAll;
    $("#upl").onclick = async () => {
      const files = (await pickFiles({ multiple: true })).slice(0, LAYOUTS[S.layout].shots);
      if (!files.length) return;
      shots = await Promise.all(files.map(fileToCanvas));
      while (shots.length < LAYOUTS[S.layout].shots) shots.push(shots[shots.length - 1]);
      stepEdit();
    };
  }

  // animated preview of the chosen effects on top of the camera
  function liveFx() {
    const box = $("#liveFx"); if (!box) return;
    const P = { hearts: ["💗", "❤️", "💕"], sparkles: ["✦", "✧"], stars: ["★"], kisses: ["💋"], butterflies: ["🦋"], snow: ["❄", "•"], confetti: ["▮"], glitter: ["✦"] };
    const colors = ["#ff4d8d", "#ffd60a", "#ffffff", "#4cc9f0", "#e10600"];
    let html = "";
    for (const fx of S.effects) {
      if (P[fx]) {
        const fall = ["snow", "confetti"].includes(fx);
        for (let i = 0; i < (fx === "snow" ? 22 : 9); i++) {
          const ch = P[fx][i % P[fx].length];
          html += `<span class="fx-p ${fall ? "fall" : "rise"}" style="left:${Math.random() * 96}%;font-size:${12 + Math.random() * (fx === "snow" ? 10 : 22)}px;color:${colors[i % colors.length]};animation-duration:${3 + Math.random() * 4}s;animation-delay:${-Math.random() * 6}s">${ch}</span>`;
        }
      }
      if (fx === "leak") html += `<div class="fx-leak"></div>`;
      if (fx === "bokeh") html += `<div class="fx-bokeh"></div>`;
      if (fx === "dust") html += `<div class="fx-dust"></div>`;
      if (fx === "flames") html += `<div class="fx-flames"></div>`;
    }
    box.innerHTML = html;
  }
  function toggleFx(v) { S.effects.has(v) ? S.effects.delete(v) : S.effects.add(v); }
  const fxButtons = () => Object.entries(EFFECTS).map(([k, v]) => `<button data-v="${k}" class="${S.effects.has(k) ? "on" : ""}">${v}</button>`).join("");

  async function countdownShot(vid, label) {
    const sn = $("#shotno");
    if (sn && label) { sn.hidden = false; sn.textContent = label; }
    for (let c = S.timer; c > 0; c--) {
      const el = $("#count"); el.textContent = c; el.classList.remove("tick"); void el.offsetWidth; el.classList.add("tick");
      if (S.sound) beep(c === 1 ? 880 : 520, 0.06);
      await sleep(1000);
    }
    $("#count").textContent = "";
    const f = $("#flash"); f.classList.remove("go"); void f.offsetWidth; f.classList.add("go");
    if (S.sound) shutter();
    return grab(vid, S.mirror);
  }

  async function shootAll() {
    if (busy) return;
    if (!stream) return toast("Camera is off — upload photos instead", true);
    busy = true; shots = []; $("#thumbs").innerHTML = "";
    const n = LAYOUTS[S.layout].shots;
    for (let i = 0; i < n; i++) {
      const shot = await countdownShot($("#vid"), `${i + 1} / ${n}`);
      shots.push(shot);
      $("#thumbs").insertAdjacentHTML("beforeend", `<img src="${shot.toDataURL("image/jpeg", .6)}">`);
      await sleep(600);
    }
    busy = false;
    stepEdit();
  }

  // =============== STEP 2: edit ===============
  function stepEdit() {
    stopCam();
    fcache.clear(); objects = []; selObj = null; undo = []; redo = [];
    $("#pbStep").innerHTML = `
    <div class="pb-wrap">
      <div>
        <div class="pb-topbar">
          <button class="btn btn-sm btn-ghost" id="undoB" title="Undo (Ctrl+Z)">↶ Undo</button>
          <button class="btn btn-sm btn-ghost" id="redoB" title="Redo (Ctrl+Shift+Z)">↷ Redo</button>
          <button class="btn btn-sm btn-ghost" id="shuffle" title="New random positions for the effects">🎲 Shuffle effects</button>
          <span style="flex:1"></span>
          <button class="btn btn-sm btn-ghost" id="retakeAll">Retake all</button>
        </div>
        <div class="pb-editor"><canvas id="out"></canvas></div>
      </div>
      <div class="card slash pb-side">
        <div class="pb-tabs" id="tabs">${["Effects", "Stickers", "Text", "Frame", "Photos"].map((t, i) => `<button data-t="${t}" class="${i === 0 ? "on" : ""}">${t}</button>`).join("")}</div>
        <div id="selTools"></div>
        <div class="pb-panel on" data-p="Effects">
          <div class="opt-group" id="oFx2">${fxButtons()}</div>
          <label class="f"><span>Amount</span><input type="range" min="0.4" max="2.2" step="0.1" value="${S.amount}" id="amount"></label>
          <h3>Filter</h3><div class="opt-group" id="oFilter2">${opts(FILTERS, S.filter)}</div>
        </div>
        <div class="pb-panel" data-p="Stickers">
          <div class="stickers" id="oSt">${EMOJI.map((s) => `<button data-v="${s}" class="${s === sticker ? "on" : ""}">${s}</button>`).join("")}</div>
          <div class="opt-group" id="oWords">${WORDS.map((w) => `<button data-v="${esc(w)}" style="font-family:var(--display);font-weight:800;font-style:italic">${esc(w)}</button>`).join("")}</div>
          <p class="small muted">Pick one, then click on the photo. Drag to move, scroll to resize.</p>
        </div>
        <div class="pb-panel" data-p="Text">
          <label class="f"><span>Text</span><input id="txt" value="BESTIES 4EVER" maxlength="40"></label>
          <div class="opt-group" id="oFont">${Object.entries(FONTS).map(([k, f]) => `<button data-v="${k}" class="${k === S.font ? "on" : ""}" style="font:${f.css.replace("SIZE", "15")}">${f.label}</button>`).join("")}</div>
          <div class="color-dots" id="oTxtInk">${dots(INK, S.ink)}</div>
          <label class="f"><span>Size: <b id="ts">${S.textSize}</b></span><input type="range" min="24" max="160" value="${S.textSize}" id="tsize"></label>
          <label class="small" style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" id="outl" ${S.outline ? "checked" : ""}> outline</label>
          <p class="small muted">Click on the photo to place the text.</p>
        </div>
        <div class="pb-panel" data-p="Frame">
          <div class="swatch-btns" id="oFrameStyle">${Object.entries(FRAME_STYLES).map(([k, v]) => `<button data-v="${k}" class="${k === S.frameStyle ? "on" : ""}" style="background:${frameSwatch(k)}"><span>${v}</span></button>`).join("")}</div>
          <div class="color-dots" id="oFrame">${dots(FRAME_COLORS, S.frameColor)}</div>
          <label class="f"><span>Photo corners: <b id="rv">${S.radius}</b></span><input type="range" min="0" max="90" value="${S.radius}" id="radius"></label>
          <h3>Logo</h3>
          <div class="opt-group" id="oBand">${[["none", "On the frame"], ["black", "Black strip"], ["red", "Red strip"]].map(([k, v]) => `<button data-v="${k}" class="${k === S.logoBand ? "on" : ""}">${v}</button>`).join("")}</div>
        </div>
        <div class="pb-panel" data-p="Photos">
          <p class="small muted" style="margin-top:0">Don't like one shot? Retake or replace just that one.</p>
          <div id="shotList"></div>
        </div>
        <div class="actions" style="margin-top:6px;border-top:1px solid var(--line);padding-top:14px">
          <button class="btn btn-red" id="dlPng">⬇ PNG</button><button class="btn btn-y" id="dlPdf">⬇ PDF</button>
          <button class="btn" id="toGallery">To gallery</button><button class="btn btn-ghost" id="share">Share</button>
        </div>
      </div>
    </div>`;
    out = $("#out");
    const g = geom(S.layout);
    out.width = g.W; out.height = g.H;
    draw(); renderSelTools(); renderShotList(); bindEditor();
  }

  function bindEditor() {
    $("#tabs").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      $$("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
      $$(".pb-panel").forEach((p) => p.classList.toggle("on", p.dataset.p === b.dataset.t));
      mode = { Stickers: "sticker", Text: "text" }[b.dataset.t] || "move";
      out.style.cursor = mode === "move" ? "grab" : "copy";
    };
    $("#oFx2").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; snapshot(); toggleFx(b.dataset.v); b.classList.toggle("on", S.effects.has(b.dataset.v)); draw(); };
    $("#amount").oninput = (e) => { S.amount = +e.target.value; draw(); };
    $("#shuffle").onclick = () => { snapshot(); S.seed = Math.floor(Math.random() * 1e6) + 1; draw(); };
    $("#oSt").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; sticker = b.dataset.v; $$("#oSt button, #oWords button").forEach((x) => x.classList.toggle("on", x === b)); };
    $("#oWords").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; sticker = b.dataset.v; $$("#oSt button, #oWords button").forEach((x) => x.classList.toggle("on", x === b)); };
    pick("#oFont", (v) => { S.font = v; if (selObj?.kind === "text") { snapshot(); selObj.font = v; draw(); } });
    $("#oTxtInk").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.ink = b.dataset.v; $$("#oTxtInk button").forEach((x) => x.classList.toggle("on", x === b)); if (selObj?.kind === "text") { snapshot(); selObj.color = S.ink; draw(); } };
    $("#tsize").oninput = (e) => { S.textSize = +e.target.value; $("#ts").textContent = S.textSize; };
    $("#outl").onchange = (e) => { S.outline = e.target.checked; if (selObj?.kind === "text") { selObj.outline = S.outline; draw(); } };
    pick("#oFrameStyle", (v) => { S.frameStyle = v; draw(); });
    $("#oFrame").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.frameColor = b.dataset.v; $$("#oFrame button").forEach((x) => x.classList.toggle("on", x === b)); draw(); };
    pick("#oFilter2", (v) => { S.filter = v; draw(); });
    $("#radius").oninput = (e) => { S.radius = +e.target.value; $("#rv").textContent = S.radius; draw(); };
    pick("#oBand", (v) => { S.logoBand = v; draw(); });
    $("#undoB").onclick = doUndo; $("#redoB").onclick = doRedo;
    $("#retakeAll").onclick = () => stepCapture();
    $("#dlPng").onclick = (e) => { clean(); download(out.toDataURL("image/png"), "png"); confetti(e.target); };
    $("#dlPdf").onclick = downloadPdf;
    $("#toGallery").onclick = async (e) => {
      if (!state.user) return toast("Log in to save to the gallery", true);
      clean();
      try { await api("/gallery", { method: "POST", body: { album: "Photobooth", images: [out.toDataURL("image/jpeg", 0.92)] } }); toast("Saved to the gallery 📸"); confetti(e.target); }
      catch (err) { toast(err.message, true); }
    };
    $("#share").onclick = async () => {
      clean();
      const blob = await new Promise((r) => out.toBlob(r, "image/png"));
      const file = new File([blob], "bakers-dozen.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: "Baker's Dozen", text: "📸 #bakersdozen" }); } catch { /* cancelled */ }
      } else { toast("Sharing works on phones — downloading instead"); download(URL.createObjectURL(blob), "png"); }
    };
    bindPointer();
  }
  const clean = () => { selObj = null; draw(); renderSelTools(); };

  // ---------- selection tools ----------
  function renderSelTools() {
    const el = $("#selTools"); if (!el) return;
    el.innerHTML = selObj ? `<div class="sel-tools"><div class="small muted" style="margin-bottom:6px">Selected ${selObj.kind === "text" ? "text" : "sticker"} · <span class="kbd">Del</span> removes</div>
      <div class="opt-group icons" style="margin:0">
        <button data-a="big" title="Bigger">＋</button><button data-a="small" title="Smaller">－</button>
        <button data-a="rl" title="Rotate left">⟲</button><button data-a="rr" title="Rotate right">⟳</button>
        <button data-a="front" title="Bring to front">⬆</button><button data-a="dup" title="Duplicate">⧉</button><button data-a="del" title="Delete">🗑</button>
      </div></div>` : "";
    el.onclick = (e) => {
      const a = e.target.closest("button")?.dataset.a; if (!a || !selObj) return;
      snapshot();
      if (a === "big") selObj.size *= 1.15;
      if (a === "small") selObj.size /= 1.15;
      if (a === "rl") selObj.rot -= Math.PI / 18;
      if (a === "rr") selObj.rot += Math.PI / 18;
      if (a === "front") { objects = objects.filter((o) => o !== selObj); objects.push(selObj); }
      if (a === "dup") { const c = { ...selObj, x: selObj.x + 30, y: selObj.y + 30 }; objects.push(c); selObj = c; }
      if (a === "del") { objects = objects.filter((o) => o !== selObj); selObj = null; renderSelTools(); }
      draw();
    };
  }

  // ---------- per-photo retake / replace ----------
  function renderShotList() {
    $("#shotList").innerHTML = shots.map((s, i) => `<div class="person" style="margin-bottom:8px">
      <img src="${s.toDataURL("image/jpeg", .5)}" style="width:72px;height:54px;object-fit:cover;border-radius:10px">
      <b style="font-family:var(--display);font-size:18px">#${i + 1}</b><span style="flex:1"></span>
      <button class="btn btn-sm" data-retake="${i}">📷 Retake</button><button class="btn btn-sm btn-ghost" data-replace="${i}">⬆</button></div>`).join("");
    $$("[data-retake]").forEach((b) => (b.onclick = () => retakeOne(+b.dataset.retake)));
    $$("[data-replace]").forEach((b) => (b.onclick = async () => {
      const [f] = await pickFiles(); if (!f) return;
      shots[+b.dataset.replace] = await fileToCanvas(f); fcache.clear(); draw(); renderShotList();
    }));
  }
  function retakeOne(i) {
    const m = document.createElement("div");
    m.className = "modal";
    m.innerHTML = `<div class="modal-card pb" style="width:min(640px,100%)"><h2>Retake photo #${i + 1}</h2>
      <div class="pb-cam"><video autoplay playsinline muted class="${S.mirror ? "mirror" : ""}" id="vid"></video><div class="pb-count" id="count"></div><div class="pb-flash" id="flash"></div><div class="pb-shotno" id="shotno" hidden></div></div>
      <div class="actions" style="margin-top:12px"><button class="btn btn-red" id="go">📸 Shoot</button><button class="btn btn-ghost" id="cancel">Cancel</button></div></div>`;
    document.body.appendChild(m);
    let st = null;
    const close = () => { st?.getTracks().forEach((t) => t.stop()); m.remove(); };
    (async () => { st = await startCam(m.querySelector("#vid")); if (!st) { toast("No camera access", true); close(); } else m.querySelector("#vid").style.filter = cssFilter(S.filter); })();
    m.querySelector("#cancel").onclick = close;
    m.querySelector("#go").onclick = async () => {
      if (!st) return;
      m.querySelector("#go").disabled = true;
      shots[i] = await countdownShot(m.querySelector("#vid"), `#${i + 1}`);
      await sleep(300);
      close(); fcache.clear(); draw(); renderShotList();
    };
  }

  // ---------- composition ----------
  function draw() {
    const g = geom(S.layout), x = out.getContext("2d"), W = g.W, H = g.H;
    const R = S.layout === "cover" ? 0 : S.radius;
    x.save();
    x.clearRect(0, 0, W, H);
    drawFrame(x, W, H, g);
    shots.forEach((s, i) => {
      const r = g.rects[i]; if (!r) return;
      const key = `${i}|${S.filter}|${r.w}x${r.h}`;
      if (!fcache.has(key)) fcache.set(key, filtered(s, r.w, r.h, S.filter));
      x.save();
      rrPath(x, r.x, r.y, r.w, r.h, R); x.clip();
      x.drawImage(fcache.get(key), r.x, r.y);
      photoEffects(x, r, i);          // light leak, bokeh, dust live inside each photo
      x.restore();
      if (S.layout !== "cover") {
        x.save(); rrPath(x, r.x, r.y, r.w, r.h, R);
        x.strokeStyle = isDark(frameBase()) ? "rgba(255,255,255,.85)" : "rgba(0,0,0,.85)"; x.lineWidth = 3; x.stroke(); x.restore();
      }
      if (S.frameStyle === "tape" && S.layout !== "cover") tape(x, r);
    });
    if (S.layout === "cover") coverTitle(x, W);
    canvasEffects(x, g);              // hearts, sparkles, confetti... over everything but the logo
    for (const o of objects) drawObj(x, o);
    if (selObj) { const b = bbox(selObj); x.save(); x.setLineDash([10, 7]); x.strokeStyle = "#ffd60a"; x.lineWidth = 3; rrPath(x, b.x, b.y, b.w, b.h, 10); x.stroke(); x.restore(); }
    drawLogo(x, g);
    x.restore();
  }

  const frameBase = () => (["flames", "film"].includes(S.frameStyle) ? "#0a0a0a" : S.frameStyle === "gradient" ? "#3a0000" : S.frameColor);

  function drawFrame(x, W, H, g) {
    const base = frameBase();
    let seed = 13; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    x.fillStyle = base; x.fillRect(0, 0, W, H);
    if (S.frameStyle === "checker") {
      x.fillStyle = isDark(base) ? "rgba(255,255,255,.12)" : "rgba(0,0,0,.85)";
      for (let yy = 0; yy < H; yy += 40) for (let xx = (yy / 40) % 2 ? 40 : 0; xx < W; xx += 80) x.fillRect(xx, yy, 40, 40);
    } else if (S.frameStyle === "dots") {
      x.fillStyle = isDark(base) ? "rgba(255,255,255,.35)" : "rgba(255,255,255,.75)";
      for (let yy = 16; yy < H; yy += 34) for (let xx = (yy / 34) % 2 ? 33 : 16; xx < W; xx += 34) { x.beginPath(); x.arc(xx, yy, 6, 0, 7); x.fill(); }
    } else if (S.frameStyle === "hearts") {
      x.fillStyle = isDark(base) ? "rgba(225,6,0,.55)" : "rgba(255,255,255,.7)";
      for (let yy = 20; yy < H; yy += 56) for (let xx = (yy / 56) % 2 ? 48 : 20; xx < W; xx += 56) heart(x, xx, yy, 13);
    } else if (S.frameStyle === "flames") {
      flameShape(x, 0, H * 0.45, W, H, rnd);
      for (const side of [0, W]) {
        const sg = x.createLinearGradient(side, 0, side === 0 ? 70 : W - 70, 0);
        sg.addColorStop(0, "rgba(255,90,0,.8)"); sg.addColorStop(1, "rgba(225,6,0,0)");
        x.fillStyle = sg; x.fillRect(side === 0 ? 0 : W - 70, 0, 70, H);
      }
    } else if (S.frameStyle === "gradient") {
      const grd = x.createLinearGradient(0, 0, W, H);
      grd.addColorStop(0, "#e10600"); grd.addColorStop(.6, "#2a0000"); grd.addColorStop(1, "#000");
      x.fillStyle = grd; x.fillRect(0, 0, W, H);
    }
    if (S.frameStyle === "film" || S.layout === "film") {
      x.fillStyle = "#f4f1ea";
      if (S.layout === "film") {
        const top = g.rects[0].y;
        for (let xx = 20; xx < W - 20; xx += 46) { rrFill(x, xx, top - 52, 24, 30, 6); rrFill(x, xx, top + g.rects[0].h + 22, 24, 30, 6); }
      } else {
        for (let yy = 20; yy < g.logo.y - 10; yy += 46) { rrFill(x, 8, yy, 16, 26, 5); rrFill(x, W - 24, yy, 16, 26, 5); }
      }
    }
    x.fillStyle = isDark(base) ? "rgba(255,255,255,.06)" : "rgba(0,0,0,.07)";
    for (let i = 0; i < 700; i++) x.fillRect(rnd() * W, rnd() * H, rnd() * 3 + .5, rnd() * 3 + .5);
  }

  // ---------- effects ----------
  function rng(salt = 0) { let s = (S.seed * 7919 + salt * 104729) % 2147483647 || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

  function photoEffects(x, r, i) {
    const k = S.amount;
    if (S.effects.has("leak")) {
      const rnd = rng(50 + i), cx = r.x + (rnd() > .5 ? r.w : 0), cy = r.y + rnd() * r.h * .6;
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r.w * 0.8);
      g.addColorStop(0, `rgba(255,140,60,${.55 * Math.min(1.4, k)})`); g.addColorStop(.4, `rgba(255,60,120,${.25 * k})`); g.addColorStop(1, "rgba(255,60,120,0)");
      x.globalCompositeOperation = "screen"; x.fillStyle = g; x.fillRect(r.x, r.y, r.w, r.h); x.globalCompositeOperation = "source-over";
    }
    if (S.effects.has("bokeh")) {
      const rnd = rng(80 + i);
      x.globalCompositeOperation = "screen";
      for (let n = 0; n < 12 * k; n++) {
        const bx = r.x + rnd() * r.w, by = r.y + rnd() * r.h, rad = 14 + rnd() * 46, hue = [40, 330, 0, 200][n % 4];
        const g = x.createRadialGradient(bx, by, 0, bx, by, rad);
        g.addColorStop(0, `hsla(${hue},100%,75%,.55)`); g.addColorStop(.7, `hsla(${hue},100%,65%,.25)`); g.addColorStop(1, `hsla(${hue},100%,60%,0)`);
        x.fillStyle = g; x.beginPath(); x.arc(bx, by, rad, 0, 7); x.fill();
      }
      x.globalCompositeOperation = "source-over";
    }
    if (S.effects.has("dust")) {
      const rnd = rng(110 + i);
      x.fillStyle = "rgba(255,255,255,.55)";
      for (let n = 0; n < 90 * k; n++) x.fillRect(r.x + rnd() * r.w, r.y + rnd() * r.h, rnd() * 2.5 + .5, rnd() * 2.5 + .5);
      x.strokeStyle = "rgba(255,255,255,.35)"; x.lineWidth = 1;
      for (let n = 0; n < 5 * k; n++) { const sx = r.x + rnd() * r.w; x.beginPath(); x.moveTo(sx, r.y); x.lineTo(sx + rnd() * 10 - 5, r.y + r.h); x.stroke(); }
    }
    if (S.effects.has("flames")) flameShape(x, r.x, r.y + r.h * (1 - 0.32 * Math.min(1.5, k)), r.w, r.y + r.h, rng(140 + i), 0.85);
  }

  function canvasEffects(x, g) {
    const k = S.amount, W = g.W, top = 0, bottom = S.logoBand === "none" ? g.H : g.logo.y;
    const rp = (rnd) => [rnd() * W, top + rnd() * (bottom - top)];
    x.save();
    x.beginPath(); x.rect(0, 0, W, bottom); x.clip();
    if (S.effects.has("hearts")) {
      const rnd = rng(1);
      for (let n = 0; n < 16 * k; n++) {
        const [hx, hy] = rp(rnd), s = 12 + rnd() * 30;
        x.save(); x.translate(hx, hy); x.rotate((rnd() - .5) * .8);
        x.shadowColor = "rgba(255,77,141,.8)"; x.shadowBlur = 12;
        x.fillStyle = ["#ff4d8d", "#e10600", "#ff8fb8", "#ffffff"][n % 4]; heart(x, 0, 0, s);
        x.shadowBlur = 0; x.fillStyle = "rgba(255,255,255,.55)"; x.beginPath(); x.ellipse(-s * .35, -s * .45, s * .16, s * .1, -.6, 0, 7); x.fill();
        x.restore();
      }
    }
    if (S.effects.has("sparkles")) {
      const rnd = rng(2);
      for (let n = 0; n < 26 * k; n++) { const [sx, sy] = rp(rnd); sparkle(x, sx, sy, 6 + rnd() * 18, n % 3 ? "#ffffff" : "#ffd60a"); }
    }
    if (S.effects.has("stars")) {
      const rnd = rng(3);
      for (let n = 0; n < 12 * k; n++) { const [sx, sy] = rp(rnd); star(x, sx, sy, 10 + rnd() * 22, rnd() * 6.28, n % 2 ? "#ffd60a" : "#ffffff"); }
    }
    if (S.effects.has("confetti")) {
      const rnd = rng(4), cols = ["#e10600", "#ffd60a", "#ffffff", "#ff4d8d", "#4cc9f0", "#06d6a0"];
      for (let n = 0; n < 70 * k; n++) {
        const [cx, cy] = rp(rnd);
        x.save(); x.translate(cx, cy); x.rotate(rnd() * 6.28); x.fillStyle = cols[n % cols.length];
        n % 3 ? x.fillRect(-6, -3, 12, 6) : (x.beginPath(), x.arc(0, 0, 4, 0, 7), x.fill());
        x.restore();
      }
    }
    if (S.effects.has("snow")) {
      const rnd = rng(5);
      x.fillStyle = "rgba(255,255,255,.85)"; x.shadowColor = "#fff"; x.shadowBlur = 6;
      for (let n = 0; n < 110 * k; n++) { const [sx, sy] = rp(rnd); x.beginPath(); x.arc(sx, sy, 1.5 + rnd() * 4, 0, 7); x.fill(); }
      x.shadowBlur = 0;
    }
    if (S.effects.has("glitter")) {
      const rnd = rng(6), cols = ["#ffd60a", "#ffffff", "#ff8fb8", "#9be7ff"];
      for (let n = 0; n < 260 * k; n++) { const [gx, gy] = rp(rnd); x.fillStyle = cols[n % 4]; x.globalAlpha = .4 + rnd() * .6; x.fillRect(gx, gy, 2, 2); }
      x.globalAlpha = 1;
      for (let n = 0; n < 10 * k; n++) { const [gx, gy] = rp(rnd); sparkle(x, gx, gy, 5 + rnd() * 8, "#fff"); }
    }
    for (const [fx, ch, cnt] of [["kisses", "💋", 9], ["butterflies", "🦋", 8]]) {
      if (!S.effects.has(fx)) continue;
      const rnd = rng(fx.length * 13);
      x.textAlign = "center"; x.textBaseline = "middle";
      for (let n = 0; n < cnt * k; n++) {
        const [ex, ey] = rp(rnd);
        x.save(); x.translate(ex, ey); x.rotate((rnd() - .5) * .9);
        x.font = `${26 + rnd() * 34}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; x.fillText(ch, 0, 0); x.restore();
      }
    }
    x.restore();
  }

  function tape(x, r) {
    x.save();
    x.fillStyle = "rgba(255,214,10,.55)";
    for (const [cx, cy, a] of [[r.x + 18, r.y + 8, -0.6], [r.x + r.w - 18, r.y + 8, 0.6]]) {
      x.save(); x.translate(cx, cy); x.rotate(a); x.fillRect(-50, -14, 100, 28); x.restore();
    }
    x.restore();
  }

  function coverTitle(x, W) {
    x.save();
    const grd = x.createLinearGradient(0, 0, 0, 300); grd.addColorStop(0, "rgba(0,0,0,.65)"); grd.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = grd; x.fillRect(0, 0, W, 300);
    x.textAlign = "center";
    let fs = 150;
    x.font = `italic 800 ${fs}px 'Barlow Condensed', sans-serif`;
    const tw = x.measureText("BAKER'S DOZEN").width;
    if (tw > W - 50) { fs = Math.floor(fs * (W - 50) / tw); x.font = `italic 800 ${fs}px 'Barlow Condensed', sans-serif`; }
    x.fillStyle = "#e10600"; x.fillText("BAKER'S DOZEN", W / 2 + 5, 160);
    x.fillStyle = "#fff"; x.fillText("BAKER'S DOZEN", W / 2, 155);
    x.font = "700 30px 'Barlow Condensed', sans-serif"; x.fillStyle = "#ffd60a";
    x.fillText("THE SAVAGE ISSUE · NO. 13", W / 2, 205);
    x.restore();
  }

  // Only the logo — small and centered at the bottom (or in the corner of the magazine cover).
  function drawLogo(x, g) {
    if (!logo) return;
    const L = g.logo, W = g.W;
    x.save();
    if (S.logoBand !== "none" && !L.corner) {
      x.fillStyle = S.logoBand === "red" ? "#c40500" : "#070707";
      x.fillRect(0, L.y, W, g.H - L.y);
    }
    const h = L.size, w = h * (logo.width / logo.height);
    const lx = L.corner ? W - w - 28 : (W - w) / 2, ly = L.corner ? g.H - h - 28 : L.y + (g.H - L.y - h) / 2;
    x.shadowColor = "rgba(0,0,0,.55)"; x.shadowBlur = 14; x.shadowOffsetY = 3;
    x.drawImage(logo, lx, ly, w, h);
    x.restore();
  }

  function drawObj(x, o) {
    x.save();
    // the effects drawn before the stickers leave the canvas with a see-through fill, a shadow or a blend mode:
    // an emoji takes its alpha from the fill colour, so it vanished. Start every sticker from a clean state.
    x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; x.filter = "none";
    x.shadowColor = "transparent"; x.shadowBlur = 0; x.shadowOffsetX = 0; x.shadowOffsetY = 0;
    x.fillStyle = "#000"; x.strokeStyle = "#000"; x.setLineDash([]);
    x.translate(o.x, o.y); x.rotate(o.rot);
    x.textAlign = "center"; x.textBaseline = "middle";
    if (o.kind === "emoji") { x.font = `${o.size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; x.fillText(o.value, 0, 0); }
    else {
      x.font = (o.kind === "word" ? FONTS.bold : FONTS[o.font] || FONTS.bold).css.replace("SIZE", Math.round(o.size));
      if (o.outline !== false) { x.lineWidth = Math.max(3, o.size / 9); x.strokeStyle = o.color === "#000000" ? "#fff" : "#000"; x.lineJoin = "round"; x.strokeText(o.value, 0, 0); }
      x.fillStyle = o.color; x.fillText(o.value, 0, 0);
    }
    x.restore();
  }
  function bbox(o) {
    const x = out.getContext("2d");
    x.save();
    x.font = o.kind === "emoji" ? `${o.size}px sans-serif` : (o.kind === "word" ? FONTS.bold : FONTS[o.font] || FONTS.bold).css.replace("SIZE", Math.round(o.size));
    const w = Math.max(o.size, x.measureText(o.value).width) + 18, h = o.size * 1.2 + 10;
    x.restore();
    return { x: o.x - w / 2, y: o.y - h / 2, w, h };
  }
  const hit = (px, py) => [...objects].reverse().find((o) => { const b = bbox(o); return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h; });

  // ---------- undo / redo (stickers, text and effects) ----------
  const current = () => ({ objects: JSON.stringify(objects), effects: [...S.effects], seed: S.seed });
  function snapshot() { undo.push(current()); if (undo.length > 30) undo.shift(); redo = []; }
  function restore(s) {
    objects = JSON.parse(s.objects); S.effects = new Set(s.effects); S.seed = s.seed; selObj = null;
    $$("#oFx2 button").forEach((b) => b.classList.toggle("on", S.effects.has(b.dataset.v)));
    renderSelTools(); draw();
  }
  function doUndo() { if (!undo.length) return toast("Nothing to undo"); redo.push(current()); restore(undo.pop()); }
  function doRedo() { if (!redo.length) return; undo.push(current()); restore(redo.pop()); }

  // ---------- pointer ----------
  function bindPointer() {
    let dragging = null;
    const pos = (e) => { const r = out.getBoundingClientRect(); return [(e.clientX - r.left) * (out.width / r.width), (e.clientY - r.top) * (out.height / r.height)]; };
    out.onpointerdown = (e) => {
      out.setPointerCapture(e.pointerId);
      const [px, py] = pos(e);
      const o = hit(px, py);
      if (o) { snapshot(); selObj = o; dragging = { o, dx: px - o.x, dy: py - o.y }; renderSelTools(); draw(); return; }
      if (mode === "sticker") {
        snapshot();
        const isWord = WORDS.includes(sticker);
        const no = { kind: isWord ? "word" : "emoji", value: sticker, x: px, y: py, size: isWord ? 80 : 100, rot: isWord ? -0.12 : 0,
          color: ["13", "XIII", "SAVAGE"].includes(sticker) ? "#e10600" : "#ffd60a" };
        objects.push(no); selObj = no; popAt(e);
      } else if (mode === "text") {
        const v = ($("#txt")?.value || "").trim();
        if (v) { snapshot(); const no = { kind: "text", value: v, x: px, y: py, size: S.textSize, rot: 0, color: S.ink, font: S.font, outline: S.outline }; objects.push(no); selObj = no; popAt(e); }
      } else selObj = null;
      renderSelTools(); draw();
    };
    out.onpointermove = (e) => {
      if (!dragging) return;
      const [px, py] = pos(e);
      dragging.o.x = px - dragging.dx; dragging.o.y = py - dragging.dy; draw();
    };
    out.onpointerup = out.onpointercancel = () => { dragging = null; };
    out.onwheel = (e) => {
      if (!selObj) return;
      e.preventDefault();
      selObj.size = Math.max(14, Math.min(600, selObj.size * (e.deltaY < 0 ? 1.08 : 0.93)));
      draw();
    };
  }
  function popAt(e) {
    const p = document.createElement("span");
    p.className = "pb-pop"; p.style.left = e.clientX + "px"; p.style.top = e.clientY + "px";
    document.body.appendChild(p); setTimeout(() => p.remove(), 500);
  }

  // ---------- export ----------
  function download(url, ext) { const a = document.createElement("a"); a.href = url; a.download = `bakers-dozen-photobooth-${Date.now()}.${ext}`; a.click(); }
  async function downloadPdf(ev) {
    clean();
    try {
      if (!window.jspdf) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
      const { jsPDF } = window.jspdf;
      const w = out.width, h = out.height;
      const pdf = new jsPDF({ orientation: w > h ? "landscape" : "portrait", unit: "px", format: [w, h], hotfixes: ["px_scaling"] });
      pdf.addImage(out.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, w, h);
      shots.forEach((s) => { // one page per photo, with the small logo
        const c = document.createElement("canvas"); c.width = 1000; c.height = 750;
        const x = c.getContext("2d");
        x.drawImage(filtered(s, 1000, 750, S.filter), 0, 0);
        if (logo) { const lh = 110, lw = lh * logo.width / logo.height; x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = 14; x.drawImage(logo, 1000 - lw - 24, 750 - lh - 24, lw, lh); }
        pdf.addPage([c.width, c.height], "landscape");
        pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, c.width, c.height);
      });
      pdf.save(`bakers-dozen-photobooth-${Date.now()}.pdf`);
      confetti(ev?.target);
    } catch (e) { toast("Couldn't make the PDF: " + e.message, true); }
  }

  // ---------- helpers bound to this page ----------
  function pick(sel, set) {
    $(sel).onclick = (e) => { const b = e.target.closest("button"); if (!b || !b.dataset.v) return; $$(sel + " button").forEach((x) => x.classList.toggle("on", x === b)); set(b.dataset.v); };
  }
  function stopCam() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }
  const onKey = (e) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    if (e.code === "Space" && $("#shoot")) { e.preventDefault(); shootAll(); }
    if (!out || !document.body.contains(out)) return;
    if ((e.key === "Delete" || e.key === "Backspace") && selObj) { snapshot(); objects = objects.filter((o) => o !== selObj); selObj = null; renderSelTools(); draw(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); doRedo(); }
  };
  document.addEventListener("keydown", onKey);

  await stepCapture();
  return () => { stopCam(); document.removeEventListener("keydown", onKey); };
}

// ---------------- pure helpers ----------------
// logo: { y: where the logo area starts, size: logo height } — small, so it doesn't eat the picture.
function geom(key) {
  const LOGO = 130, M = 40, G = 20;
  if (key === "strip3" || key === "strip4") {
    const n = key === "strip3" ? 3 : 4, pw = 520, ph = 390, W = 600;
    const y = M + n * (ph + G) - G + 10, H = y + LOGO;
    return { W, H, rects: [...Array(n)].map((_, i) => ({ x: 40, y: M + i * (ph + G), w: pw, h: ph })), logo: { y, size: 96 } };
  }
  if (key === "grid4") {
    const pw = 530, ph = 398, W = 1180, y = M + 2 * (ph + G) - G + 10;
    return { W, H: y + LOGO, rects: [0, 1, 2, 3].map((i) => ({ x: M + (i % 2) * (pw + G), y: M + Math.floor(i / 2) * (ph + G), w: pw, h: ph })), logo: { y, size: 100 } };
  }
  if (key === "single") return { W: 1000, H: 40 + 690 + 10 + LOGO, rects: [{ x: 40, y: 40, w: 920, h: 690 }], logo: { y: 740, size: 100 } };
  if (key === "polaroid") return { W: 900, H: 1040, rects: [{ x: 50, y: 50, w: 800, h: 800 }], logo: { y: 860, size: 130 } };
  if (key === "film") return { W: 1368, H: 590, rects: [0, 1, 2].map((i) => ({ x: 60 + i * 424, y: 80, w: 400, h: 300 })), logo: { y: 460, size: 100 } };
  return { W: 900, H: 1200, rects: [{ x: 0, y: 0, w: 900, h: 1200 }], logo: { y: 1200, size: 120, corner: true } }; // cover
}

function cssFilter(f) {
  return {
    none: "none", noir: "grayscale(1) contrast(1.35) brightness(.95)", red: "grayscale(1) contrast(1.25)", pink: "grayscale(1) contrast(1.15)",
    vintage: "sepia(.65) contrast(1.1) saturate(1.2) brightness(1.03)", fade: "contrast(.85) saturate(.75) brightness(1.08)",
    grain: "contrast(1.15) saturate(.85)", pop: "saturate(1.7) contrast(1.15)", y2k: "saturate(1.35) brightness(1.1) contrast(1.05)",
    cool: "saturate(.9) hue-rotate(-12deg) brightness(1.05)", sunset: "saturate(1.25) contrast(1.05)", comic: "saturate(1.6) contrast(1.4)",
  }[f] || "none";
}

function filtered(src, w, h, filter) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d");
  const r = Math.max(w / src.width, h / src.height), sw = w / r, sh = h / r;
  x.filter = cssFilter(filter);
  x.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, w, h);
  x.filter = "none";
  const px = (fn) => { const img = x.getImageData(0, 0, w, h), d = img.data; for (let i = 0; i < d.length; i += 4) fn(d, i); x.putImageData(img, 0, 0); };
  const duo = (lo, hi) => px((d, i) => { const l = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / 255; for (let k = 0; k < 3; k++) d[i + k] = lo[k] + (hi[k] - lo[k]) * l; });
  if (filter === "red") duo([25, 0, 0], [255, 205, 170]);
  if (filter === "pink") duo([45, 0, 40], [255, 180, 225]);
  if (filter === "comic") px((d, i) => { for (let k = 0; k < 3; k++) d[i + k] = Math.round(d[i + k] / 64) * 64; });
  if (filter === "fade") px((d, i) => { for (let k = 0; k < 3; k++) d[i + k] = 38 + d[i + k] * 0.82; });
  if (filter === "y2k") {
    const b = document.createElement("canvas"); b.width = w / 4; b.height = h / 4;
    const bx = b.getContext("2d"); bx.filter = "blur(4px) brightness(1.2)"; bx.drawImage(c, 0, 0, b.width, b.height);
    x.globalAlpha = 0.45; x.globalCompositeOperation = "screen"; x.drawImage(b, 0, 0, w, h);
    x.globalAlpha = 0.18; x.globalCompositeOperation = "source-over"; x.fillStyle = "#ff4dc4"; x.fillRect(0, 0, w, h); x.globalAlpha = 1;
  }
  if (filter === "cool") { x.globalCompositeOperation = "soft-light"; x.fillStyle = "rgba(76,201,240,.55)"; x.fillRect(0, 0, w, h); x.globalCompositeOperation = "source-over"; }
  if (filter === "sunset") {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "rgba(255,120,40,.55)"); g.addColorStop(1, "rgba(150,40,160,.5)");
    x.globalCompositeOperation = "overlay"; x.fillStyle = g; x.fillRect(0, 0, w, h); x.globalCompositeOperation = "source-over";
  }
  if (filter === "grain" || filter === "noir" || filter === "fade") {
    let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    x.fillStyle = "rgba(255,255,255,.06)";
    for (let i = 0; i < w * h / 90; i++) x.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    const g = x.createRadialGradient(w / 2, h / 2, h * .35, w / 2, h / 2, h * .85);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.55)");
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }
  return c;
}

function rrPath(x, rx, ry, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  x.beginPath();
  x.moveTo(rx + r, ry); x.arcTo(rx + w, ry, rx + w, ry + h, r); x.arcTo(rx + w, ry + h, rx, ry + h, r);
  x.arcTo(rx, ry + h, rx, ry, r); x.arcTo(rx, ry, rx + w, ry, r); x.closePath();
}
function rrFill(x, rx, ry, w, h, r) { rrPath(x, rx, ry, w, h, r); x.fill(); }
function heart(x, cx, cy, s) {
  x.beginPath();
  x.moveTo(cx, cy + s * 0.35);
  x.bezierCurveTo(cx - s, cy - s * 0.45, cx - s * 0.45, cy - s * 1.1, cx, cy - s * 0.45);
  x.bezierCurveTo(cx + s * 0.45, cy - s * 1.1, cx + s, cy - s * 0.45, cx, cy + s * 0.35);
  x.fill();
}
function sparkle(x, cx, cy, s, color) {
  x.save(); x.fillStyle = color; x.shadowColor = color; x.shadowBlur = s;
  x.beginPath(); x.moveTo(cx, cy - s); x.quadraticCurveTo(cx, cy, cx + s, cy); x.quadraticCurveTo(cx, cy, cx, cy + s);
  x.quadraticCurveTo(cx, cy, cx - s, cy); x.quadraticCurveTo(cx, cy, cx, cy - s); x.fill(); x.restore();
}
function star(x, cx, cy, s, rot, color) {
  x.save(); x.translate(cx, cy); x.rotate(rot); x.fillStyle = color; x.shadowColor = color; x.shadowBlur = 10; x.beginPath();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? s * 0.45 : s, a = (i * Math.PI) / 5 - Math.PI / 2; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  x.closePath(); x.fill(); x.restore();
}
function flameShape(x, x0, yTop, w, yBottom, rnd, alpha = 1) {
  const grd = x.createLinearGradient(0, yBottom, 0, yTop);
  grd.addColorStop(0, `rgba(255,214,10,${alpha})`); grd.addColorStop(.35, `rgba(255,106,0,${alpha})`); grd.addColorStop(.7, `rgba(225,6,0,${alpha * .9})`); grd.addColorStop(1, "rgba(225,6,0,0)");
  x.fillStyle = grd;
  x.beginPath(); x.moveTo(x0, yBottom);
  for (let xx = 0; xx <= w; xx += 26) x.quadraticCurveTo(x0 + xx - 13, yTop + (yBottom - yTop) * (0.3 + rnd() * 0.5), x0 + xx, yTop + (yBottom - yTop) * (0.05 + rnd() * 0.35));
  x.lineTo(x0 + w, yBottom); x.closePath(); x.fill();
}
function frameSwatch(k) {
  return { solid: "#0a0a0a", checker: "repeating-conic-gradient(#000 0 25%, #f4f1ea 0 50%) 0 0/16px 16px", dots: "radial-gradient(#fff 3px, #ff4d8d 3.5px) 0 0/12px 12px",
    hearts: "#e10600", flames: "linear-gradient(0deg,#ffd60a,#e10600 45%,#0a0a0a)", film: "#111", gradient: "linear-gradient(135deg,#e10600,#000)", tape: "#f4f1ea" }[k];
}
function opts(obj, cur, label = (v) => v) { return Object.entries(obj).map(([k, v]) => `<button data-v="${k}" class="${k === cur ? "on" : ""}">${esc(label(v))}</button>`).join(""); }
function dots(list, cur) { return list.map((c) => `<button style="background:${c}" data-v="${c}" class="${c === cur ? "on" : ""}"></button>`).join(""); }
const isDark = (hex) => { const h = hex.replace("#", ""); return (parseInt(h.slice(0, 2), 16) * 299 + parseInt(h.slice(2, 4), 16) * 587 + parseInt(h.slice(4, 6), 16) * 114) / 1000 < 128; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function loadImg(src) { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("could not load " + src)); document.head.appendChild(s); }); }
async function startCam(vid) {
  try {
    const st = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 960 }, facingMode: "user" }, audio: false });
    vid.srcObject = st; return st;
  } catch { return null; }
}
function grab(vid, mirror) {
  const c = document.createElement("canvas");
  const vw = vid.videoWidth || 1280, vh = vid.videoHeight || 960;
  c.width = vw; c.height = vh;
  const x = c.getContext("2d");
  if (mirror) { x.translate(vw, 0); x.scale(-1, 1); }
  x.drawImage(vid, 0, 0, vw, vh);
  return c;
}
function fileToCanvas(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d").drawImage(img, 0, 0); URL.revokeObjectURL(img.src); res(c); };
    img.onerror = rej; img.src = URL.createObjectURL(file);
  });
}
let actx = null;
function audio() { actx ||= new (window.AudioContext || window.webkitAudioContext)(); return actx; }
function beep(freq, dur) {
  try { const a = audio(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = freq; g.gain.value = 0.08; o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + dur); } catch { /* no audio */ }
}
function shutter() {
  try {
    const a = audio(), len = a.sampleRate * 0.12, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    const s = a.createBufferSource(), g = a.createGain(); g.gain.value = 0.35; s.buffer = buf; s.connect(g).connect(a.destination); s.start();
  } catch { /* no audio */ }
}
