package testdb

import "strings"

// Synthetic fixture identifiers from db/tests/_fixtures.sql.
const (
	TenantA   = "00000000-0000-7000-8000-00000000000a"
	TenantB   = "00000000-0000-7000-8000-00000000000b"
	UserA     = "00000000-0000-7000-8000-0000000000a1"
	UserB     = "00000000-0000-7000-8000-0000000000b1"
	EmployeeA = "00000000-0000-7000-8000-0000000000a5"
	EmployeeB = "00000000-0000-7000-8000-0000000000b5"
	SessionA  = "00000000-0000-7000-8000-0000000000a6"
	SessionB  = "00000000-0000-7000-8000-0000000000b6"
)

// The fixture session tokens (synthetic: 64 × "a" and 64 × "b").
var (
	TokenA = strings.Repeat("a", 64)
	TokenB = strings.Repeat("b", 64)
)
