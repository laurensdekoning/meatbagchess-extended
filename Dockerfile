FROM alpine:3.20 AS stockfish_builder

ARG TARGETARCH
# hadolint ignore=DL3018
RUN apk add --no-cache build-base git && \
    git clone --depth 1 --branch sf_19 https://github.com/official-stockfish/Stockfish.git /tmp/Stockfish && \
    target_arch="${TARGETARCH:-$(uname -m)}"; \
    case "$target_arch" in \
        amd64|x86_64) make -C /tmp/Stockfish/src -j2 ARCH=x86-64 build ;; \
        arm64|aarch64) make -C /tmp/Stockfish/src -j2 ARCH=armv8 build ;; \
        *) echo "Unsupported Stockfish target architecture: $TARGETARCH" && exit 1 ;; \
    esac


FROM node:24.1.0-alpine3.20 AS client_builder

WORKDIR /app

COPY client .
RUN npm install \
      --fetch-retries=5 \
      --fetch-retry-mintimeout=20000 \
      --fetch-retry-maxtimeout=120000 \
      --fetch-timeout=300000 && \
    npm run check && \
    npm run build


FROM node:24.1.0-alpine3.20

WORKDIR /app

COPY server .
RUN npm install --omit=dev \
      --fetch-retries=5 \
      --fetch-retry-mintimeout=20000 \
      --fetch-retry-maxtimeout=120000 \
      --fetch-timeout=300000

COPY --from=client_builder /app/dist /app/www
COPY --from=stockfish_builder /tmp/Stockfish/src/stockfish /usr/local/bin/stockfish
COPY --from=stockfish_builder /tmp/Stockfish/src/*.nnue /usr/share/stockfish/
COPY --from=stockfish_builder /tmp/Stockfish/Copying.txt /usr/share/licenses/stockfish/COPYING
COPY --from=stockfish_builder /tmp/Stockfish /usr/share/stockfish/source

ENV DB_PATH=/data/games.sqlite
ENV STOCKFISH_PATH=/usr/local/bin/stockfish
ENV STOCKFISH_WORKDIR=/usr/share/stockfish
RUN mkdir -p /data

VOLUME ["/data"]
EXPOSE 8000

CMD ["npm", "start"]
