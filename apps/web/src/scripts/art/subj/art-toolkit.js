// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* Line up the shot: the tape's tongue stretches out and snaps back; the camera tilts and focuses
   in and out; the shutter fires at the peak and the belt jolts. */
export default scene({
  group: "general",
  lines: [
    "M1035.63 217.5L1744.38 217.5L1744.38 268.13L1035.63 268.13Z",
    "M1356.25 200.63L1423.75 200.63L1423.75 285L1356.25 285Z",
    "M1142.5 268.13L1204.38 268.13L1204.38 296.25L1142.5 296.25Z",
    "M1159.38 296.25L1187.5 296.25L1187.5 470.63L1159.38 470.63Z",
    "M1114.38 470.63L1232.5 470.63L1232.5 515.63L1114.38 515.63Z",
    "M1294.38 352.5L1485.63 352.5L1485.63 476.25L1294.38 476.25Z",
    "M1353.44 414.38a36.56 36.56 0 1 0 73.13 0a36.56 36.56 0 1 0 -73.13 0Z",
    "M1361.88 330L1418.13 330L1418.13 352.5L1361.88 352.5Z",
    "M1553.13 386.25a67.5 67.5 0 1 0 135 0a67.5 67.5 0 1 0 -135 0Z",
    "M1598.13 386.25a22.5 22.5 0 1 0 45 0a22.5 22.5 0 1 0 -45 0Z",
    "M1328.13 268.13L1350.63 352.5",
    "M1451.88 268.13L1429.38 352.5",
    "M1620.63 268.13L1620.63 318.75",
    "M1676.88 425.63L1727.5 442.5L1721.88 465",
  ],
  dots: [[1035.63,217.5], [1744.38,217.5], [1744.38,268.13], [1035.63,268.13], [1356.25,200.63], [1423.75,200.63], [1423.75,285], [1356.25,285], [1142.5,268.13], [1204.38,268.13], [1204.38,296.25], [1142.5,296.25], [1159.38,296.25], [1187.5,296.25], [1187.5,470.63], [1159.38,470.63], [1114.38,470.63], [1232.5,470.63], [1232.5,515.63], [1114.38,515.63], [1294.38,352.5], [1485.63,352.5], [1485.63,476.25], [1294.38,476.25], [1361.88,330], [1418.13,330], [1418.13,352.5], [1361.88,352.5], [1328.13,268.13], [1350.63,352.5], [1451.88,268.13], [1429.38,352.5], [1620.63,268.13], [1620.63,318.75], [1676.88,425.63], [1727.5,442.5], [1721.88,465]],
  cfg: {jout:[1721.88,465],env:[[1029,267],[1784,461],[1808,469],[1098,518]]},
  draw: ({ W, T, rest, S, PI, f, lin, seg, bump, ring, rot, scl, tr }) => {
    /* ===== Toolkit tk-7: tk-6, but the tape's tongue (13) stretches out of the case instead of the whole tab sliding ===== */
    const HM=[2,3,4],CM=[5,6,7,10,11],BT=[0,1],DIR=[.9487,.3162],T0=[1676.88,425.63];
    const tongue=(st,L,sw)=>{const p=W(st,13);if(!p.n0){p.n0=p.dots.reduce((a,n)=>{const d=Math.hypot(+n.el.getAttribute("cx")-T0[0],+n.el.getAttribute("cy")-T0[1]);return !a||d<a.d?{n,d}:a;},null).n;}
   const sx=T0[0]-L*DIR[0],sy=T0[1]-L*DIR[1];p.copies.forEach(c=>c.setAttribute("d",`M${f(sx)} ${f(sy)}L1727.5 442.5L1721.88 465`));
   p.n0.el.setAttribute("cx",f(sx));p.n0.el.setAttribute("cy",f(sy));T(st,[13],`${rot(sw,1620,268)} ${tr(L*DIR[0],L*DIR[1])}`);};
    return (st,ph,q)=>{if(ph!=="fn"){rest(st,ph);if(W(st,13).n0)tongue(st,0,0);T(st,[13]);return;}
   /* the tape measures out to the subject; the camera tilts to aim and the lens focuses in and out, finer each time;
      at the peak the shutter fires (the lens snaps shut and open) and the whole belt jolts; then it settles */
   const L=90*seg(q,.04,.2)*(1-lin(q,.24,.29)),sw=8*ring(q,.28,.5,2);T(st,[8,9,12],rot(sw,1620,268));tongue(st,L,sw);
   const aim=seg(q,.26,.36)*(1-seg(q,.8,.92)),x=lin(q,.34,.66),foc=(.22-.16*x)*S(2*PI*2.5*x)*(q<.66?1:0);
   T(st,CM.filter(i=>i!==6),rot(-9*aim,1390,268));
   const shut=bump(q,.68,.76);T(st,[6],`${rot(-9*aim,1390,268)} ${scl(1390,414,Math.max(.12,1+foc-.88*shut))}`);
   const jolt=bump(q,.72,.8);T(st,BT,tr(0,4*jolt));T(st,HM,rot(6*jolt-2*ring(q,.8,.98,2),1173,268));};
  },
});
