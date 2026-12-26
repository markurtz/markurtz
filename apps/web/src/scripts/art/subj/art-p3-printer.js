// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { card } from "../art-kit-cards";

/* Printer: the head lays each layer, left then right; at the peak the part is done, the head
   lifts and the part bumps. */
export default card({
  group: "lab",
  lines: [
    "M1120 110.63L1660 110.63L1660 549.38L1120 549.38Z",
    "M1333.75 189.38L1446.25 189.38L1446.25 256.88L1333.75 256.88Z",
    "M1373.13 256.88L1406.88 256.88L1390 285Z",
    "M1120 189.38L1660 189.38",
    "M1176.25 510L1603.75 510",
    "M1294.38 493.13L1485.63 493.13",
    "M1302.81 470.63L1477.19 470.63",
    "M1311.25 448.13L1468.75 448.13",
    "M1319.69 425.63L1460.31 425.63",
    "M1328.13 403.13L1451.88 403.13",
  ],
  dots: [[1120,110.63], [1660,110.63], [1660,549.38], [1120,549.38], [1333.75,189.38], [1446.25,189.38], [1446.25,256.88], [1333.75,256.88], [1373.13,256.88], [1406.88,256.88], [1390,285], [1120,189.38], [1660,189.38], [1176.25,510], [1603.75,510], [1294.38,493.13], [1485.63,493.13], [1302.81,470.63], [1477.19,470.63], [1311.25,448.13], [1468.75,448.13], [1319.69,425.63], [1460.31,425.63], [1328.13,403.13], [1451.88,403.13]],
  order: [0,3,1,2,4,5,6,7,8,9],
  cfg: {skip:[5,6,7,8,9],env:[[1113.7,116.9],[1511.5,555.7],[1113.7,551.9],[1113.7,485],[1113.7,384.6],[1113.7,301],[1113.7,200.6],[1239.6,108.1]],max:2300},
  draw: ({ f, lin, bump, scl, T, V, D, B, BU, def }) => {
    const trAbs=(x,y)=>`translate(${f(x)} ${f(y||0)})`;
    return def([5,6,7,8,9],(st,q)=>{const L=[5,6,7,8,9],hd=BU(st,[2,3]);let hx=0;L.forEach((i,k)=>{const a=.04+k*.11,b=a+.11,u=lin(q,a,b),bb=B(st,i);V(st,[i],q>=a);D(st,i,q>=b?1:Math.max(.003,u));if(q>=a&&q<b){const x=k%2?bb.r-(bb.w*u):bb.x+bb.w*u;hx=x-hd.cx;}});
   if(q>=.59)hx=0;const lift=-26*bump(q,.6,.86);T(st,[2,3],trAbs(hx,2.8*lift));
   const ob=BU(st,L);T(st,L,scl(ob.cx,ob.b,1+.06*bump(q,.6,.76)));});
  },
});
