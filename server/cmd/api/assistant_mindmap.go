package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"
)

type mindMapBranchSpec struct {
	Topic     string              `json:"topic"`
	Note      string              `json:"note,omitempty"`
	HyperLink string              `json:"hyperLink,omitempty"`
	Children  []mindMapBranchSpec `json:"children,omitempty"`
}

type assistantMindMapRequest struct {
	Operation      string              `json:"operation"`
	Scope          string              `json:"scope"`
	Subject        string              `json:"subject"`
	Keyword        string              `json:"keyword"`
	ID             int64               `json:"id"`
	SourceID       int64               `json:"source_id"`
	Title          string              `json:"title"`
	Chapter        string              `json:"chapter"`
	Tags           []string            `json:"tags"`
	RootTopic      string              `json:"root_topic"`
	Branches       []mindMapBranchSpec `json:"branches"`
	NodeID         string              `json:"node_id"`
	NodeTopic      string              `json:"node_topic"`
	ParentID       string              `json:"parent_id"`
	ParentTopic    string              `json:"parent_topic"`
	TargetParentID string              `json:"target_parent_id"`
	Nodes          []mindMapBranchSpec `json:"nodes"`
	Topic          *string             `json:"topic"`
	Note           *string             `json:"note"`
	HyperLink      *string             `json:"hyperLink"`
	Expanded       *bool               `json:"expanded"`
	Style          map[string]any      `json:"style"`
	CanvasBg       *string             `json:"canvas_bg"`
	CanvasPattern  *string             `json:"canvas_pattern"`
	Query          string              `json:"query"`
	MaxDepth       int                 `json:"max_depth"`
}

func mmParseRawDoc(raw string) (map[string]any, map[string]any, error) {
	var doc map[string]any
	if err := json.Unmarshal([]byte(raw), &doc); err != nil || doc == nil {
		return nil, nil, mindMapInputError("导图数据格式不正确")
	}
	root, ok := doc["nodeData"].(map[string]any)
	if !ok || strings.TrimSpace(mmNodeID(root)) == "" || strings.TrimSpace(mmNodeTopic(root)) == "" {
		return nil, nil, mindMapInputError("导图根节点无效")
	}
	return doc, root, nil
}

func mmNodeID(node map[string]any) string {
	s, _ := node["id"].(string)
	return s
}

func mmNodeTopic(node map[string]any) string {
	s, _ := node["topic"].(string)
	return s
}

func mmNodeChildren(node map[string]any) []any {
	list, _ := node["children"].([]any)
	return list
}

func mmBuildOutline(node map[string]any, depth, maxDepth int, remaining *int) (map[string]any, bool) {
	*remaining--
	children := mmNodeChildren(node)
	out := map[string]any{
		"id":         mmNodeID(node),
		"topic":      mmNodeTopic(node),
		"childCount": len(children),
	}
	if note, _ := node["note"].(string); strings.TrimSpace(note) != "" {
		out["note"] = note
	}
	if link, _ := node["hyperLink"].(string); strings.TrimSpace(link) != "" {
		out["hyperLink"] = link
	}
	if len(children) == 0 {
		return out, false
	}
	if depth >= maxDepth || *remaining <= 0 {
		return out, true
	}
	truncated := false
	childItems := make([]map[string]any, 0, len(children))
	for _, rawChild := range children {
		child, ok := rawChild.(map[string]any)
		if !ok {
			continue
		}
		if *remaining <= 0 {
			truncated = true
			break
		}
		item, childTrunc := mmBuildOutline(child, depth+1, maxDepth, remaining)
		if childTrunc {
			truncated = true
		}
		childItems = append(childItems, item)
	}
	out["children"] = childItems
	return out, truncated
}

func mmSearchNodes(node map[string]any, query string, path []string, out *[]map[string]any) {
	if len(*out) >= 40 {
		return
	}
	topic := mmNodeTopic(node)
	note, _ := node["note"].(string)
	curPath := append(append([]string(nil), path...), topic)
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" || strings.Contains(strings.ToLower(topic), q) || strings.Contains(strings.ToLower(note), q) {
		item := map[string]any{
			"id":    mmNodeID(node),
			"topic": topic,
			"path":  curPath,
		}
		if strings.TrimSpace(note) != "" {
			item["note"] = note
		}
		if link, _ := node["hyperLink"].(string); strings.TrimSpace(link) != "" {
			item["hyperLink"] = link
		}
		*out = append(*out, item)
	}
	for _, rawChild := range mmNodeChildren(node) {
		if child, ok := rawChild.(map[string]any); ok {
			mmSearchNodes(child, query, curPath, out)
			if len(*out) >= 40 {
				return
			}
		}
	}
}

type mmFoundNode struct {
	parent map[string]any
	index  int
	node   map[string]any
}

func mmWalkFind(node, parent map[string]any, idx int, nodeID, nodeTopic string, matches *[]mmFoundNode) {
	if nodeID != "" {
		if mmNodeID(node) == nodeID {
			*matches = append(*matches, mmFoundNode{parent: parent, index: idx, node: node})
			return
		}
	} else if strings.EqualFold(strings.TrimSpace(mmNodeTopic(node)), strings.TrimSpace(nodeTopic)) {
		*matches = append(*matches, mmFoundNode{parent: parent, index: idx, node: node})
	}
	for i, rawChild := range mmNodeChildren(node) {
		if child, ok := rawChild.(map[string]any); ok {
			mmWalkFind(child, node, i, nodeID, nodeTopic, matches)
		}
	}
}

func mmFindNode(root map[string]any, nodeID, nodeTopic string) (mmFoundNode, error) {
	if nodeID == "" && strings.TrimSpace(nodeTopic) == "" {
		return mmFoundNode{}, mindMapInputError("请指定节点 ID 或节点标题")
	}
	var matches []mmFoundNode
	mmWalkFind(root, nil, -1, nodeID, nodeTopic, &matches)
	if len(matches) == 0 {
		return mmFoundNode{}, sql.ErrNoRows
	}
	if len(matches) > 1 {
		return mmFoundNode{}, mindMapInputError("存在多个同名节点，请指定 node_id")
	}
	return matches[0], nil
}

func mmContainsID(node map[string]any, targetID string) bool {
	if mmNodeID(node) == targetID {
		return true
	}
	for _, rawChild := range mmNodeChildren(node) {
		if child, ok := rawChild.(map[string]any); ok && mmContainsID(child, targetID) {
			return true
		}
	}
	return false
}

func mmCloneAny(value any) any {
	switch v := value.(type) {
	case map[string]any:
		out := make(map[string]any, len(v))
		for k, val := range v {
			out[k] = mmCloneAny(val)
		}
		return out
	case []any:
		out := make([]any, len(v))
		for i, val := range v {
			out[i] = mmCloneAny(val)
		}
		return out
	default:
		return v
	}
}

func mmCloneSubtree(node map[string]any) map[string]any {
	cloned := mmCloneAny(node).(map[string]any)
	cloned["id"] = "mm-" + newScheduleID()
	children := mmNodeChildren(cloned)
	if len(children) > 0 {
		next := make([]any, 0, len(children))
		for _, rawChild := range children {
			if child, ok := rawChild.(map[string]any); ok {
				next = append(next, mmCloneSubtree(child))
			}
		}
		cloned["children"] = next
	}
	return cloned
}

func mmBuildBranchNodes(specs []mindMapBranchSpec, isRootLevel bool) ([]any, error) {
	out := make([]any, 0, len(specs))
	for i, spec := range specs {
		topic := strings.TrimSpace(spec.Topic)
		if topic == "" {
			return nil, mindMapInputError("节点标题不能为空")
		}
		node := map[string]any{
			"id":    "mm-" + newScheduleID(),
			"topic": topic,
		}
		if isRootLevel {
			if i%2 == 0 {
				node["direction"] = 1
			} else {
				node["direction"] = 0
			}
		}
		if note := strings.TrimSpace(spec.Note); note != "" {
			node["note"] = note
		}
		if link := strings.TrimSpace(spec.HyperLink); link != "" {
			node["hyperLink"] = link
		}
		if len(spec.Children) > 0 {
			children, err := mmBuildBranchNodes(spec.Children, false)
			if err != nil {
				return nil, err
			}
			node["children"] = children
		}
		out = append(out, node)
	}
	return out, nil
}

var allowedMindMapStyleKeys = map[string]bool{
	"background":  true,
	"color":       true,
	"fontSize":    true,
	"fontFamily":  true,
	"bold":        true,
	"italic":      true,
	"radius":      true,
	"borderColor": true,
	"borderWidth": true,
	"shape":       true,
	"align":       true,
	"bullet":      true,
}

func mmApplyDocMutation(rawData string, req assistantMindMapRequest) (string, map[string]any, error) {
	doc, root, err := mmParseRawDoc(rawData)
	if err != nil {
		return "", nil, err
	}
	meta := map[string]any{}

	switch req.Operation {
	case "add_nodes":
		if len(req.Nodes) == 0 {
			return "", nil, mindMapInputError("请提供要添加的节点")
		}
		parent := root
		if req.ParentID != "" || strings.TrimSpace(req.ParentTopic) != "" {
			found, err := mmFindNode(root, req.ParentID, req.ParentTopic)
			if err != nil {
				return "", nil, err
			}
			parent = found.node
		}
		added, err := mmBuildBranchNodes(req.Nodes, mmNodeID(parent) == mmNodeID(root))
		if err != nil {
			return "", nil, err
		}
		existing := mmNodeChildren(parent)
		parent["children"] = append(existing, added...)
		addedIDs := make([]string, 0, len(added))
		for _, item := range added {
			if m, ok := item.(map[string]any); ok {
				addedIDs = append(addedIDs, mmNodeID(m))
			}
		}
		meta["parentId"] = mmNodeID(parent)
		meta["addedNodeIds"] = addedIDs

	case "update_node":
		found, err := mmFindNode(root, req.NodeID, req.NodeTopic)
		if err != nil {
			return "", nil, err
		}
		if req.Topic != nil {
			t := strings.TrimSpace(*req.Topic)
			if t == "" {
				return "", nil, mindMapInputError("节点标题不能为空")
			}
			found.node["topic"] = t
		}
		if req.Note != nil {
			if strings.TrimSpace(*req.Note) == "" {
				delete(found.node, "note")
			} else {
				found.node["note"] = *req.Note
			}
		}
		if req.HyperLink != nil {
			if strings.TrimSpace(*req.HyperLink) == "" {
				delete(found.node, "hyperLink")
			} else {
				found.node["hyperLink"] = strings.TrimSpace(*req.HyperLink)
			}
		}
		if req.Expanded != nil {
			found.node["expanded"] = *req.Expanded
		}
		if len(req.Style) > 0 {
			styleMap, _ := found.node["style"].(map[string]any)
			if styleMap == nil {
				styleMap = map[string]any{}
			}
			for k, v := range req.Style {
				if !allowedMindMapStyleKeys[k] {
					return "", nil, mindMapInputError("不支持的节点样式字段：" + k)
				}
				if v == nil || v == "" {
					delete(styleMap, k)
				} else {
					styleMap[k] = v
				}
			}
			if len(styleMap) == 0 {
				delete(found.node, "style")
			} else {
				found.node["style"] = styleMap
			}
		}
		meta["nodeId"] = mmNodeID(found.node)
		meta["topic"] = mmNodeTopic(found.node)

	case "move_node":
		found, err := mmFindNode(root, req.NodeID, req.NodeTopic)
		if err != nil {
			return "", nil, err
		}
		if found.parent == nil {
			return "", nil, mindMapInputError("不能移动根节点")
		}
		targetFound, err := mmFindNode(root, req.TargetParentID, req.ParentTopic)
		if err != nil {
			return "", nil, err
		}
		if mmContainsID(found.node, mmNodeID(targetFound.node)) {
			return "", nil, mindMapInputError("不能把节点移动到自身或子节点下")
		}
		oldChildren := mmNodeChildren(found.parent)
		found.parent["children"] = append(oldChildren[:found.index], oldChildren[found.index+1:]...)
		targetFound.node["children"] = append(mmNodeChildren(targetFound.node), found.node)
		meta["nodeId"] = mmNodeID(found.node)
		meta["targetParentId"] = mmNodeID(targetFound.node)

	case "duplicate_node":
		found, err := mmFindNode(root, req.NodeID, req.NodeTopic)
		if err != nil {
			return "", nil, err
		}
		if found.parent == nil {
			return "", nil, mindMapInputError("不能在同级复制根节点，请改用 create(source_id) 复制整张导图")
		}
		cloned := mmCloneSubtree(found.node)
		siblings := mmNodeChildren(found.parent)
		updated := make([]any, 0, len(siblings)+1)
		updated = append(updated, siblings[:found.index+1]...)
		updated = append(updated, cloned)
		updated = append(updated, siblings[found.index+1:]...)
		found.parent["children"] = updated
		meta["nodeId"] = mmNodeID(found.node)
		meta["clonedNodeId"] = mmNodeID(cloned)

	case "set_canvas":
		docMeta, _ := doc["meta"].(map[string]any)
		if docMeta == nil {
			docMeta = map[string]any{}
		}
		if req.CanvasBg != nil {
			bg := strings.TrimSpace(*req.CanvasBg)
			if bg == "" {
				delete(docMeta, "canvasBg")
			} else {
				docMeta["canvasBg"] = bg
			}
		}
		if req.CanvasPattern != nil {
			p := strings.TrimSpace(*req.CanvasPattern)
			switch p {
			case "", "blank", "dots", "grid", "ruled":
				if p == "" {
					delete(docMeta, "canvasPattern")
				} else {
					docMeta["canvasPattern"] = p
				}
			default:
				return "", nil, mindMapInputError("画布底纹仅支持 blank、dots、grid、ruled")
			}
		}
		if len(docMeta) == 0 {
			delete(doc, "meta")
		} else {
			doc["meta"] = docMeta
		}
		meta["meta"] = doc["meta"]

	default:
		return "", nil, mindMapInputError("未知导图文档操作")
	}

	encoded, err := json.Marshal(doc)
	if err != nil {
		return "", nil, err
	}
	validated, err := validateMindMapData(string(encoded))
	if err != nil {
		return "", nil, err
	}
	return validated, meta, nil
}

func verifyAssistantMap(ctx context.Context, tx *sql.Tx, owner, id int64, draft assistantMapDraft) (time.Time, error) {
	var title, subject, chapter, data string
	var tags []byte
	var updated time.Time
	err := tx.QueryRowContext(ctx, "SELECT title,subject,chapter,tags,data,updated_at FROM mind_map WHERE id=? AND owner_id=? AND is_official=0", id, owner).Scan(&title, &subject, &chapter, &tags, &data, &updated)
	if err != nil {
		return time.Time{}, err
	}
	if title != draft.Title || subject != draft.Subject || chapter != draft.Chapter || data != draft.Data || !slices.Equal(unmarshalMindMapTags(tags), draft.Tags) {
		return time.Time{}, fmt.Errorf("导图回读不一致")
	}
	return updated, nil
}

func handleAssistantMindMap(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, body io.ReadCloser) (any, error) {
	if err := verifyAssistantOwner(ctx, db, grant.owner, grant.version); err != nil {
		return nil, err
	}
	var req assistantMindMapRequest
	decoder := json.NewDecoder(http.MaxBytesReader(nil, body, 512<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		return nil, mindMapInputError("导图请求格式无效")
	}
	if (grant.readOnly || grant.previewOnly) && req.Operation != "list" && req.Operation != "detail" && req.Operation != "search_nodes" {
		return nil, mindMapForbiddenError("重新生成不能修改导图")
	}
	auditAssistantOperation(ctx, req.Operation, "list", "detail", "search_nodes", "create", "update_meta", "add_nodes", "update_node", "move_node", "duplicate_node", "set_canvas")
	if event := assistantAuditFromContext(ctx); event != nil {
		event.targetID("mindmap", req.ID, "")
		event.targetID("mindmap_source", req.SourceID, "")
	}

	switch req.Operation {
	case "list":
		if err := ensureOfficialMindMaps(ctx, db); err != nil {
			return nil, err
		}
		scope := strings.TrimSpace(req.Scope)
		if scope == "" {
			scope = "all"
		}
		where := " WHERE "
		args := []any{}
		switch scope {
		case "all":
			where += "(is_official=1 OR owner_id=?)"
			args = append(args, grant.owner)
		case "official":
			where += "is_official=1"
		case "mine":
			where += "is_official=0 AND owner_id=?"
			args = append(args, grant.owner)
		default:
			return nil, mindMapInputError("导图筛选范围不对")
		}
		if subject := strings.TrimSpace(req.Subject); subject != "" {
			where += " AND subject=?"
			args = append(args, subject)
		}
		if keyword := strings.TrimSpace(strings.TrimPrefix(req.Keyword, "#")); keyword != "" {
			where += " AND (INSTR(title, ?)>0 OR INSTR(chapter, ?)>0 OR INSTR(subject, ?)>0 OR INSTR(CAST(tags AS CHAR), ?)>0)"
			args = append(args, keyword, keyword, keyword, keyword)
		}
		rows, err := db.QueryContext(ctx,
			"SELECT id,is_official,subject,chapter,title,tags,data,updated_at FROM mind_map"+where+" ORDER BY is_official ASC, sort_order ASC, updated_at DESC, id DESC LIMIT 30",
			args...,
		)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		items := []map[string]any{}
		for rows.Next() {
			var id int64
			var isOfficial bool
			var subject, chapter, title, rawData string
			var tagsRaw []byte
			var updated time.Time
			if err := rows.Scan(&id, &isOfficial, &subject, &chapter, &title, &tagsRaw, &rawData, &updated); err != nil {
				return nil, err
			}
			items = append(items, map[string]any{
				"id":         id,
				"isOfficial": isOfficial,
				"subject":    subject,
				"chapter":    chapter,
				"title":      title,
				"tags":       unmarshalMindMapTags(tagsRaw),
				"nodeCount":  countMindMapNodes(rawData),
				"updatedAt":  updated.UTC().Format(time.RFC3339),
				"url":        fmt.Sprintf("/mind-map/%d", id),
			})
		}
		return map[string]any{"items": items}, rows.Err()

	case "detail":
		if err := ensureOfficialMindMaps(ctx, db); err != nil {
			return nil, err
		}
		if req.ID <= 0 {
			return nil, mindMapInputError("请指定导图 ID")
		}
		detail, err := readMindMapDetail(ctx, db, grant.owner, req.ID)
		if err != nil {
			return nil, err
		}
		if before, loaded := grant.mapReads.Swap(detail.ID, detail.UpdatedAt); loaded && !before.(time.Time).Equal(detail.UpdatedAt) {
			return nil, conflictStudy("导图已更新，请重新读取")
		}
		doc, root, err := mmParseRawDoc(detail.Data)
		if err != nil {
			return nil, err
		}
		target := root
		if req.NodeID != "" || strings.TrimSpace(req.NodeTopic) != "" {
			found, err := mmFindNode(root, req.NodeID, req.NodeTopic)
			if err != nil {
				return nil, err
			}
			target = found.node
		}
		maxDepth := req.MaxDepth
		if maxDepth <= 0 {
			maxDepth = 4
		} else if maxDepth > 8 {
			maxDepth = 8
		}
		remaining := 150
		outline, truncated := mmBuildOutline(target, 0, maxDepth, &remaining)
		return map[string]any{
			"id":         detail.ID,
			"isOfficial": detail.IsOfficial,
			"subject":    detail.Subject,
			"chapter":    detail.Chapter,
			"title":      detail.Title,
			"tags":       detail.Tags,
			"nodeCount":  countMindMapNodes(detail.Data),
			"meta":       doc["meta"],
			"outline":    outline,
			"truncated":  truncated,
			"url":        fmt.Sprintf("/mind-map/%d", detail.ID),
		}, nil

	case "search_nodes":
		if err := ensureOfficialMindMaps(ctx, db); err != nil {
			return nil, err
		}
		if req.ID <= 0 {
			return nil, mindMapInputError("请指定导图 ID")
		}
		detail, err := readMindMapDetail(ctx, db, grant.owner, req.ID)
		if err != nil {
			return nil, err
		}
		grant.mapReads.Store(detail.ID, detail.UpdatedAt)
		_, root, err := mmParseRawDoc(detail.Data)
		if err != nil {
			return nil, err
		}
		matches := []map[string]any{}
		mmSearchNodes(root, req.Query, nil, &matches)
		return map[string]any{
			"id":      detail.ID,
			"title":   detail.Title,
			"matches": matches,
			"url":     fmt.Sprintf("/mind-map/%d", detail.ID),
		}, nil

	case "create":
		title, subject, chapter, err := validateMindMapMeta(req.Title, req.Subject, req.Chapter)
		if err != nil {
			return nil, err
		}
		tags, err := validateMindMapTags(req.Tags)
		if err != nil {
			return nil, err
		}
		var data string
		if req.SourceID > 0 {
			if err := ensureOfficialMindMaps(ctx, db); err != nil {
				return nil, err
			}
			src, err := readMindMapDetail(ctx, db, grant.owner, req.SourceID)
			if err != nil {
				return nil, err
			}
			if before, ok := grant.mapReads.Load(src.ID); ok && !before.(time.Time).Equal(src.UpdatedAt) {
				return nil, conflictStudy("来源导图已更新，请重新读取")
			}
			data = src.Data
			if req.Tags == nil {
				tags = src.Tags
			}
			if req.Subject == "" {
				subject = src.Subject
			}
			if req.Chapter == "" {
				chapter = src.Chapter
			}
		} else {
			rootTopic := strings.TrimSpace(req.RootTopic)
			if rootTopic == "" {
				rootTopic = title
			}
			rootNode := map[string]any{
				"id":    "root",
				"topic": rootTopic,
			}
			if len(req.Branches) > 0 {
				children, err := mmBuildBranchNodes(req.Branches, true)
				if err != nil {
					return nil, err
				}
				rootNode["children"] = children
			}
			encoded, err := json.Marshal(map[string]any{
				"direction": 2,
				"nodeData":  rootNode,
			})
			if err != nil {
				return nil, err
			}
			data, err = validateMindMapData(string(encoded))
			if err != nil {
				return nil, err
			}
		}
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return nil, err
		}
		defer tx.Rollback()
		id, err := insertPersonalMindMap(ctx, tx, grant.owner, title, subject, chapter, tags, data)
		if err != nil {
			return nil, err
		}
		version, err := verifyAssistantMap(ctx, tx, grant.owner, id, assistantMapDraft{title, subject, chapter, tags, data})
		if err != nil {
			return nil, err
		}
		if err := grant.recordWrite(ctx, tx, "导图改动", id); err != nil {
			return nil, err
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		grant.mapReads.Store(id, version)
		if event := assistantAuditFromContext(ctx); event != nil {
			event.targetID("mindmap", id, "applied")
		}
		return map[string]any{
			"id":        id,
			"updatedAt": version,
			"title":     title,
			"subject":   subject,
			"chapter":   chapter,
			"tags":      tags,
			"nodeCount": countMindMapNodes(data),
			"url":       fmt.Sprintf("/mind-map/%d", id),
			"mutated":   true,
		}, nil
	}

	if req.ID <= 0 {
		return nil, mindMapInputError("请指定要修改的导图 ID")
	}
	var isOfficial bool
	var mapOwner sql.NullInt64
	var curTitle, curSubject, curChapter, curData string
	var curTagsRaw []byte
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var version time.Time
	err = tx.QueryRowContext(ctx,
		"SELECT is_official,owner_id,title,subject,chapter,tags,data,updated_at FROM mind_map WHERE id=? FOR UPDATE",
		req.ID,
	).Scan(&isOfficial, &mapOwner, &curTitle, &curSubject, &curChapter, &curTagsRaw, &curData, &version)
	if err != nil {
		return nil, err
	}
	if isOfficial {
		return nil, mindMapForbiddenError("官方 408 导图不可修改，可先复制为我的导图后再编辑")
	}
	if !mapOwner.Valid || mapOwner.Int64 != grant.owner {
		return nil, sql.ErrNoRows
	}
	if before, ok := grant.mapReads.Load(req.ID); ok && !before.(time.Time).Equal(version) {
		grant.mapReads.Delete(req.ID)
		return nil, conflictStudy("导图已更新，请重新读取")
	}
	finish := func(draft assistantMapDraft, meta map[string]any) (any, error) {
		updated, err := verifyAssistantMap(ctx, tx, grant.owner, req.ID, draft)
		if err != nil {
			return nil, err
		}
		if err := grant.recordWrite(ctx, tx, "导图改动", req.ID); err != nil {
			return nil, err
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		grant.mapReads.Store(req.ID, updated)
		meta["updatedAt"], meta["mutated"] = updated, true
		return meta, nil
	}

	if req.Operation == "update_meta" {
		nextTitle := curTitle
		if strings.TrimSpace(req.Title) != "" {
			nextTitle = req.Title
		}
		nextSubject := curSubject
		if strings.TrimSpace(req.Subject) != "" {
			nextSubject = req.Subject
		}
		nextChapter := curChapter
		if req.Chapter != "" {
			nextChapter = req.Chapter
		}
		title, subject, chapter, err := validateMindMapMeta(nextTitle, nextSubject, nextChapter)
		if err != nil {
			return nil, err
		}
		tags := unmarshalMindMapTags(curTagsRaw)
		if req.Tags != nil {
			tags, err = validateMindMapTags(req.Tags)
			if err != nil {
				return nil, err
			}
		}
		tagsJSON, err := json.Marshal(tags)
		if err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx,
			"UPDATE mind_map SET title=?,subject=?,chapter=?,tags=?,updated_at=GREATEST(UTC_TIMESTAMP(3),updated_at+INTERVAL 1000 MICROSECOND) WHERE id=? AND owner_id=? AND is_official=0",
			title, subject, chapter, tagsJSON, req.ID, grant.owner,
		); err != nil {
			return nil, err
		}
		return finish(assistantMapDraft{title, subject, chapter, tags, curData}, map[string]any{
			"id":        req.ID,
			"title":     title,
			"subject":   subject,
			"chapter":   chapter,
			"tags":      tags,
			"nodeCount": countMindMapNodes(curData),
			"url":       fmt.Sprintf("/mind-map/%d", req.ID),
		})
	}

	nextData, meta, err := mmApplyDocMutation(curData, req)
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx,
		"UPDATE mind_map SET data=?,updated_at=GREATEST(UTC_TIMESTAMP(3),updated_at+INTERVAL 1000 MICROSECOND) WHERE id=? AND owner_id=? AND is_official=0",
		nextData, req.ID, grant.owner,
	); err != nil {
		return nil, err
	}
	meta["id"] = req.ID
	meta["title"] = curTitle
	meta["nodeCount"] = countMindMapNodes(nextData)
	meta["url"] = fmt.Sprintf("/mind-map/%d", req.ID)
	return finish(assistantMapDraft{curTitle, curSubject, curChapter, unmarshalMindMapTags(curTagsRaw), nextData}, meta)
}
