package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	pathpkg "path"
	"strings"

	"agentflow/internal/application"
	"agentflow/internal/domain"
	"agentflow/internal/engine"
	"agentflow/internal/mcpserver"
)

type mainBotWorkspaceKey struct{}

func mainBotWorkspaceRun(ctx context.Context) string {
	id, _ := ctx.Value(mainBotWorkspaceKey{}).(string)
	return id
}

// workspaceRun is the run whose workspace the workspace tools operate on: the
// task of a task conversation, else the workspace the conversation is bound to.
func (s *AgentToolSession) workspaceRun() string {
	if s.RunID != "" {
		return s.RunID
	}
	s.workspaceMu.Lock()
	defer s.workspaceMu.Unlock()
	return s.workspaceRunID
}

// conversationWorkspace returns the workspace an ordinary conversation is
// bound to; task conversations never bind one.
func (s *AgentToolSession) conversationWorkspace() string {
	if s.RunID != "" {
		return ""
	}
	s.workspaceMu.Lock()
	defer s.workspaceMu.Unlock()
	return s.workspaceRunID
}

// Project participants share one workspace binding. A personal conversation
// uses its owner's binding.
func (s *AgentToolSession) canOpenConversationWorkspace() bool {
	return s.RunID == "" && s.ChatSessionID != "" &&
		(s.ProjectID != "" || s.UserID > 0 && s.ChatOwnerID == s.UserID)
}

func (h *agentToolGateway) mayUseWorkspace(s *AgentToolSession, run domain.Run) bool {
	if run.ExecutionContext.ProjectID != s.ProjectID || s.User.ID != s.UserID {
		return false
	}
	if !run.IsPersonalWorkspace() {
		return true
	}
	if !s.canOpenConversationWorkspace() {
		return false
	}
	conv, ok := h.repo.AssistantSession(s.UserID, s.ChatSessionID)
	return ok && conv.WorkspaceRunID == run.ID && conversationMayBind(conv, run, s.ProjectID)
}

func mainBotWorkspaceTools(s *AgentToolSession) []agentToolDescriptor {
	if s.Mode != AgentToolAssistant || (s.RunID == "" && !s.canOpenConversationWorkspace()) {
		return nil
	}
	// Files, patches and commands use the CLI's native tools inside the
	// workspace; git, pushes and PRs use the agent's own git with the
	// requester's credentials, and PRs are registered when the turn ends. Only
	// the mode switch stays; files reach the user through
	// workbench_publish_artifact's path.
	return []agentToolDescriptor{workspaceOpenDescriptor()}
}

func (h *agentToolGateway) callMainBotWorkspace(ctx context.Context, s *AgentToolSession, name string, args map[string]any) (result string, resultErr error) {
	if len(mainBotWorkspaceTools(s)) == 0 {
		return "", errAgentToolForbidden
	}
	if name == "workbench_platform_mode" {
		s.requestMode(domain.AssistantModePlatform)
		raw, _ := json.Marshal(map[string]any{"mode": "platform", "handoff": true, "notice": "工作区保留，准备切回平台模式。" + assistantHandoffNotice})
		return string(raw), nil
	}
	if name == "workbench_workspace_open" {
		if s.RuntimeMode == domain.AssistantModeWorkspace {
			return "", fmt.Errorf("切换工作区前先调用 workbench_platform_mode，等待原生进程退出后再打开工作区")
		}
		// Only Main Bot picks the workspace. A subagent calls through the same
		// gateway, so while any dispatch runs the binding stays as it is.
		if s.dispatchRunning() {
			return "", fmt.Errorf("子 Agent 运行期间不能打开或切换工作区：子 Agent 只在当前工作区里工作。需要别的工作区时在汇报里说明，由 Main Bot 在子 Agent 结束后打开")
		}
		return h.openConversationWorkspace(ctx, s, args)
	}
	releaseTurn := s.workspaceTurn.lockOperation()
	defer releaseTurn()
	runID := s.workspaceRun()
	if expected := mainBotWorkspaceRun(ctx); expected != "" && expected != runID {
		return "", fmt.Errorf("工作区已切换，请重新调用工具")
	}
	if runID == "" {
		return "", fmt.Errorf("本对话还没有工作区：先调用 workbench_workspace_open 打开一个")
	}
	run, ok := h.repo.RunState(runID)
	if !ok || !h.mayUseWorkspace(s, run) {
		return "", errAgentToolForbidden
	}
	if engine.WorkspaceRunID(run) != run.ID {
		return "", fmt.Errorf("子 LOOP 共享父任务工作区，请从父任务操作")
	}
	wasReclaimed := !run.WorkspaceCleanedAt.IsZero()
	var restoredArtifacts []string
	// The first successful operation must tell Main Bot it restored a snapshot;
	// a readable file after lazy restore does not imply the old workspace survived.
	defer func() {
		if (!wasReclaimed && len(restoredArtifacts) == 0) || resultErr != nil {
			return
		}
		var payload map[string]any
		if json.Unmarshal([]byte(result), &payload) == nil && payload != nil {
			if wasReclaimed {
				payload["workspaceRestored"] = true
				payload["workspaceNotice"] = "原工作区已回收，本次已恢复保存的文件快照。命令执行前会检查并准备当前运行环境。达到空闲时限后会再次回收。"
			}
			if len(restoredArtifacts) > 0 {
				payload["restoredArtifacts"] = restoredArtifacts
				payload["workspaceNotice"] = "当前目录已补回缺失的归档产物，已有文件未覆盖；这是产物重建，不是完整历史工作区快照恢复。"
			}

			raw, err := json.Marshal(payload)
			if err == nil {
				result = string(raw)
			}
		}
	}()
	ctx, restoredArtifacts, release, err := h.mainBotWorkspaceLease(ctx, s, runID)
	if err != nil {
		return "", err
	}
	defer release()
	ctx = context.WithValue(ctx, requestUserContextKey{}, domainUserToAuth(s.User))
	ctx = context.WithValue(ctx, mainBotWorkspaceKey{}, runID)
	switch name {
	case workspacePreviewServiceToolName:
		return h.callWorkspacePreviewService(ctx, s, run, args)
	case "workbench_workspace_tree":
		// Internal only: preparing the workspace on open restores a reclaimed
		// snapshot and starts the sandbox before the CLI hands over.
		path, _ := args["path"].(string)
		return h.invokeMainBotWorkspace(ctx, s, "GET", "tree", nil, map[string]string{"path": path})
	case workspaceAttachInternal:
		// Internal: workbench_publish_artifact with a path, and role deliverables.
		return h.attachWorkspaceFile(ctx, s, args)
	}
	return "", errAgentToolUnknown
}

// mainBotWorkspaceLease reuses the turn's lease and restores a reclaimed
// workspace. Callers outside a conversation turn own a short operation lease.
func (h *agentToolGateway) mainBotWorkspaceLease(ctx context.Context, s *AgentToolSession, runID string) (context.Context, []string, func(), error) {
	release := func() {}
	if h.engine == nil {
		return ctx, nil, release, nil
	}
	ctx = withAssistantDockerBuildProgress(ctx, s)
	if s.workspaceTurn != nil {
		ctx, err := s.workspaceTurn.lease(ctx, runID)
		if err != nil {
			return ctx, nil, release, err
		}
		restored, err := h.engine.PrepareConversationWorkspace(ctx, runID, engine.ConversationWorkspaceToken(ctx, runID))
		return ctx, restored, release, err
	}
	if err := h.engine.MaterializeConversationWorkspace(ctx, runID); err != nil {
		return ctx, nil, release, fmt.Errorf("准备工作区失败：%w", err)
	}
	// The generation's lease only covers the task of a task conversation.
	token := ""
	if runID == s.RunID {
		token = s.WorkspaceToken
	}
	if token == "" {
		var err error
		if token, err = h.engine.BeginConversationWorkspaceUse(runID); err != nil {
			return ctx, nil, release, err
		}
		release = func() {
			if result, err := h.engine.EndConversationWorkspaceUseAsync(ctx, runID, token); err == nil {
				trackAssistantWorkspaceSave(runID, result)
			}
		}
	}
	restored, err := h.engine.PrepareConversationWorkspace(ctx, runID, token)
	if err != nil {
		release()
		return ctx, nil, func() {}, err
	}
	return engine.WithConversationWorkspaceToken(ctx, token, runID), restored, release, nil
}
func (h *agentToolGateway) invokeMainBotWorkspace(ctx context.Context, s *AgentToolSession, method, endpoint string, body any, query map[string]string) (string, error) {
	runID := mainBotWorkspaceRun(ctx)
	if runID == "" {
		runID = s.workspaceRun()
	}
	path := "/api/runs/{id}/workspace"
	if endpoint != "" {
		path += "/" + endpoint
	}
	result, err := (mcpserver.LocalInvoker{Handler: h.api}).Invoke(ctx, application.Operation{Method: method, Path: path}, mcpserver.ToolInput{Path: map[string]string{"id": runID}, Query: query, Body: body})
	if err != nil {
		return "", err
	}
	if result.Status < 200 || result.Status >= 300 {
		return "", &mainBotWorkspaceError{status: result.Status, body: string(result.Body)}
	}
	return redactAgentToolResult(string(result.Body), s.User), nil
}

// mainBotWorkspaceError keeps the HTTP answer of a workspace endpoint; its text
// is the response body, as Main Bot has always seen it.
type mainBotWorkspaceError struct {
	status int
	body   string
}

func (e *mainBotWorkspaceError) Error() string { return e.body }

var workspaceAttachmentTypes = map[string]string{
	".html": "text/html", ".htm": "text/html",
	".md": "text/markdown", ".markdown": "text/markdown",
	".txt": "text/plain", ".log": "text/plain", ".py": "text/plain",
	".csv": "text/csv", ".yaml": "text/yaml", ".yml": "text/yaml",
	".json": "application/json", ".xml": "application/xml",
}

// workspaceDeliverableTypes covers software packages, archives, documents and
// media that a turn may hand to the user as downloadable attachments. Text
// files stay on the redacted inline preview path above.
var workspaceDeliverableTypes = map[string]string{
	".zip": "application/zip", ".7z": "application/x-7z-compressed", ".rar": "application/vnd.rar",
	".tar": "application/x-tar", ".gz": "application/gzip", ".tgz": "application/gzip",
	".bz2": "application/x-bzip2", ".xz": "application/x-xz", ".zst": "application/zstd",
	".exe": "application/vnd.microsoft.portable-executable", ".msi": "application/x-msi",
	".msix": "application/msix", ".appx": "application/vnd.ms-appx",
	".dmg": "application/x-apple-diskimage", ".pkg": "application/octet-stream",
	".apk": "application/vnd.android.package-archive", ".aab": "application/octet-stream",
	".apks": "application/zip", ".xapk": "application/zip", ".ipa": "application/octet-stream",
	".deb": "application/vnd.debian.binary-package", ".rpm": "application/x-rpm",
	".appimage": "application/x-executable", ".run": "application/x-executable",
	".jar": "application/java-archive", ".war": "application/java-archive",
	".whl": "application/zip", ".vsix": "application/zip", ".iso": "application/x-iso9660-image",
	".img": "application/octet-stream", ".bin": "application/octet-stream", ".wasm": "application/wasm",
	".pdf": "application/pdf", ".doc": "application/msword",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xls":  "application/vnd.ms-excel",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".ppt":  "application/vnd.ms-powerpoint",
	".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	".odt":  "application/vnd.oasis.opendocument.text",
	".ods":  "application/vnd.oasis.opendocument.spreadsheet",
	".odp":  "application/vnd.oasis.opendocument.presentation",
	".rtf":  "application/rtf",
	".png":  "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
	".gif": "image/gif", ".webp": "image/webp",
	".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
	".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4",
	".sqlite": "application/vnd.sqlite3", ".db": "application/octet-stream",
	".parquet": "application/octet-stream", ".bak": "application/octet-stream",
	".dat": "application/octet-stream",
}

const workspaceDeliverableLimit = int64(1 << 30) // 1 GiB

func workspaceDeliverableMime(name string) (string, bool) {
	lower := strings.ToLower(name)
	switch {
	case strings.HasSuffix(lower, ".tar.gz"):
		return "application/gzip", true
	case strings.HasSuffix(lower, ".tar.bz2"):
		return "application/x-bzip2", true
	case strings.HasSuffix(lower, ".tar.xz"):
		return "application/x-xz", true
	case strings.HasSuffix(lower, ".tar.zst"):
		return "application/zstd", true
	}
	mime, ok := workspaceDeliverableTypes[pathpkg.Ext(lower)]
	return mime, ok
}

// attachWorkspaceFile hands a workspace file to the user as an attachment of
// this turn's reply: the user cannot reach the execution machine, so a
// workspace path or localhost link opens nothing for them. Small text files
// keep the redacted inline preview; archives, installers, documents and media
// are staged as file-backed attachments so large deliverables never sit in
// memory.
func (h *agentToolGateway) attachWorkspaceFile(ctx context.Context, s *AgentToolSession, args map[string]any) (string, error) {
	runID := mainBotWorkspaceRun(ctx)
	if runID == "" {
		runID = s.workspaceRun()
	}
	raw, _ := args["path"].(string)
	rel := strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(raw), "file://"), "/workspace/")
	if marker := "/" + runID + "/"; runID != "" && pathpkg.IsAbs(rel) && strings.Contains(rel, marker) {
		rel = rel[strings.LastIndex(rel, marker)+len(marker):]
	}
	if rel == "" {
		return "", fmt.Errorf("path is required")
	}
	name := pathpkg.Base(strings.ReplaceAll(rel, "\\", "/"))
	_, deliverable := ctx.Value(roleDeliverableKey{}).(bool)
	if mimeType := workspaceAttachmentTypes[strings.ToLower(pathpkg.Ext(name))]; mimeType != "" {
		result, err := (mcpserver.LocalInvoker{Handler: h.api}).Invoke(ctx, application.Operation{Method: "GET", Path: "/api/runs/{id}/workspace/file"}, mcpserver.ToolInput{Path: map[string]string{"id": runID}, Query: map[string]string{"path": rel}})
		if err != nil {
			return "", err
		}
		if result.Status < 200 || result.Status >= 300 {
			return "", fmt.Errorf("%s", redactAgentToolResult(string(result.Body), s.User))
		}
		var file struct {
			Content string `json:"content"`
		}
		if err := json.Unmarshal(result.Body, &file); err != nil {
			return "", err
		}
		// Same redaction as any tool result, without its length cap.
		content := redactAuthorizationValues(redactAssistantSecrets(file.Content, s.User))
		if err := s.addReplyFile(name, mimeType, []byte(content), !deliverable); err != nil {
			return "", err
		}
		out, _ := json.Marshal(map[string]any{"attached": name, "notice": "已附在本轮回复里，用户可在对话和产物栏打开；回复里提文件名即可，不要再给路径。"})
		return string(out), nil
	}
	mimeType, ok := workspaceDeliverableMime(name)
	if !ok {
		return "", fmt.Errorf("path 只能是工作区里的文本文件（html、md、txt、log、py、csv、yaml、json、xml）或可交付格式（zip、7z、exe、msi、dmg、apk、deb、rpm、pdf、Office 文档、图片、音视频等），单个不超过 1GB")
	}
	run, ok := h.repo.RunState(runID)
	if !ok || !h.mayUseWorkspace(s, run) {
		return "", errAgentToolForbidden
	}
	root, reason := h.engine.LocalRunWorkspace(run)
	if reason != "" {
		return "", fmt.Errorf("当前工作区不在本机，无法交付文件：%s", reason)
	}
	target, _, err := resolveWorkspacePath(root, rel, false)
	if err != nil {
		return "", err
	}
	info, err := os.Lstat(target)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("workspace path is not a regular file")
	}
	if info.Size() == 0 {
		return "", fmt.Errorf("文件为空，无法交付")
	}
	if info.Size() > workspaceDeliverableLimit {
		return "", fmt.Errorf("文件超过 1GB，无法交付")
	}
	if strings.HasPrefix(mimeType, "image/") {
		source, openErr := os.Open(target)
		if openErr != nil {
			return "", openErr
		}
		head := make([]byte, 512)
		n, _ := source.Read(head)
		source.Close()
		if !strings.HasPrefix(http.DetectContentType(head[:n]), "image/") {
			return "", fmt.Errorf("文件内容与图片扩展名不符")
		}
	}
	if err := s.addReplyFilePath(name, mimeType, target, info.Size(), !deliverable); err != nil {
		return "", err
	}
	out, _ := json.Marshal(map[string]any{"attached": name, "size": info.Size(), "mimeType": mimeType, "notice": "已附在本轮回复里，用户可在产物栏直接点击下载；回复里提文件名即可，不要再给路径。"})
	return string(out), nil
}
