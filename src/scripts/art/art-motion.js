// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * art-motion.js: scroll-driven motion for the site's Layers art (page headers, home doors, cards, tiles, edge pages).
 * Approved by Mark 2026-11-22: "Parts + signal" (each subject's working part moves, and a teal pulse runs inward
 * through the rings), at Subtle strength (k = 0.6). Source prototype: imagery/motion/scroll-motion.html.
 *
 * Markup:
 *   <div class="ph-art" data-art-motion="workshop" data-art-motion-view="page"><svg>…inlined hero…</svg></div>
 *   <img src="…/covers/software-2.svg" alt="" data-art-motion="software">   (fetched and swapped for inline SVG)
 * data-art-motion names the subject: home, professional, software, research, speaking, workshop, builds, designs,
 * code, studio, blog, about, 404, link-expired, clients-sign-in. View "page" = header art on the page background
 * (subject in currentColor); anything else = art on its navy tile.
 * Loops (Mark, 2026-11-23): every motion is a loop that starts and ends on the approved still. Page-top art (the page
 * header and the edge pages' art) plays one full cycle on load; every other picture moves through its loop while the
 * page scrolls (scrolling back plays it backward) and stops where it is when scrolling stops. prefers-reduced-motion = stills.
 * data-art-motion-loop="A|B|C" picks a candidate for one picture; PICK sets the default per subject.
 * Only transforms and the link paths change per frame, and only for pictures on screen.
 */

import { palette } from "../../lib/tokens";

/** The art's colors, from the brand tokens (style pass N-024). */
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
const inv = (m) => { const d = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const isI = (m) => Math.abs(m[0] - 1) + Math.abs(m[1]) + Math.abs(m[2]) + Math.abs(m[3] - 1) + Math.abs(m[4]) + Math.abs(m[5]) < 1e-4;
const mstr = (m) => `matrix(${m.map((v) => +v.toFixed(4)).join(" ")})`;
const f2 = (v) => Math.round(v * 100) / 100;
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const hex = (h) => { h = h.replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(" ")})`;
const GLOW = hex(ART.glow);

/* ---------------- loading and rigging ---------------- */

function toSvg(text, view) {
  let t = text.replace(/<metadata>.*?<\/metadata>/s, "").replace(/ xmlns:c2pa="[^"]*"/, "");
  if (view === "page") {
    t = t.replace(/<defs>.*?<\/defs>/s, "").replace(/<rect [^>]*\/>/g, "").replace(new RegExp(`(fill|stroke)="${ART.ink}"`, "g"), '$1="currentColor"')
      .replace('preserveAspectRatio="xMidYMid slice"', 'preserveAspectRatio="xMaxYMid slice"');
  } else {
    t = t.replace(/<rect width="(\d+)" height="(\d+)" fill="url\(#scrim\)"\/>/, "").replace(/<defs>.*?<\/defs>/s, "");
  }
  const el = new DOMParser().parseFromString(t, "image/svg+xml").documentElement;
  const svg = document.importNode(el, true);
  svg.removeAttribute("width"); svg.removeAttribute("height");
  svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
  svg.dataset.vb = svg.getAttribute("viewBox") || ""; svg.dataset.view = view;
  if (view === "door") { svg.setAttribute("viewBox", "900 10 1000 625"); svg.setAttribute("preserveAspectRatio", "xMidYMid slice"); }
  return svg;
}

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
  buildWeb(out);
  if (out.W && kind === "builds" && PARTS.builds) {
    // the drawer fronts weigh on the web too, so it is pulled out with them (Mark, 2026-11-23)
    PARTS.builds(out, 0, 0, K);
    (out.drawers || []).forEach((dw, i) => {
      const [a0, b0, a1, b1] = dw.q, per = [[a0, b0], [a1, b0], [a1, b1], [a0, b1], [a0, b0]], st = 0.42 * out.W.g;
      for (let e = 0; e < 4; e++) { const [p0, p1] = [per[e], per[e + 1]], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), n = Math.max(1, Math.round(L / st)); for (let u = 0; u < n; u++) out.W.anchors.push({ drawer: i, j: -1, t: 1, x: p0[0] + ((p1[0] - p0[0]) * u) / n, y: p0[1] + ((p1[1] - p0[1]) * u) / n }); }
    });
    out.extras.forEach((e) => (e.style.display = "none"));
  }
  return out;
}

/* ---------------- loops ----------------
 * Since 2026-11-23 every motion is a loop: phase p runs 0 to 1 and the picture is the approved still at both ends,
 * so it can repeat without a jump. Page-top art (headers, edge pages) plays once on load; every other picture
 * advances its loop as the page scrolls (scrolling back plays it backward). Each subject has candidates; PICK holds
 * the loop in use and HEAD_PICK the page-top version where it differs.
 *   shape: a signed amount s fed to the subject's motion.  cont: written for the loop; reads r.loop (p) and r.var.
 *   from:  on load the page top starts the loop here (so it can start, say, open or empty) and ends on the still.
 *   head:  a page-top-only candidate; it reads r.loop as 0..1 of the one play and may start from a different picture.
 */
const TAU = Math.PI * 2;
const SHAPE = {
  swing: (p) => Math.sin(TAU * p),
  outback: (p) => Math.sin(Math.PI * p) ** 2,
  twice: (p) => Math.sin(TAU * p) ** 2,
  beat: (p) => (p < 0.4 ? Math.sin((Math.PI * p) / 0.4) ** 2 : 0),
};
const C_ = (id, name, note, shape, extra = {}) => ({ id, name, note, shape, ...extra });
const cont = (id, name, note, extra = {}) => ({ id, name, note, cont: true, ...extra });
const head = (id, name, note) => ({ id, name, note, cont: true, head: true });
const TYPING = [
  cont("A", "Typewriter", "Backspaces one key at a time, then types each key with a strike; thin caret.", { from: 0.3 }),
  cont("B", "Terminal", "Clears the line, then types at an even pace behind a blinking block caret.", { from: 0.2 }),
  cont("C", "Key press", "Keys delete one by one, then each pops in with a teal flash as it is pressed.", { from: 0.3 }),
];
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
  software: TYPING,
  code: TYPING,
  research: [
    cont("A", "Plot, then draw", "Clears, plots the points left to right, then draws the frontier.", { from: 0.13 }),
    cont("B", "Scatter, then sweep", "Points land in any order; the line sweeps through and lights the frontier points.", { from: 0.13 }),
    cont("C", "Rise", "Points rise from the axis to their values, then the frontier is drawn.", { from: 0.13 }),
  ],
  builds: [C_("A", "One by one", "Drawers slide out in turn, then all close. Your pick.", "outback", { locked: true })],
  designs: [
    cont("A", "Sketch and extrude", "Edges sketch in, the bore is cut with a push, then the dimension is added.", { from: 0.11 }),
    cont("B", "Measure", "The dimension pulls back in, then is placed again in teal.", { from: 0.3 }),
    cont("C", "Select and push", "Edges highlight as the cursor passes, then the bore is selected and pushed deeper."),
    cont("D", "Exploded view", "The parts pull apart along the model's axes, then assemble again."),
  ],
  "link-expired": [cont("A", "Shake and fall", "It shakes as the last grains fall. Your pick.", { locked: true })],
  "clients-sign-in": [cont("B", "Open, hold, shut", "It unlocks, stays open, then snaps shut. Your pick.", { locked: true })],
  "404": [cont("B", "Spin", "The zero rocks 45 degrees each way and back; the fours bounce in turn. Your pick.", { locked: true })],
  workshop: [
    cont("A", "Cut a board", "Spins up, a short board passes under the blade throwing dust, then it coasts to a stop."),
    cont("B", "Dust only", "Spins up, hums and throws dust as if cutting, then coasts to a stop."),
    cont("C", "Quick cut", "A fast start, a quick pass through a board, then a long coast down."),
  ],
  studio: [
    cont("A", "Focus and flash", "The lens focuses, the shutter presses and the flash fires."),
    cont("B", "Focus and shutter", "The lens focuses, the shutter presses and the shutter blinks in the lens."),
    cont("C", "Focus and ping", "The focus light glows, the shutter presses and a teal ring pings out."),
  ],
  blog: [
    cont("A", "Page drifts", "Writes along the line as the page drifts by, then lifts in a smooth arc back to the start."),
    cont("B", "Page sways", "Writes as the page sways side to side, then arcs back to the start."),
  ],
  about: [
    cont("A", "Bigger tilt", "A fuller tilt each way, with the shoulders leaning against it."),
    cont("B", "Tilt and nod", "Tilts one way, nods twice, tilts the other way."),
    cont("C", "Look around", "The head looks left and right, with the shoulders turning to follow."),
  ],
  speaking: [cont("B", "Roll", "The waveform rolls on, one full wave per loop. Your pick.", { locked: true })],
};
/** The loop in use per subject, and the page-top version where it differs (Mark's picks so far, the rest recommended). */
// All picked by Mark (rounds 1 and 2, 2026-11-23).
const PICK = { home: "B", professional: "A", software: "A", code: "A", research: "B", builds: "A", designs: "A", "link-expired": "A", "clients-sign-in": "B", "404": "B", workshop: "B", studio: "B", blog: "A", about: "C", speaking: "B" };
const HEAD_PICK = { home: "S" };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const bump = (x) => Math.sin(Math.PI * clamp01(x)) ** 2; // 0 at both ends of [0,1], 1 in the middle
const seg = (p, a, b) => clamp01((p - a) / (b - a));
const ease = (t) => smooth(0, 1, t);
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
function extra(r, key, make) { if (!r[key]) { const g = make(); r.svg.appendChild(g); r.extras.push(g); r[key] = g; } r[key].style.display = ""; return r[key]; }
/** Integrated spin: the angle under a speed profile, scaled so the loop ends on a whole number of turns. */
function spinAngle(r, prof, turns, p) {
  const key = "_spin" + turns + prof.name; if (!r[key]) { const n = 400, F = [0]; for (let i = 1; i <= n; i++) F.push(F[i - 1] + prof((i - 0.5) / n)); r[key] = F.map((v) => v / F[n]); }
  const F = r[key], x = clamp01(p) * (F.length - 1), i = Math.floor(x), f = x - i;
  return 360 * turns * (F[i] + ((F[Math.min(F.length - 1, i + 1)] - F[i]) * f));
}

/* ---------------- working parts per subject ---------------- */
// Each returns { [partIndex]: matrix } and may set warp, reveal, alpha (opacity per part) and ptint (teal per part).
// s is signed (-1..1), a = |s|, k = strength. r.cont: loop-native candidate, r.loop = p, r.var = id.
const COVER_KIND = { software: "software", research: "research", speaking: "speaking", builds: "builds", designs: "designs", code: "code", blog: "blog" };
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
  software(r) {
    // the window settles a little as each key lands or is taken away, like weight shifting in a boat (Mark, 2026-11-23)
    const out = typewriter(r, [5, 7, 6]), P = r.parts, p = r.loop; if (!P[5]) return out;
    let x0 = 1e9, x1 = -1e9, yb = -1e9; P.forEach(({ bb }) => { x0 = Math.min(x0, bb[0]); x1 = Math.max(x1, bb[2]); yb = Math.max(yb, bb[3]); });
    const cxw = (x0 + x1) / 2, T_ = { del: [0.2, 0.14, 0.08], add: [0.38, 0.5, 0.62] };
    let th = 0;
    [5, 7, 6].forEach((j, i) => {
      const side = Math.sign(P[j].c[0] - cxw) || 0.4, kick = (t0, sg) => { const u = p - t0; if (u > 0) th += sg * side * 1.6 * Math.exp(-u / 0.05) * Math.sin(u * 70); };
      kick(T_.add[i], 1); kick(T_.del[i], -1);
    });
    const env = 1 - smooth(0.8, 0.98, p), M = Rot(th * env, [cxw, yb]);
    P.forEach((_, j) => { out[j] = out[j] ? mul(M, out[j]) : M; });
    return out;
  },
  code(r) { return typewriter(r, [0, 2, 1]); },
  research(r) {
    const P = r.parts; if (P.length < 15) return {};
    const p = r.loop, V = r.var || "A", out = {}, alpha = {}, axY = P[13].bb[3];
    const pts = [...Array(13).keys()];
    if (!r.order) {
      const byX = [...pts].sort((i, j) => P[i].c[0] - P[j].c[0]);
      const mixd = [...pts].sort((i, j) => ((i * 7919) % 13) - ((j * 7919) % 13));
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
  builds(r, s, a, k) {
    // Four drawers slide out toward you and back: bottom, middle, then the two top drawers.
    const P = r.parts; if (P.length < 13) return {};
    if (!r.drawers) {
      const b = P[1].bb, l1 = P[10].c[1], l2 = P[11].c[1], cx = P[12].c[0];
      const regions = [[b[0], l2, b[2], b[3]], [b[0], l1, b[2], l2], [b[0], b[1], cx, l1], [cx, b[1], b[2], l1]];
      r.drawers = regions.map((q) => ({ q, el: overlayRect(r, q), knobs: [] }));
      for (let j = 2; j <= 7; j++) { const c = P[j].c, d = r.drawers.find(({ q }) => c[0] >= q[0] && c[0] <= q[2] && c[1] >= q[1] && c[1] <= q[3]); if (d) { d.knobs.push(j); r.svg.appendChild(P[j].wrap); } }
    }
    const out = {}, S = r.S, kk = Math.min(1.4, k);
    r.drawers.forEach((d, i) => {
      const w = Math.min(1, Math.max(0, (a * 1.7 - i * 0.28) / 0.62)), o = Math.sin(Math.PI * w) * kk;
      const c = [(d.q[0] + d.q[2]) / 2, d.q[3]], m = mul(T(0, o * S * 0.03), Sc(1 + 0.08 * o, 1 + 0.08 * o, c));
      if (o > 0.004) { d.el.style.display = ""; d.el.setAttribute("transform", mstr(m)); }
      (r._drawerM = r._drawerM || [])[i] = o > 0.004 ? m : I;
      d.knobs.forEach((j) => (out[j] = m));
    });
    return out;
  },
  designs(r) {
    const P = r.parts; if (P.length < 9) return {};
    const p = r.loop, V = r.var || "A", S = r.S, out = {}, alpha = {}, tint = {};
    const dimDir = (() => { const a0 = P[6].samples[0], a1 = P[6].samples[P[6].samples.length - 1], L = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]); return [(a1[0] - a0[0]) / L, (a1[1] - a0[1]) / L]; })();
    const dimMid = P[6].c, nrm = [dimDir[1], -dimDir[0]]; // points back toward the part
    if (V === "A") {
      // (Mark, 2026-11-23) the reset unbuilds in reverse: dimension, bore, then the top edges, then the outline,
      // each rubbing out the way it was drawn. The page top starts after this.
      if (p < 0.11) {
        const rv = {}, back = [[[6, 7, 8], 0, 0.025], [[1, 5], 0.025, 0.05], [[3, 4, 2], 0.05, 0.075], [[0], 0.075, 0.105]];
        for (const [js, a0, a1] of back) { const v = 1 - ease(seg(p, a0, a1)); js.forEach((j) => { if (v <= 0.001) alpha[j] = 0; else if (v < 0.999) rv[j] = v; }); }
        if (Object.keys(rv).length) { r.reveal = rv; r.revealHide = 1.2; }
      }
      else {
        const rv = {}, steps = [[[0], 0.12, 0.34], [[3, 4, 2], 0.34, 0.5], [[1, 5], 0.5, 0.62], [[6, 7, 8], 0.8, 0.93]];
        for (const [js, a0, a1] of steps) { const v = ease(seg(p, a0, a1)); js.forEach((j) => { if (v <= 0) alpha[j] = 0; else if (v < 0.999) rv[j] = v; }); }
        if (Object.keys(rv).length) { r.reveal = rv; r.revealHide = 1.2; }
        const push = bump(seg(p, 0.62, 0.78)), m = T(0, push * S * 0.07);
        out[1] = m; out[5] = m; if (push > 0.01) { tint[1] = push * 0.8; tint[5] = push * 0.8; }
      }
    } else if (V === "B") {
      const back = ease(seg(p, 0.02, 0.22)), out_ = ease(seg(p, 0.36, 0.68)), e = p < 0.3 ? back : 1 - out_;
      const g = e * S * 0.06, mDim = mul(T(nrm[0] * g, nrm[1] * g), Sc(1 - 0.85 * e, 1 - 0.85 * e, dimMid));
      [6, 7, 8].forEach((j) => { out[j] = mDim; alpha[j] = 1 - e * 0.9; tint[j] = bump(seg(p, 0.34, 0.95)) * 0.9; });
      const edge = bump(seg(p, 0.3, 0.75)) * 0.7; tint[0] = edge;
    } else if (V === "C") {
      const walk = [3, 4, 2, 0];
      walk.forEach((j, n) => { const at = 0.05 + n * 0.1; tint[j] = bump(seg(p, at, at + 0.16)) * 0.85; });
      const sel = bump(seg(p, 0.45, 0.95)), push = bump(seg(p, 0.55, 0.85)), m = T(0, push * S * 0.08);
      tint[1] = sel * 0.9; tint[5] = sel * 0.9; out[1] = m; out[5] = m;
    } else {
      const e = bump(p), up = T(0, -e * S * 0.2), up2 = T(0, -e * S * 0.08), d = e * S * 0.09;
      out[1] = up; out[5] = up2; out[3] = up2; out[4] = up2;
      const md = T(-nrm[0] * d, -nrm[1] * d); [6, 7, 8].forEach((j) => (out[j] = md));
    }
    r.alpha = alpha; r.ptint = tint;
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
  "clients-sign-in"(r, s, a, k) {
    // Unlock: the key turns, the shackle pops up with a little overshoot, swings open, holds, then snaps shut.
    const P = r.parts; if (P.length < 4) return {};
    const p = r.loop; a = p < 0.4 ? smooth(0, 1, p / 0.4) : p < 0.72 ? 1 : 1 - smooth(0, 1, (p - 0.72) / 0.16);
    const kt = smooth(0, 0.3, a), t = Math.min(1, Math.max(0, (a - 0.22) / 0.3)), c1 = 2.2, back = t <= 0 ? 0 : 1 + (c1 + 1) * (t - 1) ** 3 + c1 * (t - 1) ** 2;
    const lift = back * r.S * 0.13 * Math.min(1.4, k), sw = smooth(0.55, 1, a) * 24 * Math.min(1.4, k), leg = [P[2].bb[0], P[2].bb[3]];
    r.free = new Set([1, 3]);
    const turn = Rot(kt * 90, P[1].c);
    // the long leg of the shackle stays in the body as it lifts (Mark, 2026-11-23)
    if (!r._legEls) { const og = P[0].og; r._legEls = r.copyT.map((t) => { const e = svgEl("path", t ? { transform: t } : {}); og.appendChild(e); return e; }); }
    const top = P[0].bb[1], lx = leg[0], d = lift > 0.3 ? `M${f2(lx)} ${f2(Math.min(top, leg[1]) - lift)}V${f2(Math.max(top, leg[1]))}` : "";
    r._legEls.forEach((e) => e.setAttribute("d", d));
    return { 1: turn, 3: turn, 2: mul(T(0, -lift), Rot(-sw, leg)) };
  },
  workshop(r) {
    // Start the saw, cut, coast to a stop. The blade ends on a whole number of turns, so the loop meets its still.
    const P = r.parts; if (P.length < 3) return {};
    const p = r.loop, V = r.var || "A", S = r.S;
    const prof = V === "C" ? function quick(x) { return smooth(0, 0.08, x) * (1 - smooth(0.45, 1, x)); } : function even(x) { return smooth(0, 0.2, x) * (1 - smooth(0.72, 1, x)); };
    const deg = spinAngle(r, prof, V === "C" ? 4 : 5, p), m = Rot(deg, P[2].c), out = { 1: m, 2: m };
    r.free = new Set([1, 2]);
    const sole = P[0].bb, bladeX = P[2].c[0], bladeR = P[1].bb[2] - P[2].c[0], bottom = P[1].bb[3];
    let cutting = 0;
    if (V !== "B") {
      const [t0, t1] = V === "C" ? [0.12, 0.42] : [0.24, 0.7], u = seg(p, t0, t1);
      if (u > 0 && u < 1) {
        const W = S * 0.42, H = S * 0.05, y0 = sole[3] + 2, span = (sole[2] - sole[0]) * 0.5 + W * 0.55;
        const board = extra(r, "_board", () => overlayRect(r, [0, 0, W, H]));
        const x = bladeX + span - u * 2 * span - W / 2;
        board.setAttribute("transform", `translate(${f2(x)} ${f2(y0)})`);
        board.style.opacity = String(Math.min(1, u * 6, (1 - u) * 6));
        const left = x, right = x + W; cutting = bladeX > left && bladeX < right + bladeR * 0.3 ? 1 : 0;
      }
    } else {
      cutting = smooth(0.22, 0.3, p) * (1 - smooth(0.62, 0.72, p));
      const hum = Math.sin(TAU * 40 * p) * S * 0.0025 * cutting; const h = T(0, hum);
      for (let j = 0; j < P.length; j++) out[j] = j === 1 || j === 2 ? mul(h, m) : h;
      r.freeX = { 1: h, 2: h }; // the blade's hum moves the web it holds, its spin does not
    }
    // dust thrown back off the bottom of the blade while it cuts
    const dust = extra(r, "_dust", () => { const g = svgEl("g", { fill: r.dFill }); for (let i = 0; i < 14; i++) g.appendChild(svgEl("circle", { r: f2(r.dotR * (0.45 + (i % 3) * 0.15)) })); return g; });
    [...dust.children].forEach((c, i) => {
      const life = 0.09, born = ((p - i * (life / 14)) % life + life) % life, age = born / life;
      const vx = 0.25 + ((i * 37) % 10) / 22, vy = 0.06 + ((i * 53) % 10) / 70;
      c.setAttribute("cx", f2(bladeX - bladeR * 0.35 - age * vx * S * 0.5));
      c.setAttribute("cy", f2(bottom - S * 0.02 - age * vy * S * 0.9 + age * age * S * 0.22));
      c.style.opacity = String(cutting * (1 - age) * 0.9);
    });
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
    r.free = new Set([1, 2]);
    r.freeX = { 1: lens, 2: lens }; // the lens rings breathe with the lens; their turning leaves the web be
    r.ptint = tint;
    return out;
  },
  blog(r) {
    // The pencil writes along the line while the page (the line) moves, then lifts and arcs straight back to the start.
    const P = r.parts; if (P.length < 4) return {};
    const w = P[3]; if (!w.base) { const v = w.d0.match(NUM).map(Number), pts = []; for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]); pts.sort((p, q) => p[0] - q[0]); w.base = pts; }
    const B = w.base, x0 = B[0][0], span = B[B.length - 1][0] - x0, p = r.loop, S = r.S;
    const shift = r.var === "B" ? Math.sin(TAU * p) * 0.22 * span : p * span;
    const yAt = (x) => { let u = ((x - x0 - shift) % span + span) % span + x0; let lo = 0, hi = B.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (B[m][0] <= u) lo = m; else hi = m; } const a = B[lo], b = B[hi], t = (u - a[0]) / ((b[0] - a[0]) || 1); return a[1] + (b[1] - a[1]) * t; };
    
    if (Math.abs(shift % span) > 0.01) r.warp = { 3: (x, y) => [x, yAt(x)] };
    const o = P[3].samples[0], end = x0 + 0.6 * span;
    let tip;
    if (p < 0.7) { const x = x0 + (end - x0) * ease(p / 0.7); tip = [x, yAt(x)]; }
    else {
      const t = ease((p - 0.7) / 0.3), from = [end, yAt(end)], to = [x0, yAt(x0)];
      tip = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t - Math.sin(Math.PI * t) * S * 0.14];
    }
    const tilt = -6 * bump(p / 0.7) * (p < 0.7 ? 1 : 0);
    const m = mul(T(tip[0] - o[0], tip[1] - o[1]), Rot(tilt, o));
    return { 0: m, 1: m, 2: m };
  },
  about(r) {
    const P = r.parts; if (P.length < 2) return {};
    const h = P[0], neck = [h.c[0], h.bb[3]], sh = [P[1].c[0], P[1].bb[3]], p = r.loop, S = r.S, V = r.var || "A";
    if (V === "B") {
      const tl = -26 * bump(seg(p, 0, 0.3)) + 26 * bump(seg(p, 0.62, 0.96)), nod = Math.sin(TAU * 2 * seg(p, 0.3, 0.6)) ** 2;
      return { 0: mul(T(0, nod * S * 0.04), Rot(tl + nod * 6, neck)), 1: Rot(-tl * 0.2, sh) };
    }
    if (V === "C") {
      const x = Math.sin(TAU * p), m = mul(T(x * S * 0.07, -Math.abs(x) * S * 0.015), Rot(x * 12, neck));
      return { 0: m, 1: mul(T(x * S * 0.015, 0), Sc(1 - 0.06 * Math.abs(x), 1, sh)) };
    }
    const s = Math.sin(TAU * p), lift = Math.sin(TAU * p) ** 2;
    return { 0: mul(T(s * S * 0.03, -lift * S * 0.035), Rot(s * 30, neck)), 1: Rot(-s * 9, sh) };
  },
  speaking(r) {
    const P = r.parts; if (!P.length) return {};
    const w = P[0]; if (!w.base) { const v = w.d0.match(NUM).map(Number), pts = []; for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]); pts.sort((p, q) => p[0] - q[0]); w.base = pts; }
    const B = w.base, x0 = B[0][0], span = B[B.length - 1][0] - x0, shift = r.loop * span;
    const yAt = (x) => { let u = ((x - x0 - shift) % span + span) % span + x0; let lo = 0, hi = B.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (B[m][0] <= u) lo = m; else hi = m; } const p = B[lo], q = B[hi], t = (u - p[0]) / ((q[0] - p[0]) || 1); return p[1] + (q[1] - p[1]) * t; };
    
    r.warp = { 0: (x, y) => [x, Math.abs(shift) < 0.01 ? y : yAt(x)] };
    return {};
  },
  "404"(r) {
    // The zero turns clockwise, eases to a stop, then turns back to its start (Mark, 2026-11-23); its links hold on.
    const P = r.parts, S = r.S, k = K; if (P.length < 5) return {};
    // (round 6) it rocks 45 degrees each way and back, so its web stays on
    const p = r.loop, b1 = Math.sin(TAU * p) * S * 0.04 * k, turn = Math.sin(TAU * p);
    return { 0: Rot(45 * turn, P[0].c), 1: T(0, -Math.max(0, b1)), 2: T(0, -Math.max(0, b1)), 3: T(0, Math.min(0, b1)), 4: T(0, Math.min(0, b1)) };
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

/* Typewriter: whole characters come and go (no stroke drawing), with a teal caret that blinks while it waits. */
function typewriter(r, order) {
  const P = r.parts; if (order.some((j) => !P[j])) return {};
  const p = r.loop, V = r.var || "A", S = r.S, n = order.length, out = {}, alpha = {}, tint = {};
  const T_ = V === "B" ? { del: [0.1, 0.1, 0.1], add: [0.36, 0.46, 0.56] } : { del: [0.2, 0.14, 0.08], add: [0.38, 0.5, 0.62] };
  let shown = 0;
  order.forEach((j, i) => {
    const on = p < T_.del[i] || p >= T_.add[i];
    alpha[j] = on ? 1 : 0; if (on && p >= T_.add[i]) shown = Math.max(shown, i + 1); else if (on) shown = Math.max(shown, i + 1);
    const age = (p - T_.add[i]) / 0.05;
    if (age >= 0 && age < 1) {
      if (V === "A") out[j] = T(0, -((1 - age) ** 2) * S * 0.04);
      else if (V === "C") { const z = 1 + 0.3 * (1 - age) ** 2; out[j] = Sc(z, z, P[j].c); tint[j] = (1 - age) * 0.9; }
    }
    if (V === "C") { const dage = (p - T_.del[i] + 0.04) / 0.04; if (dage >= 0 && dage < 1) { const z = 1 - 0.6 * dage; out[j] = Sc(z, z, P[j].c); alpha[j] = 1 - dage; } }
  });
  // count the characters on screen from the left, so the caret sits right after them
  let k = 0; while (k < n && alpha[order[k]] > 0.5) k++;
  const env = Math.min(1, seg(p, 0, 0.04) * 1, 1 - seg(p, 0.93, 1));
  if (env > 0.01) {
    const bbs = order.map((j) => P[j].bb), hgt = Math.max(...bbs.map((b) => b[3] - b[1])) * 0.92, cy = bbs.reduce((t, b) => t + (b[1] + b[3]) / 2, 0) / n, gap = S * 0.045;
    const wide = V === "B" ? (bbs[0][2] - bbs[0][0]) * 0.55 : Math.max(r.dotR * 1.8, S * 0.012);
    const x = k === 0 ? bbs[0][0] - gap - wide : bbs[k - 1][2] + gap;
    const caret = extra(r, "_caret", () => svgEl("rect", { fill: ART.glow }));
    caret.setAttribute("x", f2(x)); caret.setAttribute("y", f2(cy - hgt / 2)); caret.setAttribute("width", f2(wide)); caret.setAttribute("height", f2(hgt)); caret.setAttribute("rx", f2(Math.min(wide / 2, r.dotR)));
    const typing = T_.add.some((t) => p >= t - 0.03 && p < t + 0.06) || T_.del.some((t) => p >= t - 0.03 && p < t + 0.04);
    const blink = typing ? 1 : Math.floor(p * 16) % 2 === 0 ? 1 : 0.12;
    caret.style.opacity = String(env * blink * (V === "B" ? 0.85 : 1));
  }
  r.alpha = alpha; r.ptint = tint;
  return out;
}
/* A drawer front drawn in the art's own style (J1: marker copies of the outline, dots at the corners), hidden until it opens. */
function overlayRect(r, [x0, y0, x1, y1]) {
  const g = document.createElementNS(SVGNS, "g"), o = document.createElementNS(SVGNS, "g"), d = document.createElementNS(SVGNS, "g"), path = document.createElementNS(SVGNS, "path");
  r.oAttrs.forEach((at) => o.setAttribute(at.name, at.value));
  const dd = `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
  path.setAttribute("d", dd); path.style.fill = r.view === "page" ? "var(--bg)" : ART.page; path.style.stroke = "none"; o.appendChild(path);
  r.copyT.forEach((t) => { const c = document.createElementNS(SVGNS, "path"); c.setAttribute("d", dd); if (t) c.setAttribute("transform", t); o.appendChild(c); });
  d.setAttribute("fill", r.dFill);
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) { const c = document.createElementNS(SVGNS, "circle"); c.setAttribute("cx", f2(x)); c.setAttribute("cy", f2(y)); c.setAttribute("r", r.dotR); d.appendChild(c); }
  g.append(o, d); g.style.display = "none"; r.svg.appendChild(g); r.extras.push(g);
  return g;
}

/* ---------------- the web ----------------
 * (Mark, 2026-11-23, round 4) Every picture sits on one even web: a triangular mesh, symmetric left-right and
 * top-bottom about the subject, whose points and strands get smaller and fainter toward the edges.
 * The subject rests on the web and weighs it down, like the rubber-sheet pictures of gravity: each piece pulls the
 * web toward it, so strands near it stretch (longer lines = more strain) and the web is pulled along when it moves.
 * Strands catch on at points all along every line. Only enclosed space (inside the 4s and the 0, the lock's
 * shackle, the app window, CAD faces once closed) is clear of web, and it clears smoothly as the shape closes.
 * The web answers every change elastically (overshoots a little and settles), the same way on every picture, and
 * because the response is a function of the loop phase, loops still meet their stills.
 * Parts that spin in place (saw blade, lens rings, the key) do not pull the web round.
 */
const WN = 480;
/** Line drawings: no enclosed space is kept clear (Mark: no negative space for these). */
const WEB_OPEN = { home: true, research: true, code: true };
/** Shapes that close a space but are not solid, so the web shows through them (part index): the briefcase handle. */
const WEB_KEEP = {};
/** Pieces that move along themselves (the rolling wave): the web around them adjusts in place, it is not carried. */
const NO_CARRY = { speaking: true }; // (round 9) none: the lock's shackle and the briefcase handle are solid too (Mark)
let webUid = 0;
const WEB_KERNEL = (() => {
  const D = 1 / WN, z = 0.42, om = 4 / (z * 0.11), od = om * Math.sqrt(1 - z * z), l = [];
  for (let k = 1; k * D <= 0.22; k += 2) { const t = k * D; l.push([t, Math.exp(-z * om * t) * Math.sin(od * t)]); }
  const s = l.reduce((a, [, w]) => a + w, 0); return l.map(([g, w]) => [g, w / s]);
})();
const WEB_INK = [hex(palette["slate-600"]), hex(palette["art-ramp-5"])], WEB_LINE = [hex(palette["slate-500"]), hex(palette["art-ramp-edge-5"])];
const mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = (c) => `rgb(${c.join(" ")})`;

/** Exact Euclidean distance transform (Felzenszwalb): distance in cells to the nearest set cell. */
function edt(mask, W, H) {
  const INF = 1e20, n = Math.max(W, H), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const D = new Float64Array(W * H); for (let i = 0; i < W * H; i++) D[i] = mask[i] ? 0 : INF;
  const run = (len) => {
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
  };
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) f[y] = D[y * W + x]; run(H); for (let y = 0; y < H; y++) D[y * W + x] = d[y]; }
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) f[x] = D[y * W + x]; run(W); for (let x = 0; x < W; x++) D[y * W + x] = Math.sqrt(d[x]); }
  return D;
}

function buildWeb(r) {
  const { parts, R, S, C, svg } = r; if (!parts.length) return;
  // the art's own network is replaced by the even web
  r.rings.forEach((g) => (g.el.style.display = "none")); r.edges.forEach((e) => (e.el.style.display = "none"));
  r.nodes = r.nodes.filter((n) => n.g >= R);
  const vb = (svg.dataset.vb || svg.getAttribute("viewBox") || "0 0 1920 660").split(/[\s,]+/).map(Number);
  // (round 7) one base web for every picture: it fills the picture's whole frame edge to edge (the 1000 x 625
  // window a header picture is seen through, or the whole tile or cover), is tied down along the frame's edge and
  // has faded right out by the time it gets there. The same lattice, scaled to the frame, sits under every picture;
  // only what the picture does to it (stretch, shape, colour) differs.
  // (round 9) the frame is centred on the picture's subject; on cards and tiles (not page tops) the picture is also
  // re-centred, so the subject sits in the middle of its web (some covers had it drawn off to the left)
  const hero = vb[2] === 1920 && vb[3] === 660, FW = hero ? 1150 : vb[2], FH = hero ? 720 : vb[3];
  const F = [C[0] - FW / 2, C[1] - FH / 2, FW, FH];
  if (svg.dataset.view !== "page") {
    svg.setAttribute("viewBox", F.map((v) => f2(v)).join(" ")); svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
    svg.querySelectorAll(":scope > rect").forEach((e) => { e.setAttribute("x", f2(F[0] - FW)); e.setAttribute("y", f2(F[1] - FH)); e.setAttribute("width", f2(FW * 3)); e.setAttribute("height", f2(FH * 3)); });
  }
  { let a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9; parts.forEach(({ bb }) => { a0 = Math.min(a0, bb[0]); b0 = Math.min(b0, bb[1]); a1 = Math.max(a1, bb[2]); b1 = Math.max(b1, bb[3]); });
    const m = 0.1 * S; if (a0 - m < F[0]) { F[2] += F[0] - (a0 - m); F[0] = a0 - m; } if (b0 - m < F[1]) { F[3] += F[1] - (b0 - m); F[1] = b0 - m; } F[2] = Math.max(F[2], a1 + m - F[0]); F[3] = Math.max(F[3], b1 + m - F[1]); }
  const RX = F[2] / 2, RY = F[3] / 2, FC = [F[0] + RX, F[1] + RY]; // rho: 0 at the centre, 1 on the frame's edge
  // (round 5) the web is densest at the centre and opens out toward the edges: an even lattice is pulled in
  // radially (rho -> rho * (WA + (1 - WA) * rho)), so spacing is about WA x g at the centre and grows outward
  // (round 8) the same grid on every picture: WCOL columns by WROW rows across the frame, whatever its size
  const WA = 0.88, WCOL = 14, WROW = 10, g = F[2] / WCOL, h = F[3] / WROW;
  const rr = r.rings.map((q) => +(q.el.querySelector("circle") || /* v8 ignore next -- a ring is a group with a circle in it, so this fallback never runs */ { getAttribute: () => 2 }).getAttribute("r")).filter((v) => v > 0);
  const r0 = rr.length ? Math.min(...rr) : 1.4, r1 = rr.length ? Math.max(...rr) : 3.4;
  const sw = +((r.oAttrs.find((a) => a.name === "stroke-width") || {}).value || 4);
  const ew = r.edges[0] ? r.edges[0].el.getAttribute("stroke-width") || "1.4" : "1.4";
  // lattice (round 8): rows of points in frame units (u, v in -1..1), every other row offset by half a step; each
  // row also has a point on both side edges, so the outer points sit exactly on the image's edge, all round
  const NR = WROW / 2, NC = WCOL / 2, nodes = [], rows = [];
  for (let j = -NR; j <= NR; j++) {
    const odd = Math.abs(j) % 2 === 1, us = [];
    if (odd) { us.push(-1); for (let i = -NC; i < NC; i++) us.push((i + 0.5) / NC); us.push(1); } else for (let i = -NC; i <= NC; i++) us.push(i / NC);
    rows.push(us.map((u) => {
      const v = j / NR, rho = Math.max(Math.abs(u), Math.abs(v)), edge = rho > 0.999;
      const wv = WA + (1 - WA) * rho, x = FC[0] + u * RX * wv, y = FC[1] + v * RY * wv;
      // near: colour toward the centre; tie: how free it is to move (none on the edge, where it is pinned)
      const near = 1 - smooth(0.05, 0.98, rho), tie = edge ? 0 : 1 - smooth(0.78, 1, rho);
      const n = { x, y, u, rho, near, fade: edge ? 0 : 1, edge, tie, px: x, py: y, hide: 1, cov: 0, reg: -1 };
      nodes.push(n); return n;
    }));
  }
  // strands: along each row, and zipped between neighbouring rows; points on the edge only hold strands running
  // inward, never to each other, so the web reads as fading into the background rather than ending in a border
  const links = [], link = (a, b) => { if (!(a.edge && b.edge)) links.push([a, b]); };
  rows.forEach((row, k) => {
    for (let i = 1; i < row.length; i++) link(row[i - 1], row[i]);
    const nx = rows[k + 1]; if (!nx) return;
    let a = 0, b = 0; link(row[0], nx[0]);
    while (a < row.length - 1 || b < nx.length - 1) {
      if (b >= nx.length - 1 || (a < row.length - 1 && row[a + 1].u <= nx[b + 1].u)) a++; else b++;
      link(row[a], nx[b]);
    }
  });
  // ink and enclosed space
  const cs = Math.max(0.6, S / 280);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; parts.forEach(({ bb }) => { x0 = Math.min(x0, bb[0]); y0 = Math.min(y0, bb[1]); x1 = Math.max(x1, bb[2]); y1 = Math.max(y1, bb[3]); });
  x0 -= 4 * cs; y0 -= 4 * cs; x1 += 4 * cs; y1 += 4 * cs;
  const W = Math.ceil((x1 - x0) / cs), H = Math.ceil((y1 - y0) / cs), N = W * H;
  const regions = [];
  if (!WEB_OPEN[r.kind]) {
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.setTransform(1 / cs, 0, 0, 1 / cs, -x0 / cs, -y0 / cs); cx.lineWidth = sw + 2 * cs; cx.lineCap = "round"; cx.lineJoin = "round";
    const pinks = parts.map((p) => { cx.clearRect(x0, y0, x1 - x0, y1 - y0); try { cx.stroke(new Path2D(p.d0)); } catch (e) { /* skip */ } const q = cx.getImageData(0, 0, W, H).data, m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = q[i * 4 + 3] > 40 ? 1 : 0; return m; });
    const ink = new Uint8Array(N); pinks.forEach((m) => { for (let i = 0; i < N; i++) if (m[i]) ink[i] = 1; });
    /** Does leaving out part `skip` open the space at `seed` into any other space (or the outside)? */
    /** Leaving out part `skip`: does the space at `seed` open to the outside (-1), into another space (its id), or stay shut (-2)? */
    const opensTo = (seed, skip, id) => {
      const wall = new Uint8Array(N); pinks.forEach((m, j) => { if (j !== skip) for (let i = 0; i < N; i++) if (m[i]) wall[i] = 1; });
      const seen = new Uint8Array(N), st2 = [seed]; seen[seed] = 1; let into = -2;
      while (st2.length) { const i = st2.pop(); if (!ink[i] && lab[i] !== id) { if (lab[i] === -1) return -1; if (lab[i] >= 0 && (into < 0 || regions[lab[i]].area > regions[into].area)) into = lab[i]; } const x = i % W, y = (i / W) | 0; for (const k of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (k >= 0 && !wall[k] && !seen[k]) { seen[k] = 1; st2.push(k); } }
      return into;
    };
    const lab = new Int32Array(N).fill(-2), st = [];
    const flood = (s0, id) => { lab[s0] = id; st.push(s0); let n = 0; while (st.length) { const i = st.pop(); n++; const x = i % W, y = (i / W) | 0; for (const k of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (k >= 0 && !ink[k] && lab[k] === -2) { lab[k] = id; st.push(k); } } return n; };
    for (let x = 0; x < W; x++) for (const y of [0, H - 1]) if (!ink[y * W + x] && lab[y * W + x] === -2) flood(y * W + x, -1);
    for (let y = 0; y < H; y++) for (const x of [0, W - 1]) /* v8 ignore next -- the first pass already reaches every edge cell; this pass is a guard */ if (!ink[y * W + x] && lab[y * W + x] === -2) flood(y * W + x, -1);
    for (let i = 0; i < N; i++) if (!ink[i] && lab[i] === -2) {
      const id = regions.length, n = flood(i, id);
      let sx = 0, sy = 0; for (let q = 0; q < N; q++) if (lab[q] === id) { sx += q % W; sy += (q / W) | 0; }
      regions.push({ id, area: n * cs * cs, parts: [], parent: -1, cx: x0 + (sx / n) * cs, cy: y0 + (sy / n) * cs });
    }
    // which parts close each region
    regions.forEach((rg) => {
      if (rg.area < (0.035 * S) ** 2) { rg.skip = true; rg.tiny = true; return; }
      const m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = lab[i] === rg.id ? 1 : 0;
      const dd = edt(m, W, H);
      const seed = lab.indexOf(rg.id);
      // the parts that close it: leaving one out lets the outside in (strokes inside it, like typed keys, do not count)
      const touch = [], nh = {};
      // the parts that close it to the outside; a space inside another (the bore in the top face, the lens in the
      // camera body) also clears once the space around it has closed (round 6)
      parts.forEach((p, j) => { const hits = p.samples.filter(([x, y]) => { const u = Math.round((x - x0) / cs), v = Math.round((y - y0) / cs); return u >= 0 && v >= 0 && u < W && v < H && dd[v * W + u] * cs < sw + 3 * cs; }).length; nh[j] = hits; if (hits >= 2) { touch.push(j); const to = opensTo(seed, j, rg.id); if (to === -1) rg.parts.push(j); else if (to >= 0 && (rg.parent < 0 || regions[to].area > regions[rg.parent].area)) rg.parent = to; } });
      // the clear space moves with the piece that closes most of it
      rg.main = (rg.parts.length ? rg.parts : touch).reduce((b, j) => (b < 0 || nh[j] > nh[b] ? j : b), -1);
      // closed by several parts at once (no single one opens it, like the saw's teeth or the camera's body):
      // it clears once every part around it is there
      if (!rg.parts.length) rg.parts = touch;
      // open frames, like the briefcase handle and the lock's shackle: the web shows through them
      /* v8 ignore next -- WEB_KEEP is empty in 0.1.0 */ if ((WEB_KEEP[r.kind] || []).some((j) => rg.parts.includes(j) || rg.main === j)) rg.skip = true;
      rg.ps = new Set([...rg.parts, rg.main]);
    });
    regions.forEach((rg) => { let q = rg, k = 0; while (q.parent >= 0 && k++ < 6) q = regions[q.parent]; rg.root = q.id; });
    // a web point on a line belongs to the space the line closes, so solid pieces hold no web at all
    const regionAt = (x, y) => {
      const u = Math.round((x - x0) / cs), v = Math.round((y - y0) / cs); if (u < 0 || v < 0 || u >= W || v >= H) return -1;
      let l = lab[v * W + u], tiny = l >= 0 && regions[l].tiny; if (l >= -1 && !tiny) return l >= 0 && !regions[l].skip ? l : -1;
      const rad = Math.ceil((sw / 2 + 3 * cs) / cs) * (tiny ? 3 : 1); let best = 1e9, bl = -1;
      for (let dv = -rad; dv <= rad; dv++) for (let du = -rad; du <= rad; du++) { const uu = u + du, vv = v + dv; if (uu < 0 || vv < 0 || uu >= W || vv >= H) continue; const q = lab[vv * W + uu]; if (q === -2 || (q >= 0 && regions[q].tiny)) continue; const d2 = du * du + dv * dv; if (d2 < best) { best = d2; bl = q; } }
      return bl >= 0 && !regions[bl].skip ? bl : -1;
    };
    r._regionAt = regionAt;
    nodes.forEach((n) => (n.reg = regionAt(n.x, n.y)));
    // (round 9) solids: each closed space plus the lines around it, as one shape that moves with its piece. Every
    // strand is cut where it meets a solid (worked out each frame), so no strand is ever seen inside or across one,
    // and where a strand meets a solid's outline it ends on it, as a point tied to the piece.
    const solid = new Int16Array(N).fill(-1), grow = Math.ceil((0.75 * sw + cs) / cs);
    // a space inside another (the CAD bore, the camera lens) is part of the outer solid, so when the inner piece
    // moves (the bore is pushed) there is never a gap in the solid where it was
    regions.forEach((rg) => {
      if (rg.skip || rg.root !== rg.id) return;
      const m = new Uint8Array(N); let any = 0;
      for (let i = 0; i < N; i++) { const l = lab[i]; if (l >= 0 && regions[l].root === rg.id && (l === rg.id || !regions[l].tiny)) { m[i] = 1; any = 1; } }
      /* v8 ignore next -- every kept root region has cells of its own */ if (!any) return;
      const dd = edt(m, W, H); let a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9;
      for (let i = 0; i < N; i++) if (dd[i] <= grow && solid[i] < 0) { solid[i] = rg.id; const x = i % W, y = (i / W) | 0; if (x < a0) a0 = x; if (x > a1) a1 = x; if (y < b0) b0 = y; if (y > b1) b1 = y; }
      rg.bb = [x0 + a0 * cs, y0 + b0 * cs, x0 + (a1 + 1) * cs, y0 + (b1 + 1) * cs];
    });
    // tiny holes (the keyhole, the window's buttons) belong to the solid around them
    for (let i = 0; i < N; i++) if (solid[i] < 0 && lab[i] >= 0 && regions[lab[i]].tiny) {
      const x = i % W, y = (i / W) | 0; let best = -1;
      for (let rr = 1; rr < 40 && best < 0; rr++) for (const [dx, dy] of [[rr, 0], [-rr, 0], [0, rr], [0, -rr]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && solid[yy * W + xx] >= 0) { best = solid[yy * W + xx]; break; } }
      if (best >= 0) solid[i] = best;
    }
    r._solid = { solid, x0, y0, cs, W, H };
    nodes.forEach((n) => { const u = Math.floor((n.x - x0) / cs), v = Math.floor((n.y - y0) / cs); n.sol = u >= 0 && v >= 0 && u < W && v < H ? solid[v * W + u] : -1; });
  }
  // anchors: points along every line where the web holds on and that weigh it down
  const anchors = [];
  parts.forEach((p, j) => {
    const diag = Math.hypot(p.bb[2] - p.bb[0], p.bb[3] - p.bb[1]);
    if (diag < 0.35 * g) { anchors.push({ j, t: 1, x: p.c[0], y: p.c[1] }); return; }
    let acc = 1e9; p.samples.forEach(([x, y], k, A) => { if (k) acc += Math.hypot(x - A[k - 1][0], y - A[k - 1][1]); if (acc >= 0.55 * g) { anchors.push({ j, t: k / (A.length - 1), x, y }); acc = 0; } });
  });
  // each anchor holds the nearest web point that is not in enclosed space (at most two anchors per point)
  const holds = [], used = new Map();
  anchors.forEach((a, k) => {
    const c = nodes.filter((n) => !(n.sol >= 0) && n.fade > 0.05 && n.tie > 0.3).map((n) => [n, (n.x - a.x) ** 2 + (n.y - a.y) ** 2]).filter(([, d]) => d < (0.8 * g) ** 2).sort((u, v) => u[1] - v[1]);
    for (const [n] of c) { const u = used.get(n) || 0; if (u < 2) { used.set(n, u + 1); holds.push([n, k]); break; } }
  });
  // each web point turns with the part it is nearest when that part turns (the 404 zero), fading with distance
  nodes.forEach((n) => { let bd = 1e18, bj = -1; anchors.forEach((a) => { const d = (a.x - n.x) ** 2 + (a.y - n.y) ** 2; if (d < bd) { bd = d; bj = a.j; } }); n.pj = bj; n.pf = Math.exp(-bd / (2 * (1.3 * g) ** 2)); });
  // drawing: one group under the subject; strands in color bands by distance, dots one by one
  const gW = svgEl("g", { class: "am-web" }), gL = svgEl("g", { fill: "none", "stroke-width": ew, "stroke-linecap": "round" }), gD = svgEl("g");
  gW.append(gL, gD);
  const first = parts[0].wrap || null; svg.insertBefore(gW, first);
  const BANDS = 14, LEV = [1, 0.84, 0.68, 0.52, 0.37, 0.23, 0.11];
  const paths = []; for (let b = 0; b < BANDS; b++) for (let l = 0; l < LEV.length; l++) { const e = svgEl("path"); gL.appendChild(e); paths.push(e); }
  nodes.forEach((n) => {
    n.band = Math.min(BANDS - 1, Math.floor(n.near * BANDS));
    n.el = svgEl("circle", { cx: f2(n.x), cy: f2(n.y), r: f2(r0 + (r1 - r0) * (0.55 + 0.45 * n.near)), fill: rgb(mixc(WEB_INK[0], WEB_INK[1], n.near)) });
    if (n.fade < 0.999) n.el.style.opacity = f2(n.fade);
    if (n.fade < 0.02) n.el.style.display = "none";
    gD.appendChild(n.el);
  });
  links.forEach((l) => {
    const near = (l[0].near + l[1].near) / 2; l.band = Math.min(BANDS - 1, Math.floor(near * BANDS)); l.fade = 1;
    // a strand that would cross a closed piece is cleared with it
    l.reg = -1; if (r._regionAt) for (const t of [0.25, 0.5, 0.75]) { const q = r._regionAt(l[0].x + (l[1].x - l[0].x) * t, l[0].y + (l[1].y - l[0].y) * t); if (q >= 0) { l.reg = q; break; } }
  });
  const grid = new Map(); nodes.forEach((n) => { const k2 = `${Math.floor(n.x / g)},${Math.floor(n.y / g)}`; if (!grid.has(k2)) grid.set(k2, []); grid.get(k2).push(n); });
  if (r.kind === "professional" && parts[3]) parts[3].samples.forEach(([x, y], k, A) => k % 3 === 0 && anchors.push({ j: 3, t: k / (A.length - 1), x, y, zone: 1 }));
  links.forEach((l) => (l.L0 = Math.hypot(l[1].x - l[0].x, l[1].y - l[0].y)));
  // colour by level: slate at rest on the edges, teal toward the centre, bright teal where the web is working
  const lvCol = (t, A) => rgb(t < 0.62 ? mixc(A[0], A[1], t / 0.62) : mixc(A[1], hex(ART.glowBright), (t - 0.62) / 0.38));
  const ink = [...Array(BANDS).keys()].map((b) => lvCol(b / (BANDS - 1), WEB_INK)), line = [...Array(BANDS).keys()].map((b) => lvCol(b / (BANDS - 1), WEB_LINE));
  // a hand-drawn wobble for each strand, fixed per strand (used by the sketched stroke style)
  links.forEach((l, i) => (l.wob = ((((i * 2654435761) >>> 0) % 1000) / 1000 - 0.5) * 0.05));
  // (round 8) the fade to the edge: full strength over most of the picture, falling off sharply over the last
  // sixth to nothing at the image's edge (worked out per point and per piece of strand; a mask was too slow)
  const edgeA = (t) => smooth(0.005, 0.165, Math.min(t, 1 - t));
  const fadeAt = (x, y) => edgeA((x - F[0]) / F[2]) * edgeA((y - F[1]) / F[3]);
  links.forEach((l) => (l.outer = l[0].rho > 0.6 || l[1].rho > 0.6));
  r.W = { r0, fadeAt, g, grid, RX, RY, nodes, links, anchors, holds, regions, paths, BANDS, LEV, gW, gL, ink, line, ew: +ew, sigma: 1.1 * g, skin: 0.55 * g, style: "" };
}

/** The loop sampled once: each anchor's place and presence, and each enclosed region's presence, over the loop. */
function webTable(r, mode, k) {
  const key = `${r.var}|${mode}|${k}`; if (r._wt && r._wt.key === key) return r._wt;
  const Wb = r.W, A = Wb.anchors, c = r._c, P = r.parts.length, R = r.R;
  const X = new Float32Array((WN + 1) * A.length), Y = new Float32Array((WN + 1) * A.length), M = new Float32Array((WN + 1) * A.length);
  const RG = Wb.regions.map(() => new Float32Array(WN + 1).fill(1)), TH = r.parts.map(() => new Float32Array(WN + 1));
  const PM = Wb.regions.map((rg) => (rg.main >= 0 ? new Float32Array((WN + 1) * 6) : null));
  const save = r.loop;
  for (let i = 0; i <= WN; i++) {
    r.loop = i / WN; const s = c && !c.cont ? SHAPE[c.shape](r.loop) : 0.5 * Math.sin(TAU * r.loop);
    const { G } = frame(r, s, mode, k);
    const pres = (j, t) => { const al = r.alpha && r.alpha[j] != null ? clamp01(r.alpha[j]) : 1, rv = r.reveal && r.reveal[j] != null ? r.reveal[j] : -1; return al * (rv < 0 ? 1 : smooth(-0.01, 0.05, rv - t)); };
    A.forEach((a, q) => {
      let x = a.x, y = a.y, m = 1;
      if (a.drawer != null) { const dm = (r._drawerM && r._drawerM[a.drawer]) || I; [x, y] = ap(dm, a.x, a.y); }
      else if (a.zone) { [x, y] = ap(r.zone ? r.zone.m : I, a.x, a.y); }
      else {
        const j = a.j, free = r.free && r.free.has(j), gm = free ? mul(r.base ? r.base[R + j] : I, (r.freeX && r.freeX[j]) || I) : G[R + j] || I, wp = !free && r.warp && r.warp[j];
        const z = wp ? wp(a.x, a.y) : [a.x, a.y]; [x, y] = ap(gm, z[0], z[1]); m = pres(j, a.t);
      }
      X[i * A.length + q] = x; Y[i * A.length + q] = y; M[i * A.length + q] = m;
    });
    Wb.regions.forEach((rg, q) => { RG[q][i] = rg.parts.length ? Math.min(...rg.parts.map((j) => pres(j, 1))) : 0; if (PM[q]) PM[q].set(r.zone && rg.cy < r.zone.band ? r.zone.m : r.free && r.free.has(rg.main) ? mul((r.base && r.base[R + rg.main]) || I, (r.freeX && r.freeX[rg.main]) || I) : G[R + rg.main] || I, i * 6); });
    r.parts.forEach((_, j) => {
      if (r.free && r.free.has(j)) { TH[j][i] = i ? TH[j][i - 1] * 0 : 0; return; }
      const m = G[R + j] || I, b = (r.base && r.base[R + j]) || I; let th = Math.atan2(m[1], m[0]) - Math.atan2(b[1], b[0]);
      /* v8 ignore next -- no 0.1.0 motion turns a part past half a turn between samples */ if (i) { const pv = TH[j][i - 1]; while (th - pv > Math.PI) th -= TAU; while (th - pv < -Math.PI) th += TAU; } TH[j][i] = th;
    });
  }
  r.loop = save;
  // a space inside another clears once the outer one has (twice, for spaces two deep)
  for (let it = 0; it < 2; it++) Wb.regions.forEach((rg, q) => { if (rg.parent >= 0) for (let i = 0; i <= WN; i++) RG[q][i] = Math.max(RG[q][i], RG[rg.parent][i]); });
  // how far each anchor ever moves, so each web point only looks at anchors that can reach it
  const mv = A.map((a, q) => { let m = 0; for (let i = 0; i <= WN; i++) m = Math.max(m, Math.hypot(X[i * A.length + q] - a.x, Y[i * A.length + q] - a.y)); return m; });
  const reach = 3 * Wb.sigma;
  const sk2 = 2 * Wb.skin * Wb.skin;
  Wb.nodes.forEach((n) => {
    n.nbr = []; n.sk = [];
    A.forEach((a, q) => {
      const d = Math.hypot(a.x - n.x, a.y - n.y);
      if (d < reach + mv[q]) n.nbr.push(q);
      // (round 5) the web is tied to the pieces: each point is carried by the line points near where it rests
      // pieces that travel far carry a wider patch of web, so it moves as one and stretches smoothly at its edge
      const sq = Math.min(2.4 * Wb.g, Wb.skin * (a.drawer != null ? 1.6 : 1) + 0.3 * mv[q]), K = Math.exp(-(d * d) / (2 * sq * sq)); if (K > 0.01 && mv[q] > 0.01) n.sk.push(q, K);
    });
  });
  r._wt = { key, X, Y, M, RG, TH, PM, periodic: !(c && c.head) };
  return r._wt;
}

/**
 * (round 7) How the strands are drawn, to try against the site's marker look:
 *   line   — clean thin lines (rounds 1 to 6)
 *   marker — a chisel marker: the same strand laid down across a 10-degree nib, so it is thick or thin by direction
 *   pencil — graphite: thin, grainy and a little broken
 *   sketch — drawn by hand: each strand bows a little and is gone over twice
 */
const WEB_STROKE = { v: "sketch" }; // Mark's pick, 2026-11-23 (round 7)
function webStyle(r, st) {
  const Wb = r.W; if (Wb.style === st) return; Wb.style = st;
  const gL = Wb.gL, svg = r.svg, ew = Wb.ew;
  Wb.uses?.forEach((u) => u.remove()); Wb.uses = [];
  gL.removeAttribute("filter"); gL.setAttribute("stroke-width", ew); gL.setAttribute("stroke-linecap", "round"); gL.style.opacity = "";
  if (!gL.id) gL.id = `amw${++webUid}`;
  const copy = (dx, dy, op) => { const u = svgEl("use", { href: `#${gL.id}`, transform: `translate(${f2(dx)} ${f2(dy)})` }); /* v8 ignore next -- every copy is drawn at full opacity today */ if (op < 1) u.setAttribute("opacity", op); gL.after(u); Wb.uses.push(u); };
  if (st === "marker") {
    // the icons' chisel nib, scaled to a strand: copies laid along a 45-degree nib about three strokes wide, so a
    // strand is broad across the nib and thin along it, and darker where the copies overlap (like marker ink)
    const sp = ew * 0.7, ux = Math.SQRT1_2, uy = -Math.SQRT1_2;
    gL.setAttribute("stroke-width", f2(ew * 1.05)); gL.setAttribute("stroke-linecap", "butt"); gL.style.opacity = "0.42";
    [-2, -1, 1, 2].forEach((t) => copy(ux * sp * t, uy * sp * t, 1));
    Wb.uses.forEach((u) => (u.style.opacity = "0.42"));
  } else if (st === "pencil") {
    let f = svg.querySelector("#amPencil");
    if (!f) {
      let defs = svg.querySelector("defs"); if (!defs) { defs = svgEl("defs"); svg.prepend(defs); }
      f = svgEl("filter", { id: "amPencil", x: "-2%", y: "-2%", width: "104%", height: "104%" });
      f.innerHTML = '<feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="d"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 1.75" result="g"/><feComposite in="d" in2="g" operator="in"/>';
      defs.appendChild(f);
    }
    gL.setAttribute("stroke-width", f2(ew * 1.25)); gL.setAttribute("filter", "url(#amPencil)");
  } else if (st === "sketch") {
    gL.setAttribute("stroke-width", f2(ew * 0.75));
    copy(ew * 0.9, ew * 0.55, 1);
  }
}

/** Render the web at the current phase. */
function renderWeb(r, mode, k, glow) {
  const Wb = r.W, tb = webTable(r, mode, k), A = Wb.anchors, nA = A.length, p = r.loop;
  webStyle(r, r.webStroke || WEB_STROKE.v);
  // elastic response: each anchor's place, presence and each region's presence, filtered over the loop
  const fx = new Float32Array(nA), fy = new Float32Array(nA), fm = new Float32Array(nA), rg = Wb.regions.map(() => 0), th = r.parts.map(() => 0);
  const idx = (q) => { let v = tb.periodic ? ((q % 1) + 1) % 1 : clamp01(q); const x = v * WN, i = Math.min(WN - 1, Math.floor(x)); return [i, x - i]; };
  for (const [lag, w] of WEB_KERNEL) {
    const [i, f] = idx(p - lag), o0 = i * nA, o1 = (i + 1) * nA;
    for (let q = 0; q < nA; q++) {
      fx[q] += w * (tb.X[o0 + q] * (1 - f) + tb.X[o1 + q] * f); fy[q] += w * (tb.Y[o0 + q] * (1 - f) + tb.Y[o1 + q] * f); fm[q] += w * (tb.M[o0 + q] * (1 - f) + tb.M[o1 + q] * f);
    }
    Wb.regions.forEach((_, q) => (rg[q] += w * (tb.RG[q][i] * (1 - f) + tb.RG[q][i + 1] * f)));
    tb.TH.forEach((a, j) => (th[j] += w * (a[i] * (1 - f) + a[i + 1] * f)));
  }
  const [ci, cf] = idx(p);
  // where each clear space is now: map a point back through its piece's current move and look it up at rest
  const RA = r._regionAt, live = RA ? Wb.regions.map((rg, q) => { if (rg.skip || !rg.bb) return null; /* v8 ignore next -- every kept region has its move table */ if (!tb.PM[q]) return I; const m = [0, 1, 2, 3, 4, 5].map((e) => tb.PM[q][ci * 6 + e] * (1 - cf) + tb.PM[q][(ci + 1) * 6 + e] * cf); return isI(m) ? I : inv(m); }) : [];
  /* v8 ignore next -- an unused helper, kept as delivered (listed for a tidy-up) */ const regNow = (x, y) => { for (let q = 0; q < live.length; q++) { const m = live[q]; if (!m) continue; const [u, v] = m === I ? [x, y] : ap(m, x, y); if (RA(u, v) === q) return q; } return -1; };
  // (round 9) solids now: each closed piece's current move, its box where it is now, and how present it is
  const SO = r._solid, act = [];
  if (SO) Wb.regions.forEach((rgn, q) => {
    const im = live[q], a = clamp01(rg[q]); if (!im || a < 0.003 || !rgn.bb) return;
    const m = im === I ? I : inv(im), [b0, b1, b2, b3] = rgn.bb, pad = Wb.ew * 2;
    const cs4 = [ap(m, b0, b1), ap(m, b2, b1), ap(m, b2, b3), ap(m, b0, b3)];
    act.push({ q, im, m, a, bx0: Math.min(...cs4.map((c) => c[0])) - pad, by0: Math.min(...cs4.map((c) => c[1])) - pad, bx1: Math.max(...cs4.map((c) => c[0])) + pad, by1: Math.max(...cs4.map((c) => c[1])) + pad });
  });
  /** How solid the picture is at (x, y) right now: 0 = open web, 1 = inside a closed piece that is fully there. */
  const solidAt = (x, y) => {
    let best = 0;
    for (const s of act) {
      if (x < s.bx0 || x > s.bx1 || y < s.by0 || y > s.by1 || s.a <= best) continue;
      const [u0, v0] = s.im === I ? [x, y] : ap(s.im, x, y), u = Math.floor((u0 - SO.x0) / SO.cs), v = Math.floor((v0 - SO.y0) / SO.cs);
      if (u >= 0 && v >= 0 && u < SO.W && v < SO.H && SO.solid[v * SO.W + u] === s.q) best = s.a;
    }
    return best;
  };
  const nearSolid = (x0_, y0_, x1_, y1_) => { for (const s of act) if (!(x1_ < s.bx0 || x0_ > s.bx1 || y1_ < s.by0 || y0_ > s.by1)) return true; return false; };
  const cx = (q) => tb.X[ci * nA + q] * (1 - cf) + tb.X[(ci + 1) * nA + q] * cf, cy = (q) => tb.Y[ci * nA + q] * (1 - cf) + tb.Y[(ci + 1) * nA + q] * cf;
  // the weight: each present anchor pulls nearby web toward it (a well), strongest close by
  const s2 = 2 * Wb.sigma * Wb.sigma, STR = 0.75, cap = 0.85 * Wb.g, gg = Wb.g;
  // (round 6) how hard each line point is working right now: how far the web's elastic answer lags behind it
  // (motion) and how much it has just arrived or left (presence), in web spacings
  const lag = new Float32Array(nA);
  const mNow = new Float32Array(nA);
  for (let q = 0; q < nA; q++) { const mN = tb.M[ci * nA + q] * (1 - cf) + tb.M[(ci + 1) * nA + q] * cf; mNow[q] = mN; lag[q] = Math.hypot(fx[q] - cx(q), fy[q] - cy(q)) / gg + 0.8 * Math.abs(fm[q] - mN); }
  // (round 6) the colour ring: a smooth ring runs in from the edge each loop and the web settles to its resting
  // gradient behind it; played once at the top of a page, the web fills in with colour from the edge inward
  const u = p || 0, front = 1.2 - 1.45 * u, env = Math.sin(Math.PI * clamp01(u)) ** 0.6;
  const ringAt = (rho) => 0.42 * Math.exp(-((rho - front) ** 2) / 0.018) * env;
  const settle = (rho) => (tb.periodic ? 1 : 0.3 + 0.7 * smooth(front - 0.04, front + 0.16, rho));
  for (const n of Wb.nodes) {
    if (n.edge) { n.lv = 0; continue; } // on the edge: pinned in place
    let sx = 0, sy = 0, sk = 0, bx = n.x, by = n.y, dyn = 0;
    // carried: the points of the lines near this web point drag it along as they move (and turn), so the web
    // stays fixed to each piece and stretches between pieces and the still web around them
    if (n.sk.length && !NO_CARRY[r.kind]) {
      let wx = 0, wy = 0, wk = 0, km = 0;
      // (round 7) carried by where the line is now, not its elastic answer, so the web is fixed to the piece
      // (a humming saw shakes the web it holds); the stretch around it is still elastic
      for (let t = 0; t < n.sk.length; t += 2) { const q = n.sk[t], K = n.sk[t + 1] * clamp01(mNow[q]); wx += K * (cx(q) - A[q].x); wy += K * (cy(q) - A[q].y); wk += K; if (K > km) km = K; dyn += n.sk[t + 1] * lag[q]; }
      // follows the average move of the line points around it, fully when it sits on the line, less further off
      if (wk > 1e-6) { bx += (wx / wk) * km; by += (wy / wk) * km; }
    }
    let dl = 0;
    for (const q of n.nbr) { const dx = fx[q] - bx, dy = fy[q] - by, K = Math.exp(-(dx * dx + dy * dy) / s2), m = Math.max(0, fm[q]); sx += m * K * dx; sy += m * K * dy; sk += K; dl += K * lag[q]; }
    let ux = 0, uy = 0; if (sk > 0) { ux = (STR * sx) / (1.2 + sk); uy = (STR * sy) / (1.2 + sk); }
    const L = Math.hypot(ux, uy); if (L > cap) { ux *= cap / L; uy *= cap / L; }
    // (round 7) tied down along the frame's edge: the web is pulled from there and the edge never moves
    let nx = n.x + (bx - n.x + ux) * n.tie, ny = n.y + (by - n.y + uy) * n.tie;
    // (round 9) a web point inside a closed piece at rest is part of that piece: it moves rigidly with it
    if (n.sol >= 0 && live[n.sol]) { const im = live[n.sol]; if (im !== I) { const m = inv(im); [nx, ny] = ap(m, n.x, n.y); } else { nx = n.x; ny = n.y; } }
    n.in = act.length ? solidAt(nx, ny) : 0; n.hide = 1 - n.in;
    if (Math.abs(nx - n.px) > 0.02 || Math.abs(ny - n.py) > 0.02) { n.el.setAttribute("cx", f2(nx)); n.el.setAttribute("cy", f2(ny)); }
    n.px = nx; n.py = ny;
    // stress at this point: holding the weight (how far it is pulled) plus the elastic work going on around it
    n.st = Math.min(0.55, 0.5 * (Math.hypot(ux, uy) / cap)) + Math.min(0.65, 1.1 * (dyn + dl / Math.max(1, sk)));
    n.lv = (0.16 + 0.6 * n.near) * settle(n.rho) + ringAt(n.rho) + n.st;
    const lev = Math.max(0, Math.min(Wb.BANDS - 1, Math.round(Math.min(1, n.lv) * (Wb.BANDS - 1))));
    if (lev !== n.lev) { n.el.setAttribute("fill", Wb.ink[lev]); n.lev = lev; }
    n.fa = Wb.fadeAt(nx, ny);
    const op = n.fa * n.fade * n.hide * (0.8 + 0.2 * Math.min(1, n.lv));
    if (n.op === undefined || Math.abs(op - n.op) > 0.01 || (op < 0.01) !== (n.op < 0.01)) { n.el.style.opacity = op < 0.999 ? f2(op) : ""; n.el.style.display = op < 0.01 ? "none" : ""; n.op = op; }
  }
  // strands, grouped by colour level (resting gradient + ring + stress) and by how far they have faded
  const B = Wb.BANDS, LV = Wb.LEV.length, d = Wb.paths.map(() => []);
  const put = (lv, f, s) => { if (f < 0.04) return; const b = Math.max(0, Math.min(B - 1, Math.round(Math.min(1, lv) * (B - 1)))), l = Math.min(LV - 1, Math.max(0, Math.round((1 - f) / 0.15))); d[b * LV + l].push(s); };
  const sk = Wb.style === "sketch", ties = [];
  /** (round 9) a strand near a closed piece, cut where it meets it: the parts outside are drawn, the parts inside
   *  fade out as the piece arrives, and each place it meets the outline becomes a point tied to the piece. */
  const cutStrand = (l, a, b, lv, skt) => {
    const dx = b.px - a.px, dy = b.py - a.py, qx = a.px + dx / 2 - (skt ? dy * l.wob : 0), qy = a.py + dy / 2 + (skt ? dx * l.wob : 0);
    const at = (t) => { const w = 1 - t; return [w * w * a.px + 2 * w * t * qx + t * t * b.px, w * w * a.py + 2 * w * t * qy + t * t * b.py]; };
    const n = Math.max(6, Math.min(40, Math.ceil(Math.hypot(dx, dy) / (2 * SO.cs))));
    const ts = [0], ss = [solidAt(...at(0))];
    for (let i = 1; i <= n; i++) {
      const t = i / n, sv = solidAt(...at(t)), prev = ss[ss.length - 1];
      if ((sv > 0) !== (prev > 0)) { // find the outline between the two samples
        let lo = ts[ts.length - 1], hi = t; for (let k = 0; k < 5; k++) { const mid = (lo + hi) / 2; if ((solidAt(...at(mid)) > 0) === (prev > 0)) lo = mid; else hi = mid; }
        const tb_ = (lo + hi) / 2; ts.push(tb_); ss.push(-1); // -1 marks a crossing
      }
      ts.push(t); ss.push(sv);
    }
    // walk the pieces between crossings
    let st = 0;
    for (let i = 1; i < ts.length; i++) {
      if (ss[i] !== -1 && i < ts.length - 1) continue;
      const seg_ = ts.slice(st, i + 1), inside = Math.max(0, ...ss.slice(st, i + 1).filter((v) => v > 0)), fa = 1 - inside;
      if (fa > 0.04) {
        const pts = seg_.map(at), mid = at((seg_[0] + seg_[seg_.length - 1]) / 2);
        put(lv, fa * Wb.fadeAt(mid[0], mid[1]), "M" + pts.map((q) => `${f2(q[0])} ${f2(q[1])}`).join("L"));
      }
      if (ss[i] === -1) { const c = at(ts[i]), nb = Math.max(ss[i - 1] || 0, ss[i + 1] || 0); if (nb > 0.5) ties.push(c[0], c[1], nb * Wb.fadeAt(c[0], c[1])); }
      st = i;
    }
  };
  for (const l of Wb.links) {
    /* v8 ignore next -- every link's fade is 1 in 0.1.0 */ if (l.fade < 0.04) continue;
    const [a, b] = l;
    const hl = 1;
    // a stretched strand carries more of the load, so it colours in
    const dx = b.px - a.px, dy = b.py - a.py, strain = Math.max(0, Math.hypot(dx, dy) / l.L0 - 1);
    const lv = (a.lv + b.lv) / 2 + Math.min(0.5, 1.6 * strain);
    if (act.length && nearSolid(Math.min(a.px, b.px), Math.min(a.py, b.py), Math.max(a.px, b.px), Math.max(a.py, b.py))) { cutStrand(l, a, b, lv, sk); continue; }
    if (l.outer) {
      // toward the edge: drawn in four pieces, each as faint as the fade where it lies
      const qx = a.px + dx / 2 - (sk ? dy * l.wob : 0), qy = a.py + dy / 2 + (sk ? dx * l.wob : 0);
      let x0 = a.px, y0 = a.py;
      for (let t = 1; t <= 4; t++) { const u = t / 4, w = 1 - u, x1 = w * w * a.px + 2 * w * u * qx + u * u * b.px, y1 = w * w * a.py + 2 * w * u * qy + u * u * b.py; put(lv, hl * Wb.fadeAt((x0 + x1) / 2, (y0 + y1) / 2), `M${f2(x0)} ${f2(y0)}L${f2(x1)} ${f2(y1)}`); x0 = x1; y0 = y1; }
      continue;
    }
    put(lv, hl * l.fade, sk ? `M${f2(a.px)} ${f2(a.py)}Q${f2(a.px + dx / 2 - dy * l.wob)} ${f2(a.py + dy / 2 + dx * l.wob)} ${f2(b.px)} ${f2(b.py)}` : `M${f2(a.px)} ${f2(a.py)}L${f2(b.px)} ${f2(b.py)}`);
  }
  // strands catch on along every line: each point of a line holds the web points near where it is now, more
  // faintly the further away they are, so a moving piece hands its hold from point to point without a jump
  const R1 = 0.45 * gg, R0 = 0.2 * gg;
  for (let q = 0; q < nA; q++) {
    const m = clamp01(fm[q]); if (m < 0.02) continue;
    const ax = cx(q), ay = cy(q), ci0 = Math.floor(ax / gg), cj0 = Math.floor(ay / gg);
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) {
      const cell = Wb.grid.get(`${ci0 + di},${cj0 + dj}`); if (!cell) continue;
      for (const n of cell) {
        if (n.hide < 0.02) continue; const dd = Math.hypot(n.px - ax, n.py - ay); if (dd > R1) continue;
        // (round 9) faded smoothly (no popping) where it would cross a closed piece
        const sb = act.length ? Math.max(solidAt((n.px + ax) / 2, (n.py + ay) / 2), solidAt(n.px + (ax - n.px) * 0.7, n.py + (ay - n.py) * 0.7)) : 0; if (sb > 0.97) continue;
        const o = (1 - smooth(R0, R1, dd)) * n.hide * (1 - sb) * n.fade * (n.fa ?? 1); if (o < 0.04) continue;
        put(n.lv + 0.15 + Math.min(0.4, lag[q]), o, `M${f2(n.px)} ${f2(n.py)}L${f2(n.px + (ax - n.px) * m)} ${f2(n.py + (ay - n.py) * m)}`);
      }
    }
  }
  if (!Wb.tieEl) { Wb.tieEl = svgEl("path", { fill: Wb.ink[Wb.BANDS - 4] }); Wb.gW.appendChild(Wb.tieEl); }
  { const rr = Wb.r0 * 0.9; let dts = ""; for (let i = 0; i < ties.length; i += 3) if (ties[i + 2] > 0.2) dts += `M${f2(ties[i] - rr)} ${f2(ties[i + 1])}a${f2(rr)} ${f2(rr)} 0 1 0 ${f2(2 * rr)} 0a${f2(rr)} ${f2(rr)} 0 1 0 ${f2(-2 * rr)} 0`; Wb.tieEl.setAttribute("d", dts); }
  for (let b = 0; b < B; b++) {
    const t = b / (B - 1);
    for (let l = 0; l < LV; l++) { const e = Wb.paths[b * LV + l]; e.setAttribute("d", d[b * LV + l].join("")); e.setAttribute("stroke", Wb.line[b]); e.setAttribute("stroke-opacity", f2((0.18 + 0.74 * t) * Wb.LEV[l])); }
  }
}

/* ---------------- motion per mode ---------------- */
function frame(r, s, mode, k) {
  const { R, C, S, parts } = r, a = Math.abs(s);
  const G = new Array(R + parts.length).fill(I);
  r.zone = null; r.warp = null; r.tint = null; r.dash = null; r.reveal = null; r.alpha = null; r.ptint = null; r.free = null; r.freeX = null; r.base = null; r.animating = false; r.extras.forEach((e) => (e.style.display = "none")); let glow = null;
  const drift = (amt) => {
    const A = S * 0.11 * k * amt;
    for (let i = 0; i < R; i++) { const far = 1 - i / Math.max(1, R - 1); G[i] = T(0, -s * A * (0.15 + 0.85 * far)); }
    for (let j = 0; j < parts.length; j++) G[R + j] = T(0, s * A * 0.35);
  };
  if (mode === "drift") drift(1);
  else if (mode === "parts" || mode === "combo") {
    drift(0.4);
    const key = PARTS[r.kind] ? r.kind : COVER_KIND[r.kind];
    const ms = PARTS[key] ? PARTS[key](r, s, a, k) : {};
    r.base = G.slice();
    for (const [j, m] of Object.entries(ms)) if (G[R + +j]) G[R + +j] = mul(G[R + +j], m);
  } else if (mode === "apart") {
    const e = smooth(0, 0.85, a) * k;
    for (let i = 0; i < R; i++) { const far = 1 - i / Math.max(1, R - 1), z = 1 + e * (0.03 + 0.07 * far); G[i] = Sc(z, z, C); }
    parts.forEach((p, j) => {
      let vx = p.c[0] - C[0], vy = p.c[1] - C[1]; const L = Math.hypot(vx, vy);
      if (L < S * 0.04) { vx = 0; vy = -1; } else { vx /= L; vy /= L; }
      const d = e * (S * 0.05 + L * 0.22), turn = (j % 2 ? 1 : -1) * e * 5;
      G[R + j] = mul(T(vx * d, vy * d), Rot(turn, p.c));
    });
  }
  if (mode === "signal" || mode === "combo") {
    // one pulse runs inward per loop and is gone at both ends, so the still shows at p = 0 and p = 1
    const u = r.loop != null ? r.loop : 0, front = u * (R + 4) - 1.5, env = Math.sin(Math.PI * u) ** 0.5;
    glow = (i) => Math.exp(-((i - front) ** 2) / 1.4) * env;
  }
  return { G, glow };
}

function apply(r, s, mode, k) {
  const sig = `${mode}|${k}|${s.toFixed(4)}|${r.loop == null ? "" : r.loop.toFixed(4)}|${r.var}`;
  if (sig === r.lastSig && !r.animating) return; r.lastSig = sig;
  if (r.W) webTable(r, mode, k); // before frame(): the first call samples the loop
  const { G, glow } = frame(r, s, mode, k);
  const { R, parts } = r;
  if (!r.W) r.rings.forEach((g, i) => {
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
    if (pj >= 0 && r.free && r.free.has(pj)) { const b = ap(r.base[n.g], n.x, n.y); n.fx = b[0]; n.fy = b[1]; n.isFree = true; } else n.isFree = false;
    if (pj >= 0 && n.el) { const rv = r.reveal && r.reveal[pj]; const t = rv != null ? (n.t > rv + 0.004 ? -r.revealHide : rv < 1 ? Math.max(0, 1 - (rv - n.t) / 0.07) : 0) : r.tint ? r.tint(n) : 0; if (t > 0.01) { n.el.style.fill = `color-mix(in srgb, ${ART.glowSoft} ${Math.round(t * 100)}%, currentColor)`; n.el.style.opacity = ""; n.tinted = true; } else if (t < -0.01) { n.el.style.fill = ""; n.el.style.opacity = String(Math.max(0, 1 + t * 0.85)); n.tinted = true; } else if (n.tinted) { n.el.style.fill = ""; n.el.style.opacity = ""; n.tinted = false; } }
  }
  const still = G.every(isI) && !r.warp && !r.dash && !r.reveal;
  if (r.W) {
    const wglow = mode === "combo" || mode === "signal" ? /* v8 ignore next -- renderWeb does not use the glow yet */ (rho) => { const u = r.loop || 0, front = 1.15 - 1.35 * u; return Math.exp(-((rho - front) ** 2) / 0.012) * Math.sin(Math.PI * u) ** 0.5 * 0.8; } : null;
    renderWeb(r, mode, k, wglow);
    return;
  }
  r.edges.forEach((e, i) => {
    e.el.setAttribute("d", still ? e.d0 : e.segs.map(([p, q]) => { const x = p.g !== q.g; const a = x && p.isFree ? [p.fx, p.fy] : [p.px, p.py], b = x && q.isFree ? [q.fx, q.fy] : [q.px, q.py]; return `M${f2(a[0])} ${f2(a[1])}L${f2(b[0])} ${f2(b[1])}`; }).join(""));
    if (glow) { const w = Math.max(glow(i), glow(i - 1) * 0.6); e.el.setAttribute("stroke", w > 0.02 ? mix(hex(e.stroke), GLOW, Math.min(1, w)) : e.stroke); e.el.setAttribute("stroke-opacity", String(e.so + w * 0.45)); }
    else { e.el.setAttribute("stroke", e.stroke); e.el.setAttribute("stroke-opacity", String(e.so)); }
  });
}

/* ---------------- driver ---------------- */
const DUR = 3200;   // ms for the one cycle that page-top art plays on load
const CYCLE = 1400; // px of scrolling per loop for every other picture
const loopsOf = (kind) => LOOPS[kind] || LOOPS[COVER_KIND[kind]] || null;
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
const items = [];
const mode = () => (rm.matches ? "none" : MODE);
const io = new IntersectionObserver((es) => es.forEach((e) => { const it = items.find((i) => i.host === e.target); if (it) it.vis = e.isIntersecting; }), { rootMargin: "120px 0px" });
let raf = 0, lastY = scrollY;
function tick(now) {
  raf = 0; let busy = false;
  for (const it of items) {
    if (!it.host.isConnected) continue;
    if (rm.matches) { pose(it.r, it.once ? 1 : 0, it.id, K, mode(), it.once); continue; }
    if (it.once) {
      if (it.done) continue;
      if (!it.start) it.start = now;
      const p = Math.min(1, (now - it.start) / DUR);
      if (p >= 1) it.done = true; else busy = true;
      if (it.vis) pose(it.r, p, it.id, K, mode(), true);
      continue;
    }
    if (!it.vis) { it.cur = it.ph; continue; }
    const d = it.ph - it.cur;
    it.cur = Math.abs(d) < 0.0004 ? it.ph : it.cur + d * 0.16;
    if (it.cur !== it.ph) busy = true;
    pose(it.r, it.cur, it.id);
  }
  if (busy) raf = requestAnimationFrame(tick);
}
const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
function onScroll() {
  const dy = scrollY - lastY; lastY = scrollY;
  if (dy) for (const it of items) if (!it.once) it.ph += dy / CYCLE;
  kick();
}

function attach(host, svg, kind, view, once, id) {
  const r = rig(svg, "x/" + kind); r.view = view;
  const it = { host, r, view, once, id: id || (once && HEAD_PICK[kind]) || PICK[kind] || "A", ph: 0, cur: 0, vis: true, start: 0, done: false };
  items.push(it); io.observe(host);
  pose(r, once ? 0 : 0, it.id, K, mode(), once); kick();
}
async function setup(el) {
  if (el.dataset.artMotionReady) return; el.dataset.artMotionReady = "1";
  const kind = el.dataset.artMotion, view = el.dataset.artMotionView || "tile", id = el.dataset.artMotionLoop;
  if (el.tagName === "IMG") {
    const text = await (await fetch(el.currentSrc || el.src)).text();
    const svg = toSvg(text, view);
    svg.setAttribute("class", el.getAttribute("class") || "");
    if (/\bpos-right\b/.test(svg.getAttribute("class"))) svg.setAttribute("preserveAspectRatio", "xMaxYMid slice");
    el.replaceWith(svg);
    attach(svg.parentElement, svg, kind, view, /\bedge-art\b/.test(svg.getAttribute("class")), id);
  } else {
    const svg = el.querySelector("svg"); if (svg) attach(el, svg, kind, view, view === "page", id);
  }
}
function init(root = document) { root.querySelectorAll("[data-art-motion]").forEach(setup); }
addEventListener("scroll", onScroll, { passive: true });
addEventListener("resize", kick);
rm.addEventListener?.("change", () => { items.forEach((it) => { it.r.lastSig = ""; pose(it.r, it.once ? 1 : 0, it.id, K, mode(), it.once); }); });
window.ArtMotion = { init, rig, toSvg, pose, LOOPS, PICK, HEAD_PICK, WEB_STROKE, restyle: (st) => { WEB_STROKE.v = st; items.forEach((it) => { it.r.lastSig = ""; it.r.animating = true; }); kick(); } };
/* v8 ignore next -- the site loads the runtime after the page has loaded */ if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => init()); else init();
})();
