import { api, esc, isGov, guard, openModal, formData, fmtTime, month, dayNum, parseLocal, avatar, $, $$ } from "../core.js";

export default async function events(view) {
  const gov = isGov();
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">guest performances</div><h1 class="page-title">Where we <span class="red">pull up</span></h1>
    <p class="sub">Events where Baker's Dozen performs as guests. ${gov ? "You're government — add and edit gigs here." : "Only the Head, Vice Head and Coordinator can add gigs."}</p></div>
    <div class="actions"><label class="small muted"><input type="checkbox" id="showPast"> show past</label>${gov ? `<button class="btn btn-red" id="addEv">+ New gig</button>` : ""}</div>
  </div>
  <div id="evList"></div>`;

  let membersList = [];
  if (gov) membersList = await api("/members");

  async function load() {
    const list = await api("/events" + ($("#showPast").checked ? "?all=1" : ""));
    list.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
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
      if (!confirm("Delete this gig?")) return;
      await guard(() => api(`/events/${b.dataset.del}`, { method: "DELETE" }), "Gig deleted"); load();
    }));
  }

  function form(ev = null) {
    const sel = new Set(ev?.performers || []);
    openModal(`<h2>${ev ? "Edit gig" : "New gig"}</h2>
      <form id="ef">
        <label class="f"><span>Performance name *</span><input name="performance" required value="${esc(ev?.performance)}" placeholder="Savage 13 Showcase"></label>
        <label class="f"><span>Event (who invited us)</span><input name="event_name" value="${esc(ev?.event_name)}" placeholder="SDU Spring Fest"></label>
        <label class="f"><span>Location *</span><input name="location" required value="${esc(ev?.location)}" placeholder="SDU Main Hall, Kaskelen"></label>
        <div class="row"><label class="f"><span>Date & time *</span><input type="datetime-local" name="starts_at" required value="${esc(ev?.starts_at)}"></label></div>
        <label class="f"><span>Notes</span><textarea name="notes" placeholder="Arrive 1h early, black outfits, music sent to organizers">${esc(ev?.notes)}</textarea></label>
        <label class="f"><span>Who performs</span></label>
        <div class="pick-list" style="margin-bottom:16px">${membersList.map((m) => `<label><input type="checkbox" name="p" value="${m.id}" ${sel.has(m.id) ? "checked" : ""}><span class="chip">${avatar(m, "sm")}${esc(m.full_name)}</span></label>`).join("")}</div>
        <div class="actions"><button class="btn btn-red">${ev ? "Save" : "Add gig"}</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div>
      </form>`, (c, close) => {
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
