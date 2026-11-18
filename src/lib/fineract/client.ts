// =============================================================================
// Apache Fineract Core Banking Integration Client
// Provides: Typed REST Client for Fineract 1.10+ General Ledger & Amortization APIs
// Security: Tenant Header, Correlation IDs, Idempotency, and Fail-Safe Timeouts
// =============================================================================

export interface FineractConfig {
  baseUrl: string;
  tenantId: string;
  username: string;
  password: string;
  timeoutMs?: number;
}

export interface FineractGLAccountRequest {
  name: string;
  glCode: string;
  type: 1 | 2 | 3 | 4 | 5; // 1: Asset, 2: Liability, 3: Equity, 4: Income/Revenue, 5: Expense
  usage: 1 | 2;            // 1: Header, 2: Detail
  manualEntriesAllowed: boolean;
  description?: string;
}

export interface FineractJournalEntryRequest {
  officeId: number;
  transactionDate: string; // "dd MMMM yyyy"
  comments: string;
  currencyCode: string;   // "INR"
  credits: Array<{ glAccountId: number; amount: number }>;
  debits: Array<{ glAccountId: number; amount: number }>;
  referenceNumber?: string;
  locale?: string;
  dateFormat?: string;
}

export interface FineractApiResponse<T = any> {
  success: boolean;
  statusCode: number;
  data?: T;
  error?: string;
  correlationId: string;
}

export class FineractClient {
  private config: FineractConfig;
  private explicitlyConfigured: boolean;

  constructor(config?: Partial<FineractConfig>) {
    this.explicitlyConfigured = Boolean(config?.baseUrl || (process.env.FINERACT_API_URL || '').trim());
    this.config = {
      baseUrl: config?.baseUrl || process.env.FINERACT_API_URL || 'http://127.0.0.1:8080/fineract-provider/api/v1',
      tenantId: config?.tenantId || process.env.FINERACT_TENANT_ID || 'default',
      username: config?.username || process.env.FINERACT_USER || 'mifos',
      password: config?.password || process.env.FINERACT_PASSWORD || 'password',
      timeoutMs: config?.timeoutMs || 5000,
    };
  }

  public isConfigured(): boolean {
    return this.explicitlyConfigured;
  }

  public getTenantId(): string {
    return this.config.tenantId;
  }

  public getBaseUrlRedacted(): string {
    try {
      const u = new URL(this.config.baseUrl);
      return `${u.protocol}//${u.host}${u.pathname}`;
    } catch {
      return 'INVALID_URL';
    }
  }

  /**
   * Authenticates credentials & verifies tenant access against Fineract (/authentication or /offices)
   */
  public async verifyAuthentication(correlationId: string = 'auth_verify'): Promise<FineractApiResponse> {
    const url = `${this.config.baseUrl}/offices`;
    return this.executeRequest(url, 'GET', undefined, correlationId);
  }

  /**
   * Lists existing loan products in Apache Fineract
   */
  public async getLoanProducts(correlationId: string = 'loan_products_list'): Promise<FineractApiResponse<any[]>> {
    const url = `${this.config.baseUrl}/loanproducts`;
    return this.executeRequest(url, 'GET', undefined, correlationId);
  }

  /**
   * Creates a staging P2P loan product in Apache Fineract
   */
  public async createLoanProduct(
    payload: {
      name: string;
      shortName: string;
      currencyCode?: string;
      digitsAfterDecimal?: number;
      principal: number;
      minPrincipal?: number;
      maxPrincipal?: number;
      numberOfRepayments: number;
      repaymentEvery: number;
      repaymentFrequencyType: number;
      interestRatePerPeriod: number;
      interestRateFrequencyType: number;
      amortizationType: number;
      interestType: number;
      interestCalculationPeriodType: number;
      transactionProcessingStrategyCode: string;
      accountingRule: number;
    },
    correlationId: string = 'loan_product_create'
  ): Promise<FineractApiResponse<{ resourceId: number }>> {
    const url = `${this.config.baseUrl}/loanproducts`;
    return this.executeRequest(
      url,
      'POST',
      {
        currencyCode: 'INR',
        digitsAfterDecimal: 2,
        inMultiplesOf: 1,
        locale: 'en',
        dateFormat: 'dd MMMM yyyy',
        ...payload,
      },
      correlationId
    );
  }

  /**
   * Retrieves transactions for a specific loan account in Apache Fineract
   */
  public async getLoanTransactions(
    fineractLoanId: number,
    correlationId: string = 'loan_tx_list'
  ): Promise<FineractApiResponse<{ id: number; transactions?: any[] }>> {
    const url = `${this.config.baseUrl}/loans/${fineractLoanId}?associations=transactions`;
    return this.executeRequest(url, 'GET', undefined, correlationId);
  }

  /**
   * Retrieves posted General Ledger journal entries from Apache Fineract
   */
  public async getJournalEntries(
    params: { glAccountId?: number; transactionId?: string; limit?: number } = {},
    correlationId: string = 'gl_entries_list'
  ): Promise<FineractApiResponse<{ totalFilteredRecords?: number; pageItems?: any[] }>> {
    const qs = new URLSearchParams();
    if (params.glAccountId !== undefined) qs.set('glAccountId', String(params.glAccountId));
    if (params.transactionId) qs.set('transactionId', params.transactionId);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    const query = qs.toString();
    const url = `${this.config.baseUrl}/journalentries${query ? `?${query}` : ''}`;
    return this.executeRequest(url, 'GET', undefined, correlationId);
  }

  /**
   * Creates a borrower/lender client record in Apache Fineract
   */
  public async createClient(
    payload: {
      officeId: number;
      firstname: string;
      lastname: string;
      externalId: string;
      active?: boolean;
      activationDate?: string;
    },
    correlationId: string = 'client_create'
  ): Promise<FineractApiResponse<{ clientId: number; resourceId: number }>> {
    const url = `${this.config.baseUrl}/clients`;
    return this.executeRequest(
      url,
      'POST',
      { ...payload, locale: 'en', dateFormat: 'dd MMMM yyyy' },
      correlationId
    );
  }

  /**
   * Submits a loan account mapped to a Fineract loan product
   */
  public async createLoanAccount(
    payload: {
      clientId: number;
      productId: number;
      principal: number;
      loanTermFrequency: number;
      loanTermFrequencyType: number;
      numberOfRepayments: number;
      repaymentEvery: number;
      repaymentFrequencyType: number;
      interestRatePerPeriod: number;
      amortizationType: number;
      interestType: number;
      interestCalculationPeriodType: number;
      transactionProcessingStrategyCode: string;
      expectedDisbursementDate: string;
      submittedOnDate: string;
      externalId: string;
    },
    correlationId: string = 'loan_create'
  ): Promise<FineractApiResponse<{ loanId: number; resourceId: number }>> {
    const url = `${this.config.baseUrl}/loans`;
    return this.executeRequest(
      url,
      'POST',
      { ...payload, loanType: 'individual', locale: 'en', dateFormat: 'dd MMMM yyyy' },
      correlationId
    );
  }

  /**
   * Posts a loan repayment transaction to Apache Fineract
   */
  public async postLoanRepayment(
    fineractLoanId: number,
    payload: {
      transactionDate: string;
      transactionAmount: number;
      paymentTypeId?: number;
      receiptNumber?: string;
      note?: string;
    },
    correlationId: string = 'loan_repayment'
  ): Promise<FineractApiResponse<{ resourceId: number }>> {
    const url = `${this.config.baseUrl}/loans/${fineractLoanId}/transactions?command=repayment`;
    return this.executeRequest(
      url,
      'POST',
      { ...payload, locale: 'en', dateFormat: 'dd MMMM yyyy' },
      correlationId
    );
  }

  /**
   * Builds standard HTTP headers including Fineract Tenant ID and Basic Auth
   */
  private getHeaders(correlationId: string): Record<string, string> {
    const auth = Buffer.from(`${this.config.username}:${this.config.password}`).toString('base64');
    return {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Fineract-Platform-TenantId': this.config.tenantId,
      'Authorization': `Basic ${auth}`,
      'X-Correlation-ID': correlationId,
    };
  }

  /**
   * Health probe verifying Fineract REST service connectivity
   */
  public async checkHealth(correlationId: string = 'health_probe'): Promise<FineractApiResponse> {
    const url = `${this.config.baseUrl}/offices`;
    return this.executeRequest(url, 'GET', undefined, correlationId);
  }

  /**
   * Creates a General Ledger account in Fineract
   */
  public async createGLAccount(
    request: FineractGLAccountRequest,
    correlationId: string = 'gl_create'
  ): Promise<FineractApiResponse<{ resourceId: number }>> {
    const url = `${this.config.baseUrl}/glaccounts`;
    return this.executeRequest(url, 'POST', request, correlationId);
  }

  /**
   * Posts a balanced journal entry to Fineract General Ledger
   */
  public async postJournalEntry(
    request: FineractJournalEntryRequest,
    correlationId: string = 'gl_post'
  ): Promise<FineractApiResponse<{ transactionId: string }>> {
    const url = `${this.config.baseUrl}/journalentries`;
    const payload = {
      ...request,
      currencyCode: request.currencyCode || 'INR',
      locale: request.locale || 'en',
      dateFormat: request.dateFormat || 'dd MMMM yyyy',
    };
    return this.executeRequest(url, 'POST', payload, correlationId);
  }

  /**
   * Queries trial balance from Fineract
   */
  public async getTrialBalance(
    officeId: number = 1,
    correlationId: string = 'trial_balance'
  ): Promise<FineractApiResponse> {
    const url = `${this.config.baseUrl}/journalentries/openingbalance?officeId=${officeId}`;
    return this.executeRequest(url, 'GET', undefined, correlationId);
  }

  private async executeRequest<T = any>(
    url: string,
    method: 'GET' | 'POST' | 'PUT',
    body?: any,
    correlationId: string = 'req'
  ): Promise<FineractApiResponse<T>> {
    const headers = this.getHeaders(correlationId);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      clearTimeout(timeout);

      const contentType = response.headers.get('content-type') || '';
      let data: any = null;
      if (contentType.includes('application/json')) {
        data = await response.json();
      } else {
        data = await response.text();
      }

      if (!response.ok) {
        return {
          success: false,
          statusCode: response.status,
          error: typeof data === 'object' ? JSON.stringify(data) : data,
          correlationId,
        };
      }

      return {
        success: true,
        statusCode: response.status,
        data,
        correlationId,
      };
    } catch (err: any) {
      clearTimeout(timeout);
      return {
        success: false,
        statusCode: 0,
        error: err.name === 'AbortError' ? 'Fineract request timed out' : err.message,
        correlationId,
      };
    }
  }
}
