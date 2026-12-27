# Kenya School of Government — Online Certificate Management System (Embu Campus Pilot)

A secure, multi-campus, role-based web platform that digitizes the entire Kenya School of Government (KSG) certificate processing lifecycle:

> **LECTURER ACADEMIC APPROVAL + FINANCE CLEARANCE APPROVAL → ICT CERTIFICATE GENERATION → DIRECTOR APPROVAL → AUTOMATIC CRYPTOGRAPHIC DIGITAL SIGNING → PARTICIPANT DOWNLOAD & PUBLIC VERIFICATION.**

---

## Key Capabilities

- **6 Dedicated Role Portals + System Administration**
  - **Director Portal**: Review ICT submissions, preview exact signature placement, manage private signature vault, approve/sign singly or in bulk, reject with comments, inspect approval history.
  - **Program Assistant Portal**: Register participants individually or in bulk (`.xlsx` / `.csv`), prevent duplicate registrations, edit records prior to certificate generation, track statuses, and submit ICT-requested corrections.
  - **Lecturer Portal**: Strictly scoped to assigned programmes; confirm training attendance, course completion, and academic requirements; approve or reject academic clearance.
  - **Finance Portal**: Manage programme fees, record payment transactions (eCitizen, MPesa, EFT, Bank Transfer, Voucher), auto-calculate `Outstanding Balance = Total Programme Fees - Total Amount Paid`, enforce configurable payment clearance policy, and export CSV financial clearance reports.
  - **ICT Portal**: 5-point automated Eligibility Verification matrix (blocks generation unless BOTH Academic & Financial clearances are approved), Automatic bulk/single generation, Manual individual generation (with authorized replacement workflow), Template designer, and submission to Director.
  - **Student / Participant Portal**: Login via email or registration number, self-registration/account linking, track independent academic & financial clearance status, download **only** Director-approved and cryptographically signed PDFs.
  - **Administrator Dashboard**: All 9 KPI cards, multi-campus oversight (Embu active pilot + centralized expansion for Lower Kabete, Mombasa, Matuga, Baringo), User/Role/Lecturer-Programme management, System Settings, Reports & Analytics, and immutable Audit Logs.
- **Cryptographically Verifiable PDF Signing (`pdf-lib` + `node-forge` PKCS#7 / X.509)**
  - Director signatures are stored in strictly private storage (never exposed as public URLs).
  - Approving a certificate embeds the Director's signature, official name, designation, approval date, and QR verification code into a finalized PDF, computes its SHA-256 hash, and generates a genuine PKCS#7 CMS detached signature using an X.509 signing certificate.
- **Public Verification Portal (`/verify` & `/verify/:serial`)**
  - Verify by Serial Number, QR deep-link, OR upload a downloaded PDF file to validate its SHA-256 digest.
  - Exposes zero sensitive PII (no National ID, phone number, email, or payment amounts) and rejects unapproved/draft certificates.

---

## Quick Start (Local Embu Pilot Mode — Zero External Keys Needed)

Requires **Node.js 24+** (uses Node's built-in `node:sqlite` for a real persisted 20-table relational database with real scrypt auth, RBAC, and cryptographic PKCS#7 PDF signing):

```bash
npm install
npm run dev:local
```

- **Frontend**: `http://localhost:5173`
- **Local Pilot API**: `http://localhost:4000`

### Run Automated End-to-End Workflow & Security Verification

```bash
npm run test:workflow
```

---

## Clearly Marked Embu Campus Pilot Demonstration Accounts

All demonstration accounts use the pilot password **`KsgPilot@2026!`** (synthetic pilot accounts, not real institutional credentials):

| Role | Email / Identifier | Scope |
|---|---|---|
| System Administrator | `admin.demo@embu.ksg.ac.ke` | Multi-campus governance & Embu Pilot |
| Campus Director | `director.demo@embu.ksg.ac.ke` | Final approval & exclusive digital signing |
| Program Assistant | `pa.demo@embu.ksg.ac.ke` | Participant registration & corrections |
| Lecturer 1 | `lecturer1.demo@embu.ksg.ac.ke` | Assigned to SLDP & SMC only |
| Lecturer 2 | `lecturer2.demo@embu.ksg.ac.ke` | Assigned to PFM & M&E only |
| Finance Officer | `finance.demo@embu.ksg.ac.ke` | Fees, payments & financial clearance |
| ICT Officer | `ict.demo@embu.ksg.ac.ke` | Eligibility, templates & generation |
| Participant (Signed Cert) | `amina.hassan.demo@participants.ksg.ac.ke` (`KSG/EMB/2026/001`) | Own records & downloadable signed PDF |

---

## Production Deployment (Supabase + Vercel / Netlify)

1. **Create a Supabase Project** and apply the SQL migrations in order:
   - `supabase/migrations/001_initial_schema.sql` (20 normalized tables + FK indexes + canonical roles)
   - `supabase/migrations/002_workflow_triggers_and_rpc.sql` (automated status transitions, balance computation, 5-point eligibility trigger, immutability guardrails, and zero-PII `verify_certificate_by_serial` RPC)
   - `supabase/migrations/003_rls_and_storage.sql` (private schema RLS helpers, explicit PostgREST grants, multi-campus RLS policies, and private `director-signatures` + `certificates` buckets)
2. **Deploy Supabase Edge Functions**:
   - `supabase functions deploy sign-certificate`
   - `supabase functions deploy send-notification`
   - `supabase functions deploy admin-manage-user`
   - `supabase functions deploy verify-certificate`
3. **Configure Edge Function Secrets** (`KSG_SIGNING_CERT_PEM`, `KSG_SIGNING_PRIVATE_KEY_PEM`, `RESEND_API_KEY`, `AFRICASTALKING_API_KEY`).
4. **Configure Frontend Environment (`.env`)**:
   Copy `.env.example` to `.env`, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then optionally seed Embu demo records with `npm run seed:supabase`.
5. **Deploy Frontend**:
   Ready out-of-the-box for **Vercel** (`vercel.json`) or **Netlify** (`netlify.toml`).
