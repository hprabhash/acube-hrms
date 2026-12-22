package db

import (
	"context"
	"encoding/json"
	"fmt"
)

// DeviceRecord is one attendance record a biometric device pushed (Z-33b, D-22): the device's user
// ID and its local time, "YYYY-MM-DD HH:MM:SS".
type DeviceRecord struct {
	User string `json:"user"`
	At   string `json:"at"`
}

// DevicePushResult is what a push did: its outcome (ok, unknown or disabled) and the records
// accepted, ignored (a repeat, out of order, in the future or in an approved payroll month) and of
// unmapped users.
type DevicePushResult struct {
	Outcome                         string
	Accepted, Ignored, UnknownUsers int
}

// DevicePush records a device's push through app.device_push on the unbound auth pool: the device is
// found by its secret's hash and serial. No records is a heartbeat that marks it seen.
func (a *Auth) DevicePush(ctx context.Context, keyHash []byte, serial string, records []DeviceRecord) (DevicePushResult, error) {
	var r DevicePushResult
	if records == nil {
		records = []DeviceRecord{}
	}
	body, err := json.Marshal(records)
	if err != nil {
		return r, err
	}
	if err := a.pool.QueryRow(ctx, `SELECT outcome, accepted, ignored, unknown_users FROM app.device_push($1, $2, $3::jsonb)`,
		keyHash, serial, string(body)).Scan(&r.Outcome, &r.Accepted, &r.Ignored, &r.UnknownUsers); err != nil {
		return r, fmt.Errorf("db: device push: %w", err)
	}
	return r, nil
}
