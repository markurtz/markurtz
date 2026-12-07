# N-090 {unit}: Release
> From a green branch to version 0.1.0 as one image on a preview, and on the domain once the held facts are in.

## Overview
**Goal**
- Every pull request gets a preview, and `main` deploys itself. N-091
- 0.1.0 is a tagged, changelogged release with a signed image, cut by Mark. N-094
- The site goes live only when the launch criteria hold. N-096
**Scope**
- The image, environments, deploys, the release and the launch gate.
**Out of scope**
- Database migrations, backups and signing keys, which arrive with the client area. N-015
**Related**
- The hosting question. N-103
- The docs set's build, test and deploy document and its launch checklist. N-204

**Figure: From pull request to the domain**
![From pull request to the domain](figures/release.svg)

## Details
### Concerns
- N-098 {concern missing}: The domain is not chosen, so 0.1.0 can be built and previewed but has no production address.
  - from N-204: Launch criterion 6.
  - fix: Deploy to the host's own address, and set `productionUrl` in `content/site.yaml` when Mark picks the domain.

### The image and deploys
- N-110 {statement}: CI builds one image for each commit on `main` and each pull request, with the template's SBOM and provenance, scans it with trivy, tests it with container-structure-test and pushes it to GitHub's container registry.
  - why: The rendered oci block already does this, and the image is the unit that ships.
  - from N-109: One image for the site and the API.
  - from N-209: syft and trivy in the core tools.
- N-091 {decision by=planner}: Deploys run as **a `deploy` task called by CI: pull requests to a preview, `main` to production**.
  - [x] **A deploy task called by CI.** The host's CLI sits in one task, so changing hosts changes one file. Previews get their own address, posted on the pull request.
  - [ ] **The host's own Git integration.** No workflow to keep, and the host is wired into nothing the repo owns.
  - [ ] **Manual deploys from a laptop.** No credentials in CI, and nothing deploys by itself.
  - why: The host is still open, and one task keeps whichever is chosen swappable.
  - from N-103: The hosting question.
  - from N-012: Hosting sits behind one verb.
- N-092 {statement}: Local and CI run the image or the dev servers with the local storage driver and test keys. Preview and production read photos from the R2 public bucket. Only production may send mail.
  - why: CI then needs no account, and a preview cannot email anyone.
  - from N-201: The environments table.
- N-093 {statement}: A scheduled workflow rebuilds and redeploys daily, so GitHub stars refresh and future-dated posts publish.
  - why: Public pages are static, so time-based content needs a rebuild.
  - from N-201: The daily rebuild.
- N-095 {statement}: The API sets the docs set's security headers on every response. The CSP starts report-only and is enforced after one week with no violations. Only embed routes allow framing.
  - why: These are launch criteria, and report-only first avoids breaking the art scripts.
  - from N-204: Launch criterion 7.
  - from N-064: The API serves every response.

### The release
- N-094 {statement}: The version comes from git tags through gitversioned, `CHANGELOG.md` gets one section per release, and the image is tagged with the version. Mark creates the `v0.1.0` tag. Agents never tag.
  - why: The template's release tooling, and its rule that only a person cuts a release.
  - from N-209: gitversioned is the template's versioning tool.
- N-097 {statement}: Only Mark creates accounts and enters secrets: the host, Cloudflare, Resend, Turnstile and a read-only GitHub token. Each is listed with where it goes in `.env.example` and `.github/SECRETS.md`.
  - why: Accounts and secrets are never handled on his behalf.
  - from N-204: The docs set's list of Mark's steps.

### The launch gate
- N-096 {statement}: The domain goes live when the docs set's launch criteria for public pages hold: every held fact answered, no stand-in media, fonts self-hosted, CI green, domain and HTTPS set, CSP enforced.
  - why: The criteria are locked, and criterion 4 belongs to the client area.
  - from N-204: The launch criteria.

## Verification
### Deploys
- N-099 {check auto run=preview}: When a pull request opens, a preview shall deploy from its image and its address shall be posted on the pull request.
  - scenario: Given a pull request against `main`, when CI finishes, then the preview loads its home page.
  - from N-091: Previews per pull request.
- N-100 {check auto run=headers}: Every route shall answer with HSTS, `nosniff`, a referrer policy and a CSP, and only `/embed/` routes shall allow any frame ancestor.
  - scenario: Given the image running locally, when the header test fetches every route, then each carries the set for its kind.
  - from N-095: The headers.
- N-101 {check auto run=held}: If any held marker is left in content, then the production build shall fail and name the file.
  - scenario: Given a page with a held fact, when production builds, then it fails on that page.
  - from N-052: Held markers.
