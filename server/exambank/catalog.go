package exambank

import (
	"embed"
	"fmt"
	"io/fs"
	"regexp"
	"sort"
	"strings"
)

//go:embed questions
var files embed.FS

var sectionHeading = regexp.MustCompile("(?m)^## (题干|[ABCD]|解析)\r?$")
var imageLink = regexp.MustCompile(`(!\[[^\]\n]*\]\()(?:/api/exam-assets/)?((exam-\d{4}-\d{2})/[A-Za-z0-9.-]+\.(?:svg|png|jpg))\)`)
var assetPath = regexp.MustCompile(`^exam-\d{4}-\d{2}/[A-Za-z0-9.-]+\.(?:svg|png|jpg)$`)

type Option struct {
	Key      string `json:"key"`
	Text     string `json:"text"`
	Analysis string `json:"analysis"`
}

type Question struct {
	Stem        string
	Options     []Option
	Explanation string
}

const (
	FirstYear = 2009
	LastYear  = 2027
)

var catalog = load()

func Lookup(id string) (Question, bool) {
	q, ok := catalog[id]
	return q, ok
}

func MatchingIDs(keyword string) []string {
	keyword = strings.ToLower(keyword)
	var ids []string
	for id, q := range catalog {
		if q.matches(keyword) {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	return ids
}

func (q Question) matches(keyword string) bool {
	if strings.Contains(strings.ToLower(q.Stem), keyword) ||
		strings.Contains(strings.ToLower(q.Explanation), keyword) {
		return true
	}
	for _, option := range q.Options {
		if strings.Contains(strings.ToLower(option.Text), keyword) {
			return true
		}
	}
	return false
}

func ReadAsset(path string) ([]byte, error) {
	if !assetPath.MatchString(path) {
		return nil, fs.ErrNotExist
	}
	return files.ReadFile("questions/" + path)
}

func ImagePaths(markdown string) []string {
	var paths []string
	for _, match := range imageLink.FindAllStringSubmatch(markdown, -1) {
		paths = append(paths, match[2])
	}
	return paths
}

func load() map[string]Question {
	questions := make(map[string]Question, (LastYear-FirstYear+1)*47)
	for year := FirstYear; year <= LastYear; year++ {
		for number := 1; number <= 47; number++ {
			id := fmt.Sprintf("exam-%d-%02d", year, number)
			var names []string
			if number <= 40 {
				names = []string{"题干", "A", "B", "C", "D", "解析"}
			} else {
				names = []string{"题干", "解析"}
			}
			question, err := readQuestion(id, names)
			if err != nil {
				panic(err)
			}
			questions[id] = question
		}
	}
	return questions
}

func readQuestion(id string, names []string) (Question, error) {
	data, err := files.ReadFile("questions/" + id + ".md")
	if err != nil {
		return Question{}, err
	}
	text := string(data)
	headings := sectionHeading.FindAllStringSubmatchIndex(text, -1)
	if len(headings) != len(names) {
		return Question{}, fmt.Errorf("%s: Markdown 缺少固定章节或章节重复", id)
	}
	bodies := make([]string, len(names))
	for i, heading := range headings {
		if text[heading[2]:heading[3]] != names[i] {
			return Question{}, fmt.Errorf("%s: Markdown 章节顺序错误", id)
		}
		end := len(text)
		if i+1 < len(headings) {
			end = headings[i+1][0]
		}
		body := strings.TrimSpace(text[heading[1]:end])
		if body == "" {
			return Question{}, fmt.Errorf("%s: %s 为空", id, names[i])
		}
		for _, match := range imageLink.FindAllStringSubmatch(body, -1) {
			if match[3] != id {
				return Question{}, fmt.Errorf("%s: 图片属于 %s", id, match[3])
			}
			if _, err := ReadAsset(match[2]); err != nil {
				return Question{}, fmt.Errorf("%s: 图片 %s: %w", id, match[2], err)
			}
		}
		bodies[i] = imageLink.ReplaceAllString(body, "${1}/api/exam-assets/${2})")
	}
	if len(names) == 2 {
		return Question{Stem: bodies[0], Options: []Option{}, Explanation: bodies[1]}, nil
	}
	q := Question{Stem: bodies[0], Explanation: bodies[5]}
	for i, key := range names[1:5] {
		q.Options = append(q.Options, Option{Key: key, Text: bodies[i+1]})
	}
	return q, nil
}
