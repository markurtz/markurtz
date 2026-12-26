// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { Icon } from "../kit/icons.tsx";
import { Hint } from "../kit/parts.tsx";

/**
 * The mark on a picture that is ticked but not on the site yet, where it is picked for a section
 * or as a cover: it shows there once it is sent. Its words show on hover, on focus and on a tap,
 * and a screen reader reads them. Inside a tile that is itself a tick box (`plain`), where a
 * button of its own can't sit, the words are the tile's to say: the mark only shows.
 */
export const Unsent = ({ words, plain }: { readonly words: string; readonly plain?: boolean }) =>
  plain ? (
    <span className="k-unsent">
      <Icon name="laptop" />
      <span className="vh">{words}</span>
    </span>
  ) : (
    <Hint text={words} className="k-unsent">
      <Icon name="laptop" />
    </Hint>
  );
