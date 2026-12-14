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
export type MembershipStatus = "WAITLISTED" | "ACTIVE" | "RESIGNED" | "COMPLETED";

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
  user_id: string | null;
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
  total_lessons: number;
  used_lessons: number;
  remaining_lessons: number;
  counter: string;
  valid_from: string;
  valid_until: string;
  status: PassStatus;
}

export interface ContractItem {
  id: string;
  client_id: string;
  client_name?: string;
  guardian_id: string | null;
  guardian_name: string | null;
  title: string;
  template_url: string | null;
  signed_file_url: string | null;
  is_signed: boolean;
  generated_at: string;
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

export interface GroupItem {
  id: string;
  name: string;
  target_skill_level: SkillLevel | null;
  min_age: number | null;
  max_age: number | null;
  max_participants: number | null;
  active_members_count?: number;
}

export interface SessionItem {
  id: string;
  instructor_id?: string;
  facility_id?: string;
  swim_group_id?: string | null;
  start_time: string;
  duration_minutes: number;
  type: string;
  is_cancelled: boolean;
  facility_name: string;
  facility_address?: string | null;
  facility_city?: string | null;
  instructor_name: string;
  group_name: string | null;
  booked_count?: number;
  already_booked?: boolean;
}

export interface BookingItem {
  id: string;
  client_id: string;
  lesson_session_id: string;
  pass_id: string | null;
  status: BookingStatus;
  booked_at: string;
  client_name: string;
  start_time: string;
  duration_minutes?: number;
  lesson_type: string;
  is_cancelled?: boolean;
  facility_name?: string;
  instructor_name?: string;
  group_name?: string | null;
  pass_counter: string;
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
