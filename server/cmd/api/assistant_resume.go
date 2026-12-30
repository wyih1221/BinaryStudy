package main

import (
	"crypto/sha256"
	"encoding/json"
	"strconv"
	"sync"
	"time"
)

// Only server-observed stages can be resumed. Never accept checkpoints from the browser.
type assistantResumeKey struct {
	owner, version, conversation int64
	turn                         string
}

type assistantResume struct {
	incomplete  bool
	revision    int64
	fingerprint [32]byte
	expires     time.Time
	stages      map[string]json.RawMessage
}

type assistantResumeStore struct {
	sync.Mutex
	pending map[assistantResumeKey]*assistantResume
}

func (store *assistantResumeStore) take(key assistantResumeKey, revision int64, input []byte) *assistantResume {
	store.Lock()
	defer store.Unlock()
	entry := store.pending[key]
	if entry == nil || time.Now().After(entry.expires) || entry.revision != revision || entry.fingerprint != sha256.Sum256(input) {
		return nil
	}
	delete(store.pending, key)
	return entry
}

func (store *assistantResumeStore) put(key assistantResumeKey, entry *assistantResume) {
	store.Lock()
	defer store.Unlock()
	if store.pending == nil {
		store.pending = make(map[assistantResumeKey]*assistantResume)
	}
	now := time.Now()
	var oldest assistantResumeKey
	for k, v := range store.pending {
		if now.After(v.expires) {
			delete(store.pending, k)
		} else if store.pending[oldest] == nil || v.expires.Before(store.pending[oldest].expires) {
			oldest = k
		}
	}
	if len(store.pending) >= 64 {
		delete(store.pending, oldest)
	}
	entry.expires = now.Add(time.Hour)
	store.pending[key] = entry
}

func (entry *assistantResume) checkpoint(data []byte) {
	var stages map[string]json.RawMessage
	if len(data) > 256<<10 || json.Unmarshal(data, &stages) != nil || len(stages) != 1 {
		entry.incomplete = true
		return
	}
	for k, v := range stages {
		if _, exists := entry.stages[k]; exists || len(entry.stages) < 10 {
			entry.stages[k] = v
		} else {
			entry.incomplete = true
		}
	}
}

func (entry *assistantResume) delivered(plan *assistantScheduleChanges) {
	entry.revision++
	var receipts []string
	if plan != nil {
		for _, item := range plan.Items {
			if item.PaperTarget == nil {
				continue
			}
			label := item.Label
			switch {
			case item.Status == "succeeded" && item.URL != "":
				label += " 已创建 " + item.URL
			case item.Status == "failed":
				label += " 未创建 " + item.Reason
			default:
				label += " 请核对原操作卡"
			}
			receipts = append(receipts, label)
		}
	}
	for i := 1; i <= 10; i++ {
		k := strconv.Itoa(i)
		raw, ok := entry.stages[k]
		if !ok {
			continue
		}
		var stage map[string]json.RawMessage
		if json.Unmarshal(raw, &stage) == nil && stage != nil {
			if stage["review"] != nil || stage["answer"] != nil || stage["prefix"] != nil || string(stage["delivered"]) == "true" {
				continue
			}
			var papers []json.RawMessage
			if json.Unmarshal(stage["papers"], &papers) == nil && len(papers) > 0 && len(papers) <= len(receipts) {
				stage["receipts"], _ = json.Marshal(receipts[:len(papers)])
				receipts = receipts[len(papers):]
			}
			stage["delivered"] = json.RawMessage("true")
			entry.stages[k], _ = json.Marshal(stage)
		}
	}
}
