// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { card } from "../art-kit-cards";

/* Instant print: the print is shaken while the picture develops; the sun appears at the peak and
   the print hops. */
export default card({
  group: "studio",
  lines: [
    "M1255 116.25L1525 116.25L1525 465L1255 465Z",
    "M1283.13 144.38L1496.88 144.38L1496.88 369.38L1283.13 369.38Z",
    "M1415.31 200.63a19.69 19.69 0 1 0 39.38 0a19.69 19.69 0 1 0 -39.38 0Z",
    "M1294.38 414.38L1423.75 414.38",
    "M1288.75 341.25L1350.63 285L1401.25 318.75L1491.25 256.88",
  ],
  dots: [[1255,116.25], [1525,116.25], [1525,465], [1255,465], [1283.13,144.38], [1496.88,144.38], [1496.88,369.38], [1283.13,369.38], [1294.38,414.38], [1423.75,414.38], [1288.75,341.25], [1350.63,285], [1401.25,318.75], [1491.25,256.88]],
  order: [0,1,3,4,2],
  cfg: {skip:[4,2],env:[[1525,431.9],[1546.7,258.8],[1535.8,378.6],[1557.6,189.5],[1546.6,309.3],[1255.2,487.5],[1245.8,449],[1235.2,361.2],[1231.3,328.3],[1223.4,262.5],[1216.8,207.6],[1210.2,152.8],[1569.2,135.9],[1525.2,92.9]],max:2300},
  draw: ({ S, PI, lin, bump, pop, rot, scl, tr, X, Y, T, V, seq, B, def }) => def([3,4],(st,q)=>{const env=bump(q,.04,.52),a=7*S(2*PI*4*lin(q,.04,.52))*env,h=8*bump(q,.54,.72);
   T(st,[0,1,2,3],tr(0,-h)+" "+rot(a,X(160),Y(144)));seq(st,q,[[3,.1,.48]]);
   V(st,[4],q>=.54);const b=B(st,4),s=Math.max(.001,pop(q,.54,.74));T(st,[4],tr(0,-h)+" "+scl(b.cx,b.cy,s));}),
});
