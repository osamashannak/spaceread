// Package clamav is a minimal client for the clamd daemon.
package clamav

import (
	"bufio"
	"context"
	"encoding/binary"
	"fmt"
	"net"
	"strings"
	"time"
)

const chunkSize = 1 << 20

type Client struct {
	network string
	address string
	timeout time.Duration
}

// New accepts "unix:/path/to/clamd.sock" or "host:port".
func New(address string, timeout time.Duration) *Client {
	if path, ok := strings.CutPrefix(address, "unix:"); ok {
		return &Client{network: "unix", address: path, timeout: timeout}
	}
	return &Client{network: "tcp", address: address, timeout: timeout}
}

// Version returns clamd's version string and the date of its signatures.
func (c *Client) Version(ctx context.Context) (string, time.Time, error) {
	reply, err := c.command(ctx, "VERSION", nil)
	if err != nil {
		return "", time.Time{}, err
	}
	// Example: ClamAV 1.4.3/27800/Tue Oct 21 09:43:04 2026
	parts := strings.SplitN(reply, "/", 3)
	if len(parts) != 3 {
		return "", time.Time{}, fmt.Errorf("clamd has no signature database: %q", reply)
	}
	signatures, err := time.Parse(time.ANSIC, strings.TrimSpace(parts[2]))
	if err != nil {
		return "", time.Time{}, fmt.Errorf("parse clamd signature date: %w", err)
	}
	return reply, signatures, nil
}

// Scan returns the matched signature, or "" when nothing was found.
// Anything other than an explicit OK or FOUND is an error, never a pass.
func (c *Client) Scan(ctx context.Context, contents []byte) (string, error) {
	reply, err := c.command(ctx, "INSTREAM", contents)
	if err != nil {
		return "", err
	}
	result, ok := strings.CutPrefix(reply, "stream: ")
	if !ok {
		return "", fmt.Errorf("unexpected clamd reply: %q", reply)
	}
	if result == "OK" {
		return "", nil
	}
	if signature, found := strings.CutSuffix(result, " FOUND"); found && signature != "" {
		return signature, nil
	}
	return "", fmt.Errorf("clamd could not scan file: %q", reply)
}

func (c *Client) command(ctx context.Context, name string, stream []byte) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()

	var dialer net.Dialer
	conn, err := dialer.DialContext(ctx, c.network, c.address)
	if err != nil {
		return "", fmt.Errorf("connect to clamd: %w", err)
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { _ = conn.SetDeadline(time.Unix(1, 0)) })
	defer stop()

	if _, err := conn.Write([]byte("z" + name + "\x00")); err != nil {
		return "", fmt.Errorf("send clamd command: %w", err)
	}
	if stream != nil {
		if err := writeStream(conn, stream); err != nil {
			return "", fmt.Errorf("send file to clamd: %w", err)
		}
	}

	reply, err := bufio.NewReader(conn).ReadString(0)
	if err != nil {
		return "", fmt.Errorf("read clamd reply: %w", err)
	}
	return strings.TrimSpace(strings.TrimSuffix(reply, "\x00")), nil
}

func writeStream(conn net.Conn, contents []byte) error {
	var size [4]byte
	for len(contents) > 0 {
		chunk := contents[:min(len(contents), chunkSize)]
		contents = contents[len(chunk):]
		binary.BigEndian.PutUint32(size[:], uint32(len(chunk)))
		if _, err := conn.Write(size[:]); err != nil {
			return err
		}
		if _, err := conn.Write(chunk); err != nil {
			return err
		}
	}
	_, err := conn.Write(make([]byte, 4))
	return err
}
