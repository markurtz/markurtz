# Inputs
> What Mark has said that this plan rests on: messages and earlier answers. Review answers, comments and rewrites on this draft are added here by round, and the lines they change link back to them.

## Messages and earlier answers
### N-250 {source}: Mark's request for the 0.1.0 plan, 7 December 2026
> Plan the 0.1.0 implementation on `feat/0.1.0-impl` before heavy coding. Base it on the latest ACLC standards and on hello-agentic's current setup, cut down to what the site needs. The repo will migrate onto the templates later, so keep the structure easy to migrate and the tooling swappable.

### N-251 {source}: Mark's first brief for the site, 20 November 2026
> A personal site he controls in code: work, research, blogs, projects, workshop, photography and travel. Blogs hosted on the site and synced out. Protected areas where photography clients see their shoots and make their own collections to share.

### N-252 {source}: Decision log, 23 November 2026: clients by link only
> Every client link is `/clients/#<JWT>` or `/s/<id>#<JWT>`. The token is kept in a cookie and sent in the Authorization header. Three permissions per link, never more than the source, and turning a link off cascades.
- link: <https://github.com/markurtz/markurtz/blob/claude/project-thread-a2yak0/docs/site/records/decision-log.md>

### N-254 {source}: Mark's direction for hello-agentic, 7 December 2026, 5:21 PM ET
> Where hello-agentic is heading. API servers: REST, SSE, WebSockets and RPC, in TypeScript, Python, Go or Rust, shipped as packages, binaries or images. Web clients: React and TypeScript, as a static Astro build, a Vite and TanStack Router SPA, or Astro with a React and TanStack island, shipped as static bundles, API-wrapped server images or Tauri apps. Libraries per ecosystem with shared conformance fixtures. Then: overwrite the repo with a hello-agentic setup and change it to the target stack, with no need to stay compatible with copier updates.

### N-255 {source}: Mark's ask for a rendered page, 7 December 2026, 5:21 PM ET
> Render the plan's markdown as an HTML page, so it is easier to interact with and decide through.

### N-253 {source}: The `feat/0.1.0-impl` branch, 7 December 2026
> Mark made this branch from `main` for the 0.1.0 work.

## Round 1, Dec 7, 2026
- N-256 {input answer on=N-004}: Render hello-agentic over the repo and change it freely, with no copier compatibility.
  - used: N-104
  - from N-254: His message.

## Round 2, Dec 7, 2026
- N-257 {input answer on=N-002}: Picked the recommended scope: the public site, the contact form and oEmbed, with clients in 0.2.0.
  - used: N-112
- N-258 {input answer on=N-102}: "We want to support whatever we can do easily through google cloud for serverless approaches for the backend."
  - used: N-113
- N-259 {input answer on=N-103}: "We'll push it up as GitHub Pages for now for the frontend and google cloud serverless approaches."
  - used: N-114
- N-260 {input note on=N-005}: "Yes, we need to build by hand ahead of the generator. We want to serve the frontend as a standalone dist pushed to github pages, though."
  - used: N-005, N-114
- N-261 {input comment on=N-006}: "Yes, we just want to get all of the frontend code in place, all the pages mapped out, and then I need to go through and correct language, config files, and we need to figure out where to host images from."
  - used: N-115, N-116, N-119
