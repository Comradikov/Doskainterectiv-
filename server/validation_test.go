package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestOperationValidation(t *testing.T) {
	id := "39ea740f-ee1f-477d-83be-e412a6ae7eba"
	cases := []struct {
		value string
		want  bool
	}{
		{`{"kind":"pen","x":0,"y":0,"w":8,"h":8,"page":"main","points":[[0,0,0.5],[8,8,0.7]]}`, true},
		{`null`, true},
		{`{"kind":"formula","page":"main","text":"2+2=4","data":{"calculator":{"input":"2+2"}}}`, true},
		{`{"kind":"formula","page":"main","text":"2","data":{"calculator":{"input":" "}}}`, false},
		{`{"kind":"pen","page":"main","data":{"calculator":{"input":"2"}}}`, false},
		{`{"kind":"formula","page":"main","data":{"calculator":{"input":"2"},"equation":{"input":"x=2"}}}`, false},
		{`{"kind":"link","page":"main","url":"https://example.org/lesson#work","text":"Урок"}`, true},
		{`{"kind":"link","page":"main","url":"example.org"}`, false},
		{`{"kind":"link","page":"main","url":"javascript:void(0)"}`, false},
		{`{"kind":"link","page":"main","url":"https://user:pass@example.org"}`, false},
		{`{"kind":"page","page":"main","text":"Вторая"}`, true},
		{`{"kind":"not-a-kind","page":"main"}`, false},
		{`{"kind":"image","page":"main","material":"not-an-id"}`, false},
		{`{"kind":"pen","page":"main","w":-10}`, false},
		{`{"kind":"pen","page":"main","points":[[1]]}`, false},
	}
	for _, tc := range cases {
		_, err := validateOperation(Operation{ID: id, ObjectID: id, Value: json.RawMessage(tc.value)})
		if (err == nil) != tc.want {
			t.Errorf("%s: %v", tc.value, err)
		}
	}
}

func TestRejectsForeignOriginAndMalformedID(t *testing.T) {
	a := &App{origin: "http://localhost:8080"}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/boards/{id}/operations", a.wrap(func(http.ResponseWriter, *http.Request) error {
		t.Fatal("handler was reached")
		return nil
	}))
	for _, test := range []struct {
		id, origin string
		status     int
	}{
		{"39ea740f-ee1f-477d-83be-e412a6ae7eba", "https://www.example.org", 403},
		{"bad-id", "http://localhost:8080", 404},
		{"39ea740f-ee1f-477d-83be-e412a6ae7eba", "", 403},
	} {
		r := httptest.NewRequest("POST", "http://localhost:8080/api/boards/"+test.id+"/operations", nil)
		if test.origin != "" {
			r.Header.Set("Origin", test.origin)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != test.status {
			t.Errorf("got %d, want %d", w.Code, test.status)
		}
	}
}
