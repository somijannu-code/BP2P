// =============================================================================
// Staging TLS 1.3 HTTPS Reverse Proxy (Multi-Instance Load Balancer)
// Phase 13.1 Section 7:
//   - Generates ephemeral or staging OpenSSL X.509 certificate (SAN: 127.0.0.1, localhost)
//   - Terminates real HTTPS (TLS 1.2 / TLS 1.3) on 127.0.0.1:8443
//   - Enforces HSTS, request-size limits (413), trusted proxy X-Forwarded-* headers,
//     correlation IDs, and round-robin load balancing across multiple Next.js instances
// =============================================================================

import https from 'https';
import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

export interface ReverseProxyOptions {
  httpsPort: number;
  upstreams: Array<{ id: string; host: string; port: number }>;
  certDir: string;
  maxBodyBytes?: number;
}

export class StagingHttpsReverseProxy {
  private server: https.Server | null = null;
  private rrIndex = 0;
  public readonly certPath: string;
  public readonly keyPath: string;
  private readonly opts: ReverseProxyOptions;

  constructor(opts: ReverseProxyOptions) {
    this.opts = opts;
    this.certPath = path.join(opts.certDir, 'staging.crt');
    this.keyPath = path.join(opts.certDir, 'staging.key');
  }

  public ensureTlsCertificate(): void {
    fs.mkdirSync(this.opts.certDir, { recursive: true });
    if (!fs.existsSync(this.certPath) || !fs.existsSync(this.keyPath)) {
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-sha256',
          '-days',
          '30',
          '-nodes',
          '-keyout',
          this.keyPath,
          '-out',
          this.certPath,
          '-subj',
          '/CN=localhost/O=LenDenClub Staging Ingress',
          '-addext',
          'subjectAltName=DNS:localhost,IP:127.0.0.1',
        ],
        { stdio: 'pipe' }
      );
      fs.chmodSync(this.keyPath, 0o600);
    }
  }

  public async start(): Promise<{ httpsUrl: string; tlsCertPath: string }> {
    this.ensureTlsCertificate();
    const maxBodyBytes = this.opts.maxBodyBytes ?? 1_048_576; // 1 MiB

    const tlsOptions: https.ServerOptions = {
      key: fs.readFileSync(this.keyPath),
      cert: fs.readFileSync(this.certPath),
      minVersion: 'TLSv1.2',
    };

    this.server = https.createServer(tlsOptions, (req, res) => {
      const correlationId =
        (req.headers['x-request-id'] as string) ||
        `tls_${crypto.randomBytes(8).toString('hex')}`;

      // Select upstream (honors optional internal test header `x-target-instance`, otherwise round-robin)
      const requestedUpstream = req.headers['x-target-instance'] as string | undefined;
      let upstream = requestedUpstream
        ? this.opts.upstreams.find((u) => u.id === requestedUpstream)
        : undefined;
      if (!upstream) {
        upstream = this.opts.upstreams[this.rrIndex % this.opts.upstreams.length];
        this.rrIndex++;
      }

      // Enforce request body size limit at reverse proxy layer
      const declaredLen = Number(req.headers['content-length'] || '0');
      if (declaredLen > maxBodyBytes) {
        res.writeHead(413, {
          'Content-Type': 'application/json',
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
          'X-Request-Id': correlationId,
        });
        res.end(
          JSON.stringify({
            success: false,
            code: 'PROXY_PAYLOAD_TOO_LARGE',
            error: `Request exceeds ingress limit (${maxBodyBytes} bytes).`,
            correlationId,
          })
        );
        return;
      }

      const chunks: Buffer[] = [];
      let receivedBytes = 0;
      let aborted = false;

      req.on('data', (chunk: Buffer) => {
        receivedBytes += chunk.length;
        if (receivedBytes > maxBodyBytes) {
          aborted = true;
          res.writeHead(413, {
            'Content-Type': 'application/json',
            'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
            'X-Request-Id': correlationId,
          });
          res.end(
            JSON.stringify({
              success: false,
              code: 'PROXY_PAYLOAD_TOO_LARGE',
              error: `Streamed body exceeds ingress limit (${maxBodyBytes} bytes).`,
              correlationId,
            })
          );
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        if (aborted) return;
        const bodyBuf = Buffer.concat(chunks);
        const clientIp = req.socket.remoteAddress || '127.0.0.1';
        const existingXff = req.headers['x-forwarded-for'];
        const xff = existingXff ? `${existingXff}, ${clientIp}` : clientIp;

        const proxyHeaders: http.OutgoingHttpHeaders = {
          ...req.headers,
          host: req.headers.host || `127.0.0.1:${this.opts.httpsPort}`,
          'x-forwarded-proto': 'https',
          'x-forwarded-for': xff,
          'x-real-ip': clientIp,
          'x-request-id': correlationId,
          'content-length': bodyBuf.length,
        };
        delete proxyHeaders['transfer-encoding'];
        delete proxyHeaders['x-target-instance'];

        const proxyReq = http.request(
          {
            hostname: upstream!.host,
            port: upstream!.port,
            path: req.url,
            method: req.method,
            headers: proxyHeaders,
          },
          (proxyRes) => {
            const outHeaders: http.OutgoingHttpHeaders = {
              ...proxyRes.headers,
              'strict-transport-security': 'max-age=31536000; includeSubDomains',
              'x-content-type-options': 'nosniff',
              'x-frame-options': 'DENY',
              'x-request-id': correlationId,
              'x-upstream-instance': upstream!.id,
            };
            res.writeHead(proxyRes.statusCode || 502, outHeaders);
            proxyRes.pipe(res);
          }
        );

        proxyReq.on('error', () => {
          if (!res.headersSent) {
            res.writeHead(502, {
              'Content-Type': 'application/json',
              'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
              'X-Request-Id': correlationId,
            });
            res.end(
              JSON.stringify({
                success: false,
                code: 'UPSTREAM_UNAVAILABLE',
                error: 'Upstream application instance temporarily unavailable.',
                correlationId,
              })
            );
          }
        });

        if (bodyBuf.length > 0) {
          proxyReq.write(bodyBuf);
        }
        proxyReq.end();
      });
    });

    await new Promise<void>((resolve) => {
      this.server!.listen(this.opts.httpsPort, '127.0.0.1', () => resolve());
    });

    return {
      httpsUrl: `https://127.0.0.1:${this.opts.httpsPort}`,
      tlsCertPath: this.certPath,
    };
  }

  public async stop(): Promise<void> {
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
      this.server = null;
    }
  }
}
