# Tài liệu dự án StuflowTube

StuflowTube là ứng dụng studio làm video cho kênh YouTube "Ẩm Thực Miền Sông Nước" (sông nước miền Tây), dùng Remotion.
Mỗi tập đi qua 4 bước: kịch bản → giọng đọc → render → upload YouTube.
Mỗi bước đều cần người duyệt trước khi sang bước sau.

## 1. Công nghệ đang dùng

| Thành phần | Vai trò |
| --- | --- |
| Remotion 4.0.550 | Dựng video bằng React (code ra video). |
| React 19 + TypeScript | Viết giao diện cảnh và kiểm tra kiểu dữ liệu. |
| Node.js (`server.mjs`) | Máy chủ studio: lưu kịch bản, render, upload. |
| `@remotion/player` | Khung xem trước video ngay trong studio. |
| esbuild | Đóng gói giao diện studio (`studio/` → `studio-dist/`). |
| VieNeu-TTS 3.8.7 | Tạo giọng đọc miền Tây, chạy offline trên máy. |
| googleapis | Upload video lên YouTube. |
| `.venv-tts/` | Môi trường Python riêng cho VieNeu (không đưa vào git). |

## 2. Cấu trúc thư mục

```
.
├── episodes/<mã-tập>/        Mỗi tập một thư mục
│   ├── props.json            Kịch bản và cấu hình video
│   ├── status.json           Trạng thái duyệt (server tự ghi)
│   └── output.mp4            Video sau khi render
├── public/
│   ├── images/               Ảnh nền các cảnh
│   ├── videos/               Video quay nền (nếu có)
│   └── audio/<mã-tập>/       Giọng đọc (.wav) và nhạc nền
├── src/
│   ├── Root.tsx              Khai báo 2 mẫu video (composition)
│   ├── Video.tsx             Ghép cảnh, chuyển cảnh, âm thanh
│   ├── types.ts              Kiểu dữ liệu cho tập và cảnh
│   ├── layout.ts             Tự co giãn theo khung ngang/dọc
│   ├── theme.ts              Màu sắc và font chữ
│   ├── scenes/               6 loại cảnh
│   ├── components/           Nền, phụ đề, logo kênh, thanh tiến độ
│   └── data/                 Dữ liệu mẫu cho Studio
├── scripts/
│   ├── tts-vieneu.py         Tạo giọng đọc cho một tập
│   ├── youtube-auth.mjs      Lấy refresh token YouTube
│   └── build-compositor.mjs  Build Rust compositor và chép vào node_modules
├── studio/                   Giao diện studio (React + @remotion/player)
│   ├── index.html
│   ├── main.tsx              Điểm vào, đặt nền media /media/
│   ├── Studio.tsx            Xem trước, timeline, sửa kịch bản, duyệt
│   └── styles.css
├── studio-dist/              Bản build của studio (npm run studio:build)
├── native/compositor/        Source Rust của Remotion compositor (từ remotion-main)
│   ├── rust/                 Mã nguồn Rust (main.rs, commands/, ...)
│   ├── ffmpeg/               Wrapper Rust + binding cho FFmpeg
│   ├── Cargo.toml            Cấu hình crate remotion-renderer
│   └── Cargo.lock            Khoá phiên bản thư viện
├── lib/
│   ├── render-queue.mjs      Hàng đợi render (dùng code của Remotion)
│   └── youtube.mjs           Hàm upload video lên YouTube
├── server.mjs                Máy chủ studio (cổng 3100)
└── remotion.config.ts        Cấu hình render (JPEG, ghi đè, ANGLE)
```

## 3. Các hoạt động trong dự án

### 3.1. Chuẩn bị nội dung cho một tập

1. Tạo thư mục `episodes/<mã-tập>/` (mã chỉ gồm chữ thường, số và dấu `-`).
2. Chép ảnh vào `public/images/`, video quay (nếu có) vào `public/videos/`.
3. Viết `episodes/<mã-tập>/props.json`, dạng `{ "episode": { ... } }`.
   Cấu trúc giống `src/data/episode.ts` và `src/types.ts`:
   - Thông tin chung: `channel`, `brandTag`, `fps` (30), `width`, `height`.
   - `publish` (không bắt buộc): `title`, `description`, `tags`, `privacyStatus`, `categoryId`.
     `privacyStatus` mặc định là `private`.
   - `music` (không bắt buộc): nhạc nền trong `public/audio/`.
   - `scenes`: danh sách cảnh.

### 3.2. Sáu loại cảnh

| Loại | Nội dung cần điền | Cách hiển thị |
| --- | --- | --- |
| `hook` | `episodeLabel`, `title`, `subtitle` | Mở đầu, tiêu đề lớn hiện từng từ, có logo kênh. |
| `title` | `episodeLabel`, `title`, `subtitle` | Tiêu đề tập ở giữa khung. |
| `story` | `kicker`, `captions[]` | Kể chuyện, phụ đề hiện từng dòng, từng từ. |
| `dish` | `kicker`, `title`, `captions[]` | Món ăn, chữ bên trái (ngang) hoặc nửa trên (dọc), phụ đề bên dưới. |
| `quote` | `text`, `author` | Trích dẫn ở giữa khung. |
| `outro` | `title`, `message`, `buttonLabel`, `handle` | Kết thúc, nút đăng ký kênh có nhịp đập nhẹ. |

Mỗi cảnh có thể có `image`, `video` (chạy im lặng) và `voiceover`.
Cảnh dùng `video` thì video đó chạy nền; không có video thì dùng ảnh.
Ảnh/video có hiệu ứng phóng chậm (Ken Burns) và lớp phủ tối để chữ dễ đọc.

### 3.3. Tạo giọng đọc miền Tây

Lệnh:

```bash
npm run tts -- <mã-tập>
npm run tts -- tap-01 --voice "Mỹ Duyên" --speed 0.95 --force
npm run tts -- --list-voices
```

Script `scripts/tts-vieneu.py` làm các việc sau:

1. Đọc `episodes/<mã-tập>/props.json`.
2. Lấy lời đọc từ từng cảnh:
   - `hook`, `title`: `title` + `subtitle`.
   - `story`, `dish`: các câu trong `captions` nối lại.
   - `quote`: `text`.
   - `outro`: `title` + `message`.
3. Đọc bằng VieNeu rồi lưu `public/audio/<mã-tập>/NN-<loại>.wav`.
   Giọng mặc định là **Thục Đoan**, tốc độ 0.95 (chậm, ấm).
   Giọng miền Nam khác: Mỹ Duyên, Kim Thanh, Thái Sơn, Minh Triết, Đức Trí, Thùy Dung, Adam.
4. Ghi `voiceover` vào cảnh.
5. Nếu giọng đọc dài hơn cảnh, nới `durationInSeconds` lên
   `ceil((độ dài giọng + 1 giây) * 2) / 2` (chừa 1 giây nghỉ, làm tròn 0.5 giây).

File đã có thì bỏ qua; thêm `--force` để tạo lại.
Lần đầu chạy sẽ tải mô hình VieNeu về máy.

### 3.4. Studio riêng: sửa kịch bản, xem trước, render, duyệt, upload

Chạy studio:

```bash
npm run studio:build   # chỉ cần khi sửa code trong studio/
npm run dashboard      # mở http://127.0.0.1:3100
```

Studio gồm 3 cột:

- **Cột trái**: danh sách tập (mỗi tập có 3 chấm: kịch bản, video, upload).
- **Cột giữa**:
  - Khung xem trước dùng `Player` của `@remotion/player`. Sửa kịch bản là thấy ngay.
  - Timeline kiểu Pippit, chạy theo con trỏ của `Player`.
  - 4 bước duyệt: kịch bản → giọng đọc → render → upload.
- **Cột phải**: bảng sửa chi tiết.
  - Tab **Cảnh**: sửa chữ, thời lượng, ảnh, video nền, giọng đọc của cảnh đang chọn.
  - Tab **Tập video**: sửa khung hình, nhạc nền, tiêu đề, mô tả, thẻ, chế độ riêng tư.

Nút trên thanh trên cùng:

- **Lưu thay đổi**: ghi `episodes/<mã-tập>/props.json`.
  Khi lưu, kịch bản về `pending` và video về `pending` (phải duyệt và render lại).
- **Hoàn tác**: bỏ thay đổi chưa lưu.

Nút **Tạo giọng đọc** trong studio chọn được giọng miền Tây và chạy
`scripts/tts-vieneu.py` ở nền. Xong thì tập tự về trạng thái chờ duyệt lại.

Mỗi tập có 3 trạng thái trong `episodes/<mã-tập>/status.json`:

- `script`: `pending` → `approved` / `rejected`.
- `video`: `pending` → `rendering` → `ready` → `approved` / `rejected`.
- `upload`: `idle` → `uploading` → `done` / `error`.

Quy tắc chuyển bước:

1. **Duyệt kịch bản**: bắt buộc trước khi render.
   Nếu từ chối kịch bản, video chưa duyệt bị đưa về `pending` và upload về `idle`.
2. **Render**: chỉ khi `script = approved` và không đang render.
   Server chạy lệnh Remotion ở nền, ghi log vào `renderLog`, xong thì `video = ready`.
3. **Duyệt video**: xem video và timeline ngay trong studio.
   Duyệt xong `video = approved`; từ chối thì `video = rejected`.
4. **Upload YouTube**: chỉ khi `script = approved`, `video = approved`,
   có file `output.mp4`, và chưa upload.
   Video được đăng với `privacyStatus` trong `publish` (mặc định `private`).

Studio tự làm mới trạng thái mỗi 2 giây. Ô đang sửa dở không bị ghi đè.

### 3.5. Cấu hình YouTube (một lần)

1. Chép `.env.example` thành `.env`.
2. Điền `YOUTUBE_CLIENT_ID` và `YOUTUBE_CLIENT_SECRET`
   (Google Cloud Console, bật YouTube Data API v3, OAuth Client loại Web,
   redirect URI `http://127.0.0.1:53682/callback`).
3. Chạy `npm run youtube:auth`, mở link, cấp quyền.
   Script tự ghi `YOUTUBE_REFRESH_TOKEN` vào `.env`.

### 3.6. Xem trước và bản nháp

```bash
npm run studio      # Remotion Studio gốc tại http://127.0.0.1:3000, xem/sửa cảnh
npm run studio:build # build lại giao diện studio riêng
npm run typecheck   # Kiểm tra kiểu TypeScript
```

Studio dùng dữ liệu mẫu trong `src/data/episode.ts` (ngang) và `src/data/short.ts` (dọc).

## 4. Phương thức render video

### 4.1. Hai mẫu video (composition)

Khai báo trong `src/Root.tsx`:

| Tên | Khung | Dùng cho |
| --- | --- | --- |
| `AmThucSongNuoc` | 1920 × 1080 (16:9) | YouTube thường. |
| `AmThucShort` | 1080 × 1920 (9:16) | YouTube Shorts, TikTok, Reels. |

Cả hai dùng chung component `EpisodeVideo`.
Khi render, `calculateMetadata` tính lại thời lượng, fps, kích thước
theo props truyền vào (`--props=episodes/<mã-tập>/props.json`).

Chọn mẫu: `episode.width < episode.height` thì dùng `AmThucShort`, còn lại dùng `AmThucSongNuoc`.

### 4.2. Cách tính thời lượng

Trong `src/Video.tsx`:

- Thời gian chuyển cảnh: `TRANSITION_FRAMES = 15` frame (0,5 giây ở 30 fps).
- Mỗi cảnh: `frames = max(16, round(durationInSeconds * fps))`.
- Tổng thời lượng = tổng số frame các cảnh − (số cảnh − 1) × 15.
  Vì hai cảnh gần nhau chồng lên nhau 15 frame khi chuyển cảnh.
- Studio dùng cùng công thức để vẽ timeline.

Ví dụ tập `tap-01` (7 cảnh, 30 fps): dài 61 giây (1830 frame).

### 4.3. Cấu trúc một video khi render

Thứ tự lớp trong `EpisodeVideo`:

1. Nền tối `#14110D`.
2. Nhạc nền (nếu có `episode.music`): lặp suốt video, âm lượng 0,22.
3. Chuỗi cảnh `TransitionSeries`:
   - Mỗi cảnh nằm trong `SceneShell`: mờ dần vào 0,4 giây, mờ dần ra 0,35 giây,
     kèm phóng nhẹ từ 1,035 về 1.
   - Bên trong là cảnh tương ứng (`HookScene`, `TitleScene`, ...).
   - Gắn giọng đọc của cảnh (nếu có `scene.voiceover`) bằng `<Audio>`.
4. Thanh tiến độ mảnh ở mép dưới (`ProgressBar`).

Chuyển cảnh:

- `dish` và `story`: trượt vào từ bên phải (`slide`).
- Các cảnh còn lại: mờ dần (`fade`).
- Thời gian chuyển cảnh tuyến tính 15 frame.

Thành phần chung:

- `Background`: ảnh hoặc video nền, phóng chậm (Ken Burns), có thể chuyển ngang nhẹ,
  thêm lớp phủ tối và viền tối bốn góc.
- `Captions`: phụ đề từng dòng; mỗi dòng chia đều thời gian còn lại của cảnh,
  các từ hiện lần lượt bằng hiệu ứng lò xo.
- `BrandBug`: logo và tên kênh ở góc trên bên trái (cảnh hook, story, dish).
- `useLayout`: tính tỉ lệ theo chiều rộng; khung dọc dùng chữ lớn hơn 1,5 lần.
- Font: Playfair Display (tiêu đề) và Be Vietnam Pro (nội dung), tải qua Google Fonts.

Lưu ý: chữ của `hook`, `title`, `quote`, `outro` hiện theo frame cố định
(ví dụ 10–75 frame), nên cảnh quá ngắn có thể chưa hiện hết chữ.

### 4.4. Cách render

Remotion đóng gói code React, mở Chromium không giao diện, chụp từng frame
dưới dạng JPEG, rồi dùng ffmpeg đi kèm để ghép thành MP4 (H.264 + AAC).
File cũ bị ghi đè. Trình kết xuất đồ họa là ANGLE.

**Sửa engine Rust (compositor)**

Source Rust nằm ở `native/compositor/` (chép từ `remotion-main/packages/compositor`).
Sau khi sửa `native/compositor/rust/`, chạy:

```bash
npm run compositor:build
```

Lệnh này tải FFmpeg (nếu chưa có), chạy `cargo build --release`, rồi chép
binary mới vào `node_modules/@remotion/compositor-darwin-arm64/remotion`.
Sau đó khởi động lại server (`npm run dashboard`).
Thư mục `target/` và `ffmpeg/sys/zips/` được bỏ qua khi commit.

Ba cách render:

**a) Studio (có duyệt)**

```bash
npm run dashboard
# bấm "Duyệt kịch bản" → "Tạo giọng đọc" (nếu cần) → "Render video"
# → xem video → "Duyệt video" → "Upload YouTube"
```

Khi bấm **Render video**, studio gọi `POST /api/episodes/<id>/render`.
Server dùng lại code của Remotion trong `packages/template-render-server`:

- `lib/render-queue.mjs` là bản chuyển từ `server/render-queue.ts`.
- `@remotion/bundler` (`bundle`) đóng gói `src/index.ts` và `public/` mới nhất.
- `@remotion/renderer` (`selectComposition`, `renderMedia`) render ra
  `episodes/<mã-tập>/output.mp4`.
- Mỗi lúc chỉ render một job; các job xếp hàng lần lượt.
- Studio thấy tiến độ theo %, và bấm **Huỷ render** để dừng
  (`POST /api/episodes/<id>/render/cancel`).

Tham số dùng khi render: `codec: 'h264'`, `imageFormat: 'jpeg'`, GL `angle`.

**b) Dòng lệnh với một tập cụ thể**

```bash
npx remotion render AmThucSongNuoc episodes/tap-01/output.mp4 \
  --props=episodes/tap-01/props.json
```

**c) Dòng lệnh với dữ liệu mẫu**

```bash
npm run render        # AmThucSongNuoc → out/video.mp4
npm run render:short  # AmThucShort → out/short.mp4
npm run still         # ảnh tĩnh khung hình 150 → out/thumbnail.png
```

Kiểm tra video sau khi render (máy không cần ffmpeg hệ thống):

```bash
DYLD_LIBRARY_PATH="$PWD/node_modules/@remotion/compositor-darwin-arm64" \
  node_modules/@remotion/compositor-darwin-arm64/ffprobe episodes/tap-01/output.mp4
```

## 5. Timeline kiểu Pippit trong studio

Timeline nằm dưới khung xem trước, gồm:

- Thước thời gian (mốc mỗi 5 giây), mỗi giây rộng 20 pixel.
- Track **Cảnh**: ảnh thu nhỏ, nhãn loại cảnh, tiêu đề, thời lượng; các cảnh xếp
  đúng vị trí, có chồng lấn 0,5 giây khi chuyển cảnh.
- Track **Giọng đọc**: vạch dạng sóng cho cảnh có `voiceover`.
- Track **Nhạc nền**: hiện tên file nhạc hoặc "Chưa có nhạc nền".
- Con trỏ phát (playhead) chạy theo `Player`. Bấm vào timeline để tua video.
- Bấm một khối cảnh để chọn cảnh đó và xem trong cột phải.
- Kéo mép phải khối cảnh đang chọn để đổi thời lượng (bước 0,5 giây).

Sửa kịch bản xong thì timeline và khung xem trước đổi theo ngay.
Timeline cuộn ngang khi tập dài hơn khung.

Server phục vụ file trong `public/` qua `/media/...` (hỗ trợ tua bằng Range),
video đã render qua `/episodes/<mã-tập>/video.mp4`.

### API của studio

| Phương thức | Đường dẫn | Việc làm |
| --- | --- | --- |
| GET | `/api/episodes` | Danh sách tập và trạng thái. |
| GET | `/api/episodes/:id` | Chi tiết tập, gồm cả `episode` để studio sửa. |
| PUT | `/api/episodes/:id` | Lưu kịch bản vào `props.json`, đưa các bước về chờ duyệt. |
| POST | `/api/episodes/:id/script` | Duyệt hoặc trả lại kịch bản. |
| POST | `/api/episodes/:id/tts` | Tạo giọng đọc ở nền (chọn giọng, tốc độ). |
| POST | `/api/episodes/:id/render` | Xếp hàng render video. |
| POST | `/api/episodes/:id/render/cancel` | Huỷ render đang chạy. |
| POST | `/api/episodes/:id/video` | Duyệt hoặc trả lại video. |
| POST | `/api/episodes/:id/upload` | Upload YouTube. |
| GET | `/api/media` | Danh sách ảnh, video, audio trong `public/`. |

## 6. Lệnh nhanh

```bash
npm run dashboard     # Studio riêng (cổng 3100)
npm run studio:build  # Build giao diện studio (esbuild)
npm run studio        # Remotion Studio gốc (cổng 3000)
npm run tts -- tap-01 # Tạo giọng đọc cho tap-01
npm run render        # Render bản ngang mẫu
npm run render:short  # Render bản dọc mẫu
npm run still         # Xuất ảnh tĩnh
npm run youtube:auth  # Lấy refresh token YouTube
npm run typecheck     # Kiểm tra TypeScript
```

Cổng studio đổi được bằng biến môi trường `DASHBOARD_PORT`.
