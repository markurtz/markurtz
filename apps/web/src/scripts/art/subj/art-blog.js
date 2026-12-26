// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* Writes, then a full stop: the pencil writes the line, lifts and taps a full stop, which stays
   in the finished drawing. */
export default scene({
  group: "general",
  lines: [
    "M1176.25 487.5L1232.5 405.94L1502.5 172.5L1547.5 223.13L1277.5 456.56Z",
    "M1232.5 405.94L1277.5 456.56",
    "M1457.5 211.88L1502.5 262.5",
    "M1176.25 510L1187.5 511.02L1198.75 513.77L1210 517.34L1221.25 520.5L1232.5 521.93L1243.75 520.64L1255 516.16L1266.25 508.85L1277.5 501.29L1288.75 495.1L1300 491.27L1311.25 490.39L1322.5 492.61L1333.75 497.57L1345 504.5L1356.25 512.29L1367.5 519.73L1378.75 525.63L1390 529.06L1401.25 529.48L1412.5 526.82L1423.75 521.52L1435 514.39L1446.25 506.57L1457.5 499.29L1468.75 493.7L1480 490.69L1491.25 490.72L1502.5 493.8L1513.75 499.44L1525 506.74L1536.25 514.56L1547.5 521.66L1558.75 526.91L1570 529.5L1581.25 529.01L1592.5 525.52L1603.75 519.58L1615 512.12L1626.25 504.33L1637.5 497.44L1648.75 492.53",
    "M1669 508a7 7 0 1 0 14 0a7 7 0 1 0 -14 0Z",
  ],
  dots: [[1176.25,487.5], [1502.5,172.5], [1547.5,223.13], [1232.5,405.94], [1277.5,456.56], [1457.5,211.88], [1502.5,262.5], [1176.25,510], [1648.75,492.53]],
  cfg: {skip:[4],jout:[1683,508],env:[[1200,522],[1150,468],[1419,208],[1198,399],[1305,305],[2034,186],[2034,248],[1928,340],[1799,451],[1793,148]]},
  draw: ({ W, T, V, D, rest, S, PI, lin, seg, bump, scl, tr, lengthOf }) => {
    const pt=(st,i,g)=>{const p=W(st,i),L=lengthOf(p),r=p.path.getPointAtLength(L*Math.max(0,Math.min(1,g)));return [r.x,r.y];};
    /* ===== Blog pencil: body 0, tip ring 1, ferrule 2, written line 3; full stop or underline 4 ===== */
    const PEN=[0,1,2],TIP=[1176.25,487.5],TOx=(p,rt)=>`${tr(p[0]-TIP[0],p[1]-TIP[1])} ${rt||""}`;
    const write=(st,q,a,b)=>{const g=seg(q,a,b);D(st,3,q<a?0.001:g);if(q>=a&&q<=b){const p=pt(st,3,g);T(st,PEN,TOx([p[0],p[1]-6*Math.abs(S(2*PI*6*g))]));return true;}return false;};
    return (st,ph,q)=>{if(ph!=="fn")return rest(st,ph,[4]);
   /* the pencil writes the line again, lifts, and at the peak taps a full stop; it goes back to rest */
   if(write(st,q,.06,.56))return V(st,[4],false);if(q<.06){T(st,PEN,tr(-30*seg(q,0,.06),-14*seg(q,0,.06)));D(st,3,1-seg(q,0,.06));V(st,[4],false);return;}
   const e=pt(st,3,1),dotp=[1676,500],u=seg(q,.56,.66),tap=bump(q,.66,.72),home=seg(q,.76,.94);
   const p=[e[0]+(dotp[0]-e[0])*u,e[1]+(dotp[1]-e[1])*u-36*S(PI*u)+(q>=.66&&q<.76?-20*(1-tap)*seg(q,.72,.76):0)];
   V(st,[4],q>=.69);T(st,[4],scl(1676,508,q<.69?0:Math.min(1,.4+lin(q,.69,.72))));
   T(st,PEN,q<.76?TOx(p):tr((p[0]-TIP[0])*(1-home),(p[1]-TIP[1])*(1-home)-30*S(PI*home)));};
  },
});
