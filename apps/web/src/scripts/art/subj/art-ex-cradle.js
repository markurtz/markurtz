// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { card } from "../art-kit-cards";

/* Swinging balls: the left ball is pulled back and let go; the click sends the right ball out
   and back, then it dies away. */
export default card({
  group: "lab",
  lines: [
    "M1294.38 414.38a28.13 28.13 0 1 0 56.25 0a28.13 28.13 0 1 0 -56.25 0Z",
    "M1361.88 414.38a28.13 28.13 0 1 0 56.25 0a28.13 28.13 0 1 0 -56.25 0Z",
    "M1429.38 414.38a28.13 28.13 0 1 0 56.25 0a28.13 28.13 0 1 0 -56.25 0Z",
    "M1142.5 538.13L1176.25 133.13L1603.75 133.13L1637.5 538.13",
    "M1322.5 133.13L1322.5 386.25",
    "M1390 133.13L1390 386.25",
    "M1457.5 133.13L1457.5 386.25",
  ],
  dots: [[1142.5,538.13], [1176.25,133.13], [1603.75,133.13], [1637.5,538.13], [1322.5,133.13], [1322.5,386.25], [1390,133.13], [1390,386.25], [1457.5,133.13], [1457.5,386.25]],
  order: [3,4,5,6,0,1,2],
  cfg: {max:2300},
  draw: ({ S, PI, lin, sm, bump, rot, X, Y, T, def }) => {
    const rt=(st,is,a,x,y)=>T(st,is,rot(a,X(x),Y(y)));
    return def([],(st,q)=>{let L=0,R=0;
   if(q<.2)L=32*sm(q/.2);else if(q<.32)L=32*Math.cos(PI/2*lin(q,.2,.32));
   if(q>=.32&&q<.56)R=-32*S(PI*lin(q,.32,.56));
   if(q>=.56&&q<.76)L=18*S(PI*lin(q,.56,.76));
   if(q>=.76&&q<.92)R=-8*S(PI*lin(q,.76,.92));
   rt(st,[1,4],L,136,26);rt(st,[3,6],R,184,26);const j=.8*(bump(q,.31,.35)+bump(q,.55,.59));rt(st,[2,5],j,160,26);});
  },
});
