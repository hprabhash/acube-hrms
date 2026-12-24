package httpx

import (
	"encoding/json"
	"net/http"
	"strings"
)

// FieldError points at one invalid field (RFC 6901 pointer, or a parameter name).
type FieldError struct {
	Pointer string `json:"pointer"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

// Problem is the contract's RFC 9457 problem document.
type Problem struct {
	Type      string       `json:"type"`
	Title     string       `json:"title"`
	Status    int          `json:"status"`
	Code      string       `json:"code"`
	Detail    string       `json:"detail,omitempty"`
	Instance  string       `json:"instance,omitempty"`
	RequestID string       `json:"requestId"`
	Errors    []FieldError `json:"errors,omitempty"`
}

func problem(status int, code, title string) Problem {
	return Problem{Type: "/problems/" + strings.ReplaceAll(code, "_", "-"), Title: title, Status: status, Code: code}
}

// The named problems of docs/api/ERRORS.md. 401, 403 and 404 never carry a
// detail: a 404 for another company's record must look like any other 404.
func MalformedRequest() Problem {
	return problem(400, "malformed_request", "The request body could not be read")
}
func Unauthenticated() Problem { return problem(401, "unauthenticated", "Sign in to continue") }
func InvalidCredentials() Problem {
	return problem(401, "invalid_credentials", "Those details did not match")
}
func Forbidden() Problem { return problem(403, "forbidden", "You do not have permission to do this") }

// Refused is a 403 for a refusal the database recorded (a delegation or restricted-actor
// refusal, v16 D-6 and 11.17); code names the reason, shown to the actor only.
func Refused(code, title string) Problem { return problem(403, code, title) }
func NotFound() Problem                  { return problem(404, "not_found", "Not found") }

// NetworkNotAllowed is the 403 for a sign-in whose credentials verified from an address outside
// the company's enabled IP allow-list (D-52, IMP-393).
func NetworkNotAllowed() Problem {
	return problem(403, "network_not_allowed", "Your company allows sign-in only from its own network")
}
func PayloadTooLarge() Problem {
	return problem(413, "payload_too_large", "The request body is too large")
}
func UnsupportedMediaType() Problem {
	return problem(415, "unsupported_media_type", "Send the request body as application/json")
}
func StaleVersion() Problem {
	return problem(412, "stale_version", "This record has changed since you loaded it")
}
func IfMatchRequired() Problem {
	return problem(428, "if_match_required", "Send If-Match with the record's ETag")
}
func Internal() Problem { return problem(500, "internal_error", "Something went wrong") }

// RateLimited is a refused request under a rate-limit policy (D7); the caller
// sets Retry-After and the RateLimit headers.
func RateLimited() Problem { return problem(429, "rate_limited", "Too many requests") }

// Unavailable is a dependency outage or shutdown; it never says which dependency.
func Unavailable() Problem {
	return problem(503, "unavailable", "The service is temporarily unavailable")
}

// Conflict is a 409 with one of the documented conflict codes.
func Conflict(code, title string) Problem { return problem(409, code, title) }

// IdempotencyKeyReused is the 422 for an Idempotency-Key already used with another request (IMP-123).
func IdempotencyKeyReused() Problem {
	return problem(422, "idempotency_key_reused", "This Idempotency-Key was used for another request")
}

// IdempotencyOutcomeUnknown is the 409 for a retry whose first request committed its work but
// whose answer was lost (Z-53): it is never run again.
func IdempotencyOutcomeUnknown() Problem {
	return problem(409, "idempotency_outcome_unknown", "This request was already carried out; refresh to see the result")
}

// IdempotencyInProgress is the 409 for a request whose Idempotency-Key is still being processed (IMP-123).
func IdempotencyInProgress() Problem {
	return problem(409, "idempotency_in_progress", "This request is still being processed")
}

// Validation is a 422 with field errors.
func Validation(errs ...FieldError) Problem {
	p := problem(422, "validation_failed", "Some fields need attention")
	p.Errors = errs
	return p
}

// WriteProblem sends p with the request's ID and path. It never caches.
func WriteProblem(w http.ResponseWriter, r *http.Request, p Problem) {
	p.RequestID = RequestIDFrom(r.Context())
	p.Instance = r.URL.Path
	h := w.Header()
	h.Set("Content-Type", "application/problem+json")
	h.Set("Cache-Control", "no-store")
	w.WriteHeader(p.Status)
	_ = json.NewEncoder(w).Encode(p)
}
