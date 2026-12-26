// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { card } from "../art-kit-cards";

/* Branch and merge: a branch grows off the line, gets a commit, and merges back; the merge
   commit pops. */
export default card({
  group: "professional",
  lines: [
    "M1153.75 420a22.5 22.5 0 1 0 45 0a22.5 22.5 0 1 0 -45 0Z",
    "M1288.75 420a22.5 22.5 0 1 0 45 0a22.5 22.5 0 1 0 -45 0Z",
    "M1423.75 420a22.5 22.5 0 1 0 45 0a22.5 22.5 0 1 0 -45 0Z",
    "M1558.75 420a22.5 22.5 0 1 0 45 0a22.5 22.5 0 1 0 -45 0Z",
    "M1423.75 273.75a22.5 22.5 0 1 0 45 0a22.5 22.5 0 1 0 -45 0Z",
    "M1086.25 420L1693.75 420",
    "M1311.25 420L1378.75 273.75L1513.75 273.75L1581.25 420",
  ],
  dots: [[1086.25,420], [1693.75,420], [1311.25,420], [1378.75,273.75], [1513.75,273.75], [1581.25,420]],
  order: [5,6,0,1,2,3,4],
  cfg: {skip:[6,3,4],env:[[1169.9,448.8],[1079.9,426.3],[1375.9,280.1],[1555.6,348.5],[1466.2,253.8]],max:2300},
  draw: ({ bump, scl, T, seq, B, POP, def }) => def([1,5,6],(st,q)=>{seq(st,q,[[1,.06,.48]]);POP(st,[6],q,.26,.38);POP(st,[5],q,.5,.66);
   [2,3,4].forEach((i,k)=>{const b=B(st,i);T(st,[i],scl(b.cx,b.cy,1+.25*bump(q,.6+k*.04,.72+k*.04)));});}),
});
