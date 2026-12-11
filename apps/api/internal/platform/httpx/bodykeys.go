package httpx

import "context"

type bodyKeysKey struct{}

// WithBodyKeys records the member names of a request's top-level JSON object. The contract
// middleware sets it after validation, so a PATCH handler can tell a field sent as null
// (clear it) from a field left out (keep it): the generated Go types hold both as nil.
func WithBodyKeys(ctx context.Context, value any) context.Context {
	obj, ok := value.(map[string]any)
	if !ok {
		return ctx
	}
	keys := make(map[string]struct{}, len(obj))
	for k := range obj {
		keys[k] = struct{}{}
	}
	return context.WithValue(ctx, bodyKeysKey{}, keys)
}

// BodyHas reports whether the request body named the field, null or not.
func BodyHas(ctx context.Context, field string) bool {
	keys, _ := ctx.Value(bodyKeysKey{}).(map[string]struct{})
	_, ok := keys[field]
	return ok
}
