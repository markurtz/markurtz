// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { pulse } from "../art-kit-pulse";

/* Shake and fall: out of time, it shakes as the last grains fall from the empty top onto the
   full pile, and the pile grows in as it plays. It never flips over. */
export default pulse({
  group: "general",
  width: 3.08,
  lines: [
    "M372.2 92.95L587.8 92.95L587.8 108.35L372.2 108.35Z",
    "M372.2 331.65L587.8 331.65L587.8 347.05L372.2 347.05Z",
    "M395.3 108.35L564.7 108.35L491.55 220L564.7 331.65L395.3 331.65L468.45 220Z",
    "M437.65 331.65L522.35 331.65L480 281.6Z",
  ],
  dots: [[372.2,92.95], [587.8,92.95], [587.8,108.35], [372.2,108.35], [372.2,331.65], [587.8,331.65], [587.8,347.05], [372.2,347.05], [395.3,108.35], [564.7,108.35], [491.55,220], [564.7,331.65], [395.3,331.65], [468.45,220], [437.65,331.65], [522.35,331.65], [480,281.6]],
  cfg: {skip:[3],max:2300},
  draw: ({ NS, f2, ease, loop, Rot, mstr, put, hideExtras }) => {
    const f1=v=>(+v).toFixed(1);
    return (st,ph,q)=>{const r=st.r,P=r.parts,p=loop(ph==="fn"?q:0),key=ph+p;if(st.key===key)return;st.key=key;hideExtras(r);
   const on=Math.sin(Math.PI*p)**.6,m=Rot(5*Math.min(1.4,.6)*Math.sin(2*Math.PI*6*p)*on,r.C),out={};P.forEach((_,j)=>(out[j]=m));
   if(!r.grains){const g=document.createElementNS(NS,"g");g.setAttribute("fill",r.dFill);
     r.grains=[0,1,2,3,4].map(()=>{const c=document.createElementNS(NS,"circle");c.setAttribute("r",f2(r.dotR*.7));g.appendChild(c);return c;});
     r.grainG=g;r.svg.insertBefore(g,r.end);r.extras.push(g);}
   if(on>.01){const x=P[3].c[0],y0=P[2].c[1]+r.dotR,y1=P[3].bb[1]-r.dotR;r.grainG.style.display="";r.grainG.setAttribute("transform",mstr(m));
     r.grains.forEach((c,i)=>{const f=(((p*3+i/5)%1)+1)%1;c.setAttribute("cx",f2(x));c.setAttribute("cy",f2(y0+(y1-y0)*f*f));c.style.opacity=String(on*(1-f**6));});}
   put(st,p,out,{});
   /* the full pile grows in from its base */
   const s=ph==="pre"?0:ph==="fn"?ease(Math.min(1,q/.8)):1,pile=P[3],b=pile.bb,tr=`translate(${f1((b[0]+b[2])/2)} ${f1(b[3])}) scale(${s.toFixed(3)}) translate(${f1(-(b[0]+b[2])/2)} ${f1(-b[3])})`;
   pile.og.setAttribute("transform",tr);pile.dg.setAttribute("transform",tr);pile.wrap.style.visibility=s<.03?"hidden":"";};
  },
});
