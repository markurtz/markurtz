// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { Icon } from "../kit/icons.tsx";

/**
 * The mark on a picture that is ticked but not on the site yet, where it is picked for a section
 * or as a cover: it shows there once it is sent. Its hover, and a screen reader, say the words.
 */
export const Unsent = ({ words }: { readonly words: string }) => (
  <span className="k-unsent" title={words}>
    <Icon name="laptop" />
    <span className="vh">{words}</span>
  </span>
);
