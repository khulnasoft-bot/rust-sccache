FROM rust:1.100-slim-bookworm AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY services/control-plane/Cargo.toml services/control-plane/Cargo.toml
COPY services/control-plane/migrations services/control-plane/migrations
COPY services/control-plane/src services/control-plane/src
RUN cargo build --locked --release -p rustcache-control-plane

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install --no-install-recommends -y ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 rustcache \
    && useradd --system --uid 10001 --gid rustcache --no-create-home rustcache
WORKDIR /app
COPY --from=builder --chown=rustcache:rustcache /app/target/release/control-plane /app/control-plane
USER 10001:10001
ENV CONTROL_PLANE_BIND=0.0.0.0:8080
ENV RUST_LOG=info
EXPOSE 8080
ENTRYPOINT ["/app/control-plane"]
