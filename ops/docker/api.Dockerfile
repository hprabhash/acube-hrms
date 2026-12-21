# syntax=docker/dockerfile:1
# The API and the worker (one image: `api` runs the API, `api worker` the worker). Z-55, D-35.
# Build from the repository root: docker build -f ops/docker/api.Dockerfile -t acube-api .
# PREPARED ONLY: pin each base image to its digest before the first production build (runbook).
FROM golang:1.27-bookworm AS build
WORKDIR /src
COPY apps/api/go.mod apps/api/go.sum ./
RUN go mod download
COPY apps/api/ ./
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=linux GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/api /api
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/api"]
