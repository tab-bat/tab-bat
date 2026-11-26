# Tab-Bat-Server: docker build -t tab-bat-server . && docker run … (see README.md)
# By tag, not by digest, while everybody builds the image themselves: a build gets Node's and
# Alpine's fixes of the day. (The workflow's pins are another matter: they decide what runs
# with the repository's rights.) Once an image is published, the base is pinned by digest
# (docs/RELEASING.md); Dependabot then proposes each new one.
FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
# The licence of the one bundled package (ws) travels with the image, next to Tab-Bat's own.
RUN npm ci --omit=dev && mkdir /data && chown node:node /data \
  && { printf 'The Tab-Bat server contains the package "ws" (MIT):\n\n'; cat node_modules/ws/LICENSE; } \
  > THIRD-PARTY-LICENSES.txt
# Tab-Bat's licence and the terms for name and icon (copies of the files at the repository root).
COPY LICENSE NOTICE ./
# Looking after it: `docker exec … tab-bat-server stats`
RUN printf '#!/bin/sh\nexec node /app/src/cli.ts "$@"\n' > /usr/local/bin/tab-bat-server \
  && chmod +x /usr/local/bin/tab-bat-server
COPY src ./src
# All addresses inside the container; which reach it is set by `-p` (see README.md).
ENV PORT=8787 HOST=0.0.0.0 DATA=/data/tab-bat.sqlite NODE_ENV=production
VOLUME /data
EXPOSE 8787
USER node
# Whether it answers; no token needed for /v1/health.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "src/main.ts"]
