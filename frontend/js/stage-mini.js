// Small read-only stage preview (used in chat and scene thumbnails).
import { PALETTE, esc } from "./core.js";

export function miniStage(points, { colors, labels, w = 160, h = 100 } = {}) {
  const sx = (x) => (x / 100) * w, sy = (y) => (y / 100) * h;
  const dots = points.map(([x, y], i) => {
    const c = colors?.[i] || PALETTE[i % PALETTE.length];
    return `<circle cx="${sx(x)}" cy="${sy(y)}" r="${w / 34}" fill="${c}" stroke="#000" stroke-width=".6"/>` +
      (labels ? `<text x="${sx(x)}" y="${sy(y) + 1.6}" font-size="${w / 48}" text-anchor="middle" fill="#000">${esc(labels[i] || "")}</text>` : "");
  }).join("");
  return `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${w}" height="${h}" fill="#141210"/>
    <line x1="${w / 2}" y1="0" x2="${w / 2}" y2="${h}" stroke="#2b2622" stroke-width=".5" stroke-dasharray="2 2"/>
    <line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" stroke="#2b2622" stroke-width=".5" stroke-dasharray="2 2"/>
    <rect x="0" y="${h - 3}" width="${w}" height="3" fill="#e10600"/>${dots}</svg>`;
}
