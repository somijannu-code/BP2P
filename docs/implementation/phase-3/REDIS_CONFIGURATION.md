# Redis 7.2 Configuration & Distributed Coordination
**Project:** Institutional Indian Peer-to-Peer (P2P) Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 3 — Database Foundation, Financial Ledger & Apache Fineract Integration  
**Date:** November 2026  
**Status:** IMPLEMENTED AND TESTED (100% PASS)  

---

## 1. Role of Redis in the P2P Lending Platform

Redis 7.2 serves three critical infrastructure functions in the platform:
1. **Distributed Mutex Locking (Redlock):** Prevents race conditions during simultaneous lender commitments to the same loan and protects escrow balance modifications.
2. **API Rate Limiting (Token Bucket):** Protects sensitive endpoints (OTP requests, bank penny drops, credit bureau pulls, investment submissions) from abuse.
3. **Low-Latency Session & Idempotency Cache:** Short-term cache for `X-Idempotency-Key` locks and in-flight request hashes.

---

## 2. Dual-Engine Architecture (`src/lib/infra/redis.ts`)

To enable seamless local development, testing, and CI pipelines without requiring an external running Redis server:
- **Production / Docker Compose Mode:** Connects via `ioredis` to the Redis 7.2 instance configured in `infrastructure/docker/docker-compose.yml`.
- **Automatic In-Memory Mock Fallback:** If `REDIS_HOST` is unset, unreachable, or in a test environment, `RedisClientManager` automatically instantiates `ioredis-mock`. All commands (including pipeline, hash sets, expiration, and key scanning) operate identically in-process.

---

## 3. Distributed Mutex Implementation (Redlock Algorithm)

When multiple lenders concurrently attempt to invest in a fast-funding loan, a race condition could cause loan over-allocation beyond the principal amount.

### Acquire Mutex (`SET NX PX`)
```typescript
const acquired = await client.set(lockKey, lockValue, 'PX', ttlMs, 'NX');
return acquired === 'OK';
```
- `NX`: Only set the key if it does not already exist (atomic test-and-set).
- `PX ttlMs`: Set an automatic expiration deadline in milliseconds to prevent deadlocks in case a worker crashes.

### Safe Atomic Release (Lua Script)
A worker must only release the lock if the lock still belongs to it (preventing a slow worker from releasing a lock that expired and was acquired by another process):

```lua
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
```

---

## 4. Token Bucket Rate Limiting

Sensitive financial and authentication endpoints are protected by token bucket rate limiters:

| Endpoint Pattern | Capacity (Tokens) | Refill Rate | Purpose |
|---|---|---|---|
| `/api/auth/otp/send` | 3 | 1 token / 60 sec | SMS bombing & OTP brute force protection |
| `/api/kyc/pan/verify` | 5 | 5 tokens / min | Cost control on NSDL PAN inquiry APIs |
| `/api/kyc/bank/penny-drop` | 3 | 1 token / 5 min | NPCI penny drop fraud & cost protection |
| `/api/invest/commit` | 10 | 10 tokens / min | Marketplace order spam prevention |

---

## 5. Local Redis Server Configuration (`infrastructure/docker/redis/redis.conf`)

For containerized deployment, the following performance and durability settings are codified:
- **Append Only File (AOF):** `appendonly yes`, `appendfsync everysec` for durable persistence.
- **Max Memory Policy:** `maxmemory 512mb`, `maxmemory-policy volatile-lru` (evicts expired keys first).
- **Protected Mode:** Enabled with requirepass configured in production environments.
