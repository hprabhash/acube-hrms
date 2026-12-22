// Package devicesim simulates a biometric device speaking the push protocol (Z-33b; owner decision
// D-22), for tests and local trials until a real device is tested (an external step).
package devicesim

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
)

// Device is one simulated device: the server handler, its secret and serial.
type Device struct {
	Server http.Handler
	Key    string
	Serial string
}

// Punch is one attendance record: the device user ID and the device's local time.
type Punch struct{ User, At string }

func (d Device) do(method, path, query, body string) (int, string) {
	req := httptest.NewRequest(method, "/api/devices/"+d.Key+"/iclock/"+path+"?SN="+d.Serial+query, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "text/plain")
	}
	w := httptest.NewRecorder()
	d.Server.ServeHTTP(w, req)
	b, _ := io.ReadAll(w.Result().Body)
	return w.Code, string(b)
}

// Handshake is the device starting up and asking for its options.
func (d Device) Handshake() (int, string) {
	return d.do(http.MethodGet, "cdata", "&options=all&pushver=2.4.1", "")
}

// Poll is the device asking for commands; it marks the device seen.
func (d Device) Poll() (int, string) { return d.do(http.MethodGet, "getrequest", "", "") }

// Push sends attendance records as a device does: one line each, tab-separated, with the status
// and verify fields after the time.
func (d Device) Push(punches ...Punch) (int, string) {
	var b strings.Builder
	for _, p := range punches {
		fmt.Fprintf(&b, "%s\t%s\t0\t1\t0\t0\t0\n", p.User, p.At)
	}
	return d.do(http.MethodPost, "cdata", "&table=ATTLOG&Stamp=9999", b.String())
}

// PushRaw sends a body as is, for malformed lines and other tables.
func (d Device) PushRaw(table, body string) (int, string) {
	return d.do(http.MethodPost, "cdata", "&table="+table+"&Stamp=9999", body)
}
