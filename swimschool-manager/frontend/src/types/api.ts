export type UserRole = "ADMIN" | "RECEPTION" | "INSTRUCTOR" | "USER";

export type SkillLevel = "BEGINNER" | "INTERMEDIATE" | "ADVANCED";

export type ClientStatus = "ACTIVE" | "INACTIVE" | "SUSPENDED";

export type PassStatus = "ACTIVE" | "FROZEN" | "EXPIRED" | "FINISHED";

export type BookingStatus =
  | "BOOKED"
  | "ATTENDED"
  | "CANCELLED_ON_TIME"
  | "NO_SHOW"
  | "RESCHEDULED";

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
  role: UserRole;
}

export interface ClientItem {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string;
  birth_date: string | null;
  skill_level: SkillLevel;
  status: ClientStatus;
  notes: string | null;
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
  instructor_name: string;
  group_name: string | null;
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

export interface PassItem {
  id: string;
  client_id?: string;
  total_lessons: number;
  used_lessons: number;
  counter: string;
  valid_from: string;
  valid_until: string;
  status: PassStatus;
}

export interface PassCreatePayload {
  total_lessons: number;
  used_lessons?: number;
  valid_from: string;
  valid_until: string;
  status?: PassStatus;
}

export interface PassUpdatePayload {
  total_lessons?: number;
  used_lessons?: number;
  valid_from?: string;
  valid_until?: string;
  status?: PassStatus;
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
}

export interface ContractUpdatePayload {
  title?: string;
  template_url?: string | null;
  signed_file_url?: string | null;
  is_signed?: boolean;
}

export interface BookingItem {
  id: string;
  status: string;
  booked_at: string;
  client_name: string;
  start_time: string;
  lesson_type: string;
  pass_counter: string;
}

export interface BookingCreatePayload {
  client_id: string;
  lesson_session_id: string;
  pass_id?: string | null;
}
