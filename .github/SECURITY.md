<!--
SPDX-License-Identifier: CC-BY-4.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Security Policy

This is the vulnerability disclosure policy for markurtz.com, Mark Kurtz's personal website, and the repository it is built from. It says what is in scope, how to report a problem privately, and what to expect after you do.

## Scope

**In scope:**

- The live site at [markurtz.com](https://markurtz.com) and its pages, feeds and embeds.
- This repository: its code, build and deploy workflows, and configuration.
- The client galleries: the page at `/studio/clients/`, the API under `/clients/api/` and the share links under `/s/`. Test only with a link you were given, and never try to open someone else's gallery.
- The Site manager in `tools/manage/`. It runs only on Mark's own machine, is never deployed, and answers only on `127.0.0.1`, so there is no live instance to test: report, from the code, a way for a web page or another machine to reach it, or for it to send more than it should to the media host, the client galleries' storage or GitHub.

**Out of scope:**

- Third-party services the site uses or links to, such as GitHub, Cloudflare and social networks. Report those to their owners.
- Social engineering, phishing or physical attacks against Mark or anyone else.
- Denial of service, load testing, and automated scanning that sends large amounts of traffic.
- Reports from automated scanners without a demonstrated impact, and missing best-practice headers or settings with no exploit.
- Issues that need an attacker to already control the visitor's device or browser.

## Supported Versions

Only the latest release is supported: it is the version served at [markurtz.com](https://markurtz.com). Fixes land on `main` and ship in the next release. The preview of `main` at [dev.markurtz.com](https://dev.markurtz.com) is in scope too, and has each fix as soon as it merges. No packages are published.

## Reporting a Vulnerability

> [!IMPORTANT]
> **Do not report security vulnerabilities in public issues or pull requests.**

Report privately through GitHub: [open a private vulnerability report](https://github.com/markurtz/markurtz/security/advisories/new). Only Mark can read it until an advisory is published.

Please include:

- What the vulnerability is, and the page, endpoint or file it affects.
- Steps to reproduce it, with a proof of concept if you have one.
- The impact: what an attacker could do.

## What Happens Next

| Step | Target |
| :--- | :----- |
| Acknowledge the report | within 7 days |
| Confirm the issue and agree a plan with you | within 14 days |
| Fix and release | as soon as practical, and within 90 days |

You will hear when the release with the fix is live. If you would like credit, it goes in the advisory or the fix's commit message; say if you would rather stay anonymous.

## Safe Harbor

Good-faith security research that follows this policy is welcome, and Mark will not pursue or support legal action against it. Good faith means you:

- test only within the scope above, and only against your own requests and data;
- avoid privacy violations, data destruction and service disruption, and stop as soon as you reach anyone else's data;
- give reasonable time to fix the issue before disclosing it.

This covers only systems Mark controls. It cannot authorize testing of third-party services. If in doubt, ask first in a private report.

## No Bounty

There is no bug bounty, and no payment is offered for reports.

## Policy Review

This policy is reviewed once a year. A scheduled workflow opens an issue each January to check the scope, the response times and the reporting link, and the review date in [security-insights.yml](security-insights.yml) is updated when it is done.
