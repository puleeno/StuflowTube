import type {Episode} from '../types';

/** Video dọc 9:16 cho YouTube Shorts, TikTok, Reels. Cùng cấu trúc với episode.ts. */
export const shortEpisode: Episode = {
  channel: 'Ẩm Thực Miền Sông Nước',
  brandTag: 'Ẩm thực miền Tây',
  fps: 30,
  width: 1080,
  height: 1920,
  // music: 'audio/nhac-nen.mp3',
  scenes: [
    {
      type: 'hook',
      episodeLabel: 'Tập 01',
      title: 'Món canh chỉ miền Tây mới có',
      subtitle: 'Canh chua cá linh bông điên điển',
      image: 'images/canh-chua.png',
      durationInSeconds: 5,
    },
    {
      type: 'dish',
      kicker: 'Món ngon mùa nước nổi',
      title: 'Canh chua cá linh',
      captions: [
        'Mùa nước nổi, cá linh về nhiều.',
        'Bông điên điển nở vàng cả bờ sông.',
        'Nấu với me, cà chua và rau om.',
        'Chua thanh, ngọt cá, bùi bông.',
      ],
      image: 'images/canh-chua.png',
      durationInSeconds: 9,
    },
    {
      type: 'dish',
      kicker: 'Ăn kèm một món',
      title: 'Bánh xèo giòn rụm',
      captions: [
        'Bánh xèo to bằng cái mâm.',
        'Đổ trên lửa rơm cho giòn.',
        'Cuốn rau rừng, chấm nước mắm chua ngọt.',
      ],
      image: 'images/banh-xeo.png',
      durationInSeconds: 8,
    },
    {
      type: 'outro',
      title: 'Bạn thích món nào hơn?',
      message: 'Bình luận cho mình biết. Đăng ký để xem tập tiếp theo.',
      buttonLabel: 'Đăng ký kênh',
      handle: '@amthucsongnuoc',
      image: 'images/cho-noi.png',
      durationInSeconds: 5,
    },
  ],
};
