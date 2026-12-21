package password

import (
	"sync"
	"testing"
)

// KL-45 (Z-56): ADR-007 targets about 100 ms for one verification with the default parameters. Run
// on the hardware in question with
//
//	go test -run - -bench . -benchtime 20x ./internal/identity/password
//
// BenchmarkVerify is one sign-in's verification; BenchmarkVerifyConcurrent8 is eight at once
// (64 MiB each, so 512 MiB of memory while they run).
func BenchmarkVerify(b *testing.B) {
	stored, err := Default.Hash("Correct-Horse-Battery-9")
	if err != nil {
		b.Fatal(err)
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if ok, _, err := Verify(stored, "Correct-Horse-Battery-9", Default); err != nil || !ok {
			b.Fatal("verification failed")
		}
	}
}

func BenchmarkVerifyConcurrent8(b *testing.B) {
	stored, err := Default.Hash("Correct-Horse-Battery-9")
	if err != nil {
		b.Fatal(err)
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		var wg sync.WaitGroup
		for range 8 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if ok, _, err := Verify(stored, "Correct-Horse-Battery-9", Default); err != nil || !ok {
					b.Error("verification failed")
				}
			}()
		}
		wg.Wait()
	}
}
