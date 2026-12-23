// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/* page-art.js: the approved page art (Mark, 2026-11-24, build six).
   One teal marker tip draws a smooth line in from the left, draws the icon, leaves to the right, the icon works,
   then everything undraws left to right. Every picture loops in exactly 6 s. Background = shared field (field2.js).
   Needs: field2.js, subjects.js (window.SUBJ, SUBJ_VB), art-motion.js (window.ArtMotion), page-art.css.
   Markup:  <div class="page-art" data-page-art="software"></div>
     data-page-art-mode="loop" (default; page tops, edge pages) | "hover" (cards: one pass when pointed at or focused)
     data-page-art-aspect="2" (header, default) | "1.6667" (card 5:3)
   API: PageArt.init(root=document), PageArt.mount(el, subject), PageArt.MOTIF (subject -> motif), PageArt.LOOP (ms).
   The drawing is decoration, like the still it replaces (alt=""), so it is hidden from screen readers.
   A host that has left the page before it is set up is skipped.
   prefers-reduced-motion shows the finished still (the site does not load this script at all then). */
(function () {
  "use strict";
  if (window.PageArt) return;
  function oops(x) {
    try {
      console.error("[page-art]", x);
    } catch (_) {}
  }
  const GROUPS = [
    {
      n: "Professional",
      motif: "gantt",
      mn: "Gantt bars",
      ks: [
        "professional",
        "software",
        "research",
        "speaking",
        "paper-curve",
        "paper-columns",
        "paper-journal",
        "patent-gear",
        "patent-bulb",
        "patent-diagram",
        "talk-podium",
        "talk-mic",
        "talk-audience",
        "sw-install",
        "sw-package",
        "sw-branch",
      ],
    },
    {
      n: "Lab",
      motif: "ruler",
      mn: "Ruler",
      ks: [
        "lab",
        "projects",
        "recipes",
        "rec-pot",
        "mn-carve",
        "mn-burger",
        "sd-sheet",
        "sd-mash",
        "sd-col",
        "br-loaf",
        "br-bowl",
        "br-bag",
        "sc-jar",
        "sc-blend",
        "sc-ladle",
        "st-dip",
        "st-skew",
        "st-tart",
        "sl-bowl",
        "sl-bottle",
        "sl-spin",
        "dr-shaker",
        "dr-glass",
        "dr-pour",
        "bk-skillet",
        "bk-toast",
        "bk-pancake",
        "ds-cake",
        "ds-pipe",
        "ds-cone",
        "experiments",
        "ww-plane",
        "ww-clamp",
        "ww-chisel",
        "p3-printer",
        "p3-part",
        "p3-spool",
        "el-board",
        "el-breadboard",
        "el-scope",
        "ex-magnet",
        "ex-plot",
        "ex-cradle",
        "proj-plan",
        "proj-box",
        "proj-bracket",
      ],
    },
    {
      n: "Studio",
      motif: "focus",
      mn: "Focus marks",
      ks: [
        "studio",
        "ph-frame",
        "ph-instant",
        "ph-view",
        "alb-stack",
        "alb-sea",
        "alb-city",
        "film-play",
        "film-phone",
        "film-cap",
      ],
    },
    {
      n: "General",
      motif: "dashdot",
      mn: "Dashes and dots",
      ks: [
        "home",
        "about",
        "blog",
        "404",
        "link-expired",
        "clients-sign-in",
        "toolkit",
        "post-text",
        "post-photo",
        "post-code",
        "xp-flow",
        "xp-book",
        "xp-puzzle",
        "nt-check",
        "nt-high",
        "nt-tape",
      ],
    },
  ];
  /* every picture tells its own small story: each subject's script brings its settings and its motion, MOT[k](stage,
   phase, q, e), in window.ART_MOT. Settings: which pieces the marker leaves to the motion (skip), how long the motion may
   run (max), points the picture reaches while it moves (env, so field rows stop around them), and where the marker
   comes in and leaves (jin, jout, or ends: the first part's two ends). */
  const CFG = {},
    MOT = {},
    AM = window.ART_MOT || {};
  for (const k in AM) {
    CFG[k] = AM[k].cfg;
    MOT[k] = AM[k].mot;
  }
  const MOTIF = {};
  GROUPS.forEach((g) => g.ks.forEach((k) => (MOTIF[k] = g.motif)));
  const SVGNS = "http://www.w3.org/2000/svg",
    TH = Field2.TH,
    DX = Math.cos(TH),
    DY = Math.sin(TH),
    UX = DY,
    UY = -DX,
    f1 = (v) => (+v).toFixed(1);
  /* measure each subject once, when its first picture is set up: box, unit, and the two corners the stroke uses
   (top left in, bottom right out) */
  const M = {};
  function measure(k) {
    const h = document.createElementNS(SVGNS, "svg");
    Object.assign(h.style, {
      position: "absolute",
      left: "-9999px",
      top: "0",
      width: "10px",
      height: "10px",
      visibility: "hidden",
    });
    document.body.appendChild(h);
    {
      h.innerHTML = SUBJ[k];
      const b = h.getBBox(),
        m = { bb: [b.x, b.y, b.x + b.width, b.y + b.height] };
      m.U = Math.max(b.width, b.height) / 100;
      const dots = [...h.querySelectorAll("circle")].map((c) => [
          +c.getAttribute("cx"),
          +c.getAttribute("cy"),
        ]),
        line = [];
      {
        const seen = new Set();
        h.querySelectorAll("path").forEach((p) => {
          const d = p.getAttribute("d");
          if (seen.has(d)) return;
          seen.add(d);
          const L = p.getTotalLength(),
            n = Math.max(8, Math.round(L / 12));
          for (let i = 0; i <= n; i++) {
            const q = p.getPointAtLength((L * i) / n);
            line.push([q.x, q.y]);
          }
        });
      }
      /* in at a top corner, out at a bottom corner on the other side; use a point on the line when no ink dot sits there */
      const ny = (p) => (p[1] - b.y) / (b.height || 1),
        sc = (p) => (p[0] - b.x) / (b.width || 1) + ny(p),
        lo = (a) => a.reduce((x, c) => (sc(c) < sc(x) ? c : x)),
        hi = (a) => a.reduce((x, c) => (sc(c) > sc(x) ? c : x));
      m.pts = line;
      m.jin = dots.length ? lo(dots) : lo(line);
      if (ny(m.jin) > 0.4) m.jin = lo(line);
      m.jout = dots.length ? hi(dots) : hi(line);
      /* v8 ignore next -- every 0.1.0 subject has its lowest-right dot in its lower half */ if (
        ny(m.jout) < 0.6
      )
        m.jout = hi(line);
      m.open = SUBJ[k].match(/^<g[^>]*>/)[0];
      m.T = [...new Set([...SUBJ[k].matchAll(/transform="([^"]*)"/g)].map((x) => x[1]))];
      /* v8 ignore next -- every 0.1.0 subject is drawn with marker copies, so it has transforms */ if (
        !m.T.length
      )
        m.T = [""];
      M[k] = m;
    }
    h.remove();
  }
  function frameVB(k, ar, zoom) {
    const S = M[k],
      bw = S.bb[2] - S.bb[0],
      bh = S.bb[3] - S.bb[1],
      vh = Math.max(bh * zoom, (bw * zoom * 1.05) / ar),
      vw = vh * ar;
    return [(S.bb[0] + S.bb[2]) / 2 - vw * 0.5, (S.bb[1] + S.bb[3]) / 2 - vh * 0.5, vw, vh];
  }
  /* the marker line: straight along a rising line, then one smooth S curve into the top corner; mirrored on the way out */
  function leadD(k, vb, J) {
    const S = M[k],
      U = S.U,
      j = S.jin,
      h = 30 * U;
    J = J || j;
    const A = [j[0] - DX * 135 * U + UX * h, j[1] - DY * 135 * U + UY * h],
      L = Math.max(0, (A[0] - vb[0]) / DX) + 26 * U,
      S0 = [A[0] - DX * L, A[1] - DY * L],
      c1 = [A[0] + DX * 70 * U, A[1] + DY * 70 * U],
      c2 = [J[0] - DX * 60 * U, J[1] - DY * 60 * U];
    return `M${f1(S0[0])} ${f1(S0[1])}L${f1(A[0])} ${f1(A[1])}C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(J[0])} ${f1(J[1])}`;
  }
  function exitD(k, vb, J) {
    const S = M[k],
      U = S.U,
      j = S.jout,
      h = 30 * U;
    J = J || j;
    const B = [j[0] + DX * 135 * U - UX * h, j[1] + DY * 135 * U - UY * h],
      L = Math.max(0, (vb[0] + vb[2] - B[0]) / DX) + 26 * U,
      E = [B[0] + DX * L, B[1] + DY * L],
      c1 = [J[0] + DX * 60 * U, J[1] + DY * 60 * U],
      c2 = [B[0] - DX * 70 * U, B[1] - DY * 70 * U];
    return `M${f1(J[0])} ${f1(J[1])}C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(B[0])} ${f1(B[1])}L${f1(E[0])} ${f1(E[1])}`;
  }
  /* live pictures: one rig each, one clock. Replay only resets that picture's clock. */
  const stages = [],
    RM = matchMedia("(prefers-reduced-motion: reduce)");
  /* one clock for every picture: LOOP ms. The marker moves at SPEED (icon units per ms) on the line in, the icon and the line out.
   The working motion gets the time the drawing leaves (capped), then set, hold, undraw, blank. */
  const LOOP = 6000,
    SPEED = 0.36,
    SET = 250,
    ERASE = 800,
    BLANK = 300,
    FNMAX = 2600;
  function mkT(st) {
    const c = st.cfg,
      U = M[st.k].U,
      len = (d) => {
        st.mid.setAttribute("d", d);
        return st.mid.getTotalLength() / U;
      };
    const Li = len(leadD(st.k, st.vb)),
      Lo = len(exitD(st.k, st.vb)),
      Lm = st.segs.len / U,
      T = {};
    T.in = [0, Li / SPEED];
    T.ic = [T.in[1], T.in[1] + Lm / SPEED];
    T.out = [T.ic[1], T.ic[1] + Lo / SPEED];
    const e0 = LOOP - BLANK - ERASE,
      f0 = c.skip ? T.out[1] + 60 : T.ic[1],
      f1 = f0 + Math.max(900, Math.min(e0 - SET - 150 - f0, c.max || FNMAX));
    T.fn = [f0, f1];
    T.set = [f1, f1 + SET];
    const tot = Li + Lm + Lo,
      a = e0 + (ERASE * Li) / tot,
      b = a + (ERASE * Lm) / tot;
    T.eIn = [e0, a];
    T.eIc = [a, b];
    T.eOut = [b, e0 + ERASE];
    T.loop = LOOP;
    return T;
  }
  const cl = (t, w) => Math.max(0, Math.min(1, (t - w[0]) / (w[1] - w[0])));
  const TIP = [
      [23.78, 19.58],
      [26.18, 17.97],
      [27.04, 16.51],
      [24.89, 15.24],
      [24.02, 16.7],
    ],
    TIP0 = [23.4, 19.7];
  function joint(r, P) {
    let best = null,
      bd = 1e9;
    r.parts.forEach((p) =>
      p.dots.forEach((n) => {
        const d = Math.hypot(n.x - P[0], n.y - P[1]);
        if (d < bd) {
          bd = d;
          best = { p, el: n.el, x: n.x, y: n.y, t: n.t };
        }
      }),
    );
    if (best && bd < 3) return best;
    bd = 1e9;
    r.parts.forEach((p) =>
      p.samples.forEach((s, i) => {
        const d = Math.hypot(s[0] - P[0], s[1] - P[1]);
        if (d < bd) {
          bd = d;
          best = { p, el: null, x: s[0], y: s[1], t: i / (p.samples.length - 1) };
        }
      }),
    );
    return best;
  }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /* drawing order: start at the entry corner, always continue with the piece that starts nearest the pen, finish on the exit corner */
  function plan(r, jin, jout, cfg, U) {
    const info = (p) => {
      const s = p.samples,
        a = s[0],
        b = s[s.length - 1];
      return { a, b, closed: dist(a, b) < 2 };
    };
    const near = (p, pt) => {
      let bi = 0,
        bd = 1e9;
      p.samples.forEach((s, i) => {
        const d = dist(s, pt);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      return { t: bi / (p.samples.length - 1), d: bd, pt: p.samples[bi] };
    };
    const LEN = new Map(r.parts.map((p) => [p, p.path.getTotalLength() || 1])),
      skip = cfg.skip || [],
      mine = r.parts.filter((p, i) => !skip.includes(i));
    /* small details ride along with the line beside them, and twin lines are drawn as one */
    let kids = [];
    if (mine.length > 1) {
      const big = mine.filter((p) => LEN.get(p) >= 32 * U);
      kids = mine.filter(
        (p) =>
          LEN.get(p) < 32 * U ||
          (LEN.get(p) < 46 * U &&
            big.some((h) => h !== p && LEN.get(h) > LEN.get(p) * 1.3 && near(h, p.c).d < 4 * U)),
      );
      /* v8 ignore next -- no 0.1.0 subject is made only of small details */ if (
        kids.length === mine.length
      )
        kids = kids.filter((p) => p !== mine.reduce((a, c) => (LEN.get(c) > LEN.get(a) ? c : a)));
      const main0 = mine.filter((p) => !kids.includes(p));
      for (const a of main0)
        for (const b of main0) {
          if (a === b || kids.includes(a) || kids.includes(b) || info(a).closed || info(b).closed)
            continue;
          const la = LEN.get(a),
            lb = LEN.get(b);
          /* v8 ignore next -- no 0.1.0 subject has twin lines this close */ if (
            lb <= la &&
            lb > la * 0.4 &&
            dist(a.c, b.c) < 14 * U &&
            b !== jin.p &&
            b !== jout.p
          )
            kids.push(b);
        }
    }
    const left = mine.filter((p) => !kids.includes(p)),
      hosts = left.slice(),
      segs = [];
    let pen = [jin.x, jin.y];
    const last = left.length > 1 && jout.p !== jin.p && left.includes(jout.p) ? jout.p : null;
    while (left.length) {
      let p = null;
      if (!segs.length && left.includes(jin.p)) p = jin.p;
      else {
        let bd = 1e9;
        for (const c of left) {
          if (c === last && left.length > 1) continue;
          const i = info(c),
            d = i.closed ? near(c, pen).d : Math.min(dist(pen, i.a), dist(pen, i.b));
          if (d < bd) {
            bd = d;
            p = c;
          }
        }
      }
      left.splice(left.indexOf(p), 1);
      const i = info(p),
        L = LEN.get(p),
        o = { p, L, rev: false, s0: 0, closed: i.closed, kids: [] };
      if (i.closed) {
        const target = p === last ? [jout.x, jout.y] : pen,
          w = p.bb[2] - p.bb[0],
          h = p.bb[3] - p.bb[1];
        o.s0 = (near(p, target).t % 1) * L;
        pen = near(p, target).pt;
        /* a thin bar is drawn along both long edges at once */
        if (Math.min(w, h) < 12 * U && Math.max(w, h) > 4 * Math.min(w, h)) {
          o.split = true;
          if (p === last) o.s0 = ((near(p, target).t + 0.5) % 1) * L;
          else {
            const q = p.path.getPointAtLength((o.s0 + L / 2) % L);
            pen = [q.x, q.y];
          }
        }
      } else {
        o.rev = dist(pen, i.b) < dist(pen, i.a);
        if (p === last || (!last && p === jout.p && !left.length))
          o.rev = dist([jout.x, jout.y], i.a) < dist([jout.x, jout.y], i.b);
        pen = o.rev ? i.a : i.b;
      }
      segs.push(o);
    }
    const side = (p) => {
      const i = info(p);
      return {
        p,
        L: LEN.get(p),
        rev: !i.closed && i.a[0] > i.b[0],
        s0: 0,
        closed: i.closed,
        kids: [],
      };
    };
    for (const k of kids) {
      let h = segs[0],
        bd = 1e9;
      for (const o of segs) {
        const d = near(o.p, k.c).d;
        if (d < bd) {
          bd = d;
          h = o;
        }
      }
      const ko = side(k);
      if (!ko.closed && !h.closed) {
        const hs = h.rev ? info(h.p).b : info(h.p).a,
          i = info(k);
        ko.rev = dist(hs, i.b) < dist(hs, i.a);
      }
      h.kids.push(ko);
    }
    let tot = 0;
    segs.forEach((o) => {
      o.E = o.split ? o.L / 2 : o.L;
      o.a0 = tot;
      tot += o.E;
      o.a1 = tot;
    });
    segs.forEach((o) => {
      o.a0 /= tot || 1;
      o.a1 /= tot || 1;
    });
    segs.len = tot;
    segs.content = r.parts.filter((p, i) => skip.includes(i)).map(side);
    return segs;
  }
  function mkStage(host, k) {
    if (!M[k]) measure(k);
    const ar = +(host.dataset.pageArtAspect || 2),
      vb = frameVB(k, ar, ar >= 1.9 ? 2.15 : 1.95);
    host.innerHTML = `<svg xmlns="${SVGNS}" viewBox="${vb.map(f1).join(" ")}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${SUBJ[k]}</svg>`;
    const svg = host.firstElementChild;
    svg.dataset.view = "page";
    svg.dataset.vb = vb.map(f1).join(" ");
    const cfg = CFG[k],
      r = window.ArtMotion.rig(svg);
    const bg = document.createElementNS(SVGNS, "g"),
      lg = document.createElementNS(SVGNS, "g"),
      tip = document.createElementNS(SVGNS, "path");
    r.oAttrs.forEach((a) => lg.setAttribute(a.name, a.value));
    lg.style.stroke = "var(--mk)";
    const mk = () =>
      r.copyT.map((t) => {
        const p = document.createElementNS(SVGNS, "path");
        if (t) p.setAttribute("transform", t);
        p.setAttribute("pathLength", "1");
        lg.appendChild(p);
        return p;
      });
    const inP = mk(),
      outP = mk();
    svg.insertBefore(lg, svg.firstChild);
    svg.insertBefore(bg, svg.firstChild);
    const mid = document.createElementNS(SVGNS, "path");
    mid.setAttribute("fill", "none");
    mid.setAttribute("stroke", "none");
    svg.appendChild(mid);
    tip.setAttribute("class", "tip");
    tip.setAttribute("stroke-width", f1(M[k].U * 1.2));
    svg.appendChild(tip);
    bg.innerHTML = Field2.build(
      vb,
      cfg.env ? Object.assign({}, M[k], { pts: M[k].pts.concat(cfg.env) }) : M[k],
      { motif: MOTIF[k] },
    );
    if (cfg.ends) {
      const s = r.parts[0].samples;
      M[k].jin = s[0];
      M[k].jout = s[s.length - 1];
    }
    if (cfg.jout) M[k].jout = cfg.jout;
    if (cfg.jin) M[k].jin = cfg.jin;
    const jin = joint(r, M[k].jin),
      jout = joint(r, M[k].jout),
      segs = plan(r, jin, jout, cfg, M[k].U);
    const st = {
      host,
      k,
      cfg,
      vb,
      svg,
      r,
      mode: host.dataset.pageArtMode || "loop",
      inP,
      outP,
      mid,
      tip,
      jin,
      jout,
      segs,
      t0: performance.now(),
      vis: false,
      ph: "",
      clean: false,
    };
    st.T = mkT(st);
    stages.push(st);
    io.observe(host);
    draw(st, RM.matches ? -1 : 0);
    return st;
  }
  function jpos(st, j, fb) {
    /* v8 ignore next -- every stage has both joints */ if (!j) return fb;
    try {
      const src = j.el || j.p.og,
        a = st.svg.getScreenCTM(),
        b = src.getScreenCTM();
      if (a && b) {
        const m = a.inverse().multiply(b),
          x = j.el ? +j.el.getAttribute("cx") : j.x,
          y = j.el ? +j.el.getAttribute("cy") : j.y;
        if (isFinite(x) && isFinite(y))
          return (j.last = [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
      }
    } catch (e) {}
    /* v8 ignore next -- a picture on the page always has a screen matrix */ return j.last || fb;
  }
  function dash(ps, a, e) {
    const v = a - e > 0.0005;
    for (const p of ps) {
      p.style.visibility = v ? "visible" : "hidden";
      if (v) {
        p.style.strokeDasharray = `${(a - e).toFixed(4)} 2`;
        p.style.strokeDashoffset = (-e).toFixed(4);
      }
    }
  }
  function clearSeg(o) {
    o.p.og.style.visibility = "";
    o.p.copies.forEach((c) => {
      c.style.strokeDasharray = "";
      c.style.strokeDashoffset = "";
    });
    o.p.dots.forEach((n) => (n.el.style.visibility = ""));
  }
  function setSeg(o, pa, pe) {
    const v = pa - pe > 0.0005,
      L = o.L;
    o.p.og.style.visibility = v ? "visible" : "hidden";
    if (v) {
      const len = (pa - pe) * L;
      let da, off;
      if (pa >= 1 && pe <= 0) {
        da = "";
        off = "";
      } else if (o.split) {
        da = `${len.toFixed(1)} ${(L - len).toFixed(1)}`;
        off = (-(pe > 0 ? o.s0 + (pe * L) / 2 : o.s0 - (pa * L) / 2)).toFixed(1);
      } else if (o.closed) {
        da = `${len.toFixed(1)} ${(L - len).toFixed(1)}`;
        off = (-(o.s0 + pe * L)).toFixed(1);
      } else {
        da = `${len.toFixed(1)} ${(L + 20).toFixed(1)}`;
        off = (o.rev ? -(L * (1 - pa)) : -(pe * L)).toFixed(1);
      }
      o.p.copies.forEach((c) => {
        c.style.strokeDasharray = da;
        c.style.strokeDashoffset = off;
      });
    }
    o.p.dots.forEach((n) => {
      let t = o.closed ? (((n.t - o.s0 / L) % 1) + 1) % 1 : o.rev ? 1 - n.t : n.t;
      if (o.split) t = 2 * Math.min(t, 1 - t);
      n.el.style.visibility =
        pa > 0 && pa >= t - 0.01 && pe < 1 && (pe <= t + 0.01 || pe <= 0) ? "visible" : "hidden";
    });
  }
  /* a = how much of the icon the marker has drawn, e = how much has been undrawn. Details follow their host line.
   Content the marker did not draw is left to the working motion, and is undrawn with the rest. */
  function icon(st, a, e) {
    if (a >= 1 && e <= 0) {
      if (st.clean) return;
      st.clean = true;
      for (const o of st.segs) {
        clearSeg(o);
        o.kids.forEach(clearSeg);
      }
      st.segs.content.forEach(clearSeg);
      return;
    }
    st.clean = false;
    for (const o of st.segs) {
      const w = [o.a0, o.a1],
        pa = cl(a, w),
        pe = cl(e, w);
      setSeg(o, pa, pe);
      for (const k of o.kids) setSeg(k, pa, pe);
    }
    for (const c of st.segs.content) {
      if (c.p.wrap.style.visibility === "hidden") {
        clearSeg(c);
        continue;
      }
      if (e > 0 && e < 1) setSeg(c, 1, e);
      else clearSeg(c);
    }
  }
  function extras(st, on) {
    for (const x of st.r.extras || []) {
      if (x && x.style) x.style.visibility = on ? "" : "hidden";
    }
  }
  /* where the marker tip is right now, in picture coordinates */
  function pen(st, t) {
    const T = st.T;
    try {
      if (t < T.in[1]) {
        st.mid.setAttribute("d", st.d1);
        const L = st.mid.getTotalLength(),
          q = st.mid.getPointAtLength(L * cl(t, T.in));
        return [q.x, q.y];
      }
      if (t < T.ic[1] && st.segs.length) {
        const a = cl(t, T.ic),
          o = st.segs.find((s) => a < s.a1) || st.segs[st.segs.length - 1],
          pa = cl(a, [o.a0, o.a1]),
          s = o.split
            ? (o.s0 + (pa * o.L) / 2) % o.L
            : o.closed
              ? (o.s0 + pa * o.L) % o.L
              : o.rev
                ? o.L * (1 - pa)
                : pa * o.L,
          q = o.p.path.getPointAtLength(s);
        const A = st.svg.getScreenCTM(),
          B = o.p.og.getScreenCTM();
        if (A && B) {
          const m = A.inverse().multiply(B);
          return [m.a * q.x + m.c * q.y + m.e, m.b * q.x + m.d * q.y + m.f];
        }
        /* v8 ignore next -- a picture on the page always has a screen matrix */ return [q.x, q.y];
      }
      if (t < T.out[1]) {
        st.mid.setAttribute("d", st.d2);
        const L = st.mid.getTotalLength(),
          q = st.mid.getPointAtLength(L * cl(t, T.out));
        return [q.x, q.y];
      }
    } catch (e) {}
    return null;
  }
  function draw(st, t) {
    const T = st.T,
      still = t < 0;
    const a = still ? 1 : cl(t, T.ic),
      e = still ? 0 : cl(t, T.eIc),
      ph = still ? "post" : e >= 1 || t <= T.fn[0] ? "pre" : t < T.fn[1] ? "fn" : "post",
      q = cl(t, T.fn);
    /* pre: content the marker does not draw is held back. fn: the working motion plays once. post: the finished still. */
    MOT[st.k](st, ph, q, e);
    if (st.ph !== ph) {
      st.ph = ph;
      extras(st, ph === "fn");
    }
    if (still || ph === "fn") icon(st, 1, 0);
    else if (e >= 1) icon(st, 0, 0);
    else if (e > 0) icon(st, 1, e);
    else icon(st, a, 0);
    /* teal while the marker draws and while the icon works, then it sets to ink */
    const live = still ? 0 : t < T.set[0] ? 1 : 1 - cl(t, T.set),
      key = Math.round(live * 20);
    if (st.live !== key) {
      st.live = key;
      st.svg.style.color = key ? `color-mix(in srgb, var(--mk) ${key * 5}%, var(--plate-ink))` : "";
    }
    const ji = jpos(st, st.jin, M[st.k].jin),
      jo = jpos(st, st.jout, M[st.k].jout),
      d1 = leadD(st.k, st.vb, ji),
      d2 = exitD(st.k, st.vb, jo);
    if (st.d1 !== d1) {
      st.d1 = d1;
      st.inP.forEach((p) => p.setAttribute("d", d1));
    }
    if (st.d2 !== d2) {
      st.d2 = d2;
      st.outP.forEach((p) => p.setAttribute("d", d2));
    }
    if (still) {
      dash(st.inP, 1, 0);
      dash(st.outP, 1, 0);
    } else {
      dash(st.inP, cl(t, T.in), cl(t, T.eIn));
      dash(st.outP, cl(t, T.out), cl(t, T.eOut));
    }
    const pq = still ? null : pen(st, t);
    if (pq) {
      const sc = M[st.k].U * 4.6;
      st.tip.setAttribute(
        "d",
        "M" +
          TIP.map(
            (p) => f1(pq[0] + (p[0] - TIP0[0]) * sc) + " " + f1(pq[1] + (p[1] - TIP0[1]) * sc),
          ).join("L") +
          "Z",
      );
      st.tip.style.visibility = "visible";
    } else st.tip.style.visibility = "hidden";
  }
  let raf = 0,
    frozen = null;
  window.__pageArtTest = (t) => {
    frozen = t;
    for (const st of stages) draw(st, t);
    return stages.map((s) => [s.k, s.T.loop]);
  };
  function tick(now) {
    raf = 0;
    if (frozen != null) return;
    let any = false;
    for (const st of stages) {
      if (!st.vis || !st.host.isConnected) continue;
      let t = RM.matches ? -1 : (now - st.t0) % st.T.loop;
      /* mock (Mark, 2026-11-24): hover cards rest on the finished picture and play one pass when pointed at or focused */
      if (st.mode === "hover" && !RM.matches) {
        const end = st.T.set[1];
        if (st.play == null) {
          t = end;
        } else {
          const e = now - st.play;
          if (e >= end) {
            st.play = null;
            t = end;
          } else {
            t = e;
            any = true;
          }
        }
        try {
          draw(st, t);
        } catch (x) {
          oops(x);
          st.vis = false;
        }
        continue;
      }
      /* mock (Mark, 2026-11-24): page tops with data-page-art-once play one pass and stop as the icon settles to ink */
      if (st.host.dataset.pageArtOnce != null && !RM.matches) {
        const end = st.T.set[1];
        if (st.done || now - st.t0 >= end) {
          st.done = true;
          t = end;
        } else any = true;
        try {
          draw(st, t);
        } catch (x) {
          oops(x);
          st.vis = false;
        }
        continue;
      }
      if (!RM.matches) any = true;
      try {
        draw(st, t);
      } catch (x) {
        oops(x);
        st.vis = false;
      }
    }
    if (any) raf = requestAnimationFrame(tick);
  }
  const kick = () => {
    if (!raf) raf = requestAnimationFrame(tick);
  };
  const io = new IntersectionObserver(
    (es) => {
      for (const en of es) {
        const st = stages.find((s) => s.host === en.target);
        if (st) {
          if (en.isIntersecting && !st.vis) st.t0 = performance.now();
          st.vis = en.isIntersecting;
        }
      }
      kick();
    },
    { rootMargin: "40px" },
  );

  const lazy = new IntersectionObserver(
    (es) => {
      for (const en of es)
        if (en.isIntersecting) {
          lazy.unobserve(en.target);
          if (!en.target.isConnected) continue;
          try {
            mkStage(en.target, en.target.dataset.pageArt);
          } catch (x) {
            oops(x);
          }
        }
    },
    { rootMargin: "300px" },
  );
  const hoverCard = (el) => el.closest("li, article, .door, .card") || el.parentElement;
  const playHover = (e) => {
    const c = e.target.closest && e.target.closest("li, article, .door, .card");
    if (!c || (e.type === "pointerover" && c.contains(e.relatedTarget))) return;
    for (const st of stages)
      if (st.mode === "hover" && st.play == null && hoverCard(st.host) === c) {
        st.play = performance.now();
        kick();
      }
  };
  addEventListener("pointerover", playHover, { passive: true });
  addEventListener("focusin", playHover);
  function init(root) {
    (root || document).querySelectorAll("[data-page-art]").forEach((el) => {
      if (el.dataset.pageArtReady) return;
      el.dataset.pageArtReady = "1";
      if (!SUBJ[el.dataset.pageArt]) {
        oops("unknown subject " + el.dataset.pageArt);
        return;
      }
      lazy.observe(el);
    });
  }
  window.PageArt = {
    init,
    mount: (el, k) => {
      el.dataset.pageArt = k;
      el.dataset.pageArtReady = "1";
      return mkStage(el, k);
    },
    MOTIF,
    GROUPS,
    LOOP,
    _test: (t) => window.__pageArtTest(t),
  };
  /* v8 ignore next -- the site loads the runtime after the page has loaded */ if (
    document.readyState === "loading"
  )
    document.addEventListener("DOMContentLoaded", () => init());
  else init();
})();
