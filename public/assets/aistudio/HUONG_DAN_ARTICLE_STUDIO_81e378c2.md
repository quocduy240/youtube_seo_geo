# Article Studio cho ytseogep: hướng dẫn và kế hoạch tiếp theo

Bản vá `ytseogep_article_studio.patch` dựa trên commit `5ffc484` (21/12/2026, 18:44).

Đã chạy trên bản clone sạch: `lint` đạt, 48/48 test `node:test`, 9/9 test Jest. `vite build` đạt. Chuỗi tạo → tải → nạp → ước tính nâng cấp đã chạy trên SQLite qua API.
**Chưa chạy:** gọi Gemini thật, deploy lên Cloudflare, bấm thử giao diện trên trình duyệt.

## 1. Cài đặt
```bash
git checkout -b article-studio
git apply ytseogep_article_studio.patch
bun install && bun run lint && bun run test && bun run test:unit
bun run db:migrate:local      # thử ở máy trước
bun run db:migrate:remote && bun run build && bun run deploy
```

Nếu AI Studio quản lý mã, đính kèm file patch và yêu cầu: *"Áp dụng nguyên văn bản vá này, không viết lại, rồi chạy lint và test."*

**Làm ngay nếu bạn từng bấm sao lưu R2:** bản cũ cho tải `backups/` qua `/api/files/` mà không cần đăng nhập. Sau khi deploy, hãy purge cache Cloudflare. Nếu webhook URL có chứa token thì đổi token.

## 2. Quy trình dùng hằng ngày
| Bước | Thao tác | Ai làm | Token |
|---|---|---|---|
| 1 | Nạp video, tải lên file SRT/VTT | Bạn + code | 0 |
| 2 | Trích atom, duyệt atom | AI trích, bạn duyệt | Có (bước sẵn có) |
| 3 | Tab **Bài viết** → nhập Video ID → **Tạo bài** | Code | 0 |
| 4 | **Xem trước** | Code | 0 |
| 5 | **Nâng cấp 1 chạm** (hiện số token ước tính trước khi chạy) | AI, chỉ mục còn mỏng | Có |
| 6 | Đọc lại → **Duyệt** → **Tải HTML** | Bạn | 0 |

Không có file SRT thì bằng chứng không kiểm được, và bài chỉ ở dạng nháp.

**Đường qua AI Studio (không dùng token của API key trong app):** bấm **Tải cho AI Studio** (`.md`) → đưa vào AI Studio → lưu JSON nhận được thành file `.json` → **Nạp bài**. Server kiểm lại mọi trích dẫn, và đoạn mới phải được duyệt.

## 3. Phân bổ token
| Việc | Cách làm |
|---|---|
| Ghép bài, mục lục, FAQ, meta, biểu đồ bước và mốc thời gian, JSON-LD, chấm điểm | Code thuần, 0 token |
| Viết sâu mục còn mỏng | Model nhẹ (`ARTICLE_AI_MODEL`, mặc định `gemini-3.5-flash-lite`) |
| Chỉ gửi cho AI | Câu trả lời, trích dẫn và vài câu lời thoại xung quanh của đúng mục đó |
| Đầu vào không đổi | Lấy từ cache KV, không gọi lại (kể cả kết quả đã bị loại) |
| Trần mỗi ngày | `ARTICLE_DAILY_TOKENS` (mặc định 60000); phần vượt được hoãn |

**Lấy thời gian bù năng suất:** đặt `ARTICLE_NIGHTLY_UPGRADE=1`. Cron sẵn có (02:00 UTC, tức 09:00 giờ Việt Nam) sẽ nâng cấp dần các bài đến khi hết trần. Mặc định tắt để không phát sinh chi phí ngoài ý muốn.

Trần token lưu trong KV nên chỉ là **trần mềm**. Hãy đặt thêm hạn mức chi tiêu ở tài khoản Google. Kiểm tra tên model và giá trong trang giá Gemini trước khi bật.

## 4. Kiểm SEO/GEO tự động
- **Chặn đăng:** mục không có bằng chứng, trích dẫn không khớp lời thoại, số không có trong nguồn, chữ AI hoặc file nạp chưa duyệt.
- **Nhắc sửa:** độ dài tiêu đề và meta, từ khoá ở tiêu đề và đoạn mở, câu trả lời trực tiếp, mục quá ngắn, thiếu hình, alt, FAQ.

Các ngưỡng này là quy ước biên tập, không bảo đảm thứ hạng. Kiểm số không thay được việc đọc: AI vẫn có thể diễn đạt sai ý mà không thêm số nào.

## 5. Hình ảnh và biểu đồ
- Tự sinh: sơ đồ các bước và dòng thời gian (SVG nằm trong HTML).
- Ảnh thật: thêm vào `images` trong JSON (`src` là `https://` hoặc `/api/files/uploads/...`, kèm `alt`, `credit`) rồi nạp lại.
- Biểu đồ cột: `charts` với `kind: "bar"`; giá trị phải có trong lời thoại.
- File HTML tải về: SVG nằm sẵn trong file, ảnh ngoài vẫn là đường link.

## 6. Việc tiếp theo cho AI Studio (theo thứ tự)
Làm từng việc, theo Clean Architecture 4 lớp, DI, `async/await`, exception riêng, Jest cho domain và use-case.

1. Nút tải ảnh lên và gắn ảnh vào mục ngay trên giao diện.
2. Trình soạn: sửa tiêu đề, từ khoá, đoạn văn; xem danh sách lỗi theo từng mục (hiện chỉ thấy số lỗi, muốn xem tên lỗi thì mở file `.md`).
3. Route đăng công khai `/bai/:slug`, chỉ phục vụ bản `publishable`, thêm vào sitemap.
4. Lấy lời thoại tự động (Gemini đọc URL YouTube) cho video chưa có SRT.
5. Gemini Batch API cho nâng cấp hàng loạt: giá bằng một nửa, trả kết quả chậm (tối đa khoảng 24 giờ).
6. Gộp nhiều video vào một bài (hiện mỗi bài một video).
