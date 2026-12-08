# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: Copyright contributors to the markurtz project
# Managed by markurtz/hello-agentic (version in .copier-answers.yml) — local edits are kept by copier update but may conflict
# shellcheck shell=bash
#
# Shared helpers for the release tasks. Sourced, never run.
#
#   release_version <tag>   check a vX.Y.Z or vX.Y.Z-rc.N tag and print X.Y.Z[-rc.N]
#   release_notes <version> print the version's CHANGELOG.md section, heading excluded
#   release_date <version>  print the YYYY-MM-DD date from the version's CHANGELOG.md heading
#   cff_field <key>         print a top-level field from CITATION.cff (quotes stripped)

release_version() {
	local tag=$1
	if ! [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta|rc)\.[0-9]+)?$ ]]; then
		echo "release: $tag is not a vX.Y.Z or vX.Y.Z-rc.N tag" >&2
		return 2
	fi
	printf '%s\n' "${tag#v}"
}

release_notes() {
	awk -v version="$1" '
		/^## / {
			if (found) exit
			prefix = "## [" version "] - "
			if (index($0, prefix) == 1) {
				rest = substr($0, length(prefix) + 1)
				if (rest ~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9][[:space:]]+\[YANKED\][[:space:]]*$/) {
					print "release: " version " is marked [YANKED] in CHANGELOG.md" > "/dev/stderr"
					exit 2
				}
				if (rest ~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9][[:space:]]*$/) {
					found = 1
					next
				}
			}
		}
		found { print }
	' CHANGELOG.md
}

release_date() {
	awk -v version="$1" '
		BEGIN { found = 0 }
		/^## / {
			prefix = "## [" version "] - "
			if (index($0, prefix) == 1) {
				rest = substr($0, length(prefix) + 1)
				if (rest ~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9][[:space:]]*$/) {
					sub(/[[:space:]]+$/, "", rest)
					print rest
					found = 1
					exit 0
				}
			}
		}
		END { if (!found) exit 1 }
	' CHANGELOG.md
}

cff_field() {
	awk -v key="$1" '
		BEGIN { found = 0 }
		{
			line = $0
			sub(/\r$/, "", line)
			if (match(line, "^" key ":[[:space:]]*")) {
				val = substr(line, RLENGTH + 1)
				sub(/[[:space:]]+#.*$/, "", val)
				gsub(/^[[:space:]]+|[[:space:]]+$/, "", val)
				if (val ~ /^".*"$/) {
					val = substr(val, 2, length(val) - 2)
				} else if (val ~ /^\047.*\047$/) {
					val = substr(val, 2, length(val) - 2)
				}
				print val
				found = 1
				exit 0
			}
		}
		END { if (!found) exit 1 }
	' CITATION.cff
}
