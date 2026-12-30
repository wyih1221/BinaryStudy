package main

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
)

func assistantOfficeFixture(t *testing.T, parts map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for path, body := range parts {
		f, err := w.Create(path)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = f.Write([]byte(body)); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestParseAssistantFileText(t *testing.T) {
	body := strings.Repeat("😀", 99993) + "[内容已截断]"
	for _, ext := range strings.Fields("txt MD markdown json csv tsv xml yaml yml html htm css js ts tsx jsx py go java c cpp h sql sh log ini toml") {
		got, err := parseAssistantFile(t.Context(), "试卷."+ext, []byte(body))
		if err != nil || got != body {
			t.Fatalf("%s: %v", ext, err)
		}
	}
	got, err := parseAssistantFile(t.Context(), "代码.py", []byte("\ufeff  x\r\ny\r"))
	if err != nil || got != "  x\ny\n" {
		t.Fatalf("%q %v", got, err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := parseAssistantFile(ctx, "x.txt", []byte("ok")); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestParseAssistantFileReject(t *testing.T) {
	doc := func(body string) []byte {
		return assistantOfficeFixture(t, map[string]string{"word/document.xml": body})
	}
	for _, tc := range []struct {
		name   string
		data   []byte
		reason string
	}{
		{"x.txt", []byte(strings.Repeat("😀", 100001)), "100001"},
		{"x.txt", make([]byte, 5242881), "5242881"},
		{"x.txt", []byte(" \n "), "空"},
		{"x.txt", []byte{0xff, 0}, "UTF-8"},
		{"x.exe", []byte("text"), "格式"},
		{"x.png", []byte("picture"), "图片"},
		{"x.docx", []byte("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"), "加密"},
		{"x.docx", doc("<document><t>partial</t>"), "损坏"},
		{"x.docx", doc("<document><drawing/></document>"), "图片"},
		{"x.docx", doc(strings.Repeat(" ", (32<<20)+1)), "解压"},
		{"x.xlsx", doc("<document/>"), "损坏"},
		{"x.xlsx", []byte("invalid"), "损坏"},
	} {
		if got, err := parseAssistantFile(t.Context(), tc.name, tc.data); got != "" || err == nil || !strings.Contains(err.Error(), tc.reason) {
			t.Errorf("%s want %s, got len=%d err=%v", tc.name, tc.reason, len(got), err)
		}
	}
}

func TestParseAssistantFileWord(t *testing.T) {
	data := assistantOfficeFixture(t, map[string]string{"word/document.xml": `<w:document xmlns:w="word"><w:body><w:p><w:r><w:t>题&amp;解</w:t><w:tab/><w:t>A</w:t></w:r></w:p><w:p><w:t>末题</w:t><w:br/><w:t>B</w:t></w:p></w:body></w:document>`})
	if got, err := parseAssistantFile(t.Context(), "试卷.DOCX", data); err != nil || got != "题&解\tA\n末题\nB" {
		t.Fatalf("%q %v", got, err)
	}
	for _, n := range []int{100000, 100001} {
		text := strings.Repeat("😀", n)
		data := assistantOfficeFixture(t, map[string]string{"word/document.xml": "<document><body><p><t>" + text + "</t></p></body></document>"})
		got, err := parseAssistantFile(t.Context(), "试卷.docx", data)
		if n == 100000 && (err != nil || got != text) || n == 100001 && (err == nil || got != "" || !strings.Contains(err.Error(), "100001")) {
			t.Fatalf("n=%d len=%d err=%v", n, len(got), err)
		}
	}
}

func TestParseAssistantFileWorkbook(t *testing.T) {
	parts := map[string]string{
		"xl/workbook.xml":            `<workbook xmlns:r="rels"><sheets><sheet name="卷一" r:id="b"/><sheet name="答案" r:id="a"/></sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="a" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="b" Target="worksheets/sheet2.xml"/></Relationships>`,
		"xl/sharedStrings.xml":       `<sst><si><r><t>第</t></r><r><t>一题</t></r></si></sst>`,
		"xl/worksheets/sheet2.xml":   `<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="C1"><v>42</v></c></row></sheetData></worksheet>`,
		"xl/worksheets/sheet1.xml":   `<worksheet><sheetData><row><c t="inlineStr"><is><t>末题答案</t></is></c></row></sheetData></worksheet>`,
	}
	parse := func() (string, error) {
		return parseAssistantFile(t.Context(), "试卷.xlsx", assistantOfficeFixture(t, parts))
	}
	got, err := parse()
	if err != nil || !strings.Contains(got, "第一题\t\t42") || !strings.HasSuffix(got, "末题答案") || strings.Index(got, "卷一") < 0 || strings.Index(got, "答案") < strings.Index(got, "42") {
		t.Fatalf("%q %v", got, err)
	}
	delete(parts, "xl/worksheets/sheet1.xml")
	if got, err = parse(); got != "" || err == nil {
		t.Fatalf("missing sheet: %q %v", got, err)
	}
	parts["xl/worksheets/sheet1.xml"] = `<worksheet><sheetData><row><c r="A1"/><c r="A1"><v>4</v></c></row></sheetData></worksheet>`
	if got, err = parse(); got != "" || err == nil {
		t.Fatalf("duplicate cell: %q %v", got, err)
	}
	parts["xl/worksheets/sheet1.xml"] = `<worksheet><sheetData><row><c t="s"><v>0</v></c></row></sheetData></worksheet>`
	parts["xl/sharedStrings.xml"] = "<sst><si><t>" + strings.Repeat("题", 50000) + "</t></si></sst>"
	if got, err = parse(); got != "" || err == nil || !strings.Contains(err.Error(), "100015") {
		t.Fatalf("shared references: len=%d %v", len(got), err)
	}
}
