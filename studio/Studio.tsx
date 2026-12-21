import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Player, type PlayerRef} from '@remotion/player';
import {EpisodeVideo, episodeDurationInFrames} from '../src/Video';
import type {Episode, SceneData, SceneType} from '../src/types';
import {STYLE_PRESETS} from '../src/styles';

type Status = {
  script: string;
  video: string;
  upload: string;
  tts: string;
  renderLog: string;
  ttsLog: string;
  renderProgress: number | null;
  renderStage: string | null;
  videoId: string | null;
  videoUrl: string | null;
  error: string | null;
  updatedAt: string;
};

type Detail = {
  id: string;
  title: string;
  channel: string;
  vertical: boolean;
  episode: Episode;
  hasVideo: boolean;
  status: Status;
  youtubeReady: boolean;
};

type Summary = {
  id: string;
  title: string;
  vertical: boolean;
  status: Status;
};

type Media = {
  images: string[];
  videos: string[];
  audio: string[];
  music: string[];
};

type Template = {
  key: string;
  name: string;
  description: string;
  width: number;
  height: number;
  style: string;
  sceneCount: number;
};

type AnyScene = SceneData & Record<string, any>;

const TRANSITION_FRAMES = 15;
const PPS = 20; // pixel mỗi giây trên timeline
const SCENE_MIME = 'application/x-stuflow-scene';
const MEDIA_MIME = 'application/x-stuflow-media';
type MediaDrop = {field: 'image' | 'video' | 'voiceover'; value: string};
const VOICES = ['Thục Đoan', 'Mỹ Duyên', 'Kim Thanh', 'Thái Sơn', 'Minh Triết', 'Đức Trí', 'Thùy Dung', 'Adam'];
const SCENE_LABELS: Record<SceneType, string> = {
  hook: 'Mở đầu',
  title: 'Tiêu đề',
  story: 'Kể chuyện',
  dish: 'Món ăn',
  quote: 'Trích dẫn',
  outro: 'Kết',
};
const SCENE_COLORS: Record<SceneType, string> = {
  hook: '#e0a94a',
  title: '#d98c5f',
  story: '#6d9dc5',
  dish: '#4f9d69',
  quote: '#b07cc6',
  outro: '#c8553d',
};

const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const sceneTitle = (scene: SceneData): string => {
  switch (scene.type) {
    case 'story':
      return scene.kicker || scene.captions?.[0] || '';
    case 'quote':
      return scene.text;
    case 'hook':
    case 'title':
    case 'dish':
    case 'outro':
      return scene.title;
  }
};

const sceneFrames = (scene: SceneData, fps: number) =>
  Math.max(TRANSITION_FRAMES + 1, Math.round(scene.durationInSeconds * fps));

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {headers: {'Content-Type': 'application/json'}, ...init});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as {error?: string}).error || `Lỗi ${res.status}`);
  }
  return data as T;
}

// Vạch sóng giả cho track giọng đọc (cùng thuật toán với dashboard cũ).
const waveformBars = (seed: string, count: number): number[] => {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822519);
    const v = ((hash >>> 8) & 0xff) / 255;
    bars.push(0.18 + Math.abs(Math.sin(i * 0.7 + v * 1.3)) * 0.5 + v * 0.3);
  }
  return bars;
};

// ===== Timeline =====

type Block = {
  index: number;
  scene: SceneData;
  startFrame: number;
  frames: number;
  startSec: number;
  durSec: number;
};

type TimelineProps = {
  episode: Episode;
  frame: number;
  selected: number;
  onSelect: (index: number) => void;
  onSeek: (sec: number) => void;
  onResizeScene: (index: number, seconds: number) => void;
  onReorderScene: (from: number, to: number) => void;
  onDropMedia: (index: number, drop: MediaDrop) => void;
};

const Timeline: React.FC<TimelineProps> = ({episode, frame, selected, onSelect, onSeek, onResizeScene, onReorderScene, onDropMedia}) => {
  const fps = episode.fps || 30;
  const contentRef = useRef<HTMLDivElement>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [pps, setPps] = useState(PPS);

  const blocks: Block[] = useMemo(() => {
    let cursor = 0;
    return episode.scenes.map((scene, index) => {
      const frames = sceneFrames(scene, fps);
      const startFrame = cursor;
      cursor = startFrame + frames - TRANSITION_FRAMES;
      return {
        index,
        scene,
        startFrame,
        frames,
        startSec: startFrame / fps,
        durSec: frames / fps,
      };
    });
  }, [episode.scenes, fps]);

  const last = blocks[blocks.length - 1];
  // startFrame của cảnh cuối đã trừ phần chồng lấn của các cảnh trước.
  const totalFrames = last ? last.startFrame + last.frames : 0;
  const totalSec = totalFrames / fps;
  const width = Math.max(1, totalSec * pps);
  const currentSec = Math.min(totalSec, frame / fps);

  const handleSeek = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('.tl-block') || target.closest('.tl-resize')) return;
    const rect = contentRef.current?.getBoundingClientRect();
    if (!rect) return;
    onSeek(Math.max(0, (e.clientX - rect.left) / pps));
  };

  const startResize = (e: React.PointerEvent, index: number, startDur: number) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const move = (ev: PointerEvent) => {
      const delta = (ev.clientX - startX) / pps;
      const next = Math.max(0.5, Math.round((startDur + delta) * 2) / 2);
      onResizeScene(index, next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const ticks: number[] = [];
  for (let sec = 0; sec <= Math.ceil(totalSec); sec++) ticks.push(sec);

  return (
    <div className="tl">
      <div className="tl-head">
        <div className="tl-title-row">
          <strong>Timeline</strong>
          <span className="tl-time">
            {fmtTime(currentSec)} / {fmtTime(totalSec)}
          </span>
        </div>
        <span className="muted small">
          {episode.scenes.length} cảnh · {Math.round(totalSec * 10) / 10}s · kéo cảnh để đổi thứ tự, kéo mép phải để đổi thời lượng
        </span>
        <div className="tl-zoom">
          <button onClick={() => setPps((p) => Math.max(8, p - 4))} title="Thu nhỏ">
            −
          </button>
          <input
            type="range"
            min={8}
            max={60}
            step={1}
            value={pps}
            onChange={(e) => setPps(Number(e.target.value))}
            title="Độ phóng timeline"
          />
          <button onClick={() => setPps((p) => Math.min(60, p + 4))} title="Phóng to">
            ＋
          </button>
        </div>
      </div>

      <div className="tl-body">
        <div className="tl-labels">
          <div className="tl-label tl-label-ruler" />
          <div className="tl-label">Cảnh</div>
          <div className="tl-label">Giọng đọc</div>
          <div className="tl-label">Nhạc nền</div>
        </div>

        <div className="tl-scroll">
          <div className="tl-content" ref={contentRef} style={{width}} onPointerDown={handleSeek}>
            <div className="tl-ruler">
              {ticks.map((sec) => (
                <div key={sec} className="tl-tick" style={{left: sec * pps}}>
                  {sec % 5 === 0 ? <span>{fmtTime(sec)}</span> : null}
                </div>
              ))}
            </div>

            <div className="tl-row tl-row-scenes">
              {blocks.map((b) => {
                const s = b.scene;
                const active = b.index === selected;
                return (
                  <div
                    key={b.index}
                    className={`tl-block scene${active ? ' selected' : ''}${dragOver === b.index ? ' drop-target' : ''}`}
                    style={{
                      left: b.startSec * pps,
                      width: Math.max(6, b.durSec * pps),
                      borderColor: SCENE_COLORS[s.type],
                    }}
                    draggable
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelect(b.index);
                      onSeek(b.startSec + 0.01);
                    }}
                    onDragStart={(e) => {
                      if ((e.target as HTMLElement).closest('.tl-resize')) {
                        e.preventDefault();
                        return;
                      }
                      e.dataTransfer.setData(SCENE_MIME, String(b.index));
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      const types = Array.from(e.dataTransfer.types);
                      if (types.includes(SCENE_MIME) || types.includes(MEDIA_MIME)) {
                        e.preventDefault();
                        if (dragOver !== b.index) setDragOver(b.index);
                      }
                    }}
                    onDragLeave={() => setDragOver((cur) => (cur === b.index ? null : cur))}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOver(null);
                      const mediaRaw = e.dataTransfer.getData(MEDIA_MIME);
                      if (mediaRaw) {
                        try {
                          onDropMedia(b.index, JSON.parse(mediaRaw) as MediaDrop);
                        } catch {
                          // bỏ qua dữ liệu kéo thả sai
                        }
                        return;
                      }
                      const sceneRaw = e.dataTransfer.getData(SCENE_MIME);
                      if (sceneRaw !== '') {
                        const from = Number(sceneRaw);
                        if (Number.isInteger(from) && from !== b.index) onReorderScene(from, b.index);
                      }
                    }}
                    onDragEnd={() => setDragOver(null)}
                    title={`${SCENE_LABELS[s.type]}: ${sceneTitle(s)} (${s.durationInSeconds}s)`}
                  >
                    {s.image ? <img className="tl-thumb" src={`/media/${s.image}`} alt="" draggable={false} /> : null}
                    <div className="tl-info">
                      <span className="tl-tag" style={{color: SCENE_COLORS[s.type]}}>
                        {SCENE_LABELS[s.type]}
                      </span>
                      <span className="tl-name">{sceneTitle(s)}</span>
                    </div>
                    <span className="tl-dur">{s.durationInSeconds}s</span>
                    {active ? (
                      <div
                        className="tl-resize"
                        title="Kéo để đổi thời lượng"
                        onPointerDown={(e) => startResize(e, b.index, s.durationInSeconds)}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className="tl-row tl-row-voice">
              {blocks.map((b) =>
                b.scene.voiceover ? (
                  <div
                    key={b.index}
                    className="tl-block voice"
                    style={{left: b.startSec * pps, width: Math.max(6, b.durSec * pps)}}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelect(b.index);
                      onSeek(b.startSec + 0.01);
                    }}
                    title={`Giọng đọc: ${b.scene.voiceover}`}
                  >
                    <div className="tl-bars">
                      {waveformBars(`${b.scene.voiceover}-${b.index}`, Math.max(8, Math.floor((b.durSec * pps) / 4))).map(
                        (v, i) => (
                          <span key={i} style={{height: `${Math.round(v * 100)}%`}} />
                        ),
                      )}
                    </div>
                  </div>
                ) : null,
              )}
            </div>

            <div className="tl-row tl-row-music">
              {episode.music ? (
                <div className="tl-block music" style={{left: 0, width}}>
                  <span>♪ {episode.music.split('/').pop()} · lặp suốt video</span>
                </div>
              ) : (
                <span className="tl-empty">Chưa có nhạc nền — chọn ở tab “Tập video”</span>
              )}
            </div>

            <div className="tl-playhead" style={{left: currentSec * pps}}>
              <div className="tl-playhead-cap" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ===== Inspector =====

const MediaSelect: React.FC<{
  label: string;
  value?: string;
  options: string[];
  emptyLabel?: string;
  onChange: (value: string | undefined) => void;
}> = ({label, value, options, emptyLabel = '— Không có —', onChange}) => {
  const list = Array.from(new Set([...(value ? [value] : []), ...options]));
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">{emptyLabel}</option>
        {list.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
};

const TextField: React.FC<{
  label: string;
  value: string;
  multiline?: boolean;
  rows?: number;
} & {onChange: (value: string) => void}> = ({label, value, multiline, rows = 3, onChange}) => (
  <label className="field">
    <span>{label}</span>
    {multiline ? (
      <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
    ) : (
      <input type="text" value={value} onChange={(e) => onChange(e.target.value)} />
    )}
  </label>
);

type InspectorProps = {
  episode: Episode;
  sceneIndex: number;
  media: Media;
  onPatchScene: (index: number, patch: Record<string, unknown>) => void;
  onPatchEpisode: (patch: Partial<Episode>) => void;
};

const Inspector: React.FC<InspectorProps> = ({episode, sceneIndex, media, onPatchScene, onPatchEpisode}) => {
  const [tab, setTab] = useState<'scene' | 'episode'>('scene');
  const scene = episode.scenes[sceneIndex] as AnyScene | undefined;

  const patch = (value: Record<string, unknown>) => onPatchScene(sceneIndex, value);
  const publish = episode.publish ?? {};

  return (
    <div className="inspector-inner">
      <div className="tabs">
        <button className={tab === 'scene' ? 'tab active' : 'tab'} onClick={() => setTab('scene')}>
          Cảnh {sceneIndex + 1}
        </button>
        <button className={tab === 'episode' ? 'tab active' : 'tab'} onClick={() => setTab('episode')}>
          Tập video
        </button>
      </div>

      {tab === 'scene' && scene ? (
        <div className="fields">
          <div className="inspector-head">
            <span className="badge" style={{borderColor: SCENE_COLORS[scene.type], color: SCENE_COLORS[scene.type]}}>
              {SCENE_LABELS[scene.type]}
            </span>
          </div>

          {(scene.type === 'hook' || scene.type === 'title') && (
            <>
              <TextField label="Nhãn tập" value={scene.episodeLabel ?? ''} onChange={(v) => patch({episodeLabel: v})} />
              <TextField label="Tiêu đề" value={scene.title ?? ''} multiline rows={2} onChange={(v) => patch({title: v})} />
              <TextField label="Phụ đề" value={scene.subtitle ?? ''} multiline rows={2} onChange={(v) => patch({subtitle: v})} />
            </>
          )}

          {scene.type === 'story' && (
            <>
              <TextField label="Nhãn nhỏ (kicker)" value={scene.kicker ?? ''} onChange={(v) => patch({kicker: v})} />
              <TextField
                label="Phụ đề (mỗi dòng một câu)"
                value={(scene.captions ?? []).join('\n')}
                multiline
                rows={5}
                onChange={(v) => patch({captions: v.split('\n')})}
              />
            </>
          )}

          {scene.type === 'dish' && (
            <>
              <TextField label="Nhãn nhỏ (kicker)" value={scene.kicker ?? ''} onChange={(v) => patch({kicker: v})} />
              <TextField label="Tên món" value={scene.title ?? ''} multiline rows={2} onChange={(v) => patch({title: v})} />
              <TextField
                label="Phụ đề (mỗi dòng một câu)"
                value={(scene.captions ?? []).join('\n')}
                multiline
                rows={5}
                onChange={(v) => patch({captions: v.split('\n')})}
              />
            </>
          )}

          {scene.type === 'quote' && (
            <>
              <TextField label="Câu trích dẫn" value={scene.text ?? ''} multiline rows={3} onChange={(v) => patch({text: v})} />
              <TextField label="Tác giả" value={scene.author ?? ''} onChange={(v) => patch({author: v})} />
            </>
          )}

          {scene.type === 'outro' && (
            <>
              <TextField label="Tiêu đề" value={scene.title ?? ''} multiline rows={2} onChange={(v) => patch({title: v})} />
              <TextField label="Lời nhắn" value={scene.message ?? ''} multiline rows={3} onChange={(v) => patch({message: v})} />
              <TextField label="Nút bấm" value={scene.buttonLabel ?? ''} onChange={(v) => patch({buttonLabel: v})} />
              <TextField label="Tên kênh (@handle)" value={scene.handle ?? ''} onChange={(v) => patch({handle: v})} />
            </>
          )}

          <div className="divider" />

          <label className="field">
            <span>Thời lượng (giây)</span>
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={scene.durationInSeconds}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (Number.isFinite(next) && next > 0) patch({durationInSeconds: next});
              }}
            />
          </label>

          <MediaSelect
            label="Ảnh nền"
            value={scene.image}
            options={media.images}
            onChange={(v) => patch({image: v})}
          />
          <MediaSelect
            label="Video nền (chạy im lặng)"
            value={scene.video}
            options={media.videos}
            onChange={(v) => patch({video: v})}
          />
          <MediaSelect
            label="Giọng đọc của cảnh"
            value={scene.voiceover}
            options={media.audio}
            onChange={(v) => patch({voiceover: v})}
          />
        </div>
      ) : null}

      {tab === 'episode' ? (
        <div className="fields">
          <TextField label="Tên kênh" value={episode.channel} onChange={(v) => onPatchEpisode({channel: v})} />
          <TextField label="Nhãn thương hiệu" value={episode.brandTag} onChange={(v) => onPatchEpisode({brandTag: v})} />

          <label className="field">
            <span>Khung hình</span>
            <select
              value={`${episode.width}x${episode.height}`}
              onChange={(e) => {
                const [w, h] = e.target.value.split('x').map(Number);
                onPatchEpisode({width: w, height: h});
              }}
            >
              <option value={`${episode.width}x${episode.height}`}>
                Hiện tại: {episode.width}×{episode.height}
              </option>
              <option value="1920x1080">Ngang 16:9 · 1920×1080</option>
              <option value="1080x1920">Dọc 9:16 · 1080×1920</option>
            </select>
          </label>

          <MediaSelect
            label="Nhạc nền"
            value={episode.music}
            options={media.music}
            onChange={(v) => onPatchEpisode({music: v})}
          />

          <label className="field">
            <span>Phong cách (màu video)</span>
            <select
              value={episode.style ?? 'song-nuoc'}
              onChange={(e) => onPatchEpisode({style: e.target.value as Episode['style']})}
            >
              {STYLE_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name} — {p.description}
                </option>
              ))}
            </select>
          </label>
          <div className="style-swatches">
            {STYLE_PRESETS.map((p) => (
              <button
                key={p.key}
                className={`style-chip${(episode.style ?? 'song-nuoc') === p.key ? ' active' : ''}`}
                title={`${p.name} — ${p.description}`}
                onClick={() => onPatchEpisode({style: p.key})}
              >
                <span style={{background: p.colors.ink}} />
                <span style={{background: p.colors.gold}} />
                <span style={{background: p.colors.goldSoft}} />
                <span style={{background: p.colors.cream}} />
                <em>{p.name}</em>
              </button>
            ))}
          </div>

          <div className="divider" />
          <div className="section-title">Đăng YouTube</div>

          <TextField
            label="Tiêu đề video"
            value={publish.title ?? ''}
            onChange={(v) => onPatchEpisode({publish: {...publish, title: v}})}
          />
          <TextField
            label="Mô tả"
            value={publish.description ?? ''}
            multiline
            rows={5}
            onChange={(v) => onPatchEpisode({publish: {...publish, description: v}})}
          />
          <TextField
            label="Thẻ (phân cách bằng dấu phẩy)"
            value={(publish.tags ?? []).join(', ')}
            onChange={(v) =>
              onPatchEpisode({
                publish: {
                  ...publish,
                  tags: v
                    .split(',')
                    .map((t) => t.trim())
                    .filter((t) => t.length > 0),
                },
              })
            }
          />
          <label className="field">
            <span>Chế độ riêng tư</span>
            <select
              value={publish.privacyStatus ?? 'private'}
              onChange={(e) =>
                onPatchEpisode({
                  publish: {...publish, privacyStatus: e.target.value as 'private' | 'unlisted' | 'public'},
                })
              }
            >
              <option value="private">Riêng tư (private)</option>
              <option value="unlisted">Không công khai (unlisted)</option>
              <option value="public">Công khai (public)</option>
            </select>
          </label>
          <TextField
            label="Mã danh mục YouTube"
            value={publish.categoryId ?? '22'}
            onChange={(v) => onPatchEpisode({publish: {...publish, categoryId: v}})}
          />
        </div>
      ) : null}
    </div>
  );
};

// ===== Studio =====

export const Studio: React.FC = () => {
  const [list, setList] = useState<Summary[]>([]);
  const [media, setMedia] = useState<Media>({images: [], videos: [], audio: [], music: []});
  const [id, setId] = useState<string | null>(null);
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [hasVideo, setHasVideo] = useState(false);
  const [youtubeReady, setYoutubeReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState(0);
  const [frame, setFrame] = useState(0);
  const [voice, setVoice] = useState('Thục Đoan');
  const [toast, setToast] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [newTitle, setNewTitle] = useState('Tập mới');
  const [newTemplate, setNewTemplate] = useState('long-dish');
  const [scriptTopic, setScriptTopic] = useState('');
  const [scriptBusy, setScriptBusy] = useState(false);
  const [sideTab, setSideTab] = useState<'episodes' | 'library'>('episodes');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'images' | 'videos' | 'audio'>('all');
  const [bottomH, setBottomH] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('stuflow-bottom'));
      if (Number.isFinite(saved) && saved > 0) return Math.min(520, Math.max(180, saved));
    } catch {
      // dùng mặc định
    }
    return 300;
  });
  const [panelW, setPanelW] = useState<{left: number; right: number}>(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem('stuflow-panels') || 'null');
      if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.right)) {
        return {left: Math.min(460, Math.max(180, saved.left)), right: Math.min(560, Math.max(240, saved.right))};
      }
    } catch {
      // dùng mặc định
    }
    return {left: 250, right: 340};
  });

  const playerRef = useRef<PlayerRef>(null);
  const dirtyRef = useRef(false);
  const episodeRef = useRef<Episode | null>(null);
  const idRef = useRef<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  idRef.current = id;
  episodeRef.current = episode;

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  };

  const loadList = async () => {
    const data = await api<{episodes: Summary[]}>('/api/episodes');
    setList(data.episodes);
    if (!idRef.current && data.episodes.length > 0) setId(data.episodes[0].id);
  };

  const loadDetail = async (initial: boolean) => {
    const currentId = idRef.current;
    if (!currentId) return;
    const data = await api<Detail>(`/api/episodes/${currentId}`);
    if (idRef.current !== currentId) return;
    setStatus(data.status);
    setHasVideo(data.hasVideo);
    setYoutubeReady(data.youtubeReady);
    if (initial || !dirtyRef.current) {
      if (initial || JSON.stringify(data.episode) !== JSON.stringify(episodeRef.current)) {
        setEpisode(data.episode);
        episodeRef.current = data.episode;
      }
      if (initial) {
        dirtyRef.current = false;
        setDirty(false);
        setSelected(0);
        setFrame(0);
      }
    }
  };

  useEffect(() => {
    loadList().catch((e) => showToast((e as Error).message));
    api<Media>('/api/media')
      .then(setMedia)
      .catch(() => undefined);
    api<{templates: Template[]}>('/api/templates')
      .then((data) => {
        setTemplates(data.templates);
        if (data.templates.length > 0 && !data.templates.some((t) => t.key === 'long-dish')) {
          setNewTemplate(data.templates[0].key);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setDirty(false);
    dirtyRef.current = false;
    setSelected(0);
    setFrame(0);
    const run = async (initial: boolean) => {
      try {
        if (!cancelled) await loadDetail(initial);
        if (!cancelled) await loadList();
      } catch {
        // Bỏ qua lỗi tạm thời khi server bận.
      }
    };
    run(true);
    const timer = window.setInterval(() => run(false), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [id]);

  // Con trỏ timeline chạy theo Player.
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const onFrame = (event: {detail: {frame: number}}) => setFrame(event.detail.frame);
    player.addEventListener('frameupdate', onFrame);
    return () => player.removeEventListener('frameupdate', onFrame);
  }, [id, episode !== null]);

  const duration = useMemo(() => (episode ? episodeDurationInFrames(episode) : 1), [episode]);

  const seekToTime = (sec: number) => {
    if (!episode) return;
    const next = Math.max(0, Math.min(duration - 1, Math.round(sec * episode.fps)));
    playerRef.current?.seekTo(next);
    setFrame(next);
  };

  const patchScene = (index: number, patch: Record<string, unknown>) => {
    setEpisode((prev) => {
      if (!prev) return prev;
      const scenes = prev.scenes.map((scene, i) => (i === index ? ({...scene, ...patch} as SceneData) : scene));
      return {...prev, scenes};
    });
    dirtyRef.current = true;
    setDirty(true);
  };

  const patchEpisode = (patch: Partial<Episode>) => {
    setEpisode((prev) => (prev ? {...prev, ...patch} : prev));
    dirtyRef.current = true;
    setDirty(true);
  };

  const reorderScene = (from: number, to: number) => {
    setEpisode((prev) => {
      if (!prev || from === to) return prev;
      const scenes = [...prev.scenes];
      const [moved] = scenes.splice(from, 1);
      scenes.splice(to, 0, moved);
      return {...prev, scenes};
    });
    setSelected(to);
    dirtyRef.current = true;
    setDirty(true);
  };

  const dropMedia = (index: number, drop: MediaDrop) => {
    patchScene(index, {[drop.field]: drop.value});
    setSelected(index);
    const label = drop.field === 'image' ? 'ảnh nền' : drop.field === 'video' ? 'video nền' : 'giọng đọc';
    showToast(`Đã gán ${label} cho cảnh ${index + 1}. Lưu để áp dụng.`);
  };

  const startPanelResize = (side: 'left' | 'right', e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const start = panelW;
    const move = (ev: PointerEvent) => {
      const delta = ev.clientX - startX;
      const next =
        side === 'left'
          ? {...start, left: Math.min(460, Math.max(180, start.left + delta))}
          : {...start, right: Math.min(560, Math.max(240, start.right - delta))};
      setPanelW(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setPanelW((cur) => {
        try {
          window.localStorage.setItem('stuflow-panels', JSON.stringify(cur));
        } catch {
          // bỏ qua
        }
        return cur;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startBottomResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = bottomH;
    const move = (ev: PointerEvent) => {
      const delta = startY - ev.clientY;
      const next = Math.min(520, Math.max(180, startH + delta));
      setBottomH(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setBottomH((cur) => {
        try {
          window.localStorage.setItem('stuflow-bottom', String(cur));
        } catch {
          // bỏ qua
        }
        return cur;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const generateScript = async () => {
    if (!id) return;
    if (!scriptTopic.trim()) {
      showToast('Nhập tên món hoặc chủ đề trước.');
      return;
    }
    if (dirty && !window.confirm('Kịch bản mới sẽ thay toàn bộ cảnh hiện tại và bỏ thay đổi chưa lưu. Tiếp tục?')) return;
    setScriptBusy(true);
    try {
      const data = await api<{episode: Episode; status: Status}>(`/api/episodes/${id}/script/generate`, {
        method: 'POST',
        body: JSON.stringify({topic: scriptTopic.trim()}),
      });
      dirtyRef.current = false;
      setDirty(false);
      setEpisode(data.episode);
      episodeRef.current = data.episode;
      setStatus(data.status);
      setSelected(0);
      setFrame(0);
      playerRef.current?.seekTo(0);
      showToast('Đã soạn kịch bản bằng AI. Xem lại, sửa nếu cần rồi duyệt kịch bản.');
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setScriptBusy(false);
    }
  };

  const createEpisode = async () => {
    if (dirty && !window.confirm('Có thay đổi chưa lưu. Vẫn tạo tập mới?')) return;
    setBusyAction('new');
    try {
      const data = await api<{id: string}>('/api/episodes', {
        method: 'POST',
        body: JSON.stringify({title: newTitle.trim() || 'Tập mới', template: newTemplate}),
      });
      dirtyRef.current = false;
      setShowNew(false);
      setNewTitle('Tập mới');
      await loadList();
      setId(data.id);
      showToast(`Đã tạo ${data.id}. Sửa kịch bản rồi lưu.`);
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const save = async () => {
    if (!id || !episode) return;
    setBusyAction('save');
    try {
      const clean: Episode = {
        ...episode,
        scenes: episode.scenes.map((scene) => {
          const copy = {...scene} as AnyScene;
          if (Array.isArray(copy.captions)) {
            copy.captions = copy.captions.filter((line: string) => line.trim() !== '');
          }
          return copy as SceneData;
        }),
      };
      const data = await api<{status: Status}>(`/api/episodes/${id}`, {
        method: 'PUT',
        body: JSON.stringify({episode: clean}),
      });
      setEpisode(clean);
      episodeRef.current = clean;
      dirtyRef.current = false;
      setDirty(false);
      setStatus(data.status);
      showToast('Đã lưu kịch bản. Cần duyệt lại trước khi render.');
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const revert = async () => {
    try {
      dirtyRef.current = false;
      await loadDetail(true);
      showToast('Đã hoàn tác thay đổi chưa lưu.');
    } catch (e) {
      showToast((e as Error).message);
    }
  };

  const post = async (action: string, body: Record<string, unknown>, message: string) => {
    if (!id) return;
    setBusyAction(action);
    try {
      const data = await api<{status?: Status}>(`/api/episodes/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (data.status) setStatus(data.status);
      showToast(message);
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const isRendering = status?.video === 'rendering';
  const isTtsRunning = status?.tts === 'running';
  const isUploading = status?.upload === 'uploading';
  const locked = dirty || isRendering || isUploading;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">ST</span>
          <div>
            <div className="brand-name">
              Stuflow<span>Tube</span>
            </div>
            <div className="brand-sub">Ẩm Thực Miền Sông Nước · kênh sông nước miền Tây</div>
          </div>
        </div>

        <div className="topbar-actions">
          {dirty ? <span className="pill warn">Có thay đổi chưa lưu</span> : null}
          <button onClick={revert} disabled={!dirty || isRendering || busyAction === 'save'}>
            Hoàn tác
          </button>
          <button className="primary" onClick={save} disabled={!dirty || isRendering || busyAction === 'save'}>
            {busyAction === 'save' ? 'Đang lưu...' : 'Lưu thay đổi'}
          </button>
          <span className={youtubeReady ? 'yt-state ok' : 'yt-state'}>
            {youtubeReady ? 'YouTube đã kết nối' : 'YouTube chưa kết nối'}
          </span>
        </div>
      </header>

      <div
        className="layout"
        style={{gridTemplateColumns: `${panelW.left}px 6px minmax(0, 1fr) 6px ${panelW.right}px`}}
      >
        <aside className="sidebar">
          <div className="side-tabs">
            <button
              className={`side-tab${sideTab === 'episodes' ? ' active' : ''}`}
              onClick={() => setSideTab('episodes')}
            >
              Tập
            </button>
            <button
              className={`side-tab${sideTab === 'library' ? ' active' : ''}`}
              onClick={() => setSideTab('library')}
            >
              Thư viện
            </button>
          </div>

          {sideTab === 'episodes' ? (
            <>
              <div className="side-head">
                <div className="side-title">Danh sách tập</div>
                <button className="new-ep" disabled={busyAction === 'new'} onClick={() => setShowNew(true)} title="Thêm tập mới">
                  ＋ Tập mới
                </button>
              </div>
              {list.length === 0 ? <div className="empty small">Chưa có tập nào.</div> : null}
              {list.map((item) => (
                <button
                  key={item.id}
                  className={`ep-item${item.id === id ? ' active' : ''}`}
                  onClick={() => {
                    if (item.id !== id) setId(item.id);
                  }}
                >
                  <span className="ep-id">{item.id}</span>
                  <span className="ep-title">{item.title}</span>
                  <span className="ep-dots">
                    <i className={item.status.script === 'approved' ? 'dot ok' : 'dot'} title="Kịch bản" />
                    <i
                      className={
                        item.status.video === 'approved'
                          ? 'dot ok'
                          : item.status.video === 'ready' || item.status.video === 'rendering'
                            ? 'dot warn'
                            : 'dot'
                      }
                      title="Video"
                    />
                    <i className={item.status.upload === 'done' ? 'dot ok' : 'dot'} title="Upload" />
                  </span>
                </button>
              ))}
            </>
          ) : (
            <>
              <div className="lib-filters">
                {(
                  [
                    ['all', 'Tất cả'],
                    ['images', 'Ảnh'],
                    ['videos', 'Video'],
                    ['audio', 'Âm thanh'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    className={`lib-filter${mediaFilter === key ? ' active' : ''}`}
                    onClick={() => setMediaFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="hint">Kéo file vào khung xem hoặc khối cảnh. Bấm để gán cho cảnh đang chọn.</div>
              <div className="lib-grid">
                {(mediaFilter === 'all' || mediaFilter === 'images') &&
                  media.images.map((value) => (
                    <div
                      key={`i-${value}`}
                      className="media-chip img"
                      draggable
                      title={value}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(MEDIA_MIME, JSON.stringify({field: 'image', value} satisfies MediaDrop));
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => dropMedia(Math.min(selected, (episode?.scenes.length ?? 1) - 1), {field: 'image', value})}
                    >
                      <img src={`/media/${value}`} alt="" draggable={false} />
                      <span>{value.split('/').pop()}</span>
                    </div>
                  ))}
                {(mediaFilter === 'all' || mediaFilter === 'videos') &&
                  media.videos.map((value) => (
                    <div
                      key={`v-${value}`}
                      className="media-chip img"
                      draggable
                      title={value}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(MEDIA_MIME, JSON.stringify({field: 'video', value} satisfies MediaDrop));
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => dropMedia(Math.min(selected, (episode?.scenes.length ?? 1) - 1), {field: 'video', value})}
                    >
                      <video src={`/media/${value}`} muted preload="metadata" />
                      <span>🎬 {value.split('/').pop()}</span>
                    </div>
                  ))}
                {(mediaFilter === 'all' || mediaFilter === 'audio') &&
                  media.audio.map((value) => (
                    <div
                      key={`a-${value}`}
                      className="media-chip text"
                      draggable
                      title={value}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(MEDIA_MIME, JSON.stringify({field: 'voiceover', value} satisfies MediaDrop));
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => dropMedia(Math.min(selected, (episode?.scenes.length ?? 1) - 1), {field: 'voiceover', value})}
                    >
                      ♪ {value.split('/').pop()}
                    </div>
                  ))}
                {media.images.length + media.videos.length + media.audio.length === 0 ? (
                  <div className="hint">Chưa có file media trong public/.</div>
                ) : null}
              </div>
            </>
          )}
        </aside>

        <div className="resizer" onPointerDown={(e) => startPanelResize('left', e)} title="Kéo để đổi kích thước" />

        <main className="center">
          {episode && status ? (
            <div className="preview-area">
              <div
                className={`preview-wrap${episode.width < episode.height ? ' portrait' : ''}`}
                style={{aspectRatio: `${episode.width} / ${episode.height}`}}
                onDragOver={(e) => {
                  if (Array.from(e.dataTransfer.types).includes(MEDIA_MIME)) e.preventDefault();
                }}
                onDrop={(e) => {
                  const raw = e.dataTransfer.getData(MEDIA_MIME);
                  if (!raw) return;
                  e.preventDefault();
                  try {
                    dropMedia(Math.min(selected, episode.scenes.length - 1), JSON.parse(raw) as MediaDrop);
                  } catch {
                    // bỏ qua
                  }
                }}
              >
                <Player
                  key={id ?? 'player'}
                  ref={playerRef}
                  component={EpisodeVideo}
                  inputProps={{episode}}
                  durationInFrames={duration}
                  fps={episode.fps || 30}
                  compositionWidth={episode.width}
                  compositionHeight={episode.height}
                  controls
                  loop
                  style={{width: '100%', height: '100%'}}
                />
              </div>
            </div>
          ) : (
            <div className="empty">Chọn một tập ở cột bên trái.</div>
          )}
        </main>

        <div className="resizer" onPointerDown={(e) => startPanelResize('right', e)} title="Kéo để đổi kích thước" />

        <aside className="inspector">
          {episode ? (
            <Inspector
              episode={episode}
              sceneIndex={Math.min(selected, episode.scenes.length - 1)}
              media={media}
              onPatchScene={patchScene}
              onPatchEpisode={patchEpisode}
            />
          ) : null}
        </aside>
      </div>

      {episode && status ? (
        <>
          <div className="h-resizer" onPointerDown={(e) => startBottomResize(e)} title="Kéo để đổi kích thước timeline" />
          <div className="bottom-area" style={{height: bottomH}}>
            <Timeline
              episode={episode}
              frame={frame}
              selected={selected}
              onSelect={setSelected}
              onSeek={seekToTime}
              onResizeScene={(index, seconds) => patchScene(index, {durationInSeconds: seconds})}
              onReorderScene={reorderScene}
              onDropMedia={dropMedia}
            />

            <section className="actions">
              {/* Bước 1: kịch bản */}
              <div className="action-row">
                <div className="action-info">
                  <div className="step-line">
                    <span className={`step-num ${status.script === 'approved' ? 'done' : 'active'}`}>1</span>
                    <strong>Kịch bản</strong>
                    <span className={`state s-${status.script}`}>{status.script === 'approved' ? 'Đã duyệt' : status.script === 'rejected' ? 'Bị trả lại' : 'Chờ duyệt'}</span>
                  </div>
                  {dirty ? <div className="hint">Lưu thay đổi trước khi duyệt.</div> : null}
                  <div className="ai-row">
                    <input
                      type="text"
                      placeholder="Tên món, ví dụ: Canh chua cá linh bông điển điển"
                      value={scriptTopic}
                      disabled={scriptBusy || isRendering}
                      onChange={(e) => setScriptTopic(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !scriptBusy) generateScript();
                      }}
                    />
                    <button
                      className="ai-btn"
                      disabled={scriptBusy || isRendering || isUploading || status.upload === 'done' || !scriptTopic.trim()}
                      onClick={generateScript}
                    >
                      {scriptBusy ? 'Đang soạn...' : 'Soạn kịch bản bằng AI'}
                    </button>
                  </div>
                  <div className="hint">
                    AI (Groq) viết đủ các cảnh: mở đầu, thu hái, sơ chế, nấu ăn, thưởng thức, kết. Kịch bản mới thay thế toàn bộ cảnh hiện tại.
                  </div>
                </div>
                <div className="action-btns">
                  {status.script !== 'approved' ? (
                    <button
                      className="primary"
                      disabled={locked || busyAction === 'script'}
                      onClick={() => post('script', {decision: 'approve'}, 'Đã duyệt kịch bản. Có thể tạo giọng và render.')}
                    >
                      Duyệt kịch bản
                    </button>
                  ) : (
                    <button
                      className="danger"
                      disabled={locked || busyAction === 'script'}
                      onClick={() => post('script', {decision: 'reject'}, 'Đã trả lại kịch bản.')}
                    >
                      Trả lại kịch bản
                    </button>
                  )}
                </div>
              </div>

              {/* Bước 2: giọng đọc */}
              <div className="action-row">
                <div className="action-info">
                  <div className="step-line">
                    <span className={`step-num ${status.tts === 'done' ? 'done' : status.tts === 'running' ? 'active' : ''}`}>2</span>
                    <strong>Giọng đọc miền Tây</strong>
                    <span className={`state s-${status.tts}`}>
                      {status.tts === 'running' ? 'Đang đọc...' : status.tts === 'error' ? 'Lỗi' : status.tts === 'done' ? 'Đã tạo' : 'Chưa tạo'}
                    </span>
                  </div>
                  <div className="hint">
                    Tạo lại giọng cho tất cả cảnh. Script tự nới thời lượng cảnh cho vừa giọng.
                  </div>
                  {status.tts === 'running' || status.tts === 'error' ? (
                    <div className="log">{status.ttsLog || 'Đang chạy...'}</div>
                  ) : null}
                </div>
                <div className="action-btns">
                  <select value={voice} onChange={(e) => setVoice(e.target.value)} disabled={isTtsRunning}>
                    {VOICES.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={locked || !status.script || status.script !== 'approved' || isTtsRunning || status.upload === 'done'}
                    onClick={() => post('tts', {voice, speed: 0.95}, 'Đã bắt đầu tạo giọng đọc. Chờ vài phút.')}
                  >
                    {isTtsRunning ? 'Đang tạo giọng...' : 'Tạo giọng đọc'}
                  </button>
                </div>
              </div>

              {/* Bước 3: render */}
              <div className="action-row">
                <div className="action-info">
                  <div className="step-line">
                    <span className={`step-num ${status.video === 'approved' || status.video === 'ready' ? 'done' : status.video === 'rendering' ? 'active' : ''}`}>3</span>
                    <strong>Render video</strong>
                    <span className={`state s-${status.video}`}>
                      {status.video === 'rendering'
                        ? status.renderStage === 'render'
                          ? `Đang render ${status.renderProgress ?? 0}%`
                          : status.renderStage ?? 'Đang chuẩn bị...'
                        : status.video === 'ready'
                          ? 'Chờ duyệt video'
                          : status.video === 'approved'
                            ? 'Đã duyệt'
                            : status.video === 'rejected'
                              ? 'Bị trả lại'
                              : 'Chưa render'}
                    </span>
                  </div>
                  {isRendering ? (
                    <div className="progress">
                      <div className="progress-bar" style={{width: `${status.renderProgress ?? 0}%`}} />
                    </div>
                  ) : null}
                  {status.error ? <div className="error">{status.error}</div> : null}
                  {hasVideo && status.video !== 'rendering' ? (
                    <div className="hint">
                      <a href={`/episodes/${id}/video.mp4`} target="_blank" rel="noreferrer">
                        Mở file output.mp4
                      </a>
                    </div>
                  ) : null}
                </div>
                <div className="action-btns">
                  {isRendering ? (
                    <button className="danger" disabled={busyAction === 'render/cancel'} onClick={() => post('render/cancel', {}, 'Đã yêu cầu huỷ render.')}>
                      Huỷ render
                    </button>
                  ) : (
                    <button
                      className="primary"
                      disabled={locked || status.script !== 'approved' || status.tts === 'running' || status.upload === 'done'}
                      onClick={() => post('render', {}, 'Đã bắt đầu render.')}
                    >
                      Render video
                    </button>
                  )}
                  {status.video === 'ready' || status.video === 'rejected' ? (
                    <button
                      className="ok"
                      disabled={locked || busyAction === 'video'}
                      onClick={() => post('video', {decision: 'approve'}, 'Đã duyệt video.')}
                    >
                      Duyệt video
                    </button>
                  ) : null}
                  {status.video === 'ready' ? (
                    <button
                      className="danger"
                      disabled={locked || busyAction === 'video'}
                      onClick={() => post('video', {decision: 'reject'}, 'Đã trả lại video.')}
                    >
                      Trả lại video
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Bước 4: upload */}
              <div className="action-row">
                <div className="action-info">
                  <div className="step-line">
                    <span className={`step-num ${status.upload === 'done' ? 'done' : status.upload === 'uploading' ? 'active' : ''}`}>4</span>
                    <strong>Upload YouTube</strong>
                    <span className={`state s-${status.upload}`}>
                      {status.upload === 'uploading'
                        ? 'Đang upload...'
                        : status.upload === 'done'
                          ? 'Đã đăng'
                          : status.upload === 'error'
                            ? 'Lỗi'
                            : 'Chờ duyệt video'}
                    </span>
                  </div>
                  {status.video === 'approved' ? (
                    <div className="hint">
                      Chế độ đăng: <b>{episode.publish?.privacyStatus ?? 'private'}</b> (đổi ở tab “Tập video”).
                    </div>
                  ) : (
                    <div className="hint">Cần duyệt video và kết nối YouTube trước.</div>
                  )}
                  {status.upload === 'done' && status.videoUrl ? (
                    <div className="hint">
                      <a href={status.videoUrl} target="_blank" rel="noreferrer">
                        {status.videoUrl}
                      </a>
                    </div>
                  ) : null}
                  {status.upload === 'error' && status.error ? <div className="error">{status.error}</div> : null}
                </div>
                <div className="action-btns">
                  <button
                    className="primary"
                    disabled={status.video !== 'approved' || status.upload === 'uploading' || status.upload === 'done' || !youtubeReady || dirty}
                    onClick={() => post('upload', {}, 'Đã bắt đầu upload YouTube.')}
                  >
                    {isUploading ? 'Đang upload...' : 'Upload YouTube'}
                  </button>
                </div>
              </div>
            </section>
          </div>
        </>
      ) : null}

      {showNew ? (
        <div className="modal-back" onClick={() => setShowNew(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <strong>Tập mới</strong>
              <button onClick={() => setShowNew(false)} title="Đóng">
                ✕
              </button>
            </div>
            <label className="field">
              <span>Tên món / tên tập</span>
              <input
                type="text"
                value={newTitle}
                autoFocus
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </label>
            <div className="section-title">Chọn mẫu video</div>
            <div className="tpl-list">
              {templates.map((tpl) => (
                <button
                  key={tpl.key}
                  className={`tpl-item${newTemplate === tpl.key ? ' active' : ''}`}
                  onClick={() => setNewTemplate(tpl.key)}
                >
                  <strong>{tpl.name}</strong>
                  <span>{tpl.description}</span>
                  <em>
                    Phong cách: {STYLE_PRESETS.find((p) => p.key === tpl.style)?.name ?? tpl.style}
                  </em>
                </button>
              ))}
            </div>
            <div className="modal-foot">
              <button onClick={() => setShowNew(false)}>Huỷ</button>
              <button className="primary" disabled={busyAction === 'new'} onClick={createEpisode}>
                {busyAction === 'new' ? 'Đang tạo...' : 'Tạo tập'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
};
