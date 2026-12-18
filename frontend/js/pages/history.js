import { confirmBox, api, esc, isGov, guard, openModal, formData, $, $$ } from "../core.js";

export default async function history(view) {
  const gov = isGov();
  view.innerHTML = `
  <div class="history-hero">
    <div><div class="kicker">the story</div><h1 class="page-title">From <span class="outline">12</span> to <span class="red">13</span></h1>
    <p class="sub">How Baker's Dozen became Baker's Dozen. ${gov ? "You can add and edit chapters — the AI girls read this page too." : ""}</p>
    ${gov ? `<button class="btn btn-red" id="addH" style="margin-top:14px">+ Chapter</button>` : ""}</div>
    <img src="/assets/logo.png" alt="" style="filter:drop-shadow(0 0 30px rgba(225,6,0,.4))">
  </div>
  <div class="timeline" id="tl"></div>`;

  let items = [];
  async function load() {
    items = await api("/history");
    $("#tl").innerHTML = items.map((h) => `
      <div class="tl-item"><div class="tl-year">${esc(h.year)}</div><h3>${esc(h.title)}</h3><p>${esc(h.body)}</p>
      ${h.image_url ? `<img src="${esc(h.image_url)}" alt="">` : ""}
      ${gov ? `<div class="actions" style="margin-top:8px"><button class="btn btn-sm btn-ghost" data-edit="${h.id}">Edit</button><button class="btn btn-sm btn-ghost" data-del="${h.id}">✕</button></div>` : ""}
      </div>`).join("") || `<div class="empty">No chapters yet.</div>`;
    $$("[data-edit]").forEach((b) => (b.onclick = () => form(items.find((x) => x.id === +b.dataset.edit))));
    $$("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Delete this chapter?"))) return;
      await guard(() => api(`/history/${b.dataset.del}`, { method: "DELETE" }), "Deleted"); load();
    }));
  }

  function form(h = null) {
    openModal(`<h2>${h ? "Edit chapter" : "New chapter"}</h2>
      <form id="hf"><div class="row"><label class="f" style="flex:0 0 130px"><span>Year / label</span><input name="year" required value="${esc(h?.year)}" placeholder="2023"></label>
      <label class="f"><span>Title</span><input name="title" required value="${esc(h?.title)}"></label></div>
      <label class="f"><span>Story</span><textarea name="body" rows="7" required>${esc(h?.body)}</textarea></label>
      <div class="row"><label class="f"><span>Photo URL (optional)</span><input name="image_url" value="${esc(h?.image_url)}"></label>
      <label class="f" style="flex:0 0 90px"><span>Order</span><input type="number" name="sort" value="${h?.sort ?? items.length}"></label></div>
      <div class="actions"><button class="btn btn-red">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
    (c, close) => { c.querySelector("#hf").onsubmit = async (e) => {
      e.preventDefault();
      const b = formData(e.target); b.sort = +b.sort || 0;
      await guard(() => api(h ? `/history/${h.id}` : "/history", { method: h ? "PUT" : "POST", body: b }), "Saved");
      close(); load();
    }; });
  }
  $("#addH")?.addEventListener("click", () => form());
  await load();
}
