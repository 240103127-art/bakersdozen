// Rehearsals: the week's schedule (when, where, what we work on). The Vice Head (and the Head) set it.
import { confirmBox, api, esc, canSchedule, guard, openModal, formData, isoDate, parseLocal, fmtShort, ico, $, $$ } from "../core.js";

const DAY = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

export default async function rehearsals(view) {
  const edit = canSchedule();
  let monday = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; })();
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">this week</div><h1 class="page-title">Rehear<span class="red">sals</span></h1>
    <p class="sub">${edit ? "Set the week's rehearsals: day, time, place and what we will work on." : "When and where we rehearse this week, and what we will work on."}</p></div>
    <div class="actions"><button class="btn btn-sm btn-ghost" id="prev" aria-label="Previous week">←</button><b id="wk" class="wk-label"></b><button class="btn btn-sm btn-ghost" id="next" aria-label="Next week">→</button>
    ${edit ? `<button class="btn btn-red" id="addR">+ Rehearsal</button>` : ""}</div>
  </div>
  <div class="week reh-week" id="week"></div>`;

  let all = [];
  async function load() {
    all = await api("/rehearsals");
    const days = [...Array(7)].map((_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return isoDate(d); });
    $("#wk").textContent = `${fmtShort(days[0])} – ${fmtShort(days[6])}`;
    const today = isoDate(new Date());
    $("#week").innerHTML = days.map((d, i) => {
      const list = all.filter((r) => r.date === d).sort((a, b) => a.start_time.localeCompare(b.start_time));
      return `<div class="day ${d === today ? "today" : ""}"><h4><span>${DAY[i]}</span><span class="muted">${parseLocal(d).getDate()}</span></h4>
        ${list.map((r) => `<div class="slot reh-slot">
          <b>${esc(r.start_time)}${r.end_time ? "–" + esc(r.end_time) : ""}</b>
          <span class="where">${ico("pin")} ${esc(r.location || "Dance hall")}</span>
          ${r.note ? `<span class="what">${esc(r.note)}</span>` : `<span class="muted small">Plan to come</span>`}
          ${edit ? `<span class="slot-actions"><button class="btn btn-sm btn-ghost" data-edit="${r.id}">Edit</button><button class="btn btn-sm btn-ghost" data-del="${r.id}" aria-label="Delete rehearsal">${ico("close")}</button></span>` : ""}
        </div>`).join("") || `<div class="muted small">No rehearsal</div>`}</div>`;
    }).join("");
    $$("[data-edit]").forEach((b) => (b.onclick = () => form(all.find((r) => r.id === +b.dataset.edit))));
    $$("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Delete this rehearsal? Its attendance is deleted with it."))) return;
      await guard(() => api(`/rehearsals/${b.dataset.del}`, { method: "DELETE" }), "Removed"); load();
    }));
  }

  function form(r) {
    openModal(`<h2>${r ? "Edit rehearsal" : "New rehearsal"}</h2>
    <form id="rf"><div class="row"><label class="f"><span>Date</span><input type="date" name="date" value="${esc(r?.date || isoDate(monday))}" required></label>
    <label class="f"><span>From</span><input type="time" name="start_time" value="${esc(r?.start_time || "17:30")}" required></label>
    <label class="f"><span>To</span><input type="time" name="end_time" value="${esc(r?.end_time || "20:30")}"></label></div>
    <label class="f"><span>Where</span><input name="location" value="${esc(r?.location || "Dance hall")}"></label>
    <label class="f"><span>What we will do</span><textarea name="note" rows="3" placeholder="Clean the chorus, formations 3–5">${esc(r?.note || "")}</textarea></label>
    <div class="actions"><button class="btn btn-red">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
    (c, close) => { c.querySelector("#rf").onsubmit = async (e) => {
      e.preventDefault();
      const body = formData(e.target);
      await guard(() => api(r ? `/rehearsals/${r.id}` : "/rehearsals", { method: r ? "PUT" : "POST", body }), "Rehearsal saved");
      const d = parseLocal(body.date); monday = new Date(d); monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      close(); load();
    }; });
  }

  $("#prev").onclick = () => { monday.setDate(monday.getDate() - 7); load(); };
  $("#next").onclick = () => { monday.setDate(monday.getDate() + 7); load(); };
  $("#addR")?.addEventListener("click", () => form(null));
  await load();
}
