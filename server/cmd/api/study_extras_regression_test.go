package main

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestCheckinWindowAndProgress(t *testing.T) {
	db := isolatedDB(t)
	db.SetMaxOpenConns(1)
	call := fixtureAPI(t, db)
	teacher, student := fixtureUser(t, db), fixtureUser(t, db)
	var class struct{ ID int64 }
	call(teacher, "POST", "/classes", `{"name":"checkin","autoApprove":true}`, 201, &class)
	root := fmt.Sprintf("/classes/%d", class.ID)
	defer call(teacher, "DELETE", root, "", 200, nil)
	call(student, "POST", root+"/join", "{}", 200, nil)
	path := root + "/checkins"
	day := statsToday()
	create := func(offset int) int64 {
		var task struct{ ID int64 }
		date := day.AddDate(0, 0, offset).Format(time.DateOnly)
		call(teacher, "POST", path, fmt.Sprintf(`{"title":"task","targetCount":20,"startDate":"%s","endDate":"%s"}`, date, date), 201, &task)
		return task.ID
	}
	for _, offset := range []int{-1, 1} {
		call(student, "POST", fmt.Sprintf("%s/%d/complete", path, create(offset)), "{}", 400, nil)
	}
	id := create(0)
	for i := 0; i < 50; i++ {
		create(-1)
	}
	complete := fmt.Sprintf("%s/%d/complete", path, id)
	call(teacher, "POST", complete, "{}", 200, nil)
	call(student, "POST", complete, "{}", 200, nil)
	var count int
	if err := db.QueryRow("SELECT completed_count FROM study_class_checkin_log WHERE task_id=? AND user_id=?", id, teacher).Scan(&count); err != nil || count != 0 {
		t.Fatalf("zero answers: %d %v", count, err)
	}
	if _, err := db.Exec("INSERT INTO answer_record(user_id,question_id,submission_id,chosen,is_correct,created_at) SELECT ?,id,UUID(),'A',0,UTC_TIMESTAMP(3) FROM practice_question LIMIT 2", teacher); err != nil {
		t.Fatal(err)
	}
	call(teacher, "POST", complete, `{"note":"done","completedCount":20}`, 200, nil)
	if err := db.QueryRow("SELECT completed_count FROM study_class_checkin_log WHERE task_id=? AND user_id=?", id, teacher).Scan(&count); err != nil || count != 2 {
		t.Fatalf("updated count: %d %v", count, err)
	}
	call(teacher, "DELETE", fmt.Sprintf("%s/members/%d", root, student), "", 200, nil)
	var page struct {
		Items []struct {
			ID                                            int64
			Status                                        string
			TodayCheckinCount, MemberCount, TodayProgress int
		}
		PageCount int
	}
	call(teacher, "GET", path, "", 200, &page.Items)
	if len(page.Items) != 50 || page.Items[0].ID != id {
		t.Fatal("legacy checkin list omitted the active task")
	}
	call(teacher, "GET", path+"?page=1", "", 200, &page)
	if len(page.Items) != 10 || page.PageCount != 6 {
		t.Fatalf("page: %+v", page)
	}
	first := page.Items[0]
	if first.ID != id || first.Status != "active" || first.TodayCheckinCount != 1 || first.MemberCount != 1 || first.TodayProgress != 2 || page.Items[1].Status != "upcoming" {
		t.Fatalf("first page: %+v", page)
	}
	call(teacher, "GET", path+"?page=6", "", 200, &page)
	if len(page.Items) != 3 || page.Items[0].Status != "ended" {
		t.Fatalf("last page: %+v", page)
	}
	if _, err := db.Exec("CREATE TEMPORARY TABLE answer_record (id BIGINT)"); err != nil {
		t.Fatal(err)
	}
	defer db.Exec("DROP TEMPORARY TABLE answer_record")
	call(teacher, "GET", path+"?page=1", "", 500, nil)
	call(teacher, "POST", complete, "{}", 500, nil)
}

func TestSharedNoteSnapshot(t *testing.T) {
	db := isolatedDB(t)
	call := fixtureAPI(t, db)
	owner, student := fixtureUser(t, db), fixtureUser(t, db)
	var class struct{ ID int64 }
	call(owner, "POST", "/classes", `{"name":"shared","autoApprove":true}`, 201, &class)
	root := fmt.Sprintf("/classes/%d", class.ID)
	defer call(owner, "DELETE", root, "", 200, nil)
	call(student, "POST", root+"/join", "{}", 200, nil)
	photo, err := newDiaryPhotoID()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO diary_photo(id,owner_id,content_type,bytes) VALUES (?,?,'image/png','sample')", photo, owner); err != nil {
		t.Fatal(err)
	}
	var note diaryEntry
	call(owner, "POST", "/diary/entries", fmt.Sprintf(`{"title":"shared","date":"2026-12-26","body":"![image](photo:%s)","paper":"cream","photos":[{"id":"%s","width":60,"inline":true}]}`, photo, photo), 201, &note)
	path := root + "/resources"
	var resource struct{ ID int64 }
	call(owner, "POST", path, fmt.Sprintf(`{"kind":"note","sourceId":%d}`, note.ID), 201, &resource)
	item := fmt.Sprintf("%s/%d", path, resource.ID)
	var shared struct {
		Snapshot  diaryEntry
		CreatedAt time.Time
	}
	call(student, "GET", item, "", 200, &shared)
	if len(shared.Snapshot.Photos) != 1 || shared.Snapshot.Photos[0].ID == photo || time.Since(shared.CreatedAt).Abs() > time.Minute {
		t.Fatalf("snapshot: %+v", shared)
	}
	original := fmt.Sprintf("/diary/entries/%d", note.ID)
	call(owner, "DELETE", original, "", 200, nil)
	call(owner, "DELETE", original+"?permanent=1", "", 200, nil)
	var copyID struct{ ID int64 }
	call(student, "POST", item+"/copy", "{}", 201, &copyID)
	call(owner, "DELETE", item, "", 200, nil)
	var remaining int
	if err := db.QueryRow("SELECT COUNT(*) FROM diary_photo WHERE resource_id=?", resource.ID).Scan(&remaining); err != nil || remaining != 0 {
		t.Fatalf("snapshot not removed: %d %v", remaining, err)
	}
	var copied diaryEntry
	call(student, "GET", fmt.Sprintf("/diary/entries/%d", copyID.ID), "", 200, &copied)
	if len(copied.Photos) != 1 || copied.Photos[0].Width != 60 || copied.Photos[0].ID == shared.Snapshot.Photos[0].ID || !strings.Contains(copied.Body, "(photo:"+copied.Photos[0].ID+")") {
		t.Fatalf("copy: %+v", copied)
	}
	var data string
	if err := db.QueryRow("SELECT bytes FROM diary_photo WHERE owner_id=? AND id=?", student, copied.Photos[0].ID).Scan(&data); err != nil || data != "sample" {
		t.Fatalf("copied image: %s %v", data, err)
	}
}

func TestResourcePagesDuringInsert(t *testing.T) {
	db := isolatedDB(t)
	call := fixtureAPI(t, db)
	owner := fixtureUser(t, db)
	var class struct{ ID int64 }
	call(owner, "POST", "/classes", `{"name":"resource pages"}`, 201, &class)
	root := fmt.Sprintf("/classes/%d", class.ID)
	defer call(owner, "DELETE", root, "", 200, nil)
	add := func() int64 {
		result, err := db.Exec(`INSERT INTO study_class_resource(class_id,shared_by,kind,source_id,title,summary,snapshot)
			VALUES (?,?,'note',1,'test','','{}')`, class.ID, owner)
		if err != nil {
			t.Fatal(err)
		}
		id, err := result.LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	var ids []int64
	for i := 0; i < 61; i++ {
		ids = append(ids, add())
	}
	var page struct {
		Items     []struct{ ID int64 }
		Anchor    int64
		PageCount int
	}
	call(owner, "GET", root+"/resources", "", 200, &page.Items)
	if len(page.Items) != 60 {
		t.Fatal("unexpected legacy resource list")
	}
	for i := 1; i <= 6; i++ {
		call(owner, "GET", fmt.Sprintf("%s/resources?kind=note&page=%d&anchor=%d", root, i, page.Anchor), "", 200, &page)
		if page.PageCount != 6 || len(page.Items) != min(12, len(ids)) {
			t.Fatalf("page %d: %+v", i, page)
		}
		for _, item := range page.Items {
			if item.ID != ids[len(ids)-1] {
				t.Fatalf("unexpected item %d on page %d", item.ID, i)
			}
			ids = ids[:len(ids)-1]
		}
		if i == 1 {
			add()
		}
	}
	call(owner, "GET", root+"/resources?kind=question&page=1", "", 200, &page)
	if len(page.Items) != 0 || page.PageCount != 0 {
		t.Fatalf("empty filter: %+v", page)
	}
}
