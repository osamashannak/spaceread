// Package requestcheck compares students' requests to add a professor with the universities' own
// staff lists, and settles the clear ones.
package requestcheck

import (
	"cmp"
	"context"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"

	"github.com/osamashannak/uaeu-space/services/internal/requestcheck/directory"
	"github.com/osamashannak/uaeu-space/services/pkg/logging"
)

// Result is what should happen with a request.
type Result string

const (
	// Add means that the university lists the professor and SpaceRead doesn't yet.
	Add Result = "add"
	// Listed means that the professor is already on SpaceRead.
	Listed Result = "listed"
	// Dismiss means that the request doesn't name anyone.
	Dismiss Result = "dismiss"
	// Unclear leaves the request to a person.
	Unclear Result = "unclear"
)

// Request is a student's request that is still waiting.
type Request struct {
	ID         int64
	Name       string
	Email      string
	University string
	// SessionID tells the students apart.
	SessionID int64
}

// Professor is someone who is on SpaceRead already.
type Professor struct {
	Name       string
	Aliases    []string
	Email      string
	University string
	College    string
	Visible    bool
}

// Teacher is someone in UAEU's class search, which has new teachers before the staff lists do.
type Teacher struct {
	Name    string
	Email   string
	College string
}

// Check is the outcome for one request. The details are the official ones, and are empty when nobody was found.
type Check struct {
	RequestID  int64
	Result     Result
	Note       string
	Name       string
	Email      string
	University string
	College    string
	URL        string
}

const (
	classSearchUniversity = "United Arab Emirates University"
	classSearchURL        = "https://eservices.uaeu.ac.ae/StudentRegistrationSsb/ssb/term/termSelection?mode=search"
	unknownCollege        = "Unknown"

	// How many students have to give the same address when the university doesn't publish one.
	agreeingStudents = 2
)

// The class search shows names like "Faculty 01, MREN TBA" until a teacher is chosen.
var placeholder = regexp.MustCompile(`(?i)\bTB[AS]\b`)

// person is one human, put together from SpaceRead, a staff list and the class search.
type person struct {
	university string
	names      [][]string
	professor  *Professor
	listed     *directory.Person
	teacher    *Teacher
}

func (p *person) add(name string) {
	if words := nameWords(name); len(words) > 0 {
		p.names = append(p.names, words)
	}
}

func (p *person) closeness(words []string) closeness {
	best := different
	for _, name := range p.names {
		best = max(best, compareNames(words, name))
	}
	return best
}

// sharesWord reports whether one of the words is in the name of the person, for requests that also
// have their address. No words at all can't be wrong.
func (p *person) sharesWord(words []string) bool {
	return len(words) == 0 || slices.ContainsFunc(words, func(word string) bool {
		return slices.ContainsFunc(p.names, func(name []string) bool { return matchWords([]string{word}, name, closeWords) })
	})
}

func (p *person) teaches() bool {
	return p.professor != nil || p.teacher != nil || p.listed.Teaches()
}

func (p *person) officialName() string {
	if p.listed != nil {
		return p.listed.Name
	}
	return p.teacher.Name
}

// email is the address that the university itself gives.
func (p *person) email() string {
	if p.listed != nil && p.listed.Email != "" {
		return p.listed.Email
	}
	if p.teacher != nil {
		return p.teacher.Email
	}
	return ""
}

type university struct {
	source directory.Source
	people []*person
	// problem is set when the staff list couldn't be loaded, so not finding someone means nothing.
	problem error
	// colleges has the names that SpaceRead already uses, by their plain form.
	colleges map[string]string
}

// Checker holds everything that requests are compared with.
type Checker struct {
	client       *directory.Client
	sources      []directory.Source
	universities map[string]*university
	byEmail      map[string]*person
}

// NewChecker loads the staff lists of the universities that have requests waiting.
func NewChecker(ctx context.Context, client *directory.Client, sources []directory.Source, requests []Request, professors []Professor, teachers []Teacher) *Checker {
	checker := &Checker{client: client, sources: sources, universities: map[string]*university{}, byEmail: map[string]*person{}}
	needed := map[string]bool{}
	for _, request := range requests {
		needed[universityOf(request, sources)] = true
	}
	for _, source := range sources {
		current := &university{source: source}
		checker.universities[source.University] = current
		var listed []directory.Person
		if needed[source.University] {
			if listed, current.problem = source.List(ctx, client); current.problem != nil {
				logging.FromContext(ctx).Errorf("could not read the staff list of %s: %v", source.University, current.problem)
			} else {
				logging.FromContext(ctx).Infof("read %d people on the staff list of %s", len(listed), source.University)
			}
		}
		// The first entry for someone counts, so the ones that were looked up by hand go before the list.
		listed = append(slices.Clone(directory.Confirmed(source.University)), listed...)
		var known []Teacher
		if source.University == classSearchUniversity {
			known = teachers
		}
		current.fill(professors, listed, known)
		for _, someone := range current.people {
			if someone.professor != nil {
				checker.byEmail[strings.ToLower(someone.professor.Email)] = someone
			}
			if email := someone.email(); email != "" && checker.byEmail[email] == nil {
				checker.byEmail[email] = someone
			}
		}
	}
	return checker
}

func (u *university) fill(professors []Professor, listed []directory.Person, teachers []Teacher) {
	byEmail := map[string]*person{}
	counts := map[string]map[string]int{}
	for i := range professors {
		professor := &professors[i]
		if professor.University != u.source.University {
			continue
		}
		someone := &person{university: professor.University, professor: professor}
		for _, name := range append([]string{professor.Name}, professor.Aliases...) {
			someone.add(name)
		}
		u.people = append(u.people, someone)
		byEmail[strings.ToLower(professor.Email)] = someone
		if plain := plainCollege(professor.College); plain != "" {
			if counts[plain] == nil {
				counts[plain] = map[string]int{}
			}
			counts[plain][professor.College]++
		}
	}
	u.colleges = map[string]string{}
	for plain, names := range counts {
		u.colleges[plain] = slices.MaxFunc(slices.Sorted(maps.Keys(names)), func(a, b string) int { return cmp.Compare(names[a], names[b]) })
	}

	shared := sharedAddresses(listed)
	for i := range listed {
		entry := listed[i]
		if shared[entry.Email] {
			entry.Email = ""
		}
		someone := byEmail[entry.Email]
		if someone == nil {
			someone = u.only(nameWords(entry.Name), sameName)
		}
		if someone == nil {
			someone = &person{university: u.source.University}
			u.people = append(u.people, someone)
		}
		for _, name := range append([]string{entry.Name}, entry.OtherNames...) {
			someone.add(name)
		}
		// Some people are on several lists, and not every list has their address or that they teach.
		if someone.listed == nil || (someone.listed.Email == "" && entry.Email != "") || (!someone.listed.Teaches() && entry.Teaches()) {
			someone.listed = &entry
		}
		if entry.Email != "" && byEmail[entry.Email] == nil {
			byEmail[entry.Email] = someone
		}
	}

	for i := range teachers {
		teacher := &teachers[i]
		if placeholder.MatchString(teacher.Name) {
			continue
		}
		someone := byEmail[teacher.Email]
		if someone == nil {
			someone = u.only(nameWords(teacher.Name), sameWords)
		}
		if someone == nil {
			someone = &person{university: u.source.University}
			u.people = append(u.people, someone)
		}
		someone.add(teacher.Name)
		if someone.teacher == nil || someone.teacher.Email == "" {
			someone.teacher = teacher
		}
	}
}

// sharedAddresses finds the addresses that a list gives to different people, by mistake or for an office.
func sharedAddresses(people []directory.Person) map[string]bool {
	owners := map[string][]string{}
	shared := map[string]bool{}
	for _, entry := range people {
		if entry.Email == "" {
			continue
		}
		words := nameWords(entry.Name)
		if owner, ok := owners[entry.Email]; !ok {
			owners[entry.Email] = words
		} else if compareNames(owner, words) == different {
			shared[entry.Email] = true
		}
	}
	return shared
}

// only returns the one person whose name is at least this close, or nil when there are several.
func (u *university) only(words []string, least closeness) *person {
	if people, best := u.closest(words); best >= least && len(people) == 1 {
		return people[0]
	}
	return nil
}

// closest returns everyone whose name matches best.
func (u *university) closest(words []string) ([]*person, closeness) {
	best := partlyClose
	var people []*person
	for _, someone := range u.people {
		closeness := someone.closeness(words)
		if closeness < sameWords && !someone.teaches() {
			// Students ask for teachers, so another spelling is not enough to mean office staff.
			continue
		}
		switch {
		case closeness > best:
			best, people = closeness, []*person{someone}
		case closeness == best:
			people = append(people, someone)
		}
	}
	if len(people) == 0 {
		best = different
	}
	return people, best
}

var collegeWords = strings.NewReplacer("&", " and ", ",", " ", "department of", " ", "college of", " ", "school of", " ")

func plainCollege(name string) string {
	words := strings.Fields(collegeWords.Replace(strings.ToLower(name)))
	for i, word := range words {
		words[i] = strings.TrimSuffix(word, "s")
	}
	plain := strings.Join(words, " ")
	if plain == "-" || plain == strings.ToLower(unknownCollege) {
		return ""
	}
	return plain
}

// college returns the name that SpaceRead already uses for a college.
func (u *university) college(name string) string {
	plain := plainCollege(name)
	if plain == "" {
		return unknownCollege
	}
	if known := u.colleges[plain]; known != "" {
		return known
	}
	return name
}

// Check decides about every request.
func (c *Checker) Check(ctx context.Context, requests []Request) []Check {
	checks := make([]Check, len(requests))
	people := make([]*person, len(requests))
	for i, request := range requests {
		checks[i], people[i] = c.find(request)
	}

	// Some requests have little more than an address, and other students say whose it is.
	owners := map[string]*person{}
	for i, request := range requests {
		address, _ := cleanAddress(request, c.sources)
		if address == "" || people[i] == nil {
			continue
		}
		if owner, ok := owners[address]; ok && owner != people[i] {
			owners[address] = nil
		} else {
			owners[address] = people[i]
		}
	}
	found := map[*person][]int{}
	for i, request := range requests {
		if people[i] == nil && checks[i].Result == Unclear {
			address, _ := cleanAddress(request, c.sources)
			if owner := owners[address]; owner != nil && owner.sharesWord(requestedWords(request)) {
				people[i] = owner
			}
		}
		if people[i] != nil {
			found[people[i]] = append(found[people[i]], i)
		}
	}

	// Everyone who asked for the same person gets the same answer, and their addresses are compared.
	for someone, indexes := range found {
		asked := make([]Request, 0, len(indexes))
		for _, i := range indexes {
			asked = append(asked, requests[i])
		}
		check := c.settle(ctx, someone, asked)
		for _, i := range indexes {
			checks[i] = check
		}
	}
	for i, request := range requests {
		checks[i].RequestID = request.ID
	}
	c.countStudents(requests, people, checks)
	return checks
}

// countStudents says when several students gave the same address for someone who isn't on any list.
func (c *Checker) countStudents(requests []Request, people []*person, checks []Check) {
	students := map[string]map[int64]bool{}
	for i, request := range requests {
		if address, _ := cleanAddress(request, c.sources); address != "" && people[i] == nil {
			if students[address] == nil {
				students[address] = map[int64]bool{}
			}
			students[address][request.SessionID] = true
		}
	}
	for i, request := range requests {
		address, _ := cleanAddress(request, c.sources)
		if agree := len(students[address]); people[i] == nil && agree >= agreeingStudents {
			checks[i].Note += fmt.Sprintf(" %d students gave the address %s.", agree, address)
		}
	}
}

// requestedWords returns the words of the requested name. Some students write an address there.
func requestedWords(request Request) []string {
	if strings.Contains(request.Name, "@") {
		return nil
	}
	return nameWords(request.Name)
}

// universityOf trusts the address more than the chosen university, because some students pick the wrong one.
func universityOf(request Request, sources []directory.Source) string {
	if _, source := cleanAddress(request, sources); source != nil {
		return source.University
	}
	return request.University
}

// cleanAddress returns the university that an address belongs to, and the address without the usual
// slips: "mailto:" in front, or "zu.ac" at the end.
func cleanAddress(request Request, sources []directory.Source) (string, *directory.Source) {
	value := request.Email
	if value == "" && strings.Contains(request.Name, "@") {
		value = request.Name
	}
	value = strings.ToLower(strings.Map(func(r rune) rune {
		if r > ' ' && r < 0x7f {
			return r
		}
		return -1
	}, value))
	local, domain, ok := strings.Cut(strings.TrimPrefix(value, "mailto:"), "@")
	if !ok || local == "" {
		return "", nil
	}
	site, _, _ := strings.Cut(domain, ".")
	for i := range sources {
		if own, _, _ := strings.Cut(sources[i].Domain, "."); site == own {
			return local + "@" + sources[i].Domain, &sources[i]
		}
	}
	return "", nil
}

// find returns the person that a request means, or the check when it isn't clear who that is.
func (c *Checker) find(request Request) (Check, *person) {
	if placeholder.MatchString(request.Name) {
		return Check{Result: Dismiss, Note: "This is what the class search shows until a teacher is chosen."}, nil
	}
	words := requestedWords(request)
	address, source := cleanAddress(request, c.sources)

	if someone := c.byEmail[address]; someone != nil && address != "" {
		if someone.closeness(words) > different || (len(words) < 2 && someone.sharesWord(words)) {
			return Check{}, someone
		}
		// The address belongs to someone else, so only the name can say who is meant.
	}
	if !isFullName(request.Name) && address == "" {
		return Check{Result: Dismiss, Note: "One name and no university email aren't enough to tell who this is."}, nil
	}

	place := request.University
	if source != nil {
		place = source.University
	}
	note := "Not on the university's staff list."
	if place == classSearchUniversity {
		note = "Not on the university's staff list or in its class search."
	}
	if current := c.universities[place]; current != nil {
		people, best := current.closest(words)
		if len(people) == 1 && best > partlyClose {
			return Check{}, people[0]
		}
		if len(people) > 0 && best > closeSpelling {
			return Check{Result: Unclear, Note: "The name fits several people: " + names(people) + "."}, nil
		}
		if current.problem != nil {
			note = fmt.Sprintf("The university's staff list couldn't be read: %v.", current.problem)
		}
		if len(people) > 0 {
			note += " The name is close to " + names(people) + "."
		}
	}
	if isArabic(request.Name) {
		note += " The name is in Arabic, so only its consonants were compared."
	}
	for _, other := range c.sources {
		if other.University == place {
			continue
		}
		if someone := c.universities[other.University].only(words, sameName); someone != nil {
			return Check{Result: Unclear, Note: fmt.Sprintf("%s Someone with this name is at %s.", note, other.University)}, nil
		}
	}
	return Check{Result: Unclear, Note: note}, nil
}

func names(people []*person) string {
	var names []string
	for _, someone := range people {
		if len(names) == 4 {
			return strings.Join(names, ", ") + " and others"
		}
		if someone.professor != nil {
			names = append(names, someone.professor.Name)
		} else {
			names = append(names, someone.officialName())
		}
	}
	return strings.Join(names, ", ")
}

// settle decides about a person who was found, for everyone who asked for them.
func (c *Checker) settle(ctx context.Context, someone *person, asked []Request) Check {
	if professor := someone.professor; professor != nil {
		check := Check{Result: Listed, Note: "Already on SpaceRead.", Name: professor.Name, Email: professor.Email, University: professor.University, College: professor.College}
		if !professor.Visible {
			check.Result, check.Note = Unclear, "Already on SpaceRead, but hidden from the site."
		}
		return check
	}

	current := c.universities[someone.university]
	check := Check{Name: someone.officialName(), University: someone.university}
	if someone.listed != nil {
		check.College, check.URL = current.college(someone.listed.College), someone.listed.URL
		check.Note = "On the university's staff list."
		if someone.listed.Older {
			check.Note = "On an older staff page of the university."
		}
	} else {
		check.College, check.URL = current.college(someone.teacher.College), classSearchURL
		check.Note = "In the university's class search."
	}
	if !someone.teaches() {
		check.Result, check.Email = Unclear, someone.email()
		check.Note = fmt.Sprintf("On the university's staff list, but not as a teacher: %s.", cmp.Or(someone.listed.Title, "no title"))
		return check
	}

	check.Email = someone.email()
	if check.Email == "" && someone.listed != nil && current.source.Email != nil {
		email, err := current.source.Email(ctx, c.client, *someone.listed)
		if err != nil {
			logging.FromContext(ctx).Warnf("could not read %s: %v", someone.listed.URL, err)
		}
		check.Email = email
	}
	if check.Email == "" {
		var enough bool
		check.Email, enough = c.studentsAddress(someone, check.Name, asked)
		switch {
		case check.Email == "":
			check.Result = Unclear
			check.Note += " No email address was found."
			return check
		case !enough:
			check.Result = Unclear
			check.Note += " Only a student gave this email address."
			return check
		}
		check.Note += " The email address is from students."
	}

	if owner := c.byEmail[check.Email]; owner != nil && owner != someone {
		check.Result, check.Email = Unclear, ""
		check.Note = "The email address belongs to " + names([]*person{owner}) + "."
		return check
	}
	if similar := current.similar(someone, check.Name); similar != nil {
		check.Result = Unclear
		check.Note += fmt.Sprintf(" May already be on SpaceRead as %s, %s.", similar.professor.Name, similar.professor.Email)
		return check
	}
	check.Result = Add
	return check
}

// similar finds a professor on SpaceRead who may be the same person under another name and address.
// A professor who is on the staff list separately is someone else, and so is one whose name is only
// the middle of the other name.
func (u *university) similar(someone *person, name string) *person {
	words := nameWords(name)
	for _, other := range u.people {
		if other == someone || other.professor == nil || other.listed != nil {
			continue
		}
		first, last := sameEnds(name, other.professor.Name)
		switch closeness := other.closeness(words); {
		case closeness == sameName, closeness > partlyClose && first, closeness == partlyClose && first && last:
			return other
		}
	}
	return nil
}

// studentsAddress returns the address that most students gave, and whether that is enough to use it.
func (c *Checker) studentsAddress(someone *person, name string, asked []Request) (string, bool) {
	source := c.universities[someone.university].source
	students := map[string]map[int64]bool{}
	for _, request := range asked {
		address, from := cleanAddress(request, []directory.Source{source})
		if from == nil {
			continue
		}
		if students[address] == nil {
			students[address] = map[int64]bool{}
		}
		students[address][request.SessionID] = true
	}
	addresses := slices.SortedFunc(maps.Keys(students), func(a, b string) int {
		return cmp.Or(cmp.Compare(len(students[b]), len(students[a])), cmp.Compare(a, b))
	})
	if len(addresses) == 0 {
		return "", false
	}
	best := len(students[addresses[0]])
	if len(addresses) > 1 && best == len(students[addresses[1]]) {
		return addresses[0], false
	}
	if best >= agreeingStudents {
		return addresses[0], true
	}
	// One student is enough when the address spells the official name. Zayed University's addresses
	// always have the full first name.
	return addresses[0], addressFits(addresses[0], name, source.Domain != "zu.ac.ae")
}
