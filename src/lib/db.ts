import Database from 'better-sqlite3';
import path from 'path';
import { UserProfile, EscrowWallet, FMPPInvestment, BorrowerLoan, Transaction } from '@/types';

const DB_PATH = path.join(process.cwd(), 'lendenclub_p2p.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

// Initialize schema
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    lenderId TEXT NOT NULL,
    borrowerId TEXT NOT NULL,
    activeRole TEXT NOT NULL DEFAULT 'LENDER',
    isLoggedIn INTEGER NOT NULL DEFAULT 1,
    isLocked INTEGER NOT NULL DEFAULT 0,
    pin TEXT NOT NULL DEFAULT '1234',
    pan TEXT NOT NULL DEFAULT 'ABCDE1234F',
    panVerified INTEGER NOT NULL DEFAULT 1,
    aadhar TEXT NOT NULL DEFAULT 'XXXX-XXXX-9012',
    aadharVerified INTEGER NOT NULL DEFAULT 1,
    bankAccount TEXT NOT NULL DEFAULT '987654321098',
    bankIfsc TEXT NOT NULL DEFAULT 'ICIC0000011',
    bankVerified INTEGER NOT NULL DEFAULT 1,
    nomineeName TEXT NOT NULL DEFAULT 'Anjali Patel',
    nomineeRelation TEXT NOT NULL DEFAULT 'Spouse',
    masterAgreementSigned INTEGER NOT NULL DEFAULT 1,
    cibilScore INTEGER NOT NULL DEFAULT 780,
    cibilGrade TEXT NOT NULL DEFAULT 'A+'
  );

  CREATE TABLE IF NOT EXISTS escrow_wallets (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    balance REAL NOT NULL DEFAULT 145000.0,
    reservedBalance REAL NOT NULL DEFAULT 0.0,
    lockedPrincipal REAL NOT NULL DEFAULT 250000.0,
    returnsEarned REAL NOT NULL DEFAULT 32450.0,
    netIrr REAL NOT NULL DEFAULT 13.85,
    trusteeBank TEXT NOT NULL DEFAULT 'ICICI Trustee Services Limited'
  );

  CREATE TABLE IF NOT EXISTS fmpp_investments (
    id TEXT PRIMARY KEY,
    lenderId TEXT NOT NULL,
    amount REAL NOT NULL,
    tenureMonths INTEGER NOT NULL,
    targetIrr REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    investedAt TEXT NOT NULL,
    maturityDate TEXT NOT NULL,
    monthlyPayout REAL NOT NULL,
    recoveredPrincipal REAL NOT NULL DEFAULT 0.0,
    interestEarned REAL NOT NULL DEFAULT 0.0,
    totalSlices INTEGER NOT NULL DEFAULT 250
  );

  CREATE TABLE IF NOT EXISTS borrower_loans (
    id TEXT PRIMARY KEY,
    borrowerId TEXT NOT NULL,
    borrowerName TEXT NOT NULL,
    purpose TEXT NOT NULL,
    loanAmount REAL NOT NULL,
    tenureMonths INTEGER NOT NULL,
    interestRate REAL NOT NULL,
    monthlyEmi REAL NOT NULL,
    cibilScore INTEGER NOT NULL,
    cibilGrade TEXT NOT NULL,
    riskScore INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'FUNDING',
    fundedAmount REAL NOT NULL DEFAULT 0.0,
    fundedPercent REAL NOT NULL DEFAULT 0.0,
    totalRepaidPrincipal REAL NOT NULL DEFAULT 0.0,
    totalRepaidInterest REAL NOT NULL DEFAULT 0.0,
    createdAt TEXT NOT NULL,
    disbursedAt TEXT,
    eNachActive INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS loan_slices (
    id TEXT PRIMARY KEY,
    loanId TEXT NOT NULL,
    lenderId TEXT NOT NULL,
    fmppInvestmentId TEXT,
    sliceAmount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    recoveredPrincipal REAL NOT NULL DEFAULT 0.0,
    interestEarned REAL NOT NULL DEFAULT 0.0
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    type TEXT NOT NULL,
    amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'COMPLETED',
    referenceId TEXT NOT NULL,
    description TEXT NOT NULL,
    timestamp TEXT NOT NULL
  );
`);

// Seed default data if empty
const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
if (userCount.count === 0) {
  const insertUser = db.prepare(`
    INSERT INTO users (id, name, phone, email, lenderId, borrowerId, activeRole, isLoggedIn, isLocked, pin, pan, panVerified, aadhar, aadharVerified, bankAccount, bankIfsc, bankVerified, nomineeName, nomineeRelation, masterAgreementSigned, cibilScore, cibilGrade)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertUser.run(
    'usr_ldc_99824',
    'Dipesh Patel',
    '9876543210',
    'dipesh.patel@example.com',
    'LDC-88419',
    'BOR-33102',
    'LENDER',
    1,
    0,
    '1234',
    'ABCDE1234F',
    1,
    'XXXX-XXXX-9012',
    1,
    '987654321098',
    'ICIC0000011',
    1,
    'Anjali Patel',
    'Spouse',
    1,
    780,
    'A+'
  );

  const insertWallet = db.prepare(`
    INSERT INTO escrow_wallets (id, userId, balance, reservedBalance, lockedPrincipal, returnsEarned, netIrr, trusteeBank)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertWallet.run('wal_icici_001', 'usr_ldc_99824', 145000.0, 0.0, 250000.0, 32450.0, 13.85, 'ICICI Trustee Services Limited');

  const insertFmpp = db.prepare(`
    INSERT INTO fmpp_investments (id, lenderId, amount, tenureMonths, targetIrr, status, investedAt, maturityDate, monthlyPayout, recoveredPrincipal, interestEarned, totalSlices)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertFmpp.run('fmpp_inv_101', 'usr_ldc_99824', 100000.0, 12, 12.8, 'ACTIVE', '2026-05-15', '2027-05-15', 8920.0, 45000.0, 7850.0, 500);
  insertFmpp.run('fmpp_inv_102', 'usr_ldc_99824', 150000.0, 24, 14.1, 'ACTIVE', '2026-08-10', '2028-08-10', 7215.0, 28000.0, 6120.0, 750);

  const insertLoan = db.prepare(`
    INSERT INTO borrower_loans (id, borrowerId, borrowerName, purpose, loanAmount, tenureMonths, interestRate, monthlyEmi, cibilScore, cibilGrade, riskScore, status, fundedAmount, fundedPercent, totalRepaidPrincipal, totalRepaidInterest, createdAt, disbursedAt, eNachActive)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertLoan.run('ln_7801', 'bor_01', 'Rajesh K. Sharma', 'Business Working Capital', 150000.0, 12, 13.5, 13430.0, 792, 'A+', 94, 'ACTIVE', 150000.0, 100.0, 37500.0, 6075.0, '2026-06-01', '2026-06-02', 1);
  insertLoan.run('ln_7802', 'bor_02', 'Pooja Verma', 'Medical & Emergency Surgery', 75000.0, 6, 12.0, 12940.0, 765, 'A', 88, 'ACTIVE', 75000.0, 100.0, 37500.0, 3600.0, '2026-07-10', '2026-07-11', 1);
  insertLoan.run('ln_7803', 'bor_03', 'Amitabh Sengupta', 'Commercial Vehicle Fleet', 250000.0, 24, 14.0, 12005.0, 740, 'B', 81, 'ACTIVE', 250000.0, 100.0, 41660.0, 11660.0, '2026-08-05', '2026-08-06', 1);
  insertLoan.run('ln_7804', 'bor_04', 'Suresh & Sons Retail', 'Inventory Festive Stocking', 100000.0, 12, 13.0, 8931.0, 780, 'A', 89, 'FUNDING', 68000.0, 68.0, 0.0, 0.0, '2026-11-10', null, 1);
  insertLoan.run('ln_7805', 'bor_05', 'Dr. Meera Nambiar', 'Clinic Dental Equipment', 200000.0, 18, 12.5, 12235.0, 810, 'A+', 97, 'FUNDING', 140000.0, 70.0, 0.0, 0.0, '2026-11-12', null, 1);
  insertLoan.run('ln_7806', 'bor_06', 'Kiran Chawla', 'Home Renovation & Solar', 120000.0, 12, 14.5, 10800.0, 690, 'C', 71, 'FUNDING', 42000.0, 35.0, 0.0, 0.0, '2026-11-13', null, 1);

  // Link slices for user
  const insertSlice = db.prepare(`
    INSERT INTO loan_slices (id, loanId, lenderId, fmppInvestmentId, sliceAmount, status, recoveredPrincipal, interestEarned)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertSlice.run('slc_01', 'ln_7801', 'usr_ldc_99824', 'fmpp_inv_101', 5000.0, 'ACTIVE', 1250.0, 202.5);
  insertSlice.run('slc_02', 'ln_7802', 'usr_ldc_99824', 'fmpp_inv_101', 2500.0, 'ACTIVE', 1250.0, 120.0);
  insertSlice.run('slc_03', 'ln_7803', 'usr_ldc_99824', 'fmpp_inv_102', 10000.0, 'ACTIVE', 1666.0, 466.0);

  const insertTx = db.prepare(`
    INSERT INTO transactions (id, userId, type, amount, status, referenceId, description, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertTx.run('tx_901', 'usr_ldc_99824', 'DEPOSIT', 50000.0, 'COMPLETED', 'UPI-99281726', 'Escrow Wallet Top-up via ICICI UPI', '2026-11-12 10:15:00');
  insertTx.run('tx_902', 'usr_ldc_99824', 'EMI_PAYOUT_RECEIVED', 4165.0, 'COMPLETED', 'PAY-882910', 'Monthly EMI returns from 28 FMPP borrower slices', '2026-11-10 09:30:00');
  insertTx.run('tx_903', 'usr_ldc_99824', 'FMPP_INVEST', 100000.0, 'COMPLETED', 'FMPP-101-ALLOC', 'FMPP 12-Month Plan Auto-allocated across 500 loans', '2026-05-15 14:20:00');
}

export function getUser(): UserProfile {
  const row = db.prepare('SELECT * FROM users LIMIT 1').get() as any;
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    lenderId: row.lenderId,
    borrowerId: row.borrowerId,
    activeRole: row.activeRole,
    isLoggedIn: Boolean(row.isLoggedIn),
    isLocked: Boolean(row.isLocked),
    pin: row.pin,
    pan: row.pan,
    panVerified: Boolean(row.panVerified),
    aadhar: row.aadhar,
    aadharVerified: Boolean(row.aadharVerified),
    bankAccount: row.bankAccount,
    bankIfsc: row.bankIfsc,
    bankVerified: Boolean(row.bankVerified),
    nomineeName: row.nomineeName,
    nomineeRelation: row.nomineeRelation,
    masterAgreementSigned: Boolean(row.masterAgreementSigned),
    cibilScore: row.cibilScore,
    cibilGrade: row.cibilGrade,
  };
}

export function switchRole(newRole: 'LENDER' | 'BORROWER' | 'ADMIN'): UserProfile {
  db.prepare('UPDATE users SET activeRole = ?').run(newRole);
  return getUser();
}

export function setLockStatus(isLocked: boolean): void {
  db.prepare('UPDATE users SET isLocked = ?').run(isLocked ? 1 : 0);
}

export function getWallet(userId: string): EscrowWallet {
  const row = db.prepare('SELECT * FROM escrow_wallets WHERE userId = ?').get(userId) as any;
  return {
    id: row.id,
    userId: row.userId,
    balance: row.balance,
    reservedBalance: row.reservedBalance,
    lockedPrincipal: row.lockedPrincipal,
    returnsEarned: row.returnsEarned,
    netIrr: row.netIrr,
    trusteeBank: row.trusteeBank,
  };
}

export function updateWalletBalance(userId: string, delta: number): EscrowWallet {
  db.prepare('UPDATE escrow_wallets SET balance = balance + ? WHERE userId = ?').run(delta, userId);
  return getWallet(userId);
}

export function getFmppInvestments(lenderId: string): FMPPInvestment[] {
  return db.prepare('SELECT * FROM fmpp_investments WHERE lenderId = ? ORDER BY investedAt DESC').all(lenderId) as FMPPInvestment[];
}

export function createFmppInvestment(lenderId: string, amount: number, tenureMonths: number, targetIrr: number): FMPPInvestment {
  const id = `fmpp_inv_${Date.now()}`;
  const now = new Date();
  const maturity = new Date(now);
  maturity.setMonth(maturity.getMonth() + tenureMonths);

  const monthlyPayout = (amount * (targetIrr / 100)) / 12 + (amount / tenureMonths);
  const totalSlices = Math.min(Math.floor(amount / 200), 1000);

  const tx = db.transaction(() => {
    // Deduct from wallet
    db.prepare('UPDATE escrow_wallets SET balance = balance - ?, lockedPrincipal = lockedPrincipal + ? WHERE userId = ?').run(amount, amount, lenderId);

    // Insert investment
    db.prepare(`
      INSERT INTO fmpp_investments (id, lenderId, amount, tenureMonths, targetIrr, status, investedAt, maturityDate, monthlyPayout, recoveredPrincipal, interestEarned, totalSlices)
      VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, 0.0, 0.0, ?)
    `).run(id, lenderId, amount, tenureMonths, targetIrr, now.toISOString().split('T')[0], maturity.toISOString().split('T')[0], monthlyPayout, totalSlices);

    // Log transaction
    db.prepare(`
      INSERT INTO transactions (id, userId, type, amount, status, referenceId, description, timestamp)
      VALUES (?, ?, 'FMPP_INVEST', ?, 'COMPLETED', ?, ?, ?)
    `).run(`tx_${Date.now()}`, lenderId, amount, `FMPP-${tenureMonths}M-${id}`, `FMPP ${tenureMonths}-Month auto-allocation across ${totalSlices} loans`, new Date().toISOString().replace('T', ' ').substring(0, 19));
  });

  tx();

  return db.prepare('SELECT * FROM fmpp_investments WHERE id = ?').get(id) as FMPPInvestment;
}

export function getMarketplaceLoans(): BorrowerLoan[] {
  const rows = db.prepare('SELECT * FROM borrower_loans ORDER BY createdAt DESC').all() as any[];
  return rows.map((r) => ({
    ...r,
    eNachActive: Boolean(r.eNachActive),
  }));
}

export function fundLoanDirectly(lenderId: string, loanId: string, amount: number): BorrowerLoan {
  const loan = db.prepare('SELECT * FROM borrower_loans WHERE id = ?').get(loanId) as any;
  if (!loan) throw new Error('Loan not found');
  if (loan.fundedAmount + amount > loan.loanAmount) throw new Error('Funding exceeds loan requirement');

  const tx = db.transaction(() => {
    // Deduct from wallet
    db.prepare('UPDATE escrow_wallets SET balance = balance - ?, lockedPrincipal = lockedPrincipal + ? WHERE userId = ?').run(amount, amount, lenderId);

    // Update loan
    const newFundedAmount = loan.fundedAmount + amount;
    const newPercent = Math.min(100.0, Number(((newFundedAmount / loan.loanAmount) * 100).toFixed(1)));
    const newStatus = newPercent >= 100.0 ? 'ACTIVE' : 'FUNDING';

    db.prepare(`
      UPDATE borrower_loans
      SET fundedAmount = ?, fundedPercent = ?, status = ?, disbursedAt = CASE WHEN ? = 'ACTIVE' THEN ? ELSE disbursedAt END
      WHERE id = ?
    `).run(newFundedAmount, newPercent, newStatus, newStatus, new Date().toISOString().split('T')[0], loanId);

    // Add slice
    db.prepare(`
      INSERT INTO loan_slices (id, loanId, lenderId, sliceAmount, status, recoveredPrincipal, interestEarned)
      VALUES (?, ?, ?, ?, 'ACTIVE', 0.0, 0.0)
    `).run(`slc_${Date.now()}`, loanId, lenderId, amount);

    // Log transaction
    db.prepare(`
      INSERT INTO transactions (id, userId, type, amount, status, referenceId, description, timestamp)
      VALUES (?, ?, 'DIRECT_FUND', ?, 'COMPLETED', ?, ?, ?)
    `).run(`tx_${Date.now()}`, lenderId, amount, `FUND-${loanId}`, `Direct P2P funding to ${loan.borrowerName} (${loan.purpose})`, new Date().toISOString().replace('T', ' ').substring(0, 19));
  });

  tx();

  return db.prepare('SELECT * FROM borrower_loans WHERE id = ?').get(loanId) as BorrowerLoan;
}

export function applyForLoan(borrowerId: string, borrowerName: string, purpose: string, amount: number, tenureMonths: number): BorrowerLoan {
  const id = `ln_${Date.now()}`;
  const interestRate = 13.5;
  const r = (interestRate / 12) / 100;
  const emi = (amount * r * Math.pow(1 + r, tenureMonths)) / (Math.pow(1 + r, tenureMonths) - 1);

  const cibilScore = 775;
  const cibilGrade = 'A';
  const riskScore = 91;

  db.prepare(`
    INSERT INTO borrower_loans (id, borrowerId, borrowerName, purpose, loanAmount, tenureMonths, interestRate, monthlyEmi, cibilScore, cibilGrade, riskScore, status, fundedAmount, fundedPercent, totalRepaidPrincipal, totalRepaidInterest, createdAt, disbursedAt, eNachActive)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'FUNDING', 0.0, 0.0, 0.0, 0.0, ?, null, 1)
  `).run(id, borrowerId, borrowerName, purpose, amount, tenureMonths, interestRate, Math.round(emi), cibilScore, cibilGrade, riskScore, new Date().toISOString().split('T')[0]);

  return db.prepare('SELECT * FROM borrower_loans WHERE id = ?').get(id) as BorrowerLoan;
}

export function simulateMonthlyCycle(): { totalPaidOut: number; activeLoansCount: number } {
  const activeLoans = db.prepare("SELECT * FROM borrower_loans WHERE status = 'ACTIVE'").all() as any[];
  const user = getUser();
  let totalPaidOut = 0;

  const tx = db.transaction(() => {
    for (const loan of activeLoans) {
      const monthlyInterest = (loan.loanAmount * (loan.interestRate / 100)) / 12;
      const monthlyPrincipal = loan.loanAmount / loan.tenureMonths;
      const emi = monthlyPrincipal + monthlyInterest;

      // Update loan repaid balances
      db.prepare(`
        UPDATE borrower_loans
        SET totalRepaidPrincipal = totalRepaidPrincipal + ?, totalRepaidInterest = totalRepaidInterest + ?
        WHERE id = ?
      `).run(monthlyPrincipal, monthlyInterest, loan.id);

      // Distribute to slices owned by current user
      const slices = db.prepare('SELECT * FROM loan_slices WHERE loanId = ? AND lenderId = ? AND status = \'ACTIVE\'').all(loan.id, user.id) as any[];
      for (const slice of slices) {
        const shareRatio = slice.sliceAmount / loan.loanAmount;
        const slicePrincipal = monthlyPrincipal * shareRatio;
        const sliceInterest = monthlyInterest * shareRatio;
        const slicePayout = slicePrincipal + sliceInterest;

        db.prepare(`
          UPDATE loan_slices
          SET recoveredPrincipal = recoveredPrincipal + ?, interestEarned = interestEarned + ?
          WHERE id = ?
        `).run(slicePrincipal, sliceInterest, slice.id);

        totalPaidOut += slicePayout;
      }
    }

    if (totalPaidOut > 0) {
      // Credit wallet
      db.prepare(`
        UPDATE escrow_wallets
        SET balance = balance + ?, returnsEarned = returnsEarned + ?
        WHERE userId = ?
      `).run(totalPaidOut, totalPaidOut * 0.4, user.id);

      // Log transaction
      db.prepare(`
        INSERT INTO transactions (id, userId, type, amount, status, referenceId, description, timestamp)
        VALUES (?, ?, 'EMI_PAYOUT_RECEIVED', ?, 'COMPLETED', ?, ?, ?)
      `).run(
        `tx_${Date.now()}`,
        user.id,
        Number(totalPaidOut.toFixed(2)),
        `SIM-CYCLE-${Date.now()}`,
        `Monthly EMI repayment credited from ${activeLoans.length} borrower loans`,
        new Date().toISOString().replace('T', ' ').substring(0, 19)
      );
    }
  });

  tx();

  return { totalPaidOut: Number(totalPaidOut.toFixed(2)), activeLoansCount: activeLoans.length };
}

export function getTransactions(userId: string): Transaction[] {
  return db.prepare('SELECT * FROM transactions WHERE userId = ? ORDER BY timestamp DESC LIMIT 50').all(userId) as Transaction[];
}

export function updateKyc(userId: string, data: Partial<UserProfile>): UserProfile {
  const fields: string[] = [];
  const values: any[] = [];

  if (data.pan) { fields.push('pan = ?'); values.push(data.pan); }
  if (data.bankAccount) { fields.push('bankAccount = ?'); values.push(data.bankAccount); }
  if (data.bankIfsc) { fields.push('bankIfsc = ?'); values.push(data.bankIfsc); }
  if (data.nomineeName) { fields.push('nomineeName = ?'); values.push(data.nomineeName); }
  if (data.nomineeRelation) { fields.push('nomineeRelation = ?'); values.push(data.nomineeRelation); }
  if (data.masterAgreementSigned !== undefined) { fields.push('masterAgreementSigned = ?'); values.push(data.masterAgreementSigned ? 1 : 0); }

  if (fields.length > 0) {
    values.push(userId);
    db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  }

  return getUser();
}
