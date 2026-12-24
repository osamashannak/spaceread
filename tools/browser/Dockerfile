# Chromium and puppeteer-core, ready to run. Used by run.sh.
FROM docker.io/library/node:22.18.0-alpine

RUN apk add --no-cache chromium font-noto font-noto-arabic

# Linked at /node_modules, so scripts mounted anywhere can import it.
WORKDIR /opt/browser
RUN npm init -y >/dev/null \
    && npm install --no-audit --no-fund puppeteer-core@24.43.1 \
    && ln -s /opt/browser/node_modules /node_modules

ENV CHROMIUM=/usr/bin/chromium \
    HOME=/tmp
