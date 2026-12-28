package requestcheck

import (
	"slices"
	"strings"
	"unicode"
)

// Some students write a name in Arabic, while every list has it in English. Vowels are mostly not
// written in Arabic and are spelled in many ways in English, so only the consonants are compared.

var arabicTitles = []string{"د", "دكتور", "دكتورة", "الدكتور", "الدكتورة", "استاذ", "الاستاذ", "الاستاذة", "بن", "بنت"}

var arabicConsonants = map[rune]string{
	'ب': "b", 'ت': "t", 'ث': "t", 'ج': "j", 'ح': "h", 'خ': "x", 'د': "d", 'ذ': "d", 'ر': "r", 'ز': "z",
	'س': "s", 'ش': "c", 'ص': "s", 'ض': "d", 'ط': "t", 'ظ': "d", 'غ': "g", 'ف': "f", 'ق': "k", 'ك': "k",
	'ل': "l", 'م': "m", 'ن': "n", 'ه': "h",
}

var englishConsonants = strings.NewReplacer("kh", "x", "sh", "c", "ch", "c", "gh", "g", "th", "t", "dh", "d",
	"a", "", "e", "", "i", "", "o", "", "u", "", "y", "", "w", "", "c", "k", "q", "k", "p", "b", "v", "f")

func isArabic(value string) bool {
	return strings.ContainsFunc(value, func(r rune) bool { return unicode.Is(unicode.Arabic, r) })
}

// consonants takes words that went through nameWords, in either language.
func consonants(words []string) []string {
	var found []string
	for i := 0; i < len(words); i++ {
		word := words[i]
		if isArabic(word) {
			if slices.Contains(arabicTitles, word) {
				continue
			}
			if rest, ok := strings.CutPrefix(word, "ال"); ok && len([]rune(rest)) > 2 {
				word = rest
			}
			var letters strings.Builder
			for _, r := range word {
				letters.WriteString(arabicConsonants[r])
			}
			word = letters.String()
		} else {
			word = englishConsonants.Replace(word)
		}
		word = string(slices.Compact([]rune(word)))
		if len(word) > 1 {
			word = strings.TrimSuffix(word, "h")
		}
		if word != "" {
			found = append(found, word)
		}
	}
	return found
}

// compareConsonants never says that two names are the same, because many names share consonants.
func compareConsonants(a, b []string) closeness {
	a, b = consonants(a), consonants(b)
	if len(a) > len(b) {
		a, b = b, a
	}
	switch {
	case len(a) < 2 || !matchWords(a, b, func(x, y string) bool { return x == y }):
		return different
	case len(a) < len(b):
		return partlyClose
	}
	return closeSpelling
}
