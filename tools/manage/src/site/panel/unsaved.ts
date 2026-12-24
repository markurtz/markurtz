// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Values a form holds unsaved, such as one the site would refuse: each form tells the panel how
 * many it holds, so the foot never says Saved while a field says Not saved.
 *
 * @module
 */

import { createContext, useContext, useEffect, useId } from "react";

/** Hears how many values a form holds unsaved, by the form. */
export const UnsavedContext = createContext<(form: string, n: number) => void>(() => undefined);

/** Tells the panel how many values this form holds unsaved now; none once it goes. */
export const useUnsaved = (n: number): void => {
  const tell = useContext(UnsavedContext);
  const form = useId();
  useEffect(() => {
    tell(form, n);
  }, [tell, form, n]);
  useEffect(() => () => tell(form, 0), [tell, form]);
};
