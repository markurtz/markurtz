// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { FilterChips } from "../filters/index.tsx";
import { QuickFilters, Toolbar } from "../select/index.tsx";

/** The middle's top: the toolbar on one line, the quick filters, then the filter's chips. */
export const MiddleBar = () => (
  <div className="middle-bar">
    <Toolbar />
    <QuickFilters />
    <FilterChips />
  </div>
);
