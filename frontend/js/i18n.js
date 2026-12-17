// Interface languages: English (the source text), Russian, Kazakh.
// The pages are written in English. This module swaps every piece of interface text for its translation
// from i18n-dict.js, right after the page puts it on the screen (and again for anything added later:
// pop-ups, toasts, lists). Text typed by people (names, notes, captions) is never in the dictionary,
// so it stays exactly as written. The chosen language is remembered in this browser.
import { RU, KK } from "./i18n-dict.js";

export const LANGS = [["en", "EN"], ["ru", "RU"], ["kk", "ҚАЗ"]];
const saved = localStorage.getItem("bd_lang");
export const LANG = LANGS.some(([c]) => c === saved) ? saved : "en";
export const LANG_NAME = { en: "English", ru: "Russian", kk: "Kazakh" }[LANG];

const DICT = LANG === "ru" ? RU : LANG === "kk" ? KK : {};
const norm = (s) => s.replace(/\s+/g, " ").trim();

// "{}" in a key matches any text (and "{}" in the value puts it back); "{1}", "{2}" pick a numbered match
const exact = new Map();
const patterns = [];
for (const [k, v] of Object.entries(DICT)) {
  if (k.includes("{}")) {
    const src = norm(k).split("{}").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)");
    patterns.push([new RegExp(`^${src}$`), v]);
  } else exact.set(norm(k), v);
}

function lookup(core, depth = 0) {
  if (exact.has(core)) return exact.get(core);
  for (const [re, v] of patterns) {
    const m = core.match(re);
    if (!m) continue;
    let i = 0;
    return v.replace(/\{(\d*)\}/g, (_, n) => {
      const cap = m[n ? +n : ++i] ?? "";
      return depth < 2 ? (lookup(norm(cap), depth + 1) ?? cap) : cap;
    });
  }
  return null;
}

export function t(s) {
  if (LANG === "en" || typeof s !== "string") return s;
  const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const core = norm(m[2]);
  if (!core) return s;
  const out = lookup(core);
  return out == null ? s : m[1] + out + m[3];
}

// Months and weekdays (short) for the date helpers in core.js
export const MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  ru: ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"],
  kk: ["қаң", "ақп", "нау", "сәу", "мам", "мау", "шіл", "там", "қыр", "қаз", "қар", "жел"],
}[LANG];
export const DAYS = {
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  ru: ["вс", "пн", "вт", "ср", "чт", "пт", "сб"],
  kk: ["жс", "дс", "сс", "ср", "бс", "жм", "сб"],
}[LANG];

// ---- the page swap ----
const ATTRS = ["placeholder", "title", "aria-label", "alt"];
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE"]);
const missing = new Set(); // untranslated phrases seen on screen (for developers: window.__i18nMissing)
window.__i18nMissing = missing;

// big two-tone page titles: "[r]red part[/r]" and "[o]outlined part[/o]" in the dictionary value
function titleHTML(v) {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/\[r\]/g, '<span class="red">').replace(/\[o\]/g, '<span class="outline">').replace(/\[\/[ro]\]/g, "</span>");
}
function doTitle(el) {
  if (el.dataset.i18n) return;
  const out = lookup("@" + norm(el.textContent));
  el.dataset.i18n = "1";
  if (out != null) el.innerHTML = titleHTML(out);
}

function doNode(node) {
  if (node.nodeType === 3) {
    const p = node.parentElement;
    if (!p || SKIP.has(p.tagName) || p.closest("[data-notr]")) return;
    const out = t(node.nodeValue);
    if (out !== node.nodeValue) node.nodeValue = out;
    else if (/[A-Za-z]{3}/.test(node.nodeValue) && LANG !== "en") missing.add(norm(node.nodeValue));
    return;
  }
  if (node.nodeType !== 1 || SKIP.has(node.tagName) || node.closest("[data-notr]")) return;
  if (node.matches(".page-title")) doTitle(node);
  else node.querySelectorAll?.(".page-title").forEach(doTitle);
  doAttrs(node);
  node.querySelectorAll?.("[placeholder],[title],[aria-label],[alt]").forEach(doAttrs);
  const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) doNode(n);
}
function doAttrs(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute?.(a);
    if (v) { const o = t(v); if (o !== v) el.setAttribute(a, o); }
  }
}

function start() {
  document.documentElement.lang = LANG;
  if (LANG === "en") return;
  document.title = t(document.title);
  doNode(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") doNode(m.target);
      else if (m.type === "attributes") doAttrs(m.target);
      else m.addedNodes.forEach(doNode);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  // the browser's own pop-up boxes (confirm / prompt) go through the same dictionary
  const c = window.confirm.bind(window), p = window.prompt.bind(window);
  window.confirm = (m) => c(t(m));
  window.prompt = (m, d) => p(t(m), d);
}

export function setLang(code) {
  localStorage.setItem("bd_lang", code);
  location.reload();
}
start();
