# syntax=docker/dockerfile:1
# The migration step (ADR-005: expand and contract, run before each deploy, as acube_owner).
# Runs `goose up` with the repository's migrations against ACUBE_DB_OWNER_URL. Z-55, D-35.
FROM golang:1.27-bookworm AS build
ARG TARGETARCH
WORKDIR /b
RUN go mod init build && go get github.com/pressly/goose/v3@v3.30.2 \
 && CGO_ENABLED=0 GOOS=linux GOARCH=$TARGETARCH go build -trimpath -o /goose github.com/pressly/goose/v3/cmd/goose

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /goose /goose
COPY db/migrations /migrations
USER 65532:65532
# The owner URL comes from Secrets Manager as GOOSE_DBSTRING.
ENV GOOSE_DRIVER=postgres GOOSE_MIGRATION_DIR=/migrations
ENTRYPOINT ["/goose"]
CMD ["up"]
