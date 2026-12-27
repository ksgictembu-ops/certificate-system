export type RoleCode =
  | 'admin'
  | 'director'
  | 'program_assistant'
  | 'lecturer'
  | 'finance'
  | 'ict'
  | 'participant'
  | 'lk_certificate_head'
  | 'senior_director_academic'
  | 'director_general';

export type WorkflowStatus =
  | 'Participant Registered'
  | 'Awaiting Academic Clearance'
  | 'Academic Clearance Rejected'
  | 'Awaiting Financial Clearance'
  | 'Financial Clearance Rejected'
  | 'Awaiting ICT Processing'
  | 'Eligible for Certificate Generation'
  | 'Certificate Draft'
  | 'Awaiting Director Approval'
  | 'Director Rejected'
  | 'Awaiting Lower Kabete Verification'
  | 'Lower Kabete Rejected'
  | 'Awaiting Senior Director Academic Affairs'
  | 'Senior Director Academic Rejected'
  | 'Awaiting Director General Approval'
  | 'Director General Rejected'
  | 'Approved and Digitally Signed'
  | 'Certificate Available for Download';

export type AcademicStatus = 'Pending' | 'Approved' | 'Rejected';
export type FinancialStatus = 'Pending' | 'Partially Paid' | 'Fully Paid' | 'Approved' | 'Rejected';

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  phone?: string | null;
  staff_number?: string | null;
  campus_id: string;
  campus_name?: string;
  campus_code?: string;
  min_payment_percentage?: number;
  designation?: string | null;
  department?: string | null;
  role: RoleCode;
  role_name: string;
  roles: RoleCode[];
  lecturer_programme_ids: string[];
  lecturer_class_ids?: string[];
  pa_class_ids?: string[];
  token?: string;
}

export interface Campus {
  id: string;
  code: string;
  name: string;
  location: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  director_name?: string | null;
  director_designation?: string | null;
  is_active: boolean | number;
  is_pilot: boolean | number;
  min_payment_percentage: number;
  created_at?: string;
}

export interface Programme {
  id: string;
  campus_id: string;
  code: string;
  title: string;
  department: string;
  certificate_type: string;
  duration_label: string;
  default_fee: number;
  description?: string | null;
  is_active: boolean | number;
}

export interface ClassLecturer {
  id?: string;
  class_id?: string;
  user_id: string;
  full_name: string;
  email: string;
  staff_number?: string | null;
  department?: string | null;
  designation?: string | null;
  assigned_at?: string;
}

export interface TrainingClass {
  id: string;
  campus_id: string;
  campus_name?: string;
  campus_code?: string;
  programme_id: string;
  programme_code?: string;
  programme_title?: string;
  department?: string;
  duration_label?: string;
  code: string;
  name: string;
  room_or_venue?: string | null;
  training_start_date?: string | null;
  training_completion_date?: string | null;
  is_active: boolean | number;
  enrolled_count: number;
  pending_academic_count: number;
  approved_academic_count: number;
  assigned_lecturers: ClassLecturer[];
  assigned_program_assistants?: ClassLecturer[];
  created_at?: string;
}

export interface ParticipantRecord {
  id: string;
  enrolment_id: string;
  user_id?: string | null;
  campus_id: string;
  campus_name: string;
  registration_number: string;
  full_name: string;
  national_id?: string | null;
  email: string;
  phone: string;
  organization?: string | null;
  gender?: string | null;
  is_verified: boolean | number;
  correction_requested: boolean | number;
  correction_notes?: string | null;
  programme_id: string;
  programme_code: string;
  programme_title: string;
  class_id?: string | null;
  class_code?: string | null;
  class_name?: string | null;
  class_venue?: string | null;
  department: string;
  certificate_type: string;
  duration_label: string;
  training_start_date: string;
  training_completion_date: string;
  cohort?: string | null;
  workflow_status: WorkflowStatus;
  academic_status: AcademicStatus;
  financial_status: FinancialStatus;
  certificate_id?: string | null;
  serial_number?: string | null;
  certificate_status?: WorkflowStatus | null;
  total_programme_fees?: number;
  total_amount_paid?: number;
  outstanding_balance?: number;
  created_at: string;
}

export interface AcademicClearanceItem {
  id: string;
  enrolment_id: string;
  campus_id: string;
  participant_id: string;
  full_name: string;
  registration_number: string;
  email: string;
  organization?: string | null;
  programme_id: string;
  programme_code: string;
  programme_title: string;
  class_id?: string | null;
  class_code?: string | null;
  class_name?: string | null;
  class_venue?: string | null;
  department: string;
  training_start_date: string;
  training_completion_date: string;
  cohort?: string | null;
  workflow_status: WorkflowStatus;
  financial_status: FinancialStatus;
  attended_training: boolean | number;
  completed_course: boolean | number;
  fulfilled_requirements: boolean | number;
  status: AcademicStatus;
  comments?: string | null;
  lecturer_user_id?: string | null;
  lecturer_name?: string | null;
  reviewed_at?: string | null;
}

export interface PaymentTransaction {
  id: string;
  financial_record_id: string;
  enrolment_id: string;
  payment_reference: string;
  payment_date: string;
  amount_paid: number;
  payment_method: string;
  remarks?: string | null;
  recorded_by_name?: string | null;
  created_at: string;
}

export interface FinancialClearanceItem {
  financial_record_id: string;
  financial_clearance_id: string;
  enrolment_id: string;
  campus_id: string;
  participant_id: string;
  full_name: string;
  registration_number: string;
  email: string;
  phone: string;
  organization?: string | null;
  programme_code: string;
  programme_title: string;
  training_start_date: string;
  training_completion_date: string;
  academic_status: AcademicStatus;
  workflow_status: WorkflowStatus;
  total_programme_fees: number;
  total_amount_paid: number;
  outstanding_balance: number;
  payment_status: 'Pending' | 'Partially Paid' | 'Fully Paid';
  clearance_status: FinancialStatus;
  meets_requirement: boolean | number;
  min_payment_percentage: number;
  comments?: string | null;
  reviewed_at?: string | null;
  finance_officer_name?: string | null;
  transactions: PaymentTransaction[];
}

export interface EligibilityItem {
  enrolment_id: string;
  participant_id: string;
  programme_id: string;
  campus_id: string;
  campus_name: string;
  campus_code: string;
  full_name: string;
  registration_number: string;
  email: string;
  phone: string;
  organization?: string | null;
  programme_code: string;
  programme_title: string;
  department: string;
  certificate_type: string;
  duration_label: string;
  training_start_date: string;
  training_completion_date: string;
  workflow_status: WorkflowStatus;
  academic_status: AcademicStatus;
  financial_status: FinancialStatus;
  existing_certificate?: { id: string; serial_number: string; status: string } | null;
  checks: {
    registration_exists: boolean;
    academic_approved: boolean;
    financial_approved: boolean;
    info_complete: boolean;
    no_duplicate_certificate: boolean;
  };
  is_eligible: boolean;
  blocking_reasons: string[];
}

export interface CertificateTemplate {
  id: string;
  campus_id: string;
  code: string;
  name: string;
  certificate_type: string;
  header_title: string;
  subtitle: string;
  body_template: string;
  border_style: 'classic-gold' | 'executive-navy' | 'heritage-emblem';
  primary_color: string;
  accent_color: string;
  orientation: 'landscape' | 'portrait';
  show_qr_code: boolean | number;
  is_default: boolean | number;
  is_active: boolean | number;
  created_at?: string;
}

export interface CertificateRecord {
  id: string;
  enrolment_id: string;
  participant_id: string;
  programme_id: string;
  campus_id: string;
  template_id: string;
  serial_number: string;
  verification_code: string;
  generation_mode: 'automatic' | 'manual';
  is_replacement: boolean | number;
  replacement_reason?: string | null;
  status: WorkflowStatus;
  recipient_name: string;
  registration_number: string;
  participant_email?: string;
  organization?: string | null;
  programme_code: string;
  programme_title: string;
  department: string;
  training_duration: string;
  completion_date: string;
  certificate_type: string;
  campus_name: string;
  campus_location?: string;
  template_name?: string;
  primary_color?: string;
  accent_color?: string;
  generated_by_name?: string | null;
  submitted_to_director_at?: string | null;
  campus_director_name?: string | null;
  campus_director_approved_at?: string | null;
  lk_head_user_id?: string | null;
  lk_head_name?: string | null;
  lk_head_verified_at?: string | null;
  lk_head_comments?: string | null;
  sdaa_user_id?: string | null;
  sdaa_name?: string | null;
  sdaa_designation?: string | null;
  sdaa_signature_id?: string | null;
  sdaa_approved_at?: string | null;
  sdaa_comments?: string | null;
  dg_user_id?: string | null;
  dg_name?: string | null;
  dg_designation?: string | null;
  dg_signature_id?: string | null;
  dg_approved_at?: string | null;
  dg_comments?: string | null;
  director_name?: string | null;
  director_designation?: string | null;
  rejection_comments?: string | null;
  approved_at?: string | null;
  signed_at?: string | null;
  pdf_sha256_hash?: string | null;
  signing_cert_fingerprint?: string | null;
  signing_algorithm?: string | null;
  signing_cert_subject?: string | null;
  download_count: number;
  last_downloaded_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
}

export interface DirectorSignatureInfo {
  id: string;
  director_user_id: string;
  campus_id: string;
  signatory_name: string;
  signatory_designation: string;
  file_mime_type: string;
  sha256_checksum: string;
  x509_subject?: string;
  x509_fingerprint?: string;
  uploaded_at: string;
}

export interface DirectorApprovalLog {
  id: string;
  certificate_id: string;
  serial_number: string;
  recipient_name: string;
  programme_title: string;
  campus_name?: string;
  certificate_status: string;
  director_name: string;
  approval_stage?: 'campus_director' | 'lk_certificate_head' | 'senior_director_academic' | 'director_general';
  action: 'approved' | 'rejected';
  comments?: string | null;
  signature_applied: boolean | number;
  pdf_sha256_hash?: string | null;
  acted_at: string;
}

export interface LowerKabeteOverview {
  counts: {
    awaiting_lk_head: number;
    awaiting_sdaa: number;
    awaiting_dg: number;
    dual_signed_released: number;
    hq_rejected: number;
  };
  campus_breakdown: Array<{
    id: string;
    code: string;
    name: string;
    awaiting_lk_head: number;
    awaiting_sdaa: number;
    awaiting_dg: number;
    signed_total: number;
  }>;
  certificates: CertificateRecord[];
}

export interface PublicVerificationResult {
  is_valid: boolean;
  verification_status: string;
  serial_number: string;
  participant_name?: string | null;
  programme_name?: string | null;
  certificate_type?: string | null;
  campus_name?: string | null;
  completion_date?: string | null;
  training_duration?: string | null;
  issuing_institution: string;
  director_approval_status: string;
  director_name?: string | null;
  director_designation?: string | null;
  approved_at?: string | null;
  sdaa_name?: string | null;
  sdaa_designation?: string | null;
  sdaa_approved_at?: string | null;
  dg_name?: string | null;
  dg_designation?: string | null;
  dg_approved_at?: string | null;
  signing_algorithm?: string | null;
  signing_cert_fingerprint?: string | null;
  signing_cert_subject?: string | null;
  pdf_sha256_hash?: string | null;
  pdf_hash_verified?: boolean | null;
  actual_sha256?: string | null;
  expected_sha256?: string | null;
}

export interface NotificationItem {
  id: string;
  user_id?: string | null;
  title: string;
  message: string;
  event_type: string;
  channel: string;
  delivery_status: string;
  portal_link?: string | null;
  recipient_email?: string | null;
  is_read: boolean | number;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  actor_user_id?: string | null;
  actor_name?: string | null;
  actor_role?: string | null;
  campus_id?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  old_values?: string | Record<string, unknown> | null;
  new_values?: string | Record<string, unknown> | null;
  ip_address?: string | null;
  created_at: string;
}

export interface DashboardSummary {
  kpis: {
    total_participants: number;
    total_programmes: number;
    pending_academic_approvals: number;
    pending_financial_approvals: number;
    eligible_for_certificates: number;
    certificates_generated: number;
    certificates_draft: number;
    certificates_awaiting_director: number;
    certificates_approved: number;
    certificates_rejected: number;
    certificates_downloaded: number;
  };
  financial_summary: {
    total_fees: number;
    total_paid: number;
    total_outstanding: number;
  } | null;
  status_breakdown: Array<{ status: string; count: number }>;
  programme_stats: Array<{
    id: string;
    code: string;
    title: string;
    department: string;
    enrolled: number;
    academic_approved: number;
    financial_approved: number;
    certificates_signed: number;
  }>;
  campus_stats: Array<{
    id: string;
    code: string;
    name: string;
    location: string;
    is_active: boolean | number;
    is_pilot: boolean | number;
    participants: number;
    programmes: number;
    certificates_total: number;
    certificates_signed: number;
  }>;
  recent_activity: AuditLogItem[];
  recent_approvals: Array<{
    id: string;
    serial_number: string;
    recipient_name: string;
    programme_title: string;
    director_full_name: string;
    action: 'approved' | 'rejected';
    comments?: string | null;
    acted_at: string;
  }>;
}
