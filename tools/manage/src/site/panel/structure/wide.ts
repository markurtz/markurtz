// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's wide size, as a screen that needs room asks for it: on while it shows, and the size
 * it had given back as it goes.
 *
 * @module
 */

import { createContext, useContext, useEffect } from "react";

/** Asks the panel for its wide size (true), or gives it back (false). */
export const WideContext = createContext<(on: boolean) => void>(() => undefined);

/** Takes the panel's wide size while the calling screen shows. */
export const useWide = (): void => {
  const ask = useContext(WideContext);
  useEffect(() => {
    ask(true);
    return () => ask(false);
  }, [ask]);
};
