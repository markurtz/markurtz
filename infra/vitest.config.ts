// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The TypeScript helpers' tests, in tests/unit/ts/: OpenTofu's own unit tests, beside them in
// tests/unit/, run with `tofu test`. The repo's tags, setup and coverage policy (tests/README.md).
// The live domains' checks are the e2e project: plain requests, no fake network, nightly only.
import { packageConfig } from "@markurtz/testing/package-config";

export default packageConfig([], { e2e: true });
