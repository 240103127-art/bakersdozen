import { api, setToken, $, toast } from "../core.js";

export default async function login(view, { refreshUser }) {
  view.innerHTML = `
  <div class="login-wrap">
    <div class="hero-logo"><img src="/assets/logo.png" alt="Baker's Dozen"></div>
    <div class="login-card">
      <div class="kicker">members only</div>
      <h1 class="page-title">Step <span class="red">in.</span></h1>
      <p class="sub">Rehearsals, gigs, tasks, formations and our photos, all in one place.</p>
      <form id="lf" class="card slash" style="margin-top:22px">
        <label class="f"><span>Username</span><input name="username" autocomplete="username" required></label>
        <label class="f"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn btn-red" style="width:100%;justify-content:center">Enter the dozen</button>
        <p class="small muted" style="margin:12px 0 0">No account? Ask the Head, Vice Head or Coordinator to add you.</p>
      </form>
    </div>
  </div>`;
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const { token } = await api("/login", { method: "POST", body: { username: f.get("username"), password: f.get("password") } });
      setToken(token);
      await refreshUser();
      toast("Welcome back 🔥");
      location.hash = "#/";
      window.dispatchEvent(new Event("bd-logged-in"));
    } catch (err) { toast(err.message, true); }
  };
}
