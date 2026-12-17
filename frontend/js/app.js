import { api, state, token, setToken, esc, $, isGov, toast, guard, openModal, formData, ico, avatar, pickFiles, resizeImage, fmtDay, initRipples } from "./core.js";
import { LANGS, LANG, setLang } from "./i18n.js";
import { initGirls } from "./chat.js";
import home from "./pages/home.js";
import attendance from "./pages/attendance.js";
import events from "./pages/events.js";
import formations from "./pages/formations.js";
import history from "./pages/history.js";
import style from "./pages/style.js";
import rehearsals from "./pages/rehearsals.js";
import performances from "./pages/performances.js";
import photobooth from "./pages/photobooth.js";
import members from "./pages/members.js";
import tasks from "./pages/tasks.js";
import gallery from "./pages/gallery.js";
import login from "./pages/login.js";

// main = shown in the top bar; the rest go under "More" so the bar stays simple. gov = government only.
const ROUTES = [
  // top bar, in this order
  { path: "/", label: "Home", page: home, main: true },
  { path: "/tasks", label: "Tasks", page: tasks, main: true },
  { path: "/rehearsals", label: "Rehearsals", page: rehearsals, main: true },
  { path: "/attendance", label: "Attendance", page: attendance, main: true, gov: true },
  { path: "/style", label: "Style & sound", page: style, main: true, gov: true },
  { path: "/events", label: "Events", page: events, main: true },
  // under "More", in this order
  { path: "/performances", label: "Performances", page: performances },
  { path: "/gallery", label: "Gallery", page: gallery },
  { path: "/photobooth", label: "Photobooth", page: photobooth, public: true },
  { path: "/history", label: "Our story", page: history, public: true },
  { path: "/members", label: "Members", page: members },
  // not in the menu: the formation board opens from a performance; old addresses (the home page links to them) open Performances
  { path: "/formations", page: formations, hidden: true },
  { path: "/music", page: performances, hidden: true },
  { path: "/videos", page: performances, hidden: true },
  { path: "/login", page: login, public: true, hidden: true },
];

let cleanup = null;
let pendingTasks = 0;

function renderNav(current) {
  const visible = ROUTES.filter((r) => !r.hidden && (!r.gov || isGov()) && (state.user || r.public));
  const link = (r) => {
    const badge = r.path === "/tasks" && pendingTasks ? ` <span class="badge">${pendingTasks}</span>` : "";
    return `<a href="#${r.path}" class="${r.path === current ? "active" : ""}">${r.label}${badge}${r.gov ? ` <span class="lock" title="Government only">${ico("star")}</span>` : ""}</a>`;
  };
  const extra = visible.filter((r) => !r.main);
  const moreActive = extra.some((r) => r.path === current);
  $("#nav").innerHTML = visible.filter((r) => r.main).map(link).join("") +
    (extra.length ? `<div class="more ${moreActive ? "active" : ""}" id="more"><button type="button" id="moreBtn" aria-haspopup="true" aria-expanded="false">More ${ico("chevron")}</button><div class="menu">${extra.map(link).join("")}</div></div>` : "");
  $("#moreBtn")?.addEventListener("click", (e) => { e.stopPropagation(); const o = $("#more").classList.toggle("open"); e.currentTarget.setAttribute("aria-expanded", o); });
  const u = state.user;
  $("#userbox").innerHTML = u
    ? `<div class="who" id="meBtn" title="Your profile & photo">${avatar(u)}<span class="name">${esc(u.full_name)}<br><span class="role">${esc(u.role_label)}</span></span></div>
       <button class="btn btn-sm btn-ghost" id="logoutBtn">Out</button>`
    : `<a class="btn btn-sm btn-red" href="#/login">Log in</a>`;
  $("#logoutBtn")?.addEventListener("click", async () => {
    await api("/logout", { method: "POST" }).catch(() => {});
    setToken(null); state.user = null; location.hash = "#/login"; route();
  });
  $("#meBtn")?.addEventListener("click", profile);
}
document.addEventListener("click", () => document.getElementById("more")?.classList.remove("open"));

function profile() {
  const u = state.user;
  openModal(`<h2>Your profile</h2>
    <div class="person" style="gap:18px;margin-bottom:18px">${avatar(u, "lg")}
      <div><b style="font-size:17px">${esc(u.full_name)}</b><div class="muted small">${esc(u.role_label)} · @${esc(u.username)}</div>
      <div class="actions" style="margin-top:10px"><button class="btn btn-sm btn-red" id="upPh">${u.photo ? "Change photo" : "Add photo"}</button>
      ${u.photo ? `<button class="btn btn-sm btn-ghost" id="rmPh">Remove</button>` : ""}</div>
      <div class="muted small" style="margin-top:6px">Your photo shows up on the formations board.</div></div></div>
    <form id="pwf"><div class="card-title">Change password</div>
    <div class="row"><label class="f"><span>Old password</span><input type="password" name="old_password" required></label>
    <label class="f"><span>New password</span><input type="password" name="new_password" minlength="6" required></label></div>
    <div class="actions"><button class="btn">Save password</button><button type="button" class="btn btn-ghost" data-close>Close</button></div></form>`,
  (c, close) => {
    c.querySelector("#upPh").onclick = async () => {
      const [f] = await pickFiles(); if (!f) return;
      const image = await resizeImage(f, 640, 0.9, true);
      await guard(() => api(`/members/${u.id}/photo`, { method: "POST", body: { image } }), "Photo saved");
      await refreshUser(); close(); renderNav(currentPath()); profile();
    };
    c.querySelector("#rmPh")?.addEventListener("click", async () => {
      await guard(() => api(`/members/${u.id}/photo`, { method: "DELETE" }), "Photo removed");
      await refreshUser(); close(); renderNav(currentPath()); profile();
    });
    c.querySelector("#pwf").onsubmit = async (e) => {
      e.preventDefault();
      await guard(() => api("/me/password", { method: "POST", body: formData(e.target) }), "Password changed");
      close();
    };
  });
}

const currentPath = () => (location.hash.replace(/^#/, "") || "/").split("?")[0];

async function route() {
  const path = currentPath();
  const r = ROUTES.find((x) => x.path === path) || ROUTES[0];
  if (!state.user && !r.public) { location.hash = "#/login"; return; }
  if (r.gov && !isGov()) { toast("That page is for the Head, Vice Head and Coordinator", true); location.hash = "#/"; return; }
  $("#nav").classList.remove("open"); $("#burger").setAttribute("aria-expanded", "false");
  $("#modal").hidden = true;
  document.querySelector(".lightbox")?.remove();
  renderNav(r.path);
  if (typeof cleanup === "function") { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  const view = $("#view");
  view.innerHTML = "";
  window.scrollTo(0, 0);
  view.classList.remove("enter"); void view.offsetWidth; view.classList.add("enter");
  try {
    cleanup = await r.page(view, { route, refreshUser, refreshTasks });
  } catch (e) {
    view.innerHTML = `<div class="empty">Could not load this page: ${esc(e.message)}</div>`;
  }
}

async function refreshUser() {
  if (!token()) { state.user = null; return; }
  try { state.user = await api("/me"); } catch { state.user = null; }
}

// Pending-task badge + pop-up for tasks the member hasn't seen yet.
async function refreshTasks(popup = false) {
  if (!state.user) { pendingTasks = 0; return; }
  let mine = [];
  try { mine = await api("/tasks/mine"); } catch { return; }
  pendingTasks = mine.filter((t) => !t.my_done).length;
  renderNav(currentPath());
  const fresh = mine.filter((t) => !t.my_seen && !t.my_done);
  if (popup && fresh.length) {
    openModal(`<h2>New tasks for you</h2>
      <p class="muted" style="margin-top:-8px">From the coordinator. Learn them before the deadline.</p>
      ${fresh.map((t) => `<div class="popup-task">
        ${t.tiktok_meta?.thumbnail ? `<img src="${esc(t.tiktok_meta.thumbnail)}" style="width:44px;height:58px;object-fit:cover;border-radius:8px">` : `<span class="ava" style="background:#2a2a31;color:#fff">♪</span>`}
        <div style="flex:1"><b style="font-weight:500">${esc(t.title)}</b>
        <div class="small muted">${t.for_all ? "Everyone" : t.assignees.length === 1 ? "Solo" : `Group of ${t.assignees.length}`}${t.deadline ? ` · due ${fmtDay(t.deadline)}` : ""}</div></div></div>`).join("")}
      <div class="actions" style="margin-top:16px"><button class="btn btn-red" id="goTasks">Open tasks</button><button class="btn btn-ghost" data-close id="gotIt">Got it</button></div>`,
    (c, close) => {
      const seen = () => api("/tasks/seen", { method: "POST" }).catch(() => {});
      c.querySelector("#goTasks").onclick = () => { seen(); close(); location.hash = "#/tasks"; };
      c.querySelector("#gotIt").addEventListener("click", seen);
    });
  }
}

$("#burger").onclick = (e) => { const o = $("#nav").classList.toggle("open"); e.currentTarget.setAttribute("aria-expanded", o); };
document.querySelector(".skip")?.addEventListener("click", (e) => { e.preventDefault(); $("#view").focus(); });
window.addEventListener("hashchange", route);
window.addEventListener("bd-logged-in", () => refreshTasks(true));

// language switch (English / Russian / Kazakh): the choice is remembered and the page reloads in that language
$("#lang").innerHTML = LANGS.map(([c, label]) => `<button type="button" data-lang="${c}" lang="${c}" aria-pressed="${c === LANG}" title="${{ en: "English", ru: "Русский", kk: "Қазақша" }[c]}">${label}</button>`).join("");
$("#lang").onclick = (e) => { const b = e.target.closest("[data-lang]"); if (b && b.dataset.lang !== LANG) setLang(b.dataset.lang); };

initRipples();
(async () => {
  await refreshUser();
  initGirls();
  await route();
  refreshTasks(true);
})();
