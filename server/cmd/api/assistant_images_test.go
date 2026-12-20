package main

import (
	"reflect"
	"testing"
)

func TestAttachRecentAssistantImages(t *testing.T) {
	history := []assistantContextMessage{
		{ID: 1, Role: "user"},
		{ID: 2, Role: "assistant"},
		{ID: 3, Role: "user"},
		{ID: 4, Role: "assistant"},
		{ID: 5, Role: "user"},
		{ID: 6, Role: "assistant"},
		{ID: 7, Role: "user"},
		{ID: 8, Role: "assistant"},
	}
	image := func(data string) assistantImage { return assistantImage{DataURL: data} }
	older := []assistantImage{image("a"), image("b"), image("c")}
	newest := []assistantImage{image("d"), image("e")}
	destination := assistantImageDestination{ConfigID: "custom:1", BaseURL: "https://example.com", ModelID: "vision"}
	var read []int64
	err := attachRecentAssistantImages(history, destination, func(id int64) (assistantMessageImages, error) {
		read = append(read, id)
		switch id {
		case 3:
			return assistantMessageImages{Images: older, Destination: &destination}, nil
		case 5:
			return assistantMessageImages{Images: []assistantImage{image("d")}, Destination: &destination}, nil
		case 7:
			return assistantMessageImages{Images: newest, Destination: &destination}, nil
		default:
			t.Fatalf("read outside the recent user turns: %d", id)
			return assistantMessageImages{}, nil
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(read, []int64{7, 5, 3}) ||
		!reflect.DeepEqual(history[6].Images, newest) || len(history[4].Images) != 0 ||
		!reflect.DeepEqual(history[2].Images, older[1:]) {
		t.Fatalf("unexpected recent image selection: %+v", history)
	}
}

func TestAttachRecentAssistantImagesRequiresSameDestination(t *testing.T) {
	destination := assistantImageDestination{ConfigID: "custom:1", BaseURL: "https://example.com", ModelID: "vision"}
	other := destination
	other.BaseURL = "https://other.example.com"
	history := []assistantContextMessage{{ID: 1, Role: "user"}, {ID: 2, Role: "user"}}
	err := attachRecentAssistantImages(history, destination, func(id int64) (assistantMessageImages, error) {
		saved := assistantMessageImages{Images: []assistantImage{{DataURL: "image"}}}
		if id == 1 {
			saved.Destination = &other
		}
		return saved, nil
	})
	if err != nil || len(history[0].Images) != 0 || len(history[1].Images) != 0 {
		t.Fatalf("images with an unknown or different destination were included: %+v, %v", history, err)
	}
}
