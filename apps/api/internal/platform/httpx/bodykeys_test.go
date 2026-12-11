package httpx

import (
	"context"
	"testing"
)

func TestBodyKeys(t *testing.T) {
	ctx := WithBodyKeys(context.Background(), map[string]any{"city": nil, "name": "X"})
	if !BodyHas(ctx, "city") || !BodyHas(ctx, "name") || BodyHas(ctx, "state") {
		t.Fatal("keys not recorded as sent")
	}
	if BodyHas(context.Background(), "city") {
		t.Fatal("no body names no field")
	}
	if BodyHas(WithBodyKeys(context.Background(), []any{"city"}), "city") {
		t.Fatal("only an object has fields")
	}
}
