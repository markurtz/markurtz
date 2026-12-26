// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { pulse } from "../art-kit-pulse";

/* Quick sign: the page top starts empty and the marker tip from the icon signs the stroke in,
   riding its head and coming to rest at its end, as in the icon (Mark, 2026-11-23). */
export default pulse({
  group: "general",
  lines: [
    "M1165.56 535.2C1181.59 506.34 1227.12 420.42 1261.75 362.06C1296.38 303.71 1347.89 221.42 1372.9 184.65C1397.91 147.89 1402.18 147.67 1411.38 141.9C1420.57 136.13 1425.7 148.95 1428.47 150.45C1428.47 150.45 1437.03 125.44 1428.47 150.45C1419.92 175.46 1395.77 240.87 1377.17 300.07C1358.58 359.28 1327.37 471.08 1317.33 505.27C1317.33 505.27 1306.64 525.15 1317.33 505.27C1328.01 485.4 1356.44 428.33 1381.45 385.57C1406.46 342.82 1441.94 282.33 1466.95 248.78C1491.96 215.22 1517.82 193.2 1531.08 184.65C1544.33 176.1 1543.47 195.34 1546.04 197.47C1546.04 197.47 1556.3 182.51 1546.04 197.47C1535.78 212.44 1505 256.68 1484.05 287.25C1463.1 317.82 1430.61 365.7 1419.92 381.3C1419.92 381.3 1413.51 370.61 1419.92 381.3C1426.34 391.99 1443.44 425.12 1458.4 445.42C1473.36 465.73 1491.96 492.45 1509.7 503.14C1527.44 513.83 1548.17 511.05 1565.28 509.55C1582.38 508.05 1604.39 497.15 1612.3 494.59",
  ],
  cfg: {skip:[0],max:1700,ends:true},
  draw: ({ f2, cl, seg, ease, put }) => {
    /* The monogram's teal marker tip (@markurtz/icons/mark.svg), placed on the stroke by matching the stroke's two ends. */
    const ENDS=[[2.5,21.6],[23.4,19.7]],TIP=[[23.78,19.58],[26.18,17.97],[27.04,16.51],[24.89,15.24],[24.02,16.7]];
    function addTip(r){const P=r.parts[0],s0=P.samples[0],s1=P.samples[P.samples.length-1];
   const [m0,m1]=ENDS,dx=m1[0]-m0[0],dy=m1[1]-m0[1],ex=s1[0]-s0[0],ey=s1[1]-s0[1],d2=dx*dx+dy*dy;
   const ar=(ex*dx+ey*dy)/d2,ai=(ey*dx-ex*dy)/d2;/* complex scale a = (s1 - s0) / (m1 - m0) */
   const pts=TIP.map(([x,y])=>{const u=x-m0[0],w=y-m0[1];return [s0[0]+ar*u-ai*w,s0[1]+ai*u+ar*w];}),sc=Math.hypot(ar,ai);
   const NS="http://www.w3.org/2000/svg",g=document.createElementNS(NS,"g"),tip=document.createElementNS(NS,"path");
   tip.setAttribute("d","M"+pts.map(q=>`${f2(q[0])} ${f2(q[1])}`).join("L")+"Z");tip.setAttribute("stroke-width",f2(.4*sc));tip.setAttribute("stroke-linejoin","round");
   tip.style.fill=tip.style.stroke="var(--mk)";g.appendChild(tip);r.svg.insertBefore(g,r.end);r.tipG=g;r.tipEnd=s1;}
    return (st,ph,q)=>{const r=st.r,p=ph==="fn"?.45*q:ph==="pre"?0:.45,key=ph+p;if(!r.tipG)addTip(r);
   r.parts[0].wrap.style.visibility=ph==="pre"?"hidden":"";r.tipG.style.visibility=ph==="pre"?"hidden":"";
   if(st.key===key)return;st.key=key;
   const v=ease(seg(p,.05,.42)),S=r.parts[0].samples,at=S[Math.round(cl(v)*(S.length-1))];r.tipG.style.opacity=String(Math.min(1,p/.05));
   r.tipG.setAttribute("transform",v>=.999?"":`translate(${f2(at[0]-r.tipEnd[0])} ${f2(at[1]-r.tipEnd[1])})`);
   /* the drift and the teal pulse run their whole loop while the stroke is signed, so the finished monogram
      rests unmoved and in ink */
   put(st,ph==="fn"?q:0,{},{reveal:v<.999?{0:Math.max(.002,v)}:null});};
  },
});
