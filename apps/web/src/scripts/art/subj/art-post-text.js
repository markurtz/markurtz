// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* A blank page: the pencil scribbles and the lines fill in, faster; at the peak the last line
   lands and the pencil lifts and taps. */
export default scene({
  group: "general",
  lines: [
    "M1176.25 133.13L1525 133.13L1525 532.5L1176.25 532.5Z",
    "M1541.88 453.75L1565.21 410.53L1589.46 441.56Z",
    "M1565.21 410.53L1693.76 310.1L1718 341.13L1589.46 441.56Z",
    "M1693.76 310.1L1724.79 285.86L1749.03 316.89L1718 341.13Z",
    "M1221.25 195L1384.38 195",
    "M1221.25 256.88L1474.38 256.88",
    "M1221.25 301.88L1457.5 301.88",
    "M1221.25 346.88L1474.38 346.88",
    "M1221.25 391.88L1423.75 391.88",
    "M1221.25 436.88L1361.88 436.88",
  ],
  dots: [[1176.25,133.13], [1525,133.13], [1525,532.5], [1176.25,532.5], [1541.88,453.75], [1565.21,410.53], [1589.46,441.56], [1565.21,410.53], [1693.76,310.1], [1718,341.13], [1589.46,441.56], [1693.76,310.1], [1724.79,285.86], [1749.03,316.89], [1718,341.13], [1221.25,195], [1384.38,195], [1221.25,256.88], [1474.38,256.88], [1221.25,301.88], [1457.5,301.88], [1221.25,346.88], [1474.38,346.88], [1221.25,391.88], [1423.75,391.88], [1221.25,436.88], [1361.88,436.88]],
  cfg: {skip:[4,5,6,7,8,9],env:[[1175.4,538.8],[1169.9,509.1],[1169.9,491.5],[1169.9,403.5],[1169.9,297.9],[1169.9,209.8],[1528.8,132.7],[1704.1,368.8],[1758.6,275.6]]},
  draw: ({ T, seq, rest, S, PI, bump, rot, tr }) => {
    /* ===== post-text: sheet 0, pencil 1,2,3 (tip 1541.9,453.8), lines 4-9 (start x 1221.25) ===== */
    const PEN=[1,2,3],TIP=[1541.88,453.75];
    const scrib=(st,on,q,extra)=>T(st,PEN,`${extra||""} ${tr(9*on*S(2*PI*14*q),-7*on*Math.abs(S(2*PI*7*q)))} ${rot(4*on*S(2*PI*14*q+1),TIP[0],TIP[1])}`);
    return (st,ph,q)=>{if(ph!=="fn")return rest(st,ph,[4,5,6,7,8,9]);
   /* the pencil scribbles and the page fills line by line, faster and faster; at the peak the last line lands and the pencil lifts and taps */
   const L=[[4,.04,.16],[5,.17,.27],[6,.28,.36],[7,.37,.44],[8,.45,.5],[9,.51,.56]];seq(st,q,L);
   const on=q>.04&&q<.56?1:0,lift=bump(q,.58,.68),tap=bump(q,.68,.74);scrib(st,on,q,tr(14*lift,-34*lift+8*tap));};
  },
});
