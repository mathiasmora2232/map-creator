# Puerta de entrada en Rust (fase 0 de docs/PLAN_RUST.md). Binario estático (musl) en una imagen mínima.
#   docker build -f servidor/Dockerfile servidor
FROM docker.io/library/rust:1-alpine AS compilar
RUN apk add --no-cache musl-dev
WORKDIR /w
COPY Cargo.toml Cargo.lock ./
COPY src src
RUN cargo build --release --locked

FROM docker.io/library/alpine:3.22
RUN adduser -D -H -u 10001 puerta
COPY --from=compilar /w/target/release/servidor /usr/local/bin/servidor
USER puerta
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/_rust/salud >/dev/null || exit 1
CMD ["servidor"]
