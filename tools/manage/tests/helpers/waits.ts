// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The panel's tests wait on a stand-in tool that answers over several turns. With every suite
// running at once a second is not always room for them, so a wait gets five: well inside the
// twenty a test has, and no longer than before for a test that passes.
import { configure } from "@testing-library/dom";

configure({ asyncUtilTimeout: 5000 });
