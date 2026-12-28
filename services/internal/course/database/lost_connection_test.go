package database

import (
	"context"
	"io"
	"net"
	"os"
	"sync/atomic"
	"testing"

	"github.com/jackc/pgx/v5"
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

func TestCourseListThatIsCutOffIsAnError(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	var left atomic.Int64
	left.Store(-1)
	config.ConnConfig.DialFunc = func(ctx context.Context, network, address string) (net.Conn, error) {
		conn, err := (&net.Dialer{}).DialContext(ctx, network, address)
		return lostConn{conn, &left}, err
	}
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	store := New(&database.DB{Pool: pool})

	exec := func(sql string) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	cleanUp := func() {
		left.Store(-1)
		exec(`DELETE FROM course.course WHERE tag LIKE 'LOSTTEST%'`)
	}
	cleanUp()
	defer cleanUp()
	exec(`INSERT INTO course.course (tag, name) SELECT 'LOSTTEST' || n, 'Course with a longer name' FROM generate_series(1, 200) n`)

	all, err := store.GetCourses(ctx)
	if err != nil || len(all) < 200 {
		t.Fatalf("got %d, %v", len(all), err)
	}
	left.Store(4000)
	if courses, err := store.GetCourses(ctx); err == nil {
		t.Errorf("%d of %d courses counted as the whole list", len(courses), len(all))
	}
}
