// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* Two small tosses, then the flip, from the hand on the handle. A ripple of hot oil under the
   food builds and sends out one big ripple on landing. */
export default scene({
  group: "lab",
  lines: [
    "M1207.19 383.44L1235.31 383.44L1235.31 411.56L1207.19 411.56Z",
    "M1252.19 380.63a14.06 14.06 0 1 0 28.13 0a14.06 14.06 0 1 0 -28.13 0Z",
    "M1297.19 389.06L1325.31 389.06L1325.31 417.19L1297.19 417.19Z",
    "M1342.19 377.81a14.06 14.06 0 1 0 28.13 0a14.06 14.06 0 1 0 -28.13 0Z",
    "M1387.19 386.25L1415.31 386.25L1415.31 414.38L1387.19 414.38Z",
    "M1432.19 383.44a14.06 14.06 0 1 0 28.13 0a14.06 14.06 0 1 0 -28.13 0Z",
    "M1108.75 330L1558.75 330",
    "M1558.75 330L1556.83 348.36L1551.08 366.4L1541.62 383.81L1528.61 400.31L1512.25 415.61L1492.85 429.44L1470.72 441.57L1446.25 451.78L1419.85 459.92L1391.98 465.83L1363.12 469.42L1333.75 470.63L1304.38 469.42L1275.52 465.83L1247.65 459.92L1221.25 451.78L1196.78 441.57L1174.65 429.44L1155.25 415.61L1138.89 400.31L1125.88 383.81L1116.42 366.4L1110.67 348.36L1108.75 330",
    "M1555.94 318.75L1761.25 296.25L1764.06 321.56L1558.75 344.06",
    "M1240.00 446.00L1247.50 446.46L1255.00 447.29L1262.50 447.35L1270.00 446.00L1277.50 443.85L1285.00 442.46L1292.50 443.20L1300.00 446.00L1307.50 449.27L1315.00 450.83L1322.50 449.51L1330.00 446.00L1337.50 442.49L1345.00 441.17L1352.50 442.73L1360.00 446.00L1367.50 448.80L1375.00 449.54L1382.50 448.15L1390.00 446.00L1397.50 444.65L1405.00 444.71L1412.50 445.54L1420.00 446.00",
  ],
  dots: [[1207.19,383.44], [1235.31,383.44], [1235.31,411.56], [1207.19,411.56], [1297.19,389.06], [1325.31,389.06], [1325.31,417.19], [1297.19,417.19], [1387.19,386.25], [1415.31,386.25], [1415.31,414.38], [1387.19,414.38], [1108.75,330], [1558.75,330], [1558.75,330], [1108.75,330], [1555.94,318.75], [1761.25,296.25], [1764.06,321.56], [1558.75,344.06], [1240,446], [1420,446]],
  cfg: {jin:[1108.75,330],jout:[1764.06,321.56],env:[[1102,336],[1455,452],[1775,303],[1227,480],[1092,400],[1081,387],[1206,224],[1478,181]]},
  draw: ({ W, T, rest, S, PI, f, seg, bump, ring, rot, tr }) => {
    const C=Math.cos;
    /* ===== Wok (sizzle removed): food 0-5, rim 6, bowl 7, handle 8; heat parts from 9 ===== */
    const FD=[0,1,2,3,4,5],WK=[6,7,8],HAND=[1762,309],FC=[[1221,397],[1266,381],[1311,403],[1356,378],[1401,400],[1446,383]];
    const wT=w=>`${tr(w.x,w.y)} ${rot(w.a,...HAND)}`;
    const wP=(w,x,y)=>{const r=w.a*PI/180,dx=x-HAND[0],dy=y-HAND[1];return [HAND[0]+dx*C(r)-dy*S(r)+w.x,HAND[1]+dx*S(r)+dy*C(r)+w.y];};
    function toss(st,q,wk,sl,t0,t1,h,spin,back,hop){FD.forEach((i,n)=>{const a=t0+n*.014,b=t1+n*.014,[cx,cy]=FC[n];
   if(q<a){const w=wk(q),s=sl(q);T(st,[i],`${wT(w)} ${tr(s[0],s[1]-(hop?hop(q,n):0))}`);return;}
   if(q>=b){T(st,[i],wT(wk(q)));return;}
   const L0=wP(wk(a),cx+sl(a)[0],cy+sl(a)[1]),E=wP(wk(b),cx,cy),u=(q-a)/(b-a);
   const x=L0[0]*(1-u)+E[0]*u+back*S(PI*u),y=L0[1]*(1-u)+E[1]*u-h*4*u*(1-u);T(st,[i],`${tr(x-cx,y-cy)} ${rot(spin*u*(n%2?1:-1),cx,cy)}`);});}
    /* rec-5's motion: two small tosses, then the big flip; heat(q) 0..1 builds through the tosses, then the landing is the peak */
    const sm1=(q,a)=>[bump(q,a,a+.08),bump(q,a+.07,a+.13)];
    const wk5=q=>{const [p1,k1]=sm1(q,.06),[p2,k2]=sm1(q,.24),P=seg(q,.44,.58),K=seg(q,.58,.64),c=bump(q,.8,.9);
   return {a:-1.2*(p1+p2)+1.6*(k1+k2)-3*P*(1-K)+3.6*K*(1-seg(q,.66,.78))-1.4*c+.8*ring(q,.88,1,1.5),x:-12*(p1+p2)+6*(k1+k2)-30*P*(1-K)+12*K*(1-seg(q,.68,.84)),y:-7*K*(1-seg(q,.66,.76))+5*c};};
    const sl5=q=>{const P=seg(q,.44,.58);return [-12*(bump(q,.06,.16)+bump(q,.24,.34))-32*P,-6*P];};
    const hop5=(q,n)=>{const h=a=>{const u=(q-a-n*.006)/.1;return u>0&&u<1?40*4*u*(1-u):0;};return h(.12)+h(.3);};
    const base5=(st,q)=>{toss(st,q,wk5,sl5,.58,.8,175,360,30,hop5);T(st,WK,wT(wk5(q)));return wk5(q);};
    const heat=q=>.25+.45*seg(q,.04,.44),peak=q=>bump(q,.84,.97);
    /* rec-8 hot oil: a ripple line along the bottom under the food (9), part of the drawing. It ripples harder and faster as it heats;
    the landing sends one big ripple out (the peak), then it calms to its resting line */
    const OIL=(st,amp,ph0)=>{const p=W(st,9);if(!p.o0){p.o0=1;p.dots.forEach(n=>{n.cy0=+n.el.getAttribute("cy");});}
   let d="";for(let k=0;k<=24;k++){const x=1240+k*(180/24),e=S(PI*k/24);d+=(k?"L":"M")+f(x)+" "+f(446+amp*e*S(2*PI*(k/24)*3+ph0));}
   p.copies.forEach(c=>c.setAttribute("d",d));};
    return (st,ph,q)=>{if(ph!=="fn"){OIL(st,5,0);return rest(st,ph);}
   const w=base5(st,q),H=heat(q),amp=4+6*H*(q<.5?1:.6)+10*peak(q),ph0=2*PI*(2*q+6*q*q);OIL(st,amp,ph0);T(st,[9],wT(w));};
  },
});
