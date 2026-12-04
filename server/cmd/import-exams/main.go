package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/url"
	"os"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-sql-driver/mysql"
)

type option struct {
	Key      string   `json:"key"`
	Text     string   `json:"text"`
	Analysis string   `json:"analysis"`
	Figures  []string `json:"figures,omitempty"`
}

type examQuestion struct {
	Year        int      `json:"year"`
	Number      int      `json:"number"`
	Chapter     string   `json:"chapter"`
	Difficulty  string   `json:"difficulty"`
	Topics      []string `json:"topics"`
	Stem        string   `json:"stem"`
	Figures     []string `json:"figures,omitempty"`
	Options     []option `json:"options"`
	Answer      string   `json:"answer"`
	Explanation string   `json:"explanation"`
	SourceURL   string   `json:"sourceUrl"`
}

func (q examQuestion) subject() string {
	switch {
	case q.Number <= 11:
		return "数据结构"
	case q.Number <= 22:
		return "计算机组成原理"
	case q.Number <= 32:
		return "操作系统"
	default:
		return "计算机网络"
	}
}

func readQuestions(r io.Reader) ([]examQuestion, error) {
	decoder := json.NewDecoder(r)
	decoder.DisallowUnknownFields()
	var questions []examQuestion
	if err := decoder.Decode(&questions); err != nil {
		return nil, errors.New("无效的题库 JSON，请检查字段名和格式")
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return nil, errors.New("题库 JSON 后有额外内容")
	}
	if len(questions) != 720 {
		return nil, fmt.Errorf("需要 720 道选择题，实际为 %d 道", len(questions))
	}
	seen := make(map[[2]int]bool, 720)
	for i, q := range questions {
		id := [2]int{q.Year, q.Number}
		if q.Year < 2009 || q.Year > 2026 || q.Number < 1 || q.Number > 40 || seen[id] {
			return nil, fmt.Errorf("第 %d 条年份或题号无效或重复", i+1)
		}
		seen[id] = true
		if strings.TrimSpace(q.Stem) == "" || strings.TrimSpace(q.Chapter) == "" || utf8.RuneCountInString(q.Chapter) > 100 ||
			(q.Difficulty != "简单" && q.Difficulty != "中等" && q.Difficulty != "较难" && q.Difficulty != "未标注") || len(q.Topics) == 0 || len(q.Options) != 4 ||
			len(q.Answer) != 1 || !strings.Contains("ABCD", q.Answer) {
			return nil, fmt.Errorf("%d 年第 %d 题的题干、分类、选项或答案无效", q.Year, q.Number)
		}
		source, err := url.Parse(q.SourceURL)
		if err != nil || source.Scheme != "https" || source.Hostname() == "" || source.User != nil || len(q.SourceURL) > 512 {
			return nil, fmt.Errorf("%d 年第 %d 题缺少有效 HTTPS 来源", q.Year, q.Number)
		}
		topics := map[string]bool{}
		for j, topic := range q.Topics {
			topic = strings.TrimSpace(topic)
			if topic == "" || utf8.RuneCountInString(topic) > 64 || topics[topic] {
				return nil, fmt.Errorf("%d 年第 %d 题有空白或重复的知识点", q.Year, q.Number)
			}
			topics[topic] = true
			q.Topics[j] = topic
		}
		for i, opt := range q.Options {
			if opt.Key != string("ABCD"[i]) || (strings.TrimSpace(opt.Text) == "" && len(opt.Figures) == 0) {
				return nil, fmt.Errorf("%d 年第 %d 题必须包含四个有效的 A/B/C/D 选项", q.Year, q.Number)
			}
		}
	}
	return questions, nil
}

func importQuestions(ctx context.Context, db *sql.DB, questions []examQuestion) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return errors.New("无法连接开发库或启动事务")
	}
	defer tx.Rollback()
	for _, q := range questions {
		id := fmt.Sprintf("exam-%d-%02d", q.Year, q.Number)
		options, err := json.Marshal(struct {
			Options []option `json:"options"`
			Figures []string `json:"figures,omitempty"`
		}{q.Options, q.Figures})
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO practice_question (id,choices,answer) VALUES (?,JSON_ARRAY('A','B','C','D'),?)", id, q.Answer); err != nil {
			return fmt.Errorf("%d 年第 %d 题入库失败，请检查迁移和是否已经导入", q.Year, q.Number)
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO practice_question_detail "+
			"(question_id,sort_order,subject,chapter,question_type,difficulty,stem,options,explanation,exam_year,exam_number,source_url) "+
			"VALUES (?,?,?,?,'单选题',?,?,?,?,?,?,?)", id, q.Year*100+q.Number, q.subject(), strings.TrimSpace(q.Chapter), q.Difficulty, q.Stem, options, q.Explanation, q.Year, q.Number, q.SourceURL); err != nil {
			return fmt.Errorf("%d 年第 %d 题详情入库失败，请检查迁移和字段", q.Year, q.Number)
		}
		for _, topic := range q.Topics {
			if _, err = tx.ExecContext(ctx, "INSERT INTO practice_question_topic (question_id,topic) VALUES (?,?)", id, topic); err != nil {
				return fmt.Errorf("%d 年第 %d 题知识点写入失败", q.Year, q.Number)
			}
		}
	}
	if err = tx.Commit(); err != nil {
		return errors.New("提交结果未确认，请检查数据库中的真题数量")
	}
	return nil
}

func run() error {
	if len(os.Args) != 2 {
		return errors.New("用法: go run ./cmd/import-exams <题库 JSON 路径>")
	}
	f, err := os.Open(os.Args[1])
	if err != nil {
		return errors.New("无法打开题库 JSON")
	}
	defer f.Close()
	questions, err := readQuestions(io.LimitReader(f, 64<<20))
	if err != nil {
		return err
	}
	config, err := mysql.ParseDSN(os.Getenv("MYSQL_DSN"))
	if err != nil || config.Net != "tcp" || (config.Addr != "127.0.0.1:3306" && config.Addr != "localhost:3306") || config.DBName != "binarystudy_dev" {
		return errors.New("MYSQL_DSN 必须指向本机 binarystudy_dev")
	}
	db, err := sql.Open("mysql", config.FormatDSN())
	if err != nil {
		return errors.New("无法打开开发库连接")
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	if err = importQuestions(ctx, db, questions); err != nil {
		return err
	}
	fmt.Printf("已导入 %d 道真题选择题\n", len(questions))
	return nil
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
