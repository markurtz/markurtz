// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

import { packageConfig } from "../../tests/helpers/package-config.ts";

// The e2e project runs by hand only, against the dev bucket (media:test --e2e).
export default packageConfig("tools/media", [], { e2e: true });
