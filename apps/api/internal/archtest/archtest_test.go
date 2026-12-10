// Package archtest holds architecture rules that the compiler cannot express
// (MODULE_BOUNDARIES.md: "an architecture test fails the build on a forbidden
// import"). It reads the source tree; it has no production code.
package archtest

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

// moduleRoot is apps/api, two levels up from this package.
const moduleRoot = "../.."

type goFile struct {
	path string // slash-separated, relative to apps/api
	ast  *ast.File
}

func parseTree(t *testing.T) []goFile {
	t.Helper()
	var files []goFile
	fset := token.NewFileSet()
	err := filepath.WalkDir(moduleRoot, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && (d.Name() == "testdata" || strings.HasPrefix(d.Name(), ".")) && p != moduleRoot {
			return filepath.SkipDir
		}
		if d.IsDir() || !strings.HasSuffix(p, ".go") {
			return nil
		}
		f, err := parser.ParseFile(fset, p, nil, parser.ParseComments)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(moduleRoot, p)
		files = append(files, goFile{path: filepath.ToSlash(rel), ast: f})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(files) == 0 {
		t.Fatal("no Go files found: the walk is broken, so every rule would pass vacuously")
	}
	return files
}

func allowed(path string, prefixes ...string) bool {
	for _, p := range prefixes {
		if strings.HasPrefix(path, p) {
			return true
		}
	}
	return false
}

// Only the data-access layer, the test harness and the binaries' wiring may hold
// a pgx pool or connection. Everything else reaches tenant data through db.Tenant
// (design section 7; ROADMAP §4 item 1). The queue adapter (internal/platform/jobs) is
// the one other data-access layer: River's driver takes a *pgxpool.Pool, and the adapter
// touches only schema river and the purge functions, never tenant tables (IMP-046).
func TestOnlyTheDataAccessLayerUsesPgxDirectly(t *testing.T) {
	restricted := map[string]bool{
		"github.com/jackc/pgx/v5/pgxpool": true,
		"github.com/jackc/pgx/v5/stdlib":  true,
	}
	for _, f := range parseTree(t) {
		if allowed(f.path, "internal/platform/db/", "internal/platform/jobs/", "internal/testdb/", "cmd/") {
			continue
		}
		for _, imp := range f.ast.Imports {
			p, _ := strconv.Unquote(imp.Path.Value)
			if restricted[p] {
				t.Errorf("%s imports %s; only internal/platform/db, internal/platform/jobs, internal/testdb and cmd/ may", f.path, p)
			}
		}
	}
}

// Binding a session is the data-access layer's job alone. A second call site
// could bind differently, or bind after another statement.
func TestOnlyTheDataAccessLayerBindsSessions(t *testing.T) {
	for _, f := range parseTree(t) {
		if allowed(f.path, "internal/platform/db/") || strings.HasSuffix(f.path, "_test.go") {
			continue
		}
		ast.Inspect(f.ast, func(n ast.Node) bool {
			if lit, ok := n.(*ast.BasicLit); ok && lit.Kind == token.STRING && strings.Contains(lit.Value, "bind_session") {
				t.Errorf("%s mentions bind_session; only internal/platform/db may bind a session", f.path)
			}
			return true
		})
	}
}

// The walk itself must see this package, or the rules above prove nothing.
// Only the identity package signs assertions (TENANT_CONTEXT_DESIGN §9.1;
// ROADMAP §4 item 2). The compiler stops other packages from making a principal
// or calling sign, because both are unexported. These rules stop the boundary
// from being reopened.
// macPrefix is split so that this file does not match its own rule.
const macPrefix = "acube-assertion" + "|"

func TestOnlyTheIdentityPackageSignsAssertions(t *testing.T) {
	files := parseTree(t)
	sawIdentity := false
	for _, f := range files {
		test := strings.HasSuffix(f.path, "_test.go")
		inIdentity := allowed(f.path, "internal/identity/")
		sawIdentity = sawIdentity || (inIdentity && !test)
		// 1. Identity exports nothing that signs or carries a principal.
		if inIdentity && !test {
			for _, d := range f.ast.Decls {
				var names []string
				switch d := d.(type) {
				case *ast.FuncDecl:
					names = append(names, d.Name.Name)
				case *ast.GenDecl:
					for _, sp := range d.Specs {
						switch sp := sp.(type) {
						case *ast.TypeSpec:
							names = append(names, sp.Name.Name)
						case *ast.ValueSpec:
							for _, n := range sp.Names {
								names = append(names, n.Name)
							}
						}
					}
				}
				for _, n := range names {
					l := strings.ToLower(n)
					if ast.IsExported(n) && (strings.HasPrefix(l, "sign") && !strings.HasPrefix(l, "signin") || strings.Contains(l, "principal") || strings.Contains(l, "mac")) {
						t.Errorf("%s exports %s; signing and principals stay unexported (§9.1)", f.path, n)
					}
				}
			}
		}
		if inIdentity {
			continue
		}
		ast.Inspect(f.ast, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.BasicLit:
				// 2. The MAC message is built only in identity (and SQL).
				if n.Kind == token.STRING && strings.Contains(n.Value, macPrefix) {
					t.Errorf("%s builds an assertion MAC; only internal/identity signs", f.path)
				}
			case *ast.SelectorExpr:
				// 3. Only config (which loads it) and cmd (which hands it to identity) touch the key.
				if n.Sel.Name == "AssertionKey" && !allowed(f.path, "internal/platform/config/", "cmd/") {
					t.Errorf("%s reads the assertion key; only cmd may pass it to identity.New", f.path)
				}
			}
			return true
		})
	}
	if !sawIdentity {
		t.Fatal("internal/identity was not seen: the rule would pass vacuously")
	}
}

func TestTheWalkSeesTheTree(t *testing.T) {
	want := map[string]bool{"internal/platform/db/tenant.go": false, "internal/archtest/archtest_test.go": false}
	for _, f := range parseTree(t) {
		if _, ok := want[f.path]; ok {
			want[f.path] = true
		}
	}
	for p, seen := range want {
		if !seen {
			t.Errorf("the walk did not see %s", p)
		}
	}
	if _, err := os.Stat(filepath.Join(moduleRoot, "go.mod")); err != nil {
		t.Errorf("moduleRoot is not apps/api: %v", err)
	}
}
