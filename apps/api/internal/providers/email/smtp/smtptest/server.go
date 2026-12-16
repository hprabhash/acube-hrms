// Package smtptest is an in-process SMTP server for tests (IMP-172): a local sink that never
// relays anything. It listens on loopback only, speaks STARTTLS or implicit TLS with a certificate
// it makes for itself at start (trusted through RootCAs, never through InsecureSkipVerify), can
// require AUTH PLAIN, and records each message it accepts. Faults are injected per command, so the
// adapter's error handling can be tested without a network. Test infrastructure only: the API
// binary never imports it.
package smtptest

import (
	"bufio"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"fmt"
	"math/big"
	"net"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Mode is how the sink offers TLS.
type Mode int

const (
	// StartTLS greets in plain text and offers STARTTLS (port 587 style).
	StartTLS Mode = iota
	// Implicit speaks TLS from the first byte (port 465 style).
	Implicit
	// PlainOnly never offers TLS: a downgraded or misconfigured server.
	PlainOnly
)

// Message is one accepted message.
type Message struct {
	From string
	To   []string
	Data string
	// TLS reports whether the message came over TLS.
	TLS bool
	// Auth is the user name it authenticated as, "" without AUTH.
	Auth string
}

// Options configure the sink.
type Options struct {
	Mode Mode
	// Username and Password, when set, make AUTH PLAIN required before MAIL.
	Username, Password string
	// Replies overrides the reply to a command ("MAIL", "RCPT", "DATA" for the reply after the
	// data, "AUTH", "EHLO", "STARTTLS") with a full line such as "550 5.1.1 no such user".
	Replies map[string]string
	// Delay holds every reply this long (a slow server, for timeouts).
	Delay time.Duration
}

// Server is a running sink.
type Server struct {
	ln      net.Listener
	opts    Options
	tlsCfg  *tls.Config
	pool    *x509.CertPool
	mu      sync.Mutex
	msgs    []Message
	cmds    []string
	wg      sync.WaitGroup
	closing chan struct{}
}

// Start listens on 127.0.0.1 on a free port.
func Start(opts Options) (*Server, error) {
	cert, pool, err := selfSigned()
	if err != nil {
		return nil, err
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	s := &Server{ln: ln, opts: opts, pool: pool, closing: make(chan struct{}),
		tlsCfg: &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}}
	s.wg.Add(1)
	go s.accept()
	return s, nil
}

// Host is the sink's host (127.0.0.1) and Port its port.
func (s *Server) Host() string { return "127.0.0.1" }

// Port is the sink's TCP port.
func (s *Server) Port() int { return s.ln.Addr().(*net.TCPAddr).Port }

// Addr is host:port.
func (s *Server) Addr() string { return s.ln.Addr().String() }

// RootCAs trusts the sink's certificate (and nothing else).
func (s *Server) RootCAs() *x509.CertPool { return s.pool }

// Messages returns a copy of the accepted messages.
func (s *Server) Messages() []Message {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]Message(nil), s.msgs...)
}

// Commands returns every command verb received, in order (AUTH arguments are never kept).
func (s *Server) Commands() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]string(nil), s.cmds...)
}

// Close stops the sink and waits for its connections.
func (s *Server) Close() error {
	close(s.closing)
	err := s.ln.Close()
	s.wg.Wait()
	return err
}

func (s *Server) accept() {
	defer s.wg.Done()
	for {
		c, err := s.ln.Accept()
		if err != nil {
			return
		}
		s.wg.Add(1)
		go func() {
			defer s.wg.Done()
			defer c.Close()
			_ = c.SetDeadline(time.Now().Add(30 * time.Second))
			s.serve(c)
		}()
	}
}

type session struct {
	s      *Server
	conn   net.Conn
	r      *bufio.Reader
	tls    bool
	authed string
	from   string
	to     []string
}

// reply writes line, or the override for cmd, after the configured delay, and reports whether it
// was a positive reply (2xx or 3xx).
func (ss *session) reply(cmd, line string) bool {
	if o, ok := ss.s.opts.Replies[cmd]; ok && cmd != "" {
		line = o
	}
	if d := ss.s.opts.Delay; d > 0 {
		select {
		case <-time.After(d):
		case <-ss.s.closing:
			return false
		}
	}
	if _, err := fmt.Fprintf(ss.conn, "%s\r\n", line); err != nil {
		return false
	}
	return line != "" && (line[0] == '2' || line[0] == '3')
}

func (s *Server) serve(c net.Conn) {
	ss := &session{s: s, conn: c}
	if s.opts.Mode == Implicit {
		tc := tls.Server(c, s.tlsCfg)
		if err := tc.Handshake(); err != nil {
			return
		}
		ss.conn, ss.tls = tc, true
	}
	ss.r = bufio.NewReader(ss.conn)
	fmt.Fprintf(ss.conn, "220 sink.test ESMTP ready\r\n")
	for {
		line, err := ss.r.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimRight(line, "\r\n")
		verb, arg, _ := strings.Cut(line, " ")
		verb = strings.ToUpper(verb)
		s.mu.Lock()
		s.cmds = append(s.cmds, verb)
		s.mu.Unlock()
		switch verb {
		case "EHLO", "HELO":
			if o, ok := s.opts.Replies["EHLO"]; ok {
				ss.reply("", o)
				continue
			}
			ext := []string{"250-sink.test", "250-8BITMIME"}
			if s.opts.Mode == StartTLS && !ss.tls {
				ext = append(ext, "250-STARTTLS")
			}
			if s.opts.Username != "" {
				ext = append(ext, "250-AUTH PLAIN")
			}
			ext = append(ext, "250 SIZE 10240000")
			fmt.Fprintf(ss.conn, "%s\r\n", strings.Join(ext, "\r\n"))
		case "STARTTLS":
			if s.opts.Mode != StartTLS || ss.tls {
				ss.reply("", "502 5.5.1 not offered")
				continue
			}
			if !ss.reply("STARTTLS", "220 2.0.0 go ahead") {
				continue
			}
			tc := tls.Server(ss.conn, s.tlsCfg)
			if err := tc.Handshake(); err != nil {
				return
			}
			ss.conn, ss.tls, ss.r = tc, true, bufio.NewReader(tc)
		case "AUTH":
			mech, resp, _ := strings.Cut(arg, " ")
			if !strings.EqualFold(mech, "PLAIN") || s.opts.Username == "" {
				ss.reply("", "504 5.5.4 mechanism not supported")
				continue
			}
			raw, err := base64.StdEncoding.DecodeString(resp)
			parts := strings.Split(string(raw), "\x00")
			if err != nil || len(parts) != 3 || parts[1] != s.opts.Username || parts[2] != s.opts.Password {
				ss.reply("AUTH", "535 5.7.8 authentication failed")
				continue
			}
			if ss.reply("AUTH", "235 2.7.0 authenticated") {
				ss.authed = parts[1]
			}
		case "MAIL":
			if s.opts.Username != "" && ss.authed == "" {
				ss.reply("", "530 5.7.0 authentication required")
				continue
			}
			if ss.reply("MAIL", "250 2.1.0 ok") {
				ss.from, ss.to = addrOf(arg), nil
			}
		case "RCPT":
			if ss.from == "" {
				ss.reply("", "503 5.5.1 MAIL first")
				continue
			}
			if ss.reply("RCPT", "250 2.1.5 ok") {
				ss.to = append(ss.to, addrOf(arg))
			}
		case "DATA":
			if len(ss.to) == 0 {
				ss.reply("", "503 5.5.1 RCPT first")
				continue
			}
			fmt.Fprintf(ss.conn, "354 end with <CRLF>.<CRLF>\r\n")
			var b strings.Builder
			for {
				l, err := ss.r.ReadString('\n')
				if err != nil {
					return
				}
				if l == ".\r\n" {
					break
				}
				l = strings.TrimPrefix(l, ".")
				b.WriteString(l)
			}
			if ss.reply("DATA", "250 2.0.0 queued as sink-"+strconv.Itoa(len(s.Messages())+1)) {
				s.mu.Lock()
				s.msgs = append(s.msgs, Message{From: ss.from, To: ss.to, Data: b.String(), TLS: ss.tls, Auth: ss.authed})
				s.mu.Unlock()
			}
			ss.from, ss.to = "", nil
		case "RSET":
			ss.from, ss.to = "", nil
			ss.reply("", "250 2.0.0 ok")
		case "NOOP":
			ss.reply("", "250 2.0.0 ok")
		case "QUIT":
			ss.reply("", "221 2.0.0 bye")
			return
		default:
			ss.reply("", "500 5.5.2 unknown command")
		}
	}
}

// addrOf reads the address of "FROM:<a@b> BODY=8BITMIME" or "TO:<a@b>".
func addrOf(arg string) string {
	i, j := strings.Index(arg, "<"), strings.Index(arg, ">")
	if i < 0 || j < i {
		return ""
	}
	return arg[i+1 : j]
}

// selfSigned makes a one-day certificate for 127.0.0.1 and localhost.
func selfSigned() (tls.Certificate, *x509.CertPool, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return tls.Certificate{}, nil, err
	}
	serial, err := rand.Int(rand.Reader, big.NewInt(1<<62))
	if err != nil {
		return tls.Certificate{}, nil, err
	}
	tmpl := &x509.Certificate{
		SerialNumber:          serial,
		Subject:               pkix.Name{CommonName: "smtptest sink"},
		NotBefore:             time.Now().Add(-time.Hour),
		NotAfter:              time.Now().Add(24 * time.Hour),
		KeyUsage:              x509.KeyUsageDigitalSignature | x509.KeyUsageCertSign,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		IsCA:                  true,
		IPAddresses:           []net.IP{net.ParseIP("127.0.0.1")},
		DNSNames:              []string{"localhost"},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		return tls.Certificate{}, nil, err
	}
	leaf, err := x509.ParseCertificate(der)
	if err != nil {
		return tls.Certificate{}, nil, err
	}
	pool := x509.NewCertPool()
	pool.AddCert(leaf)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key, Leaf: leaf}, pool, nil
}
