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

// Exchange returns what WithExchange recorded; ok is false when nothing was.
func Exchange(ctx context.Context) (w http.ResponseWriter, r *http.Request, ok bool) {
	x, ok := ctx.Value(exchangeKey{}).(exchange)
	return x.w, x.r, ok
}
