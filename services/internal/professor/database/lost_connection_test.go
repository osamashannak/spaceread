package database

import (
	"context"
	"io"
	"net"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/osamashannak/uaeu-space/services/pkg/database"
)

// lostConn stops answering after a number of bytes, like a connection that is lost halfway through a list.
type lostConn struct {
	net.Conn
	left *atomic.Int64 // negative while the connection works
}

func (c lostConn) Read(p []byte) (int, error) {
	left := c.left.Load()
	if left < 0 {
		return c.Conn.Read(p)
	}
	if left == 0 {
		return 0, io.ErrUnexpectedEOF
	}
	n, err := c.Conn.Read(p[:min(int64(len(p)), left)])
	c.left.Add(-int64(n))
	return n, err
}

func TestListsThatAreCutOffAreErrors(t *testing.T) {
	_, pool := testStore(t)
	ctx := context.Background()

	config := pool.Config()
	var left atomic.Int64
	left.Store(-1)
	config.ConnConfig.DialFunc = func(ctx context.Context, network, address string) (net.Conn, error) {
		conn, err := (&net.Dialer{}).DialContext(ctx, network, address)
		return lostConn{conn, &left}, err
	}
	losing, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer losing.Close()
	store := New(&database.DB{Pool: losing})

	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		exec(`DELETE FROM professor.review WHERE id = 973100`)
		exec(`DELETE FROM professor.professor WHERE email LIKE '%@lost.test'`)
	}
	cleanUp()
	defer cleanUp()
	exec(`INSERT INTO professor.professor (email, name, college, university)
		SELECT n || '@lost.test', 'Professor with a longer name', 'College', 'Lost University' FROM generate_series(1, 200) n`)
	exec(`INSERT INTO professor.review (id, score, positive, professor_email) VALUES (973100, 5, true, '1@lost.test')`)
	exec(`INSERT INTO professor.reply_name (review_id, session_id, name) VALUES (973100, 1, 'Someone')`)
	exec(`INSERT INTO professor.review_reply (id, content, review_id, session_id, op)
		SELECT 973100 + n, $1, 973100, 1, false FROM generate_series(1, 5) n`, strings.Repeat("Long reply. ", 200))

	for name, test := range map[string]struct {
		size int
		list func() (int, error)
	}{
		"professors": {200, func() (int, error) {
			professors, err := store.GetProfessors(ctx, "Lost University")
			return len(professors), err
		}},
		"replies": {5, func() (int, error) {
			replies, err := store.GetRepliesIgnoreCurrent(ctx, 973100, 1, nil, nil)
			return len(replies), err
		}},
	} {
		left.Store(-1)
		if got, err := test.list(); err != nil || got != test.size {
			t.Fatalf("%s: got %d, %v, want %d", name, got, err, test.size)
		}
		left.Store(4000)
		if got, err := test.list(); err == nil {
			t.Errorf("%s: %d of %d counted as the whole list", name, got, test.size)
		}
	}
}
