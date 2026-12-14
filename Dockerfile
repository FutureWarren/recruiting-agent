FROM node:22-bookworm-slim AS build
WORKDIR /site
COPY . .
RUN npm ci --no-fund --no-audit && npm run test:chrome-install && node --check app/browser-connection.js && node --check app/setup-modal.js && node --check app/chrome-install-guide.js && npm run build:web
FROM node:22-bookworm-slim
WORKDIR /site
COPY --from=build /site/dist-web ./dist-web
COPY review-onboarding.html review-onboarding.mjs review-onboarding-server.mjs ./
USER node
CMD ["node","review-onboarding-server.mjs"]
