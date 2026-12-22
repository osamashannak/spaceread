package clamav

import (
	"bufio"
	"context"
	"encoding/binary"
	"io"
	"net"
	"os"
	"testing"
	"time"
)

func fakeClamd(t *testing.T, reply string) (*Client, <-chan []byte) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	received := make(chan []byte, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		reader := bufio.NewReader(conn)
		command, _ := reader.ReadString(0)
		var contents []byte
		for command == "zINSTREAM\x00" {
			var size uint32
			if binary.Read(reader, binary.BigEndian, &size) != nil || size == 0 {
				break
			}
			chunk := make([]byte, size)
			_, _ = io.ReadFull(reader, chunk)
			contents = append(contents, chunk...)
		}
		received <- contents
		_, _ = conn.Write([]byte(reply))
	}()
	return New(listener.Addr().String(), 5*time.Second), received
}

func TestScanReplies(t *testing.T) {
	tests := []struct {
		reply, signature string
		fails            bool
	}{
		{"stream: OK\x00", "", false},
		{"stream: Win.Test.EICAR_HDB-1 FOUND\x00", "Win.Test.EICAR_HDB-1", false},
		{"INSTREAM size limit exceeded. ERROR\x00", "", true},
		{"stream: Can't allocate memory ERROR\x00", "", true},
		{"", "", true},
	}
	for _, test := range tests {
		client, received := fakeClamd(t, test.reply)
		contents := make([]byte, chunkSize+5)
		signature, err := client.Scan(context.Background(), contents)
		if signature != test.signature || (err != nil) != test.fails {
			t.Errorf("reply %q: signature = %q, err = %v", test.reply, signature, err)
		}
		if got := <-received; len(got) != len(contents) {
			t.Errorf("clamd received %d bytes, want %d", len(got), len(contents))
		}
	}
}

func TestVersion(t *testing.T) {
	client, _ := fakeClamd(t, "ClamAV 1.4.3/27800/Wed Oct 21 09:43:04 2026\x00")
	_, signatures, err := client.Version(context.Background())
	if err != nil || !signatures.Equal(time.Date(2026, 10, 21, 9, 43, 4, 0, time.UTC)) {
		t.Fatalf("signatures = %v, err = %v", signatures, err)
	}
	client, _ = fakeClamd(t, "ClamAV 1.4.3\x00")
	if _, _, err := client.Version(context.Background()); err == nil {
		t.Fatal("expected missing signatures to fail")
	}
}

// Set TEST_CLAMD_ADDRESS to run against a real clamd.
func TestRealClamd(t *testing.T) {
	address := os.Getenv("TEST_CLAMD_ADDRESS")
	if address == "" {
		t.Skip("TEST_CLAMD_ADDRESS is not set")
	}
	client := New(address, time.Minute)
	if _, _, err := client.Version(context.Background()); err != nil {
		t.Fatal(err)
	}
	// The standard harmless antivirus test file, split so this source isn't flagged.
	eicar := `X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR` + `-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`
	if signature, err := client.Scan(context.Background(), []byte(eicar)); err != nil || signature == "" {
		t.Fatalf("test virus: signature = %q, err = %v", signature, err)
	}
	if signature, err := client.Scan(context.Background(), []byte("lecture notes")); err != nil || signature != "" {
		t.Fatalf("clean text: signature = %q, err = %v", signature, err)
	}
	if signature, err := client.Scan(context.Background(), make([]byte, 101<<20)); err != nil || signature != "" {
		t.Fatalf("largest upload: signature = %q, err = %v", signature, err)
	}
}
