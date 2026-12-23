// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/* Shared marker-line field, round 6 (2026-11-24). 70% of rows are the same broken, stepped rising lines (breaks with end dots, 45 degree jogs) in every picture;
   30% (rows 1, 4 and 8 of every 10) carry a motif for the group the page belongs to.
   Field2.build(vb, S, {motif, strength, seed}) -> SVG markup in the subject's coordinates.
   motif: bars | gantt | miles | ruler | dims | center | film | focus | wave | sig | dashdot | each | none
   Classes: f (line), fd (filled dot). */
(function () {
  function rng(s) {
    return function () {
      s |= 0;
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const f1 = (v) => {
    const s = v.toFixed(1);
    return s.endsWith(".0") ? s.slice(0, -2) : s;
  };
  const TH = -0.13;
  let uid = 0;
  const CUSTOM = (i) => {
    const m = ((i % 10) + 10) % 10;
    return m === 1 || m === 4 || m === 8;
  };
  /* each motif returns lines [{p:[[u,v],...], w}] and dots [{u,v,r,ring}] for one row at height v */
  const MOTIF = {
    bars(v, sp, g, U, r) {
      const L = [],
        D = [];
      let u = -sp - r() * 60 * U;
      while (u < sp) {
        const len = (90 + r() * 90) * U,
          fr = 0.25 + r() * 0.6;
        L.push(
          {
            p: [
              [u, v],
              [u + len, v],
            ],
            w: 0.55,
          },
          {
            p: [
              [u, v],
              [u + len * fr, v],
            ],
            w: 2.7,
          },
        );
        D.push({ u: u + len, v, r: 2.6 });
        u += len + (34 + r() * 40) * U;
      }
      return { L, D };
    },
    gantt(v, sp, g, U, r) {
      const L = [],
        D = [];
      let u = -sp - r() * 60 * U,
        lane = 1;
      while (u < sp) {
        const len = (38 + r() * 70) * U,
          gap = (16 + r() * 16) * U,
          a = v + lane * 0.2 * g,
          b = v - lane * 0.2 * g;
        L.push(
          {
            p: [
              [u, a],
              [u + len, a],
            ],
            w: 2.9,
          },
          {
            p: [
              [u + len, a],
              [u + len + gap / 2, a],
              [u + len + gap / 2, b],
              [u + len + gap, b],
            ],
            w: 0.55,
          },
        );
        u += len + gap;
        lane = -lane;
      }
      return { L, D };
    },
    miles(v, sp, g, U, r) {
      const L = [
          {
            p: [
              [-sp, v],
              [sp, v],
            ],
            w: 0.8,
          },
        ],
        D = [];
      let k = 0;
      for (let u = -sp + r() * 30 * U; u < sp; u += 46 * U, k++) {
        if (k % 3 === 1) {
          D.push({ u, v, r: 4.2 });
          L.push({
            p: [
              [u, v],
              [u, v - 0.5 * g],
              [u + 9 * U, v - 0.38 * g],
              [u, v - 0.26 * g],
            ],
            w: 0.7,
          });
        } else D.push({ u, v, r: 3.2, ring: 1 });
      }
      return { L, D };
    },
    ruler(v, sp, g, U, r) {
      const L = [
          {
            p: [
              [-sp, v],
              [sp, v],
            ],
            w: 1.1,
          },
        ],
        D = [];
      let k = Math.floor(r() * 10);
      for (let u = -sp; u < sp; u += 6 * U, k++)
        L.push({
          p: [
            [u, v],
            [u, v - (k % 10 === 0 ? 8.5 : k % 5 === 0 ? 5.5 : 2.6) * U],
          ],
          w: 0.6,
        });
      return { L, D };
    },
    dims(v, sp, g, U, r) {
      const L = [],
        D = [];
      let u = -sp - r() * 80 * U;
      while (u < sp) {
        const len = (80 + r() * 90) * U,
          b = u + len,
          m = (u + b) / 2,
          e = 0.46 * g;
        for (const x of [u, b])
          L.push(
            {
              p: [
                [x, v - e],
                [x, v + e],
              ],
              w: 0.6,
            },
            {
              p: [
                [x - 3.6 * U, v + 3.6 * U],
                [x + 3.6 * U, v - 3.6 * U],
              ],
              w: 0.9,
            },
          );
        L.push(
          {
            p: [
              [u, v],
              [m - 9 * U, v],
            ],
            w: 0.7,
          },
          {
            p: [
              [m + 9 * U, v],
              [b, v],
            ],
            w: 0.7,
          },
          {
            p: [
              [m - 3 * U, v],
              [m + 3 * U, v],
            ],
            w: 1.5,
          },
        );
        u = b + (36 + r() * 40) * U;
      }
      return { L, D };
    },
    center(v, sp, g, U, r) {
      const L = [],
        D = [];
      let u = -sp - r() * 30 * U,
        k = 0;
      const mark = Math.floor(r() * 6);
      while (u < sp) {
        L.push(
          {
            p: [
              [u, v],
              [u + 34 * U, v],
            ],
            w: 0.9,
          },
          {
            p: [
              [u + 39 * U, v],
              [u + 44 * U, v],
            ],
            w: 0.9,
          },
        );
        if (k % 6 === mark) {
          const c = u + 41.5 * U;
          D.push({ u: c, v, r: 8, ring: 1 });
          L.push({
            p: [
              [c, v - 12 * U],
              [c, v + 12 * U],
            ],
            w: 0.6,
          });
        }
        u += 49 * U;
        k++;
      }
      return { L, D };
    },
    film(v, sp, g, U, r) {
      const L = [],
        D = [],
        e = 0.3 * g,
        h = 0.2 * g;
      for (const s of [-1, 1]) {
        L.push({
          p: [
            [-sp, v + s * e],
            [sp, v + s * e],
          ],
          w: 0.8,
        });
        for (let u = -sp; u < sp; u += 9 * U)
          L.push({
            p: [
              [u, v + s * h],
              [u + 3.6 * U, v + s * h],
            ],
            w: 1.5,
          });
      }
      for (let u = -sp + r() * 20 * U; u < sp; u += 36 * U)
        L.push({
          p: [
            [u, v - 0.1 * g],
            [u, v + 0.1 * g],
          ],
          w: 0.6,
        });
      return { L, D };
    },
    focus(v, sp, g, U, r) {
      const L = [],
        D = [],
        h = 0.34 * g;
      let u = -sp - r() * 60 * U;
      while (u < sp) {
        const len = (110 + r() * 80) * U,
          c = u + len;
        L.push({
          p: [
            [u, v],
            [c - 22 * U, v],
          ],
          w: 0.7,
        });
        for (const s of [-1, 1])
          L.push({
            p: [
              [c + s * 11 * U, v - h],
              [c + s * 16 * U, v - h],
              [c + s * 16 * U, v + h],
              [c + s * 11 * U, v + h],
            ],
            w: 0.9,
          });
        D.push({ u: c, v, r: 5.5, ring: 1 }, { u: c, v, r: 1.6 });
        u = c + 22 * U;
      }
      return { L, D };
    },
    wave(v, sp, g, U, r) {
      const p = [],
        ph = r() * 6.28,
        a = 0.3 * g;
      for (let u = -sp; u <= sp; u += 5 * U) p.push([u, v + a * Math.sin((u * 0.03) / U + ph)]);
      return { L: [{ p, w: 1 }], D: [] };
    },
    sig(v, sp, g, U, r) {
      const L = [],
        D = [];
      let u = -sp - r() * 80 * U;
      while (u < sp) {
        const run = (70 + r() * 90) * U;
        L.push({
          p: [
            [u, v],
            [u + run, v],
          ],
          w: 1,
        });
        u += run;
        const n = 2 + Math.floor(r() * 3),
          R = 5.2 * U,
          p = [];
        for (let t = 0; t <= n * 6.2832; t += 0.3)
          p.push([
            u + R * (1.25 * t - 1.9 * Math.sin(t)),
            v - 0.5 * g * (1 - Math.cos(t)) * (0.6 + 0.4 * Math.cos(t / n / 2)),
          ]);
        p.push([u + R * 1.25 * n * 6.2832, v]);
        L.push({ p, w: 1 });
        u += R * 1.25 * n * 6.2832;
      }
      return { L, D };
    },
    dashdot(v, sp, g, U, r) {
      const L = [],
        D = [];
      let u = -sp - r() * 30 * U;
      while (u < sp) {
        const len = (18 + r() * 26) * U;
        L.push({
          p: [
            [u, v],
            [u + len, v],
          ],
          w: 1.4,
        });
        D.push({ u: u + len + 9 * U, v, r: 2.4 });
        u += len + 18 * U;
      }
      return { L, D };
    },
  };
  function build(vb, S, o) {
    o = Object.assign({ motif: "none", strength: "quiet", seed: 3 }, o);
    const [vx, vy, vw, vh] = vb,
      bw = S.bb[2] - S.bb[0],
      bh = S.bb[3] - S.bb[1],
      cx = (S.bb[0] + S.bb[2]) / 2,
      cy = (S.bb[1] + S.bb[3]) / 2;
    const U = Math.max(bw, bh) / 100,
      g = 16 * U,
      cs = Math.cos(TH),
      sn = Math.sin(TH),
      ST = { whisper: [0.3, 2], quiet: [0.5, 2.5], present: [0.78, 3.1] }[o.strength],
      SW = ST[1] * U;
    const span = Math.hypot(vw, vh) * 0.8,
      n = Math.ceil(span / g);
    const map = (u, v) => [cx + u * cs - v * sn, cy + u * sn + v * cs];
    /* reserved space: each row stops before the icon and starts again after it, hugging the icon's own outline */
    const pad = 11 * U,
      P = (S.pts || []).map((q) => [
        (q[0] - cx) * cs + (q[1] - cy) * sn,
        -(q[0] - cx) * sn + (q[1] - cy) * cs,
      ]);
    const gapOf = (v) => {
      let a = 1e9,
        b = -1e9;
      for (const q of P)
        if (Math.abs(q[1] - v) < g * 0.85) {
          if (q[0] < a) a = q[0];
          if (q[0] > b) b = q[0];
        }
      return b >= a ? [a - pad, b + pad] : null;
    };
    const clip = (p, G) => {
      if (!G) return [p];
      const res = [];
      let cur = [];
      const inside = (u) => u > G[0] && u < G[1];
      for (let i = 0; i < p.length; i++) {
        const q = p[i];
        if (i) {
          const o = p[i - 1],
            du = q[0] - o[0];
          if (du !== 0) {
            const ts = [G[0], G[1]]
              .map((e) => (e - o[0]) / du)
              .filter((t) => t > 0 && t < 1)
              .sort((x, y) => x - y);
            for (const t of ts) {
              const m = [o[0] + du * t, o[1] + (q[1] - o[1]) * t],
                mid = o[0] + du * (t - 1e-4);
              if (!inside(mid)) {
                cur.push(m);
                if (cur.length > 1) res.push(cur);
                cur = [];
              } else cur = [m];
            }
          }
        }
        if (!inside(q[0])) cur.push(q);
        else {
          /* v8 ignore next -- a run reaches the gap through a crossing, which has already ended it */ if (
            cur.length > 1
          )
            res.push(cur);
          cur = [];
        }
      }
      if (cur.length > 1) res.push(cur);
      return res;
    };
    const out = [],
      base = rng(4242),
      each = ["bars", "ruler", "film"];
    let ci = 0;
    for (let i = -n; i <= n; i++) {
      const v = (i + 0.5) * g,
        a = (0.72 + 0.28 * base()).toFixed(2),
        rr = rng(o.seed * 7919 + i * 131 + 17);
      let m = null;
      if (CUSTOM(i) && o.motif !== "none") {
        const key = o.motif === "each" ? each[((ci++ % 3) + 3) % 3] : o.motif;
        m = MOTIF[key](v, span, g, U, rr);
      }
      if (!m) {
        /* shared row: the same broken, stepped line in every picture (fixed seed, icon units) */
        const q = rng(9001 + i * 7717),
          jog = Math.min(5 * U, g * 0.36),
          segs = [],
          dots = [];
        let u = -span - q() * 80 * U,
          l = 0,
          p = [[u, v]];
        while (u < span) {
          u += (3 + Math.floor(q() * 8)) * 12 * U;
          p.push([u, v + l * jog]);
          if (q() < 0.24) {
            segs.push(p);
            dots.push([u, v + l * jog]);
            u += (2 + Math.floor(q() * 3)) * 12 * U;
            p = [[u, v + l * jog]];
            dots.push([u, v + l * jog]);
            continue;
          }
          if (q() < 0.55) {
            const dl = q() < 0.5 ? 1 : -1;
            if (Math.abs(l + dl) <= 1) {
              u += jog;
              l += dl;
              p.push([u, v + l * jog]);
            }
          }
        }
        segs.push(p);
        {
          const G = gapOf(v);
          if (G) {
            const cut = [];
            for (const sg of segs)
              for (const c of clip(sg, G)) {
                cut.push(c);
                for (const e of [c[0], c[c.length - 1]])
                  if (Math.abs(e[0] - G[0]) < 0.01 || Math.abs(e[0] - G[1]) < 0.01) dots.push(e);
              }
            segs.length = 0;
            cut.forEach((c) => segs.push(c));
            for (let k = dots.length - 1; k >= 0; k--)
              if (dots[k][0] > G[0] + 0.02 && dots[k][0] < G[1] - 0.02) dots.splice(k, 1);
          }
        }
        out.push(
          `<path class="f" stroke-width="${f1(SW)}" opacity="${a}" d="${segs.map((sg) => "M" + sg.map((z) => map(z[0], z[1]).map(f1).join(" ")).join(" ")).join("")}"/>`,
        );
        for (const d of dots) {
          const z = map(d[0], d[1]);
          if (z[0] < vx - 9 || z[0] > vx + vw + 9 || z[1] < vy - 9 || z[1] > vy + vh + 9) continue;
          out.push(
            `<circle class="fd" opacity="${a}" cx="${f1(z[0])}" cy="${f1(z[1])}" r="${f1(2.6 * U)}"/>`,
          );
        }
        continue;
      }
      const G = gapOf(v),
        byW = {};
      for (const l of m.L)
        for (const c of clip(l.p, G))
          (byW[l.w] = byW[l.w] || []).push(
            "M" + c.map((q) => map(q[0], q[1]).map(f1).join(" ")).join(" "),
          );
      if (G) m.D = m.D.filter((d) => d.u < G[0] - d.r * U || d.u > G[1] + d.r * U);
      for (const w in byW)
        out.push(`<path class="f" stroke-width="${f1(SW * w)}" d="${byW[w].join("")}"/>`);
      for (const d of m.D) {
        const p = map(d.u, d.v);
        out.push(
          d.ring
            ? `<circle class="f" stroke-width="${f1(SW * 0.7)}" cx="${f1(p[0])}" cy="${f1(p[1])}" r="${f1(d.r * U)}"/>`
            : `<circle class="fd" cx="${f1(p[0])}" cy="${f1(p[1])}" r="${f1(d.r * U)}"/>`,
        );
      }
    }
    return `<g class="fld" opacity="${ST[0]}">${out.join("")}</g>`;
  }
  window.Field2 = { build, TH };
})();
