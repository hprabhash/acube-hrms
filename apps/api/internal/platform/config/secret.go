package config

import "log/slog"

const redacted = "[REDACTED]"

// Secret is a string credential. It prints, marshals and logs as [REDACTED];
// only Reveal returns the value.
type Secret struct{ v string }

func (s Secret) Reveal() string               { return s.v }
func (s Secret) String() string               { return redacted }
func (s Secret) GoString() string             { return redacted }
func (s Secret) MarshalJSON() ([]byte, error) { return []byte(`"` + redacted + `"`), nil }
func (s Secret) MarshalText() ([]byte, error) { return []byte(redacted), nil }
func (s Secret) LogValue() slog.Value         { return slog.StringValue(redacted) }

// SecretBytes is a binary key with the same guarantees.
type SecretBytes struct{ v []byte }

func (s SecretBytes) Reveal() []byte               { return s.v }
func (s SecretBytes) String() string               { return redacted }
func (s SecretBytes) GoString() string             { return redacted }
func (s SecretBytes) MarshalJSON() ([]byte, error) { return []byte(`"` + redacted + `"`), nil }
func (s SecretBytes) MarshalText() ([]byte, error) { return []byte(redacted), nil }
func (s SecretBytes) LogValue() slog.Value         { return slog.StringValue(redacted) }
