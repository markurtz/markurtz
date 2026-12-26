// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* An empty editor: the code is typed line by line with the indents all wrong; at the peak it
   formats on save, every line snaps to its indent, the three lights come on and the window
   bumps. */
export default scene({
  group: "general",
  lines: [
    "M1125.63 144.38L1609.38 144.38L1609.38 515.63L1125.63 515.63Z",
    "M1150.94 166.88a8.44 8.44 0 1 0 16.88 0a8.44 8.44 0 1 0 -16.88 0Z",
    "M1184.69 166.88a8.44 8.44 0 1 0 16.88 0a8.44 8.44 0 1 0 -16.88 0Z",
    "M1218.44 166.88a8.44 8.44 0 1 0 16.88 0a8.44 8.44 0 1 0 -16.88 0Z",
    "M1631.88 498.75L1655.21 455.53L1679.46 486.56Z",
    "M1655.21 455.53L1783.76 355.1L1808 386.13L1679.46 486.56Z",
    "M1783.76 355.1L1814.79 330.86L1839.03 361.89L1808 386.13Z",
    "M1125.63 189.38L1609.38 189.38",
    "M1204.38 217.5L1204.38 487.5",
    "M1238.13 245.63L1418.13 245.63",
    "M1283.13 290.63L1502.5 290.63",
    "M1328.13 335.63L1435 335.63",
    "M1328.13 380.63L1536.25 380.63",
    "M1283.13 425.63L1412.5 425.63",
    "M1238.13 470.63L1339.38 470.63",
  ],
  dots: [[1125.63,144.38], [1609.38,144.38], [1609.38,515.63], [1125.63,515.63], [1631.88,498.75], [1655.21,455.53], [1679.46,486.56], [1655.21,455.53], [1783.76,355.1], [1808,386.13], [1679.46,486.56], [1783.76,355.1], [1814.79,330.86], [1839.03,361.89], [1808,386.13], [1125.63,189.38], [1609.38,189.38], [1204.38,217.5], [1204.38,487.5], [1238.13,245.63], [1418.13,245.63], [1283.13,290.63], [1502.5,290.63], [1328.13,335.63], [1435,335.63], [1328.13,380.63], [1536.25,380.63], [1283.13,425.63], [1412.5,425.63], [1238.13,470.63], [1339.38,470.63]],
  cfg: {skip:[9,10,11,12,13,14],env:[[1515.4,521.9],[1120.8,521.9],[1119.3,413.8],[1119.3,282.2],[1119.3,172.6],[1411.9,143.1],[1609.2,143.1],[1839,361.9]]},
  draw: ({ T, V, D, rest, lin, seg, bump, ring, scl, tr }) => {
    const CL=[[9,1238.13],[10,1283.13],[11,1328.13],[12,1328.13],[13,1283.13],[14,1238.13]],CD=[1,2,3],CDC=[1159.4,1193.1,1226.9];
    /* how far each line is typed off its indent: everything lands flush left, give or take */
    const OFF=CL.map(([,x0],k)=>(1238.13-x0)+(k%2?18:6));
    return (st,ph,q)=>{if(ph!=="fn")return rest(st,ph,[9,10,11,12,13,14]);
   /* the code is typed line by line, faster each time, with the indents all wrong; at the peak it formats on save:
      every line snaps to its indent with a small overshoot, the three lights come on together and the window bumps */
   CL.forEach(([i,x0],k)=>{const a=.04+k*.075-k*k*.003,b=a+.065-k*.006;V(st,[i],q>=a);D(st,i,q>=b?1:Math.max(.003,lin(q,a,b)));
     const sn=1-seg(q,.56,.63),o=-6*ring(q,.62,.86,1.5)*(x0>1240?1:0);T(st,[i],tr(OFF[k]*sn+o));});
   const e=bump(q,.6,.74);CD.forEach((i,k)=>T(st,[i],scl(CDC[k],166.9,1+.3*e)));T(st,[0,7],scl(1367.5,330,1+.015*bump(q,.62,.74)));};
  },
});
