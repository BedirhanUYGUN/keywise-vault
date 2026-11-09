FROM node:20-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
# Paylasilan kripto paketi (web vite/tsconfig alias ile kaynaktan tuketir).
COPY packages/crypto/package.json packages/crypto/package.json

# npm can miss platform-specific optional native packages when the lockfile was
# generated on Windows. Install the Linux/musl native packages used by Vite,
# Tailwind, and LightningCSS inside the container.
RUN npm ci -w apps/web \
  && ROLLUP_VERSION="$(node -p "require('./node_modules/rollup/package.json').version")" \
  && LIGHTNINGCSS_VERSION="$(node -p "require('./node_modules/lightningcss/package.json').version")" \
  && OXIDE_VERSION="$(node -p "require('./node_modules/@tailwindcss/oxide/package.json').version")" \
  && npm install --no-save \
    "@rollup/rollup-linux-x64-musl@${ROLLUP_VERSION}" \
    "lightningcss-linux-x64-musl@${LIGHTNINGCSS_VERSION}" \
    "@tailwindcss/oxide-linux-x64-musl@${OXIDE_VERSION}"

COPY apps/web apps/web
COPY packages/crypto packages/crypto

ARG VITE_API_BASE_URL=/api
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN npm run build -w apps/web \
  && chmod -R a+rX /app/apps/web/dist

FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY --chmod=0644 apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=0644 apps/web/nginx-hardening.conf /etc/nginx/keywise/hardening.conf
COPY --chmod=0644 apps/web/nginx-security-policy.conf /etc/nginx/keywise/security-policy.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html

USER root
# COPY --chmod also creates its new parent with that mode (0644). Only this
# public config directory needs traversal; runtime stays unprivileged.
RUN chmod 0755 /etc/nginx/keywise
USER 101

EXPOSE 8080

ARG GIT_COMMIT=development
LABEL org.opencontainers.image.revision=${GIT_COMMIT}
