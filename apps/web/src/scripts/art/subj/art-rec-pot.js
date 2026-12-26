// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* Pot: the boil builds, the lid nearly lifts twice, then pops, steam rises and it settles. The
   motion plays while the picture works (MOT in art-page.js: phases pre, fn and post, q runs
   0..1). cfg: the parts the marker leaves to the motion (skip), where the marker comes in or
   leaves (jin, jout), every point the picture reaches while it moves (env: field rows stop
   around them) and which line a small detail rides with (host). */
export default scene({
  group: "lab",
  lines: [
    "M1356.25 223.13L1423.75 223.13L1423.75 251.25L1356.25 251.25Z",
    "M1142.5 335.63L1637.5 335.63",
    "M1176.25 335.63L1198.75 543.75L1581.25 543.75L1603.75 335.63",
    "M1181.88 369.38L1114.38 369.38L1114.38 414.38L1187.5 414.38",
    "M1598.13 369.38L1665.63 369.38L1665.63 414.38L1592.5 414.38",
    "M1165 335.63L1167.77 322.43L1176.01 309.55L1189.52 297.32L1207.97 286.03L1230.9 275.96L1257.75 267.36L1287.85 260.45L1320.47 255.38L1354.8 252.29L1390 251.25L1425.2 252.29L1459.53 255.38L1492.15 260.45L1522.25 267.36L1549.1 275.96L1572.03 286.03L1590.48 297.32L1603.99 309.55L1612.23 322.43L1615 335.62",
    "M1300 200.63L1303.96 195L1307.61 189.38L1310.63 183.75L1312.79 178.13L1313.92 172.5L1313.92 166.88L1312.79 161.25L1310.62 155.63L1307.59 150L1303.95 144.38L1299.98 138.75L1296.02 133.13L1292.38 127.5L1289.36 121.88L1287.2 116.25L1286.08 110.63L1286.08 105L1287.22 99.38",
    "M1402.79 200.63L1400.62 195L1397.59 189.38L1393.95 183.75L1389.98 178.13L1386.02 172.5L1382.38 166.88L1379.36 161.25L1377.2 155.63L1376.08 150L1376.08 144.38L1377.22 138.75L1379.39 133.13L1382.42 127.5L1386.07 121.88L1390.04 116.25L1394 110.63L1397.64 105L1400.65 99.38",
    "M1469.36 200.63L1467.2 195L1466.08 189.38L1466.08 183.75L1467.22 178.13L1469.39 172.5L1472.42 166.88L1476.07 161.25L1480.04 155.63L1484 150L1487.64 144.38L1490.65 138.75L1492.81 133.13L1493.93 127.5L1493.91 121.88L1492.77 116.25L1490.6 110.63L1487.56 105L1483.91 99.38",
  ],
  dots: [[1356.25,223.13], [1423.75,223.13], [1423.75,251.25], [1356.25,251.25], [1142.5,335.63], [1637.5,335.63], [1176.25,335.63], [1198.75,543.75], [1581.25,543.75], [1603.75,335.63], [1181.88,369.38], [1114.38,369.38], [1114.38,414.38], [1187.5,414.38], [1598.13,369.38], [1665.63,369.38], [1665.63,414.38], [1592.5,414.38], [1165,335.63], [1615,335.62], [1300,200.63], [1287.22,99.38], [1402.79,200.63], [1400.65,99.38], [1469.36,200.63], [1483.91,99.38]],
  cfg: {skip:[6,7,8],jin:[1114.38,369.38],env:[[1108.1,375.7],[1108.1,409.4],[1113.7,420.7],[1612.8,316.9],[1666.9,368.1],[1191.9,545.3],[1528.6,550.1],[1277.1,99.8],[1277.4,83.9],[1501.9,50.3],[1173.6,282.3],[1505.6,110.8]]},
  draw: ({ T, V, rest, S, PI, f, sm, seg, bump }) => {
    /* ================= pot: body [1,2,3,4], lid [0,5], steam [6,7,8] ================= */
    const BODY=[1,2,3,4],LID=[0,5],STEAM=[6,7,8];
    /* the boil builds: soft bobs that grow faster and taller between a and b */
    const build=(q,a,b)=>{const g=seg(q,a,b),on=q>a?1:0,fr=4+9*g;return on*(.6+3.4*g)*Math.pow(Math.max(0,S(2*PI*fr*q)),2);};
    /* a lid landing: drops from `h` at t and bounces twice */
    const land=(q,t,h)=>{const u=q-t;if(u<0)return h;if(u<.05)return h*(1-sm(u/.05));if(u<.09)return 4*bump(u,.05,.09);if(u<.12)return 1.5*bump(u,.09,.12);return 0;};
    const wisp=(st,i,q,a,b,amp,rest)=>{const p=(q-a)/(b-a);
   if(q>=rest){const u=seg(q,rest,rest+.06);T(st,[i],`translate(0 ${f(10*(1-u))})`);V(st,[i],true,u);return;}
   if(p<=0||p>=1){V(st,[i],false);return;}T(st,[i],`translate(${f(amp*S(2*PI*p*1.2))} ${f(20-80*p)})`);V(st,[i],true,Math.min(1,S(PI*p)*1.4));};
    const shiver=(st,q,g)=>T(st,BODY,`translate(${f(.9*g*S(2*PI*31*q))} 0)`);
    /* 2: the lid nearly lifts twice (.32, .46), then pops for real at .62 */
    return (st,ph,q)=>{if(ph!=="fn")return rest(st,ph,STEAM);
   const g=seg(q,.06,.6);let y=q<.6?build(q,.06,.6)*.7+7*bump(q,.29,.36)+11*bump(q,.43,.5):0;
   if(q>=.6)y=q<.65?30*sm((q-.6)/.05):land(q,.69,30);
   T(st,LID,`translate(0 ${f(-y)})`);shiver(st,q,q<.62?g:0);
   STEAM.forEach((i,n)=>{if(q<.6){const t=[.3,.44,.44][n];wisp(st,i,q,t,t+.12,5,2);}else wisp(st,i,q,.61+n*.02,.88+n*.02,9,.9);});};
  },
});
