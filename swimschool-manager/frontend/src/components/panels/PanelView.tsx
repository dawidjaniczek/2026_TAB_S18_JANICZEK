import type { AuthUser } from "../../types/api";
import { ClientAccountModule } from "../client/ClientAccountModule";
import { ClientInfoModule } from "../client/ClientInfoModule";
import { ClientPassesContractsModule } from "../client/ClientPassesContractsModule";
import { ClientSessionsModule } from "../client/ClientSessionsModule";
import { ReceptionBookingsModule } from "../reception/ReceptionBookingsModule";
import { ReceptionClientsModule } from "../reception/ReceptionClientsModule";
import { ReceptionContractsModule } from "../reception/ReceptionContractsModule";
import { ReceptionPassesModule } from "../reception/ReceptionPassesModule";
import { ClientsPanel } from "./ClientsPanel";
import { AttendancePanel } from "./ExtraPanels";
import { GroupsPanel } from "./GroupsPanel";
import { GuidePanel } from "./GuidePanel";
import { ReportsPanel } from "./ReportsPanel";
import { SchedulePanel } from "./SchedulePanel";
import { UsersPanel } from "./UsersPanel";
import {
  MODULES_BY_ROLE,
  type DashboardModule,
  type ModuleId,
} from "./moduleConfig";

interface PanelViewProps {
  user: AuthUser;
  module: DashboardModule;
  onBack: () => void;
  onSelectModule: (module: DashboardModule) => void;
  onContactSynced?: (email: string, phone: string) => void;
}

function renderModuleContent(
  moduleId: ModuleId,
  user: AuthUser,
  onContactSynced?: (email: string, phone: string) => void
) {
  const fullName = `${user.first_name} ${user.last_name}`;

  switch (moduleId) {
    // ADMIN
    case "users":
      return <UsersPanel />;
    case "groups":
      return <GroupsPanel canManage heading="Wszystkie grupy pływackie" />;
    case "schedule":
      return <SchedulePanel canCreate />;
    case "reports":
      return <ReportsPanel />;

    // INSTRUCTOR
    case "my-groups":
      return (
        <GroupsPanel
          canManage
          canCreate={false}
          heading="Grupy pływackie"
        />
      );
    case "instructor-schedule":
      return (
        <SchedulePanel
          canCreate
          instructorId={user.id}
          instructorFullName={fullName}
          lockToInstructor
        />
      );
    case "attendance":
      return <AttendancePanel />;
    case "levels-notes":
      return (
        <ClientsPanel
          heading="Poziomy i uwagi o kursantach"
          allowNotesEdit
        />
      );

    // RECEPTION
    case "clients":
      return <ReceptionClientsModule />;
    case "bookings":
      return <ReceptionBookingsModule />;
    case "passes":
      return <ReceptionPassesModule />;
    case "contracts":
      return <ReceptionContractsModule />;

    // CLIENT (USER)
    case "my-account":
      return <ClientAccountModule onContactSynced={onContactSynced} />;
    case "my-sessions":
      return <ClientSessionsModule />;
    case "my-passes":
      return <ClientPassesContractsModule />;
    case "info":
      return <ClientInfoModule />;

    // GUIDE (ALL ROLES)
    case "guide":
      return <GuidePanel role={user.role} />;
  }
}

export function PanelView({
  user,
  module,
  onBack,
  onSelectModule,
  onContactSynced,
}: PanelViewProps) {
  const roleModules = MODULES_BY_ROLE[user.role];

  return (
    <div className="module-view">
      <div className="module-toolbar">
        <button type="button" className="back-button" onClick={onBack}>
          ← Powrót do panelu głównego
        </button>

        <nav className="module-tabs" aria-label="Moduły panelu">
          {roleModules.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`module-tab ${item.id === module.id ? "active" : ""}`}
              onClick={() => onSelectModule(item)}
            >
              <span>{item.icon}</span>
              {item.title}
            </button>
          ))}
        </nav>
      </div>

      <div className="module-header">
        <div className="card-icon">{module.icon}</div>
        <div>
          <div className="welcome-label">MODUŁ SYSTEMU</div>
          <h1>{module.title}</h1>
          <p className="module-subtitle">{module.description}</p>
        </div>
      </div>

      {renderModuleContent(module.id, user, onContactSynced)}
    </div>
  );
}
