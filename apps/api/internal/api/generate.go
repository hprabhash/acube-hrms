// Package api holds the server types generated from the contract (ADR-006):
// models, the strict-server interface and the Chi wiring. Handlers live in the
// modules; request bodies are validated by internal/contract before the
// generated code decodes them (IMP-040).
package api

//go:generate go run github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.9.0 -config oapi-codegen.yaml ../contract/openapi.json
//go:generate go run ./internal/genstub api.gen.go stub.gen.go
