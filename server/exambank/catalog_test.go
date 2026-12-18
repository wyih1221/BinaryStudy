package exambank

import (
	"bytes"
	"encoding/xml"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io/fs"
	"regexp"
	"strings"
	"testing"
)

func TestCatalogAssets(t *testing.T) {
	referenced := make(map[string]bool)
	imageURL := regexp.MustCompile(`\]\(/api/exam-assets/([^\n)]+)\)`)
	for id, q := range catalog {
		bodies := []string{q.Stem, q.Explanation}
		for _, option := range q.Options {
			bodies = append(bodies, option.Text)
		}
		for _, body := range bodies {
			for _, match := range imageURL.FindAllStringSubmatch(body, -1) {
				if !strings.HasPrefix(match[1], id+"/") {
					t.Errorf("%s uses another question's asset %s", id, match[1])
				}
				referenced[match[1]] = true
			}
		}
	}
	paths, err := fs.Glob(files, "questions/*/*")
	if err != nil || len(paths) == 0 || len(paths) != len(referenced) {
		t.Fatalf("assets=%d, referenced=%d, err=%v", len(paths), len(referenced), err)
	}
	for _, path := range paths {
		name := strings.TrimPrefix(path, "questions/")
		data, err := ReadAsset(name)
		if err != nil || !referenced[name] {
			t.Errorf("%s: unreadable or unreferenced asset: %v", path, err)
			continue
		}
		if !strings.HasSuffix(name, ".svg") {
			if _, _, err := image.DecodeConfig(bytes.NewReader(data)); err != nil {
				t.Errorf("%s: %v", path, err)
			}
			continue
		}
		var svg struct {
			XMLName xml.Name `xml:"http://www.w3.org/2000/svg svg"`
		}
		if err := xml.Unmarshal(data, &svg); err != nil {
			t.Errorf("%s: %v", path, err)
		}
		if strings.Contains(strings.ToLower(string(data)), "<foreignobject") {
			t.Errorf("%s: HTML inside SVG does not render in image mode", path)
		}
	}
}
