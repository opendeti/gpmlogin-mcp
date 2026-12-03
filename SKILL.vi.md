# GPMLogin: cách dùng

## Dùng để làm gì
Quản lý profile trình duyệt antidetect, nhóm, proxy, extension và các phiên CDP song song trên GPMLogin Global (v5.1+) thông qua API MCP gốc (Streamable HTTP, mặc định `http://127.0.0.1:9495/mcp`). Hỗ trợ nhiều máy chủ/cổng GPMLogin (`instanceId`) và khởi chạy/đóng hàng loạt an toàn.

## Công thức
- **Kiểm tra kết nối:** `gpm_doctor({ instanceId?, verifyLive: true })` → kiểm `reachable: true` và `readyForUse: true`.
- **Lưu / chọn instance GPMLogin:** `gpm_instance_save({ instanceId: "default", url: "http://127.0.0.1:9495/mcp", token: "<BEARER_TOKEN>", setDefault: true })` → xem danh sách bằng `gpm_list_instances()` hoặc đổi mặc định bằng `gpm_set_default_instance({ instanceId })`. Bỏ trống `instanceId` để dùng mặc định; truyền `instanceId` để trỏ máy chủ khác.
- **Tạo & cập nhật profile:** Gọi `gpm_list_browser_versions()` trước nếu cần truyền `browser_version` → `gpm_create_profile({ name, group_id?, raw_proxy?, browser_type?, browser_version?, os_type?, ... })` (chỉ bắt buộc `name`; trường bỏ trống tự sinh fingerprint). Cập nhật qua `gpm_update_profile({ id, ... })`; truyền `raw_proxy: ""` để gỡ proxy.
- **Mở 1 profile & gắn CDP:** `gpm_start_profile({ id, skip_proxy_check?, window_size?, window_pos?, window_scale?, remote_debugging_port?, addition_args? })` → kết nối Playwright/Puppeteer qua `websocketDebuggingUrl` (hoặc `http://127.0.0.1:<remoteDebuggingPort>`) với lõi Chromium → xong thì đóng bằng `gpm_stop_profile({ id })`.
- **Mở/đóng nhiều profile song song:** `gpm_start_profiles_batch({ profileIds, concurrency: 4, tileLayout?: { columns: 3, width: 640, height: 500 }, skip_proxy_check? })` → kiểm tra phiên đang mở qua `gpm_list_running_profiles({ probeCdp: true })` → đóng bằng `gpm_stop_profiles_batch({ profileIds })` hoặc `gpm_stop_profiles_batch({ allTracked: true })`.
- **Nhóm, Proxy & Extension:** Dùng `gpm_*_group`, `gpm_*_proxy` (`raw_proxy`: `ip:port`, `ip:port:user:pass`, hoặc `http://` / `https://` / `socks5://`), `gpm_list_extensions()`, và `gpm_set_extension_state({ id, active, applied_group_ids? })`.
- **Xoá profile an toàn:** Mặc định `gpm_delete_profile({ id, mode: "soft" })` (vào thùng rác). Tuyệt đối không dùng `mode: "hard"` nếu người dùng chưa xác nhận rõ và thiếu `confirmHardDelete: true`.
- **Gọi tool mới từ upstream:** Dùng `gpm_list_upstream_tools()` để xem danh sách tool gốc của GPMLogin và `gpm_call_raw({ toolName, arguments? })` để gọi trực tiếp.

## Công cụ
Mọi công cụ (trừ `gpm_list_instances`) đều nhận thêm `instanceId?` để chọn máy chủ GPMLogin.
- `gpm_doctor` — Kiểm tra cấu hình cục bộ, trạng thái token đã che và kết nối sống tới GPMLogin MCP (`instanceId?`, `verifyLive?`).
- `gpm_list_instances` — Liệt kê các instance đã lưu kèm `tokenPreview` đã che và `defaultInstanceId`.
- `gpm_instance_save` — Thêm hoặc cập nhật kết nối GPMLogin HTTP MCP (`instanceId?`, `url?`, `token?`, `label?`, `setDefault?`, `verifyLive?`).
- `gpm_set_default_instance` — Đổi instance mặc định đang dùng (`instanceId`).
- `gpm_instance_remove` — Xoá cấu hình một instance đã lưu (`instanceId`).
- `gpm_list_upstream_tools` — Lấy danh sách `tools/list` trực tiếp từ máy chủ GPMLogin MCP (`instanceId?`).
- `gpm_call_raw` — Gọi trực tiếp công cụ upstream theo tên và JSON (`toolName`, `arguments?`, `confirmHardDelete?`, `timeoutMs?`).
- `gpm_list_profiles` — Liệt kê profile có phân trang (`page?`, `page_size?`, `search?`, `sort?`).
- `gpm_get_profile` — Lấy chi tiết profile và cấu hình fingerprint đầy đủ (`id`).
- `gpm_create_profile` — Tạo profile mới (`name`, tuỳ chọn fingerprint/proxy/OS/browser, `extra?`).
- `gpm_update_profile` — Cập nhật một phần profile (`id`, tuỳ chọn `name` và các trường profile, `extra?`).
- `gpm_delete_profile` — Xoá mềm vào thùng rác hoặc xoá vĩnh viễn (`id`, `mode?: "soft"|"hard"`, `confirmHardDelete?`).
- `gpm_start_profile` — Mở trình duyệt profile và trả cổng/WebSocket CDP (`id`, `remote_debugging_port?`, `window_scale?`, `window_pos?`, `window_size?`, `skip_proxy_check?`, `addition_args?`).
- `gpm_stop_profile` — Đóng trình duyệt của profile đang chạy (`id`).
- `gpm_list_browser_versions` — Liệt kê phiên bản lõi Chromium và Firefox hiện có trong GPMLogin (`instanceId?`).
- `gpm_start_profiles_batch` — Mở nhiều profile song song có giới hạn luồng và xếp lưới cửa sổ (`profileIds`, `concurrency?`, `window_scale?`, `skip_proxy_check?`, `addition_args?`, `tileLayout?`).
- `gpm_stop_profiles_batch` — Đóng nhiều profile song song (`profileIds?`, `allTracked?`, `concurrency?`).
- `gpm_list_running_profiles` — Liệt kê profile đã mở trong phiên MCP hiện tại và tuỳ chọn dò CDP cục bộ (`instanceId?`, `probeCdp?`).
- `gpm_list_groups` — Liệt kê nhóm profile có phân trang (`page?`, `page_size?`, `search?`, `sort?`).
- `gpm_get_group` — Xem chi tiết một nhóm (`id`).
- `gpm_create_group` — Tạo nhóm profile mới (`name`, `sort_order?`).
- `gpm_update_group` — Đổi tên hoặc thứ tự hiển thị nhóm (`id`, `name`, `sort_order?`; chỉ áp dụng khi `sort_order > 0`).
- `gpm_delete_group` — Xoá nhóm theo ID (`id`).
- `gpm_list_proxies` — Liệt kê proxy đã lưu có phân trang (`page?`, `page_size?`, `search?`, `sort?`).
- `gpm_get_proxy` — Xem chi tiết một proxy (`id`).
- `gpm_create_proxy` — Lưu proxy mới (`raw_proxy`).
- `gpm_update_proxy` — Cập nhật proxy đã lưu (`id`, `raw_proxy`).
- `gpm_delete_proxy` — Xoá proxy theo ID (`id`).
- `gpm_list_extensions` — Liệt kê extension trình duyệt đã cài trong GPMLogin (`instanceId?`).
- `gpm_set_extension_state` — Bật hoặc tắt extension toàn cục hoặc theo danh sách nhóm (`id`, `active`, `applied_group_ids?`).

## Lỗi và cách xử lý
Lỗi trả về `{ error: { code, message, retryable, details? } }`. Không bao giờ lặp lại Bearer token hay mật khẩu proxy trong câu trả lời.
- `connection_refused` (`retryable: true`): GPMLogin chưa mở hoặc chưa bật MCP Server tại URL cấu hình; nhắc mở GPMLogin v5.1+ và bật MCP API rồi gọi lại `gpm_doctor`.
- `timeout` (`retryable: true`): Quá thời gian chờ (mặc định 25s / 60s lúc mở profile); thử lại 1 lần, bật `skip_proxy_check: true` nếu proxy chậm, hoặc tăng `timeoutMs` ở `gpm_call_raw`.
- `auth_failed` (`retryable: false`): HTTP 401/403; báo người dùng cung cấp/cập nhật Bearer token hợp lệ qua `gpm_instance_save`.
- `not_configured` / `instance_not_found` (`retryable: false`): Gọi `gpm_list_instances` kiểm tra tên instance hoặc lưu mới bằng `gpm_instance_save`.
- `hard_delete_confirmation_required` (`retryable: false`): Không tự thử lại với `hard`; hỏi xác nhận rõ từ người dùng hoặc chuyển sang `mode: "soft"`.
- `validation_error` (`retryable: false`): Sửa tham số sai (`instanceId`, URL, ID rỗng hoặc số profile batch ngoài `1..50`) rồi gọi lại.
- `upstream_error` (`retryable: false`, hoặc `true` nếu HTTP 5xx): Kiểm tra `message` (vd sai ID profile/nhóm/proxy), đối chiếu lại qua tool `list_*` hoặc thử lại 1 lần nếu HTTP 5xx.
- `store_error` (`retryable: false`): Lỗi đọc/ghi `instances.json`; báo lỗi quyền ghi thư mục dữ liệu plugin.
- Không đọc mã nguồn plugin, không tìm kiếm trên đĩa để "hiểu cách làm".

## Giới hạn
- Cần ứng dụng GPMLogin Global v5.1+ đang chạy và bật Streamable HTTP MCP Server (mặc định `http://127.0.0.1:9495/mcp`).
- Chỉ profile lõi Chromium (`browser_type: 1`) mới có CDP (`remoteDebuggingPort`, `websocketDebuggingUrl`); Firefox (`browser_type: 2`) không hỗ trợ CDP.
- Giới hạn batch: `1..50` profile ID duy nhất mỗi lần, `concurrency` `1..16` (mặc định `4`). `tileLayout`: `columns` `1..8`, `width` `320..3840`, `height` `240..2160`.
- Phân trang: `page >= 1`, `page_size` `1..200` (mặc định `30`), `sort`: `0` mới nhất (mặc định), `1` cũ nhất, `2` A-Z, `3` Z-A.
- Timeout mặc định: `25s` cho lệnh thường, `60s` cho `start_profile` (chỉnh `1.000..300.000 ms` qua biến môi trường); dò CDP (`probeCdp: true`) timeout `1,5s` và chỉ chạy với instance `localhost`/`127.0.0.1`.
- `gpm_list_running_profiles` và `gpm_stop_profiles_batch(allTracked: true)` chỉ theo dõi các profile được mở trong tiến trình MCP hiện tại.
