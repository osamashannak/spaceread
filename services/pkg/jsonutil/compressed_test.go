package jsonutil

import (
	"compress/gzip"
	"io"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCompressed(t *testing.T) {
	list := []map[string]string{{"name": strings.Repeat("Calculus ", 100), "tag": "MATH105"}}
	response, err := Compress(list)
	if err != nil {
		t.Fatal(err)
	}
	want := `[{"name":"` + strings.Repeat("Calculus ", 100) + `","tag":"MATH105"}]`

	for _, accepted := range []string{"gzip, deflate, br", ""} {
		request := httptest.NewRequest("GET", "/", nil)
		request.Header.Set("Accept-Encoding", accepted)
		recorder := httptest.NewRecorder()
		recorder.Header().Set("Vary", "Origin")
		response.Send(recorder, request)

		body := io.Reader(recorder.Body)
		size := recorder.Body.Len()
		if accepted != "" {
			if recorder.Header().Get("Content-Encoding") != "gzip" || size >= len(want)/2 {
				t.Errorf("%q: encoding %q with %d bytes, want a small gzip", accepted, recorder.Header().Get("Content-Encoding"), size)
			}
			if body, err = gzip.NewReader(recorder.Body); err != nil {
				t.Fatal(err)
			}
		} else if encoding := recorder.Header().Get("Content-Encoding"); encoding != "" {
			t.Errorf("encoding %q without asking for one", encoding)
		}

		got, err := io.ReadAll(body)
		if err != nil || string(got) != want {
			t.Errorf("%q: got %q, %v", accepted, got, err)
		}
		if vary := strings.Join(recorder.Header().Values("Vary"), ", "); vary != "Origin, Accept-Encoding" {
			t.Errorf("%q: Vary = %q", accepted, vary)
		}
	}
}
