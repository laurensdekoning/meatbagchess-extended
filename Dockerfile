FROM node:24.1.0-alpine3.20 AS client_builder

WORKDIR /app

COPY client .
RUN npm install && \
    npm run check && \
    npm run build


FROM node:24.1.0-alpine3.20

WORKDIR /app

COPY server .
RUN npm install --omit=dev

COPY --from=client_builder /app/dist /app/www

ENV DB_PATH=/data/games.sqlite
RUN mkdir -p /data

VOLUME ["/data"]
EXPOSE 8000

CMD ["npm", "start"]
