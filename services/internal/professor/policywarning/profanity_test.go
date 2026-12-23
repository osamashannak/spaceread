package policywarning

import "testing"

func TestContainsProfanity(t *testing.T) {
	tests := map[string]bool{
		// Arabic, with prefixes, suffixes, stretched letters and diacritics.
		"اسلوبه خرا":             true,
		"خراااااا":               true,
		"والله انه زقققق":        true,
		"أزبل دكتور":             true,
		"بنت كلب":                true,
		"هذا الكلب":              true,
		"الله ياخذه هالكلب":      true,
		"يالحمار":                true,
		"واحد خسيس ونذل":         true,
		"راح لزق ويهه في ويهي":   false,
		"هالدكتور زين":           false,
		"غبي وحقيرة":             true,
		"كس امه هالدكتور":        true,
		"حِمار":                  true,
		"صوته واطي بس شرحه زين":  false,
		"الشرح زبالة":            false,
		"مابا اكل تبن":           false,
		"الدكتور شديد في الحضور": false,
		"الكسر العشري والكسل":    false,
		"":                       false,

		// Arabic in Latin letters.
		"hal doctor 7mar":              true,
		"wayed khara":                  true,
		"kos omah":                     true,
		"ibn el ga7ba":                 true,
		"el doctor wayed zain":         false,
		"sahla w tayba":                false,
		"The Sahara field trip was ok": false,

		// English.
		"This is FUCKING hard":             true,
		"shittt class":                     true,
		"such a bitch":                     true,
		"motherfucker":                     true,
		"I passed the class, great assets": false,
		"Scunthorpe, Dickens and shiitake": false,
		"Hard exams, unfair grading":       false,
	}
	for text, want := range tests {
		if got := ContainsProfanity(text); got != want {
			t.Errorf("ContainsProfanity(%q) = %v, want %v", text, got, want)
		}
	}
}
