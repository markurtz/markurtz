// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The client Worker as code outside the Workers runtime sees it: one fetch handler. The Site
 * manager runs it in the dev site to show a client gallery as a client sees it, with bindings of
 * its own; this file keeps the Workers types (R2Bucket, KVNamespace) out of the tool's.
 *
 * @module
 */

/** The Worker: answers one request with the bindings it is given. */
declare const worker: {
  readonly fetch: (request: Request, env: unknown) => Response | Promise<Response>;
};

export default worker;
