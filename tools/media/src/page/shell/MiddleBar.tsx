// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { FilterChips } from "../filters/index.tsx";
import { QuickFilters, Toolbar } from "../select/index.tsx";
import { useStore } from "../store/store.ts";

/**
 * The middle's top: the toolbar on one line, the quick filters, then the filter's chips. The Page
 * view finds and sorts as the site does, with its own bar, so it keeps only the views.
 */
export const MiddleBar = () => {
  const [page] = useStore((s) => s.view === "page");
  return (
    <div className="middle-bar">
      <Toolbar />
      {!page && <QuickFilters />}
      {!page && <FilterChips />}
    </div>
  );
};
