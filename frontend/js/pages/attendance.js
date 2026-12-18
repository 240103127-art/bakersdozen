import { confirmBox, api, esc, isGov, canSchedule, guard, openModal, formData, fmtDay, isoDate, avatar, $, $$ } from "../core.js";

const STATUSES = ["present", "late", "absent", "excused"];

export default async function attendance(view) {
  const gov = isGov();
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">roll call</div><h1 class="page-title">Atten<span class="red">dance</span></h1>
    <p class="sub">${gov ? "Pick a rehearsal, then tap a status for every member. The Vice Head sets the schedule on the Rehearsals page." : "Your rehearsals and the crew's attendance."}</p></div>
    ${canSchedule() ? `<a class="btn btn-red" href="#/rehearsals">Edit the schedule</a>` : ""}
  </div>
  <div class="grid grid-side">
    <div class="card slash" id="roll"><div class="empty">Pick a rehearsal on the right.</div></div>
    <div class="card"><h3>Rehearsals</h3><div class="reh-list" id="rehList"></div></div>
  </div>
  <div class="card slash" style="margin-top:18px"><h3>Crew stats</h3><div id="stats"></div></div>`;

  let rehs = [], current = null;

  async function loadList() {
    rehs = await api("/rehearsals");
    $("#rehList").innerHTML = rehs.length ? rehs.map((r) => `
      <div class="reh ${current === r.id ? "on" : ""}" data-id="${r.id}">
        <div><b>${fmtDay(r.date)}</b><div class="small muted">${esc(r.start_time)}${r.end_time ? "–" + esc(r.end_time) : ""} · ${esc(r.location || "")}</div></div>
        <div style="text-align:right">${r.my_status ? `<span class="st st-${r.my_status}">${r.my_status.toUpperCase()}</span>` : ""}
        <div class="small muted">${r.came}/${r.marked || "–"} came</div></div>
      </div>`).join("") : `<div class="empty">No rehearsals yet.</div>`;
    $$("#rehList .reh").forEach((el) => (el.onclick = () => openRoll(+el.dataset.id)));
  }

  async function loadStats() {
    const s = await api("/attendance/stats");
    $("#stats").innerHTML = `<table class="tbl"><thead><tr><th>Member</th><th>Present</th><th>Late</th><th>Absent</th><th>Excused</th><th style="width:30%">Rate</th></tr></thead><tbody>
      ${s.map((m) => `<tr><td><div class="person">${avatar(m, "sm")}${esc(m.full_name)}</div></td>
        <td>${m.present}</td><td>${m.late}</td><td>${m.absent}</td><td>${m.excused}</td>
        <td><div class="row" style="align-items:center;gap:10px"><div class="bar"><i style="width:${m.rate ?? 0}%"></i></div><b style="flex:none;min-width:50px">${m.rate == null ? "–" : m.rate + "%"}</b></div></td></tr>`).join("")}
      </tbody></table>`;
  }

  async function openRoll(id) {
    current = id;
    $$("#rehList .reh").forEach((el) => el.classList.toggle("on", +el.dataset.id === id));
    const r = rehs.find((x) => x.id === id);
    const list = await api(`/rehearsals/${id}/attendance`);
    const marks = Object.fromEntries(list.map((m) => [m.id, m.status]));
    const roll = $("#roll");
    roll.innerHTML = `
      <div class="page-head" style="margin-bottom:12px"><div><h3 style="margin:0">${fmtDay(r.date)} · ${esc(r.start_time)}</h3>
      <div class="muted small">${esc(r.location || "")}${r.note ? " · " + esc(r.note) : ""}</div></div>
      ${gov ? `<div class="actions"><button class="btn btn-sm btn-ghost" id="allPresent">All present</button>${canSchedule() ? `<button class="btn btn-sm btn-ghost" id="delReh">Delete</button>` : ""}<button class="btn btn-sm btn-red" id="saveRoll">Save</button></div>` : ""}</div>
      <table class="tbl"><tbody>${list.map((m) => `<tr><td><div class="person">${avatar(m, "sm")}${esc(m.full_name)}</div></td>
        <td style="text-align:right">${gov ? `<div class="status-btns" data-u="${m.id}" style="justify-content:flex-end">${STATUSES.map((s) =>
          `<button data-s="${s}" class="${marks[m.id] === s ? "on" : ""}">${s.toUpperCase()}</button>`).join("")}</div>`
          : (m.status ? `<span class="st st-${m.status}">${m.status.toUpperCase()}</span>` : '<span class="muted small">not marked</span>')}</td></tr>`).join("")}</tbody></table>`;
    if (!gov) return;
    $$(".status-btns", roll).forEach((g) => (g.onclick = (e) => {
      const s = e.target.dataset.s; if (!s) return;
      const u = +g.dataset.u;
      marks[u] = marks[u] === s ? null : s;
      $$("button", g).forEach((b) => b.classList.toggle("on", b.dataset.s === marks[u]));
    }));
    $("#allPresent").onclick = () => $$(".status-btns", roll).forEach((g) => {
      marks[+g.dataset.u] = "present"; $$("button", g).forEach((b) => b.classList.toggle("on", b.dataset.s === "present"));
    });
    $("#saveRoll").onclick = async () => { await guard(() => api(`/rehearsals/${id}/attendance`, { method: "PUT", body: { marks } }), "Roll call saved ✔"); loadList(); loadStats(); };
    $("#delReh").onclick = async () => {
      if (!(await confirmBox("Delete this rehearsal and its attendance?"))) return;
      await guard(() => api(`/rehearsals/${id}`, { method: "DELETE" }), "Deleted");
      current = null; roll.innerHTML = `<div class="empty">Pick a rehearsal on the right.</div>`; loadList(); loadStats();
    };
  }

  $("#newReh")?.addEventListener("click", () => openModal(`<h2>New rehearsal</h2>
    <form id="rf"><div class="row"><label class="f"><span>Date</span><input type="date" name="date" value="${isoDate(new Date())}" required></label>
    <label class="f"><span>Start</span><input type="time" name="start_time" value="17:30" required></label>
    <label class="f"><span>End</span><input type="time" name="end_time" value="20:30"></label></div>
    <label class="f"><span>Location</span><input name="location" value="Dance hall"></label>
    <label class="f"><span>Note (what we'll work on)</span><input name="note" placeholder="Clean the chorus, formations 3-5"></label>
    <div class="actions"><button class="btn btn-red">Create</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
    (c, close) => { c.querySelector("#rf").onsubmit = async (e) => {
      e.preventDefault();
      const { id } = await guard(() => api("/rehearsals", { method: "POST", body: formData(e.target) }), "Rehearsal created");
      close(); await loadList(); openRoll(id);
    }; }));

  await Promise.all([loadList(), loadStats()]);
  if (rehs[0]) openRoll(rehs[0].id);
}
