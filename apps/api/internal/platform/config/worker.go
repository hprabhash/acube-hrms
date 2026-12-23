package config

import (
	"fmt"
	"path/filepath"
	"strings"
)

// WorkerConfig is the background worker's configuration (P09 D-6). The worker connects as
// acube_worker only and needs none of the API's URLs or keys. The storage settings are optional
// (IMP-185): with them the worker removes the stored objects of deleted files; without them those
// objects wait in file_object_purges.
type WorkerConfig struct {
	Env         Environment
	DBWorkerURL Secret
	// DBAppURL is optional (Z-92a2, D-40, ADR-014): an acube_app connection used only to bind a
	// scheduled report's one-use delivery session, so its file is built under the recipient's own
	// access. Without it each such recipient gets the linked email instead.
	DBAppURL Secret
	// StorageProvider is "" (no object sweeper), "local" or "s3", as the API's.
	StorageProvider        string
	StorageLocalRoot       string
	StorageLocalSigningKey SecretBytes
	S3
}

// LoadWorker reads and validates the worker's configuration; it reports every problem at once.
func LoadWorker(get Lookup) (WorkerConfig, error) {
	var c WorkerConfig
	var problems []string
	bad := func(name, why string) { problems = append(problems, name+": "+why) }
	str := func(name string) string { v, _ := get(name); return strings.TrimSpace(v) }
	switch e := Environment(str("ACUBE_ENV")); e {
	case Development, Test, Production:
		c.Env = e
	case "":
		bad("ACUBE_ENV", "required")
	default:
		bad("ACUBE_ENV", "must be development, test or production")
	}
	v := str("ACUBE_DB_WORKER_URL")
	if v == "" {
		bad("ACUBE_DB_WORKER_URL", "required")
	}
	c.DBWorkerURL = checkDBURL(v, "ACUBE_DB_WORKER_URL", "acube_worker", c.Env == Production, bad)
	c.DBAppURL = checkDBURL(str("ACUBE_DB_APP_URL"), "ACUBE_DB_APP_URL", "acube_app", c.Env == Production, bad)
	switch p := str("ACUBE_STORAGE_PROVIDER"); {
	case p == "":
	case !storageProviders[p]:
		bad("ACUBE_STORAGE_PROVIDER", "unknown provider")
	case c.Env == Production && devOnly[p]:
		bad("ACUBE_STORAGE_PROVIDER", "production must not use the development-only "+p+" adapter")
	default:
		c.StorageProvider = p
	}
	if c.StorageProvider == "local" {
		c.StorageLocalRoot = str("ACUBE_STORAGE_LOCAL_ROOT")
		switch {
		case c.StorageLocalRoot == "":
			bad("ACUBE_STORAGE_LOCAL_ROOT", "required")
		case !filepath.IsAbs(c.StorageLocalRoot) && !strings.HasPrefix(c.StorageLocalRoot, "/"):
			bad("ACUBE_STORAGE_LOCAL_ROOT", "must be an absolute path")
		}
		c.StorageLocalSigningKey = hexKey(str("ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX"), "ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX", bad)
	}
	c.S3 = loadS3(str, c.StorageProvider, c.Env == Production, bad)
	if len(problems) > 0 {
		return WorkerConfig{}, fmt.Errorf("%w:\n  %s", ErrInvalid, strings.Join(problems, "\n  "))
	}
	return c, nil
}
