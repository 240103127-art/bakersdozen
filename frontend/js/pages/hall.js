import { api, esc, isGov, guard, openModal, formData, isoDate, parseLocal, $, $$ } from "../core.js";

const DAY = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

export default async function hall(view) {
  const gov = isGov();
  let monday = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; })();
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">dance hall</div><h1 class="page-title">Is it <span class="red">ours?</span></h1>
    <p class="sub">Weekly hall schedule. Red slots are ours, grey ones belong to other groups.${gov ? "" : " The girls can answer this too."}</p></div>
    <div class="actions"><button class="btn btn-sm btn-ghost" id="prev">←</button><b id="wk" style="font-family:var(--display);font-weight:700;letter-spacing:1px;min-width:120px;text-align:center;font-size:18px"></b><button class="btn btn-sm btn-ghost" id="next">→</button>
    ${gov ? `<button class="btn btn-red" id="addB">+ Booking</button>` : ""}</div>
  </div>
  <div class="week" id="week"></div>`;

  async function load() {
    const days = [...Array(7)].map((_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return isoDate(d); });
    const { bookings } = await api(`/hall?start=${days[0]}&end=${days[6]}`);
    $("#wk").textContent = `${parseLocal(days[0]).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – ${parseLocal(days[6]).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
    const today = isoDate(new Date());
    $("#week").innerHTML = days.map((d, i) => `
      <div class="day ${d === today ? "today" : ""}"><h4><span>${DAY[i]}</span><span class="muted">${parseLocal(d).getDate()}</span></h4>
      ${bookings.filter((b) => b.date === d).map((b) => `<div class="slot ${b.ours ? "" : "other"}">
        <b>${esc(b.start_time)}–${esc(b.end_time)}</b>${esc(b.hall)}<br>${b.ours ? "OURS" : esc(b.booked_by || "Other group")}${b.note ? `<br><span class="muted">${esc(b.note)}</span>` : ""}
        ${gov ? `<button class="x" data-del="${b.id}">✕</button>` : ""}</div>`).join("") || '<div class="muted small">free</div>'}
      </div>`).join("");
    $$("[data-del]").forEach((b) => (b.onclick = async () => { await guard(() => api(`/hall/${b.dataset.del}`, { method: "DELETE" }), "Removed"); load(); }));
  }

  $("#prev").onclick = () => { monday.setDate(monday.getDate() - 7); load(); };
  $("#next").onclick = () => { monday.setDate(monday.getDate() + 7); load(); };
  $("#addB")?.addEventListener("click", () => openModal(`<h2>Hall booking</h2>
    <form id="hf"><div class="row"><label class="f"><span>Date</span><input type="date" name="date" value="${isoDate(new Date())}" required></label>
    <label class="f"><span>From</span><input type="time" name="start_time" value="18:00" required></label>
    <label class="f"><span>To</span><input type="time" name="end_time" value="20:00" required></label></div>
    <label class="f"><span>Hall</span><input name="hall" value="Dance hall"></label>
    <label class="f"><span>Whose slot?</span><select name="ours"><option value="1">Ours (Baker's Dozen)</option><option value="0">Another group</option></select></label>
    <label class="f"><span>Booked by (if another group)</span><input name="booked_by" placeholder="e.g. Volleyball club"></label>
    <label class="f"><span>Note</span><input name="note"></label>
    <div class="actions"><button class="btn btn-red">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
    (c, close) => { c.querySelector("#hf").onsubmit = async (e) => {
      e.preventDefault();
      const b = formData(e.target);
      b.ours = b.ours === "1";
      if (b.ours) b.booked_by = "Baker's Dozen";
      await guard(() => api("/hall", { method: "POST", body: b }), "Booking saved");
      close(); load();
    }; }));
  await load();
}
