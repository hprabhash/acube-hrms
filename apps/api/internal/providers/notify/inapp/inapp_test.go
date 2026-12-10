package inapp_test

import (
	"context"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/notify"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/notify/inapp"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/notify/notifytest"
)

func TestARetryDoesNotDeliverTwice(t *testing.T) {
	m := inapp.NewMemory()
	n := notify.Notification{ID: "0193a1b2-0000-7000-8000-0000000000a1", TenantID: "0193a1b2-0000-7000-8000-000000000001",
		UserID: "0193a1b2-0000-7000-8000-0000000000b1", Template: "leave_request_submitted", Locale: "en"}
	for i := 0; i < 3; i++ {
		if _, err := m.Deliver(context.Background(), n); err != nil {
			t.Fatal(err)
		}
	}
	if m.Delivered() != 1 {
		t.Fatalf("%d deliveries, want 1", m.Delivered())
	}
}

func TestInAppFakePassesTheContract(t *testing.T) {
	notifytest.Run(t, func(t *testing.T) notify.Channel { return inapp.NewMemory() })
}
