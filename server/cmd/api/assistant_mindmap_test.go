package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestAssistantMindMapLosslessMutationsAndOutline(t *testing.T) {
	initial := `{
		"version": 2,
		"direction": 2,
		"meta": {"canvasPattern": "dots"},
		"links": [{"id": "l1", "fromId": "n1", "fromSide": "right", "toId": "n2", "toSide": "left"}],
		"nodeData": {
			"id": "root",
			"topic": "数据结构",
			"style": {"background": "#ede9ff", "color": "#5b21b6"},
			"children": [
				{
					"id": "n1",
					"topic": "线性表",
					"direction": 1,
					"offset": {"x": 12, "y": -8},
					"children": [{"id": "n1-1", "topic": "链表"}]
				},
				{"id": "n2", "topic": "树", "direction": 0}
			]
		}
	}`

	// 1. add_nodes preserves existing links, offsets, styles, and meta
	next, meta, err := mmApplyDocMutation(initial, assistantMindMapRequest{
		Operation: "add_nodes",
		ParentID:  "n2",
		Nodes: []mindMapBranchSpec{
			{
				Topic:    "二叉树",
				Note:     "重点章节",
				Children: []mindMapBranchSpec{{Topic: "前序遍历"}, {Topic: "层序遍历"}},
			},
		},
	})
	if err != nil {
		t.Fatalf("add_nodes failed: %v", err)
	}
	if meta["parentId"] != "n2" {
		t.Fatalf("expected parentId n2, got %v", meta)
	}
	if !strings.Contains(next, `"offset":{"x":12,"y":-8}`) || !strings.Contains(next, `"links":[`) {
		t.Fatalf("expected offset and links to be preserved losslessly: %s", next)
	}

	// 2. update_node updates topic/note/style without losing children
	topic := "树与二叉树"
	note := "必考"
	next, _, err = mmApplyDocMutation(next, assistantMindMapRequest{
		Operation: "update_node",
		NodeID:    "n2",
		Topic:     &topic,
		Note:      &note,
		Style:     map[string]any{"background": "#dbeafe", "bold": true},
	})
	if err != nil {
		t.Fatalf("update_node failed: %v", err)
	}
	if !strings.Contains(next, "树与二叉树") || !strings.Contains(next, "#dbeafe") {
		t.Fatalf("expected updated topic and style: %s", next)
	}

	// 3. move_node rejects moving into own subtree (cycle) and allows valid move
	if _, _, err := mmApplyDocMutation(next, assistantMindMapRequest{
		Operation:      "move_node",
		NodeID:         "n1",
		TargetParentID: "n1-1",
	}); err == nil {
		t.Fatalf("expected cycle error when moving n1 under n1-1")
	}
	if _, _, err := mmApplyDocMutation(next, assistantMindMapRequest{
		Operation:      "move_node",
		NodeID:         "root",
		TargetParentID: "n2",
	}); err == nil {
		t.Fatalf("expected error when moving root")
	}
	next, _, err = mmApplyDocMutation(next, assistantMindMapRequest{
		Operation:      "move_node",
		NodeID:         "n1-1",
		TargetParentID: "n2",
	})
	if err != nil {
		t.Fatalf("valid move_node failed: %v", err)
	}

	// 4. duplicate_node clones subtree with fresh IDs
	next, dupMeta, err := mmApplyDocMutation(next, assistantMindMapRequest{
		Operation: "duplicate_node",
		NodeID:    "n2",
	})
	if err != nil {
		t.Fatalf("duplicate_node failed: %v", err)
	}
	if dupMeta["clonedNodeId"] == "n2" || dupMeta["clonedNodeId"] == "" {
		t.Fatalf("expected fresh clonedNodeId, got %v", dupMeta)
	}

	// 5. set_canvas updates meta without clobbering nodeData
	bg := "#fffdf6"
	pattern := "grid"
	next, _, err = mmApplyDocMutation(next, assistantMindMapRequest{
		Operation:     "set_canvas",
		CanvasBg:      &bg,
		CanvasPattern: &pattern,
	})
	if err != nil {
		t.Fatalf("set_canvas failed: %v", err)
	}
	var doc map[string]any
	if err := json.Unmarshal([]byte(next), &doc); err != nil {
		t.Fatalf("unmarshal mutated doc failed: %v", err)
	}
	metaObj := doc["meta"].(map[string]any)
	if metaObj["canvasBg"] != "#fffdf6" || metaObj["canvasPattern"] != "grid" {
		t.Fatalf("unexpected canvas meta: %v", metaObj)
	}

	// 6. outline & search_nodes
	_, root, err := mmParseRawDoc(next)
	if err != nil {
		t.Fatalf("mmParseRawDoc failed: %v", err)
	}
	remaining := 4
	outline, truncated := mmBuildOutline(root, 0, 2, &remaining)
	if !truncated || outline["topic"] != "数据结构" {
		t.Fatalf("expected truncated outline from root, got truncated=%v outline=%v", truncated, outline)
	}
	var found []map[string]any
	mmSearchNodes(root, "遍历", nil, &found)
	if len(found) < 2 {
		t.Fatalf("expected at least 2 matching nodes for 遍历, got %d", len(found))
	}
}
