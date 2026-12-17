# Unit Economics (`UNIT_ECONOMICS.md`)

**Target length:** 300–700 words.  
*Meterline is a fictional company. Every numeric figure below is an explicit working assumption, shown with full arithmetic.*

---

## 1. Customer Value to Meterline (Assumptions & Math)
- **Assumed average converted customer monthly gross API spend:** `$5,000 / month` (`$60,000 / year` committed-use capacity + routing volume).
- **Assumed Meterline blended gross margin** (spread between Meterline's wholesale committed-capacity purchase and the 20% discounted customer rate + routing fee): **`15%`**.
- **Monthly gross profit per active customer:** `$5,000 × 0.15 = $750 / month`.
- **Annual gross profit per active customer:** `$750 × 12 = $9,000 / year`.
- **Assumed average retention / lifetime:** `24 months` (`2 years`) -> **Assumed Gross LTV:** `$750 × 24 = $18,000` (assuming low churn once routing gateway is integrated).

## 2. Customer Acquisition Cost (CAC) by GTM Channel (Assumptions)
*No paid ad budget; CAC reflects founder/engineering time + server LLM intake cost:*
- **Channel A — Organic Show HN / Technical Launch:**
  - Assumed time: `12 hours × $75/hr = $900` + `~$3` OpenRouter intake inference.
  - Assumed yield: `400` reports -> `16` calls -> `3` customers (`$903 / 3 = $301 CAC`).
- **Channel B — Public `/report/[id]` Tear-Downs & Community Threads:**
  - Assumed time: `16 hours × $75/hr = $1,200` + `~$2` intake inference.
  - Assumed yield: `250` reports -> `12` calls -> `2` customers (`$1,202 / 2 = $601 CAC`).
- **Blended Assumed CAC:** `($903 + $1,202) / 5 = $2,105 / 5 = $421`.
- **Assumed LTV : CAC ratio:** `$18,000 / $421 ≈ 42.8x` (payback `< 1 month` of gross profit `$750/mo`).

## 3. Funnel Conversion Rates Required to Break Even
At `$421` blended CAC and `$9,000` Year-1 gross profit per customer:
- Even `1` customer per `$9,000` acquisition spend covers costs (`report -> call -> customer >= 0.5%` overall).
- **Target sustainable funnel math:**
  - **Report -> Call booked:** `5%` (`100 reports -> 5 calls`)
  - **Call booked -> Paying customer:** `20%` (`5 calls -> 1 paying customer`)
  - **Combined Report -> Paying customer:** `5% × 20% = 1.0%` (`100 reports -> 1 customer` generating `$9,000/yr` gross profit vs. `~$421` acquisition cost).

## 4. Path to `$1M ARR` in 18 Months (Math & Required Conditions)
Depending on whether `$1M ARR` means **annualized gross contract value (GMV)** or **net recognized gross profit**:
- **Case A (Gross Contract Value at `$60,000/yr` per customer):**
  - `$1,000,000 / $60,000 = 16.67` -> **`17` active customers** (`17 × $60,000 = $1,020,000`).
  - At `1.0%` report-to-customer conversion: `17 / 0.01 = 1,700` completed reports over 18 months (`~95 reports/month`).
- **Case B (Net Gross Profit / Revenue at `$9,000/yr` per customer):**
  - `$1,000,000 / $9,000 = 111.1` -> **`112` active customers** (`112 × $9,000 = $1,008,000`).
  - At `1.0%` conversion: `112 / 0.01 = 11,200` completed reports over 18 months (`~622 reports/month`), **or** larger mid-market accounts averaging `$25,000/mo` API spend (`$45,000/yr` net gross profit -> `23` customers, `~128 reports/month`).

## 5. What Must Be True for This to Work
1. High-savings prospects (`>$1,000/mo` savings) must trust Meterline's math enough to book a call (`>= 5%`).
2. Meterline's wholesale committed capacity + routing margin must hold at `>= 15%` net of routing overhead.
3. Public `/report/[id]` links must drive organic viral sharing among engineering teams (`K-factor >= 0.15`).
4. `TODO(user): Sanity-check the $5,000/mo contract assumption against real monthly spend reported in CUSTOMER_CONVERSATIONS.md.`
