package course

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"unicode"

	"github.com/osamashannak/uaeu-space/services/pkg/utils"
)

// http.DetectContentType never looks at more than this.
const sniffedBytes = 512

var allowedCourseMaterialTypes = map[string]struct {
	contentTypes map[string]struct{}
	canonical    string
}{
	".pdf": {
		contentTypes: setOf("application/pdf"),
		canonical:    "application/pdf",
	},
	".txt": {
		contentTypes: setOf("text/plain; charset=utf-8", "text/plain"),
		canonical:    "text/plain",
	},
	".jpg": {
		contentTypes: setOf("image/jpeg"),
		canonical:    "image/jpeg",
	},
	".jpeg": {
		contentTypes: setOf("image/jpeg"),
		canonical:    "image/jpeg",
	},
	".png": {
		contentTypes: setOf("image/png"),
		canonical:    "image/png",
	},
	".gif": {
		contentTypes: setOf("image/gif"),
		canonical:    "image/gif",
	},
	".webp": {
		contentTypes: setOf("image/webp"),
		canonical:    "image/webp",
	},
	".docx": {
		canonical: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	},
	".pptx": {
		canonical: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	},
	".xlsx": {
		canonical: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	},
	".doc": {
		canonical: "application/msword",
	},
	".ppt": {
		canonical: "application/vnd.ms-powerpoint",
	},
	".mp4": {
		contentTypes: setOf("video/mp4"),
		canonical:    "video/mp4",
	},
	".webm": {
		contentTypes: setOf("video/webm"),
		canonical:    "video/webm",
	},
	".mp3": {
		contentTypes: setOf("audio/mpeg"),
		canonical:    "audio/mpeg",
	},
	// M4A shares the MP4 container, which Go's sniffer reports as video/mp4.
	".m4a": {
		contentTypes: setOf("video/mp4"),
		canonical:    "audio/mp4",
	},
	".wav": {
		contentTypes: setOf("audio/wave"),
		canonical:    "audio/wav",
	},
}

// ValidateStoredMaterial applies the current upload rules to a file that is
// already stored, which may predate them.
func ValidateStoredMaterial(fileName string, contents []byte) error {
	_, err := validateMaterialContents(fileName, bytes.NewReader(contents), int64(len(contents)))
	return err
}

// validateMaterialContents returns the content type of a file. It only reads the
// parts that show the format, because the file can be large and still in storage.
func validateMaterialContents(fileName string, contents io.ReaderAt, size int64) (string, error) {
	if size == 0 {
		return "", fmt.Errorf("file must not be empty")
	}
	ext := strings.ToLower(filepath.Ext(fileName))
	allowed, ok := allowedCourseMaterialTypes[ext]
	if !ok {
		return "", fmt.Errorf("file type is not allowed")
	}
	if format, ok := officeMaterialFormats[ext]; ok {
		if err := validateOfficeMaterial(contents, size, format); err != nil {
			return "", err
		}
		return allowed.canonical, nil
	}
	if mainStream, ok := legacyOfficeFormats[ext]; ok {
		if err := validateLegacyOffice(contents, size, mainStream); err != nil {
			return "", err
		}
		return allowed.canonical, nil
	}

	start := make([]byte, min(size, sniffedBytes))
	if _, err := io.ReadFull(io.NewSectionReader(contents, 0, size), start); err != nil {
		return "", fmt.Errorf("file could not be read")
	}
	// Go's sniffer only recognises MP3s that start with an ID3 tag.
	if ext == ".mp3" && isMP3FrameHeader(start) {
		return allowed.canonical, nil
	}

	detected := http.DetectContentType(start)
	if _, ok := allowed.contentTypes[detected]; !ok {
		return "", fmt.Errorf("file contents do not match the file extension")
	}

	return allowed.canonical, nil
}

// The name of the uploaded file determines the format, never the editable display name.
// Both are untrusted: filename validation still has to be followed by content validation.
func courseMaterialExtension(fileName string) (string, error) {
	if fileName == "" || strings.ContainsAny(fileName, `/\\:`) ||
		strings.IndexFunc(fileName, unicode.IsControl) >= 0 ||
		strings.TrimSpace(fileName) != fileName || strings.HasSuffix(fileName, ".") {
		return "", fmt.Errorf("invalid uploaded file name")
	}
	ext := strings.ToLower(filepath.Ext(fileName))
	if _, ok := allowedCourseMaterialTypes[ext]; !ok {
		return "", fmt.Errorf("file type is not allowed")
	}
	return ext, nil
}

func courseMaterialDisplayName(originalName, displayName string) (string, error) {
	ext, err := courseMaterialExtension(originalName)
	if err != nil {
		return "", err
	}
	displayName = strings.TrimSpace(displayName)
	if displayName == "" {
		displayName = originalName
	}
	// Keep compatibility with clients that send the full display filename.
	// A different suffix remains part of the title; it never changes the true extension.
	if strings.EqualFold(filepath.Ext(displayName), ext) {
		displayName = displayName[:len(displayName)-len(ext)]
	}
	return utils.SanitizeFileName(displayName + ext), nil
}

// isMP3FrameHeader checks for an MPEG audio Layer III frame header with valid
// version, bitrate and sample-rate fields.
func isMP3FrameHeader(b []byte) bool {
	if len(b) < 4 || b[0] != 0xff || b[1]&0xe0 != 0xe0 {
		return false
	}
	version, layer := (b[1]>>3)&0x03, (b[1]>>1)&0x03
	bitrate, sampleRate := b[2]>>4, (b[2]>>2)&0x03
	return version != 0x01 && layer == 0x01 && bitrate != 0x00 && bitrate != 0x0f && sampleRate != 0x03
}

func setOf(values ...string) map[string]struct{} {
	result := make(map[string]struct{}, len(values))
	for _, value := range values {
		result[value] = struct{}{}
	}
	return result
}
