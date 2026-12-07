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
