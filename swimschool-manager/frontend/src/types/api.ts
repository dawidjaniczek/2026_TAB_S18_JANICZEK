export type UserRole = "ADMIN" | "RECEPTION" | "INSTRUCTOR" | "USER";

export type SkillLevel = "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
export type ClientStatus = "ACTIVE" | "INACTIVE" | "SUSPENDED";
export type PassStatus = "ACTIVE" | "FROZEN" | "EXPIRED" | "FINISHED";
export type PaymentStatus = "PAID" | "PARTIAL" | "UNPAID" | "NOT_SET";
export type BookingStatus =
  | "BOOKED"
  | "ATTENDED"
  | "CANCELLED_ON_TIME"
  | "NO_SHOW"
  | "RESCHEDULED";
export type MembershipStatus = "WAITLISTED" | "ACTIVE" | "RESIGNED" | "COMPLETED";
export type GroupLessonType = "GROUP" | "INDIVIDUAL";
export type LessonType =
  | "INDIVIDUAL"
  | "SEMI_INDIVIDUAL"
  | "GROUP"
  | "AQUAAEROBICS"
  | "SPECIAL_EVENT";

export interface AuthUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone?: string;
  role: UserRole;
  client_id: string | null;
  access_token: string;
  token_type?: string;
}

export interface ClientItem {
  id: string;
  user_id?: string | null;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string;
  birth_date: string | null;
  skill_level: SkillLevel;
  status: ClientStatus;
  notes: string | null;
  has_portal_account?: boolean;
  guardians_count?: number;
  active_passes_count?: number;
  active_pass_valid_until?: string | null;
  latest_pass_valid_until?: string | null;
  has_individual_classes?: boolean;
  has_group_classes?: boolean;
}

export interface ClientCreatePayload {
  first_name: string;
  last_name: string;
  phone: string;
  email?: string | null;
  birth_date?: string | null;
  skill_level: SkillLevel;
  status?: ClientStatus;
  notes?: string | null;
  create_portal_account?: boolean;
  portal_password?: string;
}

export interface ClientUpdatePayload {
  first_name?: string;
  last_name?: string;
  phone?: string;
  email?: string | null;
  birth_date?: string | null;
  skill_level?: SkillLevel;
  status?: ClientStatus;
  notes?: string | null;
}

export interface GuardianItem {
  id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  email: string | null;
}

export interface MembershipItem {
  id: string;
  swim_group_id: string;
  group_name: string;
  target_skill_level: SkillLevel | null;
  joined_at: string;
  left_at: string | null;
  status: MembershipStatus;
  instructors?: string;
}

export interface PassItem {
  id: string;
  client_id: string;
  client_name?: string;
  client_phone?: string;
  total_lessons: number;
  used_lessons: number;
  remaining_lessons: number;
  counter: string;
  valid_from: string;
  valid_until: string;
  status: PassStatus;
  lesson_category?: "INDIVIDUAL" | "GROUP" | "UNSPECIFIED";
  price_amount?: number;
  paid_amount?: number;
  balance_due?: number;
  payment_status?: PaymentStatus;
  payment_method?: string | null;
  paid_at?: string | null;
  payment_notes?: string | null;
}

export interface PassCreatePayload {
  total_lessons: number;
  used_lessons?: number;
  valid_from: string;
  valid_until: string;
  status?: PassStatus;
  price_amount?: number;
  paid_amount?: number;
  payment_method?: string | null;
  payment_notes?: string | null;
}

export interface PassUpdatePayload {
  total_lessons?: number;
  used_lessons?: number;
  valid_from?: string;
  valid_until?: string;
  status?: PassStatus;
  price_amount?: number;
  paid_amount?: number;
  payment_method?: string | null;
  payment_notes?: string | null;
}

export interface PassPaymentPayload {
  price_amount?: number;
  paid_amount?: number;
  add_payment?: number;
  payment_method?: string | null;
  payment_notes?: string | null;
}

export interface PassAttendedLessonItem {
  booking_id: string;
  status: string;
  session_id: string;
  start_time: string;
  duration_minutes: number;
  lesson_type: string;
  instructor_name: string;
  facility_name: string;
  group_name: string | null;
}

export interface ContractItem {
  id: string;
  client_id: string;
  client_name?: string;
  guardian_id: string | null;
  guardian_name?: string | null;
  title: string;
  template_url: string | null;
  signed_file_url: string | null;
  is_signed: boolean;
  generated_at: string;
  has_file?: boolean;
  file_name?: string | null;
}

export interface ContractCreatePayload {
  title: string;
  template_url?: string | null;
  signed_file_url?: string | null;
  is_signed?: boolean;
  guardian_id?: string | null;
}

export interface ContractUpdatePayload {
  title?: string;
  template_url?: string | null;
  signed_file_url?: string | null;
  is_signed?: boolean;
}

export interface ClientDetails extends ClientItem {
  guardians: GuardianItem[];
  memberships: MembershipItem[];
  passes: PassItem[];
  contracts: ContractItem[];
}

export interface FacilityItem {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
}

export interface InstructorItem {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
}

export interface InstructorCreatePayload {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  password?: string;
}

export interface InstructorUpdatePayload {
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  password?: string;
}

export interface InstructorSkillItem {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string | null;
}

export interface InstructorQualificationItem {
  id: string;
  instructor_id: string;
  instructor_skill_id: string;
  skill_code: string;
  skill_name: string;
  skill_category: string;
  lesson_type: LessonType;
  skill_level: SkillLevel;
  valid_from: string | null;
  valid_until: string | null;
  document_file_url: string | null;
  has_file?: boolean;
  file_name?: string | null;
}

export interface QualificationCreatePayload {
  instructor_skill_id: string;
  lesson_type: LessonType;
  skill_level: SkillLevel;
  valid_from?: string | null;
  valid_until?: string | null;
  document_file_url?: string | null;
}

export interface QualificationUpdatePayload {
  instructor_skill_id?: string;
  lesson_type?: LessonType;
  skill_level?: SkillLevel;
  valid_from?: string | null;
  valid_until?: string | null;
  document_file_url?: string | null;
}

export interface GroupInstructorItem {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
}

export interface GroupMemberItem {
  membership_id: string;
  client_id: string;
  first_name: string;
  last_name: string;
  phone: string;
  skill_level: SkillLevel;
  joined_at: string;
  status: string;
}

export interface GroupItem {
  id: string;
  name: string;
  lesson_type: GroupLessonType | string;
  target_skill_level: SkillLevel | null;
  min_age: number | null;
  max_age: number | null;
  max_participants: number | null;
  instructors: GroupInstructorItem[];
  members: GroupMemberItem[];
  active_members_count?: number;
}

export interface GroupCreatePayload {
  lesson_type: GroupLessonType;
  name?: string | null;
  target_skill_level?: SkillLevel | null;
  min_age?: number | null;
  max_age?: number | null;
  max_participants?: number | null;
  instructor_id?: string | null;
  client_id?: string | null;
}

export interface GroupUpdatePayload {
  lesson_type?: GroupLessonType;
  name?: string | null;
  target_skill_level?: SkillLevel | null;
  min_age?: number | null;
  max_age?: number | null;
  max_participants?: number | null;
}

export interface SessionBookingItem {
  id: string;
  client_id: string;
  client_name: string;
  client_phone?: string;
  status: BookingStatus | string;
  pass_id: string | null;
  pass_used_lessons: number | null;
  pass_total_lessons: number | null;
  pass_counter: string;
  pass_status: string | null;
  pass_valid_until: string | null;
  lesson_number?: number | null;
}

export interface SessionItem {
  id: string;
  instructor_id: string;
  facility_id: string;
  swim_group_id: string | null;
  start_time: string;
  duration_minutes: number;
  type: LessonType | string;
  is_cancelled: boolean;
  facility_name: string;
  facility_address?: string | null;
  facility_city?: string | null;
  instructor_name: string;
  group_name: string | null;
  booked_count?: number;
  already_booked?: boolean;
  bookings: SessionBookingItem[];
}

export interface SessionCreatePayload {
  instructor_id: string;
  facility_id: string;
  swim_group_id?: string | null;
  client_id?: string | null;
  pass_id?: string | null;
  start_time: string;
  duration_minutes: number;
  type: LessonType;
  repeat_count?: number;
  repeat_interval_days?: number;
  auto_enroll_group_members?: boolean;
}

export interface SessionCreateResponse extends SessionItem {
  created_count?: number;
  created_ids?: string[];
}

export interface SessionReschedulePayload {
  start_time: string;
  duration_minutes?: number;
  facility_id?: string;
  instructor_id?: string;
}

export interface BookingItem {
  id: string;
  client_id: string;
  lesson_session_id: string;
  pass_id: string | null;
  status: BookingStatus;
  booked_at: string;
  client_name: string;
  client_phone?: string;
  start_time: string;
  duration_minutes?: number;
  lesson_type: string;
  is_cancelled?: boolean;
  facility_name?: string;
  instructor_name?: string;
  group_name?: string | null;
  pass_counter: string;
}

export interface BookingCreatePayload {
  client_id: string;
  lesson_session_id: string;
  pass_id?: string | null;
}

export interface ClientProfile {
  id: string;
  user_id: string | null;
  account_email: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string;
  birth_date: string | null;
  skill_level: SkillLevel;
  status: ClientStatus;
  notes: string | null;
  is_minor: boolean;
  guardians: GuardianItem[];
  memberships: MembershipItem[];
  active_pass: PassItem | null;
  contracts_summary: {
    total: number;
    signed: number;
    unsigned: number;
  };
}

export interface ClientBookingItem {
  id: string;
  lesson_session_id: string;
  pass_id: string | null;
  status: BookingStatus;
  booked_at: string;
  start_time: string;
  duration_minutes: number;
  lesson_type: string;
  is_cancelled: boolean;
  facility_name: string;
  facility_address: string | null;
  facility_city: string | null;
  instructor_name: string;
  group_name: string | null;
  pass_counter: string;
}

export interface SchoolAnnouncement {
  id: string;
  title: string;
  body: string;
  category: string;
}

export interface ClientSchoolInfo {
  facilities: FacilityItem[];
  groups: GroupItem[];
  announcements: SchoolAnnouncement[];
}

export type ReportSection = "full" | "attendance" | "payments" | "instructors";

export interface AttendanceReportSummary {
  total_bookings: number;
  attended: number;
  no_show: number;
  cancelled_on_time: number;
  booked: number;
  rescheduled: number;
  attendance_rate_pct: number;
}

export interface AttendanceByGroupItem {
  group_name: string;
  lesson_type: string;
  sessions_count: number;
  total_bookings: number;
  attended: number;
  no_show: number;
  cancelled: number;
  attendance_rate_pct: number;
}

export interface AttendanceByInstructorItem {
  instructor_id: string;
  instructor_name: string;
  sessions_count: number;
  total_bookings: number;
  attended: number;
  no_show: number;
  booked: number;
  attendance_rate_pct: number;
}

export interface AttendanceByClientItem {
  client_id: string;
  client_name: string;
  client_phone: string;
  total_bookings: number;
  attended: number;
  no_show: number;
  cancelled: number;
  attendance_rate_pct: number;
}

export interface AttendanceDailyPoint {
  date: string;
  attended: number;
  no_show: number;
  booked: number;
}

export interface AttendanceReportResponse {
  period_label: string;
  summary: AttendanceReportSummary;
  by_group: AttendanceByGroupItem[];
  by_instructor: AttendanceByInstructorItem[];
  by_client: AttendanceByClientItem[];
  daily_trend: AttendanceDailyPoint[];
}

export interface PaymentsReportSummary {
  passes_count: number;
  total_price: number;
  total_paid: number;
  total_due: number;
  paid_count: number;
  partial_count: number;
  unpaid_count: number;
  not_set_count: number;
}

export interface PaymentsByMethodItem {
  method: string;
  count: number;
  total_paid: number;
}

export interface PaymentsByClientItem {
  client_id: string;
  client_name: string;
  client_phone: string;
  passes_count: number;
  total_price: number;
  total_paid: number;
  balance_due: number;
}

export interface PaymentsReportPassItem {
  pass_id: string;
  client_id: string;
  client_name: string;
  client_phone: string;
  counter: string;
  valid_from: string;
  valid_until: string;
  status: PassStatus;
  price_amount: number;
  paid_amount: number;
  balance_due: number;
  payment_status: PaymentStatus;
  payment_method: string | null;
  paid_at: string | null;
  payment_notes: string | null;
}

export interface PaymentsReportResponse {
  period_label: string;
  scope: "period" | "all";
  summary: PaymentsReportSummary;
  by_method: PaymentsByMethodItem[];
  by_client: PaymentsByClientItem[];
  passes: PaymentsReportPassItem[];
}
