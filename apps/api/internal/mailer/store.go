package mailer

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"

	"github.com/ProtonMail/go-crypto/openpgp"
	"github.com/ProtonMail/go-crypto/openpgp/armor"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// Querier is the one method the store needs: an acube_mailer pool satisfies it. The store
// holds no pool type of its own (archtest: only the data-access layers hold pgx pools).
type Querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// PGStore is the outbox over an acube_mailer connection pool.
type PGStore struct{ pool Querier }

// NewPGStore returns the outbox store.
func NewPGStore(pool Querier) *PGStore { return &PGStore{pool: pool} }

var (
	_ Store  = (*PGStore)(nil)
	_ Failer = (*PGStore)(nil)
)

// Claim calls app.mailer_claim_next, then reads the company's sender settings under the new lease
// (app.mailer_sender_of, IMP-172).
func (s *PGStore) Claim(ctx context.Context) (*Claim, error) {
	var c Claim
	var id, lease pgtype.UUID
	var attempt int16
	err := s.pool.QueryRow(ctx, `SELECT id, lease_id, kind, recipient_email, payload_ciphertext, attempt FROM app.mailer_claim_next()`).
		Scan(&id, &lease, &c.Kind, &c.Recipient, &c.Payload, &attempt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("mailer: claim failed: %w", err)
	}
	c.ID, c.Lease, c.Attempt = id.String(), lease.String(), int(attempt)
	var snd Sender
	err = s.pool.QueryRow(ctx, `SELECT sending_enabled, from_name, coalesce(from_address, ''), coalesce(reply_to, '')
		FROM app.mailer_sender_of($1::uuid, $2::uuid)`, c.ID, c.Lease).Scan(&snd.SendingEnabled, &snd.FromName, &snd.FromAddress, &snd.ReplyTo)
	switch {
	case err == nil:
		c.Sender = &snd
	case errors.Is(err, pgx.ErrNoRows):
		// The lease ended already; the send's mark will report it.
	default:
		return nil, fmt.Errorf("mailer: sender settings unavailable: %w", err)
	}
	return &c, nil
}

// MarkSent calls app.mailer_mark_sent.
func (s *PGStore) MarkSent(ctx context.Context, id, lease string) (bool, error) {
	var ok bool
	if err := s.pool.QueryRow(ctx, `SELECT app.mailer_mark_sent($1::uuid, $2::uuid)`, id, lease).Scan(&ok); err != nil {
		return false, fmt.Errorf("mailer: mark sent failed: %w", err)
	}
	return ok, nil
}

// MarkFailed calls app.mailer_mark_failed (IMP-173).
func (s *PGStore) MarkFailed(ctx context.Context, id, lease, reason string, permanent bool) (bool, error) {
	var ok bool
	if err := s.pool.QueryRow(ctx, `SELECT app.mailer_mark_failed($1::uuid, $2::uuid, $3, $4)`, id, lease, reason, permanent).Scan(&ok); err != nil {
		return false, fmt.Errorf("mailer: mark failed failed: %w", err)
	}
	return ok, nil
}

// PGPDecrypter opens payloads written by ext.pgp_pub_encrypt with the mailer's private key
// (the key lives only in the mailer's secrets, v16 11.6).
type PGPDecrypter struct{ keys openpgp.EntityList }

// NewPGPDecrypter reads an armored private key. A passphrase-protected key is refused: the
// secret store protects it, and an unlocked key in memory is what decryption needs anyway.
func NewPGPDecrypter(armoredPrivateKey []byte) (*PGPDecrypter, error) {
	keys, err := openpgp.ReadArmoredKeyRing(bytes.NewReader(armoredPrivateKey))
	if err != nil || len(keys) == 0 || keys[0].PrivateKey == nil {
		return nil, errors.New("mailer: not an armored private key")
	}
	if keys[0].PrivateKey.Encrypted {
		return nil, errors.New("mailer: the private key must not be passphrase-protected")
	}
	return &PGPDecrypter{keys: keys}, nil
}

// Decrypt implements Decrypter. pgcrypto writes binary messages; armored input is accepted too.
func (d *PGPDecrypter) Decrypt(ciphertext []byte) ([]byte, error) {
	var r io.Reader = bytes.NewReader(ciphertext)
	if bytes.HasPrefix(ciphertext, []byte("-----BEGIN PGP MESSAGE")) {
		block, err := armor.Decode(r)
		if err != nil {
			return nil, errors.New("mailer: unreadable message")
		}
		r = block.Body
	}
	md, err := openpgp.ReadMessage(r, d.keys, nil, nil)
	if err != nil {
		return nil, errors.New("mailer: the message cannot be opened with this key")
	}
	plain, err := io.ReadAll(md.UnverifiedBody)
	if err != nil || md.SignatureError != nil {
		return nil, errors.New("mailer: the message failed its integrity check")
	}
	return plain, nil
}
