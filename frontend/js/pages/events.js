import { confirmBox, api, esc, isHead, guard, openModal, formData, fmtTime, month, dayNum, parseLocal, avatar, $, $$ } from "../core.js";

export default async function events(view) {
  const gov = isHead();
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">guest performances</div><h1 class="page-title">Where we <span class="red">pull up</span></h1>
    <p class="sub">Events where Baker's Dozen performs as guests. ${gov ? "You're the Head — add and edit gigs here." : "Only the Head adds gigs."}</p></div>
    <div class="actions"><label class="small muted"><input type="checkbox" id="showPast"> show past</label>${gov ? `<button class="btn btn-red" id="addEv">+ New gig</button>` : ""}</div>
  </div>
  <div id="evList"></div>`;

  const LOCATIONS = ["Blue hall", "Red hall", "SDU alley", "SDU stage (outside)", "WiFi zone", "SDU eventhall"];
  let membersList = [], perfNames = [];
  if (gov) {
    membersList = await api("/members");
    perfNames = (await api("/performances")).performances.map((p) => p.name);
  }
  // a saved value that is not in the list (older gigs) stays selectable, so editing never loses it
  const options = (list, cur) => {
    const hit = list.find((v) => v.toLowerCase() === (cur || "").trim().toLowerCase());
    const val = hit || cur;
    return (val && !hit ? [...list, val] : list)
      .map((v) => `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(v)}</option>`).join("");
  };

  async function load() {
    const list = await api("/events" + ($("#showPast").checked ? "?all=1" : ""));
    list.sort((a, b) => b.starts_at.localeCompare(a.starts_at)); // newest first, oldest at the bottom
    const now = Date.now();
    $("#evList").innerHTML = list.length ? list.map((e) => `
      <div class="event ${parseLocal(e.starts_at).getTime() < now ? "past" : ""}">
        <div class="event-date"><b>${dayNum(e.starts_at)}</b><span>${month(e.starts_at)}</span></div>
        <div>
          ${e.event_name ? `<span class="tag y">${esc(e.event_name)}</span>` : ""}
          <h3>${esc(e.performance)}</h3>
          <div class="meta"><span>🕒 ${fmtTime(e.starts_at)}</span><span>📍 ${esc(e.location)}</span></div>
          ${e.notes ? `<p class="small" style="margin:6px 0 0">${esc(e.notes)}</p>` : ""}
          ${e.performer_names.length ? `<div class="chips">${e.performer_names.map((n) => `<span class="chip plain">${esc(n)}</span>`).join("")}</div>` : ""}
        </div>
        ${gov ? `<div class="actions"><button class="btn btn-sm btn-ghost" data-edit="${e.id}">Edit</button><button class="btn btn-sm btn-ghost" data-del="${e.id}">✕</button></div>` : "<div></div>"}
      </div>`).join("") : `<div class="empty">No gigs yet. ${gov ? "Hit “New gig” to add the first one." : "Stay tuned."}</div>`;
    $$("[data-edit]").forEach((b) => (b.onclick = () => form(list.find((x) => x.id === +b.dataset.edit))));
    $$("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Delete this gig?"))) return;
      await guard(() => api(`/events/${b.dataset.del}`, { method: "DELETE" }), "Gig deleted"); load();
    }));
  }

  function form(ev = null) {
    // a new gig starts with everyone ticked: the Head only un-ticks who did not take part
    const sel = new Set(ev ? ev.performers || [] : membersList.map((m) => m.id));
    openModal(`<h2>${ev ? "Edit gig" : "New gig"}</h2>
      <form id="ef">
        <label class="f"><span>Performance *</span><select name="performance" required>${ev ? "" : `<option value="" disabled selected>Choose a performance</option>`}${options(perfNames, ev?.performance)}</select></label>
        <label class="f"><span>Event (who invited us)</span><input name="event_name" value="${esc(ev?.event_name)}" placeholder="SDU Spring Fest"></label>
        <label class="f"><span>Location *</span><select name="location" required>${ev ? "" : `<option value="" disabled selected>Choose a location</option>`}${options(LOCATIONS, ev?.location)}</select></label>
        <div class="row"><label class="f"><span>Date & time *</span><input type="datetime-local" name="starts_at" required value="${esc(ev?.starts_at)}"></label></div>
        <label class="f"><span>Notes</span><textarea name="notes" placeholder="Arrive 1h early, black outfits, music sent to organizers">${esc(ev?.notes)}</textarea></label>
        <div class="row" style="align-items:center;justify-content:space-between;margin-bottom:6px"><span class="small muted" style="font-weight:700">Who performs <span id="pCount"></span></span>
          <span><button type="button" class="btn btn-sm btn-ghost" id="pAll">Everyone</button> <button type="button" class="btn btn-sm btn-ghost" id="pNone">Nobody</button></span></div>
        <div class="pick-list" style="margin-bottom:16px">${membersList.map((m) => `<label><input type="checkbox" name="p" value="${m.id}" ${sel.has(m.id) ? "checked" : ""}><span class="chip">${avatar(m, "sm")}${esc(m.full_name)}</span></label>`).join("")}</div>
        <div class="actions"><button class="btn btn-red">${ev ? "Save" : "Add gig"}</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div>
      </form>`, (c, close) => {
      const boxes = () => $$("input[name=p]", c);
      const count = () => (c.querySelector("#pCount").textContent = `(${boxes().filter((i) => i.checked).length} of ${boxes().length})`);
      boxes().forEach((i) => (i.onchange = count));
      c.querySelector("#pAll").onclick = () => { boxes().forEach((i) => (i.checked = true)); count(); };
      c.querySelector("#pNone").onclick = () => { boxes().forEach((i) => (i.checked = false)); count(); };
      count();
      c.querySelector("#ef").onsubmit = async (e) => {
        e.preventDefault();
        const body = formData(e.target);
        delete body.p;
        body.performers = $$("input[name=p]:checked", c).map((i) => +i.value);
        await guard(() => api(ev ? `/events/${ev.id}` : "/events", { method: ev ? "PUT" : "POST", body }), ev ? "Saved" : "Gig added 🔥");
        close(); load();
      };
    });
  }

  $("#showPast").onchange = load;
  $("#addEv")?.addEventListener("click", () => form());
  await load();
}
