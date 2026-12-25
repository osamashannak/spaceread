package database

import (
	"strings"
	"unicode"
)

// nameIndex finds names that are nearly the same, by the same measure as similarity()
// in Postgres's pg_trgm. Comparing hundreds of requests with every professor takes the
// database about a second, and this a few milliseconds. Names must be in lower case.
type nameIndex struct {
	sizes      []int
	byTrigram  map[string][]int
	knownNames map[string]struct{}
}

func newNameIndex() *nameIndex {
	return &nameIndex{byTrigram: map[string][]int{}, knownNames: map[string]struct{}{}}
}

func (index *nameIndex) add(name string) {
	if _, ok := index.knownNames[name]; ok {
		return
	}
	index.knownNames[name] = struct{}{}
	trigrams := nameTrigrams(name)
	for trigram := range trigrams {
		index.byTrigram[trigram] = append(index.byTrigram[trigram], len(index.sizes))
	}
	index.sizes = append(index.sizes, len(trigrams))
}

func (index *nameIndex) hasSimilar(name string, similarity float64) bool {
	trigrams := nameTrigrams(name)
	shared := make(map[int]int)
	for trigram := range trigrams {
		for _, id := range index.byTrigram[trigram] {
			shared[id]++
		}
	}
	for id, count := range shared {
		// Postgres works this out with less precision, which decides the names right at the limit.
		if float64(float32(count)/float32(len(trigrams)+index.sizes[id]-count)) >= similarity {
			return true
		}
	}
	return false
}

// nameTrigrams returns every three letters in a row of each word, with two spaces before it and one after.
func nameTrigrams(name string) map[string]struct{} {
	trigrams := make(map[string]struct{})
	words := strings.FieldsFunc(name, func(r rune) bool {
		// The last one has vowel marks in it, like those of Arabic, which Postgres counts as letters.
		return !unicode.In(r, unicode.Letter, unicode.Digit, unicode.Nl, unicode.Other_Alphabetic)
	})
	for _, word := range words {
		letters := []rune("  " + word + " ")
		for i := 0; i+3 <= len(letters); i++ {
			trigrams[string(letters[i:i+3])] = struct{}{}
		}
	}
	return trigrams
}
