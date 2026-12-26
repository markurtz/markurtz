// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { pulse } from "../art-kit-pulse";

/* Focus and shutter: the rings turn and the lens breathes as the focus light glows, the shutter
   presses, and the shutter blinks in the lens with a soft flash. */
export default pulse({
  group: "studio",
  lines: [
    "M1075 268.13L1091.88 228.75L1198.75 211.88L1271.88 223.13L1300 161.25L1339.38 144.38L1446.25 144.38L1485.63 161.25L1513.75 223.13L1676.88 223.13L1705 251.25L1705 481.88L1682.5 510L1097.5 510L1075 481.88Z",
    "M1305.63 369.38a129.38 129.38 0 1 0 258.75 0a129.38 129.38 0 1 0 -258.75 0Z",
    "M1336.56 369.38a98.44 98.44 0 1 0 196.88 0a98.44 98.44 0 1 0 -196.88 0Z",
    "M1381.56 335.63L1488.44 335.63L1488.44 405.94L1381.56 405.94Z",
    "M1356.25 121.88L1429.38 121.88L1429.38 144.38L1356.25 144.38Z",
    "M1575.63 189.38L1660 189.38L1660 223.13L1575.63 223.13Z",
    "M1586.88 431.25a16.88 16.88 0 1 0 33.75 0a16.88 16.88 0 1 0 -33.75 0Z",
    "M1266.25 273.75a11.25 11.25 0 1 0 22.5 0a11.25 11.25 0 1 0 -22.5 0Z",
    "M1184.01 226.49L1199.66 243.68L1213.03 263.88L1223.8 286.57L1231.69 311.2L1236.51 337.14L1238.13 363.75L1236.51 390.36L1231.69 416.3L1223.8 440.93L1213.03 463.62L1199.66 483.82L1184.01 501.01",
    "M1117.19 211.88L1120.58 203.44L1129.84 197.26L1142.5 195L1155.16 197.26L1164.42 203.44L1167.81 211.88",
  ],
  dots: [[1091.88,228.75], [1271.88,223.13], [1300,161.25], [1485.63,161.25], [1513.75,223.13], [1676.88,223.13], [1705,251.25], [1705,481.88], [1682.5,510], [1097.5,510], [1075,481.88], [1381.56,335.63], [1488.44,335.63], [1488.44,405.94], [1381.56,405.94], [1356.25,121.88], [1429.38,121.88], [1429.38,144.38], [1356.25,144.38], [1575.63,189.38], [1660,189.38], [1660,223.13], [1575.63,223.13], [1184.01,226.49], [1184.01,501.01], [1117.19,211.88], [1167.81,211.88]],
  draw: ({ NS, f2, seg, bump, loop, mul, T, Rot, Sc, put, extra, hideExtras }) => (st,ph,q)=>{const r=st.r,P=r.parts,p=loop(ph==="fn"?q:0),key=ph+p;if(st.key===key)return;st.key=key;hideExtras(r);
   const lc=P[1].c,out={},tint={},f=bump(seg(p,.04,.38)),z=1+.05*f,lens=Sc(z,z,lc);
   out[1]=mul(lens,Rot(55*f,lc));out[2]=mul(lens,Rot(-55*f,lc));out[3]=lens;tint[7]=.6*f;
   out[5]=T(0,bump(seg(p,.4,.5))*r.S*.02);
   const sig=seg(p,.46,.72),sb=bump(sig);
   if(sig>0&&sig<1){out[3]=mul(lens,Sc(1,1-.95*sb,P[3].c));
     const lr=(P[2].bb[2]-P[2].bb[0])/2,c=extra(r,"_lensFlash",()=>{const c=document.createElementNS(NS,"circle");c.style.fill="var(--mk)";return c;});
     c.setAttribute("cx",f2(lc[0]));c.setAttribute("cy",f2(lc[1]));c.setAttribute("r",f2(lr*.9));c.style.opacity=String(.35*sb);tint[2]=sb*.8;}
   put(st,p,out,{tint});},
});
