import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

// After a rebuild, a page still running the old bundle asks for chunk files that no longer exist.
// Reload once to pick up the new index.html; the guard stops a reload loop if the chunk is really missing.
const RELOAD_KEY = 'alpha.chunkReloadAt';
window.addEventListener('vite:preloadError', (event) => {
  let last = 0;
  try { last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0); } catch { /* storage blocked */ }
  if (Date.now() - last < 30_000) return; // already reloaded just now: let the error show
  event.preventDefault();
  try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* storage blocked */ }
  window.location.reload();
});

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
