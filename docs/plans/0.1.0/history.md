# History
> Every change to a node's identity: a new ID, a merge, a removal. An old ID that appears here still resolves to the node on the right.

## Draft 6, Dec 8, 2026
### Changed
- N-051: Revised by the planner during the build. Content is YAML checked by Zod in one loader, because the API and the scripts read it outside Astro, which content collections cannot do.
- N-108, N-110, N-136, N-137, N-139, N-038: Matched to what was built: one route table with a catch-all page, `WEB_BASE_PATH`, the `out/` folder, the route tests as the link check, and an empty examples manifest kept for the template's verbs, and Artifact Registry pushes from `main` only.

## Draft 5, Dec 8, 2026
### Changed
- N-120: Answered in round 4. The open question on a docs site is now a decision by Mark: no docs site, and the website owns Pages. It keeps its ID.
- N-005, N-033, N-073, N-098, N-108, N-117, N-118: Each concern is settled by its fix and your answer, so it is now a statement with the same ID.
- N-055, N-059, N-107: Changed by the two new port decisions, N-130 and N-131. The public pages carry no React.
- N-070, N-071, N-072: The three outline units are filled as their own files.
### Added
- add N-123 to N-157, N-234, N-270

## Draft 4, Dec 8, 2026
### Changed
- N-116: Answered in round 3. The open question on photo hosting is now a decision by Mark: a Cloudflare R2 public bucket. It keeps its ID.
- N-033, N-068, N-073, N-098, N-118: Fixes changed by Mark's round 3 comments.
### Added
- add N-120, N-121, N-122, N-233

## Draft 3, Dec 7, 2026
### Changed
- N-002 -> N-112: Answered in round 2. Scope is a decision by Mark: the public site, contact and oEmbed, with clients in 0.2.0.
- N-102 -> N-113: Answered in round 2. Mark asked for whatever is easy on Google Cloud serverless, so the planner picks TypeScript on Hono as one Cloud Run service.
- N-103 -> N-114: Answered in round 2. Hosting is a decision by Mark: the site on GitHub Pages, the API on Google Cloud serverless.
- N-006 -> N-115: Answered by Mark's comment in round 2. The held facts no longer gate 0.1.0, which is all frontend code and every page in place for his corrections.
### Added
- add N-116, N-117, N-118, N-119

## Draft 2, Dec 7, 2026
### Changed
- N-004 -> N-104: Answered in round 1. The open question on adopting the template is now a decision by Mark: render over the repo and change it freely.
### Removed
- remove N-003: The Next.js-on-Vercel runtime question. The new direction moves the site to Astro and an image, so the question is replaced by N-102 (API language) and N-103 (hosting).
- remove N-039: The concern about copying the agent generator scripts. The render brings them.
- remove N-023, N-025, N-027: Folded into the render (N-105) and the generated agent layer (N-022).
### Added
- add N-102, N-103, N-105, N-107, N-108, N-109, N-110

## Draft 1, Dec 7, 2026
### Added
- add N-001 to N-101, first draft
