// Owner-run: makes a new key pair for phone alerts (web push) and prints the three lines for .env.local.
//   npx tsx scripts/ops/web-push-keys.ts mailto:someone@your-domain
// Nothing is saved or sent. The private key is a secret: put it in .env.local only, never in Git or in a chat.
// Steps: docs/operations/PHONE_ALERTS.md
import crypto from 'crypto';
import { pushConfig } from '../../src/lib/notifications/web-push/config';

const contact = (process.argv[2] || '').trim();
const pair = crypto.createECDH('prime256v1');
pair.generateKeys();
const lines = {
  WEB_PUSH_PUBLIC_KEY: pair.getPublicKey().toString('base64url'),
  // An ECDH private key can be shorter than 32 bytes when it starts with zeros; the setting is always 32.
  WEB_PUSH_PRIVATE_KEY: Buffer.concat([Buffer.alloc(32), pair.getPrivateKey()]).subarray(-32).toString('base64url'),
  WEB_PUSH_CONTACT: contact,
};
if (!pushConfig(lines)) {
  console.error('Give a contact the push services can reach, for example:\n  npx tsx scripts/ops/web-push-keys.ts mailto:alerts@your-domain.com');
  process.exit(1);
}
for (const [k, v] of Object.entries(lines)) console.log(`${k}=${v}`);
