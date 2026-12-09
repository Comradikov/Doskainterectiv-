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

func TestAvailableFileName(t *testing.T) {
	longName := strings.Repeat("ю", 236) + ".pdf"
	for _, tc := range []struct {
		name  string
		taken []string
		copy  bool
		want  string
	}{
		{"План.pdf", nil, true, "План.pdf"},
		{"План.pdf", []string{"план.PDF", "план (копия).pdf"}, true, "План (копия 2).pdf"},
		{".env", []string{".env"}, true, ".env (копия)"},
		{"Урок.tar.gz", []string{"Урок.tar.gz"}, false, "Урок.tar (2).gz"},
		{longName, []string{longName}, true, strings.Repeat("ю", 228) + " (копия).pdf"},
	} {
		used := map[string]bool{}
		for _, name := range tc.taken {
			used[strings.ToLower(name)] = true
		}
		got := availableFileName(tc.name, used, tc.copy)
		if got != tc.want || !libraryName(got, 240) {
			t.Errorf("%q: got %q, want %q", tc.name, got, tc.want)
		}
	}
}

func TestFileCommandValidation(t *testing.T) {
	const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
	for _, c := range []fileCommand{
		{Operation: "copy", RequestID: id},
		{Operation: "move", IDs: []string{id, id}, RequestID: id},
		{Operation: "trash", IDs: []string{id}, Folder: id, RequestID: id},
		{Operation: "copy", IDs: []string{id}, Folder: "bad", RequestID: id},
		{Operation: "purge", IDs: []string{id}, RequestID: id},
		{Operation: "restore", IDs: []string{id}},
		{Operation: "copy", IDs: make([]string, 101), RequestID: id},
	} {
		if c.validate() == nil {
			t.Errorf("accepted invalid command %+v", c)
		}
	}
	for _, operation := range []string{"copy", "move", "trash", "restore"} {
		c := fileCommand{Operation: operation, IDs: []string{id}, RequestID: id}
		if err := c.validate(); err != nil {
			t.Error(err)
		}
	}
}
