#!/bin/sh
# Runs a Puppeteer script in a container that already has Chromium.
#
#   tools/browser/run.sh path/to/script.mjs [arguments]
#
# The script's folder is mounted at /work, so screenshots it saves there stay on your
# computer. It shares the host's network, so http://localhost:5173 is your dev server.
# The first run builds the image, and so does the next one after the Dockerfile changes.
set -eu

if [ $# -eq 0 ] || [ ! -f "$1" ]; then
  echo "Usage: $0 path/to/script.mjs [arguments]" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
folder=$(cd "$(dirname "$1")" && pwd)
script=$(basename "$1")
shift

if command -v podman >/dev/null 2>&1; then
  engine=podman
  user=0 # Rootless Podman maps this to the person running it.
else
  engine=docker
  user="$(id -u):$(id -g)"
fi

image="spaceread-browser:$(cksum < "$here/Dockerfile" | cut -d ' ' -f 1)"
if ! "$engine" image inspect "$image" >/dev/null 2>&1; then
  echo "Building $image, only needed once." >&2
  "$engine" build -q -t "$image" "$here" >&2
fi

exec "$engine" run --rm --init --network host --shm-size 1g --security-opt label=disable \
  --user "$user" -v "$folder:/work" -w /work "$image" node "$script" "$@"
