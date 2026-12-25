# Keeping Bankscart's data in India

## Why this matters

RBI's NBFC – Peer to Peer Lending Platform Directions, 2025 (RBI/DOR/2025-26/370, 28 November 2025), para 22(10), say a platform must store and process all data about its activities and its participants on hardware located in India.

Today the sandbox database runs on Neon in **AWS us-east-2 (Ohio, USA)**. That is acceptable for synthetic test data. It is not acceptable for real participants. The sandbox already holds one real person's identity data, from the Deepvue pilot. So move it **before anyone else is onboarded**, and in any case before go-live.

**Neon has no region in India** (checked December 2026: its regions are in the USA, Europe, Singapore, Sydney and São Paulo), and a Neon project's region can't be changed. So the database has to move to another provider's PostgreSQL in an Indian region.

The platform now checks this itself:

- `/api/ready` reports, under `configuration`: `databaseInIndia`, `databaseOutsideIndia`, and `databaseRegionDeclaredByOperator`.
- **Admin → Integrations** has a "Where data is stored" card.
- The staging release preflight (`npx tsx scripts/ops/staging-release-preflight.ts`) fails `DATA_RESIDENCY_INDIA` when the database is outside India. It also warns you to confirm where Redis is hosted.

## Choosing the new database

Use PostgreSQL **17 or newer** (18 is best: it matches the current database).

| Provider | Region to pick | Connection string to use | Region shown in host name? | CA file needed? |
|---|---|---|---|---|
| Supabase | South Asia (Mumbai), `ap-south-1` | The **session pooler** string (port 5432). Not the transaction pooler (port 6543). | Yes | Yes: Project Settings → Database → SSL → download the certificate |
| AWS RDS for PostgreSQL | Asia Pacific (Mumbai) `ap-south-1` or (Hyderabad) `ap-south-2` | The instance endpoint. Allow your IP in its security group (sandbox only). | Yes | Yes: AWS's `global-bundle.pem` |
| Azure Database for PostgreSQL (flexible server) | Central India or South India | The server's host name | No: set `TARGET_DATABASE_REGION=centralindia` (or `southindia`) | Usually no |

Two other options need more than this guide covers:

- **Oracle Cloud's PostgreSQL** (Mumbai or Hyderabad) is reached from inside your Oracle Cloud network. It suits the production setup, with the app servers in that network, rather than a copy from your Mac.
- **Google Cloud SQL** (Mumbai or Delhi) connects by IP address, and its certificate doesn't carry a host name. The copy script requires a certificate that matches the host name.

For the sandbox, **Supabase Mumbai** is the quickest to set up, because it works much like Neon.

### Supabase: turn the Data API off

Supabase can publish the tables in the `public` schema over the web. The app never uses this, and all your tables, including KYC data, are in that schema. So:

1. When you create the project, turn **off** the Data API (or at least "Automatically expose new tables").
2. If the project already exists, turn it off under **Integrations → Data API**.

The copy script also removes the web roles' access before and after the copy, and fails if any table can still be reached. Turn the Data API off as well: two locks are better than one.

Supabase's session pooler accepts 15 connections by default. The app keeps itself to 12 there, so you don't need to change anything.

## Moving the database (about 20 minutes)

1. **Create the new database** in an Indian region, from the table above. Copy its connection string.
2. **Add these lines to `.env.local`.** The file is git-ignored; never commit it.
   - `TARGET_DATABASE_URL=<the new connection string>`
   - Only if the host name doesn't show the region: `TARGET_DATABASE_REGION=<region code>`, for example `centralindia`.
   - Only if the provider needs a CA file: `TARGET_DATABASE_CA_FILE=<full path to the downloaded certificate>`. Keep the file outside the repo, for example in `~/.bankscart-db-ca/`.
3. **Stop the dev server** (Ctrl-C in its terminal). The daily jobs work through the dev server, so they stop too.
4. **Run the copy** from the repo folder:

   ```
   npx tsx scripts/ops/neon-move-to-india.ts --copy
   ```

   The script only reads your current database. It:
   - refuses to run unless the money environment is sandbox, all 11 live-money switches are off, the target is in India, and the target is empty;
   - checks the target's TLS certificate before sending it any data;
   - takes one consistent snapshot, saves an encrypted backup (the key goes to `~/.bankscart-backup-keys/`), and restores the copy in a single transaction, so a failure leaves the target empty;
   - checks that every table, row count, applied migration and checksum, every money column (`…_paise`) total, sequence, trigger, constraint and index matches;
   - removes any access the provider's web API has to the tables, and checks that none is left;
   - checks that nothing was written to the old database while the copy ran;
   - writes secret-free evidence to `docs/implementation/phase-86/neon-move-to-india-evidence.json`.
5. **Switch over** by editing `.env.local` yourself (the script never edits it):
   - Rename `DATABASE_URL` to `OLD_DATABASE_URL`, and keep it for rollback.
   - Rename `TARGET_DATABASE_URL` to `DATABASE_URL`.
   - If you set `TARGET_DATABASE_REGION`, rename it to `DATABASE_REGION`.
   - If you set `TARGET_DATABASE_CA_FILE`, add `sslrootcert=<the same path>` to the new `DATABASE_URL`, joined with `&`, for example `…?sslmode=verify-full&sslrootcert=/Users/apple/.bankscart-db-ca/global-bundle.pem`. Then remove `TARGET_DATABASE_CA_FILE`.
6. **Check.** Start the dev server. Open `http://localhost:3000/api/ready`; it should show `"databaseInIndia": true`. Sign in once as a borrower, a lender and a staff member, and open each dashboard. Admin → Integrations should name the provider and the Indian region.
7. **Move Redis.** In the Upstash console, create a Redis database with its **primary region in Mumbai (`ap-south-1`)**. Don't add read regions outside India, because Upstash copies data to every read region. Replace `REDIS_URL`, `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in `.env.local`, then restart the dev server. Admin → Integrations should show Redis as connected. Nothing needs copying: Redis holds only rate-limit counters (which include IP addresses and sign-in names) and a fast copy of sign-outs, and PostgreSQL remains the record of sessions.
8. **After 7 days without problems,** delete the old Neon project and the old Upstash database, so no copy stays outside India. Then remove `OLD_DATABASE_URL` from `.env.local`.

The other owner-run tools keep working after the move: the migration tool (`scripts/ops/neon-migrate-with-backup.ts`) and the sandbox UAT scripts now accept a database in an Indian region as well as the Neon sandbox.

## What else has to be in India

| Piece | Where it should run |
|---|---|
| The server that runs the app | An Indian region (for example Oracle Cloud Mumbai or AWS Mumbai) |
| Encrypted backups | Your Mac, or Indian cloud storage |
| Outside providers (Deepvue, email, SMS, e-sign) | Check each contract for where they process data |

## Rolling back

Until step 8, you can go back. Put the old value back in `DATABASE_URL`, remove `DATABASE_REGION`, and restart. Anything written to the new database after the switch would not be in the old one, so roll back only within the first day.

## If the script stops

Nothing is changed in your current database in any of these cases.

- **"The provider's web API can still reach …":** turn the Data API off in the provider console first. Then empty the target database and run the script again.
- **"The target database is not empty":** drop and recreate the target database in the provider console, or create a fresh one. Then run the script again.
- **"The target's TLS certificate is not trusted by default":** download the provider's CA certificate (see the table) and set `TARGET_DATABASE_CA_FILE`.
- **"The target's region is not shown by its host name":** confirm the region in the provider console and set `TARGET_DATABASE_REGION`.
- **"The target runs PostgreSQL 16" (or older):** create the database with PostgreSQL 17 or newer.
- **"pg_dump version 18+ not found":** run `brew install postgresql@18`.
- **"The source changed while the copy ran":** something was still writing. Stop the dev server, empty the target database as above, and run the script again.
- **"pg_restore failed":** the restore runs in one transaction, so the target is still empty. The reason is in the message and in the evidence file.
