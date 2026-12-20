import React from 'react';
import {createRoot} from 'react-dom/client';
import './styles.css';
import {Studio} from './Studio';

// Ảnh và audio nằm trong public/, server phục vụ ở đường dẫn /media/.
window.remotion_staticBase = '/media';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <React.StrictMode>
      <Studio />
    </React.StrictMode>,
  );
}
