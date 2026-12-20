import type {Episode} from '../types';

/**
 * Nội dung một tập video (khung ngang 16:9). Sửa file này để làm tập mới.
 *
 * - Ảnh: public/images/...   (scene.image)
 * - Video quay: public/videos/... (scene.video). Video chạy im lặng, nên dài hơn cảnh.
 * - Giọng đọc: public/audio/... (scene.voiceover). Không bắt buộc.
 * - Nhạc nền: public/audio/... (music). Không bắt buộc.
 *
 * Loại cảnh: hook (mở đầu), title (tiêu đề), story (kể chuyện),
 * dish (món ăn), quote (trích dẫn), outro (kết).
 */
export const demoEpisode: Episode = {
  channel: 'Ẩm Thực Miền Sông Nước',
  brandTag: 'Ẩm thực miền Tây',
  fps: 30,
  width: 1920,
  height: 1080,
  // music: 'audio/nhac-nen.mp3',
  scenes: [
    {
      type: 'hook',
      episodeLabel: 'Tập 01',
      title: 'Chợ nổi Cái Răng, chợ họp từ lúc trời chưa sáng',
      subtitle: 'Một ngày ăn uống trên sông nước miền Tây',
      image: 'images/cho-noi.png',
      durationInSeconds: 6,
    },
    {
      type: 'title',
      episodeLabel: 'Tập 01',
      title: 'Hương Vị Chợ Nổi',
      subtitle: 'Bánh xèo · Canh chua cá linh · Bếp quê ven sông',
      image: 'images/cho-noi.png',
      durationInSeconds: 5,
    },
    {
      type: 'story',
      kicker: 'Bến sông sớm mai',
      captions: [
        'Năm giờ sáng, sương còn phủ mặt sông.',
        'Từng con thuyền chở đầy trái cây, rau củ đã tấp vào chợ.',
        'Tiếng rao, tiếng mái chèo hòa vào nhau, mở ra một ngày mới.',
      ],
      image: 'images/bep-que.png',
      durationInSeconds: 7,
    },
    {
      type: 'dish',
      kicker: 'Món 01 · Bánh xèo miền Tây',
      title: 'Bánh xèo giòn rụm',
      captions: [
        'Bánh xèo miền Tây to bằng cái mâm, đổ trên lửa rơm.',
        'Nhân tôm, thịt ba chỉ, giá và củ sắn, thơm nức mũi.',
        'Cuốn với rau rừng, chấm nước mắm chua ngọt.',
        'Ăn một miếng là nhớ luôn cái nắng buổi chiều bên sông.',
      ],
      image: 'images/banh-xeo.png',
      durationInSeconds: 10,
    },
    {
      type: 'dish',
      kicker: 'Món 02 · Canh chua cá linh',
      title: 'Canh chua cá linh bông điên điển',
      captions: [
        'Mùa nước nổi, cá linh về nhiều, bông điên điển nở vàng cả bờ.',
        'Nồi canh chua nêm me, thêm cà chua, đậu bắp và rau om.',
        'Vị chua thanh, vị ngọt của cá, vị bùi của bông.',
        'Đây là món ăn của mùa nước, chỉ miền Tây mới có.',
      ],
      image: 'images/canh-chua.png',
      durationInSeconds: 10,
    },
    {
      type: 'quote',
      text: 'Sông nước cho ta con cá, nồi canh. Bếp quê cho ta vị nhớ.',
      author: 'Ẩm Thực Miền Sông Nước',
      image: 'images/bep-que.png',
      durationInSeconds: 5,
    },
    {
      type: 'outro',
      title: 'Còn nhiều món ngon đang chờ bạn',
      message: 'Đăng ký kênh để cùng mình đi hết các chợ nổi và bếp quê miền Tây.',
      buttonLabel: 'Đăng ký kênh',
      handle: '@amthucsongnuoc',
      image: 'images/cho-noi.png',
      durationInSeconds: 6,
    },
  ],
};
