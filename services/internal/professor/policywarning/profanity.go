package policywarning

import (
	"regexp"
	"strings"
)

// The profanity lists hold only strong words, because a match hides the
// review. They leave out words that students also use innocently, such as
// زبالة (often about the course), تبن (in an idiom) and واطي (a quiet voice).

var arabicProfanity = []string{
	"خرا",
	"خراء",
	"زق",
	"ازق",
	"ازبل",
	"كلب",
	"كلبة",
	"حمار",
	"حمارة",
	"حقير",
	"حقيرة",
	"نذل",
	"نذلة",
	"خسيس",
	"خسيسة",
	"قحبة",
	"قحاب",
	"شرموط",
	"شرموطة",
	"منيوك",
	"منيوكة",
	"عرص",
	"ديوث",
	"خنيث",
	"طيز",
	"كس ام",
	"كس امه",
	"كس امها",
	"كس امك",
	"كس اختك",
	"كسمك",
}

// innocentTokens look like a listed word with a prefix but are other words:
// stuck, and spat.
var innocentTokens = map[string]bool{
	"لزق":  true,
	"لزقه": true,
	"بزق":  true,
}

// latinProfanity covers English, and Arabic written in Latin letters. It is
// matched against single words after normalization.
var latinProfanity = regexp.MustCompile(`^(?:` + strings.Join([]string{
	`(?:mother)?f+u+c+k+(?:e+r+s*|i+n+g*|e+d+|s+|u+p+)?`,
	`(?:bull|horse)?s+h+i+t+(?:s+|t*y+|t*i+e+s+t*|h+e+a+d+s*|h+o+l+e+s*)?`,
	`(?:son)?b+i+t+c+h+(?:e+s+|y+|i+n+g*)?`,
	`a+s+s+h+o+l+e+s*`,
	`d+i+c+k+h+e+a+d+s*`,
	`b+a+s+t+a+r+d+s*`,
	`c+u+n+t+s*`,
	`w+h+o+r+e+s*`,
	`s+l+u+t+(?:s+|t+y+)?`,
	`f+a+g+g+o+t+s*`,
	`n+i+g+g+(?:e+r+|a+)s*`,
	`r+e+t+a+r+d+(?:s+|e+d+)?`,
	`stfu`,
	`k+o+s+o+m+(?:a+k|e+k|a+h?|h+a+)`,
	`(?:el|al)?(?:g|q)(?:a|e)?(?:7|h)ba+h?`,
	`(?:el|al)?sh+a?r+mo+u?ta?h?`,
	`(?:el|al)?(?:7|h)mar+a?h?`,
	`(?:el|al)?kh+a?ra+`,
	`(?:el|al)?5a?ra+`,
	`(?:el|al)?kalba?h?`,
	`(?:el|al)?(?:7|h)aywana?h?`,
	`many(?:oo|ou|u)k+a?h?`,
}, "|") + `)$`)

var latinProfanityPhrases = []string{
	"kos om",
	"kos omk",
	"kos omak",
	"kos omik",
	"kos omah",
	"kos omha",
	"kos omaha",
	"kos okhtak",
}

// ContainsProfanity reports whether the text has a strong swear word or insult
// in English, Arabic, or Arabic written in Latin letters. It works offline, so
// it still applies when the outside content check is down.
func ContainsProfanity(text string) bool {
	normalized := profanityTokens(normalizePolicyWarningText(text))
	if normalized == "" {
		return false
	}

	if containsAnyPolicyPhrase(normalized, arabicProfanity) ||
		containsAnyPolicyPhrase(normalized, latinProfanityPhrases) {
		return true
	}

	for _, token := range strings.Fields(normalized) {
		if latinProfanity.MatchString(token) {
			return true
		}
	}
	return false
}

// profanityTokens blanks out innocentTokens. It also removes "this" and "you"
// where Gulf Arabic attaches them to the next word, as in هالكلب and يالكلب.
func profanityTokens(normalized string) string {
	tokens := strings.Fields(normalized)
	for i, token := range tokens {
		if innocentTokens[token] {
			tokens[i] = "-"
			continue
		}
		for _, prefix := range []string{"هال", "يال"} {
			if rest := strings.TrimPrefix(token, prefix); rest != token && rest != "" {
				tokens[i] = rest
				break
			}
		}
	}
	return strings.Join(tokens, " ")
}
