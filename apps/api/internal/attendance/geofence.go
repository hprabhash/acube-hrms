package attendance

// Z-33a (owner decision D-22, 2026-12-20): an optional geofence per branch, off by default. HR sets
// the office position and a radius (200 m by default). Where it is on, check-in and check-out read
// the position once and keep only inside or outside and the distance in metres; no position counts
// as outside, and a punch is never blocked. The geofence is part of the attendance policy area, so
// an org admin's lock refuses changes (409 setting_locked) and each change is a new version.

import (
	"context"
	"errors"
	"math"
	"strconv"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

const defaultRadiusMetres = 200

// distanceMetres is the great-circle distance between two positions, rounded to the metre.
func distanceMetres(lat1, lon1, lat2, lon2 float64) int {
	const r = 6371008.8 // the mean Earth radius in metres
	rad := math.Pi / 180
	dLat, dLon := (lat2-lat1)*rad, (lon2-lon1)*rad
	a := math.Sin(dLat/2)*math.Sin(dLat/2) + math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Sin(dLon/2)*math.Sin(dLon/2)
	return int(math.Round(2 * r * math.Asin(math.Min(1, math.Sqrt(a)))))
}

func validPosition(lat, lon float64, prefix string) error {
	if math.IsNaN(lat) || lat < -90 || lat > 90 {
		return module.Invalid(prefix+"latitude", "out_of_range", "Give a latitude from -90 to 90.")
	}
	if math.IsNaN(lon) || lon < -180 || lon > 180 {
		return module.Invalid(prefix+"longitude", "out_of_range", "Give a longitude from -180 to 180.")
	}
	return nil
}

// placePunch is where a punch was against the caller's own branch geofence: nothing where it is
// off; inside or outside with the distance; outside with no distance when no position was given.
func placePunch(ctx context.Context, tx db.Tx, pos *api.GeoPosition) (*string, *int, error) {
	if pos != nil {
		if err := validPosition(pos.Latitude, pos.Longitude, "/position/"); err != nil {
			return nil, nil, err
		}
	}
	var lat, lon float64
	var radius int
	err := tx.QueryRow(ctx, `SELECT latitude::float8, longitude::float8, radius_metres FROM app.my_geofence()`).Scan(&lat, &lon, &radius)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	where := "outside"
	if pos == nil {
		return &where, nil, nil
	}
	d := distanceMetres(lat, lon, pos.Latitude, pos.Longitude)
	if d <= radius {
		where = "inside"
	}
	return &where, &d, nil
}

// locationRequested is whether the caller's branch geofence is on today.
func locationRequested(ctx context.Context, tx db.Tx) (bool, error) {
	var on bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM app.my_geofence())`).Scan(&on)
	return on, err
}

const geofenceCols = `b.id, b.name, coalesce(g.enabled, false), g.latitude::float8, g.longitude::float8, coalesce(g.radius_metres, 200)`

func scanGeofence(row pgx.Row) (api.BranchGeofence, error) {
	var g api.BranchGeofence
	err := row.Scan(&g.BranchId, &g.BranchName, &g.Enabled, &g.Latitude, &g.Longitude, &g.RadiusMetres)
	return g, err
}

func (h *Handlers) ListGeofences(ctx context.Context, _ api.ListGeofencesRequestObject) (api.ListGeofencesResponseObject, error) {
	out := api.BranchGeofenceList{Data: []api.BranchGeofence{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+geofenceCols+` FROM branches b
			LEFT JOIN branch_geofences g ON g.tenant_id = b.tenant_id AND g.branch_id = b.id
			WHERE b.status = 'active' ORDER BY lower(b.name), b.id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			g, err := scanGeofence(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, g)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListGeofences200JSONResponse{Body: out}, nil
}

func (h *Handlers) SetGeofence(ctx context.Context, req api.SetGeofenceRequestObject) (api.SetGeofenceResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	in := *req.Body
	var out api.BranchGeofence
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		if in.RadiusMetres < 50 || in.RadiusMetres > 2000 {
			return module.Invalid("/radiusMetres", "out_of_range", "Give a radius of 50 to 2000 metres.")
		}
		if (in.Latitude == nil) != (in.Longitude == nil) || (in.Enabled && in.Latitude == nil) {
			p := "/latitude"
			if in.Latitude != nil {
				p = "/longitude"
			}
			return module.Invalid(p, "required", "Give the office's latitude and longitude to turn the geofence on.")
		}
		if in.Latitude != nil {
			if err := validPosition(*in.Latitude, *in.Longitude, "/"); err != nil {
				return err
			}
		}
		var name string
		err := tx.QueryRow(ctx, `SELECT name FROM branches WHERE id = $1 AND status = 'active'`, req.BranchId).Scan(&name)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		// Turned off without a position, the office position is kept for next time.
		if _, err := tx.Exec(ctx, `INSERT INTO branch_geofences (tenant_id, branch_id, enabled, latitude, longitude, radius_metres)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (tenant_id, branch_id) DO UPDATE SET enabled = EXCLUDED.enabled,
			  latitude = coalesce(EXCLUDED.latitude, branch_geofences.latitude),
			  longitude = coalesce(EXCLUDED.longitude, branch_geofences.longitude),
			  radius_metres = EXCLUDED.radius_metres`,
			b.TenantID, req.BranchId, in.Enabled, in.Latitude, in.Longitude, in.RadiusMetres); err != nil {
			return err
		}
		out, err = scanGeofence(tx.QueryRow(ctx, `SELECT `+geofenceCols+` FROM branches b
			LEFT JOIN branch_geofences g ON g.tenant_id = b.tenant_id AND g.branch_id = b.id WHERE b.id = $1`, req.BranchId))
		if err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "attendance.geofence_set", "branch", req.BranchId.String(),
			map[string]string{"enabled": strconv.FormatBool(out.Enabled), "radiusMetres": strconv.Itoa(out.RadiusMetres)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetGeofence200JSONResponse{Body: out}, nil
}
