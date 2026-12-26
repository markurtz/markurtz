// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { work } from "../art-kit-works";

/* Prints: mountains: two loose prints swing into a neat stack, and the photo rises into the top
   one. */
export default work({
  group: "studio",
  lines: [
    "M1179.71 217.44L1513.05 164.64L1555.29 431.31L1221.95 484.11Z",
    "M1261.46 158.57L1596.44 199.7L1563.54 467.68L1228.56 426.55Z",
    "M1215.63 206.25L1564.38 206.25L1564.38 465L1215.63 465Z",
    "M1463.13 262.5a22.5 22.5 0 1 0 45 0a22.5 22.5 0 1 0 -45 0Z",
    "M1249.38 436.88L1339.38 330L1401.25 391.88L1451.88 352.5L1536.25 436.88",
  ],
  dots: [[1179.71,217.44], [1513.05,164.64], [1555.29,431.31], [1221.95,484.11], [1261.46,158.57], [1596.44,199.7], [1563.54,467.68], [1228.56,426.55], [1215.63,206.25], [1564.38,206.25], [1564.38,465], [1215.63,465], [1249.38,436.88], [1339.38,330], [1401.25,391.88], [1451.88,352.5], [1536.25,436.88]],
  cfg: {skip:[3],max:2300},
  draw: ({ rest, fan, rise }) => (st,ph,q)=>{if(ph!=="fn")return rest(st,ph,[3]);fan(st,q);rise(st,q,3);},
});
