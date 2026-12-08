<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Accessibility of markurtz

This page states what markurtz commits to on accessibility, what we know falls short, and how to report a barrier.

## Our Commitment

We want everyone to be able to use markurtz and take part in its community, including people who use assistive technology. We aim for [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA wherever it applies; WCAG 2.2 level AA is our design target, not a third-party conformance certification.

- **Repository and community:** issue forms with plain labels, Markdown that renders as accessible HTML on GitHub, and alt text on images in the README and docs.
- **Web app:** keyboard access to every control, visible focus, labelled form fields, landmarks and headings that screen readers can navigate, and automated `web-test-e2e` checks (Playwright, `axe`, and Lighthouse).

Contributors and AI coding agents are expected to keep Markdown headings ordered, add alt text to images, avoid color-only cues, and preserve keyboard and screen-reader usability (running `mise run web:test-e2e` for web interface changes).

## Known Limitations

<!-- List the barriers you know of and the plan for each. Remove this comment when there are none. -->

None are known. If you find one, please tell us.

## Reporting a Barrier

Open an issue with the Bug Report form on the [issue tracker](https://github.com/markurtz/markurtz/issues/new?template=bug_report.yml) and start the title with "Accessibility:" (maintainers triage reports under the `accessibility` label). Say what you were trying to do, what got in the way, and the assistive technology, browser or terminal you use. You do not need to share personal medical details or disclose a disability to report a barrier. If you prefer not to report in public, contact a maintainer listed in [MAINTAINERS.md](../MAINTAINERS.md).

We treat accessibility barriers as bugs, and aim to respond within the first-response time in [CONTRIBUTING.md](CONTRIBUTING.md). This statement is reviewed each year alongside our other project policies.
