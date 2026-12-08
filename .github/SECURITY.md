<!--
SPDX-License-Identifier: Apache-2.0
SPDX-FileCopyrightText: Copyright contributors to the markurtz project
-->

# Security Policy for markurtz

This is markurtz's coordinated vulnerability disclosure policy: which versions get security fixes, how to report a vulnerability privately, what happens after you report, and how to verify a release.

## Supported Versions

<!-- >>> hello-agentic:versions -->
| Version | Supported |
| :------ | :-------- |
| Latest minor release (`X.Y.*`) | :white_check_mark: |
| Previous minor release, from 1.0 on | :white_check_mark: security fixes only |
| Anything older | :x: |

Before 1.0, only the latest minor release gets fixes. From 1.0 on, the previous minor release also gets security fixes until the next minor release after it ships. Fixes land on `main` and ship as a patch release.
<!-- <<< hello-agentic:versions -->

## Reporting a Vulnerability

> [!IMPORTANT]
> **Do not report security vulnerabilities through public GitHub issues, discussions or pull requests.** A public report puts every user at risk before a fix exists.

<!-- >>> hello-agentic:reporting -->
1. **GitHub private vulnerability reporting (preferred):** [open a private report](https://github.com/markurtz/markurtz/security/advisories/new). The form asks for the affected version and component, and whether you know of active exploitation. The report stays private until the advisory is published.
<!-- <<< hello-agentic:reporting -->

Please include:

- A summary of the vulnerability and the affected component.
- The affected versions, and how you found which ones.
- Steps to reproduce, with a proof of concept if you have one.
- The impact: what an attacker gains, and under which configuration.
- Whether you know of active exploitation, and whether you used an AI tool to find or write up the issue. Reports written with AI tools are welcome when a person has checked that the issue is real.

## What Happens Next

<!-- >>> hello-agentic:timeline -->
| Step | Target |
| :--- | :----- |
| Acknowledge the report | within 7 days |
| Triage: confirm it, rate its severity (CVSS) and agree a plan with you | within 14 days |
| Fix a critical or high severity issue | within 30 days of triage |
| Fix a medium or low severity issue | within 90 days of triage, or the next release |
| Publish the advisory | when the fix ships, or 90 days after the report, whichever is first |
<!-- <<< hello-agentic:timeline -->

1. **Advisory:** we work on the fix in a private GitHub Security Advisory and invite you to it.
1. **CVE:** we request a CVE through GitHub, which is a CVE Numbering Authority, for any confirmed vulnerability in a released version.
1. **Embargo:** we keep the details private until the advisory is published, and ask you to do the same. If the issue is being actively exploited, we may publish sooner.
1. **Credit:** the advisory credits you, unless you ask us not to.

## Scope

**In scope:** the code in this repository, its released packages and images, and its default configuration and workflows.

**Out of scope:**

- Vulnerabilities in dependencies that are not exploitable through markurtz. Report those upstream; we update the dependency once a fix exists.
- The example and demo code, and the documentation site, unless the issue affects users of the released packages.
- Issues that need an attacker to already control the machine, the repository or a maintainer's account.
- Reports from automated scanners without a demonstrated impact.

## Safe Harbour

We will not pursue legal action against anyone who, in good faith, researches and reports a vulnerability under this policy: who avoids privacy violations, data destruction and service disruption, tests only against their own installations, and gives us reasonable time to fix the issue before disclosing it. This covers markurtz itself; it cannot authorize testing of systems that belong to others, such as package registries or services that run markurtz. If in doubt, ask us first.

## Verifying Releases

Every release asset has a [build provenance attestation](https://docs.github.com/actions/security-for-github-actions/using-artifact-attestations) and an SBOM, and the release lists a `SHA256SUMS` file covering every asset. To check a downloaded file:

```bash
gh attestation verify <file> --repo markurtz/markurtz \
  --signer-workflow markurtz/markurtz/.github/workflows/release.yml \
  --source-ref refs/tags/vX.Y.Z \
  --deny-self-hosted-runners
sha256sum --check --ignore-missing SHA256SUMS
```

## How This Repository Stays Secure

Every change runs the same scans locally (`mise run security`) and in CI:

- **Secrets:** [gitleaks](https://github.com/gitleaks/gitleaks) on staged changes as a git hook, on every pull request, and daily over the full history (`security.yml`), plus GitHub secret scanning with push protection.
- **Dependencies:** [OSV-Scanner](https://google.github.io/osv-scanner/) over every lockfile, with ignores that need a reason and an expiry date (`.config/osv-scanner.toml`), and Renovate security updates from GitHub's and OSV's advisories, which skip the release-age wait.
- **Configuration:** [Trivy](https://trivy.dev/) for Dockerfiles, Kubernetes, Terraform and Helm, `dclint` and `docker compose config` for Compose files, and [zizmor](https://docs.zizmor.sh/) for GitHub Actions workflows.
- **Supply chain:** actions pinned to full commit SHAs, `permissions: {}` at the top of every workflow, self-repository references (`$/`) compatible with workflow lockfiles (`.github/workflows/actions.lock`), [`bullfrogsec/bullfrog`](https://github.com/bullfrogsec/bullfrog) (open-source, zero-SaaS egress firewall reporting to `$GITHUB_STEP_SUMMARY`) on every Linux VM workflow job (egress-blocked with `enable-sudo: false` on non-Docker privileged jobs; lightweight `ubuntu-slim` gate jobs and `container:` jobs omit it, and `gh-aw`'s own firewall guards agent jobs), and release artifacts with SBOMs and build provenance attestations.
- **Build integrity:** releases meet [SLSA `v1.2` Build Level 2](https://slsa.dev/spec/v1.2/build-track-basics): they are built only on GitHub-hosted runners from a protected `v*` tag on `main`, and every artifact carries a signed provenance attestation. Level 3 requires an isolated reusable builder (the reference `slsa-github-generator` is unmaintained), so releases intentionally pair Build Level 2 with immutable release tags, zero-cache runners, and short-lived OIDC identities.
- **Maintainer accounts:** every maintainer signs in to GitHub with a passkey or a hardware security key. Nobody uses classic personal access tokens, and no personal token is ever stored in GitHub Actions: workflows use the workflow token, the bots app's short-lived tokens and trusted publishing.

## Threat Model

The project's security self-assessment: the threats a maintainer should keep in mind and what answers each one. Review it with this policy every year, and when the project adds a new way to run, publish or accept input.

| Threat | What answers it |
| :----- | :-------------- |
| A malicious pull request runs code in CI to steal secrets or publish a release | Fork pull request workflows get no secrets and read-only tokens; same-repo pull requests reach only the read-only `dhi` image pull credential; CI agent jobs receive only the engine API key in `agents` and `GITHUB_TOKEN` (no `BOTS_APP_PRIVATE_KEY` or `workflows:write` token); publishing secrets live in environments that only `main`, tags or an owner's approval reach; zizmor checks every workflow |
| A compromised or typo-squatted dependency | Lockfiles for every ecosystem, OSV-Scanner on each change, a reviewed pull request for each update, and the dependency policy in `DEVELOPING.md` |
| A compromised action or build tool | Actions pinned to full commit SHAs, tools pinned in mise, and builds that run only from tags on `main` |
| A forged or altered release asset | Releases built in CI only, with build provenance attestations, SBOMs and `SHA256SUMS` |
| A leaked credential in the history | gitleaks as a git hook, on every pull request and daily over the full history (`security.yml`), plus push protection; publishing uses trusted publishing with no stored token |
| A compromised maintainer account | Two-factor authentication on every maintainer account, rulesets on `main` and `v*` tags, and the access list in `MAINTAINERS.md`, reviewed every year |
| An AI agent changes what it should not | Agents work in pull requests only, protected paths need a maintainer, agent workflows run with read-only tokens and `GITHUB_TOKEN` with fail-closed `threat-detection` before reviewed safe outputs apply (`.github/AI_POLICY.md`), and pre-fetched CI failure logs are byte-capped, sanitized of control characters, and framed as untrusted data |

## Policy Owner

<!-- >>> hello-agentic:owner -->
This policy is owned by [@markurtz](https://github.com/markurtz), the lead maintainer, and reviewed every year: last reviewed in 2026, next review due in 2027. A scheduled issue opens each January as a reminder.
<!-- <<< hello-agentic:owner -->

The maintainers and their access to release and secrets are listed in [MAINTAINERS.md](../MAINTAINERS.md). There is no bug bounty.
