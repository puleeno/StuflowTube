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
      const episode = {
        channel: 'Ẩm Thực Miền Sông Nước',
        brandTag: 'Ẩm thực miền Tây',
        fps: 30,
        width: 1920,
        height: 1080,
        publish: {
          title: `${title} | Ẩm Thực Miền Sông Nước`,
          description: '',
          tags: [],
          privacyStatus: 'private',
          categoryId: '22',
        },
        scenes: [
          {
            type: 'hook',
            episodeLabel: label,
            title,
            subtitle: 'Một ngày ăn uống trên sông nước miền Tây',
            durationInSeconds: 7,
          },
          {
            type: 'title',
            episodeLabel: label,
            title,
            subtitle: 'Ẩm thực miền sông nước',
            durationInSeconds: 6,
          },
          {
            type: 'story',
            kicker: 'Bến sông sớm mai',
            captions: ['Năm giờ sáng, sương còn phủ mặt sông.'],
            durationInSeconds: 8,
          },
          {
            type: 'dish',
            kicker: 'Món 01',
            title: 'Tên món ăn',
            captions: ['Mô tả món ăn.'],
            durationInSeconds: 10,
          },
          {
            type: 'outro',
            title: 'Còn nhiều món ngon đang chờ bạn',
            message: 'Đăng ký kênh để cùng mình đi hết các chợ nổi và bếp quê miền Tây.',
            buttonLabel: 'Đăng ký kênh',
            handle: '@amthucsongnuoc',
            durationInSeconds: 7,
          },
        ],
      };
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
