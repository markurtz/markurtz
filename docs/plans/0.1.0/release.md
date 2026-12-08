# N-090 {unit}: Release
> From a green branch to version 0.1.0: the site on GitHub Pages, the API on Cloud Run, and the domain once the held facts are in.

## Overview
**Goal**
- Every pull request is built and checked, and `main` deploys the site and the API by itself. N-091
- 0.1.0 is a tagged, changelogged release, cut by Mark. N-094
- The site goes live only when the launch criteria hold. N-096
**Scope**
- The Pages deploy, the API image and deploy, environments, the release and the launch gate.
**Out of scope**
- Database migrations, backups and signing keys, which arrive with the client area. N-015
**Related**
- The hosting decision. N-114
- The response headers Pages cannot set. N-117
- The docs set's build, test and deploy document and its launch checklist. N-204

**Figure: From pull request to the domain**
![From pull request to the domain](figures/release.svg)

## Details
### Settled risks
- N-098 {statement}: With no domain chosen, 0.1.0 deploys to the `github.io` address under the repo's sub-path, with relative links inside the site. The domain is one config value, `SITE_URL`, set when you pick it, and the launch build waits for it.
  - why: 0.1.0 can be built and previewed without a production address.
  - from N-204: Launch criterion 6.
  - from N-268: Serve under github.io for now.

### Deploys
- N-110 {statement}: CI builds the API image for each commit on `main` and each pull request, with the template's SBOM and provenance, scans it with trivy, and tests it with container-structure-test. The deploy from `main` pushes it to Artifact Registry.
  - why: The rendered oci block already does this, and Cloud Run pulls from Google's registry.
  - from N-109: The image holds the API only.
  - from N-209: syft and trivy in the core tools.
- N-091 {decision by=planner}: Deploys run from `main`: **the rendered Pages workflow for the site, and a `deploy` task for the API, called by CI with keyless Google auth**.
  - [x] **Pages workflow plus an API deploy task.** `gcloud run deploy` sits in one task, authenticated by Workload Identity Federation, so no key is stored. Pull requests build and test, and run the API locally, with no hosted preview.
  - [ ] **Add hosted previews per pull request.** Cloud Run tagged revisions for the API and a second Pages target for the site. More moving parts for a one-person site.
  - [ ] **Manual deploys from a laptop.** No credentials in CI, and nothing deploys by itself.
  - why: Pages has no previews of its own, and one task keeps the API host swappable.
  - from N-114: Pages and Google Cloud.
  - from N-012: Hosting sits behind one verb.
- N-092 {statement}: Local and CI run the dev servers and the API image with the local storage driver and test keys. Production reads photos from the R2 public bucket. Only production may send mail.
  - why: CI then needs no account, and a test run cannot email anyone.
  - from N-201: The environments table.
- N-093 {statement}: A scheduled workflow rebuilds and redeploys daily, so GitHub stars refresh and future-dated posts publish.
  - why: Public pages are static, so time-based content needs a rebuild.
  - from N-201: The daily rebuild.
- N-095 {statement}: Every page carries the docs set's CSP as a meta tag, and the API sets the full security header set on its own responses. The full site header set is kept in one config file for a host that can send it.
  - why: Pages cannot set headers, and launch criterion 7 asks for an enforced CSP.
  - from N-117: The Pages header limit.
  - from N-204: Launch criterion 7.

### The release
- N-094 {statement}: The version comes from git tags through gitversioned, `CHANGELOG.md` gets one section per release, and the image is tagged with the version. Mark creates the `v0.1.0` tag. Agents never tag.
  - why: The template's release tooling, and its rule that only a person cuts a release.
  - from N-209: gitversioned is the template's versioning tool.
- N-097 {statement}: Only Mark creates accounts and enters secrets: the Pages setting, a Google Cloud project with Workload Identity Federation, Resend, Turnstile, a read-only GitHub token, and the Cloudflare account with the R2 public bucket. Each is listed with where it goes in `.env.example` and `.github/SECRETS.md`.
  - why: Accounts and secrets are never handled on his behalf.
  - from N-204: The docs set's list of Mark's steps.

### The launch gate
- N-096 {statement}: 0.1.0 is tagged when every page is in place on Pages. The domain goes live later, when Mark has corrected the copy and the docs set's launch criteria for public pages hold: every held fact answered, no stand-in media, fonts self-hosted, CI green, domain and HTTPS set, CSP enforced.
  - why: You want the frontend in place first, and the criteria are locked.
  - from N-115: Frontend first, then your corrections.
  - from N-204: The launch criteria.

## Verification
### Deploys
- N-099 {check auto run=deploy}: When `main` changes, the site shall deploy to Pages and the API to Cloud Run, and both shall answer.
  - scenario: Given a merge to `main`, when CI finishes, then the Pages home page loads and the API health check returns 200.
  - from N-091: Deploys from `main`.
- N-100 {check auto run=headers}: Every built page shall carry the CSP meta tag, and every API response shall carry HSTS, `nosniff`, a referrer policy and a CSP.
  - scenario: Given the build and the API running locally, when the header test fetches every page and route, then each carries its set.
  - from N-095: The headers.
- N-101 {check auto run=held}: If any held marker is left in content, then the launch build for the domain shall fail and name the file.
  - scenario: Given a page with a held fact, when the launch build runs, then it fails on that page, and the Pages build still succeeds.
  - from N-052: Held markers.
