# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e

FROM node:24.22.1-bookworm-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS base

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN npm install --global --force corepack@0.36.0 \
    && corepack enable \
    && corepack prepare pnpm@11.25.0 --activate

WORKDIR /app

FROM base AS dependencies

COPY package.json pnpm-lock.yaml ./

RUN --mount=type=cache,id=chgk-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts

FROM dependencies AS test

COPY . .

RUN pnpm run postinstall

CMD ["pnpm", "check"]

FROM test AS verify

RUN pnpm check

FROM base AS browser-runtime

RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        ca-certificates \
        fonts-liberation \
        libasound2 \
        libatk-bridge2.0-0 \
        libatk1.0-0 \
        libcairo2 \
        libcups2 \
        libdbus-1-3 \
        libdbus-glib-1-2 \
        libdrm2 \
        libexpat1 \
        libgbm1 \
        libglib2.0-0 \
        libgtk-3-0 \
        libnspr4 \
        libnss3 \
        libpango-1.0-0 \
        libx11-6 \
        libx11-xcb1 \
        libxcb1 \
        libxcomposite1 \
        libxdamage1 \
        libxext6 \
        libxfixes3 \
        libxkbcommon0 \
        libxrandr2 \
        libxt6 \
        xdg-utils \
        xz-utils \
    && rm -rf /var/lib/apt/lists/*

ENV WEBDRIVER_CACHE_DIR=/webdriver-cache

FROM browser-runtime AS chromium-family-runtime

RUN apt-get update \
    && apt-get install --yes --no-install-recommends curl gpg \
    && curl --fail --silent --show-error --location \
        https://brave-browser-apt-release.s3.brave.com/brave-browser-archive-keyring.gpg \
        --output /usr/share/keyrings/brave-browser-archive-keyring.gpg \
    && curl --fail --silent --show-error --location \
        https://brave-browser-apt-release.s3.brave.com/brave-browser.sources \
        --output /etc/apt/sources.list.d/brave-browser-release.sources \
    && curl --fail --silent --show-error --location \
        https://packages.microsoft.com/keys/microsoft.asc \
        --output /tmp/microsoft.asc \
    && gpg --dearmor --output /usr/share/keyrings/microsoft-edge.gpg /tmp/microsoft.asc \
    && printf '%s\n' \
        'deb [arch=amd64 signed-by=/usr/share/keyrings/microsoft-edge.gpg] https://packages.microsoft.com/repos/edge stable main' \
        > /etc/apt/sources.list.d/microsoft-edge.list \
    && curl --fail --silent --show-error --location \
        https://deb.opera.com/archive.key \
        --output /tmp/opera.asc \
    && gpg --dearmor --output /usr/share/keyrings/opera-browser.gpg /tmp/opera.asc \
    && printf '%s\n' \
        'deb [signed-by=/usr/share/keyrings/opera-browser.gpg] https://deb.opera.com/opera-stable/ stable non-free' \
        > /etc/apt/sources.list.d/opera-stable.list \
    && apt-get update \
    && apt-get install --yes --no-install-recommends \
        brave-browser \
        chromium \
        microsoft-edge-stable \
        opera-stable \
    && rm -f /tmp/microsoft.asc /tmp/opera.asc \
    && rm -rf /var/lib/apt/lists/*

# Opera reads desktop settings even in headless mode.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends gsettings-desktop-schemas \
    && rm -rf /var/lib/apt/lists/*

FROM browser-runtime AS browser-test

COPY --from=dependencies /app/node_modules ./node_modules
COPY . .

RUN pnpm run postinstall

FROM chromium-family-runtime AS chromium-family-test

COPY --from=dependencies /app/node_modules ./node_modules
COPY . .

RUN pnpm run postinstall
