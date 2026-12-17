import { api, state, esc, fmtDay, fmtTime, parseLocal, isoDate, isGov } from "../core.js";
import { askGirls } from "../chat.js";
import { dueBadge } from "./tasks.js";

export default async function home(view) {
  const ticker = Array(4).fill(["BAKER'S DOZEN", "SDU", "13", "ONE MORE THAN EXPECTED", "STAY SAVAGE"]).flat()
    .map((t) => `<span>${t}</span>`).join("");
  view.innerHTML = `
  <section class="hero">
    <div>
      <div class="tape">SDU DANCE CLUB · EST. WITH ATTITUDE</div>
      <h1 class="hero-title">Baker's<span class="l2">Dozen</span><span class="l3">ONE MORE THAN EXPECTED</span></h1>
      <p class="sub">Yo ${esc(state.user.full_name.split(" ")[0])}. Here's what's happening with the crew.</p>
    </div>
    <div class="hero-logo"><img src="/assets/logo.png" alt="Baker's Dozen logo"></div>
  </section>
  <div class="ticker"><div>${ticker}${ticker}</div></div>
  <div id="dash"></div>`;

  const d = await api("/dashboard");
  const next = d.next_events[0];
  const todayIso = isoDate(new Date());
  const ws = parseLocal(d.week[0]);
  const days = [...Array(7)].map((_, i) => { const x = new Date(ws); x.setDate(ws.getDate() + i); return isoDate(x); });
  const ours = d.hall_week.filter((b) => b.ours);

  view.querySelector("#dash").innerHTML = `
  <div class="grid grid-2">
    <div class="card slash">
      <h3>Next gig</h3>
      ${next ? `${next.event_name ? `<span class="tag y">${esc(next.event_name)}</span>` : ""}
        <div class="stat-big" style="margin-top:10px">${esc(next.performance)}</div>
        <div class="countdown" id="cd"></div>
        <div class="muted small">📍 ${esc(next.location)} · ${fmtDay(next.starts_at)} ${fmtTime(next.starts_at)}</div>`
        : `<p class="muted">No gigs planned yet.${isGov() ? ' <a href="#/events" class="yellow">Add one →</a>' : ""}</p>`}
    </div>
    <div class="card slash">
      <h3>Your tasks ${d.my_tasks.length ? `<span class="tag" style="margin-left:6px">${d.my_tasks.length}</span>` : ""}</h3>
      ${d.my_tasks.length ? d.my_tasks.map((t) => `<a class="mini-task" href="#/tasks">
          ${t.tiktok_meta?.thumbnail ? `<img src="${esc(t.tiktok_meta.thumbnail)}" alt="">` : `<span class="ava" style="background:#222;color:var(--red);border-radius:0">♪</span>`}
          <div><b>${esc(t.title)}</b><span class="small muted">${t.for_all ? "Everyone" : t.assignees.length === 1 ? "Solo" : `With ${t.assignees.length - 1} others`}</span></div>
          ${dueBadge(t.deadline)}</a>`).join("")
        : `<p class="muted">Nothing to learn right now 🔥</p>`}
    </div>
    <div class="card slash">
      <h3>Hall this week</h3>
      <div class="stat-big ${ours.length ? "yellow" : "red"}" style="font-size:44px">${ours.length ? `${ours.length}× OURS` : "NOT OURS"}</div>
      <div style="margin-top:10px">
      ${days.map((day) => {
        const b = d.hall_week.filter((x) => x.date === day);
        return `<div class="hall-day"><span class="${day === todayIso ? "yellow" : ""}">${fmtDay(day)}</span><span>${
          b.length ? b.map((x) => `<span class="tag ${x.ours ? "" : "g"}">${x.start_time}–${x.end_time}</span>`).join(" ") : '<span class="muted small">—</span>'}</span></div>`;
      }).join("")}</div>
    </div>
    <div class="card slash">
      <h3>Next rehearsal</h3>
      ${d.next_rehearsal ? `<div class="stat-big">${fmtDay(d.next_rehearsal.date)}</div>
        <p class="muted">${esc(d.next_rehearsal.start_time)}${d.next_rehearsal.end_time ? "–" + esc(d.next_rehearsal.end_time) : ""} · ${esc(d.next_rehearsal.location || "")}</p>
        ${d.next_rehearsal.note ? `<p>${esc(d.next_rehearsal.note)}</p>` : ""}` : `<p class="muted">Nothing scheduled.</p>`}
      <div class="muted small" style="margin-top:14px">CREW SIZE</div>
      <div class="stat-big red">${d.members}</div>
      <button class="btn btn-sm btn-y" id="askHall" style="margin-top:12px">Ask the girls ✨</button>
    </div>
  </div>
  <div class="quick">
    <a href="#/formations">Formations<small>Where everyone stands</small></a>
    <a href="#/music">Our music<small>Mixes & rehearsal tracks</small></a>
    <a href="#/videos">Performances<small>Watch our videos</small></a>
    <a href="#/photobooth">Photobooth<small>Pics with our logo</small></a>
  </div>`;
  view.querySelector("#askHall").onclick = () => askGirls("Is the dance hall ours this week and when is the next rehearsal?");

  let timer;
  if (next) {
    const target = parseLocal(next.starts_at).getTime();
    const cd = view.querySelector("#cd");
    const upd = () => {
      let s = Math.max(0, Math.floor((target - Date.now()) / 1000));
      const parts = [["days", 86400], ["hrs", 3600], ["min", 60], ["sec", 1]].map(([l, n]) => { const v = Math.floor(s / n); s -= v * n; return [l, v]; });
      cd.innerHTML = parts.map(([l, v]) => `<div><b>${String(v).padStart(2, "0")}</b><small>${l}</small></div>`).join("");
    };
    upd(); timer = setInterval(upd, 1000);
  }
  return () => clearInterval(timer);
}
