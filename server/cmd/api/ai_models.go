package main

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

const (
	defaultAIModelID        = "deepseek-flash"
	defaultAIModelName      = "DeepSeek V4.1 Flash"
	defaultAIModelBaseURL   = "https://api.deepseek.com/chat/completions"
	defaultAIContextWindow  = 128000
	defaultAIMaxOutput      = 8192
	maxCustomAIModels       = 20
	minAIContextWindow      = 4096
	maxAIContextWindow      = 2000000
	minAIMaxOutput          = 512
	maxAIMaxOutput          = 131072
	customAIModelIDPrefix   = "custom:"
)

type aiModelConfig struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	BaseURL          string `json:"baseUrl"`
	ModelID          string `json:"modelId"`
	HasAPIKey        bool   `json:"hasApiKey"`
	Enabled          bool   `json:"enabled"`
	IsDefault        bool   `json:"isDefault"`
	SupportsThinking bool   `json:"supportsThinking"`
	SupportsVision   bool   `json:"supportsVision"`
	ContextWindow    int    `json:"contextWindow"`
	MaxOutputTokens  int    `json:"maxOutputTokens"`
}

type resolvedAIModel struct {
	aiModelConfig
	apiKey []byte
}

func defaultAIModelConfig(hasKey bool) aiModelConfig {
	return aiModelConfig{
		ID:               defaultAIModelID,
		Name:             defaultAIModelName,
		BaseURL:          defaultAIModelBaseURL,
		ModelID:          defaultAIModelID,
		HasAPIKey:        hasKey,
		Enabled:          true,
		IsDefault:        true,
		SupportsThinking: true,
		SupportsVision:   true,
		ContextWindow:    defaultAIContextWindow,
		MaxOutputTokens:  defaultAIMaxOutput,
	}
}

func encryptAIKey(key []byte, plain string) ([]byte, error) {
	if len(key) != 32 {
		return nil, errors.New("encryption key not configured")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	return aead.Seal(nil, nil, []byte(plain), nil), nil
}

func decryptAIKey(key, encrypted []byte) ([]byte, error) {
	if len(key) != 32 {
		return nil, errors.New("encryption key not configured")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	return aead.Open(nil, nil, encrypted, nil)
}

func validateAIModelBaseURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || len(trimmed) > 255 {
		return "", errors.New("请输入有效的接口地址（最多 255 字符）")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return "", errors.New("接口地址须以 http:// 或 https:// 开头")
	}
	return strings.TrimRight(trimmed, "/"), nil
}

func parseCustomAIModelID(id string) (int64, bool) {
	raw, ok := strings.CutPrefix(strings.TrimSpace(id), customAIModelIDPrefix)
	if !ok || raw == "" {
		return 0, false
	}
	parsed, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || parsed <= 0 {
		return 0, false
	}
	return parsed, true
}

func normalizeAIBudget(contextWindow, maxOutputTokens int) (int, int) {
	if contextWindow <= 0 {
		contextWindow = defaultAIContextWindow
	}
	if contextWindow < minAIContextWindow {
		contextWindow = minAIContextWindow
	}
	if contextWindow > maxAIContextWindow {
		contextWindow = maxAIContextWindow
	}
	if maxOutputTokens <= 0 {
		maxOutputTokens = defaultAIMaxOutput
	}
	if maxOutputTokens < minAIMaxOutput {
		maxOutputTokens = minAIMaxOutput
	}
	if maxOutputTokens > maxAIMaxOutput {
		maxOutputTokens = maxAIMaxOutput
	}
	return contextWindow, maxOutputTokens
}

func isValidActiveAIModel(ctx context.Context, db *sql.DB, userID int64, modelID string) (bool, error) {
	trimmed := strings.TrimSpace(modelID)
	if trimmed == "" || trimmed == defaultAIModelID {
		return true, nil
	}
	numID, ok := parseCustomAIModelID(trimmed)
	if !ok {
		return false, nil
	}
	var enabled bool
	err := db.QueryRowContext(ctx, "SELECT enabled FROM user_ai_model WHERE id=? AND user_id=?", numID, userID).Scan(&enabled)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return enabled, nil
}

func listUserAIModels(ctx context.Context, db *sql.DB, userID int64) (string, []aiModelConfig, error) {
	var hasDefaultKey bool
	activeID := defaultAIModelID
	err := db.QueryRowContext(ctx,
		"SELECT s.ai_key_enc IS NOT NULL, COALESCE(s.active_ai_model, 'deepseek-flash') FROM "+userTable+
			" u LEFT JOIN user_setting s ON s.user_id=u.id WHERE u.id=? AND u.deleted_at IS NULL",
		userID,
	).Scan(&hasDefaultKey, &activeID)
	if err != nil {
		return "", nil, err
	}

	models := []aiModelConfig{defaultAIModelConfig(hasDefaultKey)}
	rows, err := db.QueryContext(ctx,
		"SELECT id, name, base_url, model_id, api_key_enc IS NOT NULL, enabled, supports_thinking, supports_vision, context_window, max_output_tokens "+
			"FROM user_ai_model WHERE user_id=? ORDER BY id ASC",
		userID,
	)
	if err != nil {
		return "", nil, err
	}
	defer rows.Close()

	activeValid := activeID == defaultAIModelID
	for rows.Next() {
		var numID int64
		var m aiModelConfig
		if err := rows.Scan(&numID, &m.Name, &m.BaseURL, &m.ModelID, &m.HasAPIKey, &m.Enabled, &m.SupportsThinking, &m.SupportsVision, &m.ContextWindow, &m.MaxOutputTokens); err != nil {
			return "", nil, err
		}
		m.ID = fmt.Sprintf("%s%d", customAIModelIDPrefix, numID)
		m.ContextWindow, m.MaxOutputTokens = normalizeAIBudget(m.ContextWindow, m.MaxOutputTokens)
		if m.ID == activeID && m.Enabled {
			activeValid = true
		}
		models = append(models, m)
	}
	if err := rows.Err(); err != nil {
		return "", nil, err
	}
	if !activeValid {
		activeID = defaultAIModelID
	}
	return activeID, models, nil
}

func resolveUserAIModel(c *gin.Context, ctx context.Context, db *sql.DB, encKey []byte, owner int64, requestedModel string, enabled bool) (*resolvedAIModel, bool) {
	if !enabled || len(encKey) != 32 {
		c.JSON(http.StatusServiceUnavailable, response{Code: 50302, Message: "助手服务尚未启用"})
		return nil, false
	}
	targetID := strings.TrimSpace(requestedModel)
	if targetID == "" {
		_ = db.QueryRowContext(ctx, "SELECT COALESCE(active_ai_model, 'deepseek-flash') FROM user_setting WHERE user_id=?", owner).Scan(&targetID)
		targetID = strings.TrimSpace(targetID)
	}
	if targetID == "" {
		targetID = defaultAIModelID
	}

	if numID, isCustom := parseCustomAIModelID(targetID); isCustom {
		var m aiModelConfig
		var enc []byte
		err := db.QueryRowContext(ctx,
			"SELECT name, base_url, model_id, api_key_enc, enabled, supports_thinking, supports_vision, context_window, max_output_tokens "+
				"FROM user_ai_model WHERE id=? AND user_id=?",
			numID, owner,
		).Scan(&m.Name, &m.BaseURL, &m.ModelID, &enc, &m.Enabled, &m.SupportsThinking, &m.SupportsVision, &m.ContextWindow, &m.MaxOutputTokens)
		if errors.Is(err, sql.ErrNoRows) {
			badAccountInput(c, "所选模型配置不存在或已被删除")
			return nil, false
		}
		if err != nil {
			accountFailure(c, err)
			return nil, false
		}
		if !m.Enabled {
			badAccountInput(c, "所选模型已禁用，请先在设置中启用或切换其他模型")
			return nil, false
		}
		apiKey, err := decryptAIKey(encKey, enc)
		if err != nil {
			badAccountInput(c, fmt.Sprintf("无法读取「%s」的 API Key，请在设置中重新保存", m.Name))
			return nil, false
		}
		m.ID = fmt.Sprintf("%s%d", customAIModelIDPrefix, numID)
		m.HasAPIKey = true
		m.ContextWindow, m.MaxOutputTokens = normalizeAIBudget(m.ContextWindow, m.MaxOutputTokens)
		return &resolvedAIModel{aiModelConfig: m, apiKey: apiKey}, true
	}

	switch targetID {
	case defaultAIModelID, "deepseek-chat", "deepseek-reasoner":
	default:
		badAccountInput(c, "不支持的模型选项")
		return nil, false
	}

	var encrypted []byte
	err := db.QueryRowContext(ctx, "SELECT s.ai_key_enc FROM "+userTable+
		" u LEFT JOIN user_setting s ON s.user_id=u.id WHERE u.id=? AND u.deleted_at IS NULL", owner).Scan(&encrypted)
	if err != nil {
		accountFailure(c, err)
		return nil, false
	}
	apiKey, ok := assistantModelKey(c, encKey, encrypted, enabled)
	if !ok {
		return nil, false
	}
	cfg := defaultAIModelConfig(true)
	cfg.ModelID = targetID
	return &resolvedAIModel{aiModelConfig: cfg, apiKey: apiKey}, true
}

func aiModelListResponse(ctx context.Context, db *sql.DB, owner int64, extra gin.H) (gin.H, error) {
	activeID, models, err := listUserAIModels(ctx, db, owner)
	if err != nil {
		return nil, err
	}
	out := gin.H{"activeModelId": activeID, "models": models}
	for k, v := range extra {
		out[k] = v
	}
	return out, nil
}

type aiModelInput struct {
	Name             *string `json:"name"`
	BaseURL          *string `json:"baseUrl"`
	ModelID          *string `json:"modelId"`
	APIKey           *string `json:"apiKey"`
	Enabled          *bool   `json:"enabled"`
	SupportsThinking *bool   `json:"supportsThinking"`
	SupportsVision   *bool   `json:"supportsVision"`
	ContextWindow    *int    `json:"contextWindow"`
	MaxOutputTokens  *int    `json:"maxOutputTokens"`
}

func aiModelRoutes(router *gin.Engine, db *sql.DB, secret []byte, keyConfig string, enabled bool) {
	encKey, _ := base64.StdEncoding.DecodeString(keyConfig)
	testClient := &http.Client{Timeout: 60 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}

	router.GET("/api/me/ai-models", func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		var active int
		if err := db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", owner, version).Scan(&active); err != nil {
			accountFailure(c, err)
			return
		}
		data, err := aiModelListResponse(ctx, db, owner, nil)
		if err != nil {
			accountFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: data})
	})

	router.POST("/api/me/ai-models", func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		var active int
		if err := db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", owner, version).Scan(&active); err != nil {
			accountFailure(c, err)
			return
		}
		var input aiModelInput
		if !bindAccountInput(c, &input) {
			return
		}
		name := ""
		if input.Name != nil {
			name = strings.TrimSpace(*input.Name)
		}
		if n := utf8.RuneCountInString(name); n == 0 || n > 40 {
			badAccountInput(c, "配置名称需为 1 至 40 个字符")
			return
		}
		rawURL := ""
		if input.BaseURL != nil {
			rawURL = *input.BaseURL
		}
		baseURL, err := validateAIModelBaseURL(rawURL)
		if err != nil {
			badAccountInput(c, err.Error())
			return
		}
		modelID := ""
		if input.ModelID != nil {
			modelID = strings.TrimSpace(*input.ModelID)
		}
		if modelID == "" || len(modelID) > 120 {
			badAccountInput(c, "模型标识需为 1 至 120 个字符")
			return
		}
		apiKeyPlain := ""
		if input.APIKey != nil {
			apiKeyPlain = strings.TrimSpace(*input.APIKey)
		}
		if apiKeyPlain == "" || len(apiKeyPlain) > 1024 {
			badAccountInput(c, "请输入有效的 API Key")
			return
		}
		var count int
		if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM user_ai_model WHERE user_id=?", owner).Scan(&count); err != nil {
			accountFailure(c, err)
			return
		}
		if count >= maxCustomAIModels {
			badAccountInput(c, fmt.Sprintf("最多支持 %d 个自定义模型配置", maxCustomAIModels))
			return
		}
		encrypted, err := encryptAIKey(encKey, apiKeyPlain)
		if err != nil {
			c.JSON(http.StatusServiceUnavailable, response{Code: 50302, Message: "服务端尚未配置 AI Key 加密密钥"})
			return
		}
		isEnabled := true
		if input.Enabled != nil {
			isEnabled = *input.Enabled
		}
		supportsThinking := false
		if input.SupportsThinking != nil {
			supportsThinking = *input.SupportsThinking
		}
		supportsVision := false
		if input.SupportsVision != nil {
			supportsVision = *input.SupportsVision
		}
		cw, mo := 0, 0
		if input.ContextWindow != nil {
			cw = *input.ContextWindow
		}
		if input.MaxOutputTokens != nil {
			mo = *input.MaxOutputTokens
		}
		cw, mo = normalizeAIBudget(cw, mo)

		res, err := db.ExecContext(ctx,
			"INSERT INTO user_ai_model (user_id, name, base_url, model_id, api_key_enc, enabled, supports_thinking, supports_vision, context_window, max_output_tokens) "+
				"VALUES (?,?,?,?,?,?,?,?,?,?)",
			owner, name, baseURL, modelID, encrypted, isEnabled, supportsThinking, supportsVision, cw, mo,
		)
		if err != nil {
			accountFailure(c, err)
			return
		}
		insertedID, _ := res.LastInsertId()
		created := aiModelConfig{
			ID:               fmt.Sprintf("%s%d", customAIModelIDPrefix, insertedID),
			Name:             name,
			BaseURL:          baseURL,
			ModelID:          modelID,
			HasAPIKey:        true,
			Enabled:          isEnabled,
			IsDefault:        false,
			SupportsThinking: supportsThinking,
			SupportsVision:   supportsVision,
			ContextWindow:    cw,
			MaxOutputTokens:  mo,
		}
		data, err := aiModelListResponse(ctx, db, owner, gin.H{"model": created})
		if err != nil {
			accountFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: data})
	})

	router.PATCH("/api/me/ai-models/:id", func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		var active int
		if err := db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", owner, version).Scan(&active); err != nil {
			accountFailure(c, err)
			return
		}
		numID, err := strconv.ParseInt(strings.TrimPrefix(c.Param("id"), customAIModelIDPrefix), 10, 64)
		if err != nil || numID <= 0 {
			badAccountInput(c, "无效的模型配置编号")
			return
		}
		var current aiModelConfig
		var currentEnc []byte
		err = db.QueryRowContext(ctx,
			"SELECT name, base_url, model_id, api_key_enc, enabled, supports_thinking, supports_vision, context_window, max_output_tokens "+
				"FROM user_ai_model WHERE id=? AND user_id=?",
			numID, owner,
		).Scan(&current.Name, &current.BaseURL, &current.ModelID, &currentEnc, &current.Enabled, &current.SupportsThinking, &current.SupportsVision, &current.ContextWindow, &current.MaxOutputTokens)
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, response{Code: 40401, Message: "模型配置不存在"})
			return
		}
		if err != nil {
			accountFailure(c, err)
			return
		}

		var input aiModelInput
		if !bindAccountInput(c, &input) {
			return
		}
		if input.Name != nil {
			name := strings.TrimSpace(*input.Name)
			if n := utf8.RuneCountInString(name); n == 0 || n > 40 {
				badAccountInput(c, "配置名称需为 1 至 40 个字符")
				return
			}
			current.Name = name
		}
		if input.BaseURL != nil {
			baseURL, err := validateAIModelBaseURL(*input.BaseURL)
			if err != nil {
				badAccountInput(c, err.Error())
				return
			}
			current.BaseURL = baseURL
		}
		if input.ModelID != nil {
			modelID := strings.TrimSpace(*input.ModelID)
			if modelID == "" || len(modelID) > 120 {
				badAccountInput(c, "模型标识需为 1 至 120 个字符")
				return
			}
			current.ModelID = modelID
		}
		if input.APIKey != nil {
			trimmedKey := strings.TrimSpace(*input.APIKey)
			if trimmedKey != "" {
				if len(trimmedKey) > 1024 {
					badAccountInput(c, "API Key 过长")
					return
				}
				encrypted, err := encryptAIKey(encKey, trimmedKey)
				if err != nil {
					c.JSON(http.StatusServiceUnavailable, response{Code: 50302, Message: "服务端尚未配置 AI Key 加密密钥"})
					return
				}
				currentEnc = encrypted
			}
		}
		if input.Enabled != nil {
			current.Enabled = *input.Enabled
		}
		if input.SupportsThinking != nil {
			current.SupportsThinking = *input.SupportsThinking
		}
		if input.SupportsVision != nil {
			current.SupportsVision = *input.SupportsVision
		}
		cw := current.ContextWindow
		if input.ContextWindow != nil {
			cw = *input.ContextWindow
		}
		mo := current.MaxOutputTokens
		if input.MaxOutputTokens != nil {
			mo = *input.MaxOutputTokens
		}
		current.ContextWindow, current.MaxOutputTokens = normalizeAIBudget(cw, mo)

		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			accountFailure(c, err)
			return
		}
		defer tx.Rollback()
		if _, err := tx.ExecContext(ctx,
			"UPDATE user_ai_model SET name=?, base_url=?, model_id=?, api_key_enc=?, enabled=?, supports_thinking=?, supports_vision=?, context_window=?, max_output_tokens=? "+
				"WHERE id=? AND user_id=?",
			current.Name, current.BaseURL, current.ModelID, currentEnc, current.Enabled, current.SupportsThinking, current.SupportsVision, current.ContextWindow, current.MaxOutputTokens,
			numID, owner,
		); err != nil {
			accountFailure(c, err)
			return
		}
		fullID := fmt.Sprintf("%s%d", customAIModelIDPrefix, numID)
		if !current.Enabled {
			if _, err := tx.ExecContext(ctx, "UPDATE user_setting SET active_ai_model=? WHERE user_id=? AND active_ai_model=?", defaultAIModelID, owner, fullID); err != nil {
				accountFailure(c, err)
				return
			}
		}
		if err := tx.Commit(); err != nil {
			accountFailure(c, err)
			return
		}
		current.ID = fullID
		current.HasAPIKey = true
		data, err := aiModelListResponse(ctx, db, owner, gin.H{"model": current})
		if err != nil {
			accountFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: data})
	})

	router.DELETE("/api/me/ai-models/:id", func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		var active int
		if err := db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", owner, version).Scan(&active); err != nil {
			accountFailure(c, err)
			return
		}
		numID, err := strconv.ParseInt(strings.TrimPrefix(c.Param("id"), customAIModelIDPrefix), 10, 64)
		if err != nil || numID <= 0 {
			badAccountInput(c, "无效的模型配置编号")
			return
		}
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			accountFailure(c, err)
			return
		}
		defer tx.Rollback()
		res, err := tx.ExecContext(ctx, "DELETE FROM user_ai_model WHERE id=? AND user_id=?", numID, owner)
		if err != nil {
			accountFailure(c, err)
			return
		}
		affected, _ := res.RowsAffected()
		if affected == 0 {
			c.JSON(http.StatusNotFound, response{Code: 40401, Message: "模型配置不存在"})
			return
		}
		fullID := fmt.Sprintf("%s%d", customAIModelIDPrefix, numID)
		if _, err := tx.ExecContext(ctx, "UPDATE user_setting SET active_ai_model=? WHERE user_id=? AND active_ai_model=?", defaultAIModelID, owner, fullID); err != nil {
			accountFailure(c, err)
			return
		}
		if err := tx.Commit(); err != nil {
			accountFailure(c, err)
			return
		}
		data, err := aiModelListResponse(ctx, db, owner, nil)
		if err != nil {
			accountFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: data})
	})

	router.POST("/api/ai/test-model", func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 60*time.Second)
		defer cancel()
		var active int
		if err := db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", owner, version).Scan(&active); err != nil {
			accountFailure(c, err)
			return
		}
		if !enabled || len(encKey) != 32 {
			c.JSON(http.StatusServiceUnavailable, response{Code: 50302, Message: "助手服务尚未启用"})
			return
		}
		var input struct {
			ID       string `json:"id"`
			Name     string `json:"name"`
			BaseURL  string `json:"baseUrl"`
			ModelID  string `json:"modelId"`
			APIKey   string `json:"apiKey"`
		}
		if !bindAccountInput(c, &input) {
			return
		}
		providerName := strings.TrimSpace(input.Name)
		modelID := strings.TrimSpace(input.ModelID)
		baseURL := strings.TrimSpace(input.BaseURL)
		apiKeyPlain := strings.TrimSpace(input.APIKey)

		targetID := strings.TrimSpace(input.ID)
		if targetID == defaultAIModelID || (targetID == "" && baseURL == "" && modelID == "") {
			providerName = defaultAIModelName
			modelID = defaultAIModelID
			baseURL = ""
			if apiKeyPlain == "" {
				var enc []byte
				err := db.QueryRowContext(ctx, "SELECT s.ai_key_enc FROM "+userTable+
					" u LEFT JOIN user_setting s ON s.user_id=u.id WHERE u.id=? AND u.deleted_at IS NULL", owner).Scan(&enc)
				if err != nil {
					accountFailure(c, err)
					return
				}
				decrypted, ok := assistantModelKey(c, encKey, enc, enabled)
				if !ok {
					return
				}
				apiKeyPlain = string(decrypted)
			}
		} else {
			if numID, isCustom := parseCustomAIModelID(targetID); isCustom {
				var savedName, savedURL, savedModel string
				var savedEnc []byte
				err := db.QueryRowContext(ctx,
					"SELECT name, base_url, model_id, api_key_enc FROM user_ai_model WHERE id=? AND user_id=?",
					numID, owner,
				).Scan(&savedName, &savedURL, &savedModel, &savedEnc)
				if errors.Is(err, sql.ErrNoRows) {
					c.JSON(http.StatusNotFound, response{Code: 40401, Message: "模型配置不存在"})
					return
				}
				if err != nil {
					accountFailure(c, err)
					return
				}
				if providerName == "" {
					providerName = savedName
				}
				if baseURL == "" {
					baseURL = savedURL
				}
				if modelID == "" {
					modelID = savedModel
				}
				if apiKeyPlain == "" {
					decrypted, err := decryptAIKey(encKey, savedEnc)
					if err != nil {
						badAccountInput(c, fmt.Sprintf("无法读取「%s」的 API Key，请在设置中重新保存", savedName))
						return
					}
					apiKeyPlain = string(decrypted)
				}
			}
			validatedURL, err := validateAIModelBaseURL(baseURL)
			if err != nil {
				badAccountInput(c, err.Error())
				return
			}
			baseURL = validatedURL
			if modelID == "" || len(modelID) > 120 {
				badAccountInput(c, "模型标识需为 1 至 120 个字符")
				return
			}
			if apiKeyPlain == "" || len(apiKeyPlain) > 1024 {
				badAccountInput(c, "请输入有效的 API Key")
				return
			}
			if providerName == "" {
				providerName = modelID
			}
		}

		agentBody := gin.H{
			"message":  "",
			"history":  []any{},
			"activity": gin.H{},
			"test":     true,
			"model":    modelID,
		}
		if baseURL != "" {
			agentBody["baseUrl"] = baseURL
			agentBody["providerName"] = providerName
		}
		encoded, err := json.Marshal(agentBody)
		if err != nil {
			accountFailure(c, err)
			return
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://127.0.0.1:8000/v7/run", bytes.NewReader(encoded))
		if err != nil {
			accountFailure(c, err)
			return
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+apiKeyPlain)
		res, err := testClient.Do(req)
		if err != nil {
			c.JSON(http.StatusBadGateway, response{Code: 50201, Message: "助手服务连接失败，请检查 Agent 是否已启动"})
			return
		}
		defer res.Body.Close()
		if res.StatusCode == http.StatusNotFound {
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "Agent 版本过旧，请重启本地 Agent 服务"})
			return
		}
		if res.StatusCode != http.StatusOK {
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: assistantErrorMessage(res, providerName)})
			return
		}
		var reply assistantReply
		if err := json.NewDecoder(io.LimitReader(res.Body, 64*1024)).Decode(&reply); err != nil || strings.TrimSpace(reply.Message) == "" {
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "模型返回了无效结果"})
			return
		}
		c.JSON(http.StatusOK, response{Data: gin.H{"message": reply.Message}})
	})
}
