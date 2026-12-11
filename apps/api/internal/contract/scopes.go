package contract

import (
	"encoding/json"
	"slices"
)

// PermissionScopes reads, from the embedded contract, the scopes each permission code is
// used with: the union over every operation's x-acube-authorization. The permission
// catalogue (listPermissions) answers with it, so scopes come from the contract and are
// never restated by hand.
func PermissionScopes() (map[string][]string, error) {
	var doc struct {
		Paths map[string]map[string]json.RawMessage `json:"paths"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, err
	}
	out := map[string][]string{}
	for _, item := range doc.Paths {
		for _, op := range item {
			var o struct {
				Auth *struct {
					Permission string   `json:"permission"`
					Scopes     []string `json:"scopes"`
				} `json:"x-acube-authorization"`
			}
			if json.Unmarshal(op, &o) != nil || o.Auth == nil || o.Auth.Permission == "" {
				continue // path-level parameters, or an operation open to every session
			}
			for _, sc := range o.Auth.Scopes {
				if !slices.Contains(out[o.Auth.Permission], sc) {
					out[o.Auth.Permission] = append(out[o.Auth.Permission], sc)
				}
			}
		}
	}
	for code := range out {
		slices.Sort(out[code])
	}
	return out, nil
}
