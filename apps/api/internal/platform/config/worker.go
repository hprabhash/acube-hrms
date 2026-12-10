package config

import (
	"fmt"
	"strings"
)

// WorkerConfig is the background worker's configuration (P09 D-6). The worker connects as
// acube_worker only and needs none of the API's URLs or keys.
type WorkerConfig struct {
	Env         Environment
	DBWorkerURL Secret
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
	if len(problems) > 0 {
		return WorkerConfig{}, fmt.Errorf("%w:\n  %s", ErrInvalid, strings.Join(problems, "\n  "))
	}
	return c, nil
}
