package cloudrun

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRun(t *testing.T) {
	status, started := http.StatusOK, 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/token" && r.Header.Get("Metadata-Flavor") == "Google":
			w.Write([]byte(`{"access_token":"secret","expires_in":3599}`))
		case r.Method == http.MethodPost && r.URL.Path == "/projects/p/locations/l/jobs/j:run" && r.Header.Get("Authorization") == "Bearer secret":
			started++
			w.WriteHeader(status)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	client := &Client{http: server.Client(), tokenURL: server.URL + "/token", apiURL: server.URL + "/"}

	if err := client.Run(context.Background(), "projects/p/locations/l/jobs/j"); err != nil || started != 1 {
		t.Fatalf("job started %d times, error %v", started, err)
	}
	status = http.StatusForbidden
	if err := client.Run(context.Background(), "projects/p/locations/l/jobs/j"); err == nil {
		t.Fatal("a refused run should be an error")
	}
}
