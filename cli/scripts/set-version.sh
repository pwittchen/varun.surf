#!/bin/sh
# Sets the CLI version in Cargo.toml and Cargo.lock: sh scripts/set-version.sh X.Y.Z
#
# The CLI workflow runs it with the version of the pushed cli-vX.Y.Z tag. Cargo.lock is
# edited along with Cargo.toml because the release builds with --locked.

set -eu

version="${1:-}"
if ! printf '%s\n' "$version" | grep -Eqx '(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'; then
    echo "set-version: expected X.Y.Z, got '${version}'" >&2
    exit 1
fi

cd "$(dirname "$0")/.."

# the first version line after the line `name = "varun-cli"`, and no dependency's version
for file in Cargo.toml Cargo.lock; do
    awk -v v="$version" '
        $0 == "name = \"varun-cli\"" { ours = 1 }
        ours && /^version = "/ { $0 = "version = \"" v "\""; ours = 0; done = 1 }
        { print }
        END { if (!done) exit 1 }
    ' "$file" > "$file.tmp" || {
        rm -f "$file.tmp"
        echo "set-version: no varun-cli version found in ${file}" >&2
        exit 1
    }
    cat "$file.tmp" > "$file"
    rm -f "$file.tmp"
done
