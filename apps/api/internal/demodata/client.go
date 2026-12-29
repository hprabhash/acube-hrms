package demodata

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base32"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

// stop ends a load with its reason: the operation, its status and problem codes, never a value sent.
// The steps panic with it (as encoding/json does inside), and Loader.steps recovers it.
type stop struct{ why string }

func (s stop) Error() string { return s.why }

func stopf(format string, args ...any) { panic(stop{fmt.Sprintf(format, args...)}) }

// run is one load.
type run struct {
	ctx      context.Context
	l        *Loader
	id, slug string
	today    time.Time // the day of the first start; every date counts from it
	password string
	answers  map[string]json.RawMessage // kept from an earlier start
	asked    map[string]int             // how often each same call was made, so a repeat is its own call
	users    map[string]*user           // by the member's key
	ids      map[string]string          // the records made, by the steps' own names
	secrets  map[string]*authenticator  // the demo users' authenticators for the load, by the member's key
	holidays map[string]bool            // month-day
}

// user is a signed-in demo user.
type user struct {
	r           *run
	c           member
	id          string
	token, csrf string
}

// obj is a decoded JSON object.
type obj map[string]any

func (o obj) str(k string) string { s, _ := o[k].(string); return s }
func (o obj) id() string          { return o.str("id") }
func (o obj) obj(k string) obj    { return asObj(o[k]) }
func (o obj) list(k string) []obj {
	l, _ := o[k].([]any)
	out := make([]obj, 0, len(l))
	for _, x := range l {
		if m := asObj(x); m != nil {
			out = append(out, m)
		}
	}
	return out
}

func asObj(v any) obj {
	switch m := v.(type) {
	case obj:
		return m
	case map[string]any:
		return m
	}
	return nil
}

// find is the first object of l whose key has the value.
func find(l []obj, key, value string) obj {
	for _, o := range l {
		if o.str(key) == value {
			return o
		}
	}
	return nil
}

func (r *run) day(offset int) string { return r.today.AddDate(0, 0, offset).Format(time.DateOnly) }

// set names a record made, and get reads it; a name never set is a mistake in the steps.
func (r *run) set(name, id string) string {
	if id == "" {
		stopf("%s has no id", name)
	}
	r.ids[name] = id
	return id
}

func (r *run) get(name string) string {
	id, ok := r.ids[name]
	if !ok {
		stopf("%s was not made", name)
	}
	return id
}

func (r *run) as(key string) *user {
	u, ok := r.users[key]
	if !ok {
		stopf("no demo user %s", key)
	}
	if u.token == "" {
		u.signIn()
	}
	return u
}

func (r *run) makeUsers(hash string) {
	for _, c := range cast {
		id, err := r.l.Store.DemoDataUser(r.ctx, r.id, c.email(r.slug), c.first+" "+c.last, c.role, hash)
		if err != nil {
			stopf("the %s user was refused; its address may be in use", c.roleName)
		}
		r.users[c.key] = &user{r: r, c: c, id: id}
	}
}

// answer is an API answer.
type answer struct {
	Status int             `json:"s"`
	ETag   string          `json:"e,omitempty"`
	Body   json.RawMessage `json:"b,omitempty"`
	header http.Header
}

func (a answer) obj() obj {
	var o obj
	if len(a.Body) > 0 {
		_ = json.Unmarshal(a.Body, &o)
	}
	if o == nil {
		o = obj{}
	}
	return o
}

// recorder keeps a response.
type recorder struct {
	h    http.Header
	code int
	b    bytes.Buffer
}

func (w *recorder) Header() http.Header { return w.h }
func (w *recorder) WriteHeader(c int) {
	if w.code == 0 {
		w.code = c
	}
}
func (w *recorder) Write(p []byte) (int, error) { w.WriteHeader(http.StatusOK); return w.b.Write(p) }

// callTimeout bounds one operation; computing a payroll is the longest.
const callTimeout = 2 * time.Minute

// serve sends one request to the API in this process.
func (r *run) serve(method, target string, body []byte, header http.Header) *recorder {
	if r.ctx.Err() != nil {
		stopf("stopped")
	}
	ctx, cancel := context.WithTimeout(r.ctx, callTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, target, bytes.NewReader(body))
	if err != nil {
		stopf("%s: not a request", method)
	}
	req.RequestURI = req.URL.RequestURI()
	req.RemoteAddr = "127.0.0.1:0"
	req.Header = header
	w := &recorder{h: http.Header{}}
	r.l.H.ServeHTTP(w, req)
	w.WriteHeader(http.StatusOK)
	return w
}

func (u *user) send(method, path string, body any, header map[string]string) answer {
	var b []byte
	h := http.Header{"Origin": {u.r.l.Origin}, "User-Agent": {"ACUBE HRMS demo data"}}
	if body != nil {
		b, _ = json.Marshal(body)
		h.Set("Content-Type", "application/json")
	}
	if u.token != "" {
		h.Set("Cookie", (&http.Cookie{Name: "__Host-acube_session", Value: u.token}).String())
		if method != http.MethodGet {
			h.Set("X-CSRF-Token", u.csrf)
		}
	}
	for k, v := range header {
		h.Set(k, v)
	}
	w := u.r.serve(method, "/api/v1"+path, b, h)
	return answer{Status: w.code, ETag: w.h.Get("ETag"), Body: w.b.Bytes(), header: w.h}
}

// refused describes a refusal: the operation, the status, the problem code and its fields' codes.
func (u *user) refused(method, path string, a answer) string {
	var p struct {
		Code   string
		Errors []struct{ Pointer, Code string }
	}
	_ = json.Unmarshal(a.Body, &p)
	s := fmt.Sprintf("%s: %s %s answered %d %s", u.c.roleName, method, path, a.Status, p.Code)
	for _, e := range p.Errors {
		s += " " + e.Pointer + "=" + e.Code
	}
	return s
}

// keep is a value chosen once, from what a read showed: a load started again must not choose anew,
// since its own changes have altered what the read shows.
func (r *run) keep(name string, choose func() string) string {
	key := "keep " + name
	if kept, ok := r.answers[key]; ok {
		var v string
		if json.Unmarshal(kept, &v) == nil {
			return v
		}
	}
	v := choose()
	b, _ := json.Marshal(v)
	if err := r.l.Store.DemoDataRemember(r.ctx, r.id, key, b); err != nil {
		stopf("an answer was not kept")
	}
	return v
}

// note keeps that something happened, for a load started again.
func (r *run) note(key string) {
	if err := r.l.Store.DemoDataRemember(r.ctx, r.id, key, json.RawMessage("true")); err != nil {
		stopf("an answer was not kept")
	}
}

func (u *user) try(method, path string, body any, header map[string]string) answer {
	a := u.send(method, path, body, header)
	if a.Status == http.StatusUnauthorized { // the session ended: a role change or its idle time
		// Or another start of the load ended it: signing in again would take that one's authenticator.
		if u.r.l.Store.DemoDataAlive(u.r.ctx, u.r.id) != nil {
			stopf("stopped")
		}
		u.token = ""
		u.signIn()
		a = u.send(method, path, body, header)
	}
	return a
}

// get reads; it is always asked again.
func (u *user) get(path string) obj {
	a := u.try(http.MethodGet, path, nil, nil)
	if a.Status != http.StatusOK {
		stopf("%s", u.refused(http.MethodGet, path, a))
	}
	o := a.obj()
	o["_etag"] = a.ETag
	return o
}

// rows reads a page's records.
func (u *user) rows(path string) []obj { return u.get(path).list("data") }

// do changes something, once: an answer kept from an earlier start of this load is returned
// instead. The same call made again is a call of its own, by its turn.
func (u *user) do(method, path string, body any, header map[string]string) obj {
	b, _ := json.Marshal(body)
	sum := sha256.Sum256([]byte(u.c.key + "\x00" + method + "\x00" + path + "\x00" + string(b)))
	key0 := method + " " + hex.EncodeToString(sum[:16])
	u.r.asked[key0]++
	key := fmt.Sprintf("%s %d", key0, u.r.asked[key0])
	if kept, ok := u.r.answers[key]; ok {
		var a answer
		if json.Unmarshal(kept, &a) == nil {
			return a.obj()
		}
	}
	h := map[string]string{"Idempotency-Key": "demo-" + hex.EncodeToString(sum[:16]) + "-" + fmt.Sprint(u.r.asked[key0])}
	for k, v := range header {
		h[k] = v
	}
	// A change already sent by an earlier start, with neither an answer nor a refusal kept, may have
	// been made. Most are made again safely (Idempotency-Key); one that is refused now, as a file
	// already attached is, was made then. A refusal seen before is a real one and stops the load.
	_, sent := u.r.answers["sent "+key]
	_, refusedBefore := u.r.answers["refused "+key]
	if !sent {
		u.r.note("sent " + key)
	}
	a := u.try(method, path, body, h)
	if sent && !refusedBefore && (a.Status == http.StatusConflict ||
		a.Status == http.StatusPreconditionFailed || a.Status == http.StatusUnprocessableEntity) {
		a = answer{Status: http.StatusOK}
	}
	if a.Status < 200 || a.Status > 299 {
		if !refusedBefore {
			u.r.note("refused " + key)
		}
		stopf("%s", u.refused(method, path, a))
	}
	if !json.Valid(a.Body) {
		a.Body = nil
	}
	kept, _ := json.Marshal(a)
	if err := u.r.l.Store.DemoDataRemember(u.r.ctx, u.r.id, key, kept); err != nil {
		stopf("an answer was not kept")
	}
	return a.obj()
}

func (u *user) post(path string, body any) obj  { return u.do(http.MethodPost, path, body, nil) }
func (u *user) put(path string, body any) obj   { return u.do(http.MethodPut, path, body, nil) }
func (u *user) patch(path string, body any) obj { return u.do(http.MethodPatch, path, body, nil) }

// change sends a change to a record that must be read first: read gives its version (If-Match).
func (u *user) change(method, path, read string, body any) obj {
	return u.do(method, path, body, map[string]string{"If-Match": u.version(read)})
}

// changeRow is change for a record whose version is in its list.
func (u *user) changeRow(method, path, list, id string, body any) obj {
	v := find(u.rows(list), "id", id).str("version")
	if v == "" {
		stopf("%s: %s has no such record", u.c.roleName, list)
	}
	return u.do(method, path, body, map[string]string{"If-Match": v})
}

// first makes a record the caller knows is not there yet.
func (u *user) first(method, path string, body any) obj {
	return u.do(method, path, body, map[string]string{"If-Match": `"0"`})
}

func (u *user) version(read string) string {
	o := u.get(read)
	v := o.str("_etag")
	if v == "" {
		stopf("%s: GET %s has no version", u.c.roleName, read)
	}
	return v
}

// signIn signs in with the demo password and, for a role that requires it, sets up an authenticator
// for the time of the load; app.demo_data_finish removes it, and the user sets up their own.
func (u *user) signIn() {
	u.token, u.csrf = "", ""
	a := u.send(http.MethodPost, "/auth/sign-in", obj{"identifier": u.c.email(u.r.slug), "password": u.r.password}, nil)
	if a.Status != http.StatusOK {
		stopf("%s", u.refused(http.MethodPost, "/auth/sign-in", a))
	}
	if a.obj().str("outcome") == "two_step_required" {
		if u.r.secrets == nil || u.r.secrets[u.c.key] == nil {
			stopf("%s: sign-in asks for an authenticator the load does not have", u.c.roleName)
		}
		u.verify(a)
		return
	}
	u.session(a)
	if u.c.twoStep {
		u.enrol()
	}
}

func (u *user) session(a answer) {
	for _, line := range a.header.Values("Set-Cookie") {
		if c, err := http.ParseSetCookie(line); err == nil && c.Name == "__Host-acube_session" && c.Value != "" {
			u.token = c.Value
		}
	}
	if u.token == "" {
		stopf("%s: no session", u.c.roleName)
	}
	u.csrf = u.get("/auth/session").str("csrfToken")
}

func (u *user) enrol() {
	a := u.send(http.MethodPost, "/me/two-step/totp", obj{"currentPassword": u.r.password}, nil)
	secret, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(a.obj().str("secret"))
	if a.Status != http.StatusOK || err != nil {
		stopf("%s", u.refused(http.MethodPost, "/me/two-step/totp", a))
	}
	step := time.Now().Unix() / totp.Period
	a = u.send(http.MethodPost, "/me/two-step/totp/confirm", obj{"otp": totp.Code(secret, step)}, nil)
	if a.Status != http.StatusOK {
		stopf("%s", u.refused(http.MethodPost, "/me/two-step/totp/confirm", a))
	}
	if u.r.secrets == nil {
		u.r.secrets = map[string]*authenticator{}
	}
	u.r.secrets[u.c.key] = &authenticator{secret: secret, used: step}
	u.session(a)
}

// authenticator is a demo user's, for the load only; a code's 30 seconds are accepted once.
type authenticator struct {
	secret []byte
	used   int64
}

func (u *user) verify(signIn answer) {
	au := u.r.secrets[u.c.key]
	for time.Now().Unix()/totp.Period <= au.used {
		select {
		case <-u.r.ctx.Done():
			stopf("stopped")
		case <-time.After(time.Second):
		}
	}
	au.used = time.Now().Unix() / totp.Period
	var cookies []string
	for _, line := range signIn.header.Values("Set-Cookie") {
		if c, err := http.ParseSetCookie(line); err == nil && c.Value != "" {
			cookies = append(cookies, c.Name+"="+c.Value)
		}
	}
	a := u.send(http.MethodPost, "/auth/sign-in/two-step", obj{"method": "totp", "otp": totp.Code(au.secret, au.used)}, map[string]string{"Cookie": strings.Join(cookies, "; ")})
	if a.Status != http.StatusOK {
		stopf("%s", u.refused(http.MethodPost, "/auth/sign-in/two-step", a))
	}
	u.session(a)
}

// upload stores a fictional file for a purpose and returns its id once it is ready. The whole upload
// is one kept answer: a pre-signed address does not outlive an interrupted load.
func (u *user) upload(purpose, name, contentType string, body []byte) string {
	key := "upload " + u.c.key + " " + purpose + " " + name
	u.r.asked[key]++
	key = fmt.Sprintf("%s %d", key, u.r.asked[key])
	if kept, ok := u.r.answers[key]; ok {
		var o obj
		if json.Unmarshal(kept, &o) == nil && o.id() != "" {
			return o.id()
		}
	}
	sum := sha256.Sum256(body)
	a := u.try(http.MethodPost, "/files/uploads", obj{"purpose": purpose, "originalName": name, "contentType": contentType,
		"sizeBytes": len(body), "checksumSha256": hex.EncodeToString(sum[:])}, nil)
	if a.Status != http.StatusCreated {
		stopf("%s", u.refused(http.MethodPost, "/files/uploads", a))
	}
	id, up := a.obj().obj("file").id(), a.obj().obj("upload")
	h := http.Header{}
	for k, v := range up.obj("headers") {
		if s, ok := v.(string); ok {
			h.Set(k, s)
		}
	}
	if code := u.r.store(up.str("method"), up.str("url"), h, body); code < 200 || code > 299 {
		stopf("%s: the file storage answered %d", u.c.roleName, code)
	}
	a = u.try(http.MethodPost, "/files/"+id+"/complete", nil, nil)
	if a.Status != http.StatusOK || a.obj().str("status") != "ready" {
		stopf("%s", u.refused(http.MethodPost, "/files/{id}/complete", a))
	}
	kept, _ := json.Marshal(obj{"id": id})
	if err := u.r.l.Store.DemoDataRemember(u.r.ctx, u.r.id, key, kept); err != nil {
		stopf("an answer was not kept")
	}
	return id
}

// store sends a file to its pre-signed address: this server's own storage in development, or the
// bucket.
func (r *run) store(method, address string, h http.Header, body []byte) int {
	if a, err := url.Parse(address); err == nil && strings.EqualFold(a.Scheme+"://"+a.Host, r.l.Origin) {
		return r.serve(method, a.RequestURI(), body, h).code
	}
	ctx, cancel := context.WithTimeout(r.ctx, callTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, address, bytes.NewReader(body))
	if err != nil {
		return 0
	}
	req.Header = h
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1<<16))
	return res.StatusCode
}
