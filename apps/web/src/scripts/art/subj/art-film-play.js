// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { work } from "../art-kit-works";

/* Player: wide: the play button pops and the playhead runs along the bar, then springs back. */
export default work({
  group: "studio",
  lines: [
    "M1165 155.63L1615 155.63L1615 448.13L1165 448.13Z",
    "M1356.25 240L1356.25 363.75L1457.5 301.88Z",
    "M1283.13 504.38a16.88 16.88 0 1 0 33.75 0a16.88 16.88 0 1 0 -33.75 0Z",
    "M1165 504.38L1615 504.38",
  ],
  dots: [[1165,155.63], [1615,155.63], [1615,448.13], [1165,448.13], [1356.25,240], [1356.25,363.75], [1457.5,301.88], [1165,504.38], [1615,504.38]],
  cfg: {max:2300,env:[[1158.7,161.9],[1158.7,442.1],[1158.7,386.1],[1158.7,316],[1158.7,232],[1617.5,207.4],[1617.5,291.5],[1617.5,361.6],[1617.1,151.9],[1158.7,510.7],[1518.8,521.6],[1631,487.1],[1631.5,516.6]]},
  draw: ({ player }) => player(1,2,320),
});
