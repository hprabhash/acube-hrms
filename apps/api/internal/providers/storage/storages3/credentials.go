package storages3

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"sync"
	"time"
)

// CredentialSource gives the credentials to sign with.
type CredentialSource interface {
	Retrieve(ctx context.Context) (Credentials, error)
}

// Static is a fixed set of credentials (tests, or an operator's explicit keys).
type Static Credentials

// Retrieve returns the credentials.
func (s Static) Retrieve(context.Context) (Credentials, error) { return Credentials(s), nil }

// FromEnvironment picks the source the process runs with: the ECS task role
// (AWS_CONTAINER_CREDENTIALS_RELATIVE_URI, set by ECS on every task), else the standard
// AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and AWS_SESSION_TOKEN.
func FromEnvironment() (CredentialSource, error) {
	if rel := os.Getenv("AWS_CONTAINER_CREDENTIALS_RELATIVE_URI"); rel != "" {
		return &Container{URL: "http://169.254.170.2" + rel, HTTP: &http.Client{Timeout: 5 * time.Second}}, nil
	}
	id, secret := os.Getenv("AWS_ACCESS_KEY_ID"), os.Getenv("AWS_SECRET_ACCESS_KEY")
	if id == "" || secret == "" {
		return nil, errors.New("storages3: no AWS credentials: run with an ECS task role or set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY")
	}
	return Static{AccessKeyID: id, SecretAccessKey: secret, SessionToken: os.Getenv("AWS_SESSION_TOKEN")}, nil
}

// Container reads the task role's temporary credentials from the ECS credentials endpoint and
// keeps them until five minutes before they expire.
type Container struct {
	URL  string
	HTTP *http.Client
	Now  func() time.Time

	mu     sync.Mutex
	cached Credentials
}

// Retrieve returns the cached credentials, refreshing them when they are about to expire.
func (c *Container) Retrieve(ctx context.Context) (Credentials, error) {
	now := time.Now
	if c.Now != nil {
		now = c.Now
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.cached.AccessKeyID != "" && now().Add(5*time.Minute).Before(c.cached.Expires) {
		return c.cached, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.URL, nil)
	if err != nil {
		return Credentials{}, err
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return Credentials{}, fmt.Errorf("storages3: the task role's credentials are unavailable: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return Credentials{}, fmt.Errorf("storages3: the credentials endpoint answered %d", resp.StatusCode)
	}
	var v struct {
		AccessKeyID     string    `json:"AccessKeyId"`
		SecretAccessKey string    `json:"SecretAccessKey"`
		Token           string    `json:"Token"`
		Expiration      time.Time `json:"Expiration"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 16<<10)).Decode(&v); err != nil || v.AccessKeyID == "" || v.SecretAccessKey == "" {
		return Credentials{}, errors.New("storages3: the credentials endpoint gave no credentials")
	}
	c.cached = Credentials{AccessKeyID: v.AccessKeyID, SecretAccessKey: v.SecretAccessKey, SessionToken: v.Token, Expires: v.Expiration}
	return c.cached, nil
}
