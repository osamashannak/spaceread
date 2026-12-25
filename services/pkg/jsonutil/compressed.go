package jsonutil

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"net/http"
	"strings"
)

// Compressed is a response that is encoded and compressed once, to be sent many times.
type Compressed struct {
	plain   []byte
	gzipped []byte
}

func Compress(response any) (*Compressed, error) {
	plain, err := json.Marshal(response)
	if err != nil {
		return nil, err
	}

	var gzipped bytes.Buffer
	writer := gzip.NewWriter(&gzipped)
	if _, err := writer.Write(plain); err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return &Compressed{plain: plain, gzipped: gzipped.Bytes()}, nil
}

func (c *Compressed) Send(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Add("Vary", "Accept-Encoding")

	body := c.plain
	if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		w.Header().Set("Content-Encoding", "gzip")
		body = c.gzipped
	}
	_, _ = w.Write(body)
}
