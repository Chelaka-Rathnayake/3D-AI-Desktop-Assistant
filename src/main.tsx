import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/companion.css';

const ChatApp = lazy(() => import('./chat/ChatApp'));

const isChatWindow = window.location.hash === '#chat';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isChatWindow ? (
      <Suspense
        fallback={
          <div style={{ padding: 20, color: '#94a3b8', background: '#0b1020', height: '100vh' }}>
            Loading Aira Chat...
          </div>
        }
      >
        <ChatApp />
      </Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
