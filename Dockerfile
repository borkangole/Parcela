# Parcela for the live server. GitHub builds these two images on every push to main; the server
# only downloads and runs them, because building needs more memory than it has.
#   app    the website, as small as it can be
#   tools  migrations, the seed and create-admin
FROM node:22-bookworm-slim AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS tools
COPY tsconfig.json drizzle.config.ts ./
COPY drizzle ./drizzle
COPY src ./src
USER node

FROM deps AS build
COPY . .
# The map key ends up in the browser anyway, so it's built in. Everything secret is given to the
# server when it starts; the values below are only there so the build doesn't complain.
ARG NEXT_PUBLIC_ARCGIS_API_KEY=""
RUN BUILD_STANDALONE=1 BETTER_AUTH_SECRET=only-for-the-build-never-used-to-run \
    BETTER_AUTH_URL=http://localhost:3000 npx next build

FROM node:22-bookworm-slim AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
