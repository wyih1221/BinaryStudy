package main

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/go-sql-driver/mysql"

	"github.com/gin-gonic/gin"
)

type response struct {
	Code    int    `json:"code"`
	Data    any    `json:"data"`
	Message string `json:"message"`
}

// Application DATETIME values use UTC wall time, regardless of the host timezone.
func openDatabase(dsn string) (*sql.DB, error) {
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil {
		return nil, err
	}
	cfg.Loc = time.UTC
	cfg.ParseTime = true
	connector, err := mysql.NewConnector(cfg)
	if err != nil {
		return nil, err
	}
	return sql.OpenDB(connector), nil
}

func main() {
	router := gin.Default()
	dsn := os.Getenv("MYSQL_DSN")
	if dsn != "" {
		db, err := openDatabase(dsn)
		if err != nil {
			log.Print("invalid MySQL configuration")
			os.Exit(1)
		}
		defer db.Close()
		db.SetMaxOpenConns(30)
		db.SetMaxIdleConns(10)
		db.SetConnMaxLifetime(time.Hour)
		questionRoutes(router, db)

		if secret := os.Getenv("JWT_SECRET"); len(secret) >= 32 {
			router.POST("/api/auth/register", register(db, []byte(secret)))
			router.POST("/api/auth/login", login(db, []byte(secret)))
			router.GET("/api/me", currentUser(db, []byte(secret)))
			accountRoutes(router, db, []byte(secret))
			if err := assistantRoutes(router, db, []byte(secret), os.Getenv("AI_KEY_ENCRYPTION_KEY"), os.Getenv("AGENT_ENABLED") == "true"); err != nil {
				log.Fatal(err)
			}
			practiceRoutes(router, db, []byte(secret))
			practicePaperRoutes(router, db, []byte(secret))
			statsRoutes(router, db, []byte(secret))
			customQuestionRoutes(router, db, []byte(secret))
			classRoutes(router, db, []byte(secret))
			classExtrasRoutes(router, db, []byte(secret))
			studyInviteRoutes(router, db, []byte(secret))
			paperRoutes(router, db, []byte(secret))
			mockExamRoutes(router, db, []byte(secret))
			diaryRoutes(router, db, []byte(secret))
			scheduleRoutes(router, db, []byte(secret))
			fortuneRoutes(router, db, []byte(secret))
			focusRoutes(router, db, []byte(secret))
			mindMapRoutes(router, db, []byte(secret))
		}

		router.GET("/api/ready", func(c *gin.Context) {
			ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
			defer cancel()
			if err := db.PingContext(ctx); err != nil {
				c.JSON(http.StatusServiceUnavailable, response{Code: 50301, Message: "database unavailable"})
				return
			}
			c.JSON(http.StatusOK, response{Data: map[string]string{"status": "ready"}})
		})
	}
	router.GET("/api/ping", func(c *gin.Context) {
		c.JSON(http.StatusOK, response{
			Data: map[string]string{"status": "ok"},
		})
	})

	addr := os.Getenv("API_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	if err := router.Run(addr); err != nil {
		log.Fatal(err)
	}
}
