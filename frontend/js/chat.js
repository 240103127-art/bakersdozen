// The two AI girls: cursor-reactive mascots + chatbot panel backed by the LangGraph agent.
import { api, state, esc, $ } from "./core.js";
import { miniStage } from "./stage-mini.js";

const IMG = (n) => `/assets/${n}.png`;
const CHIPS = [
  "Is the dance hall ours this week?",
  "What arrangement can we do for 13 people?",
  "Formation ideas for 10 people",
  "When is our next performance?",
  "What are my tasks?",
  "Find phonk tracks for a savage intro",
  "Who has the best attendance?",
  "Why are we called Baker's Dozen?",
];
const BUBBLES = ["Psst… ask us anything 👀", "Hall's free? We know.", "Need a formation? 💃", "Got your TikTok tasks?", "13 > 12. Always."];

let history = [];
try { history = JSON.parse(sessionStorage.getItem("bd_chat") || "[]"); } catch { history = []; }
const save = () => sessionStorage.setItem("bd_chat", JSON.stringify(history.slice(-30)));

export function initGirls() {
  const girls = $("#girls"), L = $("#girlL"), R = $("#girlR"), bubble = $("#girlsBubble");
  ["girl-l-wink", "girl-r-wink", "girls-think", "girls-point", "girls-wink"].forEach((n) => (new Image().src = IMG(n)));
  let near = false, raf = 0, mx = -9999, my = -9999, bubbleIdx = 0;
  girls.classList.add("idle");

  const tick = () => {
    raf = 0;
    const r = girls.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height * 0.45;
    const dx = mx - cx, dy = my - cy, dist = Math.hypot(dx, dy);
    const k = Math.max(0, 1 - dist / 650); // influence 0..1
    const lean = Math.max(-1, Math.min(1, dx / 300)) * k;
    const up = Math.max(-1, Math.min(1, dy / 300)) * k;
    if (k > 0.02) {
      girls.classList.remove("idle");
      L.style.transform = `translateX(${lean * 8}px) translateY(${Math.min(0, up) * 6}px) rotate(${lean * 9}deg) scale(${1 + k * 0.05})`;
      R.style.transform = `translateX(${lean * 6}px) translateY(${Math.min(0, up) * 6}px) rotate(${lean * 7}deg) scale(${1 + k * 0.05})`;
    } else {
      girls.classList.add("idle");
      L.style.transform = R.style.transform = "";
    }
    const isNear = dist < 230;
    if (isNear !== near) {
      near = isNear;
      L.src = IMG(near ? "girl-l-wink" : "girl-l-wave");
      R.src = IMG(near ? "girl-r-wink" : "girl-r-wave");
      if (near) { bubble.textContent = "Hiii 😚 click to chat"; bubble.classList.remove("hide"); }
    }
  };
  document.addEventListener("mousemove", (e) => { mx = e.clientX; my = e.clientY; if (!raf) raf = requestAnimationFrame(tick); });
  document.addEventListener("mouseleave", () => { mx = my = -9999; if (!raf) raf = requestAnimationFrame(tick); });

  setInterval(() => {
    if (near || document.body.classList.contains("chat-open")) return;
    bubble.classList.add("hide");
    setTimeout(() => { bubbleIdx = (bubbleIdx + 1) % BUBBLES.length; bubble.textContent = BUBBLES[bubbleIdx]; bubble.classList.remove("hide"); }, 400);
  }, 7000);

  girls.addEventListener("click", () => {
    girls.classList.remove("hop"); void girls.offsetWidth; girls.classList.add("hop");
    setTimeout(openChat, 380);
  });

  $("#chatClose").onclick = closeChat;
  $("#chatClear").onclick = () => { history = []; save(); renderAll(); };
  $("#chatForm").onsubmit = (e) => { e.preventDefault(); const t = $("#chatText").value.trim(); if (t) send(t); };
  $("#chatChips").innerHTML = CHIPS.map((c) => `<button type="button">${esc(c)}</button>`).join("");
  $("#chatChips").onclick = (e) => { if (e.target.tagName === "BUTTON") send(e.target.textContent); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeChat(); });
  renderAll();
}

function openChat() {
  renderAll();
  document.body.classList.add("chat-open");
  $("#chat").setAttribute("aria-hidden", "false");
  setTimeout(() => $("#chatText").focus(), 200);
  scrollDown();
}
function closeChat() {
  document.body.classList.remove("chat-open");
  $("#chat").setAttribute("aria-hidden", "true");
}
export function askGirls(text) { openChat(); send(text); }

function md(s) {
  let h = esc(s);
  h = h.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|\n)#{1,4} (.+)/g, "$1<strong>$2</strong>");
  h = h.replace(/(^|\n)[*-] /g, "$1• ");
  return h;
}

function bubbleHTML(m) {
  if (m.role === "user") return `<div class="msg user">${esc(m.content)}</div>`;
  let out = `<div class="msg bot">${md(m.content)}`;
  if (m.trace?.length) {
    const used = [...new Set(m.trace.filter((t) => t.type === "call").map((t) => t.tool))];
    out += `<details class="trace"><summary>🛠 ${used.length ? "used: " + used.join(", ") : "trace"}${m.trace.some((t) => t.type === "self_check") ? " · self-checked ↺" : ""}</summary><pre>${esc(
      m.trace.map((t) => (t.type === "call" ? `→ ${t.tool}(${JSON.stringify(t.args)})` : t.type === "result" ? `← ${t.tool}: ${t.content.slice(0, 400)}` : `↺ ${t.content}`)).join("\n\n")
    )}</pre></details>`;
  }
  out += "</div>";
  for (const a of m.attachments || []) out += attachmentHTML(a);
  return out;
}

function attachmentHTML(a) {
  if (a.type === "formation" && a.points?.length) {
    const key = "f" + Math.random().toString(36).slice(2, 8);
    window.__bdAttach = window.__bdAttach || {};
    window.__bdAttach[key] = a;
    return `<div class="att"><div class="small muted">${esc(a.shape.replace("_", " "))} · ${a.n} dancers · audience at the bottom</div>${miniStage(a.points)}
      <button class="btn btn-sm btn-y" data-open-formation="${key}">Open in Formations</button></div>`;
  }
  if (a.type === "music") {
    if (!a.configured) return `<div class="att small">Spotify isn't connected yet. <a href="${esc(a.search_url)}" target="_blank" rel="noopener" class="yellow">Search “${esc(a.genre)}” on Spotify ↗</a></div>`;
    return `<div class="att">${a.tracks.slice(0, 3).map((t) => `<iframe src="${esc(t.embed)}" loading="lazy" style="width:100%;height:80px;border:0;border-radius:10px;margin-bottom:6px" allow="encrypted-media"></iframe>`).join("")}</div>`;
  }
  return "";
}

function renderAll() {
  const body = $("#chatBody");
  const hello = `<div class="msg bot">Hey ${esc(state.user?.full_name?.split(" ")[0] || "you")} 👋 We're the Dozen girls.\nAsk us if the hall is ours this week, when the next performance is, or for an arrangement for 10 or 13 people.</div>`;
  body.innerHTML = hello + history.map(bubbleHTML).join("");
  body.onclick = (e) => {
    const k = e.target.dataset?.openFormation;
    if (k && window.__bdAttach?.[k]) {
      sessionStorage.setItem("bd_import_formation", JSON.stringify(window.__bdAttach[k]));
      closeChat();
      if (location.hash === "#/formations") window.dispatchEvent(new Event("bd-import-formation"));
      else location.hash = "#/formations";
    }
  };
  scrollDown();
}
const scrollDown = () => requestAnimationFrame(() => { const b = $("#chatBody"); b.scrollTop = b.scrollHeight; });

let busy = false;
async function send(text) {
  if (busy) return;
  $("#chatText").value = "";
  if (!state.user) {
    history.push({ role: "user", content: text }, { role: "assistant", content: "Log in first so we know you're one of us 😉" });
    save(); renderAll(); return;
  }
  busy = true;
  history.push({ role: "user", content: text });
  renderAll();
  const body = $("#chatBody");
  body.insertAdjacentHTML("beforeend", `<div class="msg bot typing" id="typing">thinking <i></i><i></i><i></i></div>`);
  scrollDown();
  const headImg = $(".chat-head img");
  headImg.src = IMG("girls-think");
  $("#girls").classList.add("thinking");
  try {
    const res = await api("/chat", { method: "POST", body: { messages: history.map(({ role, content }) => ({ role, content })) } });
    history.push({ role: "assistant", content: res.answer, trace: res.trace, attachments: res.attachments });
  } catch (e) {
    history.push({ role: "assistant", content: "Oops, we lost connection: " + e.message });
  } finally {
    busy = false;
    headImg.src = IMG("girls-wink");
    $("#girls").classList.remove("thinking");
    save(); renderAll();
  }
}
