// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { pulse } from "../art-kit-pulse";

/* Scatter, then sweep: the points land in any order, then the frontier line sweeps through and
   lights the frontier points as it reaches them. Before that (p < 0.13) the last chart undraws
   in reverse: the line rubs out, then the points leave, last in first out. The page top plays
   from p = 0.13. */
export default pulse({
  group: "professional",
  lines: [
    "M1163.59 465a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1202.97 341.25a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1287.34 251.25a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1427.97 195a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1624.84 172.5a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1247.97 346.88a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1343.59 279.38a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1489.84 240a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1602.34 228.75a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1315.47 397.5a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1450.47 341.25a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1568.59 363.75a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1506.72 459.38a12.66 12.66 0 1 0 25.31 0a12.66 12.66 0 1 0 -25.31 0Z",
    "M1125.63 138.75L1125.63 510L1676.88 510",
    "M1176.25 465L1215.63 341.25L1300 251.25L1440.63 195L1637.5 172.5",
  ],
  dots: [[1125.63,138.75], [1125.63,510], [1676.88,510], [1176.25,465], [1637.5,172.5]],
  cfg: {skip:[0,1,2,3,4,5,6,7,8,9,10,11,12,14],max:2500},
  draw: ({ seg, ease, bump, loop, Sc, put }) => {
    const ORDER=[...Array(13).keys()].toSorted((i,j)=>((i*7919)%13)-((j*7919)%13));
    return (st,ph,q)=>{const r=st.r,P=r.parts,p=loop(ph==="fn"?.13+(.9-.13)*q:ph==="pre"?.13:0),key=ph+p;if(st.key===key)return;st.key=key;
   const out={},alpha={},tint={},line=ease(seg(p,.62,.86));let reveal=null;
   ORDER.forEach((j,n)=>{const t0=.15+(n/13)*.42,u=seg(p,t0,t0+.07),c=P[j].c;
     if(p<.13){const s=.045+((12-n)/13)*.07,b=1-seg(p,s,s+.022);if(b>=1)return;alpha[j]=Math.min(1,b*2.5);const z=.3+.7*ease(b);out[j]=Sc(z,z,c);return;}
     if(u>=1)return;alpha[j]=u>0?Math.min(1,u*2.5):0;
     const z=u<.6?.3+(1.18-.3)*(u/.6):1.18-.18*((u-.6)/.4);out[j]=Sc(z,z,c);});
   if(p<.13){const lu=1-ease(seg(p,0,.05));if(lu<=.001)alpha[14]=0;else if(lu<.999)reveal={14:lu};}
   else if(p<.62)alpha[14]=0;else if(line<.999)reveal={14:Math.max(.001,line)};
   if(p>.6)[0,1,2,3,4].forEach((j,n)=>{const at=.62+.24*(n/4);tint[j]=bump(seg(p,at-.02,at+.12))*.9;});
   put(st,p,out,{alpha,reveal,tint});};
  },
});
