// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { scene } from "../art-kit-scenes";

/* The zero rolls into the four: it rocks like a wheel, further each time, then rolls into the
   right four, which tips and rights itself. */
export default scene({
  group: "general",
  width: 3.08,
  lines: [
    "M453.05 139.15L506.95 139.15L533.9 169.95L533.9 273.9L506.95 304.7L453.05 304.7L426.1 273.9L426.1 169.95Z",
    "M345.25 139.15L268.25 250.8L379.9 250.8",
    "M345.25 139.15L345.25 304.7",
    "M657.1 139.15L580.1 250.8L691.75 250.8",
    "M657.1 139.15L657.1 304.7",
  ],
  dots: [[453.05,139.15], [506.95,139.15], [533.9,169.95], [533.9,273.9], [506.95,304.7], [453.05,304.7], [426.1,273.9], [426.1,169.95], [345.25,139.15], [268.25,250.8], [379.9,250.8], [345.25,139.15], [345.25,304.7], [657.1,139.15], [580.1,250.8], [691.75,250.8], [657.1,139.15], [657.1,304.7]],
  cfg: {env:[[304,197],[267,251],[341,309],[703,248],[689,134]]},
  draw: ({ T, rest, S, PI, lin, bump, ring, rot, tr }) => {
    /* ===== 404: zero 0 (center 480,222), left four 1,2, right four 3,4 ===== */
    const ZC=[480,222],L4=[1,2],R4=[3,4];
    return (st,ph,q)=>{if(ph!=="fn")return rest(st,ph);
   /* the zero rocks side to side like a wheel, further each time; at the peak it rolls into the right four, which tips and rights itself */
   const x=lin(q,.04,.58),dx=(4+10*x)*S(2*PI*2*x)*(q<.58?1:0)+20*bump(q,.58,.74),r=83;
   T(st,[0],`${tr(dx)} ${rot(dx/r*180/PI,...ZC)}`);
   T(st,R4,rot(10*bump(q,.64,.8)-3*ring(q,.8,.96,1.5),691.75,304.7));T(st,L4,rot(-2*bump(q,.64,.72),268,304.7));};
  },
});
