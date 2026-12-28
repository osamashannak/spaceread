package blobstorage

import (
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/blob"
	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/bloberror"
	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/sas"
	"github.com/osamashannak/uaeu-space/services/pkg/utils"
	"io"
	"mime"
	"net"
	"os"
	"strings"
	"time"

	"github.com/Azure/azure-sdk-for-go/sdk/storage/azblob"
)

var (
	ErrObjectNotFound = errors.New("blob not found")
	ErrObjectTooLarge = errors.New("blob exceeds the size limit")
)

type BlobStorage struct {
	accountClient *azblob.Client
	credential    *azblob.SharedKeyCredential
	containerName string
	// publicURL starts the links that browsers get.
	publicURL string
}

func newAccessTokenCredential(accountName string, accountKey string) (*azblob.SharedKeyCredential, error) {
	credential, err := azblob.NewSharedKeyCredential(accountName, accountKey)
	if err != nil {
		return nil, fmt.Errorf("azure.newAccessTokenCredential: %w", err)
	}
	return credential, nil
}

func New(containerName string) (*BlobStorage, error) {
	accountName := os.Getenv("AZURE_STORAGE_ACCOUNT")
	if accountName == "" {
		return nil, fmt.Errorf("missing AZURE_STORAGE_ACCOUNT")
	}

	primaryURL := os.Getenv("AZURE_STORAGE_URL")
	if primaryURL == "" {
		primaryURL = fmt.Sprintf("https://%s.blob.core.windows.net", accountName)
	}
	publicURL := os.Getenv("AZURE_STORAGE_PUBLIC_URL")
	if publicURL == "" {
		publicURL = primaryURL
	}

	accountKey := os.Getenv("AZURE_STORAGE_ACCESS_KEY")

	credential, err := newAccessTokenCredential(accountName, accountKey)
	if err != nil {
		return nil, err
	}

	client, err := azblob.NewClientWithSharedKeyCredential(primaryURL, credential, nil)

	if err != nil {
		return nil, fmt.Errorf("azure.NewBlobStorage: %w", err)
	}

	return &BlobStorage{
		accountClient: client,
		credential:    credential,
		containerName: containerName,
		publicURL:     strings.TrimRight(publicURL, "/"),
	}, nil
}

func (s *BlobStorage) CreateObject(ctx context.Context, name string, contentType, cacheControl, encoding, disposition *string, contents []byte) error {
	if strings.HasPrefix(*contentType, "video") {
		*contentType = ""
	}

	_, err := s.accountClient.UploadBuffer(
		ctx,
		s.containerName,
		name,
		contents,
		&azblob.UploadBufferOptions{HTTPHeaders: &blob.HTTPHeaders{
			BlobContentType:        contentType,
			BlobCacheControl:       cacheControl,
			BlobContentEncoding:    encoding,
			BlobContentDisposition: disposition,
		}},
	)

	return err
}

// OpenObject streams a blob as a browser would save it: gzip content encoding
// is removed. The caller must close it.
func (s *BlobStorage) OpenObject(ctx context.Context, name string) (io.ReadCloser, error) {
	response, err := s.accountClient.DownloadStream(ctx, s.containerName, name, nil)
	if err != nil {
		if bloberror.HasCode(err, bloberror.BlobNotFound) {
			return nil, ErrObjectNotFound
		}
		return nil, fmt.Errorf("download blob: %w", err)
	}

	// Go's HTTP transport may already have decompressed the body, in which case
	// it also removes the Content-Encoding header.
	if response.ContentEncoding == nil || !strings.EqualFold(*response.ContentEncoding, "gzip") {
		return response.Body, nil
	}
	decompressed, err := gzip.NewReader(response.Body)
	if err != nil {
		response.Body.Close()
		return nil, fmt.Errorf("decompress blob: %w", err)
	}
	return struct {
		io.Reader
		io.Closer
	}{decompressed, response.Body}, nil
}

// ReadObject reads a whole blob. maxBytes applies to the decompressed size.
func (s *BlobStorage) ReadObject(ctx context.Context, name string, maxBytes int64) ([]byte, error) {
	body, err := s.OpenObject(ctx, name)
	if err != nil {
		return nil, err
	}
	defer body.Close()

	contents, err := io.ReadAll(io.LimitReader(body, maxBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read blob: %w", err)
	}
	if int64(len(contents)) > maxBytes {
		return nil, ErrObjectTooLarge
	}
	return contents, nil
}

// DeleteObject deletes a blob and its snapshots. One that is already gone counts as deleted.
func (s *BlobStorage) DeleteObject(ctx context.Context, name string) error {
	snapshots := azblob.DeleteSnapshotsOptionTypeInclude
	_, err := s.accountClient.DeleteBlob(ctx, s.containerName, name, &azblob.DeleteBlobOptions{DeleteSnapshots: &snapshots})
	if err != nil && !bloberror.HasCode(err, bloberror.BlobNotFound) {
		return fmt.Errorf("delete blob: %w", err)
	}
	return nil
}

func (s *BlobStorage) GenerateSASToken(blobName string, ipAddress net.IP, expiresOn time.Time) (string, error) {
	return s.generateSASToken(blobName, ipAddress, expiresOn, "", "", "")
}

// GenerateInlineSASToken overrides the stored attachment headers for this URL only.
func (s *BlobStorage) GenerateInlineSASToken(blobName, fileName, contentType string, ipAddress net.IP, expiresOn time.Time) (string, error) {
	disposition := mime.FormatMediaType("inline", map[string]string{"filename": fileName})
	return s.generateSASToken(blobName, ipAddress, expiresOn, contentType, disposition, "")
}

// GenerateAttachmentSASToken forces a download for this URL only, even for
// blobs stored without an attachment Content-Disposition.
func (s *BlobStorage) GenerateAttachmentSASToken(blobName, fileName string, ipAddress net.IP, expiresOn time.Time) (string, error) {
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": fileName})
	return s.generateSASToken(blobName, ipAddress, expiresOn, "", disposition, "")
}

// TemporaryCacheControl lets a browser keep what it loaded for as long as it is given the same link.
const TemporaryCacheControl = "private, max-age=3600"

// TemporaryURL returns a link that stops working after one to two hours. Everyone gets the same one
// within an hour, so that browsers don't load a file again on every page.
func (s *BlobStorage) TemporaryURL(blobName string) string {
	return s.temporaryURL(blobName, time.Now())
}

func (s *BlobStorage) temporaryURL(blobName string, now time.Time) string {
	expiresOn := now.UTC().Truncate(time.Hour).Add(2 * time.Hour)
	token, err := s.generateSASToken(blobName, nil, expiresOn, "", "", TemporaryCacheControl)
	if err != nil {
		// Without a token, private storage refuses to open it.
		return s.FormatSASURL(blobName, "")
	}
	return s.FormatSASURL(blobName, token)
}

func (s *BlobStorage) generateSASToken(blobName string, ipAddress net.IP, expiresOn time.Time, contentType, disposition, cacheControl string) (string, error) {
	permissions := sas.BlobPermissions{
		Read: true,
	}

	sasValues := sas.BlobSignatureValues{
		BlobName:           blobName,
		Permissions:        permissions.String(),
		ExpiryTime:         expiresOn,
		ContentType:        contentType,
		ContentDisposition: disposition,
		CacheControl:       cacheControl,
	}

	if ip4 := ipAddress.To4(); ip4 != nil {
		sasValues.IPRange = sas.IPRange{
			Start: ip4,
			End:   ip4,
		}
	}

	return s.sign(sasValues)
}

func (s *BlobStorage) sign(values sas.BlobSignatureValues) (string, error) {
	values.ContainerName = s.containerName
	values.Protocol = sas.ProtocolHTTPS
	if strings.HasPrefix(s.publicURL, "http://") {
		values.Protocol = sas.ProtocolHTTPSandHTTP
	}

	queryParams, err := values.SignWithSharedKey(s.credential)

	if err != nil {
		return "", err
	}

	return queryParams.Encode(), nil
}

func (s *BlobStorage) FormatSASURL(blobName, queryParams string) string {
	return utils.FormatBlobURL(s.publicURL, s.containerName, blobName, queryParams)
}
