import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GMP_QUOTA_EVENT } from './lib/gmpQuota';
import App from './App.tsx';
import './index.css';

// Tier 1 quota defense for auto-provisioned Google Maps key
(window as unknown as Record<string, unknown>).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent(GMP_QUOTA_EVENT));
};

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent(GMP_QUOTA_EVENT));
  }
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
