# syntax=docker/dockerfile:1
# check=error=true
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
# Built on Docker Hardened Images from dhi.io: run `docker login dhi.io` once with a
# Docker account. `mise run oci:build` builds it; Renovate's pinDigests rule pins and
# bumps base image digests (with Dependabot or none, pin @sha256:... digests by hand).
#
# A starting point: the runtime stage holds only the project's notices. Add a build
# stage on a -dev image (shell, root) and copy your app into the runtime stage,
# which has no shell and runs as the nonroot user (65532).

FROM dhi.io/alpine-base:3.24 AS runtime
LABEL org.opencontainers.image.source="https://github.com/markurtz/markurtz" \
      org.opencontainers.image.description="Mark Kurtz's personal site and GitHub profile" \
      org.opencontainers.image.licenses="Apache-2.0"
COPY README.md LICENSE NOTICE /usr/share/doc/markurtz/
# nonroot, by number: Kubernetes runAsNonRoot can only verify a numeric user.
USER 65532:65532
