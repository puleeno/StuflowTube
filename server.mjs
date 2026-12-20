/**
 * Dashboard duyệt kịch bản -> render -> duyệt video -> upload YouTube.
 * Chạy: npm run dashboard  (mở http://127.0.0.1:3100)
 *
 * Mỗi tập nằm trong episodes/<id>/ gồm:
 *   props.json  - { episode: {...} }  (kịch bản, cùng định dạng src/data/episode.ts)
 *   status.json - trạng thái các bước duyệt (server tự ghi)
 *   output.mp4  - video đã render
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {uploadVideo, hasYoutubeCredentials} from './lib/youtube.mjs';
import {makeRenderQueue} from './lib/render-queue.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const EPISODES_DIR = path.join(ROOT, 'episodes');
const PUBLIC_DIR = path.join(ROOT, 'public');
const STUDIO_HTML = path.join(ROOT, 'studio', 'index.html');
const STUDIO_DIST = path.join(ROOT, 'studio-dist');
const PORT = Number(process.env.DASHBOARD_PORT || 3100);

const RENDERABLE = new Set(['AmThucSongNuoc', 'AmThucShort']);

const defaultStatus = () => ({
  script: 'pending', // pending | approved | rejected
  video: 'pending', // pending | rendering | ready | approved | rejected
  upload: 'idle', // idle | uploading | done | error
  tts: 'idle', // idle | running | done | error
  renderLog: '',
  ttsLog: '',
  renderProgress: null, // 0..100 khi đang render
  renderStage: null, // queued | bundle ... | render
  videoId: null,
  videoUrl: null,
  error: null,
  updatedAt: new Date().toISOString(),
});

const validId = (id) => /^[a-z0-9-]+$/.test(id);

const episodeDir = (id) => path.join(EPISODES_DIR, id);

const readStatus = async (id) => {
  try {
    const raw = await fsp.readFile(path.join(episodeDir(id), 'status.json'), 'utf8');
    return {...defaultStatus(), ...JSON.parse(raw)};
  } catch {
    return defaultStatus();
  }
};

const writeStatus = async (id, status) => {
  status.updatedAt = new Date().toISOString();
  await fsp.writeFile(
    path.join(episodeDir(id), 'status.json'),
    JSON.stringify(status, null, 2),
    'utf8',
  );
  return status;
};

const readProps = async (id) => {
  const raw = await fsp.readFile(path.join(episodeDir(id), 'props.json'), 'utf8');
  return JSON.parse(raw);
};

const listEpisodeIds = async () => {
  try {
    const entries = await fsp.readdir(EPISODES_DIR, {withFileTypes: true});
    const ids = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !validId(entry.name)) continue;
      try {
        await fsp.access(path.join(EPISODES_DIR, entry.name, 'props.json'));
        ids.push(entry.name);
      } catch {
        // bỏ qua thư mục không có props.json
      }
    }
    return ids.sort();
  } catch {
    return [];
  }
};

const episodeTitle = (episode) => {
  const withTitle = episode.scenes.find((s) => typeof s.title === 'string');
  return withTitle?.title ?? episode.channel;
};

const sendJson = (res, code, data) => {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) reject(new Error('Body quá lớn'));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON không hợp lệ'));
      }
    });
    req.on('error', reject);
  });

// ----- Render (hàng đợi dùng lại code template-render-server của Remotion) -----

const renderJobs = new Map(); // episodeId -> job
let statusChain = Promise.resolve();

// Ghi trạng thái lần lượt để các cập nhật tiến độ không ghi đè nhau.
const updateStatus = (id, mutate) => {
  statusChain = statusChain
    .then(async () => {
      const status = await readStatus(id);
      mutate(status);
      await writeStatus(id, status);
    })
    .catch(() => undefined);
  return statusChain;
};

const renderQueue = makeRenderQueue({
  entryPoint: path.join(ROOT, 'src', 'index.ts'),
  onJobUpdate: (job) => {
    const id = job.episodeId;
    if (job.status === 'queued') {
      updateStatus(id, (s) => {
        s.video = 'rendering';
        s.renderStage = 'queued';
        s.renderProgress = 0;
      });
    } else if (job.status === 'in-progress') {
      updateStatus(id, (s) => {
        s.video = 'rendering';
        s.renderProgress = job.stage === 'render' ? Math.round((job.progress ?? 0) * 100) : 0;
        s.renderStage = job.stage === 'render' ? 'render' : `bundle ${job.bundleProgress ?? 0}%`;
      });
    } else if (job.status === 'completed') {
      renderJobs.delete(id);
      updateStatus(id, (s) => {
        s.video = 'ready';
        s.renderProgress = 100;
        s.renderStage = null;
        s.renderLog = String(job.log ?? '').slice(-4000);
        s.error = null;
      });
    } else if (job.status === 'failed' || job.status === 'cancelled') {
      renderJobs.delete(id);
      updateStatus(id, (s) => {
        s.video = 'pending';
        s.renderProgress = null;
        s.renderStage = null;
        s.error = job.cancelled ? 'Đã huỷ render.' : `Render lỗi: ${job.error}`;
      });
    }
  },
});

const startRender = async (id) => {
  const status = await readStatus(id);
  if (status.script !== 'approved') {
    return {code: 409, error: 'Cần duyệt kịch bản trước khi render.'};
  }
  if (status.video === 'rendering' || renderJobs.has(id)) {
    return {code: 409, error: 'Video đang được render.'};
  }

  const props = await readProps(id);
  const episode = props.episode;
  if (!episode || !Array.isArray(episode.scenes)) {
    return {code: 400, error: 'props.json không có episode hợp lệ.'};
  }

  const compositionId =
    episode.width < episode.height ? 'AmThucShort' : 'AmThucSongNuoc';
  if (!RENDERABLE.has(compositionId)) {
    return {code: 400, error: 'Không tìm thấy mẫu video phù hợp.'};
  }

  const outFile = path.join(episodeDir(id), 'output.mp4');
  status.video = 'rendering';
  status.renderStage = 'queued';
  status.renderProgress = 0;
  status.error = null;
  status.renderLog = '';
  await writeStatus(id, status);

  const job = renderQueue.createJob({
    jobId: `${id}-${Date.now()}`,
    episodeId: id,
    compositionId,
    inputProps: {episode},
    outputLocation: outFile,
  });
  renderJobs.set(id, job);

  return {code: 200, data: {ok: true, status}};
};

const cancelRender = async (id) => {
  const status = await readStatus(id);
  const job = renderJobs.get(id);
  if (status.video !== 'rendering' || !job) {
    return {code: 409, error: 'Không có video nào đang render.'};
  }
  job.cancelled = true;
  job.cancel?.();
  return {code: 200, data: {ok: true}};
};

// ----- Tạo giọng đọc (VieNeu) -----

const TTS_VOICES = ['Thục Đoan', 'Mỹ Duyên', 'Kim Thanh', 'Thái Sơn', 'Minh Triết', 'Đức Trí', 'Thùy Dung', 'Adam'];
const ttsJobs = new Set();

const startTts = async (id, body) => {
  const status = await readStatus(id);
  if (ttsJobs.has(id) || status.tts === 'running') {
    return {code: 409, error: 'Đang tạo giọng đọc cho tập này.'};
  }
  if (status.video === 'rendering') {
    return {code: 409, error: 'Đang render, chưa tạo giọng đọc được.'};
  }
  if (status.upload === 'done') {
    return {code: 409, error: 'Tập này đã upload rồi.'};
  }

  const voice = TTS_VOICES.includes(body.voice) ? body.voice : 'Thục Đoan';
  const speed = Math.min(1.4, Math.max(0.6, Number(body.speed) || 0.95));
  status.tts = 'running';
  status.ttsLog = `Đang đọc bằng giọng ${voice}, tốc độ ${speed}...\n`;
  status.error = null;
  await writeStatus(id, status);
  ttsJobs.add(id);

  const python = path.join(ROOT, '.venv-tts', 'bin', 'python');
  const child = spawn(
    python,
    [
      path.join(ROOT, 'scripts', 'tts-vieneu.py'),
      id,
      '--voice',
      voice,
      '--speed',
      String(speed),
      '--force',
    ],
    {cwd: ROOT},
  );

  let log = status.ttsLog;
  const append = (d) => {
    log = (log + d.toString()).slice(-4000);
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);

  child.on('close', async (code) => {
    ttsJobs.delete(id);
    const current = await readStatus(id);
    current.ttsLog = log.slice(-4000);
    current.tts = code === 0 ? 'done' : 'error';
    if (code === 0) {
      current.error = null;
      // props.json đã đổi (giọng đọc, thời lượng) nên phải duyệt và render lại.
      current.script = 'pending';
      current.video = 'pending';
      current.upload = 'idle';
      current.renderProgress = null;
      current.renderStage = null;
    } else {
      current.error = `Tạo giọng đọc lỗi (mã ${code}). Xem ttsLog.`;
    }
    await writeStatus(id, current);
  });

  return {code: 200, data: {ok: true, status}};
};

// ----- Upload -----

const startUpload = async (id) => {
  const status = await readStatus(id);
  if (status.script !== 'approved') {
    return {code: 409, error: 'Kịch bản chưa được duyệt.'};
  }
  if (status.video !== 'approved') {
    return {code: 409, error: 'Video chưa được duyệt.'};
  }
  if (status.upload === 'uploading') {
    return {code: 409, error: 'Video đang được upload.'};
  }
  if (status.upload === 'done') {
    return {code: 409, error: 'Tập này đã upload rồi.'};
  }

  const outFile = path.join(episodeDir(id), 'output.mp4');
  try {
    await fsp.access(outFile);
  } catch {
    return {code: 409, error: 'Chưa có file output.mp4. Hãy render lại.'};
  }

  const props = await readProps(id);
  const episode = props.episode;
  const publish = episode.publish ?? {};
  const title = publish.title ?? episodeTitle(episode);
  const description = publish.description ?? '';
  const tags = publish.tags ?? [];
  const privacyStatus = publish.privacyStatus ?? 'private';
  const categoryId = publish.categoryId ?? '22';

  status.upload = 'uploading';
  status.error = null;
  await writeStatus(id, status);

  // Chạy nền để giao diện không bị chặn trong lúc upload.
  (async () => {
    try {
      const result = await uploadVideo({
        filePath: outFile,
        title,
        description,
        tags,
        privacyStatus,
        categoryId,
      });
      const current = await readStatus(id);
      current.upload = 'done';
      current.videoId = result.id ?? null;
      current.videoUrl = result.id ? `https://www.youtube.com/watch?v=${result.id}` : null;
      current.error = null;
      await writeStatus(id, current);
      console.log(`[upload] ${id} xong: ${current.videoUrl}`);
    } catch (e) {
      const current = await readStatus(id);
      current.upload = 'error';
      current.error = `Upload lỗi: ${e.message}`;
      await writeStatus(id, current);
      console.error(`[upload] ${id} lỗi:`, e.message);
    }
  })();

  return {code: 200, data: {ok: true, status}};
};

// ----- Tóm tắt kịch bản để hiển thị trên dashboard -----

const scriptSummary = (episode) =>
  episode.scenes.map((scene) => {
    switch (scene.type) {
      case 'hook':
        return {type: 'Mở đầu', label: scene.episodeLabel, title: scene.title, text: scene.subtitle, seconds: scene.durationInSeconds};
      case 'title':
        return {type: 'Tiêu đề', label: scene.episodeLabel, title: scene.title, text: scene.subtitle, seconds: scene.durationInSeconds};
      case 'story':
        return {type: 'Kể chuyện', label: scene.kicker ?? '', title: '', text: (scene.captions ?? []).join(' '), seconds: scene.durationInSeconds};
      case 'dish':
        return {type: 'Món ăn', label: scene.kicker ?? '', title: scene.title, text: (scene.captions ?? []).join(' '), seconds: scene.durationInSeconds};
      case 'quote':
        return {type: 'Trích dẫn', label: scene.author ?? '', title: '', text: scene.text, seconds: scene.durationInSeconds};
      case 'outro':
        return {type: 'Kết', label: '', title: scene.title, text: scene.message, seconds: scene.durationInSeconds};
      default:
        return {type: scene.type, label: '', title: '', text: '', seconds: scene.durationInSeconds};
    }
  });

// ----- Soạn kịch bản bằng Groq API -----

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const SCENE_TYPES = new Set(['hook', 'title', 'story', 'dish', 'quote', 'outro']);

const GROQ_SYSTEM = `Bạn là người viết kịch bản cho kênh YouTube "Ẩm Thực Miền Sông Nước" về ẩm thực miền Tây Nam Bộ, Việt Nam.
Mỗi tập nói về MỘT món ăn, theo trình tự: thu hái nguyên liệu, sơ chế, nấu ăn, thưởng thức, lời kết.
Giọng kể gần gũi, mộc mạc, giàu hình ảnh sông nước miền Tây. Câu ngắn, dễ đọc thành lời đọc.
Chỉ trả về một đối tượng JSON hợp lệ, không thêm chữ nào khác.`;

const buildGroqPrompt = (episode, topic) => {
  const vertical = episode.width < episode.height;
  const order = vertical
    ? `1 hook (mở đầu), 3 story với kicker lần lượt "Thu hái", "Sơ chế", "Nấu ăn", 1 dish với kicker "Thưởng thức", 1 outro (kết)`
    : `1 hook (mở đầu), 1 title (tiêu đề), 3 story với kicker lần lượt "Thu hái", "Sơ chế", "Nấu ăn", 1 dish với kicker "Thưởng thức", 1 quote (trích dẫn), 1 outro (kết)`;
  return `Viết kịch bản cho một tập video ${vertical ? 'dọc 9:16 (Short)' : 'ngang 16:9'} về món ăn / chủ đề: ${topic}.

Cấu trúc cảnh cần có, đúng thứ tự: ${order}.

Quy tắc từng loại cảnh (chỉ dùng đúng các trường này):
- hook: {type:"hook", episodeLabel, title, subtitle, durationInSeconds} — title là câu mở đầu gây tò mò, tối đa 14 từ.
- title: {type:"title", episodeLabel, title, subtitle, durationInSeconds} — title là tên món, ngắn gọn.
- story: {type:"story", kicker, captions, durationInSeconds} — captions là mảng 2 đến 4 câu, mỗi câu tối đa 14 từ.
- dish: {type:"dish", kicker, title, captions, durationInSeconds} — kicker là "Thưởng thức", title là tên món, captions mảng 2 đến 4 câu tả hương vị và cách ăn.
- quote: {type:"quote", text, author, durationInSeconds} — câu nói ngắn đúc kết giá trị món ăn.
- outro: {type:"outro", title, message, buttonLabel, handle, durationInSeconds} — buttonLabel "Đăng ký kênh", handle "@amthucsongnuoc".
Không thêm trường image, video, voiceover. Không thêm trường khác.
Thời lượng gợi ý (giây): hook ${vertical ? '4-5' : '5-7'}, title 5-6, story ${vertical ? '5-8' : '8-14'}, dish ${vertical ? '7-9' : '8-14'}, quote 4-6, outro 5-8.

Trả về JSON dạng:
{"scenes":[...], "publish":{"title":"...", "description":"...", "tags":["..."]}}
- publish.title: tiêu đề YouTube hấp dẫn, tối đa 90 ký tự, kết thúc bằng " | Ẩm Thực Miền Sông Nước".
- publish.description: 2-3 câu giới thiệu món ăn và nguyên liệu, kèm 3-5 hashtag tiếng Việt không dấu ở cuối.
- publish.tags: 5-8 thẻ từ khóa tiếng Việt CÓ ĐẦY ĐỦ DẤU (ví dụ "canh chua cá linh", "bông điên điển", "ẩm thực miền Tây"), viết đúng chính tả, liên quan món ăn và miền Tây.
- episodeLabel: "Tập ${(episode.scenes.find((s) => s.episodeLabel)?.episodeLabel || 'Tập 01').replace(/^Tập\s*/i, '')}".`;
};

const normalizeGeneratedScenes = (rawScenes) => {
  if (!Array.isArray(rawScenes)) throw new Error('AI không trả về danh sách cảnh.');
  const scenes = [];
  for (const raw of rawScenes) {
    if (!raw || !SCENE_TYPES.has(raw.type)) continue;
    const seconds = Math.min(30, Math.max(2, Number(raw.durationInSeconds) || 6));
    const text = (v) => (typeof v === 'string' ? v.trim() : '');
    const list = (v) => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);
    let scene;
    switch (raw.type) {
      case 'hook':
      case 'title':
        scene = {type: raw.type, episodeLabel: text(raw.episodeLabel) || 'Tập 01', title: text(raw.title), subtitle: text(raw.subtitle)};
        break;
      case 'story':
        scene = {type: 'story', kicker: text(raw.kicker), captions: list(raw.captions)};
        break;
      case 'dish':
        scene = {type: 'dish', kicker: text(raw.kicker) || 'Thưởng thức', title: text(raw.title), captions: list(raw.captions)};
        break;
      case 'quote':
        scene = {type: 'quote', text: text(raw.text), author: text(raw.author) || 'Ẩm Thực Miền Sông Nước'};
        break;
      case 'outro':
        scene = {
          type: 'outro',
          title: text(raw.title),
          message: text(raw.message),
          buttonLabel: text(raw.buttonLabel) || 'Đăng ký kênh',
          handle: text(raw.handle) || '@amthucsongnuoc',
        };
        break;
    }
    if (!scene) continue;
    scene.durationInSeconds = Math.round(seconds * 2) / 2;
    scenes.push(scene);
  }
  if (scenes.length === 0) throw new Error('AI không trả về cảnh hợp lệ.');
  return scenes;
};

const generateScript = async (id, body) => {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return {code: 400, error: 'Chưa có GROQ_API_KEY trong .env.'};
  const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
  if (!topic) return {code: 400, error: 'Nhập tên món hoặc chủ đề trước.'};

  const status = await readStatus(id);
  if (status.video === 'rendering') return {code: 409, error: 'Đang render, chưa soạn kịch bản được.'};
  if (status.upload === 'done') return {code: 409, error: 'Tập này đã upload rồi.'};

  const props = await readProps(id);
  const episode = props.episode;
  if (!episode || !Array.isArray(episode.scenes)) {
    return {code: 400, error: 'props.json không có episode hợp lệ.'};
  }

  let res;
  try {
    res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
        temperature: 0.7,
        max_tokens: 6000,
        response_format: {type: 'json_object'},
        messages: [
          {role: 'system', content: GROQ_SYSTEM},
          {role: 'user', content: buildGroqPrompt(episode, topic)},
        ],
      }),
    });
  } catch (e) {
    return {code: 502, error: `Không gọi được Groq: ${e.message}`};
  }

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = payload?.error?.message || `mã ${res.status}`;
    return {code: 502, error: `Groq lỗi: ${msg}`};
  }

  let parsed;
  try {
    const content = payload?.choices?.[0]?.message?.content;
    parsed = JSON.parse(content);
  } catch {
    return {code: 502, error: 'Groq trả về không phải JSON hợp lệ. Thử lại.'};
  }

  let scenes;
  try {
    scenes = normalizeGeneratedScenes(parsed.scenes ?? parsed.episode?.scenes);
  } catch (e) {
    return {code: 502, error: e.message};
  }

  const genPublish = parsed.publish ?? parsed.episode?.publish ?? {};
  const prevPublish = episode.publish ?? {};
  const nextEpisode = {
    ...episode,
    scenes,
    publish: {
      ...prevPublish,
      title: typeof genPublish.title === 'string' && genPublish.title.trim() ? genPublish.title.trim() : prevPublish.title,
      description:
        typeof genPublish.description === 'string' && genPublish.description.trim()
          ? genPublish.description.trim()
          : prevPublish.description,
      tags: Array.isArray(genPublish.tags)
        ? genPublish.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
        : prevPublish.tags,
      privacyStatus: 'private',
      categoryId: prevPublish.categoryId ?? '22',
    },
  };

  await fsp.writeFile(
    path.join(episodeDir(id), 'props.json'),
    JSON.stringify({episode: nextEpisode}, null, 2) + '\n',
    'utf8',
  );

  const nextStatus = await readStatus(id);
  nextStatus.script = 'pending';
  nextStatus.video = 'pending';
  nextStatus.tts = 'idle';
  nextStatus.ttsLog = '';
  nextStatus.upload = 'idle';
  nextStatus.renderProgress = null;
  nextStatus.renderStage = null;
  nextStatus.error = null;
  await writeStatus(id, nextStatus);

  return {code: 200, data: {ok: true, episode: nextEpisode, status: nextStatus}};
};

// ----- Timeline (cùng cách tính thời lượng với Remotion) -----

const TRANSITION_FRAMES = 15;

const buildTimeline = (episode) => {
  const fps = episode.fps || 30;
  const overlap = TRANSITION_FRAMES / fps;
  let cursor = 0;
  const scenes = episode.scenes.map((scene, index) => {
    const frames = Math.max(TRANSITION_FRAMES + 1, Math.round(scene.durationInSeconds * fps));
    const duration = frames / fps;
    const start = cursor;
    const end = start + duration;
    cursor = end - overlap;
    const info = scriptSummary({scenes: [scene]})[0];
    return {
      index,
      type: scene.type,
      start,
      end,
      duration,
      label: info.label,
      title: info.title,
      image: scene.image ?? null,
      video: scene.video ?? null,
      voiceover: scene.voiceover ?? null,
    };
  });
  return {
    fps,
    transitionSeconds: overlap,
    durationSeconds: episode.scenes.length ? cursor + overlap : 0,
    music: episode.music ?? null,
    voice: episode.ttsVoice ?? null,
    scenes,
  };
};

// ----- Mẫu video (template) -----

const TEMPLATES = {
  'long-dish': {
    name: 'Video dài · Món ăn sông nước',
    description: '16:9 · 8 cảnh · mở đầu, tiêu đề, thu hái, sơ chế, nấu ăn, thưởng thức, trích dẫn, kết',
    width: 1920,
    height: 1080,
    style: 'song-nuoc',
    scenes: [
      {type: 'hook', episodeLabel: '{label}', title: '{title}', subtitle: 'Món ăn miền sông nước hôm nay', durationInSeconds: 7},
      {type: 'title', episodeLabel: '{label}', title: '{title}', subtitle: 'Thu hái · Sơ chế · Nấu ăn · Thưởng thức', durationInSeconds: 6},
      {type: 'story', kicker: 'Thu hái', captions: ['Sáng sớm ra bờ sông hái rau, bắt cá.', 'Nguyên liệu tươi ngon có sẵn quanh vườn nhà.'], durationInSeconds: 10},
      {type: 'story', kicker: 'Sơ chế', captions: ['Rửa sạch, làm sạch nguyên liệu.', 'Cắt nhỏ, ướp gia vị cho thấm đều.'], durationInSeconds: 9},
      {type: 'story', kicker: 'Nấu ăn', captions: ['Bắc nồi lên bếp củi, lửa rơm hồng đượm.', 'Nêm nếm vừa vị mặn ngọt chua cay.'], durationInSeconds: 11},
      {type: 'dish', kicker: 'Thưởng thức', title: '{title}', captions: ['Múc ra tô, thêm rau thơm nóng hổi.', 'Vị ngon đậm đà của sông nước miền Tây.'], durationInSeconds: 10},
      {type: 'quote', text: 'Vị ngon miền Tây nằm ở sự tươi ngon của sông nước.', author: 'Ẩm Thực Miền Sông Nước', durationInSeconds: 5.5},
      {type: 'outro', title: 'Còn nhiều món ngon đang chờ bạn', message: 'Đăng ký kênh để cùng mình đi hết các chợ nổi và bếp quê miền Tây.', buttonLabel: 'Đăng ký kênh', handle: '@amthucsongnuoc', durationInSeconds: 7},
    ],
  },
  'short-full': {
    name: 'Short · Món ăn đầy đủ',
    description: '9:16 · 6 cảnh · mở đầu, thu hái, sơ chế, nấu ăn, thưởng thức, kết',
    width: 1080,
    height: 1920,
    style: 'bep-que',
    scenes: [
      {type: 'hook', episodeLabel: '{label}', title: '{title}', subtitle: 'Món ngon miền sông nước', durationInSeconds: 5},
      {type: 'story', kicker: 'Thu hái', captions: ['Sáng sớm ra bờ sông hái rau, bắt cá.'], durationInSeconds: 7},
      {type: 'story', kicker: 'Sơ chế', captions: ['Rửa sạch, cắt nhỏ, ướp gia vị.'], durationInSeconds: 6},
      {type: 'story', kicker: 'Nấu ăn', captions: ['Bắc nồi lên bếp, nêm nếm vừa vị.'], durationInSeconds: 8},
      {type: 'dish', kicker: 'Thưởng thức', title: '{title}', captions: ['Nóng hổi, đậm đà vị sông nước.'], durationInSeconds: 8},
      {type: 'outro', title: 'Bạn có muốn thử món này?', message: 'Bình luận cho mình biết. Đăng ký để xem tập tiếp theo.', buttonLabel: 'Đăng ký kênh', handle: '@amthucsongnuoc', durationInSeconds: 5},
    ],
  },
  'short-quick': {
    name: 'Short · Món ăn nhanh',
    description: '9:16 · 4 cảnh · mở đầu, thưởng thức món ăn, trích dẫn, kết',
    width: 1080,
    height: 1920,
    style: 'dong-lua',
    scenes: [
      {type: 'hook', episodeLabel: '{label}', title: '{title}', subtitle: 'Món ngon miền Tây', durationInSeconds: 5},
      {type: 'dish', kicker: 'Thưởng thức', title: '{title}', captions: ['Nóng hổi, đậm đà vị sông nước.', 'Ăn một lần là nhớ mãi.'], durationInSeconds: 10},
      {type: 'quote', text: 'Vị ngon miền Tây nằm ở sự tươi ngon của sông nước.', author: 'Ẩm Thực Miền Sông Nước', durationInSeconds: 4},
      {type: 'outro', title: 'Theo dõi tập tiếp theo', message: 'Đăng ký kênh để xem thêm món ngon miền Tây.', buttonLabel: 'Đăng ký kênh', handle: '@amthucsongnuoc', durationInSeconds: 5},
    ],
  },
};

const fillText = (value, vars) => {
  if (typeof value === 'string') {
    return value.replace(/\{(title|label)\}/g, (_, k) => vars[k]);
  }
  if (Array.isArray(value)) return value.map((v) => fillText(v, vars));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = fillText(v, vars);
    return out;
  }
  return value;
};

const buildEpisodeFromTemplate = (templateKey, title) => {
  const tpl = TEMPLATES[templateKey] ?? TEMPLATES['long-dish'];
  return {
    channel: 'Ẩm Thực Miền Sông Nước',
    brandTag: 'Ẩm thực miền Tây',
    fps: 30,
    width: tpl.width,
    height: tpl.height,
    style: tpl.style,
    publish: {
      title: `${title} | Ẩm Thực Miền Sông Nước`,
      description: '',
      tags: [],
      privacyStatus: 'private',
      categoryId: '22',
    },
    scenes: tpl.scenes.map((scene) => fillText(scene, {title, label: '{label}'})),
  };
};

// ----- HTTP server -----

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

const serveMedia = async (req, res, relPath) => {
  const file = path.resolve(PUBLIC_DIR, relPath);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  let stat;
  try {
    stat = await fsp.stat(file);
  } catch {
    res.writeHead(404);
    res.end('Không có file');
    return;
  }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? parseInt(match[1], 10) : 0;
    const end = match && match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, {'Content-Range': `bytes */${stat.size}`});
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
    });
    fs.createReadStream(file, {start, end}).pipe(res);
    return;
  }
  res.writeHead(200, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
  });
  fs.createReadStream(file).pipe(res);
};

// ----- Danh sách media trong public/ -----

const listMediaFiles = async (relDir, pattern) => {
  const out = [];
  const walk = async (rel) => {
    let entries = [];
    try {
      entries = await fsp.readdir(path.join(PUBLIC_DIR, rel), {withFileTypes: true});
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(child);
      else if (pattern.test(entry.name)) out.push(child);
    }
  };
  await walk(relDir);
  return out.sort();
};

const serveVideo = async (req, res, id) => {
  const file = path.join(episodeDir(id), 'output.mp4');
  let stat;
  try {
    stat = await fsp.stat(file);
  } catch {
    res.writeHead(404);
    res.end('Chưa có video');
    return;
  }

  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? parseInt(match[1], 10) : 0;
    const end = match && match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, {'Content-Range': `bytes */${stat.size}`});
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Type': 'video/mp4',
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
    });
    fs.createReadStream(file, {start, end}).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'video/mp4',
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
  });
  fs.createReadStream(file).pipe(res);
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const html = await fsp.readFile(STUDIO_HTML, 'utf8');
      res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
      res.end(html);
      return;
    }

    if (req.method === 'GET' && (pathname === '/studio.js' || pathname === '/studio.css')) {
      const name = pathname === '/studio.js' ? 'main.js' : 'main.css';
      try {
        const data = await fsp.readFile(path.join(STUDIO_DIST, name));
        res.writeHead(200, {
          'Content-Type': name.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(data);
      } catch {
        res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'});
        res.end('Chưa build studio. Chạy: npm run studio:build');
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/templates') {
      sendJson(res, 200, {
        templates: Object.entries(TEMPLATES).map(([key, tpl]) => ({
          key,
          name: tpl.name,
          description: tpl.description,
          width: tpl.width,
          height: tpl.height,
          style: tpl.style,
          sceneCount: tpl.scenes.length,
        })),
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/media') {
      sendJson(res, 200, {
        images: await listMediaFiles('images', /\.(png|jpe?g|webp)$/i),
        videos: await listMediaFiles('videos', /\.(mp4|mov|webm)$/i),
        audio: await listMediaFiles('audio', /\.(mp3|wav|m4a)$/i),
        music: await listMediaFiles('audio', /\.(mp3|m4a)$/i),
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/episodes') {
      const body = await readBody(req);
      const ids = await listEpisodeIds();
      let next = 1;
      for (const existing of ids) {
        const m = /^tap-(\d+)$/.exec(existing);
        if (m) next = Math.max(next, Number(m[1]) + 1);
      }
      const id = `tap-${String(next).padStart(2, '0')}`;
      const label = `Tập ${String(next).padStart(2, '0')}`;
      const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Tập mới';
      const episode = buildEpisodeFromTemplate(body.template, title);
      for (const scene of episode.scenes) {
        if (typeof scene.episodeLabel === 'string') scene.episodeLabel = label;
      }
      const dir = episodeDir(id);
      await fsp.mkdir(dir, {recursive: true});
      await fsp.writeFile(path.join(dir, 'props.json'), JSON.stringify({episode}, null, 2) + '\n', 'utf8');
      await writeStatus(id, defaultStatus());
      sendJson(res, 200, {ok: true, id});
      return;
    }

    if (req.method === 'GET' && pathname === '/api/episodes') {
      const ids = await listEpisodeIds();
      const list = [];
      for (const id of ids) {
        const [props, status] = await Promise.all([readProps(id), readStatus(id)]);
        const ep = props.episode;
        list.push({
          id,
          title: episodeTitle(ep),
          channel: ep.channel,
          vertical: ep.width < ep.height,
          status,
          youtubeReady: hasYoutubeCredentials(),
        });
      }
      sendJson(res, 200, {episodes: list});
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/media/')) {
      await serveMedia(req, res, decodeURIComponent(pathname.slice('/media/'.length)));
      return;
    }

    const videoMatch = /^\/episodes\/([a-z0-9-]+)\/video\.mp4$/.exec(pathname);
    if (req.method === 'GET' && videoMatch) {
      await serveVideo(req, res, videoMatch[1]);
      return;
    }

    const apiMatch = /^\/api\/episodes\/([a-z0-9-]+)(?:\/([a-z/]+))?$/.exec(pathname);
    if (apiMatch) {
      const id = apiMatch[1];
      const action = apiMatch[2];
      let dirOk = false;
      try {
        await fsp.access(path.join(episodeDir(id), 'props.json'));
        dirOk = true;
      } catch {
        dirOk = false;
      }
      if (!dirOk) {
        sendJson(res, 404, {error: 'Không tìm thấy tập này.'});
        return;
      }

      if (req.method === 'GET' && !action) {
        const [props, status] = await Promise.all([readProps(id), readStatus(id)]);
        const ep = props.episode;
        sendJson(res, 200, {
          id,
          title: episodeTitle(ep),
          channel: ep.channel,
          vertical: ep.width < ep.height,
          episode: ep,
          publish: ep.publish ?? null,
          script: scriptSummary(ep),
          timeline: buildTimeline(ep),
          hasVideo: fs.existsSync(path.join(episodeDir(id), 'output.mp4')),
          status,
          youtubeReady: hasYoutubeCredentials(),
        });
        return;
      }

      if (req.method === 'PUT' && !action) {
        const body = await readBody(req);
        const ep = body.episode;
        const SCENE_TYPES = new Set(['hook', 'title', 'story', 'dish', 'quote', 'outro']);
        if (!ep || !Array.isArray(ep.scenes) || ep.scenes.length === 0) {
          sendJson(res, 400, {error: 'Dữ liệu tập không hợp lệ.'});
          return;
        }
        for (const [index, scene] of ep.scenes.entries()) {
          if (!scene || !SCENE_TYPES.has(scene.type)) {
            sendJson(res, 400, {error: `Cảnh ${index + 1} sai loại.`});
            return;
          }
          const seconds = Number(scene.durationInSeconds);
          if (!Number.isFinite(seconds) || seconds <= 0) {
            sendJson(res, 400, {error: `Cảnh ${index + 1} cần thời lượng lớn hơn 0.`});
            return;
          }
          scene.durationInSeconds = seconds;
        }
        ep.fps = Number(ep.fps) || 30;
        ep.width = Number(ep.width) || 1920;
        ep.height = Number(ep.height) || 1080;

        const status = await readStatus(id);
        if (status.video === 'rendering') {
          sendJson(res, 409, {error: 'Đang render, chưa sửa được.'});
          return;
        }
        if (status.upload === 'done') {
          sendJson(res, 409, {error: 'Tập này đã upload, không sửa được nữa.'});
          return;
        }
        await fsp.writeFile(
          path.join(episodeDir(id), 'props.json'),
          JSON.stringify({episode: ep}, null, 2) + '\n',
          'utf8',
        );
        // Kịch bản đổi thì video cũ không còn hiệu lực.
        status.script = 'pending';
        status.video = 'pending';
        status.upload = 'idle';
        status.error = null;
        status.renderProgress = null;
        status.renderStage = null;
        await writeStatus(id, status);
        sendJson(res, 200, {ok: true, status});
        return;
      }

      if (req.method === 'POST' && action === 'script/generate') {
        const body = await readBody(req);
        const result = await generateScript(id, body);
        if (result.error) sendJson(res, result.code, {error: result.error});
        else sendJson(res, 200, result.data);
        return;
      }

      if (req.method === 'POST' && action === 'script') {
        const body = await readBody(req);
        const status = await readStatus(id);
        if (body.decision === 'approve') {
          status.script = 'approved';
          status.error = null;
        } else if (body.decision === 'reject') {
          status.script = 'rejected';
          // Kịch bản bị trả lại thì video cũ và bước upload cũng không còn hiệu lực.
          if (status.video !== 'approved') {
            status.video = 'pending';
          }
          status.upload = 'idle';
          status.error = null;
        } else {
          sendJson(res, 400, {error: 'decision phải là approve hoặc reject.'});
          return;
        }
        await writeStatus(id, status);
        sendJson(res, 200, {ok: true, status});
        return;
      }

      if (req.method === 'POST' && action === 'render') {
        const result = await startRender(id);
        if (result.error) sendJson(res, result.code, {error: result.error});
        else sendJson(res, 200, result.data);
        return;
      }

      if (req.method === 'POST' && action === 'render/cancel') {
        const result = await cancelRender(id);
        if (result.error) sendJson(res, result.code, {error: result.error});
        else sendJson(res, 200, result.data);
        return;
      }

      if (req.method === 'POST' && action === 'tts') {
        const body = await readBody(req);
        const result = await startTts(id, body);
        if (result.error) sendJson(res, result.code, {error: result.error});
        else sendJson(res, 200, result.data);
        return;
      }

      if (req.method === 'POST' && action === 'video') {
        const body = await readBody(req);
        const status = await readStatus(id);
        if (status.video !== 'ready' && status.video !== 'approved' && status.video !== 'rejected') {
          sendJson(res, 409, {error: 'Chưa có video để duyệt.'});
          return;
        }
        if (body.decision === 'approve') {
          status.video = 'approved';
          status.error = null;
        } else if (body.decision === 'reject') {
          status.video = 'rejected';
          status.upload = 'idle';
          status.error = null;
        } else {
          sendJson(res, 400, {error: 'decision phải là approve hoặc reject.'});
          return;
        }
        await writeStatus(id, status);
        sendJson(res, 200, {ok: true, status});
        return;
      }

      if (req.method === 'POST' && action === 'upload') {
        const result = await startUpload(id);
        if (result.error) sendJson(res, result.code, {error: result.error});
        else sendJson(res, 200, result.data);
        return;
      }
    }

    sendJson(res, 404, {error: 'Không tìm thấy.'});
  } catch (e) {
    console.error(e);
    sendJson(res, 500, {error: e.message});
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`StuflowTube: http://127.0.0.1:${PORT}`);
  console.log(
    hasYoutubeCredentials()
      ? 'YouTube: đã có thông tin đăng nhập trong .env'
      : 'YouTube: chưa có thông tin đăng nhập. Điền .env rồi chạy "npm run youtube:auth".',
  );
});
