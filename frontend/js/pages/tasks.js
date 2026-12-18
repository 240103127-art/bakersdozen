// Tasks: the coordinator finds TikTok choreographies and gives them out (solo / group / everyone) with deadlines.
import { confirmBox, api, state, esc, guard, openModal, avatar, canGiveTasks, parseLocal, fmtDay, toast, confetti, $, $$ } from "../core.js";

export function dueBadge(deadline) {
  if (!deadline) return `<span class="due">no deadline</span>`;
  const d = parseLocal(deadline);
  const end = deadline.includes("T") ? d : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59);
  const days = (end - Date.now()) / 86400000;
  const cls = days < 0 ? "late" : days <= 3 ? "soon" : "";
  const label = days < 0 ? `overdue · ${fmtDay(deadline)}` : days < 1 ? "due today" : `due ${fmtDay(deadline)}`;
  return `<span class="due ${cls}">${label}</span>`;
}

const kind = (t) => (t.for_all ? `<span class="tag b">Everyone</span>` : t.assignees.length === 1 ? `<span class="tag l">Solo</span>` : `<span class="tag y">Group · ${t.assignees.length}</span>`);

export default async function tasks(view, { refreshTasks }) {
  const giver = canGiveTasks();
  let members = [], list = [], filter = giver ? "all" : "todo";

  view.innerHTML = `
  <div class="page-head">
    <div><div class="kicker">tiktok choreos</div><h1 class="page-title">Learn <span class="red">this</span></h1>
    <p class="sub">${giver ? "Find dances on TikTok and give them out: to one person, a group, or everyone, with a deadline." : "Dances the coordinator gave you to learn. Press Done when you've got it."}</p></div>
    ${giver ? `<button class="btn btn-red" id="newTask">+ New task</button>` : ""}
  </div>
  <div class="seg" id="seg">${(giver ? [["all", "All tasks"], ["open", "Not finished"], ["mine", "Mine"]] : [["todo", "To do"], ["done", "Done"]])
    .map(([k, v]) => `<button data-k="${k}" class="${k === filter ? "on" : ""}">${v}</button>`).join("")}</div>
  <div id="tList"></div>`;

  async function load() {
    list = await api("/tasks");
    render();
    refreshTasks?.();
  }

  function render() {
    const me = state.user.id;
    const mine = (t) => t.assignees.find((a) => a.user_id === me);
    let shown = list;
    if (filter === "open") shown = list.filter((t) => t.assignees.some((a) => !a.done));
    if (filter === "mine") shown = list.filter(mine);
    if (filter === "todo") shown = list.filter((t) => !mine(t)?.done);
    if (filter === "done") shown = list.filter((t) => mine(t)?.done);
    $("#tList").innerHTML = shown.length ? `<div class="task-grid">${shown.map((t) => {
      const my = mine(t), doneN = t.assignees.filter((a) => a.done).length, m = t.tiktok_meta || {};
      return `<div class="task ${my?.done && !giver ? "done" : ""}" data-id="${t.id}">
        <div class="task-media">
          <div class="tt-thumb ${m.thumbnail ? "" : "none"}" data-play="${t.id}" style="${m.thumbnail ? `background-image:url('${esc(m.thumbnail)}')` : ""}"></div>
          <div style="min-width:0">
            <div class="actions" style="margin-bottom:6px">${kind(t)}${dueBadge(t.deadline)}</div>
            <h4>${esc(t.title)}</h4>
            ${m.author ? `<div class="by">@${esc(m.author)} on TikTok</div>` : ""}
            ${t.notes ? `<p class="notes">${esc(t.notes)}</p>` : ""}
            ${t.tiktok_url ? `<a class="small yellow" href="${esc(t.tiktok_url)}" target="_blank" rel="noopener">Open in TikTok ↗</a>` : ""}
          </div>
        </div>
        <div class="task-foot">
          <div class="person"><div class="ava-stack">${t.assignees.slice(0, 7).map((a) => avatar(a, "sm" + (a.done ? " done" : ""))).join("")}</div>
            <span class="small muted">${doneN}/${t.assignees.length} done</span></div>
          <div class="actions">
            ${my ? `<button class="btn btn-sm ${my.done ? "" : "btn-red"}" data-done="${t.id}">${my.done ? "Undo" : "Done ✓"}</button>` : ""}
            ${giver ? `<button class="icon-btn" data-edit="${t.id}" title="Edit">✎</button><button class="icon-btn" data-del="${t.id}" title="Delete">✕</button>` : ""}
          </div>
        </div>
      </div>`;
    }).join("")}</div>` : `<div class="empty">${filter === "done" ? "Nothing finished yet." : giver ? "No tasks yet. Find a TikTok and hit “New task”." : "No tasks right now 🎉"}</div>`;

    $$("[data-play]").forEach((el) => (el.onclick = () => play(list.find((x) => x.id === +el.dataset.play))));
    $$("[data-done]").forEach((b) => (b.onclick = async () => {
      const t = list.find((x) => x.id === +b.dataset.done);
      const now = !t.assignees.find((a) => a.user_id === state.user.id).done;
      await guard(() => api(`/tasks/${t.id}/done`, { method: "POST", body: { done: now } }), now ? "Nice, marked as done 🔥" : "Moved back to to-do");
      if (now) confetti(b, 34);
      load();
    }));
    $$("[data-edit]").forEach((b) => (b.onclick = () => form(list.find((x) => x.id === +b.dataset.edit))));
    $$("[data-del]").forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox("Delete this task for everyone?"))) return;
      await guard(() => api(`/tasks/${b.dataset.del}`, { method: "DELETE" }), "Task deleted"); load();
    }));
  }

  function play(t) {
    const m = t.tiktok_meta || {};
    if (!m.embed) { if (t.tiktok_url) window.open(t.tiktok_url, "_blank"); return; }
    openModal(`<h2 style="margin-bottom:10px">${esc(t.title)}</h2>
      <iframe class="tt-player" src="${esc(m.embed)}?autoplay=1&loop=1&rel=0" allow="autoplay; fullscreen; encrypted-media" allowfullscreen style="border-radius:12px;max-width:340px;margin:0 auto"></iframe>
      <div class="actions" style="margin-top:12px;justify-content:center"><a class="btn btn-sm" href="${esc(t.tiktok_url)}" target="_blank" rel="noopener">Open in TikTok ↗</a><button class="btn btn-sm btn-ghost" data-close>Close</button></div>`);
  }

  function form(t = null) {
    let meta = t?.tiktok_meta || {};
    const sel = new Set(t?.assignees.map((a) => a.user_id) || []);
    let mode = t ? (t.for_all ? "all" : "pick") : "pick";
    openModal(`<h2>${t ? "Edit task" : "New task"}</h2>
      <form id="tf">
        <label class="f"><span>Find a dance on TikTok</span>
          <div class="row" style="gap:8px"><input id="ttSearch" placeholder="e.g. hip hop choreography, krump, k-pop dance challenge"><button type="button" class="btn" id="ttGo" style="flex:0 0 auto">Search ↗</button></div></label>
        <label class="f"><span>TikTok link</span><input name="tiktok_url" id="ttUrl" placeholder="https://www.tiktok.com/@user/video/…" value="${esc(t?.tiktok_url)}"></label>
        <div id="ttPrev"></div>
        <label class="f"><span>Task title *</span><input name="title" id="tTitle" required value="${esc(t?.title)}" placeholder="Learn the chorus of …"></label>
        <label class="f"><span>Notes</span><textarea name="notes" rows="3" placeholder="Learn until 0:35, we'll use it for the Nauryz intro">${esc(t?.notes)}</textarea></label>
        <label class="f"><span>Deadline</span><input type="date" name="deadline" value="${esc(t?.deadline?.slice(0, 10))}"></label>
        <label class="f"><span>Who learns it</span></label>
        <div class="seg" id="who"><button type="button" data-m="pick" class="${mode === "pick" ? "on" : ""}">Choose people</button><button type="button" data-m="all" class="${mode === "all" ? "on" : ""}">Everyone</button></div>
        <div class="pick-list" id="pick" style="margin-bottom:6px;${mode === "all" ? "display:none" : ""}">${members.map((m) => `<label><input type="checkbox" value="${m.id}" ${sel.has(m.id) ? "checked" : ""}><span class="chip">${avatar(m, "sm")}${esc(m.full_name)}</span></label>`).join("")}</div>
        <div class="small muted" id="whoHint" style="margin-bottom:16px"></div>
        <div class="actions"><button class="btn btn-red">${t ? "Save" : "Give task"}</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div>
      </form>`, (c, close) => {
      const prev = c.querySelector("#ttPrev"), url = c.querySelector("#ttUrl"), title = c.querySelector("#tTitle");
      const showPrev = () => {
        prev.innerHTML = meta.video_id || meta.title ? `<div class="tt-preview">${meta.thumbnail ? `<img src="${esc(meta.thumbnail)}" alt="">` : `<div></div>`}
          <div><b style="font-weight:500">${esc(meta.title || "TikTok video")}</b><div class="small muted">${meta.author ? "@" + esc(meta.author) : ""}</div>
          <div class="small" style="color:var(--sage)">✓ Linked to TikTok</div></div></div>` : "";
      };
      showPrev();
      const hint = () => {
        const n = c.querySelectorAll("#pick input:checked").length;
        c.querySelector("#whoHint").textContent = mode === "all" ? "Everyone in the club gets this task." : n === 0 ? "Pick one person for a solo, or several for a group." : n === 1 ? "Solo task." : `Group task for ${n} people — they learn it together.`;
      };
      hint();
      c.querySelector("#pick").onchange = hint;
      c.querySelector("#who").onclick = (e) => {
        const b = e.target.closest("button"); if (!b) return;
        mode = b.dataset.m;
        c.querySelectorAll("#who button").forEach((x) => x.classList.toggle("on", x === b));
        c.querySelector("#pick").style.display = mode === "all" ? "none" : "";
        hint();
      };
      c.querySelector("#ttGo").onclick = () => {
        const q = c.querySelector("#ttSearch").value.trim() || "dance choreography";
        window.open(`https://www.tiktok.com/search?q=${encodeURIComponent(q)}`, "_blank", "noopener");
      };
      let last = "";
      const lookup = async () => {
        const v = url.value.trim();
        if (!v || v === last) return;
        last = v;
        prev.innerHTML = `<div class="note" style="margin:-4px 0 12px">Checking TikTok…</div>`;
        try {
          meta = await api(`/tiktok?url=${encodeURIComponent(v)}`);
          if (meta.url) url.value = meta.url;
          if (!title.value && meta.title) title.value = meta.title.slice(0, 90);
          showPrev();
        } catch (e) { meta = {}; prev.innerHTML = `<div class="note" style="margin:-4px 0 12px;color:#ff9a9d">${esc(e.message)}</div>`; }
      };
      url.addEventListener("change", lookup);
      url.addEventListener("paste", () => setTimeout(lookup, 50));
      c.querySelector("#tf").onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const body = {
          title: f.get("title"), tiktok_url: f.get("tiktok_url") || null, tiktok_meta: f.get("tiktok_url") ? meta : {},
          notes: f.get("notes") || null, deadline: f.get("deadline") || null, for_all: mode === "all",
          assignees: [...c.querySelectorAll("#pick input:checked")].map((i) => +i.value),
        };
        if (!body.for_all && !body.assignees.length) return toast("Choose who learns it (or Everyone)", true);
        await guard(() => api(t ? `/tasks/${t.id}` : "/tasks", { method: t ? "PUT" : "POST", body }), t ? "Saved" : "Task sent to the crew 🚀");
        close(); load();
      };
    });
  }

  $("#seg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; filter = b.dataset.k; $$("#seg button").forEach((x) => x.classList.toggle("on", x === b)); render(); };
  $("#newTask")?.addEventListener("click", () => form());
  if (giver) members = await api("/members");
  await load();
}
