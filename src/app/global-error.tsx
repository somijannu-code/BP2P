'use client';

import React from 'react';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, -apple-system, sans-serif', background: '#f5f8fc', color: '#0b2545' }}>
        <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div style={{ maxWidth: 420, width: '100%', background: '#ffffff', border: '1px solid #dce5f0', borderRadius: 16, padding: 28, textAlign: 'center' }}>
            <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>Bankscart ran into a problem</h1>
            <p style={{ fontSize: 14, color: '#52657d', margin: '0 0 20px' }}>
              Please refresh the page to continue. No real money moves in this sandbox environment.
            </p>
            <button
              type="button"
              onClick={() => reset()}
              style={{ background: '#0b5d7a', color: '#ffffff', border: 'none', borderRadius: 10, padding: '10px 18px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
            >
              Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
