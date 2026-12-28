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
	for page := 1; page <= sharjahMaxPages; page++ {
		query := url.Values{
			"sc_site": {"UoS"}, "sc_lang": {"en"}, "collegeID": {""}, "departmentID": {""}, "query": {""},
			"dataTemplate": {"{E0F9FA62-130D-4E52-9DCE-979E2CAC61E6}"}, "isCollegeOnly": {"false"},
			"pageNumber": {strconv.Itoa(page)}, "pageSize": {strconv.Itoa(sharjahPageSize)},
		}
		body, err := client.get(ctx, sharjahSearch+"?"+query.Encode(), client.pause)
		if err != nil {
			return nil, err
		}
		var result sharjahPage
		if err := json.Unmarshal(body, &result); err != nil {
			return nil, fmt.Errorf("decode page %d of the staff directory: %w", page, err)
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
		if len(result.StaffMembers) == 0 || page*sharjahPageSize >= result.TotalCount {
			break
		}
	}
	if len(people) == 0 {
		return nil, errNobody
	}
	return people, nil
}
