import type {StyleKey} from './styles';

export type SceneType = 'hook' | 'title' | 'story' | 'dish' | 'quote' | 'outro';

type SceneBase = {
  /** Thời lượng cảnh, tính bằng giây. */
  durationInSeconds: number;
  /** Ảnh nền, nằm trong thư mục public/images. */
  image?: string;
  /** Video quay, nằm trong thư mục public/videos. Video chạy im lặng. Nên dài hơn cảnh. */
  video?: string;
  /** Giọng đọc cho cảnh này, nằm trong thư mục public/audio. Không bắt buộc. */
  voiceover?: string;
};

export type HookSceneData = SceneBase & {
  type: 'hook';
  episodeLabel: string;
  title: string;
  subtitle: string;
};

export type TitleSceneData = SceneBase & {
  type: 'title';
  title: string;
  subtitle: string;
  episodeLabel: string;
};

export type StorySceneData = SceneBase & {
  type: 'story';
  /** Nhãn nhỏ ở trên, không bắt buộc. Ví dụ: "Bến sông sớm mai". */
  kicker?: string;
  captions: string[];
};

export type DishSceneData = SceneBase & {
  type: 'dish';
  kicker: string;
  title: string;
  captions: string[];
};

export type QuoteSceneData = SceneBase & {
  type: 'quote';
  text: string;
  author: string;
};

export type OutroSceneData = SceneBase & {
  type: 'outro';
  title: string;
  message: string;
  buttonLabel: string;
  handle: string;
};

export type SceneData =
  | HookSceneData
  | TitleSceneData
  | StorySceneData
  | DishSceneData
  | QuoteSceneData
  | OutroSceneData;

export type Episode = {
  channel: string;
  brandTag: string;
  fps: number;
  width: number;
  height: number;
  /** Nhạc nền chạy suốt video, nằm trong public/audio. Không bắt buộc. */
  music?: string;
  /** Phong cách màu của video. Mặc định 'song-nuoc'. */
  style?: StyleKey;
  /** Thông tin đăng YouTube. Không bắt buộc. */
  publish?: {
    title?: string;
    description?: string;
    tags?: string[];
    /** private (mặc định) | unlisted | public */
    privacyStatus?: 'private' | 'unlisted' | 'public';
    /** Mặc định 22 = People & Blogs */
    categoryId?: string;
  };
  scenes: SceneData[];
};
