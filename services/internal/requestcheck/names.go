package requestcheck

import (
	"regexp"
	"slices"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// closeness says how well two names match, from the worst to the best.
type closeness int

const (
	different closeness = iota
	// closeSpelling allows another spelling of each word: "Khafeya AlDhaheri" and "Khafiya Al Dhahri".
	closeSpelling
	// sameWords means that one name has all the words of the other: "Mohamed Diwan" and "Mohamed Diwan Abdulhameed".
	sameWords
	// sameName ignores the order of the words, titles, and the ways to write "Al" and "Abdul".
	sameName
)

var (
	titleWords    = []string{"dr", "prof", "professor", "mr", "mrs", "ms", "miss", "phd"}
	mohamed       = regexp.MustCompile(`^(mohd|m[ou]h+[ae]m+[aeiu]?d)$`)
	abdulPrefix   = regexp.MustCompile(`^abd[aeou]l+`)
	articlePrefix = regexp.MustCompile(`^[ae]l(\pL{4,})$`)
)

// nameWords splits a name into words that can be compared. "Dr. Al-Tarawneh, Nuseiba"
// becomes ["nuseiba" "tarawneh"].
func nameWords(name string) []string {
	var letters strings.Builder
	for _, r := range norm.NFD.String(strings.ToLower(name)) {
		switch {
		case unicode.Is(unicode.Mn, r), unicode.Is(unicode.Cf, r), strings.ContainsRune("'’‘`´", r):
			// Accents, invisible characters and apostrophes are inside words.
		case unicode.IsLetter(r):
			letters.WriteRune(r)
		default:
			letters.WriteRune(' ')
		}
	}

	parts := slices.DeleteFunc(strings.Fields(letters.String()), func(word string) bool {
		return slices.Contains(titleWords, word)
	})
	var words []string
	for i := 0; i < len(parts); i++ {
		word := parts[i]
		if i+1 < len(parts) {
			switch word {
			case "al", "el", "abd", "abdul", "abdel", "abdal", "abu", "abo", "abou":
				if word == "abd" {
					word = "abdul"
				}
				i++
				next := parts[i]
				if (next == "al" || next == "el") && i+1 < len(parts) {
					i++
					next = parts[i]
				}
				word += next
			}
		}
		// Initials, and "son of", are often left out.
		if len([]rune(word)) < 2 || word == "bin" || word == "ibn" || word == "bint" {
			continue
		}
		words = append(words, plainWord(word))
	}
	slices.Sort(words)
	return words
}

func plainWord(word string) string {
	if mohamed.MatchString(word) {
		return "mohamed"
	}
	if rest := abdulPrefix.ReplaceAllString(word, ""); rest != word && rest != "" {
		word = "abdul" + strings.TrimPrefix(strings.TrimPrefix(rest, "el"), "al")
	} else if match := articlePrefix.FindStringSubmatch(word); match != nil {
		word = match[1]
	}
	if rest, ok := strings.CutPrefix(word, "abo"); ok && len(rest) > 2 {
		word = "abu" + strings.TrimPrefix(rest, "u")
	}
	if len(word) > 4 {
		word = strings.TrimSuffix(word, "h")
	}
	return string(slices.Compact([]rune(word)))
}

// compareNames takes names that went through nameWords. One word is too little to know who is meant.
func compareNames(a, b []string) closeness {
	if len(a) > len(b) {
		a, b = b, a
	}
	if len(a) == 0 {
		return different
	}
	if slices.Equal(a, b) && len(a) > 1 {
		return sameName
	}
	if len(a) > 1 && matchWords(a, b, func(x, y string) bool { return x == y }) {
		return sameWords
	}
	if len(a) > 1 && matchWords(a, b, closeWords) {
		return closeSpelling
	}
	return different
}

// matchWords reports whether every word of a has its own partner in b.
func matchWords(a, b []string, same func(x, y string) bool) bool {
	used := make([]bool, len(b))
	var match func(i int) bool
	match = func(i int) bool {
		if i == len(a) {
			return true
		}
		for j := range b {
			if used[j] || !same(a[i], b[j]) {
				continue
			}
			used[j] = true
			if match(i + 1) {
				return true
			}
			used[j] = false
		}
		return false
	}
	return match(0)
}

// closeWords allows one different letter for every four.
func closeWords(a, b string) bool {
	if a == b {
		return true
	}
	x, y := []rune(a), []rune(b)
	longest := max(len(x), len(y))
	return min(len(x), len(y)) > 3 && distance(x, y) <= longest/4
}

// distance counts the letters to add, remove, replace or swap to turn one word into the other.
func distance(a, b []rune) int {
	before, previous := make([]int, len(b)+1), make([]int, len(b)+1)
	for j := range previous {
		previous[j] = j
	}
	for i := range a {
		current := make([]int, len(b)+1)
		current[0] = i + 1
		for j := range b {
			cost := 1
			if a[i] == b[j] {
				cost = 0
			}
			current[j+1] = min(previous[j+1]+1, current[j]+1, previous[j]+cost)
			if i > 0 && j > 0 && a[i] == b[j-1] && a[i-1] == b[j] {
				current[j+1] = min(current[j+1], before[j-1]+1)
			}
		}
		before, previous = previous, current
	}
	return previous[len(b)]
}

// addressFits reports whether an address is the first name and a later part of the name, such
// as aseel.khaleel@ for "Aseel Dar Khaleel".
func addressFits(address, name string) bool {
	local, _, _ := strings.Cut(strings.ToLower(address), "@")
	letters := func(value string) string {
		return strings.Map(func(r rune) rune {
			if unicode.IsLetter(r) {
				return r
			}
			return -1
		}, value)
	}
	local = letters(local)
	words := strings.Fields(strings.ToLower(name))
	for i := 1; i < len(words); i++ {
		if local == letters(words[0]+strings.Join(words[i:], "")) || local == letters(words[0]+words[i]) {
			return true
		}
	}
	return false
}
