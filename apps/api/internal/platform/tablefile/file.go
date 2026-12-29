package tablefile

import (
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/csvfile"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/xlsxfile"
)

// File renders the table in format ("csv" when empty or unknown): the file's name (name's ".csv"
// swapped for the format's extension), its content type and its bytes. title heads the sheet and
// the PDF, and period the PDF's second line.
func File(format, name, title, period string, header []string, rows [][]string, now time.Time) (string, string, []byte) {
	base := strings.TrimSuffix(name, ".csv")
	switch format {
	case "xlsx":
		return base + ".xlsx", xlsxfile.ContentType, xlsxfile.Bytes(title, header, rows)
	case "pdf":
		return base + ".pdf", "application/pdf", PDF(title, period, header, rows, now)
	}
	return name, "text/csv", csvfile.Bytes(header, rows)
}
