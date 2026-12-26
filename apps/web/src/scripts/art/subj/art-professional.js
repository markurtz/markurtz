// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { pulse } from "../art-kit-pulse";

/* Off to work: from the closed still, a quick open, the lid drops shut with a small bounce, then
   it is lifted and swings on its handle like it is being carried. The lid lifts as its own
   rectangle: the band line is copied onto it. */
export default pulse({
  group: "professional",
  lines: [
    "M1136.88 234.38L1643.13 234.38L1643.13 515.63L1136.88 515.63Z",
    "M1361.88 330L1418.13 330L1418.13 375L1361.88 375Z",
    "M1300 234.38L1300 178.13L1480 178.13L1480 234.38",
    "M1136.88 352.5L1643.13 352.5",
  ],
  dots: [[1136.88,234.38], [1643.13,234.38], [1643.13,515.63], [1136.88,515.63], [1361.88,330], [1418.13,330], [1418.13,375], [1361.88,375], [1300,234.38], [1300,178.13], [1480,178.13], [1480,234.38], [1136.88,352.5], [1643.13,352.5]],
  draw: ({ seg, ease, bump, loop, mul, T, Rot, mstr, put, extra, hideExtras }) => {
    const I=[1,0,0,1,0,0];
    return (st,ph,q)=>{const r=st.r,P=r.parts,p=loop(ph==="fn"?q:0),key=ph+p;if(st.key===key)return;st.key=key;hideExtras(r);
   const band=P[3].bb[1],hinge=[P[3].bb[0],band],OPEN=26;let th=0;
   if(p<.18)th=-OPEN*ease(p/.18);else if(p<.42){const u=(p-.18)/.24;th=-OPEN*(1-u*u);}else if(p<.5)th=-3*Math.sin(Math.PI*seg(p,.42,.5));
   const v=seg(p,.5,1),grip=[(P[2].bb[0]+P[2].bb[2])/2,P[2].bb[1]];
   const M=v>0&&v<1?mul(T(0,-r.S*.05*bump(v)),Rot(11*Math.sin(3*Math.PI*v)*(1-v),grip)):I;
   const L=Math.abs(th)>.01?Rot(th,hinge):I,lid=(x,y)=>{if(y<band-.5){const m=L;return [m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5],1];}return [x,y,0];};
   const line=extra(r,"_lidLine",()=>{const g=P[3].wrap.cloneNode(true);g.removeAttribute("transform");return g;});
   line.style.display=L!==I?"":"none";line.setAttribute("transform",L!==I?mstr(mul(M,L)):"");
   put(st,p,{0:M,1:M,2:M,3:M},{warp:L!==I?{0:lid,1:lid,2:lid}:null});};
  },
});
