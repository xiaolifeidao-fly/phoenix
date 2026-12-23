#!/bin/sh
set -eu

: "${DOCKER_REGISTRY:?DOCKER_REGISTRY is required}"

docker push "${DOCKER_REGISTRY}/ak_rg/suffer-gateway:${IMAGE_TAG:-latest}"
