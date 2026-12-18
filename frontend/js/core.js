// Shared helpers: API client, auth state, toast, modal, formatting.
import { MONTHS, DAYS } from "./i18n.js";
export const state = { user: null };

export function token() { return localStorage.getItem("bd_token"); }
export function setToken(t) { t ? localStorage.setItem("bd_token", t) : localStorage.removeItem("bd_token"); }

export async function api(path, { method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token()) headers.Authorization = "Bearer " + token();
  const res = await fetch("/api" + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    if (res.status === 401 && path !== "/login") { setToken(null); state.user = null; location.hash = "#/login"; }
    const msg = data?.detail ? (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail)) : res.statusText;
    throw new Error(msg);
  }
  return data;
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const isGov = () => !!state.user?.is_gov;

let toastTimer;
export function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show" + (err ? " err" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = "toast"), 2800);
}

export async function guard(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, true); throw e; }
}

// A centered, on-brand replacement for the browser's confirm(): `if (!(await confirmBox("Delete this?"))) return;`
// Texts go through the language swap because the element is added to the page like any other.
export function confirmBox(message, { ok = "Delete", cancel = "Cancel", danger = true } = {}) {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "confirm-overlay";
    el.innerHTML = `
      <div class="confirm-card ${danger ? "danger" : ""}" role="alertdialog" aria-modal="true">
        <div class="confirm-icon">${danger ? "!" : "?"}</div>
        <p class="confirm-msg"></p>
        <div class="confirm-actions">
          <button type="button" class="btn btn-ghost" data-no></button>
          <button type="button" class="btn btn-red" data-yes></button>
        </div>
      </div>`;
    $(".confirm-msg", el).textContent = message;
    $("[data-no]", el).textContent = cancel;
    $("[data-yes]", el).textContent = ok;
    const done = (v) => { document.removeEventListener("keydown", key, true); el.classList.add("out"); setTimeout(() => el.remove(), 150); resolve(v); };
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
      else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); done(true); }
    };
    el.onclick = (e) => { if (e.target === el) done(false); };
    $("[data-no]", el).onclick = () => done(false);
    $("[data-yes]", el).onclick = () => done(true);
    document.addEventListener("keydown", key, true);
    document.body.appendChild(el);
    $("[data-no]", el).focus();
  });
}

// A centered, on-brand replacement for prompt() that asks for a number: `const n = await numberBox("How many?", { value: 13, presets: [10, 13, 20] })`.
// Resolves to the number, or null when cancelled.
export function numberBox(message, { value = 13, min = 1, max = 40, presets = [], ok = "Add", cancel = "Cancel" } = {}) {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "confirm-overlay";
    el.innerHTML = `
      <div class="confirm-card" role="dialog" aria-modal="true">
        <p class="confirm-msg"></p>
        <div class="num-pick">
          <button type="button" class="btn btn-ghost" data-step="-1" aria-label="Less">−</button>
          <input type="number" inputmode="numeric" data-num>
          <button type="button" class="btn btn-ghost" data-step="1" aria-label="More">+</button>
        </div>
        <div class="num-presets"></div>
        <div class="confirm-actions">
          <button type="button" class="btn btn-ghost" data-no></button>
          <button type="button" class="btn btn-red" data-yes></button>
        </div>
      </div>`;
    $(".confirm-msg", el).textContent = message;
    $("[data-no]", el).textContent = cancel;
    $("[data-yes]", el).textContent = ok;
    const input = $("[data-num]", el);
    input.min = min; input.max = max; input.value = value;
    const clampN = (n) => Math.max(min, Math.min(max, Math.round(+n) || min));
    $(".num-presets", el).innerHTML = presets.map((p) => `<button type="button" class="chip-btn" data-p="${p}">${p}</button>`).join("");
    const done = (v) => { document.removeEventListener("keydown", key, true); el.classList.add("out"); setTimeout(() => el.remove(), 150); resolve(v); };
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); }
      else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); done(clampN(input.value)); }
    };
    el.onclick = (e) => {
      if (e.target === el) return done(null);
      const s = e.target.closest("[data-step]"), p = e.target.closest("[data-p]");
      if (s) input.value = clampN(+input.value + +s.dataset.step);
      if (p) done(clampN(p.dataset.p));
    };
    $("[data-no]", el).onclick = () => done(null);
    $("[data-yes]", el).onclick = () => done(clampN(input.value));
    document.addEventListener("keydown", key, true);
    document.body.appendChild(el);
    input.focus(); input.select();
  });
}

export function openModal(html, onMount) {
  const m = $("#modal"), c = $("#modalCard");
  c.style.width = "";
  c.innerHTML = html;
  m.hidden = false;
  const close = () => { m.hidden = true; c.innerHTML = ""; };
  m.onclick = (e) => { if (e.target === m) close(); };
  $$("[data-close]", c).forEach((b) => (b.onclick = close));
  onMount?.(c, close);
  return close;
}

export function formData(form) {
  const o = {};
  new FormData(form).forEach((v, k) => (o[k] = v));
  return o;
}

export function parseLocal(s) { // "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM"
  const [d, t = "00:00"] = s.split("T");
  const [y, m, dd] = d.split("-").map(Number);
  const [hh, mm] = t.split(":").map(Number);
  return new Date(y, m - 1, dd, hh || 0, mm || 0);
}
export const fmtDay = (s) => { const d = parseLocal(s); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
export const fmtTime = (s) => (s.includes("T") ? s.split("T")[1].slice(0, 5) : s.slice(0, 5));
export const fmtShort = (s) => { const d = parseLocal(s); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
export const month = (s) => MONTHS[parseLocal(s).getMonth()];
export const dayNum = (s) => parseLocal(s).getDate();
export const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const initials = (name) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

export const PALETTE = ["#e10600", "#ffd60a", "#f77f00", "#4cc9f0", "#7209b7", "#06d6a0", "#ff4d8d", "#ffffff",
  "#3a86ff", "#8ac926", "#fb5607", "#b5179e", "#9d4edd", "#00f5d4", "#ff006e", "#c0c0c0"];

export function textColorFor(hex) {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#000" : "#fff";
}

export const canArrange = () => !!state.user?.can_arrange;
export const canGiveTasks = () => !!state.user?.can_give_tasks;
export const isHead = () => !!state.user?.is_head;
export const canSchedule = () => !!state.user?.can_schedule;

// Round photo of a member (falls back to initials on their color).
export function avatar(m, cls = "") {
  const name = m?.full_name || m?.name || "?";
  const color = m?.color || "#444";
  const ring = `--ring:${color}`;
  if (m?.photo) return `<span class="ava ${cls}" style="${ring}"><img src="${esc(m.photo)}" alt="" loading="lazy"></span>`;
  return `<span class="ava ${cls}" style="background:${esc(color)};color:${textColorFor(color)}">${esc(initials(name))}</span>`;
}

// Downscale an image file in the browser before uploading (returns a JPEG data URL).
export function resizeImage(file, max = 2000, quality = 0.88, square = false) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      let { naturalWidth: w, naturalHeight: h } = img;
      let sx = 0, sy = 0, sw = w, sh = h;
      if (square) { const s = Math.min(w, h); sx = (w - s) / 2; sy = (h - s) / 2; sw = sh = s; w = h = s; }
      const k = Math.min(1, max / Math.max(w, h));
      const c = document.createElement("canvas");
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      res(c.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => rej(new Error("Couldn't read that image"));
    img.src = URL.createObjectURL(file);
  });
}

export function pickFiles({ multiple = false, accept = "image/*" } = {}) {
  return new Promise((res) => {
    const i = document.createElement("input");
    i.type = "file"; i.accept = accept; i.multiple = multiple;
    i.onchange = () => res([...i.files]);
    i.click();
  });
}

const P = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICONS = {
  home: P('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>'),
  tasks: P('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12l2.5 2.5L16 9.5"/>'),
  events: P('<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  attendance: P('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 11l2 2 4-4"/>'),
  formations: P('<circle cx="6" cy="7" r="2"/><circle cx="18" cy="7" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="6" cy="17" r="2"/><circle cx="18" cy="17" r="2"/>'),
  gallery: P('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  photobooth: P('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  history: P('<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M5 17a3 3 0 013-3h11"/>'),
  music: P('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  members: P('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.5c2.6.2 4.4 2 5 5"/>'),
  logout: P('<path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3"/><path d="M10 17l5-5-5-5M15 12H4"/>'),
};

// Small UI icons (stroke, inherit colour) used inline in text.
const UI = {
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill="currentColor" stroke="none"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  refresh: '<path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 01-10 0c0-2 1-3.2 2-4 .2 1.5 1 2.2 1.8 2.2C10.5 8 11 5.5 12 3z"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
};
export const ico = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${UI[name] || ""}</svg>`;

// What the server can take: on the live site (Vercel) files are capped at a few MB.
let limitsPromise;
export function serverLimits() {
  return (limitsPromise ??= fetch("/api/status").then((r) => r.json()).catch(() => ({})));
}
const tooBig = (mb) => `On the live site a file can be up to ${mb} MB. Put videos on YouTube and add the link; for songs, add a Spotify link.`;

// Multipart upload with a progress callback (for big music / video files).
export async function uploadForm(path, form, onProgress) {
  const mb = (await serverLimits()).upload_limit_mb;
  if (mb) for (const v of form.values()) if (v instanceof File && v.size > mb * 1024 * 1024) throw new Error(tooBig(mb));
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api" + path);
    if (token()) x.setRequestHeader("Authorization", "Bearer " + token());
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => {
      let d = null; try { d = JSON.parse(x.responseText); } catch { /* */ }
      if (x.status === 413) return rej(new Error(tooBig(mb || 4)));
      x.status < 300 ? res(d) : rej(new Error(d?.detail || x.statusText || "Upload failed"));
    };
    x.onerror = () => rej(new Error("Network error — is the server running?"));
    x.send(form);
  });
}

export const fmtSize = (b) => (b > 1e9 ? (b / 1e9).toFixed(1) + " GB" : b > 1e6 ? (b / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1e3)) + " KB");

// Little celebration burst at an element or a point.
export function confetti(target, n = 26) {
  let x = innerWidth / 2, y = innerHeight / 2;
  if (target?.getBoundingClientRect) { const r = target.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top + r.height / 2; }
  const colors = ["#e10600", "#ffd60a", "#ffffff", "#ff4d8d", "#4cc9f0"];
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    p.className = "confetti";
    const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 120;
    p.style.cssText = `left:${x}px;top:${y}px;background:${colors[i % colors.length]};--dx:${Math.cos(a) * v}px;--dy:${Math.sin(a) * v - 60}px;--r:${Math.random() * 720 - 360}deg`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 1000);
  }
}

// Ripple on every button / nav link press.
export function initRipples() {
  document.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".btn, .nav a, .nav .more > button, .seg button, .opt-group button, .albums button, .genre-chips button, .pb-tabs button, .quick a");
    if (!el) return;
    const r = el.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2;
    const w = document.createElement("span");
    w.className = "ripple";
    w.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    el.style.overflow = "hidden";
    el.appendChild(w);
    setTimeout(() => w.remove(), 600);
  });
}
