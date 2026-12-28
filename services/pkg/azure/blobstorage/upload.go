package blobstorage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"

	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob"
	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/blob"
	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/bloberror"
	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/sas"
	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/service"
)

// ErrObjectUnusable means that something else than a plain file was sent to an upload link.
var ErrObjectUnusable = errors.New("blob is not a plain file")

// UploadURL returns a link that a browser can send one new blob to. It can't read, replace or delete anything.
// Storage takes whatever is sent, so the blob has to be checked before it's used.
func (s *BlobStorage) UploadURL(blobName string, expiresOn time.Time) (string, error) {
	permissions := sas.BlobPermissions{Create: true}
	token, err := s.sign(sas.BlobSignatureValues{
		BlobName:    blobName,
		Permissions: permissions.String(),
		ExpiryTime:  expiresOn,
	})
	if err != nil {
		return "", err
	}
	return s.FormatSASURL(blobName, token), nil
}

// The headers that a browser sends with a file. It asks storage first whether it may.
const uploadHeaders = "content-type,x-ms-blob-type"

// AllowUploadsFrom lets pages of these sites send files to upload links. It's a setting of the whole storage
// account, so it stays. Rules that are already there are kept.
func (s *BlobStorage) AllowUploadsFrom(ctx context.Context, origins []string) error {
	var (
		sites   = strings.Join(origins, ",")
		methods = "PUT"
		headers = uploadHeaders
		maxAge  = int32(3600)
	)
	client := s.accountClient.ServiceClient()
	properties, err := client.GetProperties(ctx, nil)
	if err != nil {
		return fmt.Errorf("get storage settings: %w", err)
	}
	if slices.ContainsFunc(properties.CORS, func(rule *service.CORSRule) bool {
		return equal(rule.AllowedOrigins, sites) && equal(rule.AllowedMethods, methods) && equal(rule.AllowedHeaders, headers)
	}) {
		return nil
	}
	// Settings that aren't sent stay as they are, but this list is replaced.
	_, err = client.SetProperties(ctx, &service.SetPropertiesOptions{
		CORS: append(properties.CORS, &service.CORSRule{
			AllowedOrigins:  &sites,
			AllowedMethods:  &methods,
			AllowedHeaders:  &headers,
			MaxAgeInSeconds: &maxAge,
		}),
	})
	if err != nil {
		return fmt.Errorf("allow uploads from %s: %w", sites, err)
	}
	return nil
}

func equal(value *string, want string) bool {
	return value != nil && strings.EqualFold(*value, want)
}

// CreateContainer is for the storage in development, which starts out empty.
func (s *BlobStorage) CreateContainer(ctx context.Context) error {
	_, err := s.accountClient.CreateContainer(ctx, s.containerName, nil)
	if bloberror.HasCode(err, bloberror.ContainerAlreadyExists) {
		return nil
	}
	return err
}

// SetObjectHeaders replaces all headers that a blob is served with.
func (s *BlobStorage) SetObjectHeaders(ctx context.Context, name, contentType, cacheControl, disposition string) error {
	_, err := s.blob(name).SetHTTPHeaders(ctx, blob.HTTPHeaders{
		BlobContentType:        &contentType,
		BlobCacheControl:       &cacheControl,
		BlobContentDisposition: &disposition,
	}, nil)
	return err
}

func (s *BlobStorage) blob(name string) *blob.Client {
	return s.accountClient.ServiceClient().NewContainerClient(s.containerName).NewBlobClient(name)
}

const (
	readerBlockSize = 2 << 20
	readerBlocks    = 8
)

// ObjectReader reads parts of a stored blob, exactly as they are stored. It keeps the last few blocks, so
// checking a large file neither takes its size in memory nor a request for every few bytes.
type ObjectReader struct {
	ctx     context.Context
	storage *BlobStorage
	name    string
	size    int64

	blocks map[int64][]byte
	order  []int64
	// remaining is what may still be downloaded. A file can be made to need the same blocks over and over.
	remaining int64
	err       error
}

// OpenUploaded returns a reader for a blob that a browser sent.
func (s *BlobStorage) OpenUploaded(ctx context.Context, name string) (*ObjectReader, error) {
	properties, err := s.blob(name).GetProperties(ctx, nil)
	if bloberror.HasCode(err, bloberror.BlobNotFound) {
		return nil, ErrObjectNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("get blob properties: %w", err)
	}
	// An upload link can also start a copy from another address, whose contents arrive later. And a blob that is
	// marked as compressed would be read decompressed.
	if properties.ContentLength == nil || properties.BlobType == nil || *properties.BlobType != blob.BlobTypeBlockBlob ||
		properties.CopyID != nil || (properties.ContentEncoding != nil && *properties.ContentEncoding != "") {
		return nil, ErrObjectUnusable
	}
	size := *properties.ContentLength
	return &ObjectReader{
		ctx: ctx, storage: s, name: name, size: size,
		blocks:    make(map[int64][]byte, readerBlocks),
		remaining: 4*size + readerBlocks*readerBlockSize,
	}, nil
}

func (r *ObjectReader) Size() int64 {
	return r.size
}

// Err returns what went wrong when storage couldn't be read, so that a file isn't blamed for it.
func (r *ObjectReader) Err() error {
	return r.err
}

func (r *ObjectReader) ReadAt(p []byte, offset int64) (int, error) {
	if offset < 0 {
		return 0, errors.New("negative offset")
	}
	read := 0
	for read < len(p) {
		if offset >= r.size {
			return read, io.EOF
		}
		block, err := r.block(offset / readerBlockSize)
		if err != nil {
			return read, err
		}
		n := copy(p[read:], block[offset%readerBlockSize:])
		read += n
		offset += int64(n)
	}
	return read, nil
}

func (r *ObjectReader) block(index int64) ([]byte, error) {
	if block, ok := r.blocks[index]; ok {
		return block, nil
	}
	if r.err != nil {
		return nil, r.err
	}
	start := index * readerBlockSize
	count := min(readerBlockSize, r.size-start)
	if r.remaining -= count; r.remaining < 0 {
		return nil, errors.New("the file needs too many reads")
	}
	block := make([]byte, count)
	if _, err := r.storage.accountClient.DownloadBuffer(r.ctx, r.storage.containerName, r.name, block, &azblob.DownloadBufferOptions{
		Range: azblob.HTTPRange{Offset: start, Count: count},
	}); err != nil {
		r.err = fmt.Errorf("read blob: %w", err)
		return nil, r.err
	}

	if len(r.order) == readerBlocks {
		delete(r.blocks, r.order[0])
		r.order = r.order[1:]
	}
	r.blocks[index] = block
	r.order = append(r.order, index)
	return block, nil
}
