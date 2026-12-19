# Root copy of apps/api/Dockerfile for hosts that build from the repo root (Render service "laqitha").
# Keep in sync with apps/api/Dockerfile.
# Drogon is built from source (static) because distro packages ship trantor without TLS,
# and the API must call Neon Auth's JWKS endpoint over HTTPS.
FROM debian:trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
      g++ cmake make git ca-certificates libssl-dev libpq-dev libjsoncpp-dev uuid-dev zlib1g-dev \
      libbrotli-dev libc-ares-dev \
 && rm -rf /var/lib/apt/lists/*
ARG DROGON_VERSION=v1.9.12
RUN git clone --depth 1 --branch ${DROGON_VERSION} --recurse-submodules --shallow-submodules \
      https://github.com/drogonframework/drogon.git /tmp/drogon \
 && cmake -S /tmp/drogon -B /tmp/drogon/build -DCMAKE_BUILD_TYPE=Release \
      -DBUILD_EXAMPLES=OFF -DBUILD_CTL=OFF -DBUILD_ORM=ON -DBUILD_POSTGRESQL=ON \
      -DBUILD_MYSQL=OFF -DBUILD_SQLITE=OFF -DBUILD_REDIS=OFF -DBUILD_SHARED_LIBS=OFF \
 && cmake --build /tmp/drogon/build -j"$(nproc)" && cmake --install /tmp/drogon/build \
 && rm -rf /tmp/drogon
WORKDIR /src
COPY apps/api/CMakeLists.txt ./
COPY apps/api/include include
COPY apps/api/src src
COPY apps/api/tests tests
RUN cmake -B build -DCMAKE_BUILD_TYPE=Release \
 && cmake --build build -j"$(nproc)" \
 && ./build/api_tests

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates libssl3t64 libpq5 libjsoncpp26 libuuid1 zlib1g libbrotli1 libc-ares2 \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --no-create-home laqitha
WORKDIR /app
COPY --from=build /src/build/laqitha_api /app/laqitha_api
USER laqitha
ENV PORT=8080
EXPOSE 8080
CMD ["/app/laqitha_api"]
