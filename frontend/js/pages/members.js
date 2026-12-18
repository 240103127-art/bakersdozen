// The crew: everyone sees the members; the government can add, edit and remove them.
import { confirmBox, api, esc, state, isGov, isHead, guard, openModal, formData, PALETTE, avatar, pickFiles, resizeImage, $, $$ } from "../core.js";

const ROLES = { head: "Head", vice_head: "Vice Head", coordinator: "Coordinator", member: "Member" };
const ROLE_NOTE = { head: "Leads the club", vice_head: "Makes the arrangements", coordinator: "Gives out the TikTok tasks", member: "Dancer" };
const ORDER = { head: 0, vice_head: 1, coordinator: 2, member: 3 };

export default async function members(view) {
  const gov = isGov(), head = isHead();
  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">${head ? "head can edit" : "the dozen"}</div><h1 class="page-title">The <span class="red">crew</span></h1>
    <p class="sub">${head ? "Add members so they can log in. Click a photo to change it." : "Everyone in Baker's Dozen. Want a new photo? Click your name in the top bar."}</p></div>
    ${head ? `<button class="btn btn-red" id="addM">+ Member</button>` : ""}
  </div>
  <div id="mList"></div>`;

  let list = [];
  async function load() {
    list = (await api("/members")).sort((a, b) => ORDER[a.role] - ORDER[b.role] || a.full_name.localeCompare(b.full_name));
    $("#mList").innerHTML = `<div class="crew-grid">${list.map((m) => `
      <div class="crew-card ${m.role !== "member" ? "gov" : ""}" style="--ring:${esc(m.color)}">
        <div class="crew-photo" ${gov || m.id === state.user.id ? `data-ph="${m.id}" title="Change photo"` : ""}>${avatar(m, "xl")}</div>
        <b>${esc(m.full_name)}</b>
        ${m.role !== "member" ? `<span class="tag ${m.role === "head" ? "" : m.role === "vice_head" ? "l" : "y"}">${ROLES[m.role]}</span>` : gov ? `<span class="muted small">@${esc(m.username)}</span>` : ""}
        ${m.role === "member" ? `<span class="small muted">${ROLE_NOTE[m.role]}</span>` : ""}
        ${head ? `<div class="actions" style="justify-content:center;margin-top:6px"><button class="btn btn-sm btn-ghost" data-edit="${m.id}">Edit</button>
          ${m.id !== state.user.id ? `<button class="btn btn-sm btn-ghost" data-del="${m.id}">Remove</button>` : ""}</div>` : ""}
      </div>`).join("")}</div>`;
    $$("[data-edit]").forEach((b) => (b.onclick = () => form(list.find((x) => x.id === +b.dataset.edit))));
    $$("[data-ph]").forEach((el) => (el.onclick = async () => {
      const [f] = await pickFiles(); if (!f) return;
      const image = await resizeImage(f, 640, 0.9, true);
      await guard(() => api(`/members/${el.dataset.ph}/photo`, { method: "POST", body: { image } }), "Photo saved"); load();
    }));
    $$("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Remove this member? Their attendance history stays."))) return;
      await guard(() => api(`/members/${b.dataset.del}`, { method: "DELETE" }), "Removed"); load();
    }));
  }

  function form(m = null) {
    openModal(`<h2>${m ? "Edit member" : "New member"}</h2>
      <form id="mf"><label class="f"><span>Full name</span><input name="full_name" required value="${esc(m?.full_name)}"></label>
      <div class="row"><label class="f"><span>Username</span><input name="username" required value="${esc(m?.username)}"></label>
      <label class="f" style="flex:0 0 90px"><span>Ring color</span><input type="color" name="color" value="${esc(m?.color || PALETTE[list.length % PALETTE.length])}"></label></div>
      <label class="f"><span>Role</span><select name="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${m?.role === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label class="f"><span>${m ? "New password (leave empty to keep)" : "Password (empty = bakers13)"}</span><input name="password" type="text"></label>
      <div class="actions"><button class="btn btn-red">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
    (c, close) => { c.querySelector("#mf").onsubmit = async (e) => {
      e.preventDefault();
      const b = formData(e.target);
      if (!b.password) delete b.password;
      const r = await guard(() => api(m ? `/members/${m.id}` : "/members", { method: m ? "PUT" : "POST", body: b }));
      close(); load();
      if (!m) openModal(`<h2>Member added</h2><p>Send them: username <b class="yellow">${esc(b.username.toLowerCase())}</b>, password <b class="yellow">${esc(r.password)}</b>. They can change it after logging in.</p><button class="btn btn-red" data-close>OK</button>`);
    }; });
  }
  $("#addM")?.addEventListener("click", () => form());
  await load();
}
