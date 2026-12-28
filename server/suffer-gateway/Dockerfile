FROM golang:1.21-alpine AS builder
WORKDIR /src
COPY go.mod main.go config.go proxy.go proxy_pool.go relay.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/suffer-gateway .

FROM alpine:3.23
RUN apk add --no-cache ca-certificates tzdata \
    && addgroup -S app \
    && adduser -S -G app app \
    && mkdir -p /etc/suffer-gateway
WORKDIR /data/project/app/suffer-gateway
COPY --from=builder /out/suffer-gateway ./suffer-gateway
ENV TZ=Asia/Shanghai
USER app
EXPOSE 18080
ENTRYPOINT ["./suffer-gateway"]
CMD ["-config", "/etc/suffer-gateway/config.json"]
