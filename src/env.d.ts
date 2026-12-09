// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** The page's link helpers, set by the page and read by every component it renders. */
    ctx: import("./lib/html").PageContext;
  }
}
