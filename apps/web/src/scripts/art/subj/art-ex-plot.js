// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { card } from "../art-kit-cards";

/* Plot on a clipboard: points are plotted one by one; the fit line is drawn through them at the
   peak and settles. */
export default card({
  group: "lab",
  lines: [
    "M1176.25 133.13L1603.75 133.13L1603.75 555L1176.25 555Z",
    "M1333.75 110.63L1446.25 110.63L1446.25 150L1333.75 150Z",
    "M1278.91 470.63a9.84 9.84 0 1 0 19.69 0a9.84 9.84 0 1 0 -19.69 0Z",
    "M1335.16 341.25a9.84 9.84 0 1 0 19.69 0a9.84 9.84 0 1 0 -19.69 0Z",
    "M1391.41 375a9.84 9.84 0 1 0 19.69 0a9.84 9.84 0 1 0 -19.69 0Z",
    "M1447.66 251.25a9.84 9.84 0 1 0 19.69 0a9.84 9.84 0 1 0 -19.69 0Z",
    "M1503.91 285a9.84 9.84 0 1 0 19.69 0a9.84 9.84 0 1 0 -19.69 0Z",
    "M1232.5 189.38L1232.5 498.75L1558.75 498.75",
    "M1255 459.38L1541.88 228.75",
  ],
  dots: [[1176.25,133.13], [1603.75,133.13], [1603.75,555], [1176.25,555], [1333.75,110.63], [1446.25,110.63], [1446.25,150], [1333.75,150], [1232.5,189.38], [1232.5,498.75], [1558.75,498.75], [1255,459.38], [1541.88,228.75]],
  order: [0,1,7,2,3,4,5,6,8],
  cfg: {skip:[2,3,4,5,6,8],max:2300},
  draw: ({ bump, ring, rot, scl, T, seq, B, POP, def }) => def([3,4,5,6,7,8],(st,q)=>{[3,4,5,6,7].forEach((i,k)=>POP(st,[i],q,.05+k*.07,.15+k*.07));seq(st,q,[[8,.46,.6]]);
   const l=B(st,8);if(q>=.46)T(st,[8],rot(4*ring(q,.6,.9,1.5),l.cx,l.cy));const c=B(st,1);T(st,[1],scl(c.cx,c.cy,1+.2*bump(q,.6,.7)));}),
});
