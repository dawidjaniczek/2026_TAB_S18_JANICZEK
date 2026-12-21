import type {
  AttendanceReportResponse,
  AuthUser,
  BookingCreatePayload,
  BookingItem,
  BookingStatus,
  ClientBookingItem,
  ClientCreatePayload,
  ClientDetails,
  ClientItem,
  ClientProfile,
  ClientSchoolInfo,
  ClientUpdatePayload,
  ContractCreatePayload,
  ContractItem,
  ContractUpdatePayload,
  FacilityItem,
  GroupCreatePayload,
  GroupItem,
  GroupUpdatePayload,
  GuardianItem,
  InstructorCreatePayload,
  InstructorItem,
  InstructorQualificationItem,
  InstructorSkillItem,
  InstructorUpdatePayload,
  MembershipStatus,
  PassAttendedLessonItem,
  PassCreatePayload,
  PassItem,
  PassPaymentPayload,
  PassUpdatePayload,
  PaymentsReportResponse,
  QualificationCreatePayload,
  QualificationUpdatePayload,
  ReportSection,
  SessionCreatePayload,
  SessionCreateResponse,
  SessionItem,
  SessionReschedulePayload,
} from "../types/api";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000";
const STORAGE_KEY = "swimschool_user";

function getStoredToken(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthUser>;
    return parsed.access_token ?? null;
  } catch {
    return null;
  }
}

interface ValidationErrorEntry {
  loc?: Array<string | number>;
  msg?: string;
}

function extractErrorMessage(errorData: unknown, fallback: string): string {
  if (!errorData || typeof errorData !== "object" || !("detail" in errorData)) {
    return fallback;
  }
  const detail = (errorData as { detail?: unknown }).detail;
  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as ValidationErrorEntry;
    if (Array.isArray(first?.loc) && first.loc.includes("birth_date")) {
      return "Nieprawidłowa data urodzenia. Podaj prawidłową datę (od 01.01.1900 do dzisiaj).";
    }
    const messages = detail
      .map((item) =>
        item && typeof item === "object" && "msg" in item && typeof item.msg === "string"
          ? item.msg
          : null
      )
      .filter((msg): msg is string => Boolean(msg));
    if (messages.length > 0) {
      return messages.join("; ");
    }
  }
  return fallback;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(extractErrorMessage(errorData, `Błąd API (${response.status})`));
  }

  return response.json() as Promise<T>;
}

async function uploadBinaryFile<T>(url: string, file: File): Promise<T> {
  const token = getStoredToken();
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: file,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(
      extractErrorMessage(
        errorData,
        `Nie udało się wgrać pliku (${response.status})`
      )
    );
  }

  return response.json() as Promise<T>;
}

async function downloadBinaryFile(
  url: string,
  fallbackName: string
): Promise<void> {
  const token = getStoredToken();
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(
      errorData?.detail ?? `Nie udało się pobrać pliku (${response.status})`
    );
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export const api = {
  // Auth
  login: (email: string, password: string) =>
    request<AuthUser>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  changePassword: (current_password: string, new_password: string) =>
    request<{ status: string }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),

  // Clients & Guardians & Memberships
  getClients: (params?: { search?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.status) qs.set("status", params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ClientItem[]>(`/api/clients${suffix}`);
  },

  getClientDetails: (clientId: string) =>
    request<ClientDetails>(`/api/clients/${clientId}`),

  createClient: (payload: ClientCreatePayload) =>
    request<ClientItem>("/api/clients", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateClient: (clientId: string, payload: ClientUpdatePayload) =>
    request<ClientItem>(`/api/clients/${clientId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  updateClientNotes: (clientId: string, notes: string | null) =>
    request<ClientItem>(`/api/clients/${clientId}/notes`, {
      method: "PATCH",
      body: JSON.stringify({ notes }),
    }),

  deleteClient: (clientId: string) =>
    request<{ deleted: boolean; id: string }>(`/api/clients/${clientId}`, {
      method: "DELETE",
    }),

  createClientPortalAccount: (clientId: string, email: string, password: string) =>
    request<{ client_id: string; user_id: string; email: string }>(
      `/api/clients/${clientId}/portal-account`,
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
      }
    ),

  getGuardians: () => request<GuardianItem[]>("/api/guardians"),

  addClientGuardian: (
    clientId: string,
    data:
      | { guardian_id: string }
      | { first_name: string; last_name: string; phone?: string | null; email?: string | null }
  ) =>
    request<GuardianItem>(`/api/clients/${clientId}/guardians`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  detachClientGuardian: (clientId: string, guardianId: string) =>
    request<{ status: string }>(`/api/clients/${clientId}/guardians/${guardianId}`, {
      method: "DELETE",
    }),

  enrollClientInGroup: (
    clientId: string,
    swim_group_id: string,
    status: "ACTIVE" | "WAITLISTED"
  ) =>
    request(`/api/clients/${clientId}/memberships`, {
      method: "POST",
      body: JSON.stringify({ swim_group_id, status }),
    }),

  updateMembershipStatus: (
    clientId: string,
    membershipId: string,
    status: MembershipStatus
  ) =>
    request(`/api/clients/${clientId}/memberships/${membershipId}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  // Facilities & Instructors & Qualifications
  getFacilities: () => request<FacilityItem[]>("/api/facilities"),

  getInstructors: () => request<InstructorItem[]>("/api/instructors"),

  createInstructor: (payload: InstructorCreatePayload) =>
    request<InstructorItem>("/api/instructors", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateInstructor: (instructorId: string, payload: InstructorUpdatePayload) =>
    request<InstructorItem>(`/api/instructors/${instructorId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteInstructor: (instructorId: string) =>
    request<{ deleted: boolean; id: string }>(
      `/api/instructors/${instructorId}`,
      {
        method: "DELETE",
      }
    ),

  getInstructorSkills: () =>
    request<InstructorSkillItem[]>("/api/instructors/skills"),

  getInstructorQualifications: (instructorId: string) =>
    request<InstructorQualificationItem[]>(
      `/api/instructors/${instructorId}/qualifications`
    ),

  createInstructorQualification: (
    instructorId: string,
    payload: QualificationCreatePayload
  ) =>
    request<InstructorQualificationItem>(
      `/api/instructors/${instructorId}/qualifications`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  updateInstructorQualification: (
    qualId: string,
    payload: QualificationUpdatePayload
  ) =>
    request<InstructorQualificationItem>(
      `/api/instructors/qualifications/${qualId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ),

  deleteInstructorQualification: (qualId: string) =>
    request<{ deleted: boolean; id: string }>(
      `/api/instructors/qualifications/${qualId}`,
      { method: "DELETE" }
    ),

  uploadQualificationFile: (qualId: string, file: File) =>
    uploadBinaryFile<InstructorQualificationItem>(
      `${API_URL}/api/instructors/qualifications/${qualId}/file?filename=${encodeURIComponent(file.name)}`,
      file
    ),

  downloadQualificationFile: (
    qualId: string,
    fallbackName = "kwalifikacja.pdf"
  ) =>
    downloadBinaryFile(
      `${API_URL}/api/instructors/qualifications/${qualId}/file`,
      fallbackName
    ),

  // Groups
  getGroups: () => request<GroupItem[]>("/api/groups"),

  createGroup: (payload: GroupCreatePayload) =>
    request<GroupItem>("/api/groups", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateGroup: (groupId: string, payload: GroupUpdatePayload) =>
    request<GroupItem>(`/api/groups/${groupId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteGroup: (groupId: string) =>
    request<{ deleted: boolean; id: string }>(`/api/groups/${groupId}`, {
      method: "DELETE",
    }),

  assignGroupInstructor: (groupId: string, instructorId: string) =>
    request<GroupItem>(`/api/groups/${groupId}/instructors`, {
      method: "POST",
      body: JSON.stringify({ instructor_id: instructorId }),
    }),

  removeGroupInstructor: (groupId: string, instructorId: string) =>
    request<GroupItem>(`/api/groups/${groupId}/instructors/${instructorId}`, {
      method: "DELETE",
    }),

  addGroupMember: (groupId: string, clientId: string) =>
    request<GroupItem>(`/api/groups/${groupId}/members`, {
      method: "POST",
      body: JSON.stringify({ client_id: clientId }),
    }),

  removeGroupMember: (groupId: string, clientId: string) =>
    request<GroupItem>(`/api/groups/${groupId}/members/${clientId}`, {
      method: "DELETE",
    }),

  // Sessions
  getSessions: () => request<SessionItem[]>("/api/sessions"),

  createSession: (payload: SessionCreatePayload) =>
    request<SessionCreateResponse>("/api/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  cancelSession: (sessionId: string, isCancelled = true) =>
    request<SessionItem>(`/api/sessions/${sessionId}/cancel`, {
      method: "PATCH",
      body: JSON.stringify({ is_cancelled: isCancelled }),
    }),

  rescheduleSession: (sessionId: string, payload: SessionReschedulePayload) =>
    request<SessionItem>(`/api/sessions/${sessionId}/reschedule`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // Passes
  getPasses: (params?: {
    client_id?: string;
    status?: string;
    search?: string;
    lesson_category?: string;
    low_lessons?: boolean;
    expiring_soon?: boolean;
    payment_status?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.client_id) qs.set("client_id", params.client_id);
    if (params?.status) qs.set("status", params.status);
    if (params?.search) qs.set("search", params.search);
    if (params?.lesson_category) qs.set("lesson_category", params.lesson_category);
    if (params?.low_lessons) qs.set("low_lessons", "true");
    if (params?.expiring_soon) qs.set("expiring_soon", "true");
    if (params?.payment_status) qs.set("payment_status", params.payment_status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<PassItem[]>(`/api/passes${suffix}`);
  },

  getClientPasses: (clientId: string) =>
    request<PassItem[]>(`/api/clients/${clientId}/passes`),

  createPass: (data: {
    client_id: string;
    total_lessons: number;
    valid_from: string;
    valid_until: string;
    price_amount?: number;
    paid_amount?: number;
    payment_method?: string | null;
    payment_notes?: string | null;
  }) =>
    request<PassItem>("/api/passes", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  createClientPass: (clientId: string, payload: PassCreatePayload) =>
    request<PassItem>(`/api/clients/${clientId}/passes`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updatePass: (passId: string, payload: PassUpdatePayload) =>
    request<PassItem>(`/api/passes/${passId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  updatePassPayment: (passId: string, payload: PassPaymentPayload) =>
    request<PassItem>(`/api/passes/${passId}/payment`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  freezePass: (passId: string, freeze: boolean, extend_days = 0) =>
    request<PassItem>(`/api/passes/${passId}/freeze`, {
      method: "PATCH",
      body: JSON.stringify({ freeze, extend_days }),
    }),

  extendPass: (passId: string, new_valid_until: string) =>
    request<PassItem>(`/api/passes/${passId}/extend`, {
      method: "PATCH",
      body: JSON.stringify({ new_valid_until }),
    }),

  getPassAttendedLessons: (passId: string) =>
    request<PassAttendedLessonItem[]>(`/api/passes/${passId}/lessons`),

  deletePass: (passId: string) =>
    request<{ deleted: boolean; id: string }>(`/api/passes/${passId}`, {
      method: "DELETE",
    }),

  // Contracts
  getContracts: (params?: { client_id?: string; is_signed?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.client_id) qs.set("client_id", params.client_id);
    if (params?.is_signed !== undefined) qs.set("is_signed", String(params.is_signed));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ContractItem[]>(`/api/contracts${suffix}`);
  },

  getClientContracts: (clientId: string) =>
    request<ContractItem[]>(`/api/clients/${clientId}/contracts`),

  createContract: (data: {
    client_id: string;
    guardian_id?: string | null;
    title: string;
    template_url?: string | null;
  }) =>
    request<ContractItem>("/api/contracts", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  createClientContract: (clientId: string, payload: ContractCreatePayload) =>
    request<ContractItem>(`/api/clients/${clientId}/contracts`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateContract: (contractId: string, payload: ContractUpdatePayload) =>
    request<ContractItem>(`/api/contracts/${contractId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  signContract: (contractId: string, signed_file_url: string) =>
    request<ContractItem>(`/api/contracts/${contractId}/sign`, {
      method: "PATCH",
      body: JSON.stringify({ signed_file_url }),
    }),

  uploadContractFile: (contractId: string, file: File) =>
    uploadBinaryFile<ContractItem>(
      `${API_URL}/api/contracts/${contractId}/file?filename=${encodeURIComponent(file.name)}`,
      file
    ),

  downloadContractFile: (contractId: string, fallbackName = "umowa.pdf") =>
    downloadBinaryFile(
      `${API_URL}/api/contracts/${contractId}/file`,
      fallbackName
    ),

  deleteContract: (contractId: string) =>
    request<{ deleted?: boolean; status?: string; id?: string }>(
      `/api/contracts/${contractId}`,
      { method: "DELETE" }
    ),

  // Bookings
  getBookings: (params?: { status?: string; client_id?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.client_id) qs.set("client_id", params.client_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<BookingItem[]>(`/api/bookings${suffix}`);
  },

  createBooking: (payload: BookingCreatePayload) =>
    request<BookingItem>("/api/bookings", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  markAttended: (bookingId: string) =>
    request<{ booking_id: string; status: string }>(
      `/api/bookings/${bookingId}/attend`,
      { method: "PATCH" }
    ),

  markNoShow: (bookingId: string) =>
    request<{ booking_id: string; status: string }>(
      `/api/bookings/${bookingId}/no-show`,
      { method: "PATCH" }
    ),

  cancelBooking: (bookingId: string) =>
    request<{ booking_id: string; status: string }>(
      `/api/bookings/${bookingId}/cancel`,
      { method: "PATCH" }
    ),

  rescheduleBooking: (bookingId: string, new_lesson_session_id: string) =>
    request(`/api/bookings/${bookingId}/reschedule`, {
      method: "PATCH",
      body: JSON.stringify({ new_lesson_session_id }),
    }),

  updateBookingStatus: (bookingId: string, status: BookingStatus) =>
    request<{ booking_id: string; status: BookingStatus }>(
      `/api/bookings/${bookingId}/status`,
      {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }
    ),

  deleteBooking: (bookingId: string) =>
    request<{ deleted: boolean; id: string }>(`/api/bookings/${bookingId}`, {
      method: "DELETE",
    }),

  // Client Portal
  getMyProfile: () => request<ClientProfile>("/api/client/me"),

  updateMyContact: (email: string, phone: string) =>
    request<{ id: string; email: string; phone: string }>("/api/client/me", {
      method: "PATCH",
      body: JSON.stringify({ email, phone }),
    }),

  getMyBookings: () => request<ClientBookingItem[]>("/api/client/bookings"),

  getClientAvailableSessions: () =>
    request<SessionItem[]>("/api/client/sessions"),

  createMyBooking: (lesson_session_id: string, pass_id?: string | null) =>
    request("/api/client/bookings", {
      method: "POST",
      body: JSON.stringify({ lesson_session_id, pass_id: pass_id ?? null }),
    }),

  cancelMyBooking: (bookingId: string) =>
    request<{ booking_id: string; status: string }>(
      `/api/client/bookings/${bookingId}/cancel`,
      { method: "PATCH" }
    ),

  rescheduleMyBooking: (bookingId: string, new_lesson_session_id: string) =>
    request(`/api/client/bookings/${bookingId}/reschedule`, {
      method: "PATCH",
      body: JSON.stringify({ new_lesson_session_id }),
    }),

  getMyPasses: () => request<PassItem[]>("/api/client/passes"),

  getMyContracts: () => request<ContractItem[]>("/api/client/contracts"),

  getSchoolInfo: () => request<ClientSchoolInfo>("/api/client/info"),

  // Reports & PDF Export
  getAttendanceReport: (
    year: number,
    month: number,
    period: "full" | "first_half" | "second_half" = "full"
  ) => {
    const qs = new URLSearchParams({
      year: String(year),
      month: String(month),
      period,
    });
    return request<AttendanceReportResponse>(`/api/reports/attendance?${qs.toString()}`);
  },

  getPaymentsReport: (
    year: number,
    month: number,
    period: "full" | "first_half" | "second_half" = "full",
    scope: "all" | "period" = "all"
  ) => {
    const qs = new URLSearchParams({
      year: String(year),
      month: String(month),
      period,
      scope,
    });
    return request<PaymentsReportResponse>(`/api/reports/payments?${qs.toString()}`);
  },

  downloadReportPdf: (
    year: number,
    month: number,
    period: "full" | "first_half" | "second_half" = "full",
    section: ReportSection = "full",
    paymentsScope: "all" | "period" = "all"
  ) => {
    const qs = new URLSearchParams({
      year: String(year),
      month: String(month),
      period,
      section,
      payments_scope: paymentsScope,
    });
    const mm = String(month).padStart(2, "0");
    return downloadBinaryFile(
      `${API_URL}/api/reports/export/pdf?${qs.toString()}`,
      `raport_${section}_${year}_${mm}_${period}.pdf`
    );
  },
};
