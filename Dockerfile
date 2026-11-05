# EcoImpact: build once, run anywhere Node 22 runs.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The build only needs a placeholder: nothing connects to the database while compiling.
ENV DATABASE_URL=postgres://build:build@localhost:5432/build SESSION_SECRET=build-time-placeholder-build-time-placeholder
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=9002
# Dev dependencies stay: the migration and seed scripts run through tsx.
COPY --from=build /app /app
EXPOSE 9002
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://localhost:9002/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "npm run db:migrate && npm run start"]
