package testdb

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// KL-30 (Z-56): the Go integration harness signs in as the local superuser and runs each pool as a
// runtime role through `options=-c role=…`, so a statement that resets or switches the role would run
// as the superuser and hide a permission fault. No Go source in the API may issue one; the SQL suite,
// which switches roles on purpose, is outside this module.
func TestNoGoCodeSwitchesTheDatabaseRole(t *testing.T) {
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	switchRole := regexp.MustCompile(`(?i)\b(RESET\s+ROLE|SET\s+(LOCAL\s+|SESSION\s+)?ROLE|SET\s+SESSION\s+AUTHORIZATION|RESET\s+SESSION\s+AUTHORIZATION|RESET\s+ALL)\b`)
	self, _ := filepath.Abs("roleswitch_test.go")
	var found []string
	err = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && (d.Name() == "node_modules" || strings.HasPrefix(d.Name(), ".")) {
			return filepath.SkipDir
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") || path == self {
			return nil
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for i, line := range strings.Split(string(b), "\n") {
			if strings.HasPrefix(strings.TrimSpace(line), "//") {
				continue
			}
			if switchRole.MatchString(line) {
				rel, _ := filepath.Rel(root, path)
				found = append(found, rel+":"+strconv.Itoa(i+1)+": "+strings.TrimSpace(line))
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(found) > 0 {
		t.Fatalf("Go code switches the database role (KL-30):\n%s", strings.Join(found, "\n"))
	}
}
