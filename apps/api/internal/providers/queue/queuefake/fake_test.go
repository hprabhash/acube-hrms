package queuefake_test

import (
	"context"
	"errors"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue/queuefake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue/queuetest"
)

type txs struct{ q *queuefake.Queue }

func (x txs) Begin(*testing.T) *queuefake.Tx { return x.q.Begin() }
func (x txs) Commit(t *testing.T, tx *queuefake.Tx) {
	if err := x.q.Commit(tx); err != nil {
		t.Fatal(err)
	}
}
func (x txs) Rollback(t *testing.T, tx *queuefake.Tx) { x.q.Rollback(tx) }

func TestFakePassesTheContract(t *testing.T) {
	queuetest.Run(t, func(t *testing.T) (queue.JobQueue[*queuefake.Tx], queuetest.Runner, queuetest.Transactions[*queuefake.Tx]) {
		f := queuefake.New()
		return f, f, txs{f}
	})
}

func TestFinishedTransactionsRefuseJobs(t *testing.T) {
	f := queuefake.New()
	j := queue.Job{Kind: "x.y", Platform: true, Args: []byte(`{}`), MaxAttempts: 1}
	tx := f.Begin()
	if err := f.Commit(tx); err != nil {
		t.Fatal(err)
	}
	if _, err := f.EnqueueTx(context.Background(), tx, j); !errors.Is(err, queue.ErrTxDone) {
		t.Fatalf("EnqueueTx after commit = %v", err)
	}
	if err := f.Commit(tx); !errors.Is(err, queue.ErrTxDone) {
		t.Fatalf("second commit = %v", err)
	}
}
