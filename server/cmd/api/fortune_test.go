package main

import (
	"strings"
	"testing"
)

func TestFortuneCatalogIntegrity(t *testing.T) {
	if len(fortuneCatalog) != 28 {
		t.Fatalf("expected 28 fortune lots, got %d", len(fortuneCatalog))
	}
	for i, lot := range fortuneCatalog {
		if lot.LotNo != i+1 {
			t.Fatalf("lot index %d has LotNo %d, want %d", i, lot.LotNo, i+1)
		}
		if !fortuneLevels[lot.Level] {
			t.Fatalf("lot %d has invalid level %q", lot.LotNo, lot.Level)
		}
		if strings.TrimSpace(lot.Title) == "" || strings.TrimSpace(lot.Summary) == "" {
			t.Fatalf("lot %d has empty title or summary", lot.LotNo)
		}
		if len(lot.Poem) != 4 {
			t.Fatalf("lot %d has %d poem lines, want 4", lot.LotNo, len(lot.Poem))
		}
		if strings.TrimSpace(lot.GoodFor) == "" || strings.TrimSpace(lot.AvoidFor) == "" {
			t.Fatalf("lot %d has empty GoodFor or AvoidFor", lot.LotNo)
		}
		if strings.TrimSpace(lot.Aspects.Rhythm) == "" || strings.TrimSpace(lot.Aspects.Focus) == "" || strings.TrimSpace(lot.Aspects.Mindset) == "" {
			t.Fatalf("lot %d has empty aspect guidance", lot.LotNo)
		}
	}
}

func TestValidateFortuneInput(t *testing.T) {
	cases := []struct {
		name        string
		input       fortuneInput
		wantSubject string
		wantWish    string
		wantOK      bool
	}{
		{"empty both", fortuneInput{Subject: "   ", Wish: "  "}, "", "", false},
		{"fallback wish to subject", fortuneInput{Subject: " 英语四级 ", Wish: ""}, "英语四级", "英语四级", true},
		{"explicit wish and subject", fortuneInput{Subject: "期末考试", Wish: "高数上岸"}, "期末考试", "高数上岸", true},
		{"subject too long", fortuneInput{Subject: strings.Repeat("学", 41), Wish: "高数"}, "", "", false},
		{"wish too long", fortuneInput{Subject: "", Wish: strings.Repeat("过", 81)}, "", "", false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			subject, wish, err := validateFortuneInput(tc.input)
			if (err == nil) != tc.wantOK {
				t.Fatalf("validateFortuneInput error = %v, wantOK = %t", err, tc.wantOK)
			}
			if tc.wantOK && (subject != tc.wantSubject || wish != tc.wantWish) {
				t.Fatalf("got (%q, %q), want (%q, %q)", subject, wish, tc.wantSubject, tc.wantWish)
			}
		})
	}
}

func TestPickFortuneLot(t *testing.T) {
	for i := 0; i < 40; i++ {
		lot, err := pickFortuneLot()
		if err != nil {
			t.Fatalf("pickFortuneLot failed: %v", err)
		}
		if lot.LotNo < 1 || lot.LotNo > len(fortuneCatalog) {
			t.Fatalf("picked out-of-range LotNo %d", lot.LotNo)
		}
	}
}
