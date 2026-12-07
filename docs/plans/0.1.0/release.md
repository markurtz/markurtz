# N-090 {unit}: Release
> From a green branch to version 0.1.0 on a preview, and on the domain once the held facts are in.

## Overview
**Goal**
- Every pull request gets a preview, and `main` deploys itself. N-091
- 0.1.0 is a tagged, changelogged release that Mark cuts. N-094
- The site goes live only when the launch criteria hold. N-096
**Scope**
- Environments, deploys, headers, the release and the launch gate.
**Out of scope**
- Database migrations, backups and signing keys, which arrive with the client area. N-015
**Related**
- The docs set's build, test and deploy document and its launch checklist. N-204

**Figure: From pull request to the domain**
![From pull request to the domain](figures/release.svg)

## Details
### Concerns
- N-098 {concern missing}: The domain is not chosen, so 0.1.0 can be built and previewed but has no production address.
  - from N-204: Launch criterion 6.
  - fix: Build against the Vercel address, and set `productionUrl` in `content/site.yaml` when Mark picks the domain.

### Environments and deploys
- N-091 {decision by=planner}: Deploys run through **Vercel's Git integration, with a `web:deploy` verb that runs the same build from the command line**.
  - [x] **The Git integration, plus a `web:deploy` verb.** A preview per pull request and production on `main` with no workflow to keep. The verb is what changes if the host does.
  - [ ] **Deploy from GitHub Actions with the Vercel CLI.** One more workflow and a token in CI, for control that 0.1.0 does not need.
  - [ ] **The Git integration only.** Simplest, and the host is then wired into nothing the repo owns.
  - why: Previews per pull request are locked, and the verb keeps the host swappable.
  - from N-201: Vercel with a preview per pull request is locked.
  - from N-012: Hosting sits behind one verb.
- N-092 {statement}: There are three environments: local and CI use the local storage driver and test keys, preview and production use the R2 public bucket. Only production may send mail.
  - why: CI then needs no account, and a preview cannot email anyone.
  - from N-201: The environments table.
- N-093 {statement}: A scheduled rebuild runs daily, so GitHub stars refresh and future-dated posts publish.
  - why: Public pages are static, so time-based content needs a rebuild.
  - from N-201: The daily deploy hook.
- N-095 {statement}: Every response carries the docs set's security headers. The CSP starts report-only and is enforced after one week with no violations. Only embed routes allow framing.
  - why: These are launch criteria, and report-only first avoids breaking the art scripts.
  - from N-204: Launch criterion 7.

### The release
- N-094 {statement}: The version comes from git tags through gitversioned, and `CHANGELOG.md` gets one section per release. Mark creates the `v0.1.0` tag. Agents never tag.
  - why: The template's release tooling, and its rule that only a person cuts a release.
  - from N-209: gitversioned is the template's versioning tool.
- N-097 {statement}: Only Mark creates accounts and enters secrets: Vercel, Cloudflare, Resend, Turnstile and a read-only GitHub token. The plan lists each with where it goes, in `.env.example` and `.github/SECRETS.md`.
  - why: Accounts and secrets are never handled on his behalf.
  - from N-204: The docs set's list of Mark's steps.

### The launch gate
- N-096 {statement}: The domain goes live when the docs set's launch criteria for public pages hold: every held fact answered, no stand-in media, fonts self-hosted, CI green, domain and HTTPS set, CSP enforced.
  - why: The criteria are locked, and criterion 4 belongs to the client area.
  - from N-204: The launch criteria.

## Verification
### Deploys
- N-099 {check auto run=preview}: When a pull request opens, a preview shall build from it and its address shall be posted on the pull request.
  - scenario: Given a pull request against `main`, when the build finishes, then the preview loads its home page.
  - from N-091: Previews per pull request.
- N-100 {check auto run=headers}: Every route shall answer with HSTS, `nosniff`, a referrer policy and a CSP, and only `/embed/` routes shall allow any frame ancestor.
  - scenario: Given the preview, when the header test fetches every route, then each carries the set for its kind.
  - from N-095: The headers.
- N-101 {check auto run=held}: If any held marker is left in content, then the production build shall fail and name the file.
  - scenario: Given a page with a held fact, when production builds, then it fails on that page.
  - from N-052: Held markers.
