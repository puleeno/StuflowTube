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

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const EPISODES_DIR = path.join(ROOT, 'episodes');
const DASHBOARD_HTML = path.join(ROOT, 'dashboard', 'index.html');
const PORT = Number(process.env.DASHBOARD_PORT || 3100);

const RENDERABLE = new Set(['AmThucSongNuoc', 'AmThucShort']);

const defaultStatus = () => ({
  script: 'pending', // pending | approved | rejected
  video: 'pending', // pending | rendering | ready | approved | rejected
  upload: 'idle', // idle | uploading | done | error
  renderLog: '',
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

// ----- Render -----

const startRender = async (id) => {
  const status = await readStatus(id);
  if (status.script !== 'approved') {
    return {code: 409, error: 'Cần duyệt kịch bản trước khi render.'};
  }
  if (status.video === 'rendering') {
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
  status.error = null;
  status.renderLog = '';
  await writeStatus(id, status);

  const child = spawn(
    'npx',
    [
      'remotion',
      'render',
      compositionId,
      outFile,
      `--props=episodes/${id}/props.json`,
      '--log=error',
    ],
    {cwd: ROOT},
  );

  let log = '';
  child.stdout.on('data', (d) => (log += d.toString()));
  child.stderr.on('data', (d) => (log += d.toString()));

  child.on('close', async (code) => {
    const current = await readStatus(id);
    current.renderLog = log.slice(-4000);
    if (code === 0) {
      current.video = 'ready';
      current.error = null;
    } else {
      current.video = 'pending';
      current.error = `Render lỗi (mã ${code}). Xem renderLog.`;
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

const serveMedia = async (res, relPath) => {
  const publicDir = path.join(ROOT, 'public');
  const file = path.resolve(publicDir, relPath);
  if (!file.startsWith(publicDir + path.sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  let data;
  try {
    data = await fsp.readFile(file);
  } catch {
    res.writeHead(404);
    res.end('Không có file');
    return;
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  res.end(data);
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
      const html = await fsp.readFile(DASHBOARD_HTML, 'utf8');
      res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
      res.end(html);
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
      await serveMedia(res, decodeURIComponent(pathname.slice('/media/'.length)));
      return;
    }

    const videoMatch = /^\/episodes\/([a-z0-9-]+)\/video\.mp4$/.exec(pathname);
    if (req.method === 'GET' && videoMatch) {
      await serveVideo(req, res, videoMatch[1]);
      return;
    }

    const apiMatch = /^\/api\/episodes\/([a-z0-9-]+)(?:\/([a-z]+))?$/.exec(pathname);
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
          publish: ep.publish ?? null,
          script: scriptSummary(ep),
          timeline: buildTimeline(ep),
          hasVideo: fs.existsSync(path.join(episodeDir(id), 'output.mp4')),
          status,
          youtubeReady: hasYoutubeCredentials(),
        });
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
  console.log(`Dashboard duyệt video: http://127.0.0.1:${PORT}`);
  console.log(
    hasYoutubeCredentials()
      ? 'YouTube: đã có thông tin đăng nhập trong .env'
      : 'YouTube: chưa có thông tin đăng nhập. Điền .env rồi chạy "npm run youtube:auth".',
  );
});
