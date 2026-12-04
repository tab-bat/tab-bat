# syntax=docker/dockerfile:1
# The website as a static site served by nginx (README.md, "Deployment"). Build it from
# website/ after `npm run texts`: the extension's texts are written into src/content/privacy/
# and src/content/news.json beforehand, because the image has no git to read them from.
# website/ after `npm run texts`: the extension's texts and statistics are written into
# src/content/ beforehand, because the image has no git to read them from.

# Stage 1: build the static site
FROM node:26-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN test -s src/content/privacy/en.md && test -s src/content/privacy/de.md && \
    test -s src/content/news.json || \
    test -s src/content/stats/history.json || \
    { echo 'The extension texts are missing: run "npm run texts" before the build.'; exit 1; }

# The legal notice is never in a file of the repository, a log or a build argument: its values
# come as build secrets (README.md, "Legal notice"), which reach only this one command and
# stay out of the image's history. A secret that is not given leaves its variable unset; with
# REQUIRE_IMPRINT=true (production) the build then fails. IMPRINT_HASH, a hash of the values
# and not the values, makes a changed legal notice miss the build cache.
ARG REQUIRE_IMPRINT=false
ARG IMPRINT_HASH=""
RUN --mount=type=secret,id=IMPRINT_NAME,env=IMPRINT_NAME \
    --mount=type=secret,id=IMPRINT_STREET,env=IMPRINT_STREET \
    --mount=type=secret,id=IMPRINT_CITY,env=IMPRINT_CITY \
    --mount=type=secret,id=IMPRINT_EMAIL,env=IMPRINT_EMAIL \
    REQUIRE_IMPRINT="$REQUIRE_IMPRINT" npx astro build

# Stage 2: serve with nginx as a non-root user (listens on 8080, not 80)
FROM nginxinc/nginx-unprivileged:stable-alpine AS runner

COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --spider -q http://127.0.0.1:8080/healthz || exit 1
