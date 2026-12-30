package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"path"
	"strconv"
	"strings"
	"unicode/utf8"
)

const (
	assistantFileMaxBytes = 5 << 20
	assistantFileMaxChars = 100000
)

var (
	errAssistantOffice    = errors.New("文档损坏或结构不受支持，请重新另存为 DOCX 或 XLSX")
	errAssistantImage     = errors.New("暂时无法读取图片，请将图片内容转成文字后上传")
	errAssistantEncrypted = errors.New("不支持加密文档，请解除加密后上传")
)

func parseAssistantFile(ctx context.Context, name string, data []byte) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", fmt.Errorf("文件解析已取消或超时：%w", err)
	}
	if len(data) > assistantFileMaxBytes {
		return "", fmt.Errorf("文件大小为 %d 字节，超过 5 MiB（%d 字节）上限，请拆分后上传", len(data), assistantFileMaxBytes)
	}
	var body string
	switch strings.ToLower(path.Ext(name)) {
	case ".txt", ".md", ".markdown", ".json", ".csv", ".tsv", ".xml", ".yaml", ".yml", ".html", ".htm", ".css", ".js", ".ts", ".tsx", ".jsx", ".py", ".go", ".java", ".c", ".cpp", ".h", ".sql", ".sh", ".log", ".ini", ".toml":
		if !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
			return "", errors.New("无法读取二进制或非 UTF-8 文件，请另存为 UTF-8 文本")
		}
		body = strings.TrimPrefix(string(data), "\ufeff")
	case ".docx", ".xlsx":
		doc, err := openAssistantOffice(ctx, data)
		if err != nil {
			return "", err
		}
		if strings.EqualFold(path.Ext(name), ".docx") {
			err = doc.word()
		} else {
			err = doc.workbook()
		}
		if err != nil {
			return "", err
		}
		if doc.count > assistantFileMaxChars+1 {
			if doc.trailingNewline {
				doc.count--
			}
			return "", assistantFileTooLong(doc.count)
		}
		body = strings.TrimSuffix(doc.text.String(), "\n")
	case ".jpg", ".jpeg", ".gif", ".bmp", ".png", ".webp", ".tiff", ".svg", ".heic":
		return "", errAssistantImage
	default:
		return "", errors.New("不支持该文件格式，请上传文本、代码、DOCX 或 XLSX 文件")
	}
	body = strings.ReplaceAll(strings.ReplaceAll(body, "\r\n", "\n"), "\r", "\n")
	if strings.TrimSpace(body) == "" {
		return "", errors.New("文件内容为空，请上传含有正文的文件")
	}
	if n := utf8.RuneCountInString(body); n > assistantFileMaxChars {
		return "", assistantFileTooLong(n)
	}
	return body, nil
}

func assistantFileTooLong(n int) error {
	return fmt.Errorf("文件正文为 %d 字符，超过 %d 字符上限，请拆分后上传", n, assistantFileMaxChars)
}

type assistantOffice struct {
	ctx             context.Context
	parts           map[string]*zip.File
	text            strings.Builder
	count           int
	trailingNewline bool
}

// Repeated shared-string references may expand far beyond the XML size.
// Keep counting the exact length without buffering over-limit output.
func (d *assistantOffice) appendText(s string) {
	d.appendCounted(s, utf8.RuneCountInString(s))
}

func (d *assistantOffice) appendCounted(s string, n int) {
	d.count += n
	d.trailingNewline = strings.HasSuffix(s, "\n")
	if d.count <= assistantFileMaxChars+1 {
		d.text.WriteString(s)
	}
}

func openAssistantOffice(ctx context.Context, data []byte) (*assistantOffice, error) {
	if bytes.HasPrefix(data, []byte("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")) {
		return nil, errAssistantEncrypted
	}
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, errAssistantOffice
	}
	if len(archive.File) > 2048 {
		return nil, errors.New("文档内部文件超过 2048 项，请拆分后上传")
	}
	d := &assistantOffice{ctx: ctx, parts: make(map[string]*zip.File)}
	remaining := uint64(32 << 20)
	for _, f := range archive.File {
		if f.Flags&1 != 0 {
			return nil, errAssistantEncrypted
		}
		if f.UncompressedSize64 > remaining {
			return nil, errors.New("文档解压后超过 32 MiB，请拆分后上传")
		}
		remaining -= f.UncompressedSize64
		if strings.HasPrefix(f.Name, "word/media/") || strings.HasPrefix(f.Name, "xl/media/") {
			return nil, errAssistantImage
		}
		if d.parts[f.Name] != nil {
			return nil, errAssistantOffice
		}
		d.parts[f.Name] = f
	}
	return d, nil
}

func (d *assistantOffice) readXML(part, root string, visit func(xml.Token) error) error {
	f := d.parts[part]
	if f == nil {
		return errAssistantOffice
	}
	delete(d.parts, part)
	r, err := f.Open()
	if err != nil {
		return errAssistantOffice
	}
	defer r.Close()
	decoder := xml.NewDecoder(r)
	depth := 0
	seen := false
	for {
		if err := d.ctx.Err(); err != nil {
			return fmt.Errorf("文件解析已取消或超时：%w", err)
		}
		token, err := decoder.Token()
		if err == io.EOF && seen && depth == 0 {
			return nil
		}
		if err != nil {
			return errAssistantOffice
		}
		switch v := token.(type) {
		case xml.StartElement:
			if depth == 0 {
				if seen || v.Name.Local != root {
					return errAssistantOffice
				}
				seen = true
			}
			depth++
			if depth > 128 {
				return errAssistantOffice
			}
			switch v.Name.Local {
			case "drawing", "pict", "blip", "picture", "legacyDrawing":
				return errAssistantImage
			case "altChunk", "object", "oleObject":
				return errors.New("无法读取嵌入对象，请转为纯文本后上传")
			}
		case xml.EndElement:
			depth--
		case xml.CharData:
			if depth == 0 && strings.TrimSpace(strings.TrimPrefix(string(v), "\ufeff")) != "" {
				return errAssistantOffice
			}
		}
		if err := visit(token); err != nil {
			return err
		}
	}
}

func (d *assistantOffice) word() error {
	inText := false
	return d.readXML("word/document.xml", "document", func(token xml.Token) error {
		switch v := token.(type) {
		case xml.StartElement:
			switch v.Name.Local {
			case "t":
				inText = true
			case "tab":
				d.appendText("\t")
			case "br", "cr":
				d.appendText("\n")
			}
		case xml.CharData:
			if inText {
				d.appendText(string(v))
			}
		case xml.EndElement:
			if v.Name.Local == "t" {
				inText = false
			}
			if v.Name.Local == "p" {
				d.appendText("\n")
			}
		}
		return nil
	})
}

func assistantXMLAttr(element xml.StartElement, key string) string {
	for _, a := range element.Attr {
		if a.Name.Local == key {
			return a.Value
		}
	}
	return ""
}

type assistantSheetText struct {
	text string
	size int
}

func (d *assistantOffice) workbook() error {
	targets := map[string]string{}
	err := d.readXML("xl/_rels/workbook.xml.rels", "Relationships", func(token xml.Token) error {
		if v, ok := token.(xml.StartElement); ok && v.Name.Local == "Relationship" {
			id, target := assistantXMLAttr(v, "Id"), assistantXMLAttr(v, "Target")
			if id == "" || target == "" || targets[id] != "" {
				return errAssistantOffice
			}
			if !strings.HasPrefix(target, "/") {
				target = path.Join("xl", target)
			}
			targets[id] = strings.TrimPrefix(target, "/")
		}
		return nil
	})
	if err != nil {
		return err
	}
	var shared []assistantSheetText
	if d.parts["xl/sharedStrings.xml"] != nil {
		var item strings.Builder
		inText := false
		err = d.readXML("xl/sharedStrings.xml", "sst", func(token xml.Token) error {
			switch v := token.(type) {
			case xml.StartElement:
				inText = v.Name.Local == "t"
			case xml.CharData:
				if inText {
					item.Write(v)
				}
			case xml.EndElement:
				inText = false
				if v.Name.Local == "si" {
					if len(shared) >= assistantFileMaxChars {
						return errors.New("共享字符串超过 100000 项，请拆分工作簿")
					}
					s := item.String()
					if strings.TrimSpace(s) == "" {
						s = ""
					}
					shared = append(shared, assistantSheetText{s, utf8.RuneCountInString(s)})
					item.Reset()
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	sheets := 0
	err = d.readXML("xl/workbook.xml", "workbook", func(token xml.Token) error {
		v, ok := token.(xml.StartElement)
		if !ok || v.Name.Local != "sheet" {
			return nil
		}
		sheets++
		part := targets[assistantXMLAttr(v, "id")]
		name := assistantXMLAttr(v, "name")
		if !strings.HasPrefix(part, "xl/worksheets/") || name == "" {
			return errAssistantOffice
		}
		return d.sheet(part, name, shared)
	})
	if err != nil {
		return err
	}
	if sheets == 0 {
		return errAssistantOffice
	}
	return nil
}

func (d *assistantOffice) sheet(part, name string, shared []assistantSheetText) error {
	var value, formula strings.Builder
	var kind, field string
	col, prev := 0, 0
	inRow := false
	first := true
	return d.readXML(part, "worksheet", func(token xml.Token) error {
		switch v := token.(type) {
		case xml.StartElement:
			field = v.Name.Local
			switch field {
			case "row":
				if inRow {
					return errAssistantOffice
				}
				inRow = true
				prev, col = 0, 0
			case "c":
				if !inRow {
					return errAssistantOffice
				}
				lastCol := col
				kind = assistantXMLAttr(v, "t")
				value.Reset()
				formula.Reset()
				ref := assistantXMLAttr(v, "r")
				if ref == "" {
					col++
				} else {
					col = 0
					for _, letter := range ref {
						if letter < 'A' || letter > 'Z' {
							break
						}
						col = col*26 + int(letter-'A'+1)
						if col > 16384 {
							return errAssistantOffice
						}
					}
				}
				if col <= lastCol || col > 16384 {
					return errAssistantOffice
				}
			}
		case xml.CharData:
			switch field {
			case "v", "t":
				value.Write(v)
			case "f":
				formula.Write(v)
			}
		case xml.EndElement:
			field = ""
			switch v.Name.Local {
			case "row":
				inRow = false
				if prev > 0 {
					d.appendText("\n")
				}
			case "c":
				s := value.String()
				size := utf8.RuneCountInString(s)
				if kind == "s" {
					idx, err := strconv.Atoi(s)
					if err != nil || idx < 0 || idx >= len(shared) {
						return errAssistantOffice
					}
					s, size = shared[idx].text, shared[idx].size
				}
				if s == "" && formula.Len() > 0 {
					s = "=" + formula.String()
					size = utf8.RuneCountInString(s)
				}
				if size == 0 {
					return nil
				}
				if first {
					d.appendText("【" + name + "】\n")
					first = false
				}
				gap := col - prev
				if prev == 0 {
					gap--
				}
				d.count += gap
				if d.count <= assistantFileMaxChars {
					d.text.WriteString(strings.Repeat("\t", gap))
				}
				d.appendCounted(s, size)
				prev = col
			}
		}
		return nil
	})
}
