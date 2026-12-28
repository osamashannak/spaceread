package requestcheck

import "testing"

func TestCompareNames(t *testing.T) {
	for _, test := range []struct {
		a, b string
		want closeness
	}{
		{"Bezzazi, Rachid", "Mr. Rachid Bezzazi", sameName},
		{"Nuseiba Al-Tarawneh", "Altarawneh, Nuseiba", sameName},
		{"Mohd. Tanveer Khan", "Khan, Muhammad Tanveer", sameName},
		{"Alaa Abdulla", "Alaa Abdallah", sameName},
		{"Abdel Aziz Baha", "Abdulaziz Baha", sameName},
		{"Tarek Abo El Wafa", "Tarek Abu Alwafa", closeSpelling},
		{"Dana Masha’al", "Dana Mashaal", sameName},
		{"Shamma M Al Nahyan", "Shamma AlNahyan", sameName},
		{"Noëlle Müller", "Noelle Muller", sameName},
		{"Lutfi Afiq-Rosli", "Lutfi Bin Rosli", sameWords},
		{"Mohamed Diwan", "Mohamed Diwan Mohideen Abdulhameed", sameWords},
		{"Rosli Lutfi HSSR103", "Lutfi Rosli", sameWords},
		{"Nuesiba Altarawneh", "Nuseiba Altarawneh", closeSpelling},
		{"Tamimount Enaji", "Ennaji, Tamimount", sameName},
		{"Arwa Alsannaq", "Arwa Al-Shannaq", closeSpelling},
		{"Fatima Awadhi", "Fatema Hasan Ali Alawadhi", partlyClose},
		{"Abdul Khizer", "Abdul Khizer", sameName},
		{"Abdalla Al Ali", "Abdul Hai Al-Alami", different},
		{"Alaa Abdalla", "Alaa Ahmed", different},
		{"Hala Omar", "Hana Omar", closeSpelling},
		{"Ali Omar", "Adi Omar", different},
		{"Rachid", "Rachid Bezzazi", different},
		{"رائد الفقير", "Raed Faqir", closeSpelling},
		{"عبدالرحيم الصمدي", "AbdalRaheem Al Smadi", closeSpelling},
		{"عبد الرحيم الصمدي", "AbdalRaheem Al Smadi", closeSpelling},
		{"وليد إبراهيم", "Ibrahim, Walid", closeSpelling},
		{"يوسف الحمادي", "Yousef Al Hammadi", closeSpelling},
		{"نورة خليل", "Khalil, Noura", closeSpelling},
		{"إبراهيم ملحم", "Ibrahim A.Th. Mlhem", partlyClose},
		{"د. شيخة عبدالله", "Shaikha Abdulla", closeSpelling},
		{"محمد القاسمي", "Mohammed Al Qasimi", closeSpelling},
		{"الدكتورة مريم حسن آل علي", "Mariam Hassan Al Ali", closeSpelling},
		{"محمد القاسمي", "Mohammed Al Mansoori", different},
		{"إبراهيم", "Ibrahim", different},
		{"رائد الفقير", "الفقير رائد", sameName},
	} {
		if got := compareNames(nameWords(test.a), nameWords(test.b)); got != test.want {
			t.Errorf("%q and %q: got %d, want %d (%q, %q)", test.a, test.b, got, test.want, nameWords(test.a), nameWords(test.b))
		}
	}
}

func TestAddressFits(t *testing.T) {
	for _, test := range []struct {
		address, name string
		initials      bool
		want          bool
	}{
		{"dana.al-haj@zu.ac.ae", "Dana Al Haj", false, true},
		{"aseel.khaleel@zu.ac.ae", "Aseel Dar Khaleel", false, true},
		{"nashat.jaradt@zu.ac.ae", "Nashat Jaradat", false, false},
		{"z11368@zu.ac.ae", "Nashat Jaradat", false, false},
		{"dana@zu.ac.ae", "Dana", false, false},
		{"dalhaj@zu.ac.ae", "Dana Al Haj", false, false},
		{"dalhaj@uaeu.ac.ae", "Dana Al Haj", true, true},
		{"dhaj@uaeu.ac.ae", "Dana Al Haj", true, true},
		{"d0haj@uaeu.ac.ae", "Dana Al Hajj", true, false},
	} {
		if got := addressFits(test.address, test.name, test.initials); got != test.want {
			t.Errorf("%s for %s: got %v", test.address, test.name, got)
		}
	}
}
