#!/usr/bin/env bash
set -euo pipefail

image="${1:?Pass the built runtime image reference}"
output="${2:?Pass the output tar path}"
platform="$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")"
case "$platform" in
  linux/amd64) node_arch=x64 ;;
  linux/arm64) node_arch=arm64 ;;
  *) echo "Unsupported native source platform: $platform" >&2; exit 1 ;;
esac
work="${output}.work"
mkdir -- "$work"
container=
trap 'if [[ -n "$container" ]]; then docker rm "$container" >/dev/null || true; fi; rm -rf -- "$work"' EXIT

container="$(docker create --platform "$platform" "$image")"
docker cp "$container:/app/LICENSE" "$work/LICENSE"
cmp LICENSE "$work/LICENSE"
docker cp "$container:/app/dist/native-notices.txt" "$work/native-notices.txt"
docker cp "$container:/app/dist/native-runtime-inventory.txt" "$work/native-runtime-inventory.txt"
docker cp "$container:/var/lib/dpkg/status" "$work/status"

inventory="$work/native-runtime-inventory.txt"
if ! grep -Fxq "Platform: linux/$node_arch" "$inventory"; then
  echo 'The native inventory platform does not match the built image.' >&2
  exit 1
fi
base="$(sed -n 's/^Official Node image: //p' "$inventory")"
node_version="$(sed -n 's/^Node version: //p' "$inventory")"
recipe="$(sed -n 's|^Official image recipe: https://github.com/nodejs/docker-node/tree/||p' "$inventory")"
if [[ ! "$base" =~ ^node:[0-9]+-trixie-slim@sha256:[a-f0-9]{64}$ ||
      ! "$node_version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ||
      ! "$recipe" =~ ^([a-f0-9]{40})/([0-9]+/trixie-slim)$ ]]; then
  echo 'Missing or unsupported Node build information in the image inventory.' >&2
  exit 1
fi
recipe_commit="${BASH_REMATCH[1]}"
recipe_path="${BASH_REMATCH[2]}"

# Resolve source package versions from the shipped status database, not the current binary candidates.
docker run --rm -i --platform "$platform" --entrypoint /bin/bash "$base" -euo pipefail -c '
  mkdir -p /work/status /work/sources/debian
  cat > /work/status/status
  versions=$(dpkg-query --admindir=/work/status -W -f="\${source:Package}=\${source:Version}\n")
  test -n "$versions"
  versions=$(sort -u <<< "$versions")
  mapfile -t sources <<< "$versions"
  sed -i "s/^Types: deb$/Types: deb-src/" /etc/apt/sources.list.d/debian.sources
  apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update >&2
  cd /work/sources/debian
  chown _apt .
  apt-get -o Acquire::Retries=3 source --only-source --download-only "${sources[@]}" >&2
  tar -C .. -cf - debian
' < "$work/status" | tar -xf - -C "$work"

fetch() {
  curl --fail --silent --show-error --location --retry 3 "$1" --output "$2"
}
mkdir -p "$work/node/image-recipe" "$work/jellybox-native-build/runtime"
node_archive="node-$node_version.tar.xz"
node_url="https://nodejs.org/download/release/$node_version"
fetch "$node_url/SHASUMS256.txt" "$work/node/SHASUMS256.txt"
fetch "$node_url/$node_archive" "$work/node/$node_archive"
checksum="$(awk -v file="$node_archive" '$2 == file { print $1 }' "$work/node/SHASUMS256.txt")"
if [[ ! "$checksum" =~ ^[a-f0-9]{64}$ ]]; then
  echo "No unique SHA256 checksum for $node_archive." >&2
  exit 1
fi
(cd "$work/node" && printf '%s  %s\n' "$checksum" "$node_archive" | sha256sum --check)
recipe_url="https://raw.githubusercontent.com/nodejs/docker-node/$recipe_commit"
fetch "$recipe_url/$recipe_path/Dockerfile" "$work/node/image-recipe/Dockerfile"
fetch "$recipe_url/$recipe_path/docker-entrypoint.sh" "$work/node/image-recipe/docker-entrypoint.sh"
fetch "$recipe_url/LICENSE" "$work/node/image-recipe/LICENSE"

cp Dockerfile "$work/jellybox-native-build/"
cp runtime/stage-native-runtime.mjs runtime/start.sh runtime/healthcheck.sh "$work/jellybox-native-build/runtime/"
cat > "$work/README.txt" <<'EOF'
Native sources for the Jellybox container

native-runtime-inventory.txt records the exact packages, source versions,
file locations, and Node image used to build the distributed runtime.
native-notices.txt contains the original native notices and license texts.

debian/ contains matching source packages, including Debian build rules and
patches. Unpack a package with dpkg-source -x PACKAGE.dsc; consult its debian/
directory and build it with dpkg-buildpackage on the recorded architecture.

node/ contains the matching official Node source release (see BUILDING.md
inside the release for build instructions) and official base image recipe.

jellybox-native-build/ contains the recipe and scripts that stage the native
filesystem for Jellybox (docker build --target native-base). To use modified
native components with the app, build replacement executables or ABI-compatible
shared libraries for the recorded architecture. In a derivative Dockerfile
FROM the released runtime image, COPY the replacements over their original
paths listed in the inventory, including loader aliases where applicable.
The image does not require signatures or authorization keys for replacements.
EOF
tar -C "$work" -cf "$output" \
  README.txt LICENSE status native-notices.txt native-runtime-inventory.txt debian node jellybox-native-build
