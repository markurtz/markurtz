// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import type { ReactNode } from "react";

/** Something not there yet: what, what to do about it, and an action that does it. */
export const Empty = (props: {
  readonly title: string;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
}) => (
  <div className="empty-state">
    <p className="empty-title">{props.title}</p>
    {props.children && <p className="muted">{props.children}</p>}
    {props.action && <div className="empty-action">{props.action}</div>}
  </div>
);
