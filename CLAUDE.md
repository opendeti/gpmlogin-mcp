# CLAUDE.md — Hướng dẫn kỹ thuật dự án GPMLogin MCP

## Nguyên tắc kiến trúc
1. **Phân lớp 1 chiều nghiêm ngặt:**
   - `src/config` -> không import các tầng trên
   - `src/domain` -> thuần TypeScript, không ghi đĩa, không gọi mạng
   - `src/infra` -> chỉ import `config` + `domain` (logger che bí mật, file lock, store đa instance, HTTP MCP client)
   - `src/gpm` -> chỉ import `config` + `domain` + `infra` (`GpmService`: quản lý phiên, batch song song, kiểm tra CDP)
   - `src/mcp` -> chỉ đăng ký MCP tools & gọi `GpmService`
2. **Không bao giờ in log ra `stdout`:** MCP dùng `stdout` cho JSON-RPC. Mọi log bắt buộc đi qua `StderrLogger` (`console.error`).
3. **Bảo mật tuyệt đối Bearer token & thông tin proxy:** Không bao giờ ghi cứng token trong mã nguồn, không in token thô trong log/lỗi/output tool (chỉ trả preview đã che dạng `xxxx...yyyy`).
4. **An toàn đa tiến trình trên Windows:** Mọi thao tác đọc/ghi `instances.json` phải đi qua `KeyedMutex` + `withFileLock` + `atomicWriteJson` (có retry `EPERM`/`EBUSY`).
5. **An toàn xoá vĩnh viễn:** `gpm_delete_profile` với `mode: "hard"` bắt buộc `confirmHardDelete: true`.
