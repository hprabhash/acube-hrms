package httpx

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
)

// MaxBodyBytes caps JSON request bodies (1 MiB). It is an engineering default
// for JSON only: uploads have their own limits once D8 is approved (KL-27).
const MaxBodyBytes = 1 << 20

// maxDepth bounds nesting; no contract body comes close (IMP-039).
const maxDepth = 64

// BodySchema validates a parsed request body. internal/contract provides one
// for every operation, compiled from the contract (r5 §C.2a).
type BodySchema interface {
	Validate(instance any) []FieldError
}

// SchemaFunc adapts a function to BodySchema.
type SchemaFunc func(instance any) []FieldError

func (f SchemaFunc) Validate(instance any) []FieldError { return f(instance) }

// DecodeJSON is the request-body boundary (r5 §C.2a), in this order:
//  1. media type application/json (415) and at most MaxBodyBytes (413);
//  2. one JSON value, no trailing data, no duplicate member names at any
//     depth, nesting within maxDepth: otherwise 400 malformed_request;
//  3. the parsed value (numbers kept exact) is validated against the contract
//     schema: otherwise 422 validation_failed with RFC 6901 pointers;
//  4. only then is v filled, from the same bytes by the same parser. Duplicates
//     are already refused, so the handler cannot see a value other than the
//     one that was validated.
//
// It returns nil on success; on failure v is untouched.
func DecodeJSON(w http.ResponseWriter, r *http.Request, s BodySchema, v any) *Problem {
	raw, _, p := ValidateJSON(w, r, s)
	if p != nil {
		return p
	}
	into := json.NewDecoder(bytes.NewReader(raw))
	into.DisallowUnknownFields()
	if err := into.Decode(v); err != nil {
		// The contract accepted what the handler's type cannot hold: a server bug.
		p := Internal()
		return &p
	}
	return nil
}

// ValidateJSON runs steps 1 to 3 of DecodeJSON and returns the raw bytes and
// the validated value (numbers as json.Number). Generated handlers bind from
// that value (internal/api), so they never parse the body again.
func ValidateJSON(w http.ResponseWriter, r *http.Request, s BodySchema) ([]byte, any, *Problem) {
	if s == nil {
		panic("httpx: DecodeJSON needs the operation's body schema")
	}
	fail := func(p Problem) ([]byte, any, *Problem) { return nil, nil, &p }
	mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mt != "application/json" {
		return fail(UnsupportedMediaType())
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, MaxBodyBytes))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return fail(PayloadTooLarge())
		}
		return fail(MalformedRequest())
	}
	if err := scan(raw); err != nil {
		return fail(MalformedRequest())
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var instance any
	if err := dec.Decode(&instance); err != nil {
		return fail(MalformedRequest())
	}
	if errs := s.Validate(instance); len(errs) > 0 {
		return fail(Validation(errs...))
	}
	return raw, instance, nil
}

type frame struct {
	object    bool
	expectKey bool
	keys      map[string]struct{}
}

// scan checks the token stream: exactly one value, no duplicate member names
// (compared after unescaping), depth within maxDepth.
func scan(raw []byte) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var stack []*frame
	values := 0
	for {
		tok, err := dec.Token()
		if errors.Is(err, io.EOF) {
			if values != 1 || len(stack) != 0 {
				return errors.New("not exactly one JSON value")
			}
			return nil
		}
		if err != nil {
			return err
		}
		top := func() *frame {
			if len(stack) == 0 {
				return nil
			}
			return stack[len(stack)-1]
		}
		if f := top(); f != nil && f.object && f.expectKey {
			if d, ok := tok.(json.Delim); ok && d == '}' {
				stack = stack[:len(stack)-1]
				if len(stack) == 0 {
					values++
				} else if p := top(); p.object {
					p.expectKey = true
				}
				continue
			}
			key, ok := tok.(string)
			if !ok {
				return errors.New("bad member name")
			}
			if _, dup := f.keys[key]; dup {
				return fmt.Errorf("duplicate member name")
			}
			f.keys[key] = struct{}{}
			f.expectKey = false
			continue
		}
		switch d, _ := tok.(json.Delim); d {
		case '{', '[':
			if len(stack) >= maxDepth {
				return errors.New("nesting too deep")
			}
			stack = append(stack, &frame{object: d == '{', expectKey: d == '{', keys: map[string]struct{}{}})
			continue
		case ']':
			stack = stack[:len(stack)-1]
		}
		// A complete value (scalar or closed array) ends here.
		if len(stack) == 0 {
			values++
		} else if p := top(); p.object {
			p.expectKey = true
		}
	}
}
