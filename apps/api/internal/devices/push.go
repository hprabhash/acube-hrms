// Package devices receives biometric attendance devices' pushes (Z-33b; owner decision D-22): the
// push protocol of eSSL and ZKTeco devices ("ADMS"). Outside /api/v1 and the contract, like the
// storage adapter: a device has no session, so the secret in its push address is the authorization,
// with its serial. Each device is set up with the server address https://<host>/api/devices/<secret>
// and appends /iclock/cdata, /iclock/getrequest and /iclock/devicecmd. Whether a model's firmware
// accepts a path in the server address is checked with a real device later (an external step).
//
// The protocol, from vendor and third-party descriptions (research 2026-12-22): GET /iclock/cdata is
// the handshake, answered with the device options; POST /iclock/cdata?table=ATTLOG carries
// attendance records, one per line, tab-separated: user ID, local time, then status and verify
// fields this base does not use; GET /iclock/getrequest polls for commands (none are sent);
// POST /iclock/devicecmd confirms them. Every request marks the device seen.
package devices

import (
	"bufio"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// Path is where devices push; under /api so the same proxy rules reach it.
const Path = "/api/devices"

// MaxRecords is the most records one push carries; a device sends the rest next time.
const MaxRecords = 1000

const maxBody = 1 << 20

// Store records pushes; db.Auth implements it.
type Store interface {
	DevicePush(ctx context.Context, keyHash []byte, serial string, records []db.DeviceRecord) (db.DevicePushResult, error)
}

var (
	keyPattern    = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
	serialPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{4,40}$`)
	userPattern   = regexp.MustCompile(`^[0-9A-Za-z]{1,24}$`)
)

// KeyHash is the stored form of a device secret.
func KeyHash(key string) []byte {
	h := sha256.Sum256([]byte(key))
	return h[:]
}

// Handler serves the push protocol at Path.
func Handler(store Store, log *slog.Logger) http.Handler {
	r := chi.NewRouter()
	h := &handler{store: store, log: log}
	r.Get("/{key}/iclock/cdata", h.handshake)
	r.Post("/{key}/iclock/cdata", h.data)
	r.Get("/{key}/iclock/getrequest", h.heartbeat)
	r.Post("/{key}/iclock/devicecmd", h.heartbeat)
	notFound := func(w http.ResponseWriter, _ *http.Request) { text(w, http.StatusNotFound, "Not found") }
	r.NotFound(notFound)
	r.MethodNotAllowed(notFound)
	return r
}

type handler struct {
	store Store
	log   *slog.Logger
}

func text(w http.ResponseWriter, status int, body string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}

// push checks the device and records the records; it answers and reports false on any refusal.
func (h *handler) push(w http.ResponseWriter, r *http.Request, records []db.DeviceRecord) (db.DevicePushResult, bool) {
	key, serial := chi.URLParam(r, "key"), r.URL.Query().Get("SN")
	if !keyPattern.MatchString(key) || !serialPattern.MatchString(serial) {
		text(w, http.StatusNotFound, "Unknown device")
		return db.DevicePushResult{}, false
	}
	res, err := h.store.DevicePush(r.Context(), KeyHash(key), serial, records)
	if err != nil {
		h.log.ErrorContext(r.Context(), "device push failed", "error_type", "database")
		text(w, http.StatusServiceUnavailable, "Try again later")
		return res, false
	}
	switch res.Outcome {
	case "ok":
		return res, true
	case "disabled":
		text(w, http.StatusForbidden, "Devices are switched off for this company")
	default:
		text(w, http.StatusNotFound, "Unknown device")
	}
	return res, false
}

func (h *handler) handshake(w http.ResponseWriter, r *http.Request) {
	if _, ok := h.push(w, r, nil); !ok {
		return
	}
	serial := r.URL.Query().Get("SN")
	text(w, http.StatusOK, strings.Join([]string{
		"GET OPTION FROM: " + serial,
		"ATTLOGStamp=None", "OPERLOGStamp=9999", "ATTPHOTOStamp=None",
		"ErrorDelay=60", "Delay=30", "TransTimes=00:00;14:05", "TransInterval=1",
		"TransFlag=TransData AttLog", "Realtime=1", "Encrypt=None",
	}, "\n")+"\n")
}

func (h *handler) heartbeat(w http.ResponseWriter, r *http.Request) {
	_, _ = io.Copy(io.Discard, io.LimitReader(r.Body, maxBody))
	if _, ok := h.push(w, r, nil); ok {
		text(w, http.StatusOK, "OK")
	}
}

// ParseAttLog reads ATTLOG lines: the user ID and the local time, tab-separated, then fields not
// used here. A malformed line is skipped and counted. At most MaxRecords are kept.
func ParseAttLog(body io.Reader) (records []db.DeviceRecord, lines, skipped int) {
	sc := bufio.NewScanner(body)
	sc.Buffer(make([]byte, 4096), 4096)
	for sc.Scan() {
		line := strings.TrimRight(sc.Text(), "\r")
		if strings.TrimSpace(line) == "" {
			continue
		}
		if len(records) == MaxRecords {
			break
		}
		lines++
		f := strings.Split(line, "\t")
		if len(f) < 2 || !userPattern.MatchString(strings.TrimSpace(f[0])) {
			skipped++
			continue
		}
		at := strings.TrimSpace(f[1])
		if _, err := time.Parse(time.DateTime, at); err != nil {
			skipped++
			continue
		}
		records = append(records, db.DeviceRecord{User: strings.TrimSpace(f[0]), At: at})
	}
	return records, lines, skipped
}

func (h *handler) data(w http.ResponseWriter, r *http.Request) {
	body := http.MaxBytesReader(w, r.Body, maxBody)
	var records []db.DeviceRecord
	lines := 0
	// Only attendance records are kept; other tables (operation logs, photos, user data) are
	// acknowledged so the device moves on.
	if strings.EqualFold(r.URL.Query().Get("table"), "ATTLOG") {
		records, lines, _ = ParseAttLog(body)
	} else {
		_, _ = io.Copy(io.Discard, body)
	}
	if _, ok := h.push(w, r, records); !ok {
		return
	}
	text(w, http.StatusOK, fmt.Sprintf("OK: %d", lines))
}
