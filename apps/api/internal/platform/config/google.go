package config

import (
	"net"
	"net/url"
)

// loadGoogle reads the operator's Google client: all three values or none (IMP-148). The redirect
// must be this server's callback on the public origin.
func loadGoogle(str func(string) string, origin string, prod bool, bad func(name, why string)) *Google {
	id, secret, redirect := str("ACUBE_OIDC_GOOGLE_CLIENT_ID"), str("ACUBE_OIDC_GOOGLE_CLIENT_SECRET"), str("ACUBE_OIDC_GOOGLE_REDIRECT_URL")
	override := str("ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE")
	if id == "" && secret == "" && redirect == "" {
		if override != "" {
			bad("ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE", "set only with the Google client")
		}
		return nil
	}
	if id == "" || secret == "" || redirect == "" {
		bad("ACUBE_OIDC_GOOGLE_CLIENT_ID", "ACUBE_OIDC_GOOGLE_CLIENT_ID, ACUBE_OIDC_GOOGLE_CLIENT_SECRET and ACUBE_OIDC_GOOGLE_REDIRECT_URL go together")
		return nil
	}
	if origin != "" && redirect != origin+GoogleCallbackPath {
		bad("ACUBE_OIDC_GOOGLE_REDIRECT_URL", "must be the public origin followed by "+GoogleCallbackPath)
	}
	if override != "" {
		u, err := url.Parse(override)
		switch {
		case prod:
			bad("ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE", "a test issuer is refused in production")
		case err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "":
			bad("ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE", "must be an issuer URL")
		case u.Scheme == "http" && !loopback(u.Hostname()):
			bad("ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE", "plain http only on loopback")
		}
	}
	return &Google{ClientID: id, ClientSecret: Secret{v: secret}, RedirectURL: redirect, IssuerOverride: override}
}

func loopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
