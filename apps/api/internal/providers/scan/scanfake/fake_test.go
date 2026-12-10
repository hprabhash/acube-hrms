package scanfake_test

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan/scanfake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan/scantest"
)

func TestFakePassesTheContract(t *testing.T) {
	scantest.Run(t, func(t *testing.T) scan.Scanner { return scanfake.New() })
}
