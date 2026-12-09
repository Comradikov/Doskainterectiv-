package main

import (
	"strings"
	"testing"
)

func TestNoteValidation(t *testing.T) {
	const file = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
	for _, n := range []noteInput{
		{Title: "Квадратные уравнения", Body: "Теория"},
		{Title: "PDF", Files: []string{file}},
		{Title: "Задача", Exercise: "2 + 2", Answer: "4"},
	} {
		if err := n.validate(); err != nil {
			t.Fatal(err)
		}
	}
	for _, n := range []noteInput{
		{Title: "  ", Body: "теория"}, {Title: "Пустой"}, {Title: "Ответ", Answer: "4", Body: "Теория"},
		{Title: "Файлы", Files: []string{file, file}}, {Title: "Файлы", Files: []string{"bad"}},
		{Title: "Текст", Body: strings.Repeat("ё", 60001)}, {Title: "Предмет", Subject: strings.Repeat("а", 81), Body: "текст"},
	} {
		if err := n.validate(); err == nil {
			t.Errorf("accepted invalid note %q", n.Title)
		}
	}
}
