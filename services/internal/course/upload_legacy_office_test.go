package course

import (
	"bytes"
	"encoding/binary"
	"strings"
	"testing"
	"unicode/utf16"
)

// compoundFile makes an old Office file with these entries. Each sector of its directory holds four, and
// chain says which sector follows the one of the same position.
func compoundFile(entries []string, chain ...uint32) []byte {
	header := make([]byte, 512)
	copy(header, cfbMagic)
	binary.LittleEndian.PutUint16(header[0x1a:], 3)
	binary.LittleEndian.PutUint16(header[0x1c:], 0xfffe)
	binary.LittleEndian.PutUint16(header[0x1e:], 9)
	binary.LittleEndian.PutUint32(header[0x2c:], 1) // One FAT sector,
	binary.LittleEndian.PutUint32(header[0x4c:], 0) // which is the first one.
	binary.LittleEndian.PutUint32(header[0x30:], 1) // The directory follows it.

	fat := make([]byte, 512)
	for i, next := range chain {
		binary.LittleEndian.PutUint32(fat[4+4*i:], next)
	}
	directory := make([]byte, 512*len(chain))
	for i, name := range entries {
		entry := directory[128*i:]
		for j, unit := range utf16.Encode([]rune(name)) {
			binary.LittleEndian.PutUint16(entry[2*j:], unit)
		}
		binary.LittleEndian.PutUint16(entry[0x40:], uint16(2*len(name)+2))
		entry[0x42] = cfbStream
		if i == 0 {
			entry[0x42] = cfbRoot
		}
	}
	return append(append(header, fat...), directory...)
}

func TestLegacyOffice(t *testing.T) {
	const invalid = "not a valid Office document"
	small := []string{"Root Entry", "WordDocument"}
	large := []string{"Root Entry", "1Table", "Data", "ObjectPool", "WordDocument"}
	for _, test := range []struct {
		name     string
		contents []byte
		want     string
	}{
		{"document", compoundFile(small, cfbEndOfChain), ""},
		{"directory in two sectors", compoundFile(large, 2, cfbEndOfChain), ""},
		{"directory cut off", compoundFile(large, cfbEndOfChain, cfbEndOfChain), invalid},
		{"directory in a loop", compoundFile(small, 1), invalid},
		{"directory past the end", compoundFile(small, 50), invalid},
		{"directory past the FAT", compoundFile(small, 5000), invalid},
		{"presentation", compoundFile([]string{"Root Entry", "PowerPoint Document"}, cfbEndOfChain), invalid},
		{"macros", compoundFile(append(small, "Macros"), cfbEndOfChain), "with macros are not allowed"},
		{"half a sector", compoundFile(small, cfbEndOfChain)[:512+512+256], ""},
		{"only a header", compoundFile(small, cfbEndOfChain)[:512], invalid},
		{"half a header", compoundFile(small, cfbEndOfChain)[:100], invalid},
	} {
		t.Run(test.name, func(t *testing.T) {
			err := validateLegacyOffice(bytes.NewReader(test.contents), int64(len(test.contents)), "WordDocument")
			if test.want == "" && err != nil {
				t.Errorf("got %v", err)
			}
			if test.want != "" && (err == nil || !strings.Contains(err.Error(), test.want)) {
				t.Errorf("got %v, want %q", err, test.want)
			}
		})
	}
}
