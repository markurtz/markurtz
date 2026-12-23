// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * art-motion.js: rigs every page-art picture into its parts, so the page art (art-page.js) can draw them with the
 * marker and each subject's own motion (window.ART_MOT, in its subj/ script) can move them.
 *
 * API: ArtMotion.rig(svg) splits a picture into one wrapper per part (its marker copies and its ink dots) and
 * returns them with each part's samples, box and center.
 */

(() => {
  "use strict";
  const SVGNS = "http://www.w3.org/2000/svg";

  function samplePath(p) {
    const L = p.getTotalLength(),
      n = Math.max(16, Math.min(420, Math.round(L / 3)));
    const out = [];
    for (let i = 0; i <= n; i++) {
      const q = p.getPointAtLength((L * i) / n);
      out.push([q.x, q.y]);
    }
    return out;
  }

  /* Every picture is one outline group (the marker strokes) and, except the monogram, one group of ink dots. */
  function rig(svg) {
    let outline = null,
      subDots = null;
    for (const el of svg.children) {
      if (el.tagName === "g" && el.getAttribute("stroke")) outline = el;
      else if (el.tagName === "g" && outline) subDots = el;
    }
    // the monogram has no joint dots (Mark, 2026-11-23); give it an empty dot group so it rigs like the others
    if (!subDots) {
      subDots = document.createElementNS(SVGNS, "g");
      subDots.setAttribute("fill", outline.getAttribute("stroke") || "currentColor");
      svg.appendChild(subDots);
    }

    // subject parts: one per distinct outline path, holding its own dots. Since the J1 marker style (2026-11-23)
    // each part is drawn as several offset copies of one path (copy-major: copy i of part k is child i*N+k).
    const all = [...outline.children];
    const ds = [];
    for (const el of all) {
      const d = el.getAttribute("d");
      if (ds.includes(d)) break;
      ds.push(d);
    }
    const N = ds.length;
    const parts = all.slice(0, N).map((p, j) => {
      const s = samplePath(p);
      let x0 = 1e9,
        y0 = 1e9,
        x1 = -1e9,
        y1 = -1e9;
      for (const [x, y] of s) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      const copies = all.filter((_, i) => i % N === j);
      return {
        j,
        path: p,
        copies,
        samples: s,
        bb: [x0, y0, x1, y1],
        c: [(x0 + x1) / 2, (y0 + y1) / 2],
        dots: [],
        d0: p.getAttribute("d"),
        setD: (d) => copies.forEach((c) => c.setAttribute("d", d)),
      };
    });
    let sx0 = 1e9,
      sy0 = 1e9,
      sx1 = -1e9,
      sy1 = -1e9;
    parts.forEach(({ bb }) => {
      sx0 = Math.min(sx0, bb[0]);
      sy0 = Math.min(sy0, bb[1]);
      sx1 = Math.max(sx1, bb[2]);
      sy1 = Math.max(sy1, bb[3]);
    });
    const C = [(sx0 + sx1) / 2, (sy0 + sy1) / 2],
      S = Math.max(sx1 - sx0, sy1 - sy0);
    // each ink dot belongs to the part whose line passes nearest; t is how far along that line it sits
    for (const c of [...subDots.children]) {
      const x = +c.getAttribute("cx"),
        y = +c.getAttribute("cy");
      let best = 0,
        bd = 1e9,
        bt = 0;
      parts.forEach((p, j) =>
        p.samples.forEach(([sx, sy], k) => {
          const d = (sx - x) ** 2 + (sy - y) ** 2;
          if (d < bd) {
            bd = d;
            best = j;
            bt = k / (p.samples.length - 1);
          }
        }),
      );
      parts[best].dots.push({ x, y, el: c, t: bt });
    }
    const lastDot = svg.querySelector("g[fill] circle:last-child");
    // rebuild the subject as one wrapper per part: outline path + its dots
    const oAttrs = [...outline.attributes],
      dFill = subDots.getAttribute("fill");
    parts.forEach((p) => {
      const w = document.createElementNS(SVGNS, "g"),
        o = document.createElementNS(SVGNS, "g"),
        d = document.createElementNS(SVGNS, "g");
      oAttrs.forEach((a) => o.setAttribute(a.name, a.value));
      d.setAttribute("fill", dFill);
      p.copies.forEach((c) => o.appendChild(c));
      p.dots.forEach((n) => d.appendChild(n.el));
      w.append(o, d);
      svg.appendChild(w);
      p.wrap = w;
      p.og = o;
      p.dg = d;
    });
    outline.remove();
    subDots.remove();
    const dot = parts[0].dots[0]?.el ?? lastDot;
    const copyT = parts[0].copies.map((c) => c.getAttribute("transform") || "");
    const out = {
      svg,
      parts,
      C,
      S,
      copyT,
      oAttrs,
      dFill,
      dotR: +(dot?.getAttribute("r") ?? 2),
      extras: [],
    };
    // what a motion adds (a flash, a lid line) goes here: above the picture, below what the page art adds
    out.end = svg.appendChild(document.createComment(""));
    return out;
  }

  window.ArtMotion = { rig };
})();
