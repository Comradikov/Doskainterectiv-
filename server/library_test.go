package main

import (
	"strings"
	"testing"
)

func TestLibraryName(t *testing.T) {
	for _, name := range []string{"Линейные уравнения.pdf", "2026.12 — конспект.md", strings.Repeat("я", 240)} {
		if !libraryName(name, 240) {
			t.Errorf("rejected %q", name)
		}
	}
	for _, name := range []string{" ", "a/b", "a\\b", "a\nb", strings.Repeat("я", 241)} {
		if libraryName(name, 240) {
			t.Errorf("accepted %q", name)
		}
	}
}

func TestPreviewType(t *testing.T) {
	for _, tc := range []struct{ name, sample, want string }{
		{"лекция.pdf", "%PDF-1.7\n", "application/pdf"},
		{"конспект.md", "решение", "text/plain"},
		{"изображение.png", "<html>", ""},
		{"страница.html", "<html>", ""},
		{"произвольный.bin", "bits", ""},
	} {
		if got := materialType(tc.name, []byte(tc.sample)); got != tc.want {
			t.Errorf("%s: got %q, want %q", tc.name, got, tc.want)
		}
	}
}
