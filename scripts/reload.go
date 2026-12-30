// Development only. Run from server/ or agent/ via the local PowerShell launchers.
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type worker struct {
	http.Handler
	pending sync.WaitGroup
	stop    func()
}

type gateway struct {
	mu      sync.Mutex
	current *worker
}

func (g *gateway) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	g.mu.Lock()
	target := g.current
	target.pending.Add(1)
	g.mu.Unlock()
	defer target.pending.Done()
	target.ServeHTTP(w, r)
}

func (g *gateway) swap(handler http.Handler, stop func()) {
	g.mu.Lock()
	old := g.current
	g.current = &worker{Handler: handler, stop: stop}
	g.mu.Unlock()
	if old != nil {
		go func() { old.pending.Wait(); old.stop() }()
	}
}

// Watch source directories without walking the virtualenv or embedded question assets.
func snapshot(agent bool) (string, error) {
	patterns := []string{"cmd/api/*.go", "exambank/*.go", "go.mod", "go.sum"}
	if agent {
		patterns = []string{"*.py"}
	}
	var state strings.Builder
	for _, pattern := range patterns {
		paths, err := filepath.Glob(pattern)
		if err != nil {
			return "", err
		}
		for _, path := range paths {
			if strings.HasSuffix(path, "_test.go") || strings.HasPrefix(path, "test_") {
				continue
			}
			info, err := os.Stat(path)
			if err != nil {
				return "", err
			}
			fmt.Fprintln(&state, path, info.ModTime().UnixNano(), info.Size())
		}
	}
	return state.String(), nil
}

var probe = &http.Client{
	Transport: &http.Transport{DialContext: (&net.Dialer{Timeout: 60 * time.Millisecond}).DialContext},
	Timeout:   2 * time.Second,
}

func healthy(base string, agent bool) bool {
	path := "/api/ready"
	if agent {
		path = "/health"
	}
	res, err := probe.Get(base + path)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	var status struct {
		Data            struct{ Status string }
		Status, BuildID string
		ProtocolVersion int
	}
	if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&status) != nil {
		return false
	}
	if agent {
		return status.Status == "ok" && status.ProtocolVersion == 7 && status.BuildID != ""
	}
	return status.Data.Status == "ready"
}

func launch(g *gateway, agent bool, dir, revision string) error {
	var binary string
	keep := false
	if !agent {
		binary = filepath.Join(dir, fmt.Sprintf("api-%d.exe", time.Now().UnixNano()))
		defer func() {
			if !keep {
				os.Remove(binary)
			}
		}()
		// Skip optimization of the edited package only. Dependencies stay cached.
		build := exec.Command("go", "build", "-tags=binarystudy_local", "-buildvcs=false", "-gcflags=-N -l", "-ldflags=-s -w", "-o", binary, "./cmd/api")
		build.Stdout, build.Stderr = os.Stdout, os.Stderr
		if err := build.Run(); err != nil {
			return fmt.Errorf("build: %w", err)
		}
	}
	socket, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	addr := socket.Addr().String()
	socket.Close()
	var cmd *exec.Cmd
	if agent {
		_, port, _ := net.SplitHostPort(addr)
		cmd = exec.Command(filepath.Join(".venv", "Scripts", "python.exe"), "dev_app.py", port)
	} else {
		cmd = exec.Command(binary)
		cmd.Env = append(os.Environ(), "API_ADDR="+addr)
	}
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Start(); err != nil {
		return err
	}
	done := make(chan struct{})
	go func() { cmd.Wait(); close(done) }()
	stop := func() {
		select {
		case <-done:
		default:
			if agent {
				// The Windows venv launcher creates a second Python process.
				if err := exec.Command("taskkill.exe", "/T", "/F", "/PID", fmt.Sprint(cmd.Process.Pid)).Run(); err != nil {
					log.Print(err)
				}
			}
			cmd.Process.Kill()
			<-done
		}
		if !agent {
			os.Remove(binary)
		}
	}
	defer func() {
		if !keep {
			stop()
		}
	}()
	target := &url.URL{Scheme: "http", Host: addr}
	deadline := time.Now().Add(25 * time.Second)
	for time.Now().Before(deadline) {
		select {
		case <-done:
			return fmt.Errorf("worker exited: %v", cmd.ProcessState)
		default:
		}
		if latest, err := snapshot(agent); err != nil || revision != latest {
			return fmt.Errorf("source changed during startup")
		}
		if healthy(target.String(), agent) {
			proxy := httputil.NewSingleHostReverseProxy(target)
			proxy.FlushInterval = -1
			g.swap(proxy, stop)
			keep = true
			log.Printf("Serving %s (pid %d)", addr, cmd.Process.Pid)
			go func() {
				<-done
				g.mu.Lock()
				defer g.mu.Unlock()
				if g.current.Handler == proxy {
					log.Fatalf("active worker exited: %v", cmd.ProcessState)
				}
			}()
			return nil
		}
		time.Sleep(40 * time.Millisecond)
	}
	return fmt.Errorf("worker readiness timed out")
}

func main() {
	agent := os.Args[1] == "agent"
	addr := os.Getenv("API_ADDR")
	if agent {
		addr = "127.0.0.1:8000"
	}
	host, port, err := net.SplitHostPort(addr)
	if err != nil || host != "127.0.0.1" {
		log.Fatal("expected local development address")
	}
	var g gateway
	dir := ""
	if !agent {
		cache, err := os.UserCacheDir()
		if err != nil {
			log.Fatal(err)
		}
		dir = filepath.Join(cache, "BinaryStudy", "dev-api", port)
		if err := os.MkdirAll(dir, 0700); err != nil {
			log.Fatal(err)
		}
		files, err := filepath.Glob(filepath.Join(dir, "api-*.exe"))
		if err != nil {
			log.Fatal(err)
		}
		for _, file := range files {
			os.Remove(file)
		}
	}
	revision, err := snapshot(agent)
	if err != nil {
		log.Fatal(err)
	}
	if err := launch(&g, agent, dir, revision); err != nil {
		log.Fatal(err)
	}
	go func() { log.Fatal(http.ListenAndServe(addr, &g)) }()
	for range time.Tick(150 * time.Millisecond) {
		next, err := snapshot(agent)
		if err != nil || next == revision {
			continue
		}
		revision = next
		if err := launch(&g, agent, dir, revision); err != nil {
			log.Printf("Keeping previous worker: %v", err)
		}
	}
}
