// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* An empty window: the code is typed in with a blinking cursor, a build line runs along the
   title bar, at the peak all three lights come on and the window bumps, and the line clears. */
export default scene({
  group: "professional",
  lines: [
    "M1075 138.75L1705 138.75L1705 526.88L1075 526.88Z",
    "M1112.97 178.13a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1157.97 178.13a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1202.97 178.13a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1075 217.5L1705 217.5",
    "M1311.25 296.25L1238.13 369.38L1311.25 442.5",
    "M1468.75 296.25L1541.88 369.38L1468.75 442.5",
    "M1418.13 279.38L1361.88 459.38",
    "M1342 322L1342 418",
    "M1270 178L1670 178",
  ],
  dots: [[1075,138.75], [1705,138.75], [1705,526.88], [1075,526.88], [1075,217.5], [1705,217.5], [1311.25,296.25], [1238.13,369.38], [1311.25,442.5], [1468.75,296.25], [1541.88,369.38], [1468.75,442.5], [1418.13,279.38], [1361.88,459.38], [1342,322], [1342,418], [1270,178], [1670,178]],
  cfg: {skip:[5,6,7,8,9],env:[[1709,145],[1709,164],[1709,261],[1709,378],[1709,475],[1161,537],[1062,537],[1062,517],[1062,398],[1062,300],[1062,201]]},
  draw: ({ W, T, V, D, rest, S, PI, f, lin, seg, bump, scl, tr, lengthOf }) => {
    /* rubs out the first share g of a line that is whole */
    function U(st,i,g){const p=W(st,i),L=lengthOf(p);if(g<=0)return D(st,i,1);p.copies.forEach(c=>{c.style.strokeDasharray=`0 ${f(L*g)} ${f(L*(1-g)+1)} ${f(L+20)}`;});
   p.dots.forEach(n=>{n.el.style.visibility=n.t>=g-.01?"":"hidden";});}
    /* ===== Software sw-7: sw-6, with the window empty until the code is typed ===== */
    const DOT=[1,2,3],DC=[1125.6,1170.6,1215.6];
    const KEYS=[[5,1274.7,369.4,1342],[7,1390,369.4,1448],[6,1505.3,369.4,1572]];
    function type(st,q,a,b){const n=KEYS.length,step=(b-a)/n;let cx=1258;
   KEYS.forEach(([i,x,y,after],k)=>{const t0=a+step*k+step*.3,u=lin(q,t0,t0+step*.4);V(st,[i],q>=t0);if(q>=t0)cx=after;T(st,[i],scl(x,y,1+.3*(1-u)));});
   const on=q<b+.04&&(Math.floor(q*40)%2===0||(q>a&&q<b));V(st,[8],q>=a&&on&&q<b+.06);T(st,[8],tr(cx-1342));}
    return (st,ph,q)=>{if(ph!=="fn"){rest(st,ph,[5,6,7]);V(st,[8,9],false);return;}
   /* an empty window; the code is typed in; a build line runs along the title bar while the code ticks; at the peak all three lights come on together and the window bumps; the line clears */
   type(st,q,.04,.36);const x=lin(q,.4,.64);V(st,[9],q>=.4);D(st,9,q>=.64?1:Math.max(.003,x*x*.6+x*.4));
   const tick=q>=.4&&q<.64?3*Math.abs(S(2*PI*6*x)):0;if(q>=.36){T(st,[5],tr(-tick));T(st,[6],tr(tick));}
   const all=bump(q,.64,.8);DOT.forEach((i,k)=>T(st,[i],scl(DC[k],178.1,1+.4*all)));
   T(st,[0,4],scl(1390,333,1+.02*bump(q,.66,.78)));const o=seg(q,.84,.97);if(o>0)U(st,9,o);};
  },
});
