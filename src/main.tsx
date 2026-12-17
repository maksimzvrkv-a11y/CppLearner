import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import OverlayApp from './components/companion/OverlayApp';
import './index.css';
import './lib/monacoSetup';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Не найден корневой контейнер #root');
}

const isOverlay = new URLSearchParams(window.location.search).get('overlay') === '1';

ReactDOM.createRoot(container).render(
  <React.StrictMode>{isOverlay ? <OverlayApp /> : <App />}</React.StrictMode>
);
