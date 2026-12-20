package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
)

const (
	maxAssistantImages        = 10
	recentAssistantImageTurns = 3
	maxRecentAssistantImages  = 4
)

type assistantImageSource struct {
	MessageID   int64 `json:"messageId"`
	ImageNumber int   `json:"imageNumber"`
}

type assistantImageInput struct {
	assistantImage
	Source *assistantImageSource `json:"source,omitempty"`
}

type assistantImageDestination struct {
	ConfigID string `json:"configId"`
	BaseURL  string `json:"baseUrl"`
	ModelID  string `json:"modelId"`
}

type assistantMessageImages struct {
	Images      []assistantImage           `json:"images,omitempty"`
	Destination *assistantImageDestination `json:"imageDestination,omitempty"`
}

type assistantImageInputError string

func (e assistantImageInputError) Error() string { return string(e) }

func readAssistantMessageImages(ctx context.Context, db *sql.DB, owner, conversationID, messageID int64) (assistantMessageImages, error) {
	var saved assistantMessageImages
	var raw []byte
	err := db.QueryRowContext(ctx, `SELECT m.meta
		FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id
		WHERE s.id=? AND s.owner_id=? AND m.id=? AND m.role='user'`, conversationID, owner, messageID).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return saved, nil
	}
	if err != nil || len(raw) == 0 {
		return saved, err
	}
	if err := json.Unmarshal(raw, &saved); err != nil {
		return assistantMessageImages{}, err
	}
	return saved, nil
}

func resolveAssistantImages(ctx context.Context, db *sql.DB, owner, conversationID, replaceID int64, inputs []assistantImageInput) ([]assistantImage, error) {
	if len(inputs) > maxAssistantImages {
		return nil, assistantImageInputError("单轮最多添加 10 张图片")
	}
	var images []assistantImage
	savedByMessage := make(map[int64][]assistantImage)
	for _, input := range inputs {
		image := input.assistantImage
		if source := input.Source; source != nil {
			if source.MessageID <= 0 || source.ImageNumber <= 0 || (replaceID > 0 && source.MessageID > replaceID) {
				return nil, assistantImageInputError("引用的图片已不可用，请重新选择")
			}
			saved, loaded := savedByMessage[source.MessageID]
			if !loaded {
				stored, err := readAssistantMessageImages(ctx, db, owner, conversationID, source.MessageID)
				if err != nil {
					return nil, err
				}
				saved = stored.Images
				savedByMessage[source.MessageID] = saved
			}
			if source.ImageNumber > len(saved) {
				return nil, assistantImageInputError("引用的图片已不可用，请重新选择")
			}
			image = saved[source.ImageNumber-1]
		}
		if !strings.HasPrefix(image.DataURL, "data:image/") || len(image.DataURL) > 2<<20 {
			return nil, assistantImageInputError("图片格式无效或单张超过 2MB")
		}
		name := []rune(strings.TrimSpace(image.Name))
		image.Name = string(name[:min(len(name), 120)])
		images = append(images, image)
	}
	return images, nil
}

func attachRecentAssistantImages(history []assistantContextMessage, destination assistantImageDestination, readImages func(int64) (assistantMessageImages, error)) error {
	seen := make(map[string]bool)
	turns := 0
	for i := len(history) - 1; i >= 0 && turns < recentAssistantImageTurns && len(seen) < maxRecentAssistantImages; i-- {
		if history[i].Role != "user" {
			continue
		}
		turns++
		saved, err := readImages(history[i].ID)
		if err != nil {
			return err
		}
		if saved.Destination == nil || *saved.Destination != destination {
			continue
		}
		images := saved.Images
		for j := len(images) - 1; j >= 0 && len(seen) < maxRecentAssistantImages; j-- {
			image := images[j]
			if seen[image.DataURL] {
				continue
			}
			history[i].Images = append(history[i].Images, image)
			seen[image.DataURL] = true
		}
		slices.Reverse(history[i].Images)
	}
	return nil
}
