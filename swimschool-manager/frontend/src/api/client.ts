import type {
  AuthUser,
  BookingItem,
  ClientBookingItem,
  ClientDetails,
  ClientItem,
  ClientProfile,
  ClientSchoolInfo,
  ClientStatus,
  ContractItem,
  FacilityItem,
  GroupItem,
  GuardianItem,
  MembershipStatus,
  PassItem,
  SessionItem,
  SkillLevel,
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
    throw new Error(errorData?.detail ?? `Błąd API (${response.status})`);
  }

  return response.json() as Promise<T>;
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

  // Shared dictionaries & schedule
  getFacilities: () => request<FacilityItem[]>("/api/facilities"),
  getGroups: () => request<GroupItem[]>("/api/groups"),
  getSessions: () => request<SessionItem[]>("/api/sessions"),

  // Reception: Clients & Guardians & Memberships
  getClients: (params?: { search?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.status) qs.set("status", params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ClientItem[]>(`/api/clients${suffix}`);
  },

  getClientDetails: (clientId: string) =>
    request<ClientDetails>(`/api/clients/${clientId}`),

  createClient: (data: {
    first_name: string;
    last_name: string;
    phone: string;
    email?: string | null;
    birth_date?: string | null;
    skill_level: SkillLevel;
    notes?: string | null;
    create_portal_account?: boolean;
    portal_password?: string;
  }) =>
    request<ClientItem>("/api/clients", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateClient: (
    clientId: string,
    data: Partial<{
      first_name: string;
      last_name: string;
      phone: string;
      email: string | null;
      birth_date: string | null;
      skill_level: SkillLevel;
      status: ClientStatus;
      notes: string | null;
    }>
  ) =>
    request<ClientItem>(`/api/clients/${clientId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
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

  enrollClientInGroup: (clientId: string, swim_group_id: string, status: "ACTIVE" | "WAITLISTED") =>
    request(`/api/clients/${clientId}/memberships`, {
      method: "POST",
      body: JSON.stringify({ swim_group_id, status }),
    }),

  updateMembershipStatus: (clientId: string, membershipId: string, status: MembershipStatus) =>
    request(`/api/clients/${clientId}/memberships/${membershipId}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  // Reception: Bookings
  getBookings: (params?: { status?: string; client_id?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.client_id) qs.set("client_id", params.client_id);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<BookingItem[]>(`/api/bookings${suffix}`);
  },

  createBooking: (data: { client_id: string; lesson_session_id: string; pass_id?: string | null }) =>
    request<BookingItem>("/api/bookings", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  markAttended: (bookingId: string) =>
    request<{ booking_id: string; status: string }>(`/api/bookings/${bookingId}/attend`, {
      method: "PATCH",
    }),

  markNoShow: (bookingId: string) =>
    request<{ booking_id: string; status: string }>(`/api/bookings/${bookingId}/no-show`, {
      method: "PATCH",
    }),

  cancelBooking: (bookingId: string) =>
    request<{ booking_id: string; status: string }>(`/api/bookings/${bookingId}/cancel`, {
      method: "PATCH",
    }),

  rescheduleBooking: (bookingId: string, new_lesson_session_id: string) =>
    request(`/api/bookings/${bookingId}/reschedule`, {
      method: "PATCH",
      body: JSON.stringify({ new_lesson_session_id }),
    }),

  // Reception: Passes
  getPasses: (params?: { client_id?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.client_id) qs.set("client_id", params.client_id);
    if (params?.status) qs.set("status", params.status);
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
  }) =>
    request<PassItem>("/api/passes", {
      method: "POST",
      body: JSON.stringify(data),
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

  // Reception: Contracts
  getContracts: (params?: { client_id?: string; is_signed?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.client_id) qs.set("client_id", params.client_id);
    if (params?.is_signed !== undefined) qs.set("is_signed", String(params.is_signed));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ContractItem[]>(`/api/contracts${suffix}`);
  },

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

  signContract: (contractId: string, signed_file_url: string) =>
    request<ContractItem>(`/api/contracts/${contractId}/sign`, {
      method: "PATCH",
      body: JSON.stringify({ signed_file_url }),
    }),

  deleteContract: (contractId: string) =>
    request<{ status: string }>(`/api/contracts/${contractId}`, {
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

  getClientAvailableSessions: () => request<SessionItem[]>("/api/client/sessions"),

  createMyBooking: (lesson_session_id: string, pass_id?: string | null) =>
    request("/api/client/bookings", {
      method: "POST",
      body: JSON.stringify({ lesson_session_id, pass_id: pass_id ?? null }),
    }),

  cancelMyBooking: (bookingId: string) =>
    request<{ booking_id: string; status: string }>(`/api/client/bookings/${bookingId}/cancel`, {
      method: "PATCH",
    }),

  rescheduleMyBooking: (bookingId: string, new_lesson_session_id: string) =>
    request(`/api/client/bookings/${bookingId}/reschedule`, {
      method: "PATCH",
      body: JSON.stringify({ new_lesson_session_id }),
    }),

  getMyPasses: () => request<PassItem[]>("/api/client/passes"),

  getMyContracts: () => request<ContractItem[]>("/api/client/contracts"),

  getSchoolInfo: () => request<ClientSchoolInfo>("/api/client/info"),
};
