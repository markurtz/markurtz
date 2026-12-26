// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The panel's last guard: a screen that throws while drawing leaves the panel saying why, with a
 * way to start it again and to close it, instead of a blank drawer.
 *
 * @module
 */

import { Component, Fragment, type ReactNode } from "react";
import { dockWidth } from "./kit/dock.ts";
import { forgetPlace } from "./state.ts";
import { WORDS } from "./words.ts";

interface Props {
  readonly children?: ReactNode;
  readonly onClose: () => void;
}

interface State {
  readonly error: Error | undefined;
  /** Bumped by Start again, so the panel draws afresh rather than from where it broke. */
  readonly run: number;
}

export class Boundary extends Component<Props, State> {
  override state: State = { error: undefined, run: 0 };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override render(): ReactNode {
    const { error, run } = this.state;
    if (!error) return <Fragment key={run}>{this.props.children}</Fragment>;
    return (
      // At the narrowest width, as the panel opens: with no width it would be as wide as its words.
      <section
        className="panel"
        data-dock="panel"
        style={{ width: dockWidth("panel", window.innerWidth) }}
        aria-label={WORDS.name}
      >
        <div className="screen">
          <p role="alert">{WORDS.broke(error.message)}</p>
          <div className="live-actions">
            <button
              type="button"
              className="action"
              onClick={() => {
                // From the page's own screen: started on the screen that broke, it breaks again.
                forgetPlace();
                this.setState({ error: undefined, run: run + 1 });
              }}
            >
              {WORDS.restart}
            </button>
            <button type="button" className="action" onClick={this.props.onClose}>
              {WORDS.close}
            </button>
          </div>
        </div>
      </section>
    );
  }
}
