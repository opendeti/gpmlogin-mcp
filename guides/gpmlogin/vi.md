# GPMLogin — Hướng dẫn cho AI Agent

Plugin này kết nối tới **API MCP gốc (Streamable HTTP)** của **GPMLogin Global (v5.1+)** để quản lý profile antidetect, nhóm, proxy, extension và phiên CDP.

## Quy trình dùng chuẩn
1. **Kiểm tra kết nối:** gọi `gpm_doctor` (hoặc `gpm_list_instances`) trước để chắc chắn GPMLogin đang chạy và đã cấu hình URL/token.
2. **Lưu kết nối (nếu chưa cấu hình):** dùng `gpm_instance_save` với `instanceId` (vd `default`, `vps-1`), `url` (mặc định `http://127.0.0.1:9495/mcp`) và `token`. Không bao giờ lặp lại token trong câu trả lời.
3. **Tạo & khởi chạy profile:**
   - Tra phiên bản lõi trước khi tạo: `gpm_list_browser_versions`.
   - Tìm/tạo profile: `gpm_list_profiles`, `gpm_get_profile`, `gpm_create_profile`, `gpm_update_profile`.
   - Khởi chạy 1 profile: `gpm_start_profile` → lấy `remote_debugging_port` và `websocket_debugging_url` để kết nối Playwright/CDP (`connectOverCDP`). Lưu ý: profile lõi Firefox không hỗ trợ CDP.
   - Khởi chạy nhiều profile song song: dùng `gpm_start_profiles_batch` (hỗ trợ xếp lưới cửa sổ và giới hạn `concurrency`), kiểm tra phiên đang mở qua `gpm_list_running_profiles`, đóng bằng `gpm_stop_profile` hoặc `gpm_stop_profiles_batch`.
4. **Nhóm, Proxy & Extension:** dùng `gpm_*_group`, `gpm_*_proxy`, `gpm_list_extensions`, `gpm_set_extension_state`.
5. **An toàn xoá dữ liệu:** `gpm_delete_profile` mặc định `mode: "soft"` (vào thùng rác). Không bao giờ dùng `mode: "hard"` nếu người dùng chưa xác nhận rõ ràng (bắt buộc kèm `confirmHardDelete: true`).
6. **Tương thích mở rộng:** nếu GPMLogin bản mới có thêm công cụ mới, dùng `gpm_list_upstream_tools` và `gpm_call_raw`.
