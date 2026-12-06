# Gol. 

#### **Cairo University** 



<!-- Start of picture text -->
i yalit iasla<br><!-- End of picture text -->

#### **Faculty of Computers and Artificial Intelligence** 

## **Course Code: CS352** 

## **Advanced Software Engineering** 

## **Paylink** 

### **Team** 

|**ID**|**Name**|
|---|---|
|20240604|Moaz Amin Mahmoud (Leader)|
|20240161|Hossam Hatem Abd Al-Gamel|
|20240640|Nour Al-Din Mohamed|
|20240212|Zyad Reda Kamal|



### **TA. Mennat Allah Mamdouh** 

### **Framework: NodeNestJS** 

##### **PAYLINK — REQUIREMENTS PACK (PHASE 1)** 

- **Project:** PayLink — bill-payment and digital-wallet backend 

- **Document:** Requirements: problem summary, stakeholders, user stories, non-functional requirements 

- **Version / date:** 1.0 — 2026-11-23 

- **Sources:** PayLinkYearWorkProject-StudentBrief.pdf, Prompt 1, Prompt 2 

- **Currency / arithmetic:** EGP only; exact decimal types <mark>(BigDecimal</mark> or equivalent), never floating point 

- **Priorities: Must** = required for Phase 1/final release, **Should** = important, **Could** = optional 

##### **1. PROBLEM SUMMARY** 

PayLink is an Egyptian fintech company, comparable to Fawry or Vodafone Cash, that lets customers pay utility bills from a digital wallet through the mobile app or through agents operating PayLink terminals. Today's process is manual and error-prone: customers queue at utility offices, billers want fast and correct settlement, and any double charge or charge for a payment the biller never received destroys customer trust and can trigger regulatory problems. 

The team must build a new backend that is correct with money, easy to extend with new billers, and able to survive the busiest day of the month. It covers accounts and wallets, a biller catalog, payment orchestration, one integration adapter per biller, fees and commissions, notifications, fraud checks, and nightly reconciliation. All business numbers (limits, fees, promotion window, timeout, retry schedule) live in configuration; core rules (state machine, 40% commission, velocity rule, 10-second timeout, retry counts) are fixed. 

A payment starts with an inquiry, adds a service fee, passes fraud checks, holds the total in the wallet, calls the biller, and finishes as <mark>Completed, Failed</mark> (then <mark>Refunded</mark> ), or <mark>Unknown.</mark> Money is never overwritten directly: every movement writes an immutable <mark>LedgerEntry</mark> and balances are derived from the ledger. <mark>Unknown</mark> payments stay held; they are never refunded automatically until the biller or a settlement file confirms non-receipt. Duplicate requests are handled with idempotency keys; TopUpNet callbacks and settlement files are deduplicated. Every money movement and administrative action is written to an append-only audit log. 

Why this is hard: every step can fail. The eight hard cases that must be tested are (1) duplicate payment request, (2) a 12-second biller response -> <mark>Unknown,</mark> (3) AquaCo refusal -> <mark>Failed</mark> + refund + SMS, (4) two concurrent payments where only one is affordable, (5) SMS provider down at completion, (6) duplicate TopUpNet success callback, (7) settlement file disagreeing with a <mark>Failed</mark> payment, and (8) adding a new biller without touching other modules. A later change request (ElectroCo API v2: renamed fields, amounts in piasters, signed requests) must be absorbed by changing only the ElectroCo integration. 

Success measures: no double charges, no negative balances, no silent balance edits, 100% audit coverage of money movements, >=100 payments/second sustained for one minute against mock billers, one biller's outage must not block other billers, and adding a biller must touch only the Biller Integration module plus configuration. 

##### **2. STAKEHOLDERS** 

- **Customers (e.g. Sara)** 

   - **Role / interest:** Pay utility bills from a wallet via app; may be Basic or Verified 

   - **What they need from PayLink:** Correct bill amount and fee before paying; safe funds (hold -> charge/refund); SMS + push outcome; clear reasons for rejection; visible available and held balances and history 

   - **Influence / power:** High — primary user; trust and adoption depend on correctness 

- **Agents (shop owners with PayLink terminal)** 

   - **Role / interest:** Accept cash and pay bills on a customer's behalf; earn commission 

   - **What they need from PayLink:** Fund payments from their own wallet; earn 40% of the fee on <mark>Completed;</mark> see status in-terminal; receive their own notifications; not subject to the customer velocity rule 

   - **Influence / power:** Medium — main offline channel; commission drives participation 

- **Admins** 

   - **Role / interest:** Manage billers, services, required fields, fee rules, promotions, fee/limit values; view daily totals 

   - **What they need from PayLink:** Runtime configuration without redeploy; protected core rules; audit trail of every change; dashboards for payments, gross fees, commissions, net fees, failures per biller 

   - **Influence / power:** High — own catalog, pricing and configuration 

- **Support employees** 

   - **Role / interest:** Resolve complaints, search payments, explain statuses, block/unblock accounts 

   - **What they need from PayLink:** Full payment history (transitions, ledger entries, requeries, callbacks, notification status); search by PayLink or biller reference; mandatory reason for block/unblock; read-only history 

   - **Influence / power:** Medium — day-to-day incident handling and fraud containment 

- **Finance / reconciliation analysts** 

   - **Role / interest:** Match biller settlement files against PayLink records 

   - **What they need from PayLink:** Nightly per-biller reconciliation report; difference report for mismatches; resolution of <mark>Unknown</mark> payments only on confirmed receipt/nonreceipt; exact decimal totals 

   - **Influence / power:** High — financial accuracy and settlement 

- **Compliance officers / auditors** 

   - **Role / interest:** Prove who did what, when and why 

   - **What they need from PayLink:** Append-only audit log for 100% of money movements and admin/support actions, retained 5 years, containing no secrets or full card data; searchable by reference, actor, date 

   - **Influence / power:** High (regulatory) — can block release if audit is incomplete 

- **Risk / fraud managers** 

   - **Role / interest:** Stop abuse without blocking legitimate customers 

   - **What they need from PayLink:** Daily and single-payment limit checks, blocked-account check, velocity chain (>5 payments in 60 s -> 10-minute block), audited support override 

   - **Influence / power:** Medium — defines fraud rules 

- **Operations / SRE / engineers** 

   - **Role / interest:** Run, monitor and recover the system 

   - **What they need from PayLink:** Persisted timers and retry state surviving restarts; biller isolation; health checks; Docker Compose stack; CI pipeline with coverage; clear failure logs 

   - **Influence / power:** High — owns availability and resilience 

- **Developers & QA (the team)** 

   - **Role / interest:** Build and test the system with AI assistance 

   - **What they need from PayLink:** Testable modules, >=25 prioritised Given/When/Then stories, 5 design patterns, TDD evidence, >=70% domain coverage, OpenAPI spec, prompt log 

   - **Influence / power:** High — implementation owner 

- **Management / product owner** 

   - **Role / interest:** Business performance, revenue and cost of failures 

   - **What they need from PayLink:** Daily totals, fee income vs commission paid, minimal financial/regulatory loss, on-time Phase 1 (25 Nov) and final (18 Dec) delivery 

   - **Influence / power:** High — approves scope and priorities 

- **Billers — ElectroCo, AquaCo, TopUpNet, NetCo (mock servers)** 

   - **Role / interest:** Receive payments and report results 

   - **What they need from PayLink:** Correct protocol per biller (REST/JSON, SOAP-style XML, async REST + callbacks, daily CSV batch); unique references; status queries and settlement files 

   - **Influence / power:** Medium — external dependencies; their outages and formats drive adapter design 

- **SMS / push / email providers** 

   - **Role / interest:** Deliver customer and agent notifications 

   - **What they need from PayLink:** Retryable send API and failure codes; 4 total attempts with backoff before marking undelivered 

   - **Influence / power:** Low–medium — provider outages must not change payment state 

- **Regulator / central bank context** 

   - **Role / interest:** Protect depositors' money and require traceability 

   - **What they need from PayLink:** Immutable ledger, no negative balances, auditability, controlled refunds, no double charging 

   - **Influence / power:** High (external) — compliance constraint on all design decisions 

- **Primary actors:** Customer, Agent, Admin, Support employee, Biller, Operations engineer. 

- **Secondary actors:** Finance analyst, Compliance officer/auditor, Risk manager, Notification provider, Regulator, Developer/QA, Management. 

##### **3-Functional Requirements** 

|**ID**|**Requirement**|**Priority**|
|---|---|---|
|FR-1|A customer can register and has a basic verification level|Must|
|FR-2|A customer can be upgraded to verified, which raises limits|Should|
|FR-3|A customer can view wallet balance (available and held) and<br>transaction history|Must|
|FR-4|A customer can top up the wallet (simulated card or agent cash)|Must|
|FR-5|Every balance change creates a ledger entry; balances are<br>computed from the ledger|Must|
|FR-6|An admin can add, edit and disable billers and services|Must|
|FR-7|A customer can see the list of billers and the input fields each<br>requires|Must|
|FR-8|A customer can run a bill inquiry and see the amount, fee and total<br>before paying|Must|
|FR-9|A customer can pay a bill from the wallet|Must|
|FR-10|A repeated request with the same idempotency key returns the<br>original result|Must|
|FR-11|A payment follows the life cycle in section 2.5 and no other<br>transitions|Must|
|FR-12|Funds are held before the biller is called and released if the<br>payment fails|Must|
|FR-13|A payment that times out becomes Unknown and is re-queried by<br>the retry rules|Must|
|FR-14|The system accepts asynchronous callbacks from TopUpNet and<br>ignores duplicates|Must|
|FR-15|The system supports at least 3 billers with different formats<br>(ElectroCo, AquaCo, TopUpNet); NetCo batch is optional|Must|
|FR-16|Fees follow the rules in section 2.6, including the promotion period|Must|
|FR-17|An agent can pay on behalf of a customer and earns commission|Should|
|FR-18|Payments above the single-payment limit or the daily limit are|Must|



|**ID**|**Requirement**|**Priority**|
|---|---|---|
||rejected with a clear reason||
|FR-19|More than 5 payments in 60 seconds blocks the account for 10<br>minutes|Should|
|FR-20|A support employee can search a payment by reference and see its<br>full history|Must|
|FR-21|A support employee can block and unblock an account|Should|
|FR-22|A customer receives an SMS and a push message on completion<br>and on failure|Must|
|FR-23|Failed notifications are retried 3 times then marked undelivered|Should|
|FR-24|An admin can edit fee and limit values without redeploying|Should|
|FR-25|Every money movement and admin action is written to an audit log|Must|
|FR-26|The system produces a daily reconciliation report from a settlement<br>file|Should|
|FR-27|A customer can request a refund of a completed payment; support<br>approves it|Could|
|FR-28|An admin can view daily totals: payments, fees earned,<br>commissions paid, failures per biller|Could|



##### **4. NON-FUNCTIONAL REQUIREMENTS** 

Each NFR has a numeric target and a stated way to measure or verify it in CI or tests. 

- **NFR-1: Correctness — no double charges, no negative balances (Priority: Must)** 

   - **Measurable target:** 0 double charges and 0 negative wallet balances in all concurrency and duplicate tests; 100% of idempotent replays return the original result and create 0 extra ledger entries 

   - **How to measure / verify:** Automated test suite for all 8 hard cases in §2.7 of the brief (duplicate request, 12 s response, AquaCo refusal, concurrent spend of a single balance, SMS outage, duplicate callback, settlement mismatch, new biller); run in CI on every push 

- **NFR-2: Performance — sustained throughput (Priority: Must)** 

   - **Measurable target:** >=100 successful payments/second sustained for 60 seconds against the mock billers; p95 internal API latency (excluding biller wait) <=500 ms 

   - **How to measure / verify:** Load test (e.g. k6/JMeter) in CI or a documented local run; report achieved rate, p95/p99 latency and error count 

- **NFR-3: Resilience — biller isolation (Priority: Must)** 

   - **Measurable target:** When any one biller is unavailable, success rate for payments to the other live billers remains 100%; no manual restart needed to resume service 

   - **How to measure / verify:** Chaos test that stops each mock biller in turn (including a 12 s slow response) and asserts other billers' payments still reach <mark>Completed</mark> 

- **NFR-4: Modifiability — new biller / API change isolation (Priority: Must)** 

   - **Measurable target:** Adding a biller or applying the ElectroCo v2 change (renamed fields, piasters, signed requests) modifies files only in the Biller Integration module plus configuration: 0 changes in other modules 

   - **How to measure / verify:** CI check on the git diff of the change-request branch; report lists exactly the changed files and shows other modules untouched 

- **NFR-5: Auditability — complete audit trail (Priority: Must)** 

   - **Measurable target:** 100% of money movements and admin/support actions have an audit record containing actor, timestamp and reason; 0 movements without a record 

   - **How to measure / verify:** Integration test comparing every <mark>LedgerEntry</mark> and admin action to its audit record; scan of a seeded data set, reported in CI 

- **NFR-6: Testability — domain coverage (Priority: Must)** 

   - **Measurable target:** >=70% line coverage on domain logic; 1 automated test per hard case; TDD evidence for >=3 features (failing test commit -> code commit -> cleanup) 

   - **How to measure / verify:** Coverage tool in the pipeline, coverage badge/report, commit-history review and test count in the final report 

- **NFR-7: Security — callbacks, access control and secrets (Priority: Must)** 

   - **Measurable target:** 100% of TopUpNet callbacks with missing/invalid HMAC-SHA256 X- <mark>Signature</mark> return 401 and change nothing; 100% of role-protected endpoints reject unauthorized callers; 0 secrets or full card numbers in logs, audit records or reports 

   - **How to measure / verify:** Contract tests for valid/invalid/replayed callbacks; role-based authorization tests; automated secret scan of logs and audit fixtures 

- **NFR-8: Reliability / recoverability — timers and state survive restarts (Priority: Must)** 

   - **Measurable target:** 0 lost or duplicated re-query (1/5/15 min), velocity-block (10 min), notification-retry and audit records after a restart; payments in <mark>Unknown</mark> keep funds held for at most 3 business days before an evidenced resolution 

   - **How to measure / verify:** Restart tests that kill and restart the service mid-timer; assertions on persisted due times; scheduler checks for exactly-once execution 

- **NFR-9: Data integrity — exact money arithmetic and immutable records (Priority: Must)** 

   - **Measurable target:** 0 floating-point types used for money; 0 successful updates/deletes of ledger or audit records; 0.10 + 0.20 = 0.30 exactly; balances always equal the sum of ledger entries 

   - **How to measure / verify:** Static check/type review of money fields; unit tests for decimal arithmetic; repository-level tests that attempt update/delete and expect rejection 

- **NFR-10: Configuration — runtime changes without redeploy (Priority: Should)** 

   - **Measurable target:** Fee, promotion and payment/top-up limit changes visible to all running instances within 60 seconds, with 0 restarts; 100% of attempts to edit core rules (40% commission, velocity, 10 s timeout, retry schedule) refused 

   - **How to measure / verify:** Integration test with two app instances sharing configuration; change through admin API and assert both instances use new values; negative test for protected settings 

- **NFR-11: Deployability / operability (Priority: Must)** 

   - **Measurable target:** From a clean clone, <mark>docker compose</mark> up starts application + database + 3 mock billers and a health check returns healthy; push to <mark>main</mark> deploys locally with a documented rollback step 

   - **How to measure / verify:** Clean-clone smoke test in the pipeline; health endpoint check; runbook with rollback command and verified execution 

- **NFR-12: Compliance — retention and traceability (Priority: Must)** 

   - **Measurable target:** Audit records retained >=5 years; 100% of state transitions carry timestamp and trigger; support can retrieve any payment by PayLink or biller reference in <=2 seconds 

   - **How to measure / verify:** Retention configuration review; history query tests; timed search test over a seeded data set 

_Prioritised summary:_ NFR-1, 2, 3, 4, 5, 6 are the six required measurable NFRs from the brief; NFR-7–12 add security, restart safety, data integrity, runtime configuration, deployment and compliance guarantees that the functional stories depend on. 

##### **5. RESOLVED AMBIGUITIES AND DECISIONS** 

These decisions were taken from the structured clarification rounds in the two prompt logs; they are the assumptions that make the user stories testable. 

- **Limits** 

   - _Question:_ What do limits count, and when are they consumed? 

   - _Decision:_ Principal only (fees excluded); Cairo calendar day; consumed on <mark>FundsHeld,</mark> including <mark>SentToBiller</mark> and <mark>Unknown;</mark> restored on <mark>Failed</mark> -> <mark>Refunded</mark> , including an <mark>Unknown</mark> payment later refused. Single-payment bounds (5–10,000) checked before daily limits. 

- **Agent payments** 

   - _Question:_ Whose limits and velocity apply? 

   - _Decision:_ Customer's limits and account status apply; the agent's wallet is funded; agent activity is not velocity-blocked by customer traffic. 

- **Top-ups** 

   - _Question:_ Caps and card behaviour? 

   - _Decision:_ Daily top-up caps 30,000 (Basic) / 100,000 (Verified); no maximum wallet balance; valid mock cards succeed, invalid cards fail; agent cash debits the agent's wallet. 

- **Fees / rounding** 

   - _Question:_ Rounding, boundaries, promotion timing? 

   - _Decision:_ 2 decimals, <mark>HALF</mark> _ <mark>UP</mark> ; internet exactly 200.00 -> 2.00, strictly above -> 4.00; promotion dates inclusive, evaluated in customer time at payment time; no overlapping promotions, promoted biller changeable mid-promotion. 

- **Agent commission** 

   - _Question:_ When and how much? 

   - _Decision:_ 40% of the service fee, 2 decimals <mark>HALF</mark> _ <mark>UP</mark> , credited only on <mark>Completed</mark> (including delayed resolution), 0.00 during promotions. 

- **Idempotency** 

   - _Question:_ Scope, TTL, conflicts? 

   - _Decision:_ Composite key <mark>(customer/agent ID, endpoint, key)</mark> , TTL 24 h; different payload or in-flight duplicate -> <mark>409 Conflict;</mark> rejected results are cached and need a new key to retry. 

- **Unknown** 

   - _Question:_ Duration, customer view, conflicts? 

   - _Decision:_ Max 3 business days, then resolve only with reconciliation evidence; customer sees <mark>"Sent</mark> / <mark>Processing"</mark> and cannot retry the same bill; discrepancies go to the admin difference report; timers persisted for restart safety. 

- **Callbacks** 

   - _Question:_ Authentication and duplicates? 

   - _Decision:_ HMAC-SHA256 <mark>X-Signature</mark> (invalid -> <mark>401</mark> ), deduplicated by PayLink payment reference (duplicate -> <mark>200</mark> OK, unknown reference -> <mark>404)</mark> ; callbacks are TopUpNet-only, settlement files apply to all billers. 

- **Quotes** 

   - _Question:_ Validity and amount changes? 

   - _Decision:_ 7-day validity with locked amount; fee re-evaluated at payment time and customer re-confirms if changed. 

- **NetCo** 

   - _Question:_ Batch behaviour? 

   - _Decision:_ Optional; 10 s timeout applies to live billers only; NetCo stays in <mark>FundsHeld</mark> until the daily CSV upload ( <mark>SentToBiller)</mark> , resolves via next-morning result file or reconciliation; malformed/missing result file leaves it unresolved and flagged. 

- **Velocity** 

   - _Question:_ What counts and what does the block stop? 

   - _Decision:_ Only distinct <mark>Initiated</mark> requests (idempotent replays excluded, rejected requests included); 6th blocks payments and top-ups for 10 minutes; read-only access and in-flight payments continue; support may override; block persisted. 

- **Notifications** 

   - _Question:_ Which events and retry policy? 

   - _Decision:_ SMS + push/in-app on <mark>Completed</mark> and <mark>Failed</mark> ; <mark>Rejected</mark> is synchronous only; 4 attempts total (initial + 3 retries at 10 s, 45 s, 2.5 min), persisted per channel; provider failure never changes payment state. 

- **Runtime config** 

   - _Question:_ What can admins edit? 

   - _Decision:_ Fees, promotions and payment/top-up limits only; 40% commission, velocity, 10 s timeout and retry schedules stay in static configuration. 

- **Audit / refunds** 

   - _Question:_ Audit guarantees and completed refunds? 

   - _Decision:_ Audit written in the same DB transaction as the ledger/admin action, appendonly, retained 5 years, no secrets; denied attempts logged separately. <mark>FR-27</mark> postcompletion refunds deferred to keep <mark>Completed</mark> final. 

- **Daily totals** 

   - _Question:_ What is counted? 

   - _Decision:_ Strictly <mark>Failed</mark> payments per biller ( <mark>Rejected/Unknown</mark> separate); columns <mark>Gross Fees</mark> / <mark>Commissions Paid</mark> / <mark>Net Fees</mark> ; attributed to the Cairo day the payment reaches its final state. 

##### **6-Design patterns (6 applied)** 

|**Pattern**|**Diagram evidence**|
|---|---|
|**Adapter**|BillerAdapter <<interface>>with|
||ElectroCoAdapter,AquaCoAdapter,|
||TopUpNetAdapter,NetCoBatchAdapterrealizations;<br>hides REST/JSON, SOAP/XML, async callback and CSV batch<br>formats.|
|**Factory**|BillerAdapterFactory.createAdapter(biller)|
||→BillerAdapter;adding a biller or applying ElectroCo v2<br>touches only this package.|
|**Strategy**|FeeStrategy <<interface>>realized by|
||FixedFeeStrategy,PercentageFeeStrategy,|
||TieredFeeStrategy; Promotion is evaluated in|



|**Pattern**|**Diagram evidence**|
|---|---|
||Africa/Cairo at payment time.|
|**State**|PaymentStateHandler <<interface>>+ 8 concrete<br>state classes; Payment delegates via domain methods|
||holdFunds(),markSent(), complete(), fail(),<br>markUnknown(),refund().|
|**Chain of Responsibility**|FraudCheckHandler self-associationnextHandler;|
||AccountStatusCheck →VelocityCheck →|
||SinglePaymentLimitCheck →DailyLimitCheck.|
|**Value Object / Immutable**|Money,IdempotencyKey, BillQuote,|
|**Record**|InputFieldDefinition,Promotionare value<br>objects; LedgerEntry,PaymentTransition,|
||BillerCallbackLog,DiscrepancyItem,<br>AuditLogEntry are immutable/append-only.|



##### **7. FUNCTIONAL REQUIREMENTS (USER STORIES)** 

Total active user stories: **27** (exceeding the minimum 25 required; <mark>FR-27</mark> is deferred out of scope to preserve <mark>Completed</mark> as a strict terminal state). 

###### **FR-1: Customer Registration with Basic Verification (Priority: Must)** 

**User Story:** As a new customer, I want to register an account, so that I get a wallet and can start paying bills at the Basic verification level. 

**Acceptance Criteria:** 

1. **Happy path** 

   - **Given** a visitor with a valid, unregistered Egyptian mobile number 

   - **When** they submit valid registration details and confirm the one-time code 

   - **Then** a customer account is created with level Basic and a wallet is created with 

<mark>available</mark> _ <mark>balance</mark> = <mark>0.00</mark> and <mark>held</mark> _ <mark>balance</mark> = <mark>0.00</mark> EGP. 

2. **Basic limits applied** 

   - **Given** a newly registered Basic customer 

   - **When** their limits are read 

   - **Then** the daily payment limit is 5,000.00 EGP, the daily top-up limit is 30,000.00 EGP, and single-payment limits are min 5.00 and max 10,000.00 EGP. 

3. **Duplicate registration** 

   - **Given** a customer already registered with mobile number <mark>01012345678</mark> 

   - **When** a visitor registers again with the same number 

   - **Then** the request is rejected with an <mark>"already registered"</mark> error and no account or wallet is created. 

4. **Invalid data** 

   - **Given** a visitor submits a malformed mobile number or omits required fields 

   - **When** they submit the registration 

   - **Then** the request is rejected with field-level validation errors and no account is created. 

###### **FR-2: Upgrade Customer to Verified (Priority: Should)** 

**User Story:** As a customer, I want to be upgraded to Verified by submitting documents, so that my daily payment limit rises to 30,000 EGP. 

**Acceptance Criteria:** 

1. **Happy path** 

   - **Given** a Basic customer who submitted the required documents and whose verification is approved 

   - **When** the upgrade is applied 

   - **Then** the level becomes Verified, the daily payment limit becomes 30,000.00 EGP and the daily top-up limit 100,000.00 EGP immediately, and an audit record (actor, timestamp) is stored. 

2. **Immediate effect on the same day** 

   - **Given** a Basic customer who already consumed 4,900.00 EGP principal today 

   - **When** they are upgraded and then pay a 1,000.00 EGP bill 

   - **Then** the payment is accepted, because today's 4,900.00 + 1,000.00 is within 30,000.00. 

3. **Documents missing or rejected** 

   - **Given** a Basic customer with missing, invalid or rejected documents 

   - **When** the upgrade is attempted 

   - **Then** the account stays Basic, the 5,000 limit stays in force, and the customer is shown the reason. 

4. **Downgrade** 

   - **Given** a Verified customer who consumed 6,000.00 EGP principal today and is downgraded to Basic 

   - **When** they initiate a new 100.00 EGP payment 

   - **Then** the payment is <mark>Rejected</mark> (daily limit exceeded), while payments already in flight are unaffected. 

5. **Already verified** 

   - **Given** a customer already Verified 

   - **When** an upgrade is requested again 

   - **Then** the system returns a no-change response and nothing is modified. 

###### **FR-3: View Wallet Balance and Transaction History (Priority: Must)** 

**User Story:** As a customer, I want to view my available balance, held balance and transaction history, so that I know what I can spend and what happened to my money. 

**Acceptance Criteria:** 

1. **Happy path** 

   - **Given** a wallet whose ledger yields available 700.00 EGP and held 102.50 EGP 

   - **When** the customer opens the wallet screen 

   - **Then** <mark>available</mark> _ <mark>balance</mark> = <mark>700.00</mark> and <mark>held</mark> _ <mark>balance</mark> = <mark>102.50</mark> are shown, both computed from the ledger. 

2. **History** 

   - **Given** a customer with more than 50 transactions 

   - **When** they request their history 

   - **Then** entries are returned newest first and paginated, each with type, amount, payment status, and timestamp. 

3. **Status wording for pending payments** 

   - **Given** a payment in <mark>SentToBiller</mark> or <mark>Unknown</mark> 

   - **When** the customer views the history 

   - **Then** the payment is displayed as <mark>"Sent</mark> / <mark>Processing"</mark> and its amount appears under the held balance. 

4. **New wallet** 

   - **Given** a customer with no transactions 

   - **When** they view the wallet 

   - **Then** both balances show 0.00 EGP and the history is an empty list (no error). 

5. **Access control** 

   - **Given** customer A is authenticated 

   - **When** they request customer B's wallet or history 

   - **Then** access is denied and no data is disclosed. 

###### **FR-4: Top Up the Wallet (Simulated Card or Agent Cash) (Priority: Must)** 

**User Story:** As a customer, I want to top up my wallet by simulated card or by handing cash to an agent, so that I have funds to pay bills. 

**Acceptance Criteria:** 

1. **Card top-up, happy path** 

   - **Given** a customer with a valid mock card and a remaining daily top-up allowance 

   - **When** they top up 500.00 EGP 

   - **Then** the card succeeds, a top-up ledger entry of +500.00 is created, and 

<mark>available</mark> _ <mark>balance</mark> increases by 500.00. 

2. **Invalid card** 

   - **Given** a customer using an invalid mock card 

   - **When** they attempt a top-up 

   - **Then** it fails, no ledger entry is created, and the balance is unchanged. 

3. **Agent cash top-up, happy path** 

   - **Given** an agent with an agent-wallet balance of 2,000.00 EGP and a valid customer wallet 

   - **When** the agent records a 300.00 EGP cash top-up for the customer 

   - **Then** the agent wallet is debited 300.00 and the customer wallet credited 300.00, each through a ledger entry. 

4. **Agent balance insufficient** 

   - **Given** an agent with 100.00 EGP in their wallet 

   - **When** they try to top up a customer by 300.00 EGP 

   - **Then** the top-up is rejected and neither wallet changes. 

5. **Top-up cap exceeded** 

   - **Given** a Basic customer who topped up 29,800.00 EGP today (Cairo day) 

   - **When** they request another 500.00 EGP top-up 

   - **Then** it is rejected with <mark>"top-up limit exceeded"</mark> (30,000.00 for Basic, 100,000.00 for Verified). 

6. **No balance ceiling** 

   - **Given** a customer with 250,000.00 EGP available 

   - **When** they top up within their daily cap 

   - **Then** the top-up succeeds, because there is no maximum wallet balance. 

7. **Invalid amount** 

   - **Given** a top-up request of 0, a negative value, or more than 2 decimals 

   - **When** it is submitted 

   - **Then** it is rejected with a validation error and no ledger entry is created. 

###### **FR-5: Immutable Ledger and Computed Balances (Priority: Must)** 

**User Story:** As a finance controller, I want every balance change recorded as an immutable ledger entry and balances computed from those entries, so that the wallet is auditable and can never be silently altered. **Acceptance Criteria:** 

1. **Entry per change** 

   - **Given** a wallet with available 1,000.00 EGP 

   - **When** 102.50 EGP is held for a payment 

   - **Then** ledger entries move 102.50 from available to held, giving available 897.50 and held 102.50, each equal to the sum of its entries. 

2. **Immutability** 

   - **Given** an existing <mark>LedgerEntry</mark> 

   - **When** any user or process tries to update or delete it 

   - **Then** the operation is rejected; corrections are made only by a new reversing entry referencing the original. 

3. **No direct overwrite** 

   - **Given** the wallet service 

   - **When** a request tries to set <mark>available</mark> _ <mark>balance</mark> or <mark>held</mark> _ <mark>balance</mark> directly 

   - **Then** it is rejected and no balance changes. 

4. **Exact decimals** 

   - **Given** ledger entries of 0.10 and 0.20 EGP 

   - **When** the balance is computed 

   - **Then** the result is exactly 0.30 EGP. 

5. **Atomicity** 

   - **Given** a hold that writes two ledger entries 

   - **When** the second write fails 

   - **Then** neither entry persists and balances are unchanged. 

6. **Commission entries** 

   - **Given** a completed agent payment with a 1.00 EGP commission 

   - **When** completion is processed 

   - **Then** a separate ledger entry credits 1.00 EGP to the agent's wallet, referencing the payment. 

###### **FR-6: Admin Manages Billers, Services and Promotions (Priority: Must)** 

**User Story:** As an admin, I want to add, edit and disable billers and services (including the fee promotion), so that the service catalog and pricing stay accurate and controlled. 

**Acceptance Criteria:** 

1. **Add** 

   - **Given** an authenticated admin 

   - **When** they create a biller (e.g. NetCo) with a service, required input fields, fee rule and active status 

   - **Then** it is saved and appears in the customer-facing list. 

2. **Edit** 

   - **Given** an existing active biller 

   - **When** the admin edits its input fields or fee rule 

   - **Then** the change applies to new inquiries and payments only; payments already in progress are unaffected. 

3. **Disable** 

   - **Given** an active biller with a payment currently <mark>SentToBiller</mark> 

   - **When** the admin disables the biller 

   - **Then** it disappears from the customer list, new payments to it are rejected, and the inflight payment continues through its life cycle. 

4. **Promotion setup** 

   - **Given** an admin configuring a 0 EGP fee promotion for one biller with start and end dates 

   - **When** they save it and no other promotion overlaps those dates 

   - **Then** the promotion is stored with inclusive dates. 

5. **Overlapping promotion** 

   - **Given** an active promotion for ElectroCo from 1 to 10 Dec 

   - **When** the admin creates another promotion overlapping 5 to 15 Dec 

   - **Then** the save is rejected with an overlap error. 

6. **Change promoted biller mid-promotion** 

   - **Given** a running promotion on NetCo 

   - **When** the admin switches the promoted biller to AquaCo 

   - **Then** payments evaluated after the change pay AquaCo's 0.00 fee and NetCo's standard fee, and the change is audited. 

7. **Authorization and audit** 

   - **Given** a non-admin user 

   - **When** they call a biller-management operation 

   - **Then** access is denied and logged; every successful change stores admin ID, timestamp and before/after values. 

###### **FR-7: View Billers and Required Input Fields (Priority: Must)** 

**User Story:** As a customer, I want to see the available billers and the fields each requires, so that I know what information to provide before paying. 

###### **Acceptance Criteria:** 

1. **Happy path** 

   - **Given** active billers ElectroCo, AquaCo, TopUpNet and NetCo 

   - **When** the customer opens the biller list 

   - **Then** all four are shown with their services, and selecting one shows its required inputs 

(e.g. subscriber number, mobile number). 

2. **Disabled biller hidden** 

   - **Given** AquaCo is disabled 

   - **When** the customer opens the list 

   - **Then** AquaCo is not shown. 

3. **Field metadata** 

   - **Given** a biller field with a format rule (e.g. 11-digit mobile number) 

   - **When** the customer views the form definition 

   - **Then** each field returns label, type, mandatory flag and validation rule. 

###### **FR-8: Bill Inquiry with Amount, Fee, Total and Quote (Priority: Must)** 

**User Story:** As a customer, I want to run a bill inquiry and see the amount, fee and total before paying, so that I know the exact cost and can decide whether to proceed. 

###### **Acceptance Criteria:** 

1. **Fixed fee** 

   - **Given** a valid ElectroCo subscriber with a 100.00 EGP bill 

   - **When** the customer runs an inquiry 

   - **Then** the response shows amount 100.00, fee 2.50, total 102.50, and a quote valid for 7 days with the amount locked. 

2. **Percentage and tiered fees (** **<mark>HALF_UP)</mark>** 

   - **Given** a TopUpNet top-up of 150.50 EGP, a TopUpNet top-up of 50.00 EGP, a NetCo bill of 200.00 EGP, and a NetCo bill of 200.01 EGP 

   - **When** inquiries are run 

   - **Then** fees are 2.26 (1.5% = 2.2575 rounded up), 1.00 (1.5% = 0.75, minimum 1.00), 2.00 (200.00 is not above 200), and 4.00 respectively. 

3. **Promotion** 

   - **Given** an active 0 EGP fee promotion on NetCo, with the customer's date within the inclusive start/end dates 

   - **When** the customer runs a NetCo inquiry 

   - **Then** the fee is 0.00 and the total equals the principal. 

4. **Expired quote** 

   - **Given** a quote created 8 days ago 

   - **When** the customer tries to pay with it 

   - **Then** the payment is refused as <mark>"quote expired"</mark> and the customer must run a new inquiry. 

5. **Invalid account or biller unavailable** 

   - **Given** an invalid subscriber number, or a biller that does not answer the inquiry 

   - **When** the inquiry runs 

   - **Then** a clear error is shown, no payment is created, and no funds are affected. 

6. **Out-of-range amount** 

   - **Given** a bill principal below 5.00 or above 10,000.00 EGP 

   - **When** the inquiry runs 

   - **Then** the response states the amount is outside the allowed single-payment limits. 

###### **FR-9: Pay a Bill from the Wallet (Priority: Must)** 

**User Story:** As a customer (or an agent acting for a customer), I want to pay a bill from my wallet, so that my bill is settled without cash. 

**Acceptance Criteria:** 

1. **Happy path** 

   - **Given** a customer with available 500.00 EGP, a valid quote for a 100.00 EGP electricity bill (fee 2.50), and passing fraud checks 

   - **When** they confirm payment 

   - **Then** the payment moves <mark>Initiated</mark> -> <mark>FundsHeld</mark> (102.50 held), -> 

      - <mark>SentToBiller,</mark> and on biller confirmation -> <mark>Completed</mark> . 

2. **Insufficient funds** 

   - **Given** a customer with available 50.00 EGP 

   - **When** they pay a bill with total 102.50 EGP 

   - **Then** the payment moves <mark>Initiated</mark> -> <mark>Rejected</mark> , nothing is held, and an 

      - <mark>"insufficient funds"</mark> reason is returned. 

3. **Daily limit: exact boundary allowed, fees excluded** 

   - **Given** a Basic customer who has consumed 4,950.00 EGP principal today (Cairo day) 

   - **When** they pay a 50.00 EGP bill with a 2.50 fee 

   - **Then** the payment is accepted, since principal 4,950.00 + 50.00 = 5,000.00 and fees are excluded. 

4. **Daily limit exceeded** 

   - **Given** the same customer 

   - **When** they pay a 50.01 EGP bill 

   - **Then** the payment is <mark>Rejected</mark> with <mark>"daily limit exceeded".</mark> 

5. **Agent payment uses customer limit** 

   - **Given** an agent paying 100.00 EGP for a Basic customer who has consumed 4,950.00 EGP today 

   - **When** the payment is initiated 

   - **Then** it is <mark>Rejected,</mark> because the customer's daily limit applies, not the agent's. 

6. **Account status and velocity** 

   - **Given** an account blocked for velocity, or an account with 5 payments in the last 60 seconds 

   - **When** it submits a payment (the 6th in the window, or any payment while blocked) 

   - **Then** the payment is <mark>Rejected,</mark> the account is blocked for 10 minutes (if newly triggered), and the unblock time is shown. 

7. **Same bill already in progress** 

   - **Given** a payment for the same biller and bill identifier in <mark>SentToBiller</mark> or <mark>Unknown</mark> 

   - **When** the customer tries to pay that bill again 

   - **Then** the request is blocked until the first payment reaches a final state. 

8. **Quote total changed at payment time** 

   - **Given** a quote obtained during a promotion (fee 0.00) and the promotion has ended at payment time 

   - **When** the customer pays 

   - **Then** the fee is evaluated at payment time and the customer must re-confirm the new total before funds are held. 

9. **Amount mismatch rejected by biller** 

   - **Given** a payment in <mark>SentToBiller</mark> whose locked amount no longer matches the biller's bill 

   - **When** the biller rejects due to the amount mismatch 

   - **Then** the payment becomes <mark>Failed</mark> , then <mark>Refunded</mark> with the full held amount (bill + fee) released. 

###### 10. **Agent commission** 

- **Given** an agent paying a 100.00 EGP electricity bill (fee 2.50) 

- **When** the payment reaches <mark>Completed</mark> 

- **Then** the agent wallet is credited 1.00 EGP (40% of the fee); during a promotion (fee 0.00) the commission is 0.00 and, for a fee of 2.26, it is 0.90. 

###### **FR-10: Idempotent Payment Requests (Priority: Must)** 

**User Story:** As a customer or client application, I want a repeated request with the same idempotency key to return the original result, so that network retries never cause a double charge. **Acceptance Criteria:** 

1. **Replay after completion** 

   - **Given** a payment submitted with key K1 that completed 

   - **When** the identical request is repeated with K1 within 24 hours 

   - **Then** the original response is returned and no new payment, hold or ledger entry is created. 

2. **Replay of a rejected payment** 

   - **Given** a payment with key K2 that was <mark>Rejected</mark> (e.g. insufficient funds) 

   - **When** the request is repeated with K2 

   - **Then** the cached <mark>Rejected</mark> result is returned; to retry, the client must use a new key. 

3. **Same key, different payload** 

   - **Given** key K3 used for a 100.00 EGP payment 

   - **When** a request with K3 for 200.00 EGP arrives 

   - **Then** the system responds <mark>409 Conflict</mark> and processes nothing. 

4. **In-flight duplicate** 

   - **Given** a payment with key K4 still being processed 

   - **When** a duplicate with K4 arrives 

   - **Then** the system responds <mark>409 Conflict</mark> (or waits for the original to finish and returns its result) and the biller is not called a second time. 

5. **Scope** 

   - **Given** key K5 used by customer A on the payment endpoint 

   - **When** customer B (or the same customer on another endpoint) uses K5 

   - **Then** it is treated as a separate request, because scope is <mark>(customer/agent ID, endpoint, key).</mark> 

6. **Expiry** 

   - **Given** key K6 first used more than 24 hours ago 

   - **When** it is submitted again 

   - **Then** it is treated as a new request (the same-bill in-progress block still applies). 

7. **Missing key** 

   - **Given** a payment request without an idempotency key 

   - **When** it is submitted 

   - **Then** it is rejected with a validation error. 

###### **FR-11: Enforce the Payment State Machine (Priority: Must)** 

**User Story:** As a finance controller, I want every payment to follow the defined life cycle and no other transitions, so that money movement is predictable and auditable. **Acceptance Criteria:** 

1. **Allowed transitions** 

   - **Given** a payment in any state 

   - **When** a listed transition occurs <mark>(Initiated</mark> -> <mark>FundsHeld</mark> | <mark>Rejected, FundsHeld</mark> -> <mark>SentToBiller, SentToBiller</mark> -> <mark>Completed</mark> | <mark>Failed</mark> | <mark>Unknown, Unknown</mark> -> <mark>Completed</mark> | <mark>Failed</mark> , <mark>Failed</mark> -> <mark>Refunded)</mark> 

   - **Then** it is applied and recorded with timestamp and trigger. 

2. **Illegal transition** 

   - **Given** a payment in <mark>Completed</mark> 

   - **When** a process attempts to move it to <mark>Failed</mark> or <mark>Refunded</mark> 

   - **Then** the transition is rejected, state is unchanged, and the attempt is logged. 

3. **Final states** 

   - **Given** a payment in <mark>Completed</mark> , <mark>Rejected</mark> or <mark>Refunded</mark> 

   - **When** any further transition is requested 

   - **Then** it is refused. 

4. **Skipped step** 

   - **Given** a payment in <mark>Initiated</mark> 

   - **When** a process tries to move it directly to <mark>SentToBiller</mark> 

   - **Then** it is rejected, since funds must be held first. 

5. **No automatic refund from** **<mark>Unknown</mark>** 

   - **Given** a payment in <mark>Unknown</mark> 

   - **When** an automated process tries to refund it directly 

   - **Then** it is refused; the payment may only move to <mark>Completed</mark> or <mark>Failed,</mark> and refund follows only after <mark>Failed.</mark> 

###### **FR-12: Hold Funds Before the Biller Call, Release on Failure (Priority: Must)** 

**User Story:** As a customer, I want my funds held before the biller is contacted and released if the payment fails, so that my money is safe and never spent twice. 

**Acceptance Criteria:** 

1. **Hold before call** 

   - **Given** a payment in <mark>Initiated</mark> that passes fraud checks with sufficient funds 

   - **When** it is processed 

   - **Then** bill + fee moves from available to held through ledger entries, the principal is 

      - consumed against the daily limit, and only then is the biller called. 

2. **Hold fails** 

   - **Given** funds cannot be held 

   - **When** the hold is attempted 

   - **Then** the payment is <mark>Rejected,</mark> no limit is consumed, and the biller is never called. 

3. **Release and limit restoration** 

   - **Given** a payment in <mark>Failed</mark> with 102.50 EGP held (principal 100.00) 

   - **When** the release runs 

   - **Then** 102.50 EGP returns to available through ledger entries, held decreases by 102.50, the payment becomes <mark>Refunded,</mark> and 100.00 EGP of daily limit is restored. 

4. **Completion** 

   - **Given** a payment that becomes <mark>Completed</mark> 

   - **When** completion is processed 

   - **Then** the held amount is finalized as spent via ledger entries, nothing is released, and the daily limit remains consumed. 

5. **<mark>Unknown</mark> keeps funds held** 

   - **Given** a payment in <mark>Unknown</mark> 

   - **When** time passes without resolution 

- **Then** funds stay held and the daily limit stays consumed until <mark>Completed</mark> or <mark>Failed</mark> - > <mark>Refunded.</mark> 

###### **FR-13: Timeout, Unknown State and Re-query (Priority: Must)** 

**User Story:** As an operations engineer, I want a timed-out payment to become <mark>Unknown</mark> and be re-queried automatically, so that uncertain payments are resolved without double payment or wrongful refund. **Acceptance Criteria:** 

1. **Timeout** 

   - **Given** a payment in <mark>SentToBiller</mark> 

   - **When** the biller gives no answer within 10 seconds 

   - **Then** it becomes <mark>Unknown,</mark> funds stay held, and the customer sees <mark>"Sent</mark> / <mark>Processing"</mark> with retries of the same bill blocked. 

2. **Re-query resolves** 

   - **Given** a payment in <mark>Unknown</mark> 

   - **When** re-queries at 1, 5 and 15 minutes after entering <mark>Unknown</mark> return a confirmation 

   - **Then** it becomes <mark>Completed,</mark> remaining re-queries are cancelled, and any agent commission is credited. 

3. **Biller refuses** 

   - **Given** a payment in <mark>Unknown</mark> 

   - **When** a re-query returns a refusal 

   - **Then** it becomes <mark>Failed,</mark> then <mark>Refunded,</mark> and the held amount and daily limit are restored. 

4. **Timers survive restarts** 

   - **Given** a payment entered <mark>Unknown</mark> 3 minutes ago and the service restarts 

   - **When** the service comes back 

   - **Then** the persisted timers fire at their original times (the 5- and 15-minute attempts are not lost or duplicated). 

5. **Retries exhausted** 

   - **Given** three re-queries returned no answer 

   - **When** the last attempt completes 

   - **Then** the payment stays <mark>Unknown</mark> with funds held and waits for nightly reconciliation. 

6. **Nightly reconciliation** 

   - **Given** a payment <mark>Unknown</mark> at reconciliation 

   - **When** the settlement file lists it as paid 

   - **Then** it becomes <mark>Completed;</mark> if reconciliation confirms the biller received no payment, it becomes <mark>Failed</mark> then <mark>Refunded</mark> . 

7. **Discrepancies and overdue payments** 

   - **Given** a settlement file that disagrees with PayLink's records, or a payment <mark>Unknown</mark> for 3 business days without resolution 

   - **When** reconciliation runs 

- **Then** the item is listed in the admin difference report, and the payment is never refunded automatically without confirmed non-receipt. 

###### **FR-14: TopUpNet Asynchronous Callbacks with Duplicate Protection (Priority: Must)** 

**User Story:** As the system, I want to accept authenticated asynchronous callbacks from TopUpNet and ignore duplicates, so that late results update payments correctly and exactly once. **Acceptance Criteria:** 

1. **Valid success callback** 

   - **Given** a TopUpNet payment in <mark>Unknown</mark> and a callback with a valid <mark>X-Signature</mark> (HMAC-SHA256) confirming it 

   - **When** the callback is received 

   - **Then** the payment becomes <mark>Completed,</mark> ledger and commission effects are applied once, and the endpoint returns <mark>200</mark> OK. 

2. **Valid failure callback** 

   - **Given** a TopUpNet payment in <mark>Unknown</mark> 

   - **When** a signed callback reports a refusal 

   - **Then** the payment becomes <mark>Failed</mark> then <mark>Refunded</mark> , and the hold and daily limit are restored. 

3. **Duplicate callback** 

   - **Given** a callback already processed for a PayLink payment reference 

   - **When** the same callback arrives again 

   - **Then** it returns <mark>200</mark> OK with no state change, ledger entry or commission. 

4. **Invalid signature** 

   - **Given** a callback with a missing or invalid <mark>X-Signature</mark> 

   - **When** it is received 

   - **Then** it returns <mark>401,</mark> no payment changes, and the event is logged for security review. 

5. **Unknown reference** 

   - **Given** a signed callback with a PayLink payment reference that does not exist 

   - **When** it is received 

   - **Then** it returns <mark>404 Not Found</mark> and nothing changes. 

6. **Conflicting callback** 

   - **Given** a payment already in a final state (e.g. <mark>Completed)</mark> 

   - **When** a callback arrives with the opposite result 

   - **Then** the state is unchanged, <mark>200</mark> OK is returned, and the conflict appears in the admin difference report. 

7. **Scope** 

   - **Given** a payment to ElectroCo, AquaCo or NetCo 

   - **When** its result is needed after a timeout 

   - **Then** it is resolved by re-query or settlement file only, since callbacks apply to TopUpNet alone. 

###### **FR-15: Multiple Billers with Different Formats (Priority: Must)** 

**User Story:** As a platform operator, I want the system to integrate ElectroCo, AquaCo and TopUpNet as live billers with different formats, and optionally NetCo as a daily batch biller, so that customers can pay electricity, water, mobile top-up and (optionally) internet bills through one wallet. 

**Acceptance Criteria:** 

1. **Three live billers, three formats** 

   - **Given** ElectroCo, AquaCo and TopUpNet are active, each with its own message format and input fields 

   - **When** a customer runs an inquiry and pays a bill with each biller 

   - **Then** each request is translated to that biller's format, each response is mapped to the same internal payment model, and every payment follows the same life cycle, fee and limit rules. 

2. **Live timeout applies to live billers only** 

   - **Given** a payment to ElectroCo in <mark>SentToBiller</mark> 

   - **When** no answer arrives within 10 seconds 

   - **Then** the payment becomes <mark>Unknown</mark> , funds stay held, and the 1-, 5- and 15-minute status re-queries start. 

3. **Biller isolation** 

   - **Given** ElectroCo is unreachable 

   - **When** customers pay AquaCo and TopUpNet bills 

   - **Then** those payments are processed normally and only ElectroCo payments time out 

into <mark>Unknown</mark> . 

4. **Malformed or incomplete response** 

   - **Given** a payment in <mark>SentToBiller</mark> with a live biller 

   - **When** the biller returns a malformed or incomplete response 

   - **Then** it is treated as <mark>"no valid answer",</mark> the payment becomes <mark>Unknown</mark> (never <mark>Failed)</mark> , the raw response is stored for support, and the payment request is never resent as a new request. 

5. **Re-queries are status checks only** 

   - **Given** a payment in <mark>Unknown</mark> after a malformed response 

   - **When** the re-queries run at 1, 5 and 15 minutes 

   - **Then** each is a status query for the same payment (not a new payment), and a valid answer moves it to <mark>Completed</mark> or <mark>Failed</mark> , while three unanswered or malformed requeries leave it <mark>Unknown</mark> with funds held until nightly reconciliation. 

6. **NetCo batch not enabled (optional)** 

   - **Given** NetCo batch is not enabled 

   - **When** a customer opens the biller list or submits a NetCo payment 

   - **Then** NetCo is not offered and any NetCo payment is <mark>Rejected</mark> with a <mark>"biller unavailable"</mark> reason. 

7. **NetCo batch payment waits for the daily upload** 

   - **Given** NetCo batch is enabled and a customer pays a NetCo bill with sufficient funds 

   - **When** the payment is accepted 

   - **Then** it moves to <mark>FundsHeld</mark> and stays there (no live call, no 10-second timeout, no API re-queries), the customer sees <mark>"Sent</mark> / <mark>Processing"</mark> , and the daily limit is consumed. 

8. **NetCo upload and next-morning result** 

   - **Given** NetCo payments in <mark>FundsHeld</mark> 

   - **When** the daily CSV is uploaded, and the next morning NetCo's result file lists a payment as paid or as refused 

   - **Then** uploaded payments move to <mark>SentToBiller</mark> , the paid one becomes <mark>Completed</mark> (commission and notification apply once), and the refused one becomes <mark>Failed</mark> then <mark>Refunded.</mark> 

9. **NetCo payment missing from the result file** 

   - **Given** a NetCo payment in <mark>SentToBiller</mark> that is absent from the result file 

   - **When** nightly reconciliation runs 

   - **Then** the payment stays in <mark>SentToBiller</mark> and is flagged in the admin difference report until reconciliation confirms it was paid <mark>(Completed)</mark> or not received ( <mark>Failed</mark> then <mark>Refunded)</mark> ; it is never refunded automatically on absence alone. 

###### **FR-16: Fee Calculation Including Promotions (Priority: Must)** 

**User Story:** As a customer, I want fees calculated by the published rules, including the promotion period, so that I always pay the correct and predictable fee. **Acceptance Criteria:** 

1. **Fixed fees** 

   - **Given** an Electricity bill of 100.00 EGP and a Water bill of 340.00 EGP 

   - **When** inquiries are run 

   - **Then** the fee is 2.50 EGP for each (totals 102.50 and 342.50). 

2. **Mobile top-up percentage with minimum and** **<mark>HALF_UP</mark>** 

   - **Given** top-up principals of 50.00, 100.00, 150.50 and 1,000.10 EGP 

   - **When** fees are calculated (1.5%, minimum 1.00, 2 decimals <mark>HALF</mark> _ <mark>UP)</mark> 

   - **Then** the fees are 1.00 (0.75 raised to the minimum), 1.50, 2.26 (2.2575 rounded up) and 15.00 (15.0015 rounded). 

3. **Internet tier boundary** 

   - **Given** Internet bills of 200.00 EGP and 200.01 EGP 

   - **When** fees are calculated 

   - **Then** the fee is 2.00 for 200.00 and 4.00 for 200.01. 

4. **Promotion inside the period** 

   - **Given** an active promotion giving 0.00 fee on one configured biller from 1 to 10 Dec (inclusive) 

   - **When** a customer pays that biller at 23:30 in the customer's timezone on 10 Dec 

   - **Then** the fee is 0.00, the total equals the principal, and any agent commission is 0.00. 

5. **Promotion outside the period or on another biller** 

   - **Given** the same promotion 

   - **When** a customer pays the promoted biller at 00:05 on 11 Dec, or pays a different biller on 5 Dec 

   - **Then** the standard fee rule applies. 

6. **Quote versus payment time** 

   - **Given** a quote obtained during the promotion and the promotion has ended at payment time 

   - **When** the customer pays 

   - **Then** the fee is evaluated at payment time and the customer must re-confirm the new total before funds are held. 

7. **Fee on failure** 

   - **Given** a payment with principal 100.00 and fee 2.50 that ends <mark>Failed</mark> 

   - **When** it is refunded 

   - **Then** the full 102.50 EGP (principal and fee) returns to the available balance and no fee is earned. 

###### **FR-17: Agent Pays on Behalf of a Customer and Earns Commission (Priority: Should)** 

**User Story:** As an agent, I want to pay a customer's bill on their behalf from my own wallet and earn a commission, so that I can serve customers who pay in cash and be rewarded for it. 

**Acceptance Criteria:** 

1. **Happy path with commission** 

   - **Given** an agent with 1,000.00 EGP available and an active customer 

   - **When** the agent pays a 100.00 EGP electricity bill (fee 2.50) for the customer and the payment reaches <mark>Completed</mark> 

   - **Then** 102.50 EGP was held from the agent's wallet before the biller call, and the agent's wallet is credited 1.00 EGP (40% of 2.50) by a ledger entry referencing the payment. 

2. **Commission rounding** 

   - **Given** an agent payment of a 150.50 EGP mobile top-up with fee 2.26 

   - **When** the payment reaches <mark>Completed</mark> 

   - **Then** the commission is 0.90 EGP (40% of 2.26 = 0.904, 2 decimals). 

3. **No commission on promotion** 

   - **Given** an agent payment during the 0 EGP fee promotion 

   - **When** it reaches <mark>Completed</mark> 

   - **Then** the commission is 0.00 and no commission credit is created. 

4. **Commission only on** **<mark>Completed</mark>** 

   - **Given** an agent payment that is <mark>Rejected, Failed</mark> , <mark>Unknown,</mark> or a NetCo payment still awaiting its result file 

   - **When** it has not reached <mark>Completed</mark> 

   - **Then** no commission is credited; when it later becomes <mark>Completed</mark> (callback, re-query, result file or settlement file) the commission is credited at that moment, exactly once. 

5. **Customer limits and account status apply** 

   - **Given** a Basic customer who has consumed 4,950.00 EGP principal today, and another customer whose account is blocked 

   - **When** an agent tries to pay a 100.00 EGP bill for each 

   - **Then** both payments are <mark>Rejected</mark> (daily limit exceeded; account blocked), and no funds are held from the agent's wallet. 

6. **Agent funds insufficient** 

   - **Given** an agent with 50.00 EGP available 

   - **When** the agent submits a payment with a total of 102.50 EGP 

   - **Then** the payment is <mark>Rejected</mark> with <mark>"insufficient funds"</mark> and nothing is held. 

7. **Agent is not velocity-blocked** 

   - **Given** an agent who submits 8 payments for different customers within 60 seconds 

   - **When** they are processed 

   - **Then** none is rejected or blocked by the velocity rule, while each payment is still checked against its customer's limits and account status. 

8. **Role check** 

   - **Given** a user who is not an agent 

   - **When** they attempt to pay on behalf of another customer 

   - **Then** the request is denied and no payment is created. 

###### **FR-18: Reject Payments Above Single or Daily Limits with a Clear Reason (Priority: Must)** 

**User Story:** As a customer, I want payments above the single-payment or daily limit rejected with a clear reason, so that I understand why the payment failed and what I can do about it. 

**Acceptance Criteria:** 

1. **Single-payment maximum** 

   - **Given** a Verified customer with a 10,000.01 EGP bill principal 

   - **When** they pay 

   - **Then** the payment moves <mark>Initiated</mark> -> <mark>Rejected</mark> with reason <mark>"single payment limit exceeded (maximum 10,000.00 EGP)",</mark> nothing is held, and no daily limit is consumed. 

2. **Single-payment minimum** 

   - **Given** a customer with a 4.99 EGP bill principal 

   - **When** they pay 

   - **Then** the payment is <mark>Rejected</mark> with reason <mark>"below minimum payment (5.00 EGP)".</mark> 

3. **Single-payment bounds are inclusive** 

   - **Given** a Verified customer with bills of 5.00 EGP and 10,000.00 EGP and sufficient daily allowance 

   - **When** they pay each 

   - **Then** both pass the single-payment check. 

4. **Daily limit, boundary and fees excluded** 

   - **Given** a Basic customer who has consumed 4,950.00 EGP principal today (Cairo day) 

   - **When** they pay a 50.00 EGP bill (fee 2.50), and later a 50.01 EGP bill 

   - **Then** the first is accepted (4,950.00 + 50.00 = 5,000.00) and the second is <mark>Rejected</mark> with <mark>"daily limit exceeded",</mark> showing the limit and remaining allowance. 

5. **Precedence: single-payment check first** 

   - **Given** a Basic customer with a 10,500.00 EGP bill (fails both the single and daily limits) 

   - **When** they pay 

   - **Then** the payment is <mark>Rejected</mark> with only the single-payment limit reason, because bounds are checked before the daily limit. 

6. **Limit restored after refund** 

   - **Given** a Basic customer at 5,000.00 consumed whose 100.00 EGP payment later ends <mark>Failed</mark> -> <mark>Refunded</mark> 

   - **When** the refund completes 

   - **Then** 100.00 EGP of daily limit is restored and a new 100.00 EGP payment is accepted that day. 

7. **Daily reset** 

   - **Given** a customer who reached the limit at 23:50 Cairo time 

   - **When** they pay at 00:01 the next day 

   - **Then** the limit is evaluated for the new Cairo day and the payment is accepted. 

8. **Idempotent rejection** 

   - **Given** a rejected payment submitted with key K1 

   - **When** the same request is repeated with K1 

   - **Then** the same rejection and reason are returned, and a new key is needed to retry. 

###### **FR-19: Velocity Block After More Than 5 Payments in 60 Seconds (Priority: Should)** 

**User Story:** As a risk manager, I want an account blocked for new payments and top-ups for 10 minutes after more than 5 payments in 60 seconds, so that automated abuse and fraud are stopped quickly. **Acceptance Criteria:** 

1. **Five payments allowed** 

   - **Given** a customer account that submits 5 distinct payment requests within 60 seconds 

   - **When** all five are processed 

   - **Then** all pass the velocity check. 

2. **Sixth request triggers the block** 

   - **Given** a customer account with 5 distinct <mark>Initiated</mark> requests in the last 60 seconds 

   - **When** it submits a 6th 

   - **Then** the 6th is <mark>Rejected</mark> immediately with reason <mark>"velocity limit"</mark> , the account is blocked for 10 minutes, the unblock time is shown, and the five earlier payments are unaffected. 

3. **Block covers payments and top-ups** 

   - **Given** a velocity-blocked account 

   - **When** it submits a payment or a top-up within the 10 minutes 

   - **Then** the request is <mark>Rejected</mark> with <mark>"account temporarily blocked"</mark> and the remaining time. 

4. **Read-only access and in-flight payments continue** 

   - **Given** a velocity-blocked account with a payment in <mark>SentToBiller</mark> or <mark>Unknown</mark> 

   - **When** the customer opens the wallet or the payment progresses 

   - **Then** balances and history are visible, and the in-flight payment continues through its life cycle. 

5. **Automatic unblock** 

   - **Given** the 10-minute block has elapsed 

   - **When** the account submits a payment 

   - **Then** it is processed normally. 

6. **Sliding window** 

   - **Given** payments at 0, 10, 20, 30 and 40 seconds 

   - **When** another payment is submitted at 61 seconds 

   - **Then** it is accepted, because only 5 requests (including the new one) fall in the last 60 seconds. 

7. **Only distinct** **<mark>Initiated</mark> requests count** 

   - **Given** a request replayed with the same idempotency key, and requests that become <mark>Rejected</mark> after reaching <mark>Initiated</mark> 

   - **When** velocity is evaluated 

   - **Then** the replay is not counted, and the rejected requests are counted. 

8. **Support override** 

   - **Given** an account in a velocity block 

   - **When** a support employee unblocks it 

   - **Then** the block is cleared immediately and the action is audited. 

9. **Restart safety** 

   - **Given** a block with 6 minutes remaining 

   - **When** the service restarts 

   - **Then** the block remains in force for the remaining time. 

###### **FR-20: Support Searches a Payment and Views Its Full History (Priority: Must)** 

**User Story:** As a support employee, I want to search a payment by reference and see its full history, so that I can explain what happened to a customer's money and resolve complaints. **Acceptance Criteria:** 

1. **Happy path** 

   - **Given** a payment with a known PayLink payment reference 

   - **When** a support employee searches that reference 

   - **Then** the result shows customer, biller, principal, fee, total, agent (if any), every state transition with timestamp and trigger, linked ledger entries, biller reference, re-query attempts, callbacks, and notification delivery status. 

2. **<mark>Unknown</mark> payment** 

   - **Given** a payment in <mark>Unknown</mark> 

   - **When** support opens it 

   - **Then** the history shows the timeout or malformed-response time, completed and upcoming re-queries, that funds remain held, and that no automatic refund will occur. 

3. **NetCo payment** 

   - **Given** a NetCo payment in <mark>FundsHeld</mark> or <mark>SentToBiller</mark> 

   - **When** support opens it 

   - **Then** the history shows it is awaiting the daily CSV upload or the next-morning result file, the batch file name once uploaded, and that no live timeout or re-query applies. 

4. **Biller reference search** 

   - **Given** a support employee who has only the biller's reference 

   - **When** they search it 

   - **Then** the matching payment is returned. 

5. **Not found** 

   - **Given** a reference that does not exist 

   - **When** support searches it 

   - **Then** a clear <mark>"not found"</mark> message is shown and no unrelated payments are listed. 

6. **Authorization and read-only** 

   - **Given** a user without the support role, or a support employee trying to edit a state or ledger entry from this view 

   - **When** they call the operation 

   - **Then** access is denied for the first, and no editing is possible for the second. 

###### **FR-21: Support Blocks and Unblocks an Account (Priority: Should)** 

**User Story:** As a support employee, I want to block and unblock an account, so that I can stop suspicious activity and restore access when it is resolved. 

**Acceptance Criteria:** 

1. **Block** 

   - **Given** an active account and a support employee who enters a mandatory reason 

   - **When** they block the account 

   - **Then** the status becomes <mark>Blocked</mark> , new payments and top-ups are <mark>Rejected</mark> with reason <mark>"account blocked"</mark> , and the action is written to the audit log. 

2. **Read-only access remains** 

   - **Given** a blocked customer 

   - **When** they open their wallet and history 

   - **Then** balances and history are visible and no payment or top-up can be started. 

3. **In-flight payments finish** 

   - **Given** a payment in <mark>FundsHeld</mark> , <mark>SentToBiller</mark> or <mark>Unknown</mark> when the block is applied 

   - **When** the account is blocked 

   - **Then** the payment continues through its life cycle, including re-queries, callbacks, result files, refunds and commissions. 

4. **Agent on behalf of a blocked customer** 

   - **Given** a blocked customer 

   - **When** an agent tries to pay a bill or top up for them 

   - **Then** the request is <mark>Rejected</mark> with <mark>"account blocked".</mark> 

5. **Unblock** 

   - **Given** a support-blocked account 

   - **When** support unblocks it with a reason 

   - **Then** the status becomes <mark>Active</mark> and payments and top-ups are processed normally. 

6. **Redundant action** 

   - **Given** an account already <mark>Blocked</mark> 

   - **When** support blocks it again 

   - **Then** the system returns a no-change message and writes no state change. 

7. **Missing reason or role** 

   - **Given** a block request without a reason, or from a user without the support role 

   - **When** it is submitted 

   - **Then** it is rejected and nothing changes. 

###### **FR-22: SMS and Push Notifications on Completion and Failure (Priority: Must)** 

**User Story:** As a customer (or agent), I want an SMS and a push (in-app or in-terminal) message when my payment completes or fails, so that I know the outcome without checking the app. **Acceptance Criteria:** 

1. **Completion** 

   - **Given** a customer payment that reaches <mark>Completed</mark> 

   - **When** the state change is committed 

   - **Then** one SMS and one in-app/push message are sent with the payment reference, biller, principal, fee, total and <mark>"Completed".</mark> 

2. **Failure** 

   - **Given** a payment that reaches <mark>Failed</mark> 

   - **When** the state change is committed 

   - **Then** one SMS and one in-app/push message state that the payment failed and that the held amount is being returned to the wallet. 

3. **Agent payments** 

   - **Given** a payment initiated by an agent that completes or fails 

   - **When** the state change is committed 

   - **Then** the agent receives an SMS and an in-terminal notification, and the customer receives an SMS. 

4. **Delayed resolution** 

   - **Given** a payment that was <mark>Unknown,</mark> or a NetCo payment awaiting its result file, that later becomes <mark>Completed</mark> or <mark>Failed</mark> 

   - **When** it changes state 

   - **Then** the notification is sent at that time, and none is sent while it remains <mark>Unknown, FundsHeld</mark> or <mark>SentToBiller</mark> . 

###### 5. **Rejected payments** 

   - **Given** a payment that becomes <mark>Rejected</mark> 

   - **When** the rejection is returned 

   - **Then** the customer or agent receives a synchronous in-app or in-terminal error with the reason, and no SMS or push is sent. 

6. **No duplicates** 

   - **Given** a duplicate callback or a reprocessed result file for a payment already <mark>Completed</mark> 

   - **When** it is ignored 

   - **Then** no additional notification is sent. 

7. **Channel independence and payment safety** 

   - **Given** a customer with no push device, or an SMS provider that is down 

   - **When** a payment completes 

   - **Then** the other channel is sent normally, the payment stays <mark>Completed</mark> , and the failed channel enters the retry process <mark>(FR-23</mark> ). 

###### **FR-23: Retry Failed Notifications, Then Mark Undelivered (Priority: Should)** 

**User Story:** As an operations engineer, I want failed notifications retried with exponential backoff and then marked undelivered, so that temporary provider problems do not lose messages and permanent ones are visible. **Acceptance Criteria:** 

1. **Retry succeeds** 

   - **Given** a notification whose first attempt fails 

   - **When** the first retry (10 seconds later) succeeds 

   - **Then** it is marked <mark>Delivered</mark> and no further retries are made. 

2. **Backoff schedule** 

   - **Given** a notification that keeps failing 

   - **When** retries run 

   - **Then** attempts occur as 1 initial attempt, then retries after 10 seconds, 45 seconds and 

      - 2.5 minutes, giving 4 attempts in total. 

3. **Retries exhausted** 

   - **Given** all 4 attempts have failed 

   - **When** the third retry fails 

   - **Then** the notification is marked <mark>Undelivered,</mark> no further attempts are made, and the last error is stored. 

4. **Channels retried independently** 

   - **Given** a delivered SMS and a failed push message 

   - **When** the retry process runs 

   - **Then** only the push message is retried. 

5. **Restart safety** 

   - **Given** a notification waiting for its second retry 

   - **When** the service restarts 

   - **Then** the persisted retry state is restored, the remaining retries run on schedule, and a send already made is not duplicated. 

6. **Visible to support, payment unaffected** 

   - **Given** an <mark>Undelivered</mark> notification 

   - **When** support opens the payment history ( <mark>FR-20)</mark> 

   - **Then** the channel, number of attempts, last error and status <mark>Undelivered</mark> are shown, while the payment state, balances and ledger are unchanged. 

###### **FR-24: Admin Edits Fees, Promotions and Limits Without Redeploying (Priority: Should)** 

**User Story:** As an admin, I want to edit service fees, promotions and payment/top-up limits at runtime, so that business changes take effect without redeploying, while core rules stay protected. **Acceptance Criteria:** 

1. **Fee change** 

   - **Given** an authenticated admin and the Electricity fee of 2.50 EGP 

   - **When** they change it to 3.00 and save 

   - **Then** new inquiries and payments use 3.00 on all instances without a restart, and the change is audited with before/after values. 

2. **Limit change** 

   - **Given** the Basic daily payment limit of 5,000.00 EGP 

   - **When** the admin changes it to 4,000.00 

   - **Then** new payments are evaluated against 4,000.00, and amounts already consumed today are not altered. 

3. **Top-up limit and promotion change** 

   - **Given** the Basic top-up limit of 30,000.00 and a promotion's end date 

   - **When** the admin changes the top-up limit to 25,000.00 and extends the promotion end date 

   - **Then** both take effect for new requests and are audited. 

4. **In-flight payments and quotes** 

   - **Given** a payment already at <mark>FundsHeld</mark> with fee 2.50, and a quote issued earlier 

   - **When** the fee is changed to 3.00 

   - **Then** the held payment continues with 2.50, and a later payment from the old quote uses the fee at payment time with customer re-confirmation. 

5. **Limit lowered below consumption** 

   - **Given** a customer who has consumed 4,500.00 EGP today 

   - **When** the Basic daily limit is lowered to 4,000.00 

   - **Then** new payments are <mark>Rejected</mark> for daily limit exceeded, and the consumed amount and in-flight payments are unaffected. 

6. **Fixed core rules cannot be edited** 

   - **Given** an admin 

   - **When** they try to change the 40% commission rate, the velocity rule, the 10-second timeout, or the retry schedules 

   - **Then** no such setting is available, any API attempt is refused, and these values remain in static configuration. 

7. **Invalid values** 

   - **Given** a negative fee, more than 2 decimals, a minimum payment above the maximum, or fee tiers that overlap 

   - **When** the admin saves 

   - **Then** the whole change is rejected with a clear message and nothing is partially applied. 

8. **Authorization** 

   - **Given** a user without the admin role 

   - **When** they attempt to edit these values 

   - **Then** access is denied and the attempt is audited. 

###### **FR-25: Audit Log for Every Money Movement and Admin Action (Priority: Must)** 

**User Story:** As a compliance officer, I want every money movement and admin action written to an append-only audit log retained for 5 years, so that all changes can be traced to who did what, when and why. **Acceptance Criteria:** 

1. **Money movements** 

   - **Given** any ledger entry (top-up, hold, release, completion, commission, refund) 

   - **When** it is created 

   - **Then** an audit record is written with timestamp, actor, wallet, amount, entry type, payment reference and resulting balances. 

2. **Same transaction** 

   - **Given** a ledger entry or admin action and its audit record 

   - **When** the database transaction commits 

   - **Then** both are saved together, and if the audit record cannot be written the whole transaction is rolled back so no money moves and no change is applied without an audit record. 

3. **System-initiated movements** 

   - **Given** a refund or completion triggered by a re-query, callback, result file or reconciliation 

   - **When** the ledger is updated 

   - **Then** the audit record shows actor <mark>system</mark> and the trigger source. 

4. **Admin and support actions** 

   - **Given** a biller edit, promotion, fee or limit change, or account block/unblock 

   - **When** it is performed 

   - **Then** an audit record stores actor, timestamp, target, reason and before/after values. 

5. **Denied attempts committed independently** 

   - **Given** an unauthorized or invalid admin attempt that is rejected and rolled back 

   - **When** the denial happens 

   - **Then** the denied attempt is still recorded in the audit log, in its own transaction. 

###### 6. **Append-only** 

   - **Given** an existing audit record 

   - **When** any user or process tries to edit or delete it 

   - **Then** the operation is refused. 

7. **Retention** 

   - **Given** an audit record younger than 5 years 

   - **When** any purge or archive job runs 

   - **Then** the record is retained and remains searchable. 

8. **No secrets and search** 

   - **Given** audit records for payments and callbacks 

   - **When** an authorized auditor searches by payment reference, actor or date range 

   - **Then** matching records are returned in chronological order, and none contains secrets such as the HMAC key or full card data. 

###### **FR-26: Daily Reconciliation Report from Settlement File (Priority: Should)** 

**User Story:** As a finance operations analyst, I want a daily reconciliation report produced from each biller's settlement file, so that differences between PayLink and billers are found and unresolved payments are closed. **Acceptance Criteria:** 

1. **All matched** 

   - **Given** a settlement file for a Cairo day whose lines match PayLink's <mark>Completed</mark> payments in reference and principal 

   - **When** nightly reconciliation runs 

   - **Then** the report shows per-biller counts and totals as fully matched with zero 

      - differences. 

2. **<mark>Unknown</mark> payment listed as paid** 

   - **Given** a payment in <mark>Unknown</mark> that appears as paid in the settlement file 

   - **When** reconciliation runs 

   - **Then** it becomes <mark>Completed</mark> (commission and notification apply once) and is listed as 

      - <mark>"resolved</mark> by <mark>settlement".</mark> 

3. **<mark>Unknown</mark> payment confirmed not received** 

   - **Given** an <mark>Unknown</mark> payment for the file's business day that is absent from a received, valid settlement file 

   - **When** reconciliation confirms non-receipt 

   - **Then** it becomes <mark>Failed</mark> then <mark>Refunded</mark> and is listed as <mark>"resolved: not received</mark> by <mark>biller".</mark> 

4. **NetCo payments** 

   - **Given** NetCo payments in <mark>SentToBiller</mark> not resolved by the result file 

   - **When** reconciliation runs 

   - **Then** payments found paid become <mark>Completed,</mark> payments confirmed not received become <mark>Failed</mark> then <mark>Refunded</mark> , and the rest are listed as unresolved. 

5. **Discrepancies are flagged, not auto-fixed** 

   - **Given** a line with an amount mismatch, a line with no PayLink payment, or a PayLink <mark>Completed</mark> payment missing from the file 

   - **When** reconciliation runs 

   - **Then** each appears in the admin difference report and no <mark>Completed</mark> payment is changed. 

6. **File missing or invalid** 

   - **Given** a settlement file that has not arrived or is corrupt 

   - **When** reconciliation runs 

   - **Then** the report marks the biller <mark>"file not received/invalid", Unknown</mark> payments stay <mark>Unknown</mark> with funds held, and the item is flagged. 

7. **Reprocessing and duplicate lines** 

   - **Given** a settlement file already processed, or a file with the same biller reference twice 

   - **When** it is processed 

   - **Then** no payment, ledger entry or commission is applied twice, and the duplicates are listed in the report. 

###### **FR-27: Customer Requests Refund of a Completed Payment, Support Approves (Priority: Could) — DEFERRED / OUT OF SCOPE** 

**User Story (deferred):** As a customer, I want to request a refund of a completed payment that support reviews and approves, so that I can recover money paid in error. 

**Decision:** Deferred to preserve <mark>Completed</mark> as a strict final state. It does not count toward the active stories, which stay at 27 (above the 25-story minimum). The criteria below define the boundary that must hold in this release. 

**Acceptance Criteria (boundary for this release):** 

1. **No transition out of** **<mark>Completed</mark>** 

   - **Given** a payment in <mark>Completed</mark> 

   - **When** any user or process tries to move it to <mark>Refunded</mark> or any other state 

   - **Then** the transition is rejected, the state is unchanged, and the attempt is audited. 

2. **No self-service refund of completed payments** 

   - **Given** a customer viewing a <mark>Completed</mark> payment 

   - **When** they look for a refund option 

   - **Then** none is offered, and the app shows no refund-request action for completed payments. 

3. **Automatic refunds unaffected** 

   - **Given** a payment that ends <mark>Failed</mark> 

   - **When** the hold is released 

   - **Then** the existing <mark>Failed</mark> -> <mark>Refunded</mark> flow works as before. 

###### **FR-28: Admin Views Daily Totals (Priority: Could)** 

**User Story:** As an admin, I want to view daily totals of payments, gross fees, commissions paid, net fees and failures per biller, so that I can monitor business performance and detect problems. **Acceptance Criteria:** 

1. **Happy path with fee columns** 

   - **Given** a Cairo day with 2 <mark>Completed</mark> ElectroCo payments (principal 300.00, fees 5.00, one agent commission 1.00) and 1 <mark>Completed</mark> TopUpNet payment (principal 150.50, fee 2.26, agent commission 0.90) 

   - **When** the admin opens the totals 

   - **Then** the view shows 3 completed payments and principal 450.50, with ElectroCo at <mark>Gross Fees 5.00</mark> | <mark>Commissions Paid 1.00</mark> | <mark>Net Fees 4.00,</mark> TopUpNet at <mark>2.26</mark> | <mark>0.90</mark> | <mark>1.36</mark> , and a total of <mark>7.26</mark> | <mark>1.90</mark> | <mark>5.36.</mark> 

2. **Failures per biller** 

   - **Given** the same day with 1 <mark>Failed</mark> ElectroCo payment, 1 <mark>Failed</mark> TopUpNet payment, 2 <mark>Rejected</mark> payments and 1 payment still <mark>Unknown</mark> 

   - **When** the admin views the totals 

   - **Then** failures show ElectroCo 1 and TopUpNet 1 (strictly <mark>Failed</mark> payments), while <mark>Rejected</mark> and <mark>Unknown</mark> payments are shown as separate counts. 

3. **Promotion fees** 

   - **Given** payments completed at 0.00 fee during a promotion 

   - **When** totals are calculated 

   - **Then** they count toward payments and principal but add 0.00 to Gross Fees, Commissions Paid and Net Fees. 

4. **Attribution to final-state day** 

   - **Given** a payment that was <mark>Unknown</mark> on Monday and became <mark>Completed</mark> on Tuesday, and a NetCo payment completed by the next-morning result file 

   - **When** the totals for both days are viewed 

   - **Then** each payment is counted on the Cairo day it reached its final state. 

5. **No activity** 

   - **Given** a day with no payments 

   - **When** the admin opens the totals 

   - **Then** all values show 0 and 0.00 rather than an error. 

6. **Consistency with the ledger** 

   - **Given** the totals for any day 

   - **When** compared to ledger entries 

   - **Then** Gross Fees, Commissions Paid and Net Fees (Gross minus Commissions) equal the sums of the related ledger entries in exact decimals. 

7. **Authorization** 

   - **Given** a user without the admin role 

   - **When** they open the daily totals 

   - **Then** access is denied. 

