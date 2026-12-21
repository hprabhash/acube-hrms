# syntax=docker/dockerfile:1
# The web app (Next.js standalone output). Z-55, D-35. Build from the repository root:
# docker build -f ops/docker/web.Dockerfile -t acube-web .
FROM node:24-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
ENV NEXT_TELEMETRY_DISABLED=1 ACUBE_NEXT_STANDALONE=1
RUN pnpm --filter web build

FROM gcr.io/distroless/nodejs24-debian12:nonroot
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
USER 65532:65532
EXPOSE 3000
CMD ["apps/web/server.js"]
