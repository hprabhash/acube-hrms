package identityfake_test

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/identityfake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/identitytest"
)

func TestFakePassesTheContract(t *testing.T) {
	identitytest.Run(t, func(t *testing.T, allowed []string) (identity.Provider, identitytest.Driver) {
		p, err := identityfake.New("https://idp.test", "acube-test-client", allowed)
		if err != nil {
			t.Fatal(err)
		}
		return p, p
	})
}
