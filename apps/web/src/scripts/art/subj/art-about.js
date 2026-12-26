// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* Waves hello: an arm comes up and waves three times, the middle wave biggest, then goes back
   down; the head tips toward it. */
export default scene({
  group: "general",
  lines: [
    "M1305.63 245.63a84.38 84.38 0 1 0 168.75 0a84.38 84.38 0 1 0 -168.75 0Z",
    "M1193.13 543.75L1196.91 508.63L1208.11 474.87L1226.3 443.75L1250.79 416.47L1280.62 394.09L1314.66 377.45L1351.59 367.21L1390 363.75L1428.41 367.21L1465.34 377.45L1499.38 394.09L1529.21 416.47L1553.7 443.75L1571.89 474.87L1583.09 508.63L1586.88 543.75",
    "M1548 432L1604 344L1622 276",
  ],
  dots: [[1193.13,543.75], [1586.88,543.75], [1548,432], [1622,276]],
  cfg: {skip:[2],env:[[1300,265],[1300,239],[1353,168],[1410,155],[1187,550],[1207,473],[1579,537],[1585,500],[1626,381],[1491,218],[1666,301],[1641,276]]},
  draw: ({ T, V, rest, S, PI, lin, seg, bump, rot, scl }) => {
    /* ===== About: head 0 (center 1390,245), shoulders 1; arm 2 (ab-2) ===== */
    return (st,ph,q)=>{if(ph!=="fn"){rest(st,ph);return V(st,[2],false);}
   /* the arm comes up, waves three times, the middle wave biggest, then goes back down; the head tips toward it */
   const up=seg(q,.06,.26)*(1-seg(q,.8,.94)),w=q>.26&&q<.8?(8+10*bump(q,.26,.8))*S(2*PI*3*lin(q,.26,.8)):0;
   V(st,[2],up>.12);T(st,[2],`${rot(70*(1-up)+w,1548,432)} ${scl(1548,432,Math.max(.05,up))}`);T(st,[0],rot(5*up+.3*w,1390,330));};
  },
});
