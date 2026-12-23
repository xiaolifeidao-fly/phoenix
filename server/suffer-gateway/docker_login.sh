#!/bin/sh
set -eu

: "${DOCKER_REGISTRY:?DOCKER_REGISTRY is required}"

if [ -n "${DOCKER_USERNAME:-}" ]; then
  exec docker login --username="$DOCKER_USERNAME" "$DOCKER_REGISTRY"
fi
exec docker login "$DOCKER_REGISTRY"
