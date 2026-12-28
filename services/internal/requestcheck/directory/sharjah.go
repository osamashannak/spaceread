package directory

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
)

const (
	sharjahSite     = "https://www.sharjah.ac.ae"
	sharjahSearch   = "https://api.sharjah.ac.ae/api/search/staffdirectoryist/data"
	sharjahPageSize = 100
	sharjahMaxPages = 50
	// How many people can be missing before the list counts as broken.
	sharjahMaxBroken = 5
)

type sharjahPage struct {
	StaffMembers []struct {
		Title        string
		URL          string
		Designation  string
		AcademicRank string
		EmailText    string
		College      string
	}
	TotalCount int
}

// listSharjah uses the search behind the staff directory on the university's site.
func listSharjah(ctx context.Context, client *Client) ([]Person, error) {
	var people []Person
	broken := 0
	for page := 1; page <= sharjahMaxPages; page++ {
		result, err := loadSharjah(ctx, client, page, sharjahPageSize, &broken)
		if err != nil {
			return nil, err
		}
		for _, member := range result.StaffMembers {
			person := Person{
				Name:  cleanName(member.Title),
				Title: clean(member.AcademicRank + " " + member.Designation),
				URL:   sharjahSite + member.URL,
			}
			if college := clean(member.College); college != "" {
				person.College = "College of " + college
			}
			if emails := addressesIn(member.EmailText, "sharjah.ac.ae"); len(emails) == 1 {
				person.Email = emails[0]
			}
			people = append(people, person)
		}
		if page*sharjahPageSize >= result.TotalCount {
			break
		}
	}
	if len(people) == 0 {
		return nil, errNobody
	}
	return people, nil
}

// loadSharjah reads one page. The search answers with an error page when one of the people on a page
// breaks it, so that page is read again in smaller parts until only that person is missing.
func loadSharjah(ctx context.Context, client *Client, page, size int, broken *int) (sharjahPage, error) {
	query := url.Values{
		"sc_site": {"UoS"}, "sc_lang": {"en"}, "collegeID": {""}, "departmentID": {""}, "query": {""},
		"dataTemplate": {"{E0F9FA62-130D-4E52-9DCE-979E2CAC61E6}"}, "isCollegeOnly": {"false"},
		"pageNumber": {strconv.Itoa(page)}, "pageSize": {strconv.Itoa(size)},
	}
	var result sharjahPage
	body, err := client.get(ctx, sharjahSearch+"?"+query.Encode(), client.pause)
	if err != nil {
		return result, err
	}
	err = json.Unmarshal(body, &result)
	if err == nil {
		return result, nil
	}
	if size == 1 {
		if *broken++; *broken > sharjahMaxBroken {
			return result, fmt.Errorf("too much of the staff directory is broken, such as entry %d: %w", page, err)
		}
		return sharjahPage{}, nil
	}

	parts := 10
	result = sharjahPage{}
	for part := range parts {
		some, err := loadSharjah(ctx, client, (page-1)*parts+part+1, size/parts, broken)
		if err != nil {
			return result, err
		}
		result.StaffMembers = append(result.StaffMembers, some.StaffMembers...)
		result.TotalCount = max(result.TotalCount, some.TotalCount)
	}
	return result, nil
}
