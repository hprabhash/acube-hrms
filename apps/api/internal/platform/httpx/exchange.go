package httpx

import (
	"context"
	"net/http"
)

type exchangeKey struct{}

type exchange struct {
	w http.ResponseWriter
	r *http.Request
}

// WithExchange records the request and its response writer in ctx, for the generated strict
// handlers, which otherwise see neither: identity handlers need the client address and user
// agent, and set more than one cookie.
func WithExchange(ctx context.Context, w http.ResponseWriter, r *http.Request) context.Context {
	return context.WithValue(ctx, exchangeKey{}, exchange{w, r})
}

// operationKey carries the contract's operation ID of the request (Z-27f).
type operationKey struct{}

// WithOperation records the operation the request was routed to.
func WithOperation(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, operationKey{}, id)
}

// OperationFrom is the operation WithOperation recorded, or "".
func OperationFrom(ctx context.Context) string {
	id, _ := ctx.Value(operationKey{}).(string)
	return id
}

// Exchange returns what WithExchange recorded; ok is false when nothing was.
func Exchange(ctx context.Context) (w http.ResponseWriter, r *http.Request, ok bool) {
	x, ok := ctx.Value(exchangeKey{}).(exchange)
	return x.w, x.r, ok
}
