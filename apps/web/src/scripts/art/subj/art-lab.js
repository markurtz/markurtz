// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* Fizz climbs the neck: the level rises toward the neck, the bubbles swell and speed up, burst
   out of the neck at the peak, and it all settles back. */
export default scene({
  group: "lab",
  lines: [
    "M1315.47 470.63a18.28 18.28 0 1 0 36.56 0a18.28 18.28 0 1 0 -36.56 0Z",
    "M1399.84 436.88a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1468.75 487.5a11.25 11.25 0 1 0 22.5 0a11.25 11.25 0 1 0 -22.5 0Z",
    "M1316.88 144.38L1463.13 144.38",
    "M1429.38 144.38L1429.38 268.13L1575.63 526.88",
    "M1350.63 144.38L1350.63 268.13L1204.38 526.88L1575.63 526.88",
    "M1280.31 397.5L1499.69 397.5",
  ],
  dots: [[1316.88,144.38], [1463.13,144.38], [1429.38,144.38], [1575.63,526.88], [1350.63,144.38], [1204.38,526.88], [1575.63,526.88], [1280.31,397.5], [1499.69,397.5]],
  cfg: {env:[[1311,151],[1334,292],[1252,438],[1210,512],[1199,532],[1209,533],[1579,523],[1506,391],[1446,280],[1475,332],[1546,453],[1341,100],[1347,33],[1433,34],[1350,-54],[1421,-73]]},
  draw: ({ T, V, rest, S, PI, lin, seg, bump, scl, tr }) => {
    /* ===== Lab flask: bubbles 0,1,2; rim 3; right wall 4; left wall and base 5; liquid 6. Base center 1390,527 ===== */
    const BB=[0,1,2],BC=[[1334,471],[1412,437],[1480,488]];
    const wl=y=>1350.63-(y-268.13)*(146.25/258.75),wr=y=>1429.38+(y-268.13)*(146.25/258.75);
    return (st,ph,q)=>{if(ph!=="fn")return rest(st,ph);
   /* fizz: the level climbs toward the neck, bubbles swell and speed up; at the peak they burst out of the neck; it all settles back */
   const rise=seg(q,.08,.64)*(1-seg(q,.72,.92)),y=397.5-95*rise,sx=(wr(y)-wl(y))/(1499.69-1280.31);
   T(st,[6],`${tr(0,y-397.5)} ${scl(1390,397.5,sx,1)}`);
   const burst=lin(q,.64,.8),back=seg(q,.82,.96);
   BB.forEach((i,n)=>{const [cx,cy]=BC[n];if(q<.64){const j=2*PI*(3*q+6*q*q)+n*2;T(st,[i],`${tr(3*S(j*1.7)+(1390-cx)*rise*.45,-(cy-y-60)*rise*.85-8*Math.abs(S(j)))} ${scl(cx,cy,1+.15*rise)}`);V(st,[i],true);}
     else if(q<.8){const tx=(1390-cx)*.45+(1390-cx)*.55*burst+18*(n-1)*burst,ty=150-cy-260*burst*burst;T(st,[i],`${tr(tx,ty)} ${scl(cx,cy,1.3-.5*burst)}`);V(st,[i],burst<.95);}
     else{V(st,[i],true);T(st,[i],scl(cx,cy,Math.max(.02,back)));}});
   T(st,[3,4,5],tr(0,-5*bump(q,.62,.7)));};
  },
});
