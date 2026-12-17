#!/bin/sh
# The published site, built the way CI deploys it:
#   1. the page, composed from the site-kit partials and derived from the crate (compose.mjs);
#   2. the stylesheet (Tailwind v4 + Flowbite 4, src/site.css) and the self-hosted scripts
#      (Flowbite, Alpine, the kit's theme store, src/maze.js), never a CDN;
#   3. the site-kit SEO step (title, description, canonical, OpenGraph cards, JSON-LD, sitemap.xml,
#      robots.txt, llms.txt, 404.html) and the site-kit gate (links, fragments, orphans and every
#      SEO file), which exits 1 listing every finding.
#
#   sh pages/build.sh [out]         # default: _site/ at the repository root (gitignored)
#   COMMIT=<sha> sh pages/build.sh  # stamps the footer and the OpenGraph cards with the commit
#
# Needs `npm ci` in pages/ first and Node >= 24.2 (pages/.tool-versions).
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$here")
out=${1:-$root/_site}
case $out in
  /*) ;;
  *) out="$PWD/$out" ;;
esac

# A previous build is replaced; any other non-empty directory is refused, never emptied.
if [ -d "$out" ] && [ -n "$(ls -A "$out")" ]; then
  if [ -f "$out/sitemap.xml" ] && [ -f "$out/assets/site.css" ]; then
    rm -rf "$out"
  else
    echo "build.sh: $out is not empty and holds no previous build; remove it first" >&2
    exit 2
  fi
fi

cd "$here"
nm="$here/node_modules"
node compose.mjs "$out" "${COMMIT:-master}"
mkdir -p "$out/assets" "$out/js"
"$nm/.bin/tailwindcss" -i "$here/src/site.css" -o "$out/assets/site.css" --minify
cp "$nm/flowbite/dist/flowbite.min.js" "$out/assets/flowbite.min.js"
cp "$nm/alpinejs/dist/module.esm.min.js" "$out/assets/alpine.esm.js"
cp "$here/site-kit/ui/app.js" "$here/site-kit/ui/theme.mjs" "$out/assets/"
cp "$here/src/maze.js" "$out/js/maze.js"

node site-kit/seo.mjs "$out" --config site-kit.json ${COMMIT:+--commit "$COMMIT"}
node site-kit/links.mjs "$out" --config site-kit.json
