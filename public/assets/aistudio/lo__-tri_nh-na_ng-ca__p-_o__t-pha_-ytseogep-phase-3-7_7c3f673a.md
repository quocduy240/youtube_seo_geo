# UPGRADE ROADMAP: `ytseogep` MASTER KNOWLEDGE COMPILER (PHASE 3 → PHASE 7)

> **Repo mục tiêu:** `https://github.com/quocduy240/youtube_seo_geo.git` **Môi trường live:** `https://ytgeo.duyvo.win/` (Worker `ytseogep`, D1 `ytseogep-db`, KV `KV`, R2 `ytseogep-r2`) **Mục tiêu đột phá:** Chuyển đổi từ *"Kho lưu trữ video có cấu trúc"* thành **Bộ máy Biên tập & Phân phối Tri thức Đa kênh (Master Knowledge Compiler)** kết nối trực tiếp vào hệ sinh thái web vệ tinh (`thucduongphuctho.net` và các dự án `*.duyvo.win`) cùng pipeline video AI.

---

## 0. NGUYÊN TẮC BẮT BUỘC KHI THỰC THI TRONG GOOGLE AI STUDIO

1. **Giữ nguyên hạ tầng đang chạy:** Không ghi đè `wrangler.jsonc`, không xóa migration cũ (`0001`, `0002`), không làm hỏng luồng preview local `server.ts`.
2. **Zero-LLM Runtime:** Toàn bộ thống kê, duyệt trạng thái, gộp thực thể, gợi ý liên kết nội bộ, Service Binding RPC và xuất file chạy **100% mã thuần xác định**.
3. **Pure Cloudflare D1 SQL:**
   * Tuyệt đối **KHÔNG** dùng chú thích `--` trong tệp `.sql`.
   * Tuyệt đối **KHÔNG** dùng CTE (`WITH ... AS (...)`).
   * Luôn dùng `db.prepare(sql).bind(...params)`.
4. **Pure Web Standards:** Không import `fs`, `path`, `os`, `crypto`, `http` trong Worker runtime.
5. **Refactor Gate:** React `.tsx <= 600 dòng`, Worker Route `.ts <= 500 dòng`, Utility/Repository `.ts <= 400 dòng`.
6. **Khóa bảo mật Admin:** Mọi route ghi/duyệt/gộp/đẩy/upload bắt buộc qua `requireAdminAuth` (`quocduy240@gmail.com`).
7. **Phiên bản hóa Cache:** Khi thay đổi cấu trúc payload D1/KV, tăng tiền tố khóa cache trong `src/core/config.ts` (`v2:` → `v3:`).

---

## STEP 1 (PHASE 3): CHUẨN HÓA ĐẦU VÀO & CỔNG DUYỆT YMYL

### Mục tiêu

Đảm bảo độ chính xác của nguồn dữ liệu sức khỏe/thực dưỡng trước khi phơi bày cho bot AI và web vệ tinh.

### 1.1. Migration D1 (`migrations/0003_workflow_and_targets.sql`)

Gương lại DDL vào `schema.sql` và `src/core/d1-schema.ts`:

```sql
ALTER TABLE knowledge_atoms ADD COLUMN status TEXT DEFAULT 'draft';
ALTER TABLE knowledge_atoms ADD COLUMN reviewed_at TEXT;
ALTER TABLE knowledge_atoms ADD COLUMN reviewer_email TEXT;

ALTER TABLE videos ADD COLUMN transcript_source TEXT DEFAULT 'auto';
ALTER TABLE videos ADD COLUMN needs_enrich INTEGER DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_atoms_status ON knowledge_atoms(status);
CREATE INDEX IF NOT EXISTS idx_videos_needs_enrich ON videos(needs_enrich);

CREATE TABLE IF NOT EXISTS satellite_targets (
    id TEXT PRIMARY KEY,
    site_name TEXT NOT NULL,
    domain TEXT UNIQUE NOT NULL,
    tone_profile TEXT DEFAULT 'giao-duc-am-ap',
    default_cta TEXT,
    webhook_url TEXT,
    active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_targets_active ON satellite_targets(active);
```

### 1.2. Các hạng mục code cần xây dựng

1. **Upload Transcript `.srt` / `.txt` thủ công vào R2:**
   * Route: `POST /api/v1/videos/:id/transcript` (Admin only).
   * Giới hạn dung lượng `<= 5 MB`, kiểm tra phần mở rộng `.srt`, `.vtt`, `.txt`.
   * Chuẩn hóa Unicode NFC, lưu vào R2 tại `transcripts/{video_id}.txt`, cập nhật `videos.r2_transcript_key` và `transcript_source = 'manual'`.
2. **Luồng duyệt trạng thái (`draft` → `approved` → `archived`):**
   * Route: `PATCH /api/v1/atoms/:id/status` (Admin only).
   * Cập nhật `/api/v1/knowledge/llms` và `/api/v1/knowledge/schema`: mặc định chỉ lấy các atom có `status = 'approved'` (nếu query `?includeDraft=1` thì chỉ trả khi có quyền Admin).
3. **Công cụ Gộp Thực thể trùng lặp (`Entity Merge`):**
   * Route: `POST /api/v1/entities/merge` (Admin only).
   * Body: `{ sourceEntityId: string, targetEntityId: string }`.
   * Dùng `db.batch()`: chuyển toàn bộ `content_entity_links` từ `sourceEntityId` sang `targetEntityId` (dùng `INSERT OR IGNORE` rồi `DELETE`), cập nhật `satellite_briefs`, cuối cùng xóa `sourceEntityId`.
4. **Cập nhật UI (`KnowledgeGraphView.tsx`):**
   * Thêm bộ lọc trạng thái (`Tất cả`, `Draft`, `Approved`, `Archived`), nút duyệt 1 chạm và hộp thoại nhỏ Gộp Thực thể.

### 1.3. Prompt dán vào AI Studio (Step 1)

> *"Thực hiện **STEP 1 (Phase 3)** trong `UPGRADE_ROADMAP_PHASE3_TO_7.md`. Tạo `migrations/0003_workflow_and_targets.sql` (mirror sang `schema.sql` và `src/core/d1-schema.ts`), thêm 3 route Admin (`POST /api/v1/videos/:id/transcript`, `PATCH /api/v1/atoms/:id/status`, `POST /api/v1/entities/merge`), cập nhật bộ lọc `status = 'approved'` cho endpoint công khai GEO, tăng KV cache version lên `v3:`, và cập nhật UI `KnowledgeGraphView`. Tuân thủ SQL thuần không `--` và không `WITH`. Chạy `npm run lint && npm test && npm run build` sau khi hoàn thành."*

---

## STEP 2 (PHASE 4): "KNOWLEDGE COMPILER" — HEATMAP CONTENT GAP & INTERNAL LINKS

### Mục tiêu

Biến dữ liệu D1 hiện có thành công cụ tự động chỉ ra **hôm nay nên làm bài gì** và **cần liên kết nội bộ tới đâu** (100% Zero-LLM).

### 2.1. Các hạng mục code cần xây dựng

1. **Ma trận Nhiệt Thực thể × Giai đoạn nhận thức (Content Gap Heatmap):**
   * Route: `GET /api/v1/knowledge/gap-matrix` (Admin/Read).
   * Dùng câu lệnh SQL `SELECT entity_id, awareness_stage, COUNT(*) ... GROUP BY` (không dùng CTE `WITH`).
   * Trả về mảng các thực thể kèm số lượng atom ở cả 4 giai đoạn (`unaware`, `problem_aware`, `solution_aware`, `product_aware`), đánh dấu ô `= 0` là khoảng trống nội dung cần bổ sung.
2. **Tự động gợi ý Internal Links trong Satellite Brief:**
   * Cập nhật `src/modules/export/satelliteBriefMdStrategy.ts`.
   * Truy vấn các `entities` và `satellite_briefs` chia sẻ chung `content_entity_links` để tự động chèn mục `## Liên kết nội bộ gợi ý` (3–5 mục) vào cuối file `.md` xuất ra.
3. **UI Bảng Heatmap:**
   * Tách component riêng `src/frontend/components/ContentGapMatrix.tsx` (lazy-loaded, `<= 400 dòng`) đặt trong tab `KnowledgeGraphView`.

### 2.2. Prompt dán vào AI Studio (Step 2)

> *"Thực hiện **STEP 2 (Phase 4)** trong `UPGRADE_ROADMAP_PHASE3_TO_7.md`. Tạo endpoint `GET /api/v1/knowledge/gap-matrix` dùng SQL thuần (không `WITH`), bổ sung mục gợi ý liên kết nội bộ tự động vào `src/modules/export/satelliteBriefMdStrategy.ts`, và tạo component `ContentGapMatrix.tsx` hiển thị trực quan khoảng trống nội dung. Chạy `npm run lint && npm test && npm run build`."*

---

## STEP 3 (PHASE 5): PHÂN PHỐI QUA CLOUDFLARE SERVICE BINDING RPC (PUSH)

### Mục tiêu

Xóa bỏ thao tác tải file thủ công, cho phép đẩy trực tiếp gói tri thức từ `ytgeo.duyvo.win` sang các website vệ tinh cùng tài khoản Cloudflare.

### 3.1. Các hạng mục code cần xây dựng

1. **CRUD Profile `satellite_targets`:**
   * Route: `GET/POST /api/v1/targets`, `DELETE /api/v1/targets/:id` (Admin only).
   * Lưu thông tin từng web vệ tinh (`domain`, `tone_profile`, `default_cta`, `webhook_url`).
2. **Expose `WorkerEntrypoint` RPC (`KnowledgeHubService`):**
   * Bổ sung class `KnowledgeHubService extends WorkerEntrypoint<Env>` trong `src/worker.ts` (hoặc module tách riêng re-export ra `src/worker.ts`).
   * Cung cấp các hàm RPC nội bộ: `getApprovedBriefs(targetSite, limit)`, `getEntityGraph(entitySlug)`, `getGeoLlmsSummary()`.
3. **Webhook Push có chữ ký HMAC-SHA256 (cho site ngoài Cloudflare):**
   * Route: `POST /api/v1/briefs/:id/push` (Admin only).
   * Ký payload JSON bằng `crypto.subtle` (Web Crypto chuẩn, không dùng Node `crypto`), gửi tới `webhook_url` của `target_site` đã chọn.

### 3.2. Prompt dán vào AI Studio (Step 3)

> *"Thực hiện **STEP 3 (Phase 5)** trong `UPGRADE_ROADMAP_PHASE3_TO_7.md`. Thêm CRUD cho bảng `satellite_targets`, expose `WorkerEntrypoint` RPC `KnowledgeHubService` để các Worker vệ tinh cùng tài khoản Cloudflare đọc nội bộ an toàn, và thêm endpoint `POST /api/v1/briefs/:id/push` có ký HMAC-SHA256 bằng Web Crypto (`crypto.subtle`). Chạy `npm run lint && npm test && npm run build`."*

---

## STEP 4 (PHASE 6): ĐA PHƯƠNG TIỆN TẤT ĐỊNH (PNG OPENGRAPH & VIDEO SCRIPT)

### Mục tiêu

Mỗi `knowledge_atom` sau khi duyệt có thể tái sử dụng ngay cho 3 kênh: **Bài viết SEO/GEO**, **Ảnh chia sẻ Social (Facebook/Zalo)** và **Kịch bản Video ngắn AI**.

### 4.1. Các hạng mục code cần xây dựng

1. **Hỗ trợ xuất PNG OpenGraph (`1200x630`) từ 4 mẫu SVG:**
   * Thêm route `GET /api/v1/og/:templateId.png` (hoặc lưu cache bản PNG vào R2 `og/{templateId}-{hash}.png`).
   * Trả về `Content-Type: image/png`, `Cache-Control: public, max-age=86400`, `ETag`.
2. **Export Strategy mới — `VideoScriptJsonStrategy` (`video_script_json`):**
   * Tạo `src/modules/export/videoScriptStrategy.ts` triển khai `KnowledgeExportStrategy` và đăng ký vào `KnowledgeExportRegistry`.
   * Xuất JSON phân cảnh chuẩn (Hook/BLUF 0–5s → Vấn đề 5–15s → Giải pháp/3 bước thực hành 15–45s → Trích dẫn E-E-A-T → Disclaimer YMYL 5s cuối) sẵn sàng nạp vào pipeline Remotion / FFmpeg.

### 4.2. Prompt dán vào AI Studio (Step 4)

> *"Thực hiện **STEP 4 (Phase 6)** trong `UPGRADE_ROADMAP_PHASE3_TO_7.md`. Tạo `src/modules/export/videoScriptStrategy.ts` đăng ký vào `KnowledgeExportRegistry` để xuất kịch bản video ngắn JSON (kèm disclaimer YMYL bắt buộc) và thêm route/cache ảnh OpenGraph cho 4 mẫu SVG tất định. Chạy `npm run lint && npm test && npm run build`."*

---

## STEP 5 (PHASE 7): VÒNG LẶP TỰ TỐI ƯU (SELF-HEALING CRON & ĐỘ PHỦ GEO)

### Mục tiêu

Đảm bảo hệ thống tự động vận hành bền bỉ khi cào hàng trăm video và đo lường được sức khỏe kho tri thức theo thời gian thực.

### 5.1. Các hạng mục code cần xây dựng

1. **Cơ chế Enrich bù thông minh trong Cron `0 2 * * *`:**
   * Trong hàm `scheduled()` của `src/worker.ts`: trước khi đồng bộ video mới, truy vấn các bản ghi `videos` có `needs_enrich = 1` (tối đa theo phần quota `AI_DAILY_LIMIT` còn lại), xử lý bù rồi mới tắt cờ `needs_enrich = 0`.
2. **Chỉ số Độ phủ GEO (GEO Coverage Score):**
   * Route: `GET /api/v1/knowledge/coverage` (Admin/Read, Zero-LLM).
   * Tính % video đã có đủ 4 lớp: (1) Transcript trên R2, (2) ít nhất 1 `knowledge_atom` trạng thái `approved`, (3) liên kết ít nhất 1 `entity`, (4) gán `svg_template`.
   * Hiển thị thẻ tiến độ tổng quan ngay trên đầu `KnowledgeGraphView`.

### 5.2. Prompt dán vào AI Studio (Step 5)

> *"Thực hiện **STEP 5 (Phase 7)** trong `UPGRADE_ROADMAP_PHASE3_TO_7.md`. Cập nhật `scheduled()` trong `src/worker.ts` để ưu tiên enrich bù các video có `needs_enrich = 1` trong giới hạn `AI_DAILY_LIMIT`, thêm endpoint `GET /api/v1/knowledge/coverage` và hiển thị thẻ chỉ số Độ phủ GEO trên Dashboard. Chạy đầy đủ `npm run lint && npm test && npm run build` và xuất báo cáo kiểm tra cuối cùng."*

---

## CHECKLIST NGHIỆM THU SAU MỖI STEP

* \[ \] `npm run lint` (`tsc --noEmit`) — 0 lỗi
* \[ \] `npm test` — pass 100% test cũ và test mới
* \[ \] `npm run build` — đóng gói sạch `./dist`
* \[ \] Kiểm tra SQL thuần: không có `--` và không có `WITH` trong `migrations/*.sql`, `schema.sql` và `src/core/d1-schema.ts`
* \[ \] Không có Node.js built-ins trong mã nguồn Worker runtime
* \[ \] Chạy `npx wrangler d1 migrations apply ytseogep-db --remote` trước khi `npm run deploy`