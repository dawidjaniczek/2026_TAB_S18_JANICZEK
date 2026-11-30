import type {
  AuthUser,
  BookingCreatePayload,
  BookingItem,
  BookingStatus,
  ClientCreatePayload,
  ClientItem,
  ClientUpdatePayload,
  ContractCreatePayload,
  ContractItem,
  ContractUpdatePayload,
  FacilityItem,
  GroupCreatePayload,
  GroupItem,
  GroupUpdatePayload,
  InstructorCreatePayload,
  InstructorItem,
  InstructorQualificationItem,
  InstructorSkillItem,
  InstructorUpdatePayload,
  PassAttendedLessonItem,
  PassCreatePayload,
  PassItem,
  PassUpdatePayload,
  QualificationCreatePayload,
  QualificationUpdatePayload,
  SessionCreatePayload,
  SessionCreateResponse,
  SessionItem,
  SessionReschedulePayload,
} from "../types/api";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
    ...options,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.detail ?? `Błąd API (${response.status})`);
  }

  return response.json() as Promise<T>;
}

async function uploadBinaryFile<T>(url: string, file: File): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
    },
    body: file,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(
      errorData?.detail ?? `Nie udało się wgrać pliku (${response.status})`
    );
  }

  return response.json() as Promise<T>;
}

async function downloadBinaryFile(
  url: string,
  fallbackName: string
): Promise<void> {
  const response = await fetch(url);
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
  login: (email: string, password: string) =>
    request<AuthUser>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  getClients: () => request<ClientItem[]>("/api/clients"),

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

  deleteClient: (clientId: string) =>
    request<{ deleted: boolean; id: string }>(`/api/clients/${clientId}`, {
      method: "DELETE",
    }),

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

  getClientPasses: (clientId: string) =>
    request<PassItem[]>(`/api/clients/${clientId}/passes`),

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

  getPassAttendedLessons: (passId: string) =>
    request<PassAttendedLessonItem[]>(`/api/passes/${passId}/lessons`),

  deletePass: (passId: string) =>
    request<{ deleted: boolean; id: string }>(`/api/passes/${passId}`, {
      method: "DELETE",
    }),

  getClientContracts: (clientId: string) =>
    request<ContractItem[]>(`/api/clients/${clientId}/contracts`),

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
    request<{ deleted: boolean; id: string }>(`/api/contracts/${contractId}`, {
      method: "DELETE",
    }),

  getBookings: () => request<BookingItem[]>("/api/bookings"),

  createBooking: (payload: BookingCreatePayload) =>
    request<{ id: string }>("/api/bookings", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  markAttended: (bookingId: string) =>
    request<{ booking_id: string; status: string }>(
      `/api/bookings/${bookingId}/attend`,
      { method: "PATCH" }
    ),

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
};
