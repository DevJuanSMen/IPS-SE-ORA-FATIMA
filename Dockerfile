# Single-service image for Railway: builds the SPA and serves it from the Express
# backend (same origin → no CORS/URL juggling). Postgres is a separate Railway service.

# --- Stage 1: build the React SPA ---
FROM node:20-slim AS client
WORKDIR /client
COPY client/package*.json ./
RUN npm install
COPY client/ ./
# Single-tenant build: pin the org and use same-origin API calls.
ARG VITE_FORCE_ORG_SLUG=demo
ENV VITE_FORCE_ORG_SLUG=$VITE_FORCE_ORG_SLUG
ENV VITE_API_URL=
RUN npm run build

# --- Stage 2: server (serves the built SPA) ---
FROM node:20-slim AS server
WORKDIR /app
# Skip Chromium download: WhatsApp (whatsapp-web.js) runs disabled; messaging is via GHL.
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
COPY server/package*.json ./
RUN npm install --omit=dev
COPY server/ ./
COPY --from=client /client/dist ./client-dist
COPY client/assets/catalogos.json ./catalogos.json
ENV NODE_ENV=production
ENV DISABLE_WHATSAPP=true
EXPOSE 3001
CMD ["node", "src/index.js"]
