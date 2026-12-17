// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * art-motion.js: rigs every page-art picture into its parts, and moves the working part of the few subjects
 * whose script brings no motion of its own (home, professional, research, studio, link-expired).
 * Approved by Mark 2026-11-22: "Parts + signal" (each subject's working part moves, with a teal pulse), at
 * Subtle strength (k = 0.6).
 *
 * API: ArtMotion.rig(svg, name) rigs a picture's parts; ArtMotion.pose(rig, phase, loop) puts it at a point of
 * its loop. The page art (art-page.js) drives every picture.
 * Loops (Mark, 2026-11-23): every motion is a loop that starts and ends on the approved still.
 * PICK sets the loop each subject uses. Only transforms and paths change per frame. prefers-reduced-motion = stills.
 */

import { palette } from "@markurtz/tokens";

/** The art's colors, from the brand tokens. */
const ART = {
  glow: palette["art-glow"],
  glowSoft: palette["art-glow-soft"],
  glowBright: palette["art-glow-bright"],
  ink: palette["slate-100"],
  page: palette["navy-950"],
};
(() => {
"use strict";
const SVGNS = "http://www.w3.org/2000/svg";
const MODE = "combo", K = 0.6;
/* ---------------- matrices ---------------- */
const I = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const T = (x, y) => [1, 0, 0, 1, x, y];
const Rot = (deg, c) => { const r = (deg * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r); return mul(T(c[0], c[1]), mul([co, si, -si, co, 0, 0], T(-c[0], -c[1]))); };
const Sc = (sx, sy, c) => mul(T(c[0], c[1]), mul([sx, 0, 0, sy, 0, 0], T(-c[0], -c[1])));
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const isI = (m) => Math.abs(m[0] - 1) + Math.abs(m[1]) + Math.abs(m[2]) + Math.abs(m[3] - 1) + Math.abs(m[4]) + Math.abs(m[5]) < 1e-4;
const mstr = (m) => `matrix(${m.map((v) => +v.toFixed(4)).join(" ")})`;
const f2 = (v) => Math.round(v * 100) / 100;
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const hex = (h) => { h = h.replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(" ")})`;
const GLOW = hex(ART.glow);

/* ---------------- loading and rigging ---------------- */

const NUM = /(-?\d*\.?\d+)/g;
function samplePath(p) {
  const L = p.getTotalLength(), n = Math.max(16, Math.min(420, Math.round(L / 3)));
  const out = []; for (let i = 0; i <= n; i++) { const q = p.getPointAtLength((L * i) / n); out.push([q.x, q.y]); }
  return out;
}

function rig(svg, artName) {
  const kids = [...svg.children];
  const rings = [], edges = []; let outline = null, subDots = null;
  for (const el of kids) {
    if (el.tagName === "path" && el.getAttribute("stroke")) edges.push({ el, d0: el.getAttribute("d"), so: +el.getAttribute("stroke-opacity") || 0.1, stroke: el.getAttribute("stroke") });
    else if (el.tagName === "g" && el.getAttribute("stroke")) outline = el;
    else if (el.tagName === "g" && el.querySelector("circle")) { if (outline) subDots = el; else rings.push({ el, fill: el.getAttribute("fill") }); }
  }
  // the monogram has no joint dots (Mark, 2026-11-23); give it an empty dot group so it rigs like the others
  if (outline && !subDots) { subDots = document.createElementNS(SVGNS, "g"); subDots.setAttribute("fill", outline.getAttribute("stroke") || "currentColor"); svg.appendChild(subDots); }
  const R = rings.length;
  const nodes = [], byKey = new Map();
  const add = (x, y, g, el) => { const n = { x, y, g, el, px: x, py: y }; nodes.push(n); byKey.set(`${f2(x)},${f2(y)}`, n); return n; };
  rings.forEach((r, i) => { for (const c of r.el.children) add(+c.getAttribute("cx"), +c.getAttribute("cy"), i, c); });

  // subject parts: one per distinct outline path, holding its own dots. Since the J1 marker style (2026-11-23)
  // each part is drawn as several offset copies of one path (copy-major: copy i of part k is child i*N+k).
  const all = outline ? [...outline.children] : [];
  const ds = [];
  for (const el of all) { const d = el.getAttribute("d"); if (ds.includes(d)) break; ds.push(d); }
  const N = ds.length || 1;
  const copiesOf = (k) => all.filter((_, i) => i % N === k);
  const paths = all.slice(0, N);
  const parts = paths.map((p, j) => {
    const s = samplePath(p);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of s) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const copies = copiesOf(j);
    return {
      j, path: p, copies, samples: s, bb: [x0, y0, x1, y1], c: [(x0 + x1) / 2, (y0 + y1) / 2], dots: [], d0: p.getAttribute("d"),
      setD: (d) => copies.forEach((c) => c.setAttribute("d", d)),
      setDash: (v) => copies.forEach((c) => (c.style.strokeDasharray = v)),
    };
  });
  let sx0 = 1e9, sy0 = 1e9, sx1 = -1e9, sy1 = -1e9;
  parts.forEach(({ bb }) => { sx0 = Math.min(sx0, bb[0]); sy0 = Math.min(sy0, bb[1]); sx1 = Math.max(sx1, bb[2]); sy1 = Math.max(sy1, bb[3]); });
  const C = [(sx0 + sx1) / 2, (sy0 + sy1) / 2], S = Math.max(sx1 - sx0, sy1 - sy0) || 300;
  if (subDots) {
    for (const c of [...subDots.children]) {
      const x = +c.getAttribute("cx"), y = +c.getAttribute("cy");
      let best = 0, bd = 1e9, bt = 0;
      parts.forEach((p, j) => p.samples.forEach(([sx, sy], k) => { const d = (sx - x) ** 2 + (sy - y) ** 2; if (d < bd) { bd = d; best = j; bt = k / (p.samples.length - 1); } }));
      const n = add(x, y, R + best, c); n.t = bt; parts[best].dots.push(n);
    }
    // rebuild the subject as one wrapper per part: outline path + its dots
    const oAttrs = [...outline.attributes], dFill = subDots.getAttribute("fill");
    parts.forEach((p) => {
      const w = document.createElementNS(SVGNS, "g"), o = document.createElementNS(SVGNS, "g"), d = document.createElementNS(SVGNS, "g");
      oAttrs.forEach((a) => o.setAttribute(a.name, a.value)); d.setAttribute("fill", dFill);
      p.copies.forEach((c) => o.appendChild(c)); p.dots.forEach((n) => d.appendChild(n.el));
      w.append(o, d); svg.appendChild(w); p.wrap = w; p.og = o; p.dg = d;
    });
    outline.remove(); subDots.remove();
  }
  // links: endpoints resolve to nodes, so they follow whatever moves
  const nearest = (x, y) => { let b = null, bd = 4; for (const n of nodes) { const d = (n.x - x) ** 2 + (n.y - y) ** 2; if (d < bd) { bd = d; b = n; } } return b; };
  const onOutline = (x, y) => {
    let bj = -1, bk = 0, bd = 64;
    parts.forEach((p, j) => p.samples.forEach(([sx, sy], k) => { const d = (sx - x) ** 2 + (sy - y) ** 2; if (d < bd) { bd = d; bj = j; bk = k; } }));
    if (bj < 0) return null;
    const n = add(x, y, R + bj, null); n.t = bk / (parts[bj].samples.length - 1); return n;
  };
  edges.forEach((e, ei) => {
    const v = (e.d0 || "").match(NUM)?.map(Number) || [], segs = [];
    for (let i = 0; i + 3 < v.length; i += 4) {
      const ends = [[v[i], v[i + 1]], [v[i + 2], v[i + 3]]].map(([x, y]) => byKey.get(`${f2(x)},${f2(y)}`) || nearest(x, y) || onOutline(x, y) || add(x, y, Math.min(R - 1, ei), null));
      segs.push(ends);
    }
    e.segs = segs;
  });
  const kind = artName.split("/")[1].replace(/-\d$/, "");
  const d0 = parts[0] && parts[0].dots, gap = d0 && d0.length > 1 ? Math.min(...d0.slice(1).map((n) => Math.hypot(n.x - d0[0].x, n.y - d0[0].y))) : 12;
  const dotR = +(svg.querySelector("g[fill] circle:last-child")?.getAttribute("r") || 2);
  const copyT = parts[0] ? parts[0].copies.map((c) => c.getAttribute("transform") || "") : [""];
  const out = { svg, rings, edges, nodes, parts, R, C, S, kind, copyT, lastSig: "", oAttrs: outline ? [...outline.attributes] : [], dFill: subDots ? subDots.getAttribute("fill") : "currentColor", gap, dotR: parts[0] && parts[0].dots[0] ? +parts[0].dots[0].el.getAttribute("r") : dotR, extras: [], t0: performance.now() };
  if (kind === "home") addTip(out);
  // a part's extras (flash, rays) are added when first shown, here: above the picture, below what the page art adds
  out.end = svg.appendChild(document.createComment(""));
  return out;
}

/* ---------------- loops ----------------
 * Since 2026-11-23 every motion is a loop: phase p runs 0 to 1 and the picture is the approved still at both ends,
 * so it can repeat without a jump. Page-top art (headers, edge pages) plays once on load; every other picture
 * advances its loop as the page scrolls (scrolling back plays it backward). Each subject has candidates; PICK holds
 * the loop in use.
 *   shape: a signed amount s fed to the subject's motion.  cont: written for the loop; reads r.loop (p) and r.var.
 *   from:  on load the page top starts the loop here (so it can start, say, open or empty) and ends on the still.
 *   head:  a page-top-only candidate; it reads r.loop as 0..1 of the one play and may start from a different picture.
 */
const TAU = Math.PI * 2;
const SHAPE = {
  beat: (p) => (p < 0.4 ? Math.sin((Math.PI * p) / 0.4) ** 2 : 0),
};
const C_ = (id, name, note, shape, extra = {}) => ({ id, name, note, shape, ...extra });
const cont = (id, name, note, extra = {}) => ({ id, name, note, cont: true, ...extra });
const head = (id, name, note) => ({ id, name, note, cont: true, head: true });
const LOOPS = {
  home: [
    C_("B", "Quick rewrite", "On cards: a short rewrite, then the still holds. Your pick.", "beat", { locked: true }),
    head("S", "Quick sign", "Page top: starts empty and the marker tip signs it in at the quick-rewrite speed, ending where it rests in the icon."),
  ],
  professional: [
    cont("A", "Off to work", "Opens, shuts, then lifts and swings on its handle like it is being carried.", { from: 0.18 }),
    cont("B", "Quick shake", "Opens, shuts, then a quick shake as it is picked up.", { from: 0.18 }),
    cont("C", "Walk", "Opens, shuts, then bobs in step as if walking.", { from: 0.18 }),
  ],
  research: [
    cont("A", "Plot, then draw", "Clears, plots the points left to right, then draws the frontier.", { from: 0.13 }),
    cont("B", "Scatter, then sweep", "Points land in any order; the line sweeps through and lights the frontier points.", { from: 0.13 }),
    cont("C", "Rise", "Points rise from the axis to their values, then the frontier is drawn.", { from: 0.13 }),
  ],
  "link-expired": [cont("A", "Shake and fall", "It shakes as the last grains fall. Your pick.", { locked: true })],
  studio: [
    cont("A", "Focus and flash", "The lens focuses, the shutter presses and the flash fires."),
    cont("B", "Focus and shutter", "The lens focuses, the shutter presses and the shutter blinks in the lens."),
    cont("C", "Focus and ping", "The focus light glows, the shutter presses and a teal ring pings out."),
  ],
};
/** The loop in use per subject (Mark's picks). */
// All picked by Mark (rounds 1 and 2, 2026-11-23).
const PICK = { home: "B", professional: "A", research: "B", "link-expired": "A", studio: "B" };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const bump = (x) => Math.sin(Math.PI * clamp01(x)) ** 2; // 0 at both ends of [0,1], 1 in the middle
const seg = (p, a, b) => clamp01((p - a) / (b - a));
const ease = (t) => smooth(0, 1, t);
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
function extra(r, key, make) { if (!r[key]) { const g = make(); r.svg.insertBefore(g, r.end); r.extras.push(g); r[key] = g; } r[key].style.display = ""; return r[key]; }

/* ---------------- working parts per subject ---------------- */
// Subjects whose script brings a motion of its own (ART_MOT) never pose, so only these five have parts here.
// Each returns { [partIndex]: matrix } and may set warp, reveal, alpha (opacity per part) and ptint (teal per part).
// s is signed (-1..1), a = |s|, k = strength. r.cont: loop-native candidate, r.loop = p, r.var = id.
const PARTS = {
  home(r, s, a, k) {
    // The marker tip from the icon rides the head of the stroke and comes to rest at its end, as in the icon.
    let v = 1;
    if (r.var === "S") { const p = r.loop; v = ease(seg(p, 0.05, 0.42)); if (r.tipG) r.tipG.style.opacity = String(Math.min(1, p / 0.05)); }
    else { const h = 1.04 - Math.min(1, a * 1.25 * k); v = Math.max(0, Math.min(1, h)); if (r.tipG) r.tipG.style.opacity = ""; }
    if (v < 0.999) { r.reveal = { 0: Math.max(0.002, v) }; r.revealHide = r.var === "S" ? 1.2 : 0.85; }
    moveTip(r, v);
    return {};
  },
  professional(r, s, a, k) {
    // Loop from the closed still: quick open, the lid drops shut with a small bounce, then it is carried off.
    const P = r.parts; if (P.length < 4) return {};
    const p = r.loop, band = P[3].bb[1], hinge = [P[3].bb[0], band], OPEN = 26;
    let th = 0;
    if (p < 0.18) th = -OPEN * ease(p / 0.18);
    else if (p < 0.42) { const u = (p - 0.18) / 0.24; th = -OPEN * (1 - u * u); }
    else if (p < 0.5) th = -3 * Math.sin(Math.PI * seg(p, 0.42, 0.5));
    const v = seg(p, 0.5, 1), grip = [(P[2].bb[0] + P[2].bb[2]) / 2, P[2].bb[1]], S = r.S;
    let M = I;
    if (v > 0 && v < 1) {
      if (r.var === "B") M = mul(T(0, -S * 0.025 * bump(v)), Rot(5 * Math.sin(TAU * 6 * v) * bump(v), grip));
      else if (r.var === "C") M = mul(T(0, -Math.abs(Math.sin(4 * Math.PI * v)) * S * 0.035 * bump(v * 0.5 + 0.25)), Rot(4 * Math.sin(4 * Math.PI * v) * bump(v), grip));
      else M = mul(T(0, -S * 0.05 * bump(v)), Rot(11 * Math.sin(3 * Math.PI * v) * (1 - v), grip));
    }
    
    // (round 6) the lid lifts as its own rectangle: the band line is copied onto it, one stays with the case
    const L = Math.abs(th) > 0.01 ? Rot(th, hinge) : I;
    if (L !== I) {
      const lid = (x, y) => { if (y < band - 0.5) { const q = ap(L, x, y); return [q[0], q[1], 1]; } return [x, y, 0]; };
      r.warp = { 0: lid, 1: lid, 2: lid };
    }
    const lidLine = extra(r, "_lidLine", () => { const g = P[3].wrap.cloneNode(true); g.removeAttribute("transform"); return g; });
    lidLine.style.display = L !== I ? "" : "none"; lidLine.setAttribute("transform", L !== I ? mstr(mul(M, L)) : "");
    r.zone = { band, m: mul(M, L) };
    return { 0: M, 1: M, 2: M, 3: M };
  },
  research(r) {
    const P = r.parts; if (P.length < 15) return {};
    const p = r.loop, V = r.var || "A", out = {}, alpha = {}, axY = P[13].bb[3];
    const pts = [...Array(13).keys()];
    if (!r.order) {
      const byX = pts.toSorted((i, j) => P[i].c[0] - P[j].c[0]);
      const mixd = pts.toSorted((i, j) => ((i * 7919) % 13) - ((j * 7919) % 13));
      r.order = { A: byX, B: mixd, C: byX };
    }
    const order = r.order[V], clear = 1 - ease(seg(p, 0, 0.11));
    const line = ease(seg(p, 0.62, 0.86));
    // (Mark, 2026-11-23) the reset undraws in reverse: the frontier line rubs out, then the points leave, last in
    // first out, each shrinking (or sinking to the axis) the way it came in. The page top starts after this.
    const back = (n) => { const t0 = 0.045 + ((12 - n) / 13) * 0.07; return 1 - seg(p, t0, t0 + 0.022); };
    order.forEach((j, n) => {
      const t0 = 0.15 + (n / 13) * 0.42, u = seg(p, t0, t0 + 0.07), c = P[j].c;
      if (p < 0.13) {
        const b = back(n); if (b >= 1) return; alpha[j] = Math.min(1, b * 2.5);
        if (V === "C") out[j] = T(0, (axY - c[1]) * (1 - ease(b))); else { const z = 0.3 + 0.7 * ease(b); out[j] = Sc(z, z, c); }
        return;
      }
      if (u >= 1) return;
      alpha[j] = u > 0 ? Math.min(1, u * 2.5) : 0;
      if (V === "C") { const e = ease(seg(p, t0 - 0.04, t0 + 0.1)); out[j] = T(0, (axY - c[1]) * (1 - e)); alpha[j] = u > 0 || e > 0 ? Math.min(1, e * 3) : 0; }
      else { const z = u < 0.6 ? 0.3 + (1.18 - 0.3) * (u / 0.6) : 1.18 - 0.18 * ((u - 0.6) / 0.4); out[j] = Sc(z, z, c); }
    });
    if (p < 0.13) { const lu = 1 - ease(seg(p, 0, 0.05)); if (lu <= 0.001) alpha[14] = 0; else if (lu < 0.999) { r.reveal = { 14: lu }; r.revealHide = 1.2; } }
    else if (p < 0.62) alpha[14] = 0;
    else if (line < 0.999) { r.reveal = { 14: Math.max(0.001, line) }; r.revealHide = 1.2; }
    if (V === "B" && p > 0.6) {
      // frontier points light up as the line reaches them
      const tint = {}; [0, 1, 2, 3, 4].forEach((j, n) => { const at = 0.62 + 0.24 * (n / 4); tint[j] = bump(seg(p, at - 0.02, at + 0.12)) * 0.9; });
      r.ptint = tint;
    }
    r.alpha = alpha;
    return out;
  },
  "link-expired"(r, s, a, k) {
    // Out of time: it shakes, and the last few grains fall from the empty top onto the full pile. It never flips over.
    const P = r.parts; if (P.length < 4) return {};
    const p = r.loop != null ? r.loop : a;
    const on = Math.sin(Math.PI * p) ** 0.6, shake = Math.sin(TAU * 6 * p);
    const th = 5 * Math.min(1.4, k) * shake * on, m = Rot(th, r.C), out = {};
    P.forEach((p_, j) => (out[j] = m));
    if (!r.grains) {
      const g = document.createElementNS(SVGNS, "g"); g.setAttribute("fill", r.dFill);
      r.grains = [0, 1, 2, 3, 4].map(() => { const c = document.createElementNS(SVGNS, "circle"); c.setAttribute("r", f2(r.dotR * 0.7)); g.appendChild(c); return c; });
      r.grainG = g; r.svg.appendChild(g); r.extras.push(g);
    }
    if (on > 0.01) {
      const x = P[3].c[0], y0 = P[2].c[1] + r.dotR, y1 = P[3].bb[1] - r.dotR, ph = p * 3;
      r.grainG.style.display = ""; r.grainG.setAttribute("transform", mstr(m));
      r.grains.forEach((c, i) => { const f = (((ph + i / 5) % 1) + 1) % 1; c.setAttribute("cx", f2(x)); c.setAttribute("cy", f2(y0 + (y1 - y0) * f * f)); c.style.opacity = String(on * (1 - f ** 6)); });
    }
    return out;
  },
  studio(r) {
    // Focus (rings turn, lens breathes, focus light glows), press the shutter, a picture-taken signal, back to rest.
    const P = r.parts; if (P.length < 8) return {};
    const p = r.loop, V = r.var || "A", S = r.S, lc = P[1].c, out = {}, tint = {};
    const f = bump(seg(p, 0.04, 0.38)), z = 1 + 0.05 * f;
    const lens = Sc(z, z, lc);
    out[1] = mul(lens, Rot(55 * f, lc)); out[2] = mul(lens, Rot(-55 * f, lc)); out[3] = lens;
    tint[7] = (V === "C" ? 1 : 0.6) * f;
    const press = bump(seg(p, 0.4, 0.5)); out[5] = T(0, press * S * 0.02);
    const sig = seg(p, 0.46, 0.72), sb = bump(sig);
    if (sig > 0 && sig < 1) {
      if (V === "A") {
        const c = [P[4].c[0], P[4].bb[1]], rays = extra(r, "_rays", () => { const g = svgEl("g"); r.oAttrs.forEach((at) => g.setAttribute(at.name, at.value)); g.style.stroke = ART.glow; for (let i = 0; i < 7; i++) g.appendChild(svgEl("path")); return g; });
        const e = ease(sig);
        [...rays.children].forEach((ln, i) => { const ang = (-160 + i * 23.3) * Math.PI / 180, r0 = S * (0.06 + 0.05 * e), r1 = r0 + S * 0.07 * (1 - e * 0.6); ln.setAttribute("d", `M${f2(c[0] + Math.cos(ang) * r0)} ${f2(c[1] + Math.sin(ang) * r0)}L${f2(c[0] + Math.cos(ang) * r1)} ${f2(c[1] + Math.sin(ang) * r1)}`); });
        rays.style.opacity = String(Math.min(1, (1 - e) * 2.2));
        for (let j = 0; j < P.length; j++) tint[j] = Math.max(tint[j] || 0, 0.55 * (1 - e) * Math.min(1, sig * 8));
      } else if (V === "B") {
        out[3] = mul(lens, Sc(1, 1 - 0.95 * sb, P[3].c));
        const lr = (P[2].bb[2] - P[2].bb[0]) / 2, glowC = extra(r, "_lensFlash", () => svgEl("circle", { fill: ART.glow }));
        glowC.setAttribute("cx", f2(lc[0])); glowC.setAttribute("cy", f2(lc[1])); glowC.setAttribute("r", f2(lr * 0.9)); glowC.style.opacity = String(0.35 * sb);
        tint[2] = sb * 0.8;
      } else {
        const ring = extra(r, "_ping", () => { const c = svgEl("circle", { fill: "none" }); c.style.stroke = ART.glow; c.style.strokeWidth = String(r.dotR * 1.6); return c; });
        const e = ease(sig), r0 = (P[1].bb[2] - P[1].bb[0]) / 2;
        ring.setAttribute("cx", f2(lc[0])); ring.setAttribute("cy", f2(lc[1])); ring.setAttribute("r", f2(r0 * (1 + 0.9 * e))); ring.style.opacity = String((1 - e) * Math.min(1, sig * 10));
        tint[1] = (1 - e) * Math.min(1, sig * 10) * 0.8;
      }
    }
    r.ptint = tint;
    return out;
  },
};

/* The monogram's teal marker tip (mark/mark.svg), placed on the hero's stroke by matching the stroke's two ends. */
const MARK_ENDS = [[2.5, 21.6], [23.4, 19.7]];
const MARK_TIP = [[23.78, 19.58], [26.18, 17.97], [27.04, 16.51], [24.89, 15.24], [24.02, 16.7]];
function addTip(r) {
  const P = r.parts[0]; if (!P) return;
  const s0 = P.samples[0], s1 = P.samples[P.samples.length - 1];
  const [m0, m1] = MARK_ENDS, dx = m1[0] - m0[0], dy = m1[1] - m0[1], ex = s1[0] - s0[0], ey = s1[1] - s0[1], d2 = dx * dx + dy * dy;
  const ar = (ex * dx + ey * dy) / d2, ai = (ey * dx - ex * dy) / d2; // complex scale a = (s1 - s0) / (m1 - m0)
  const map = ([x, y]) => { const u = x - m0[0], w = y - m0[1]; return [s0[0] + ar * u - ai * w, s0[1] + ai * u + ar * w]; };
  const pts = MARK_TIP.map(map), sc = Math.hypot(ar, ai);
  const g = svgEl("g"), tip = svgEl("path", { d: "M" + pts.map((q) => `${f2(q[0])} ${f2(q[1])}`).join("L") + "Z", fill: ART.glowSoft, stroke: ART.glowSoft, "stroke-width": f2(0.4 * sc), "stroke-linejoin": "round" });
  g.appendChild(tip); r.svg.appendChild(g); r.tipG = g; r.tipEnd = s1;
}
function moveTip(r, v) {
  if (!r.tipG) return;
  const S = r.parts[0].samples, q = S[Math.round(clamp01(v) * (S.length - 1))];
  r.tipG.setAttribute("transform", v >= 0.999 ? "" : `translate(${f2(q[0] - r.tipEnd[0])} ${f2(q[1] - r.tipEnd[1])})`);
}
/* ---------------- motion per mode ---------------- */
function frame(r, s, mode, k) {
  const { R, S, parts } = r, a = Math.abs(s);
  const G = new Array(R + parts.length).fill(I);
  r.zone = null; r.warp = null; r.tint = null; r.dash = null; r.reveal = null; r.alpha = null; r.ptint = null; r.animating = false; r.extras.forEach((e) => (e.style.display = "none"));
  if (mode !== MODE) return { G, glow: null };
  // the picture drifts a little with its loop, and the subject's working part moves
  const A = S * 0.11 * k * 0.4;
  for (let i = 0; i < R; i++) { const far = 1 - i / Math.max(1, R - 1); G[i] = T(0, -s * A * (0.15 + 0.85 * far)); }
  for (let j = 0; j < parts.length; j++) G[R + j] = T(0, s * A * 0.35);
  const ms = PARTS[r.kind] ? PARTS[r.kind](r, s, a, k) : {};
  for (const [j, m] of Object.entries(ms)) if (G[R + +j]) G[R + +j] = mul(G[R + +j], m);
  // one pulse runs inward per loop and is gone at both ends, so the still shows at p = 0 and p = 1
  const u = r.loop != null ? r.loop : 0, front = u * (R + 4) - 1.5, env = Math.sin(Math.PI * u) ** 0.5;
  return { G, glow: (i) => Math.exp(-((i - front) ** 2) / 1.4) * env };
}

function apply(r, s, mode, k) {
  const sig = `${mode}|${k}|${s.toFixed(4)}|${r.loop == null ? "" : r.loop.toFixed(4)}|${r.var}`;
  if (sig === r.lastSig && !r.animating) return; r.lastSig = sig;
  const { G, glow } = frame(r, s, mode, k);
  const { R, parts } = r;
  r.rings.forEach((g, i) => {
    g.el.setAttribute("transform", isI(G[i]) ? "" : mstr(G[i]));
    if (glow) { const w = glow(i); g.el.setAttribute("fill", w > 0.01 ? mix(hex(g.fill), GLOW, Math.min(1, w)) : g.fill); g.el.style.opacity = ""; }
    else if (g.el.getAttribute("fill") !== g.fill) g.el.setAttribute("fill", g.fill);
  });
  parts.forEach((p, j) => {
    const m = G[R + j], warp = r.warp && r.warp[j];
    if (warp) {
      p.wrap.setAttribute("transform", isI(m) ? "" : mstr(m));
      let side = null; p.setD(p.samples.map(([x, y]) => { const q = warp(x, y), br = side === null || (q[2] !== undefined && q[2] !== side); side = q[2]; return `${br ? "M" : "L"}${f2(q[0])} ${f2(q[1])}`; }).join(""));
      p.warped = true;
    } else {
      if (p.warped) { p.setD(p.d0); p.warped = false; }
      p.wrap.setAttribute("transform", isI(m) ? "" : mstr(m));
    }
    const df = r.reveal && r.reveal[j] != null ? r.reveal[j] : r.dash && r.dash[j];
    if (df != null) { p.L = p.L || p.path.getTotalLength(); p.setDash(`${f2(df * p.L)} ${f2(p.L + 1)}`); p.dashed = true; } else if (p.dashed) { p.setDash(""); p.dashed = false; }
    const al = r.alpha && r.alpha[j];
    p.wrap.style.opacity = al != null && al < 0.999 ? String(Math.max(0, al)) : "";
    const ws = Math.max(glow ? glow(R) : 0, (r.ptint && r.ptint[j]) || 0);
    p.og.style.stroke = ws > 0.02 ? `color-mix(in srgb, ${ART.glow} ${Math.round(ws * 85)}%, currentColor)` : "";
    p.og.style.strokeOpacity = ""; // no opacity step when the pulse arrives (it flashed the subject)
    p.dg.style.fill = ws > 0.02 ? `color-mix(in srgb, ${ART.glow} ${Math.round(ws * 85)}%, currentColor)` : "";
  });
  // node positions
  for (const n of r.nodes) {
    let m = G[n.g] || I, q = ap(m, n.x, n.y);
    const pj = n.g - R;
    if (pj >= 0 && r.warp && r.warp[pj]) { const w = r.warp[pj](n.x, n.y); q = ap(m, w[0], w[1]); if (n.el) n.el.setAttribute("cx", f2(w[0])); if (n.el) n.el.setAttribute("cy", f2(w[1])); n.warpedDot = true; }
    else if (n.warpedDot) { if (n.el) { n.el.setAttribute("cx", n.x); n.el.setAttribute("cy", n.y); } n.warpedDot = false; }
    n.px = q[0]; n.py = q[1];
    if (pj >= 0 && n.el) { const rv = r.reveal && r.reveal[pj]; const t = rv != null ? (n.t > rv + 0.004 ? -r.revealHide : rv < 1 ? Math.max(0, 1 - (rv - n.t) / 0.07) : 0) : r.tint ? r.tint(n) : 0; if (t > 0.01) { n.el.style.fill = `color-mix(in srgb, ${ART.glowSoft} ${Math.round(t * 100)}%, currentColor)`; n.el.style.opacity = ""; n.tinted = true; } else if (t < -0.01) { n.el.style.fill = ""; n.el.style.opacity = String(Math.max(0, 1 + t * 0.85)); n.tinted = true; } else if (n.tinted) { n.el.style.fill = ""; n.el.style.opacity = ""; n.tinted = false; } }
  }
  const still = G.every(isI) && !r.warp && !r.dash && !r.reveal;
  r.edges.forEach((e, i) => {
    e.el.setAttribute("d", still ? e.d0 : e.segs.map(([p, q]) => { const a = [p.px, p.py], b = [q.px, q.py]; return `M${f2(a[0])} ${f2(a[1])}L${f2(b[0])} ${f2(b[1])}`; }).join(""));
    if (glow) { const w = Math.max(glow(i), glow(i - 1) * 0.6); e.el.setAttribute("stroke", w > 0.02 ? mix(hex(e.stroke), GLOW, Math.min(1, w)) : e.stroke); e.el.setAttribute("stroke-opacity", String(e.so + w * 0.45)); }
    else { e.el.setAttribute("stroke", e.stroke); e.el.setAttribute("stroke-opacity", String(e.so)); }
  });
}

/* ---------------- posing ---------------- */
/* The page art (art-page.js) runs its own clock and calls rig and pose; this file has no driver of
   its own, so it adds no scroll or resize listeners. */
const loopsOf = (kind) => LOOPS[kind] || null;
/** Put a rigged picture at loop phase p (0..1) of candidate id. */
function pose(r, p, id, k = K, md = mode(), once = false) {
  const L = loopsOf(r.kind), c = L ? L.find((x) => x.id === id) || L[0] : null;
  if (once && c && c.from != null) p = c.from + (1 - c.from) * p;
  if (!(c && c.head)) p = ((p % 1) + 1) % 1; else p = clamp01(p);
  r.loop = p; r.var = c ? c.id : "A"; r.cont = !!(c && c.cont); r._c = c;
  const s = c && !c.cont ? SHAPE[c.shape](p) : 0.5 * Math.sin(TAU * p);
  apply(r, s, md, k);
}
const rm = matchMedia("(prefers-reduced-motion: reduce)");
const mode = () => (rm.matches ? "none" : MODE);
window.ArtMotion = { rig, pose, LOOPS, PICK };
})();
