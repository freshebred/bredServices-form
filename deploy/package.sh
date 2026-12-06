#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
dest=$(mktemp -d)
trap 'rm -rf "$dest"' EXIT
for pkg in utils shared-types-enums answer-utils; do
  mkdir -p "$dest/shared/$pkg"
  cp -r "upstream/packages/$pkg/dist" "$dest/shared/$pkg/"
done
cp -r upstream/packages/server/resources "$dest/resources"
cp -r upstream/packages/server/dist "$dest/server"
cp -r upstream/packages/webapp/dist "$dest/web"
mkdir "$dest/bredkey"
cp bredkey/package*.json "$dest/bredkey/"
cp upstream/packages/server/view/site-admin.html "$dest/"
cp deploy/Containerfile "$dest/"
# Keep private environment files, dependencies and runtime data out of the source offer.
if [[ -d upstream/.git ]]; then
  (cd upstream && git ls-files -z) > "$dest/source-files"
  printf '%s\0' \
    packages/server/src/bredkey.d.ts \
    packages/server/view/site-admin.html \
    packages/server/src/controller/site-admin.controller.ts \
    packages/server/src/config/site-policy.ts \
    packages/server/test/site-admin.test.ts \
    packages/webapp/public/static/site-admin.css \
    packages/webapp/public/static/bredservices.png \
    packages/webapp/public/static/bredforms.png \
    packages/webapp/public/static/bredservices-gold.png \
    packages/webapp/public/static/bredforms-share-card.png \
    packages/webapp/public/static/embed/0.0.8/index.umd.js \
    packages/webapp/public/static/embed/0.0.8/index.umd.js.map \
    packages/server/resources/share-card/Inter_18pt-Regular.ttf \
    packages/server/resources/share-card/OFL.txt \
    packages/server/test/form-share-card.test.ts >> "$dest/source-files"
elif git ls-files --error-unmatch upstream/LICENSE >/dev/null 2>&1; then
  (cd upstream && git ls-files -z) > "$dest/source-files"
else
  cp source-files "$dest/source-files"
fi
tar -cf "$dest/source.tar" --transform='s,^,upstream/,' -C upstream --null -T "$dest/source-files"
tar -rf "$dest/source.tar" deploy checks .gitignore readme.md LICENSE NOTICE.md licenses bredkey/package.json bredkey/package-lock.json
tar -rf "$dest/source.tar" -C "$dest" source-files
gzip "$dest/source.tar"
tar -czf "${1:?Supply an output archive path}" -C "$dest" Containerfile site-admin.html shared resources server web bredkey source.tar.gz
