FROM node:24.21.0-alpine AS deps
WORKDIR /app
COPY package.json ./
RUN corepack pnpm@11.10.0 install --prod --ignore-scripts --no-frozen-lockfile

FROM node:24.21.0-alpine
WORKDIR /app
ENV NODE_ENV=production PICA_RELAY_HOST=0.0.0.0 PICA_RELAY_PORT=8787 PICA_RELAY_DATA=/data
RUN mkdir /data && chown node:node /data
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
EXPOSE 8787
CMD ["node", "src/main.ts"]
