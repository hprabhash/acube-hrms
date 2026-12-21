package api

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/contract"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// ErrNotImplemented is what Unserved returns: the operation is answered as 404.
var ErrNotImplemented = errors.New("api: operation not served")

// IdempotencyStore is a server that stores the answers of operations taking an Idempotency-Key
// (IMP-123); the identity handlers implement it, so the composed API does.
type IdempotencyStore interface {
	Idempotency(*contract.Contract) func(http.Handler) http.Handler
}

// Routes mounts every contract operation on the /api/v1 router. Order inside
// an operation: Chi routing, then path, query and header parameters (field
// errors), then the contract body middleware, then the strict handler.
func Routes(ssi StrictServerInterface, c *contract.Contract, log *slog.Logger) func(chi.Router) {
	return func(r chi.Router) {
		strict := NewStrictHandlerWithOptions(ssi, []StrictMiddlewareFunc{withExchange}, StrictHTTPServerOptions{
			// The body was validated, so a binding failure is a contract/type mismatch.
			RequestErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
				log.ErrorContext(r.Context(), "request_bind_error", "request_id", httpx.RequestIDFrom(r.Context()), "error_type", fmt.Sprintf("%T", errors.Unwrap(err)))
				httpx.WriteProblem(w, r, httpx.Internal())
			},
			ResponseErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
				if errors.Is(err, ErrNotImplemented) {
					httpx.WriteProblem(w, r, httpx.NotFound())
					return
				}
				// Error text can hold SQL or personal data: log its type only.
				log.ErrorContext(r.Context(), "handler_error", "request_id", httpx.RequestIDFrom(r.Context()), "error_type", fmt.Sprintf("%T", err))
				httpx.WriteProblem(w, r, httpx.Internal())
			},
		})
		// The last middleware runs first: the contract body check, then the idempotency store
		// (IMP-123), so an invalid body never reserves a key.
		mws := []MiddlewareFunc{c.BodyMiddleware}
		if s, ok := ssi.(IdempotencyStore); ok {
			mws = []MiddlewareFunc{s.Idempotency(c), c.BodyMiddleware}
		}
		HandlerWithOptions(strict, ChiServerOptions{
			BaseRouter:       r,
			Middlewares:      mws,
			ErrorHandlerFunc: paramError,
		})
	}
}

// paramError turns a parameter-binding failure into a 422 field error whose
// pointer is the parameter name (docs/api/ERRORS.md).
func paramError(w http.ResponseWriter, r *http.Request, err error) {
	field := func(name, code, msg string) {
		httpx.WriteProblem(w, r, httpx.Validation(httpx.FieldError{Pointer: name, Code: code, Message: msg}))
	}
	var (
		format   *InvalidParamFormatError
		required *RequiredParamError
		header   *RequiredHeaderError
		many     *TooManyValuesForParamError
		unmarsh  *UnmarshalingParamError
		cookie   *UnescapedCookieParamError
	)
	switch {
	case errors.As(err, &format):
		field(format.ParamName, "format", "This value is not in the expected format")
	case errors.As(err, &required):
		field(required.ParamName, "required", "This field is required")
	case errors.As(err, &header) && header.ParamName == "If-Match":
		httpx.WriteProblem(w, r, httpx.IfMatchRequired()) // 428 (docs/api/ERRORS.md)
	case errors.As(err, &header):
		field(header.ParamName, "required", "This field is required")
	case errors.As(err, &many):
		field(many.ParamName, "too_many", "Too many items")
	case errors.As(err, &unmarsh):
		field(unmarsh.ParamName, "invalid", "This value is not valid")
	case errors.As(err, &cookie):
		field(cookie.ParamName, "invalid", "This value is not valid")
	default:
		httpx.WriteProblem(w, r, httpx.MalformedRequest())
	}
}

// withExchange gives every strict handler its request and response writer (httpx.Exchange).
func withExchange(f StrictHandlerFunc, operationID string) StrictHandlerFunc {
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request interface{}) (interface{}, error) {
		// Z-27f: the operation, for the former-employee list at the session binding. The generated
		// code names it in Go case (GetSession); the contract's ID starts in lower case (getSession).
		return f(httpx.WithOperation(httpx.WithExchange(ctx, w, r), contractID(operationID)), w, r, request)
	}
}

// contractID turns the generated Go name of an operation back into its contract operationId.
func contractID(goName string) string {
	if goName == "" {
		return ""
	}
	return strings.ToLower(goName[:1]) + goName[1:]
}
