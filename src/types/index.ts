export type UserRole = 'LENDER' | 'BORROWER' | 'ADMIN';

export interface UserProfile {
  id: string;
  name: string;
  phone: string;
  email: string;
  lenderId: string;
  borrowerId: string;
  activeRole: UserRole;
  isLoggedIn: boolean;
  isLocked: boolean;
  pin: string;
  pan: string;
  panVerified: boolean;
  aadhar: string;
  aadharVerified: boolean;
  bankAccount: string;
  bankIfsc: string;
  bankVerified: boolean;
  nomineeName: string;
  nomineeRelation: string;
  masterAgreementSigned: boolean;
  cibilScore: number;
  cibilGrade: string;
}

export interface EscrowWallet {
  id: string;
  userId: string;
  balance: number;
  reservedBalance: number;
  lockedPrincipal: number;
  returnsEarned: number;
  netIrr: number;
  trusteeBank: string;
}

export interface FMPPInvestment {
  id: string;
  lenderId: string;
  amount: number;
  tenureMonths: number;
  targetIrr: number;
  status: 'ACTIVE' | 'MATURED';
  investedAt: string;
  maturityDate: string;
  monthlyPayout: number;
  recoveredPrincipal: number;
  interestEarned: number;
  totalSlices: number;
}

export interface BorrowerLoan {
  id: string;
  borrowerId: string;
  borrowerName: string;
  purpose: string;
  loanAmount: number;
  tenureMonths: number;
  interestRate: number;
  monthlyEmi: number;
  cibilScore: number;
  cibilGrade: 'A+' | 'A' | 'B' | 'C' | 'D';
  riskScore: number;
  status: 'FUNDING' | 'DISBURSED' | 'ACTIVE' | 'CLOSED';
  fundedAmount: number;
  fundedPercent: number;
  totalRepaidPrincipal: number;
  totalRepaidInterest: number;
  createdAt: string;
  disbursedAt?: string;
  eNachActive: boolean;
}

export interface LoanSlice {
  id: string;
  loanId: string;
  lenderId: string;
  fmppInvestmentId?: string;
  sliceAmount: number;
  status: 'ACTIVE' | 'REPAID';
  recoveredPrincipal: number;
  interestEarned: number;
}

export interface Transaction {
  id: string;
  userId: string;
  type: 'DEPOSIT' | 'WITHDRAWAL' | 'FMPP_INVEST' | 'DIRECT_FUND' | 'EMI_REPAYMENT' | 'EMI_PAYOUT_RECEIVED';
  amount: number;
  status: 'COMPLETED' | 'PENDING' | 'FAILED';
  referenceId: string;
  description: string;
  timestamp: string;
}

export interface AppStateResponse {
  success: boolean;
  user: UserProfile;
  wallet: EscrowWallet;
  fmppInvestments: FMPPInvestment[];
  marketplaceLoans: BorrowerLoan[];
  myFundedLoans: {
    loan: BorrowerLoan;
    investedAmount: number;
    recoveredPrincipal: number;
    interestEarned: number;
  }[];
  transactions: Transaction[];
  fineractStatus: {
    connected: boolean;
    fineractTenant: string;
    fineractUrl: string;
  };
}
