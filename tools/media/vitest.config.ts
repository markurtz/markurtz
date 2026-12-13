// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { packageConfig } from "@markurtz/testing/package-config";

// The e2e project runs by hand only, against the dev bucket (media:test --e2e).
export default packageConfig([], { e2e: true, repoRoot: true });
