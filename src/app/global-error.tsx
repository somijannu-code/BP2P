'use client';
// Phase 94: the last resort, when even the page frame fails. It replaces the whole document, so it carries its own
// styles and uses nothing else from the app.
import React, { useEffect } from 'react';
import { langFromCookieHeader, translatePhrase } from '@/lib/i18n';
import { reportScreenProblem } from '@/lib/monitoring/screen-problem';
import { errorReference } from '@/components/public/RouteError';

const CSS = `
  body { margin: 0; font-family: Inter, system-ui, -apple-system, 'Segoe UI', 'Noto Sans Devanagari', sans-serif; background: #f6f8fa; color: #0a2239; }
  main { max-width: 34rem; min-height: 100vh; margin: 0 auto; padding: 2.5rem 1rem; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; gap: 1rem; }
  h1 { font-size: 1.9rem; line-height: 1.2; margin: 0; } p { margin: 0; line-height: 1.6; } .ref { font-size: .8rem; opacity: .75; }
  .row { display: flex; flex-wrap: wrap; gap: .75rem; }
  button, a { min-height: 44px; padding: 0 1.25rem; border-radius: 12px; font: 600 .9rem inherit; font-family: inherit; display: inline-flex; align-items: center; cursor: pointer; text-decoration: none; box-sizing: border-box; }
  button { background: #0b6380; color: #fff; border: 0; } a { color: inherit; border: 1px solid #b8c4ce; }
  :focus-visible { outline: 3px solid #38a3c7; outline-offset: 2px; }
  @media (prefers-color-scheme: dark) { body { background: #0b0f19; color: #e6edf3; } a { border-color: #3a4656; } }
`;

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const lang = typeof document === 'undefined' ? 'en' : langFromCookieHeader(document.cookie);
  const tp = (s: string) => translatePhrase(lang, s);
  const reference = errorReference(error);
  useEffect(() => { reportScreenProblem(error); }, [error]);
  return (
    <html lang={lang}>
      <head>
        <title>Bankscart</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
      </head>
      <body>
        <main>
          <h1>{tp('This page didn’t load')}</h1>
          <p>{tp('Something went wrong on our side. Try again in a moment. If you were paying or sending a form, check your account first so you do not send it twice.')}</p>
          <p>{tp('This is a sandbox. No real money moves here.')}</p>
          <div className="row">
            <button type="button" onClick={() => retry()}>{tp('Try again')}</button>
            {/* A full page load on purpose: the app itself may be what failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/">{tp('Go to the home page')}</a>
          </div>
          {reference && <p className="ref">{tp('Reference for support:')} {reference}</p>}
        </main>
      </body>
    </html>
  );
}
