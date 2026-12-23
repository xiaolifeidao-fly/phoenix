#!/bin/sh
set -eu

: "${DOCKER_REGISTRY:?DOCKER_REGISTRY is required}"

SCRIPT_DIR="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"

docker buildx build --no-cache --platform "${DOCKER_PLATFORM:-linux/amd64}" \
  -f "$SCRIPT_DIR/Dockerfile" \
  -t "${DOCKER_REGISTRY}/ak_rg/suffer-gateway:${IMAGE_TAG:-latest}" \
  --load \
  "$SCRIPT_DIR"
