/**
 * Lấy refresh token cho YouTube.
 * Cách dùng:
 *   1. Điền YOUTUBE_CLIENT_ID và YOUTUBE_CLIENT_SECRET vào .env
 *   2. Chạy: npm run youtube:auth
 *   3. Mở đường link in ra, đăng nhập bằng tài khoản kênh YouTube, cho phép quyền.
 *   4. Script tự ghi YOUTUBE_REFRESH_TOKEN vào .env.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {google} from 'googleapis';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_PATH = path.join(ROOT, '.env');
const PORT = 53682;
const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`;
const SCOPE = ['https://www.googleapis.com/auth/youtube.upload'];

const clientId = process.env.YOUTUBE_CLIENT_ID;
const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;

if (!clientId || !clientSecret) {
  console.error('Thiếu YOUTUBE_CLIENT_ID hoặc YOUTUBE_CLIENT_SECRET trong .env');
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(clientId, clientSecret, REDIRECT_URI);
const authUrl = oauth2.generateAuthUrl({
  access_type: 'offline',
  prompt: 'consent',
  scope: SCOPE,
});

const writeRefreshToken = (token) => {
  let content = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
  if (/^YOUTUBE_REFRESH_TOKEN=.*$/m.test(content)) {
    content = content.replace(/^YOUTUBE_REFRESH_TOKEN=.*$/m, `YOUTUBE_REFRESH_TOKEN=${token}`);
  } else {
    if (content.length > 0 && !content.endsWith('\n')) {
      content += '\n';
    }
    content += `YOUTUBE_REFRESH_TOKEN=${token}\n`;
  }
  fs.writeFileSync(ENV_PATH, content, 'utf8');
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT_URI);
  if (url.pathname !== '/callback') {
    res.writeHead(404);
    res.end();
    return;
  }

  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');

  if (error || !code) {
    res.writeHead(400, {'Content-Type': 'text/plain; charset=utf-8'});
    res.end(`Lỗi uỷ quyền: ${error ?? 'không có mã code'}. Có thể đóng tab này.`);
    server.close();
    process.exit(1);
  }

  try {
    const {tokens} = await oauth2.getToken(code);
    if (!tokens.refresh_token) {
      throw new Error('Google không trả refresh token. Hãy xoá quyền ứng dụng tại myaccount.google.com/permissions rồi thử lại.');
    }
    writeRefreshToken(tokens.refresh_token);
    res.writeHead(200, {'Content-Type': 'text/plain; charset=utf-8'});
    res.end('Đã lấy refresh token và ghi vào .env. Có thể đóng tab này.');
    console.log('Đã ghi YOUTUBE_REFRESH_TOKEN vào .env');
    server.close();
    process.exit(0);
  } catch (e) {
    res.writeHead(500, {'Content-Type': 'text/plain; charset=utf-8'});
    res.end(`Lỗi: ${e.message}`);
    console.error(e);
    server.close();
    process.exit(1);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('\nMở link này trong trình duyệt và cấp quyền:\n');
  console.log(authUrl);
  console.log('\nĐang chờ Google chuyển hướng về', REDIRECT_URI);
});
