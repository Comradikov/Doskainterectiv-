package main

import (
	"net/http/httptest"
	"strings"
	"testing"

	"golang.org/x/crypto/bcrypt"
)

func TestTeacherPasswordInput(t *testing.T) {
	const valid = "local-test-pass"
	hash, err := teacherHashFromInput(strings.NewReader(valid + "\r\n"))
	if err != nil || bcrypt.CompareHashAndPassword([]byte(hash), []byte(valid)) != nil {
		t.Fatal("teacher password did not round-trip")
	}
	for _, invalid := range []string{"", "short", "line\nbreak", strings.Repeat("ю", 37)} {
		if _, err := teacherHashFromInput(strings.NewReader(invalid)); err == nil {
			t.Fatal("invalid password accepted")
		}
	}
}

func TestClientIPUsesOnlyConfiguredProxy(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "192.0.2.10:4321"
	r.Header.Set("X-Real-IP", "203.0.113.12")
	for _, tc := range []struct{ proxy, want string }{
		{"", "192.0.2.10"}, {"192.0.2.20", "192.0.2.10"}, {"192.0.2.10", "203.0.113.12"},
	} {
		a := App{trustedProxy: tc.proxy}
		if got := a.clientIP(r); got != tc.want {
			t.Fatalf("proxy %q: got %s, want %s", tc.proxy, got, tc.want)
		}
	}
}
