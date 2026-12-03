import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('[renderer] Uncaught React error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const message = this.state.error && this.state.error.message
        ? this.state.error.message
        : String(this.state.error);
      return (
        <div className="flex h-screen w-screen items-center justify-center overflow-auto bg-app p-6 font-mono">
          <div className="w-full max-w-2xl rounded-2xl border border-line bg-elevated p-6 shadow-modal">
            <h2 className="text-lg font-semibold text-ink">Renderer error</h2>
            <pre className="mt-3 max-h-[50vh] overflow-auto whitespace-pre-wrap text-xs text-danger-strong">{message}</pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  document.body.textContent = 'Fatal: #root element not found.';
} else {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
}

window.addEventListener('error', (event) => {
  console.error('[renderer] window error:', event.error || event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  console.error('[renderer] unhandled rejection:', event.reason);
});
