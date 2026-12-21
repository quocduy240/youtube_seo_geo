# Kế hoạch nâng cấp `ytseogep`: từ "kho video" thành "kho bằng chứng"

> Dành cho Google AI Studio. Repo: `quocduy240/youtube_seo_geo`, commit `2875746` (21/12/2026).
> Làm **lần lượt từng giai đoạn**. Không sang giai đoạn sau khi tiêu chí nghiệm thu chưa đạt.

---

## 0. Cách dùng với AI Studio

Mở đầu mỗi phiên, dán mục 1 (quy tắc), rồi dán đúng **một** giai đoạn kèm câu lệnh ở cuối giai đoạn đó.

Dùng `readme_ytgeo.md` **trong repo** (251 dòng). Bản 236 dòng đã cũ: thiếu migration `0003` và các route compiler (duyệt atom, gap matrix, coverage, webhook, OG).

## 1. Quy tắc bắt buộc

```text
- Đọc readme_ytgeo.md và các file liên quan trước khi sửa. Trình bày các bước suy nghĩ/kế hoạch trước khi viết code.
- Đầu mỗi khối code ghi đường dẫn file bằng comment.
- TypeScript strict, chỉ dùng async/await (không .then/.catch trong code mới).
- Code mới theo Clean Architecture 4 lớp: src/domain, src/use-cases, src/interfaces, src/infrastructure.
  Lớp trong không import lớp ngoài. Dùng Dependency Injection qua constructor.
  Code cũ trong src/modules giữ nguyên chỗ, chỉ chuyển khi buộc phải sửa lớn.
- Lỗi nghiệp vụ là domain exception riêng. Không trả lỗi D1/SQL ra HTTP response.
- Mỗi use-case và domain service có unit test Jest, mock infrastructure.
  Bộ test node:test hiện có (33 test) giữ nguyên; npm test chạy cả hai.
- SQL: không có "--", không CTE "WITH", luôn dùng prepare().bind().
- File được Worker import: không dùng module Node.js.
- Không ghi đè ID binding trong wrangler.jsonc, không tạo wrangler.toml.
- Giới hạn dòng: .tsx <= 600, route <= 500, domain/repo/util <= 400.
- Đổi schema: thêm migration mới, đồng bộ schema.sql, src/core/d1-schema.ts và preview store.
- Đổi cấu trúc cache: tăng CACHE_VERSION.
```

---

## 2. Hiện trạng đã kiểm chứng

### 2.1 Nền tảng

| Hạng mục | Kết quả |
|---|---|
| Cài bằng `bun install --frozen-lockfile` | `lint` đạt, 33/33 test đạt, `build` đạt |
| Cài bằng `npm` | Lỗi `ERESOLVE` (vite cần `esbuild ^0.27/0.28`, repo khai `^0.25`) |
| CI `.github/workflows/deploy.yml` | Dùng `npm ci` nhưng repo không có `package-lock.json`, nên bước cài sẽ lỗi |
| Trang thật `/api/v1/bootstrap` (21/12, có thể là bản cache) | 0 video, 0 kênh, 2 job đơn đều lỗi `Illegal invocation` |

### 2.2 Lỗi theo mức độ

| # | Mức | Lỗi | Vị trí | Cách kiểm chứng |
|---|---|---|---|---|
| B1 | Chặn | Gọi `this.fetchImpl(...)` với `fetch` gốc: Workers ném `Illegal invocation`, **không thu thập được video** | `modules/ingest/infrastructure/youtube.fetcher.ts:56` | Tái hiện trên `wrangler dev` |
| B2 | Chặn | Đồng bộ lại (cron hằng ngày) ghi đè tóm tắt, FAQ, category đã biên tập bằng bản thô | `ingest-video.usecase.ts` + `d1-video.repo.ts` `upsert` | Chạy trên SQLite thật |
| B3 | Cao | `/api/v1/atoms` công khai trả cả atom `draft` | `knowledge-graph.routes.ts` | Chạy |
| B4 | Cao | Atom đã `approved` bị thay nội dung mà vẫn `approved` | `knowledgeRepository.ts` `upsertKnowledgeAtom` | Chạy |
| B5 | Cao | Trích xuất AI đọc `interaction.outputs`, SDK 2.32.0 chỉ có `output_text`/`steps`: **luôn rơi về fallback nhưng vẫn trừ quota** | `geminiAtomExtractor.ts` | Giả lập phản hồi đúng kiểu SDK |
| B6 | Cao | Sitemap và JSON-LD dùng `/videos/:slug`, route thật là `/video/:slug`: URL trả 404 ở Worker | `geo-generator.usecase.ts:96`, `seo-geo.schema.ts:143` | Chạy |
| B7 | Cao | Export vệ tinh lấy cả atom chưa duyệt | `knowledge-graph.routes.ts` (`listAtoms({limit:200})`) | Đọc code |
| B8 | Cao | Lọc YMYL để lọt: "hết bệnh tiểu đường", "ngưng uống thuốc", "chữa được ung thư", "đẩy lùi khối u" | `ymylGuard.ts` | Chạy 4 câu |
| B9 | TB | Gõ `duong` không tìm ra `đường` (FTS5 không gộp `đ` với `d`) | `videos_fts` | SQLite |
| B10 | TB | Hai video trùng tiêu đề gây lỗi `UNIQUE videos.slug` | `d1-video.repo.ts` | Chạy |
| B11 | TB | `llms.txt` trỏ tới JSON API thay vì trang HTML | `geo-generator.usecase.ts` | Chạy |

### 2.3 Vì sao dữ liệu chưa hiệu quả

1. **Mất mốc thời gian.** `parseTimedTextXml` bỏ thuộc tính `start`, chỉ giữ chữ. `startSec/endSec` do AI đoán hoặc mặc định 0–120.
2. **Cắt transcript.** Trích atom chỉ đọc 6.000 ký tự đầu, SEO đọc 14.000.
3. **Fallback sinh rác.** Entity là tiêu đề video; atom là vài câu đầu, kể cả lời chào và "nhớ bấm đăng ký".
4. **Trích dẫn không được đối chiếu.** `evidenceQuote` không được so với transcript.
5. **Nguồn transcript mong manh.** Hệ thống cào trang xem video. YouTube API Developer Policies (III.E.6) cấm cào dữ liệu, và endpoint phụ đề không chính thức hay trả rỗng.
6. **Không có vòng phản hồi.** Không biết người dùng tìm gì, trang nào được đọc, nội dung nào còn thiếu.
7. **Hàng đợi chưa nối.** Có `consumeIngestQueue` nhưng `wrangler.jsonc` không khai báo Queue và không nơi nào gửi message.
8. `/api/v1/og/*.png` chỉ vẽ các khối màu, không có chữ.

---

## 3. Tư duy đột phá: 5 nguyên tắc

1. **Đơn vị dữ liệu gốc là đoạn lời nói có mốc giây**, không phải video.
2. **Không có bằng chứng thì không có tri thức.** Mỗi khẳng định phải trỏ tới đoạn gốc và được máy đối chiếu trước khi người duyệt.
3. **Thà thiếu còn hơn rác.** Không có transcript thì ghi trạng thái "chờ", không tự sinh nội dung.
4. **Tách 3 lớp:** thô (bất biến) → máy sinh (tái tạo được) → biên tập (không ai ghi đè).
5. **Nhu cầu dẫn dắt sản xuất.** Xử lý trước thứ người ta đang tìm mà kho chưa trả lời.

```text
YouTube ─► Metadata (Data API)
              │
Transcript (SRT/VTT tải lên | Gemini đọc URL) ─► transcript_segments (bất biến)
              │
        AI trích claim + segment_id + quote
              │
        Cổng bằng chứng (đối chiếu quote, xếp mức rủi ro)
              │
        Người duyệt ─► approved ─► trang SSR / export / RPC
              ▲                              │
              └── hàng đợi ưu tiên ◄── tín hiệu nhu cầu (tìm kiếm, GSC)
```

---

## GĐ 0: Sửa lỗi chặn và rò rỉ (làm ngay)

**B1**, sửa một dòng:

```ts
// src/modules/ingest/infrastructure/youtube.fetcher.ts
this.fetchImpl = options?.fetchImpl ?? ((input, init) => fetch(input, init));
```

Việc còn lại:

- **B2:** đồng bộ lại chỉ cập nhật trường thô (`title, published_at, duration_iso, thumbnail_url, r2_raw_key`). Cron bỏ qua video đã có; thêm `refreshMetadata()` riêng.
- **B3, B7:** API công khai và export mặc định `status='approved'`. Xem draft cần xác thực admin và trả `Cache-Control: no-store`. Rà cả `/api/v1/briefs` và RPC `getApprovedBriefs` (đang cho qua mọi brief `ready`).
- **B4:** nội dung atom đổi thì đặt lại `status='draft'`, xóa `reviewed_at`, `reviewer_email`.
- **B5:** đọc `interaction.output_text` như `gemini-seo.client.ts`. Lỗi parse phải ném `ExtractionFailedError`, không âm thầm dùng fallback. Test với phản hồi đúng hình dạng SDK.
- **B6, B11:** một hàm `buildVideoPageUrl(siteUrl, slug)` dùng chung cho sitemap, JSON-LD, SSR, llms.txt. Dựng lại `schema_json_ld` đã lưu.
- **B10:** slug trùng thì thêm hậu tố `-{videoId}`; slug đã công bố không đổi.
- **Fallback:** xóa việc sinh entity/atom khi không có AI.
- **CI:** chọn một trình quản lý gói. Đề xuất dùng bun: `oven-sh/setup-bun` + `bun install --frozen-lockfile`; nâng `esbuild` lên `^0.27`.

**Nghiệm thu**

- [ ] `wrangler dev`: thu thập 1 video không còn `Illegal invocation`.
- [ ] Thu thập lại video đã biên tập: tóm tắt, FAQ, category giữ nguyên.
- [ ] Gọi ẩn danh mọi API công khai: không có `"status":"draft"`.
- [ ] Mọi `<loc>` trong sitemap trả 200.
- [ ] CI xanh, trang thật có ít nhất 1 video.

**Lệnh cho AI Studio:** *"Thực hiện GĐ 0. Với mỗi lỗi B1–B7, B10, B11: viết test tái hiện (phải đỏ), sửa, chạy lại (phải xanh). Không thêm tính năng."*

---

## GĐ 1: Sổ cái transcript (nền tảng của mọi thứ)

### Nguồn transcript, theo thứ tự ưu tiên

| Ưu tiên | Nguồn | Ghi chú |
|---|---|---|
| 1 | Admin tải SRT/VTT | Chính xác nhất; phải **giữ mốc thời gian** |
| 2 | Phụ đề qua Captions API (OAuth) | Chỉ cho kênh bạn sở hữu. Làm sau nếu đúng là kênh của bạn |
| 3 | Gemini nhận URL YouTube | Chỉ video công khai; tính năng đang preview, gói miễn phí tối đa 8 giờ video/ngày |
| — | Cào trang xem | **Gỡ bỏ** |

Với nguồn 3, chia video thành cửa sổ 10 phút, chồng 15 giây:

```ts
// src/infrastructure/transcript/GeminiYouTubeTranscriber.ts
const input = [
  {
    type: 'video' as const,
    uri: youtubeUrl,
    processing: { type: 'static' as const, start_offset: '0s', end_offset: '600s' },
  },
  { type: 'text' as const, text: TRANSCRIBE_PROMPT },
];
```

Kiểm tra trước: model trong `GEMINI_MODEL` có nhận video không (repo đang đặt `gemini-helium`). Mốc giây do model trả về phải được thử trên 5 video thật trước khi tin; lưu `source='gemini'` để phân biệt.

### Migration `migrations/0004_transcript_ledger.sql`

```sql
CREATE TABLE IF NOT EXISTS transcript_versions (
    id TEXT PRIMARY KEY,
    video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    source TEXT NOT NULL CHECK (source IN ('manual', 'owner_caption', 'gemini')),
    content_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(video_id, content_hash)
);

CREATE TABLE IF NOT EXISTS transcript_segments (
    id TEXT PRIMARY KEY,
    version_id TEXT NOT NULL REFERENCES transcript_versions(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    text TEXT NOT NULL,
    search_text TEXT NOT NULL,
    UNIQUE(version_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_segments_video ON transcript_segments(video_id, start_ms);

CREATE VIRTUAL TABLE IF NOT EXISTS segments_fts USING fts5(
    search_text,
    content='transcript_segments',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);
```

Thêm 3 trigger đồng bộ FTS theo mẫu `trg_videos_fts_*`. `search_text` đã bỏ dấu và đổi `đ → d`; chuỗi tìm kiếm chuẩn hóa cùng cách (sửa B9, áp dụng cả cho `videos_fts`).

### Pipeline bất đồng bộ

Dùng Cloudflare Queues (khai báo producer, consumer, dead-letter trong `wrangler.jsonc`). Mỗi message là một bước: `metadata → transcript(window n) → extract(window n) → verify`. Khóa idempotent: `videoId + step + window + contentHash`. HTTP `POST /api/ingest` chỉ tạo job rồi trả `202`.

**Nghiệm thu**

- [ ] Video 60 phút có transcript phủ từ đầu đến cuối, không cắt ở 6.000 ký tự.
- [ ] Chạy lại cùng message không tạo dòng trùng.
- [ ] Tìm `duong huyet` ra đoạn chứa `đường huyết`, kèm link `&t=<giây>s`.

**Lệnh cho AI Studio:** *"Thực hiện GĐ 1. Bắt đầu từ domain (TranscriptSegment, parser SRT/VTT giữ mốc ms) và test Jest, sau đó use-case, cuối cùng mới đến adapter D1/Gemini/Queue."*

---

## GĐ 2: Cổng bằng chứng

AI bắt buộc trả về cho mỗi claim: `segmentIds[]`, `quote` (chép nguyên văn), `claimType`. Máy kiểm tra, không tin lời AI:

```ts
// src/domain/services/EvidenceVerifier.ts
export interface Segment {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
}

export interface Evidence {
  startMs: number;
  endMs: number;
}

const normalize = (value: string): string =>
  value
    .normalize('NFC')
    .toLocaleLowerCase('vi')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export class EvidenceVerifier {
  verify(quote: string, cited: readonly Segment[]): Evidence | null {
    const needle = normalize(quote);
    if (needle.split(' ').length < 6) return null;
    const ordered = [...cited].sort((a, b) => a.startMs - b.startMs);
    const haystack = normalize(ordered.map((s) => s.text).join(' '));
    if (!` ${haystack} `.includes(` ${needle} `)) return null;
    return { startMs: ordered[0].startMs, endMs: ordered[ordered.length - 1].endMs };
  }
}
```

- Không khớp thì loại, ghi vào `rejected_claims` để đo tỷ lệ bịa.
- `startSec/endSec` lấy từ kết quả đối chiếu, không lấy từ AI.
- Khớp quote chỉ chứng minh **diễn giả có nói câu đó**, không chứng minh nó đúng về y khoa, cũng không bảo đảm câu tóm tắt diễn đạt đúng ý. Người duyệt phải xem cả hai.
- Quote cắt giữa câu vẫn có thể đảo nghĩa: "nên ngưng thuốc" là chuỗi con của "không nên ngưng thuốc". Màn duyệt phải hiện cả câu trước và sau; quote bắt đầu ngay sau "không/chưa/đừng/chẳng" thì gắn cờ `high`.
- Quote từ transcript `gemini` phải được người duyệt nghe lại tại mốc giây, vì quote và transcript cùng do AI tạo.

**Xếp mức rủi ro YMYL** (thay cho việc chỉ thay từ bằng regex):

| Mức | Ví dụ | Xử lý |
|---|---|---|
| `blocked` | Bỏ/ngưng thuốc, khỏi ung thư hoặc bệnh mạn tính | Không xuất bản. Không tự viết lại thành câu "an toàn" |
| `high` | Liên quan bệnh, liều lượng, trẻ em, thai kỳ | Cần người duyệt, ghi chú, nguồn đối chứng |
| `normal` | Cách nấu, thói quen | Duyệt thường |

Regex cũ giữ làm lưới đầu; thêm bộ test câu vi phạm tiếng Việt (ít nhất 50 câu) và một lượt phân loại bằng AI. Khi nghi ngờ thì xếp mức cao hơn.

`migrations/0005_evidence.sql`: thêm vào `knowledge_atoms` các cột `risk_level`, `content_hash`, `transcript_version_id`; tạo `atom_evidence(atom_id, segment_id, quote)` và `rejected_claims`.

**Màn duyệt:** video nhúng nhảy đúng giây, quote bôi đậm trong transcript, nút Duyệt / Sửa / Loại. Sửa nội dung thì tính lại hash và quay về `draft`.

**Nghiệm thu**

- [ ] 100% atom `approved` có ít nhất một bằng chứng đã đối chiếu.
- [ ] Quote bịa hoặc đổi một từ phủ định ("không") bị loại.
- [ ] Không câu nào trong bộ test `blocked` lên được trang công khai.

**Lệnh cho AI Studio:** *"Thực hiện GĐ 2. Viết test cho EvidenceVerifier và RiskClassifier trước. Repository chỉ nhận atom đã qua verifier."*

---

## GĐ 3: Tìm kiếm và đồ thị thực thể

- **Từ điển bí danh tiếng Việt** (`entity_aliases`): "gạo lứt / gạo lức / brown rice" về một thực thể. AI chỉ **đề xuất** gộp, người bấm xác nhận (đã có `/api/v1/entities/merge`).
- **Quan hệ đúng nghĩa:** hiện mọi liên kết AI trích đều là `explains`. Để AI trả `relationType` và kiểm theo enum.
- **Tìm theo ngữ nghĩa** (chỉ làm sau khi có bộ đánh giá): embedding `@cf/baai/bge-m3` + Vectorize trên atom đã duyệt, trộn với FTS5 bằng Reciprocal Rank Fusion trong TypeScript.

**Nghiệm thu:** bộ 50 câu hỏi thật có đáp án mong đợi. Bật tìm ngữ nghĩa chỉ khi recall@5 cao hơn FTS5 đơn thuần.

**Lệnh cho AI Studio:** *"Thực hiện GĐ 3. Tạo script đánh giá recall@5 trước, báo số của FTS5, rồi mới thêm Vectorize."*

---

## GĐ 4: Xuất bản để được trích dẫn

- Trang SSR cho **câu hỏi/thực thể**, không chỉ cho video: trả lời ngắn ở đầu, trích lời diễn giả, link đúng giây, người duyệt, ngày duyệt, nguồn đối chứng.
- Chỉ tạo trang khi có đủ nội dung riêng (ví dụ ít nhất 2 atom đã duyệt). Không sinh trang hàng loạt.
- Ưu tiên: URL đúng, canonical, sitemap, HTML đọc được không cần JavaScript, liên kết nội bộ.
- Hướng dẫn của Google (2026) nói AI Search không cần `llms.txt` hay schema riêng cho AI. Giữ `llms.txt` cho công cụ khác nhưng ngừng đầu tư thêm.
- Google đã bỏ FAQ rich results từ 07/05/2026. Không coi `FAQPage` là đòn bẩy hiển thị.
- OG image: dùng thumbnail video, hoặc dựng ảnh có chữ tiếng Việt thật.
- Export vệ tinh: mỗi site nhận góc viết và canonical riêng, không đăng cùng một bài lên nhiều tên miền.

**Lệnh cho AI Studio:** *"Thực hiện GĐ 4. Chỉ đọc atom approved. Thêm test: atom draft không xuất hiện trong bất kỳ HTML, sitemap, export hay RPC nào."*

---

## GĐ 5: Vòng lặp nhu cầu và đo lường

`migrations/0006_demand.sql`: `search_events(query_norm, day, hits, zero_results)` (gộp theo ngày, không lưu IP; bỏ truy vấn chứa số điện thoại hay email) và `gsc_queries(query, page, day, clicks, impressions, position)`.

- Nhập dữ liệu Search Console: bắt đầu bằng tải CSV, sau đó mới gọi API.
- **Điểm ưu tiên** cho hàng đợi: `nhu cầu × khoảng trống × độ sẵn bằng chứng ÷ chi phí xử lý`.
- Dashboard "Sức khỏe dữ liệu":

| Chỉ số | Mục tiêu đề xuất |
|---|---|
| Video có transcript phủ ≥ 95% thời lượng | ≥ 90% |
| Claim bị cổng bằng chứng loại | theo dõi theo model và prompt |
| Atom approved có bằng chứng | 100% |
| Thời gian duyệt trung vị mỗi atom | < 60 giây |
| Tìm kiếm không có kết quả | giảm dần theo tuần |
| Metadata YouTube quá 30 ngày chưa làm mới | 0 |

Chỉ số cuối theo Developer Policies III.E.4: dữ liệu API không cần ủy quyền chỉ giữ tối đa 30 ngày rồi phải xóa hoặc làm mới.

**Lệnh cho AI Studio:** *"Thực hiện GĐ 5. Công thức ưu tiên nằm trong domain, có test Jest; trọng số đọc từ cấu hình."*

---

## 4. Tạm không làm

Thêm định dạng export, thêm mẫu SVG, thêm site vệ tinh, chỉnh `llms.txt`. Chúng nhân bản dữ liệu; hiện chưa có dữ liệu đáng nhân bản.

## 5. Việc chủ dự án cần quyết

1. **Các kênh thu thập có phải của bạn, hoặc bạn được phép dùng lại nội dung không?** Kế hoạch chưa giả định là có. Nếu không, chỉ nên đăng tóm tắt ngắn, trích ngắn và link về video gốc.
2. **Ai duyệt nội dung sức khỏe?** Nên có người có chuyên môn y/dinh dưỡng cho mức `high`.
3. **Thử nghiệm trước:** chọn 20 video, chạy GĐ 0–2, đo tỷ lệ claim bị loại và thời gian duyệt rồi mới mở rộng.
