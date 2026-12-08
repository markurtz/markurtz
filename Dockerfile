# syntax=docker/dockerfile:1
# check=error=true
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
# Built on Docker Hardened Images from dhi.io: run `docker login dhi.io` once with a
# Docker account. `mise run oci:build` builds it; Renovate's pinDigests rule pins and
# bumps base image digests (with Dependabot or none, pin @sha256:... digests by hand).
#
# The API image (N-109): the contact and oEmbed service for Cloud Run. The site is never in
# it; it deploys to GitHub Pages. The build stage bundles the API into one file, and the
# runtime stage holds that file, the content it reads and the notices, with no shell.

FROM dhi.io/node:26-alpine3.24-dev AS build
WORKDIR /app
RUN npm install --global pnpm@12.21.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @markurtz/api
COPY src/lib/content/ src/lib/content/
COPY apps/api/src/ apps/api/src/
# The shared content loader in src/lib resolves its packages through the API's own.
RUN ln -s /app/apps/api/node_modules /app/node_modules \
 && pnpm --filter @markurtz/api run build

FROM dhi.io/node:26-alpine3.24 AS runtime
LABEL org.opencontainers.image.source="https://github.com/markurtz/markurtz" \
      org.opencontainers.image.description="The contact and oEmbed API of Mark Kurtz's site" \
      org.opencontainers.image.licenses="Apache-2.0"
WORKDIR /app
COPY README.md LICENSE NOTICE /usr/share/doc/markurtz/
COPY content/ /app/content/
COPY --from=build /app/apps/api/dist/server.mjs /app/server.mjs
ENV NODE_ENV=production \
    PORT=8080 \
    CONTENT_DIR=/app/content
EXPOSE 8080
# nonroot, by number: Kubernetes runAsNonRoot can only verify a numeric user.
USER 65532:65532
ENTRYPOINT ["node", "/app/server.mjs"]
CMD []
