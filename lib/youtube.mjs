import fs from 'node:fs';
import {google} from 'googleapis';

/** Kiểm tra đã có đủ thông tin đăng nhập YouTube chưa. */
export const hasYoutubeCredentials = () =>
  Boolean(
    process.env.YOUTUBE_CLIENT_ID &&
      process.env.YOUTUBE_CLIENT_SECRET &&
      process.env.YOUTUBE_REFRESH_TOKEN,
  );

/** Upload một file video lên YouTube. Trả về thông tin video sau khi upload. */
export async function uploadVideo({filePath, title, description, tags, privacyStatus = 'private', categoryId = '22', onProgress}) {
  if (!hasYoutubeCredentials()) {
    throw new Error('Thiếu YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET hoặc YOUTUBE_REFRESH_TOKEN trong file .env');
  }

  const auth = new google.auth.OAuth2(
    process.env.YOUTUBE_CLIENT_ID,
    process.env.YOUTUBE_CLIENT_SECRET,
  );
  auth.setCredentials({refresh_token: process.env.YOUTUBE_REFRESH_TOKEN});

  const youtube = google.youtube({version: 'v3', auth});

  const res = await youtube.videos.insert(
    {
      part: ['snippet', 'status'],
      requestBody: {
        snippet: {
          title,
          description,
          tags: tags ?? [],
          categoryId,
        },
        status: {
          privacyStatus,
          selfDeclaredMadeForKids: false,
        },
      },
      media: {
        body: fs.createReadStream(filePath),
      },
    },
    {
      onUploadProgress: (event) => {
        if (onProgress) {
          onProgress(event.bytesRead ?? 0);
        }
      },
    },
  );

  return res.data;
}
