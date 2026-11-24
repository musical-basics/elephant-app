import { useEffect, useMemo, useRef, useState } from "react";
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  Cloud,
  ClipboardList,
  Copy,
  Download,
  Flag,
  Folder,
  GripVertical,
  Home,
  Layers,
  Leaf,
  List,
  LoaderCircle,
  LogOut,
  Moon,
  NotebookPen,
  Pencil,
  Repeat,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Timer,
  Upload,
  Volume2,
  X,
  Zap,
} from "lucide-react";
import DesignGallery from "./components/DesignGallery";
import CompletionCelebration from "./components/CompletionCelebration";
import ProjectSearch from "./components/ProjectSearch";
import Analytics from "./components/Analytics";
import ActivityLog from "./components/ActivityLog";
import Routine from "./components/Routine";
import Diary from "./components/Diary";
import type { DiaryView } from "./components/Diary";
import { ConnectAnotherDevice } from "./components/WorkspaceConnection";
import { saveLogEntry, removeLogEntry } from "./lib/activityLog";
import {
  addStarterRoutine,
  logRoutine,
  removeRoutine,
  removeWeeklyItem,
  routineProgress,
  saveRoutine,
  saveWeeklyItem,
} from "./lib/routine";
import { saveDiaryEntry, removeDiaryEntry, setDiarySort } from "./lib/diary";
import type { DiaryDraft, DiaryEntry, DiarySort } from "./lib/diary";
import {
  PointsAmountField,
  PointsBoard,
  PointsFields,
  PointsSettings,
  readPointsFields,
} from "./components/Points";
import {
  describePoints,
  formatPoints,
  inferQuantity,
  pointsSummary,
  rollPointsWeek,
  roundPoints,
  setWeeklyTarget,
  setWeekStart,
  shortPoints,
  weekStartsOn,
} from "./lib/points";
import FocusTimer from "./components/FocusTimer";
import ProjectFocus from "./components/ProjectFocus";
import Calendar from "./components/Calendar";
import ScheduledItemSheet from "./components/ScheduledItemSheet";
import DeadlineSheet from "./components/DeadlineSheet";
import {
  deadlineEntries,
  removeDeadline,
  saveDeadline,
  toggleDeadline,
} from "./lib/deadlines";
import type { Deadline } from "./lib/deadlines";
import ScheduledReminderCard from "./components/ScheduledReminderCard";
import { Botanical, Elephant } from "./components/Elephant";
import Sheet from "./components/Sheet";
import { designs } from "./lib/designs";
import type { DesignId } from "./lib/designs";
import {
  addItem,
  addCompletedItem,
  addProject,
  completeCurrent,
  currentQueueEntry,
  activeFocusMode,
  setFocusMode,
  setItemPoints,
  createEmptyState,
  deleteItem,
  deleteProject,
  duplicateItem,
  exportCsv,
  moveItem,
  putBackItem,
  renameItem,
  reorderItem,
  resolveQueue,
  takeBite,
  updateProject,
  validateImport,
  MAX_PROJECT_NOTES_LENGTH,
} from "./lib/model";
import type { AppState, Item, ItemDetails, Project } from "./lib/model";
import { useWorkspace } from "./lib/useWorkspace";
import type { LocalPianoConnection } from "./lib/localPianoConnection";
import { useCountdown } from "./lib/useCountdown";
import {
  playCompletionSound,
  preloadCompletionSound,
} from "./lib/completionSound";
import { formatElapsedTime, inferDurationSeconds } from "./lib/duration";
import {
  acknowledgeReminder,
  deleteScheduledItem,
  getActiveReminder,
  presentReminder,
  saveScheduledItem,
  toggleScheduledItem,
} from "./lib/schedule";
import type { ScheduledItem } from "./lib/schedule";

type Screen =
  | "home"
  | "focus"
  | "projects-home"
  | "projects"
  | "project"
  | "completed"
  | "analytics"
  | "calendar"
  | "log"
  | "routine"
  | "diary"
  | "settings"
  | "queue";
type Route = { design: DesignId | null; screen: Screen; projectId?: string };
type Modal =
  | { kind: "scheduled"; item?: ScheduledItem; date?: string }
  | { kind: "deleteScheduled"; item: ScheduledItem }
  | { kind: "deadline"; deadline?: Deadline; date?: string }
  | { kind: "deleteDeadline"; deadline: Deadline }
  | { kind: "item"; projectId?: string; afterId?: string }
  | { kind: "completedItem" }
  | { kind: "project" }
  | { kind: "bite" }
  | { kind: "rename"; item: Item }
  | { kind: "points"; item: Item }
  | { kind: "delete"; item: Item }
  | { kind: "deleteProject"; project: Project }
  | { kind: "completeProject"; project: Project }
  | {
      kind: "completeItem";
      item: Item;
      scope: string;
      timing: { elapsedSeconds: number; wasRunning: boolean } | null;
      /** Completes one occurrence of a recurring item, which comes back. */
      again: boolean;
    }
  | { kind: "reset" }
  | { kind: "import"; data: AppState };

function readRoute(): Route {
  const [hashDesign, screen, projectId] = window.location.hash
    .replace(/^#\/?/, "")
    .split("/");
  const design = window.location.hash.startsWith("#/")
    ? hashDesign
    : new URLSearchParams(window.location.search).get("design");
  let decodedProjectId: string | undefined;
  try {
    decodedProjectId = projectId ? decodeURIComponent(projectId) : undefined;
  } catch {
    decodedProjectId = undefined;
  }
  return {
    design: designs.some((d) => d.id === design) ? (design as DesignId) : null,
    screen: ([
      "home",
      "focus",
      "projects-home",
      "projects",
      "project",
      "completed",
      "analytics",
      "calendar",
      "log",
      "routine",
      "diary",
      "settings",
      "queue",
    ].includes(screen)
      ? screen
      : "home") as Screen,
    projectId: decodedProjectId,
  };
}

function formatDate(value: string, includeTime = false) {
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    ...(includeTime ? ({ hour: "numeric", minute: "2-digit" } as const) : {}),
  });
}

/** Minutes from the timer or a duration in the title; units from a number in the title. */
function suggestedPointsAmount(item: Item, elapsedSeconds?: number): string {
  if (item.points?.kind === "perMinute") {
    const seconds = elapsedSeconds ?? inferDurationSeconds(item.title);
    return seconds === null ? "" : String(roundPoints(seconds / 60));
  }
  if (item.points?.kind === "perUnit")
    return String(inferQuantity(item.title) ?? 1);
  return "";
}

function countCompletedToday(items: Item[]) {
  const today = new Date().toDateString();
  return items.filter(
    (item) =>
      item.completedAt && new Date(item.completedAt).toDateString() === today,
  ).length;
}

const COMPLETED_PAGE_SIZE = 25;
const EMPTY_DIARY_ENTRIES: DiaryEntry[] = [];

function submitTaskOnEnter(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
  if (
    event.key !== "Enter" ||
    event.shiftKey ||
    event.nativeEvent.isComposing ||
    event.nativeEvent.keyCode === 229
  )
    return;
  event.preventDefault();
  if (!event.repeat) event.currentTarget.form?.requestSubmit();
}

/** Points and recurrence from the add and edit item sheets. */
function readItemDetails(fields: FormData): ItemDetails {
  return {
    points: readPointsFields(fields),
    recurring: fields.get("recurring") === "on",
  };
}

function downloadFile(content: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export default function App({
  localPiano,
}: {
  localPiano: LocalPianoConnection;
}) {
  const workspace = useWorkspace(localPiano.key);
  const { state, update } = workspace;
  const [route, setRoute] = useState<Route>(readRoute);
  const [modal, setModal] = useState<Modal | null>(null);
  const isScheduling =
    modal?.kind === "scheduled" ||
    modal?.kind === "deleteScheduled" ||
    modal?.kind === "deadline" ||
    modal?.kind === "deleteDeadline";
  const [formError, setFormError] = useState("");
  const [completionAmount, setCompletionAmount] = useState("");
  const [toast, setToast] = useState("");
  const [completionCelebration, setCompletionCelebration] = useState<
    string | null
  >(null);
  const [projectTab, setProjectTab] = useState<"active" | "inactive">("active");
  const [sort, setSort] = useState("name");
  const [search, setSearch] = useState("");
  const [completedPage, setCompletedPage] = useState(1);
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [focusProjectPanel, setFocusProjectPanel] = useState<
    "notes" | "completed" | null
  >(null);
  const [clockTick, setClockTick] = useState(0);
  const importRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const [emailStatus, setEmailStatus] = useState("");
  const [sending, setSending] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [csvList, setCsvList] = useState<
    | "queue"
    | "completed"
    | "active"
    | "inactive"
    | "items"
    | "completedProjects"
  >("completed");
  const { design: designId, screen, projectId } = route;
  const completedTab =
    screen === "completed" && projectId === "projects" ? "projects" : "items";
  const screenTitle =
    screen === "focus"
      ? "Do now"
      : screen === "projects-home"
        ? "Projects"
        : screen === "project"
          ? "Project details"
          : screen === "queue"
            ? "Master list"
            : screen.charAt(0).toUpperCase() + screen.slice(1);
  const design = designs.find((d) => d.id === designId) ?? designs[0];
  const queue = resolveQueue(state);
  const current = currentQueueEntry(state);
  const currentProjectCompletedItems = current?.project
    ? state.items
        .filter(
          (item) =>
            item.projectId === current.project!.id &&
            item.completedAt &&
            !item.isPlaceholder,
        )
        .sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))
    : [];
  const currentOccurrences = current?.item.recurring
    ? state.items.filter((item) => item.recurrenceOf === current.item.id).length
    : 0;
  const focusMode = activeFocusMode(state);
  const now = Date.now();
  const reminder = getActiveReminder(state, now);
  const points = pointsSummary(state, now);
  const showPoints = points.weeklyTarget !== null || points.week > 0;
  const timerScope = localPiano.key
    ? "local:local"
    : `${workspace.mode}:${workspace.userEmail ?? "local"}`;
  const countdown = useCountdown({
    itemId:
      reminder || current?.item.isPlaceholder
        ? null
        : (current?.item.id ?? null),
    scope: timerScope,
    ready: workspace.ready,
    active: screen === "focus",
  });
  const project = state.projects.find((p) => p.id === projectId);
  const remainingProjectItems = state.items.filter(
    (item) => item.projectId === project?.id && !item.completedAt,
  );
  const completedItems = state.items
    .filter((i) => i.completedAt)
    .sort((a, b) => b.completedAt!.localeCompare(a.completedAt!));
  const completedToday = countCompletedToday(completedItems);
  const matchingCompletedItems = completedItems.filter((item) =>
    item.title.toLowerCase().includes(search.toLowerCase()),
  );
  const completedPageCount = Math.max(
    1,
    Math.ceil(matchingCompletedItems.length / COMPLETED_PAGE_SIZE),
  );
  const currentCompletedPage = Math.min(completedPage, completedPageCount);
  const completedPageStart = (currentCompletedPage - 1) * COMPLETED_PAGE_SIZE;
  const visibleCompletedItems = matchingCompletedItems.slice(
    completedPageStart,
    completedPageStart + COMPLETED_PAGE_SIZE,
  );
  const activeProjects = state.projects.filter((p) => p.status === "active");
  const diaryEntries = state.diary ?? EMPTY_DIARY_ENTRIES;
  const diaryActions = useMemo(
    () => ({
      onView(view: DiaryView) {
        window.location.hash = `/${design.id}/diary${view === "list" ? "/list" : ""}`;
      },
      onSort(sort: DiarySort) {
        update((current) => setDiarySort(current, sort));
      },
      onSave(draft: DiaryDraft, id?: string) {
        update((current) => saveDiaryEntry(current, draft, id));
      },
      onDelete(id: string) {
        update((current) => removeDiaryEntry(current, id));
      },
    }),
    [design.id, update],
  );

  useEffect(() => {
    setCompletedPage((page) => Math.min(page, completedPageCount));
  }, [completedPageCount]);

  useEffect(() => {
    setFocusProjectPanel(null);
  }, [current?.project?.id]);

  function changeCompletedPage(page: number) {
    setCompletedPage(page);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    void preloadCompletionSound();
  }, []);

  useEffect(() => {
    const tick = () => setClockTick((value) => value + 1);
    const timer = window.setInterval(tick, 15_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  useEffect(() => {
    if (!workspace.ready) return;
    // An empty queue has no task to interrupt. Otherwise only task completion
    // presents a new reminder; reloads retain an already-presented reminder.
    if (!current || (state.activeReminder && !reminder)) {
      const next = presentReminder(state);
      if (next !== state) update(next);
    }
  }, [
    state,
    workspace.ready,
    clockTick,
    current?.item.id,
    Boolean(reminder),
    update,
  ]);
  useEffect(() => {
    if (!workspace.ready) return;
    // When a points week ends, save its result and next week's goal.
    const next = rollPointsWeek(state);
    if (next !== state) update(next);
  }, [state, workspace.ready, clockTick, update]);

  useEffect(() => {
    const handler = () => {
      if (
        modal?.kind === "completeItem" &&
        modal.timing?.wasRunning &&
        current?.item.id === modal.item.id &&
        timerScope === modal.scope
      )
        countdown.resume();
      setRoute(readRoute());
      setCompletedPage(1);
      setSelectedItem(null);
      setModal(null);
      setCompletionCelebration(null);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", handler);
    return () => window.removeEventListener("hashchange", handler);
  }, [modal, countdown.resume, current?.item.id, timerScope]);
  useEffect(() => {
    document.title = designId
      ? `Elephant · ${design.name} · ${screenTitle}`
      : "Elephant — Five fresh perspectives";
  }, [designId, design.name, screenTitle]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    setFormError("");
  }, [modal]);
  useEffect(() => {
    if (!completionCelebration) return;
    const timeout = window.setTimeout(
      () => setCompletionCelebration(null),
      1800,
    );
    return () => window.clearTimeout(timeout);
  }, [completionCelebration]);

  function navigate(next: Screen, id?: string) {
    window.location.hash = `/${design.id}/${next}${id ? `/${encodeURIComponent(id)}` : ""}`;
  }
  function downloadBackup() {
    if (workspace.recoveryNeeded) return;
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      downloadFile(
        JSON.stringify(state, null, 2),
        `elephant-backup-${timestamp}.json`,
        "application/json",
      );
      setToast("JSON backup download started. Keep the file somewhere safe.");
    } catch {
      setToast("Could not start the backup download. Please try again.");
    }
  }
  function mutate(
    action: (s: AppState) => AppState,
    message?: string | ((next: AppState) => string),
  ) {
    try {
      const next = action(state);
      update(next);
      if (message)
        setToast(typeof message === "function" ? message(next) : message);
      return true;
    } catch (e) {
      setFormError(
        e instanceof Error
          ? e.message
          : "Something went wrong. Please try again.",
      );
      return false;
    }
  }
  function changeFocusMode(projectId: string | null, between: number) {
    update((current) => setFocusMode(current, projectId, between));
    setToast(
      projectId
        ? "Focus mode is on."
        : "Focus mode off. Back to your master list.",
    );
    if (projectId) navigate("focus");
  }
  function completeFocusedItem(
    timeSpentSeconds?: number,
    pointsQuantity?: number,
    again = false,
  ) {
    if (!current || current.item.isPlaceholder) return;
    if (
      mutate(
        (s) => completeCurrent(s, timeSpentSeconds, pointsQuantity, again),
        (next) => {
          const count = countCompletedToday(next.items);
          const completed = next.items.find((item) =>
            again
              ? item.recurrenceOf === current.item.id &&
                !state.items.some((old) => old.id === item.id)
              : item.id === current.item.id,
          );
          const earned = completed?.pointsEarned;
          return `${again ? "Done for now; it comes back next time." : "One small step, done."}${earned === undefined ? "" : ` +${formatPoints(earned)} ${earned === 1 ? "point" : "points"}.`} ${count} ${count === 1 ? "item" : "items"} completed today.${focusMode && !activeFocusMode(next) ? " Focus mode finished; back to the master list." : ""}`;
        },
      )
    ) {
      setModal(null);
      setCompletionCelebration(`${current.item.id}:${Date.now()}`);
      void playCompletionSound();
      // A recurring item can come straight back; start its timer fresh.
      if (again) countdown.reset();
    }
  }
  function finishCurrentItem(again = false) {
    if (!current || current.item.isPlaceholder) return;
    const timing = countdown.pauseForCompletion();
    // Time- and quantity-based points need an amount before completing.
    if (
      timing ||
      (current.item.points && current.item.points.kind !== "fixed")
    ) {
      setCompletionAmount(
        suggestedPointsAmount(current.item, timing?.elapsedSeconds),
      );
      setModal({
        kind: "completeItem",
        item: current.item,
        scope: timerScope,
        timing,
        again,
      });
    } else {
      completeFocusedItem(undefined, undefined, again);
    }
  }
  function closeModal() {
    if (restoring) return;
    if (
      modal?.kind === "completeItem" &&
      modal.timing?.wasRunning &&
      current?.item.id === modal.item.id &&
      timerScope === modal.scope
    )
      countdown.resume();
    setModal(null);
  }
  function confirmCompletion(saveTime: boolean) {
    if (modal?.kind !== "completeItem") return;
    if (
      !workspace.ready ||
      current?.item.id !== modal.item.id ||
      timerScope !== modal.scope
    ) {
      setFormError(
        "Your current task changed. Close this sheet and check Do now before completing it.",
      );
      return;
    }
    const rate = modal.item.points && modal.item.points.kind !== "fixed";
    completeFocusedItem(
      saveTime ? modal.timing?.elapsedSeconds : undefined,
      rate
        ? completionAmount.trim()
          ? Number(completionAmount)
          : NaN
        : undefined,
      modal.again,
    );
  }
  function submit(action: (s: AppState) => AppState, message: string) {
    try {
      update(action(state));
      setModal(null);
      setToast(message);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Please check the fields.");
    }
  }
  function duplicate(item: Item) {
    mutate(
      (s) => duplicateItem(s, item.id),
      item.completedAt
        ? item.projectId
          ? "Copy added to the end of the project."
          : "Copy added to the end of the master queue."
        : "Item duplicated.",
    );
  }
  function submitForm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    if (modal?.kind === "item")
      submit(
        (s) =>
          addItem(
            s,
            String(fields.get("title")),
            String(fields.get("projectId")) || undefined,
            modal.afterId,
            readItemDetails(fields),
          ),
        "A small step, added.",
      );
    if (modal?.kind === "completedItem")
      submit(
        (s) =>
          addCompletedItem(
            s,
            String(fields.get("title")),
            String(fields.get("projectId")) || undefined,
          ),
        "Completed item logged.",
      );
    if (modal?.kind === "project") {
      try {
        const next = addProject(state, String(fields.get("name")));
        const created = next.projects.find(
          (p) => !state.projects.some((old) => old.id === p.id),
        );
        update(next);
        setModal(null);
        if (created) navigate("project", created.id);
      } catch (e) {
        setFormError((e as Error).message);
      }
    }
    if (modal?.kind === "bite")
      submit(
        (s) =>
          takeBite(
            s,
            String(fields.get("first")),
            String(fields.get("remainder")),
          ),
        "A smaller step. You’ve got this.",
      );
    if (modal?.kind === "rename")
      submit(
        (s) =>
          renameItem(
            s,
            modal.item.id,
            String(fields.get("title")),
            readItemDetails(fields),
          ),
        modal.item.isPlaceholder ? "A small step, added." : "Item updated.",
      );
    if (modal?.kind === "points")
      submit(
        (s) => setItemPoints(s, modal.item.id, readPointsFields(fields)),
        "Points saved.",
      );
  }

  if (!designId)
    return (
      <DesignGallery
        onSelect={(id) => {
          window.location.hash = `/${id}/home`;
        }}
      />
    );

  const links: {
    screen: Screen;
    label: string;
    icon: ReactNode;
    // Mobile reaches these from the header; the bottom bar fits seven 44px targets.
    desktopOnly?: true;
  }[] = [
    { screen: "home", label: "Home", icon: <Home size={20} /> },
    { screen: "focus", label: "Do now", icon: <Circle size={20} /> },
    { screen: "projects-home", label: "Projects", icon: <Layers size={20} /> },
    { screen: "calendar", label: "Calendar", icon: <CalendarDays size={20} /> },
    { screen: "log", label: "Log", icon: <ClipboardList size={20} /> },
    {
      screen: "routine",
      label: "Routine",
      icon: <Repeat size={20} />,
      desktopOnly: true,
    },
    {
      screen: "diary",
      label: "Diary",
      icon: <NotebookPen size={20} />,
      desktopOnly: true,
    },
    {
      screen: "completed",
      label: "Completed",
      icon: <CircleCheck size={20} />,
    },
    { screen: "analytics", label: "Analytics", icon: <BarChart3 size={20} /> },
  ];
  const nav = (mobile = false) => (
    <nav
      aria-label={mobile ? "Mobile navigation" : "Main navigation"}
      className={mobile ? "bottom-nav" : "side-nav"}
    >
      {links
        .filter((link) => !mobile || !link.desktopOnly)
        .map((link) => (
          <button
            key={link.screen}
            onClick={() => navigate(link.screen)}
            aria-current={
              screen === link.screen ||
              ((screen === "project" || screen === "projects") &&
                link.screen === "projects-home")
                ? "page"
                : undefined
            }
          >
            {link.icon}
            <span>{link.label}</span>
          </button>
        ))}
    </nav>
  );

  return (
    <div className={`theme theme-${design.id}`}>
      <div className="design-toolbar">
        <a href="#/" className="back-designs">
          <ArrowLeft size={14} />
          <span>All designs</span>
        </a>
        <div className="design-picker">
          <span className="toolbar-caption">EXPLORING</span>
          <span className="design-dot" />
          <select
            aria-label="Select a design"
            value={design.id}
            onChange={(e) => {
              window.location.hash = `/${e.target.value}/${screen}${projectId ? `/${encodeURIComponent(projectId)}` : ""}`;
            }}
          >
            {designs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.number} / {d.name}
              </option>
            ))}
          </select>
          <ChevronDown size={13} />
        </div>
        <span className="toolbar-right">One app. Five perspectives.</span>
      </div>
      <div className="app-shell">
        <aside className="sidebar">
          <button className="wordmark" onClick={() => navigate("home")}>
            <Elephant />
            <span>
              elephant<span className="wordmark-dot">.</span>
            </span>
          </button>
          <p className="side-caption">ONE BITE AT A TIME</p>
          {nav()}
          <div className="sidebar-bottom">
            <div className="sidebar-note">
              <Leaf size={19} />
              <p>
                There’s only one thing
                <br />
                to do right now.
              </p>
            </div>
            <button
              className={`settings-link ${screen === "settings" ? "active" : ""}`}
              onClick={() => navigate("settings")}
            >
              <Settings size={19} />
              Settings
            </button>
            <div className="sidebar-profile">
              <Avatar profile={state.profile} />
              <div>
                <strong>{state.profile.name || "Your space"}</strong>
                <small>
                  {localPiano.key
                    ? workspace.syncStatus
                    : workspace.mode === "cloud"
                      ? "Your personal space"
                      : "Saved on this device"}
                </small>
              </div>
            </div>
          </div>
        </aside>
        <div className={`main-shell screen-${screen}`}>
          <header className="app-header">
            <button
              className="wordmark mobile-wordmark"
              onClick={() => navigate("home")}
            >
              <Elephant size={28} />
              <span>elephant.</span>
            </button>
            <div className="desktop-breadcrumb">
              <span>Your space</span>
              <ChevronRight size={13} />
              <strong>{screenTitle}</strong>
            </div>
            <div className="header-actions">
              <span className="local-badge">
                <span />
                {localPiano.key
                  ? "Supabase workspace"
                  : workspace.mode === "cloud"
                    ? "Personal space"
                    : "Local workspace"}
              </span>
              <button
                className="icon-button mobile-diary"
                aria-label="Diary"
                aria-current={screen === "diary" ? "page" : undefined}
                onClick={() => navigate("diary")}
              >
                <NotebookPen size={20} />
              </button>
              <button
                className="icon-button mobile-settings"
                aria-label="Settings"
                onClick={() => navigate("settings")}
              >
                <Settings size={20} />
              </button>
              <button
                className="add-top"
                aria-label="Add item"
                onClick={() =>
                  setModal({
                    kind: "item",
                    projectId: screen === "project" ? projectId : undefined,
                  })
                }
              >
                <Plus size={18} />
                <span>Add item</span>
              </button>
              {screen === "focus" && (
                <button
                  className="add-top completed-top"
                  aria-label="Add item to be completed now"
                  title="Log an item you just completed"
                  onClick={() => setModal({ kind: "completedItem" })}
                >
                  <CircleCheck size={18} />
                  <span>Completed now</span>
                </button>
              )}
            </div>
          </header>
          {workspace.ready && !localPiano.key && !workspace.userEmail && (
            <div className="workspace-connection-banner">
              <span>
                This browser is using a local workspace. Your other devices’
                data isn’t connected.
              </span>
              <a href="#/connect">Connect existing workspace</a>
            </div>
          )}
          {workspace.error && (
            <div className="sync-warning" role="status">
              <Cloud size={17} />
              <span>{workspace.error}</span>
              <button onClick={() => navigate("settings")}>Details</button>
            </div>
          )}
          {!workspace.ready ? (
            <div className="loading-state">
              <LoaderCircle className="spin" />
              Opening your space…
            </div>
          ) : (
            <main id="main-content" className="app-content">
              {screen === "home" && (
                <>
                  <div className="home-intro">
                    <div>
                      <p className="eyebrow">
                        {new Date().toLocaleDateString(undefined, {
                          weekday: "long",
                          month: "long",
                          day: "numeric",
                        })}
                      </p>
                      <h1>
                        {design.id === "orbit"
                          ? "Welcome to your space"
                          : design.id === "pop"
                            ? `Hey, ${state.profile.name || "you"}.`
                            : `Welcome, ${state.profile.name || "friend"}.`}
                        <span className="greeting-mark">
                          {design.id === "ember" ? (
                            <Sun />
                          ) : design.id === "orbit" ? (
                            <Sparkles />
                          ) : design.id === "pop" ? (
                            <Zap />
                          ) : (
                            <Leaf />
                          )}
                        </span>
                      </h1>
                      <p className="muted">{design.description}</p>
                    </div>
                    <Avatar profile={state.profile} large />
                  </div>
                  <section className={`home-hero hero-${design.id}`}>
                    <div className="hero-art" aria-hidden="true">
                      {design.id === "still" ? (
                        <>
                          <div className="botanical-disc" />
                          <Botanical />
                        </>
                      ) : design.id === "ember" ? (
                        <div className="ember-sun">
                          <div />
                          <div />
                          <div />
                        </div>
                      ) : design.id === "orbit" ? (
                        <div className="orbit-art">
                          <div className="orbital-ring ring-one" />
                          <div className="orbital-ring ring-two" />
                          <div className="orbit-planet" />
                          <span className="star star-one">✦</span>
                          <span className="star star-two">✦</span>
                        </div>
                      ) : design.id === "tide" ? (
                        <div className="tide-art">
                          <span />
                          <span />
                          <span />
                        </div>
                      ) : (
                        <div className="pop-art">
                          <span>✳</span>
                          <div>
                            ONE
                            <br />
                            BITE.
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="hero-content">
                      <div className="hero-kicker">
                        {design.id === "orbit" ? (
                          <Moon size={15} />
                        ) : design.id === "pop" ? (
                          <Zap size={15} />
                        ) : (
                          <span className="tiny-dot" />
                        )}
                        <span>
                          {design.id === "pop"
                            ? "LET’S MAKE A LITTLE PROGRESS"
                            : "YOUR NEXT SMALL STEP"}
                        </span>
                      </div>
                      <h2>
                        {design.id === "still" ? (
                          <>
                            One thing.
                            <br />
                            <em>At your own pace.</em>
                          </>
                        ) : design.id === "ember" ? (
                          <>
                            Good things
                            <br />
                            start <em>small.</em>
                          </>
                        ) : design.id === "orbit" ? (
                          <>
                            Less noise.
                            <br />
                            <em>More focus.</em>
                          </>
                        ) : design.id === "tide" ? (
                          <>
                            A clearer mind.
                            <br />
                            <em>A smaller step.</em>
                          </>
                        ) : (
                          <>
                            BIG THINGS.
                            <br />
                            <span>SMALL BITES.</span>
                          </>
                        )}
                      </h2>
                      <p>
                        {design.id === "orbit"
                          ? "Let the rest of the world wait a moment."
                          : "You don’t have to do it all. Just the next little thing."}
                      </p>
                      <button
                        className="primary-button start-button"
                        onClick={() => navigate("focus")}
                      >
                        {current || reminder
                          ? "Start working"
                          : "Find your next step"}
                        <ArrowRight size={19} />
                      </button>
                      <span className="hero-footnote">
                        {current || reminder
                          ? "Just one item. That’s all you need to see."
                          : "A fresh page. Add something you’d like to do."}
                      </span>
                    </div>
                  </section>
                  <PointsBoard
                    summary={points}
                    onSetGoal={() => navigate("settings")}
                  />
                  <div className="home-lower">
                    <section className="daily-note">
                      <span className="note-icon">
                        <CheckCheck size={23} />
                      </span>
                      <div>
                        <strong>
                          {completedToday === 0
                            ? "Every little step counts."
                            : `${completedToday} little ${completedToday === 1 ? "step" : "steps"} forward today.`}
                        </strong>
                        <p>
                          {completedToday === 0
                            ? "Your progress starts with one small thing."
                            : "Take a breath. Look how far you’ve come."}
                        </p>
                      </div>
                      {completedToday > 0 && (
                        <span className="daily-number">
                          {String(completedToday).padStart(2, "0")}
                        </span>
                      )}
                    </section>
                    <div className="home-links">
                      <button
                        className="home-link"
                        onClick={() => navigate("projects-home")}
                      >
                        <span className="link-icon">
                          <Layers size={21} />
                        </span>
                        <span>
                          <strong>Manage projects</strong>
                          <small>
                            {activeProjects.length} active{" "}
                            {activeProjects.length === 1
                              ? "project"
                              : "projects"}
                          </small>
                        </span>
                        <ArrowUpRight size={20} />
                      </button>
                      <button
                        className="home-link"
                        onClick={() => navigate("completed")}
                      >
                        <span className="link-icon">
                          <CircleCheck size={21} />
                        </span>
                        <span>
                          <strong>Little wins</strong>
                          <small>Your completed items</small>
                        </span>
                        <ArrowUpRight size={20} />
                      </button>
                      <button
                        className="home-link"
                        onClick={() => navigate("diary")}
                      >
                        <span className="link-icon">
                          <NotebookPen size={21} />
                        </span>
                        <span>
                          <strong>Diary</strong>
                          <small>A few words for today</small>
                        </span>
                        <ArrowUpRight size={20} />
                      </button>
                      <button
                        className="home-link"
                        onClick={() => navigate("routine")}
                      >
                        <span className="link-icon">
                          <Repeat size={21} />
                        </span>
                        <span>
                          <strong>Routine</strong>
                          <small>Log the everyday things</small>
                        </span>
                        <ArrowUpRight size={20} />
                      </button>
                      <button
                        className="home-link settings-home-link"
                        onClick={() => navigate("settings")}
                      >
                        <span className="link-icon">
                          <Settings size={21} />
                        </span>
                        <span>
                          <strong>Make yourself at home</strong>
                          <small>Settings & your data</small>
                        </span>
                        <ArrowUpRight size={20} />
                      </button>
                    </div>
                  </div>
                  {state.settings.showMasterList && (
                    <button
                      className="text-button master-link"
                      onClick={() => navigate("queue")}
                    >
                      <List size={17} />
                      View master list
                      <ArrowRight size={16} />
                    </button>
                  )}
                  <footer className="app-footnote">
                    <Elephant size={22} />
                    <span>How do you eat an elephant? One bite at a time.</span>
                  </footer>
                </>
              )}

              {screen === "focus" && (
                <div
                  className={`focus-page${!reminder && current && !current.item.isPlaceholder ? " timer-open" : ""}${!reminder && current?.item.isPlaceholder ? " has-placeholder" : ""}`}
                >
                  <div className="focus-top">
                    <button
                      className="text-button"
                      onClick={() => navigate("home")}
                    >
                      <ArrowLeft size={17} />
                      Back home
                    </button>
                    <div className="focus-tools">
                      <span className="focus-mode">
                        <span />A MOMENT OF FOCUS
                      </span>
                      {current && !reminder && (
                        <>
                          <button
                            type="button"
                            className="secondary-button focus-edit"
                            aria-label={
                              current.item.isPlaceholder
                                ? "Edit placeholder"
                                : `Edit ${current.item.title}`
                            }
                            title="Edit current item"
                            onClick={() =>
                              setModal({ kind: "rename", item: current.item })
                            }
                          >
                            <Pencil size={16} />
                            Edit
                          </button>
                          {!current.item.isPlaceholder && (
                            <DuplicateButton
                              item={current.item}
                              onDuplicate={() => duplicate(current.item)}
                            />
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {showPoints && (
                    <PointsBoard
                      summary={points}
                      compact
                      onSetGoal={() => navigate("settings")}
                    />
                  )}
                  <ProjectFocus state={state} onChange={changeFocusMode} />
                  {reminder ? (
                    <ScheduledReminderCard
                      item={reminder.item}
                      offsetMinutes={reminder.offsetMinutes}
                      now={now}
                      onAcknowledge={() =>
                        mutate((s) => acknowledgeReminder(s))
                      }
                      onCalendar={() => navigate("calendar")}
                    />
                  ) : current ? (
                    <>
                      <div
                        className={`focus-work-area${current.project && focusProjectPanel ? " panel-open" : ""}`}
                      >
                        <div className="focus-center">
                          <div className="focus-symbol">
                            {design.id === "orbit" ? (
                              <Moon size={27} />
                            ) : design.id === "ember" ? (
                              <Sun size={27} />
                            ) : design.id === "pop" ? (
                              <Zap size={27} />
                            ) : (
                              <Leaf size={27} />
                            )}
                          </div>
                          <p className="eyebrow">
                            {current.item.isPlaceholder
                              ? "BLANK PLACEHOLDER"
                              : "JUST THIS ONE THING"}
                          </p>
                          <div className="focus-frame" key={current.item.id}>
                            <span className="frame-corner corner-tl" />
                            <span className="frame-corner corner-tr" />
                            <h1>
                              {current.item.isPlaceholder
                                ? "What’s next for this project?"
                                : current.item.title}
                            </h1>
                            <span className="frame-corner corner-bl" />
                            <span className="frame-corner corner-br" />
                          </div>
                          {(current.item.points || current.item.recurring) && (
                            <div className="focus-chips">
                              {current.item.recurring && (
                                <span className="focus-chip recurring-chip">
                                  <Repeat size={13} />
                                  Recurring
                                  {currentOccurrences > 0 &&
                                    ` · done ${currentOccurrences} ${currentOccurrences === 1 ? "time" : "times"}`}
                                </span>
                              )}
                              {current.item.points && (
                                <span className="focus-chip points-chip">
                                  <Star size={18} />
                                  {describePoints(current.item.points)}
                                </span>
                              )}
                            </div>
                          )}
                          {current.project && (
                            <div className="focus-project">
                              <button
                                type="button"
                                className="focus-project-link"
                                onClick={() =>
                                  navigate("project", current.project!.id)
                                }
                              >
                                <Folder size={17} />
                                <span className="focus-project-name">
                                  {current.project.name}
                                </span>
                                <span className="focus-project-view">
                                  View project
                                  <ArrowRight size={15} />
                                </span>
                              </button>
                              <div className="focus-project-tools">
                                <button
                                  type="button"
                                  className="focus-project-toggle"
                                  aria-expanded={focusProjectPanel === "notes"}
                                  aria-controls="focus-project-notes"
                                  onClick={() =>
                                    setFocusProjectPanel((panel) =>
                                      panel === "notes" ? null : "notes",
                                    )
                                  }
                                >
                                  <NotebookPen size={15} />
                                  Notes
                                </button>
                                <button
                                  type="button"
                                  className="focus-project-toggle"
                                  aria-expanded={
                                    focusProjectPanel === "completed"
                                  }
                                  aria-controls="focus-project-completed"
                                  onClick={() =>
                                    setFocusProjectPanel((panel) =>
                                      panel === "completed"
                                        ? null
                                        : "completed",
                                    )
                                  }
                                >
                                  <CheckCheck size={15} />
                                  Completed items
                                  <span className="focus-project-count">
                                    {currentProjectCompletedItems.length}
                                  </span>
                                </button>
                              </div>
                            </div>
                          )}
                          <p className="focus-reassurance">
                            {current.item.isPlaceholder
                              ? "Add a task, or close out the project when you’re done."
                              : "Everything else can wait."}
                          </p>
                        </div>
                        {current.project && (
                          <aside
                            id="focus-project-notes"
                            className="focus-notes-side"
                            aria-label={`Notes for ${current.project.name}`}
                            hidden={focusProjectPanel !== "notes"}
                          >
                            <ProjectNotesForm
                              key={`${current.project.id}:${current.project.notes ?? ""}`}
                              project={current.project}
                              inputId="focusProjectNotes"
                              onClose={() => setFocusProjectPanel(null)}
                              onSave={(notes) =>
                                mutate(
                                  (workspaceState) =>
                                    updateProject(
                                      workspaceState,
                                      current.project!.id,
                                      { notes },
                                    ),
                                  "Project notes saved.",
                                )
                              }
                            />
                          </aside>
                        )}
                        {current.project && (
                          <aside
                            id="focus-project-completed"
                            className="focus-completed-side"
                            aria-label={`Completed items for ${current.project.name}`}
                            hidden={focusProjectPanel !== "completed"}
                          >
                            <ProjectCompletedItemsPanel
                              project={current.project}
                              items={currentProjectCompletedItems}
                              onClose={() => setFocusProjectPanel(null)}
                            />
                          </aside>
                        )}
                      </div>
                      <div className="focus-bottom">
                        {current.item.isPlaceholder && current.project ? (
                          <div className="focus-actions placeholder-actions">
                            <button
                              className="bite-button"
                              onClick={() =>
                                setModal({
                                  kind: "item",
                                  projectId: current.project!.id,
                                })
                              }
                            >
                              <Plus size={21} />
                              <span>
                                Add a task
                                <small>Give this space its next step</small>
                              </span>
                            </button>
                            <button
                              className="complete-button"
                              onClick={() =>
                                setModal({
                                  kind: "completeProject",
                                  project: current.project!,
                                })
                              }
                            >
                              <CircleCheck size={23} />
                              <span>
                                Complete project
                                <small>Everything here is done</small>
                              </span>
                            </button>
                          </div>
                        ) : (
                          <>
                            <FocusTimer
                              key={`${workspace.mode}:${workspace.userEmail ?? "local"}:${current.item.id}`}
                              title={current.item.title}
                              countdown={countdown}
                            />
                            <div
                              className={`focus-actions${current.item.recurring ? " recurring-actions" : ""}`}
                            >
                              <button
                                className="bite-button"
                                onClick={() => setModal({ kind: "bite" })}
                              >
                                <Scissors size={21} />
                                <span>
                                  Take a bite<small>Make it smaller</small>
                                </span>
                              </button>
                              {current.item.recurring ? (
                                <>
                                  <button
                                    className="complete-button"
                                    onClick={() => finishCurrentItem(true)}
                                  >
                                    <Repeat size={21} />
                                    <span>
                                      Complete item
                                      <small>It comes back next time</small>
                                    </span>
                                  </button>
                                  <button
                                    className="move-on-button"
                                    onClick={() => finishCurrentItem()}
                                  >
                                    <CheckCheck size={21} />
                                    <span>
                                      Complete recurring item &amp; move on
                                      <small>On to the next step</small>
                                    </span>
                                  </button>
                                </>
                              ) : (
                                <button
                                  className="complete-button"
                                  onClick={() => finishCurrentItem()}
                                >
                                  <Check size={23} />
                                  <span>
                                    Completed!
                                    <small>On to the next little thing</small>
                                  </span>
                                </button>
                              )}
                            </div>
                            <p>
                              Too much for right now? Take a bite and break it
                              into two.
                            </p>
                          </>
                        )}
                      </div>
                    </>
                  ) : (
                    <EmptyState
                      icon={<Sun size={40} />}
                      title="A little breathing room."
                      description="You’ve reached the end of your active items. Add a new one or activate a project when you’re ready."
                      action={
                        <button
                          className="primary-button"
                          onClick={() => setModal({ kind: "item" })}
                        >
                          <Plus size={18} />
                          Add an item
                        </button>
                      }
                    />
                  )}
                </div>
              )}

              {screen === "calendar" && (
                <Calendar
                  key={projectId ?? "today"}
                  linkedDate={projectId}
                  items={state.scheduledItems}
                  weeklyItems={state.weeklyItems ?? []}
                  onOpenRoutine={() => navigate("routine")}
                  accessToken={workspace.accessToken}
                  localPiano={localPiano}
                  now={now}
                  onAdd={(date) => setModal({ kind: "scheduled", date })}
                  onEdit={(item) => setModal({ kind: "scheduled", item })}
                  onDelete={(item) =>
                    setModal({ kind: "deleteScheduled", item })
                  }
                  onNotice={setToast}
                  onToggle={(item) => {
                    const changed = mutate(
                      (s) => toggleScheduledItem(s, item.id),
                      item.completedAt
                        ? "Scheduled item reopened."
                        : "Scheduled item completed.",
                    );
                    if (changed && !item.completedAt)
                      void playCompletionSound();
                  }}
                  deadlines={deadlineEntries(state)}
                  onAddDeadline={(date) => setModal({ kind: "deadline", date })}
                  onEditDeadline={(deadline) =>
                    setModal({ kind: "deadline", deadline })
                  }
                  onDeleteDeadline={(deadline) =>
                    setModal({ kind: "deleteDeadline", deadline })
                  }
                  onToggleDeadline={(deadline) => {
                    const changed = mutate(
                      (s) => toggleDeadline(s, deadline.id),
                      deadline.completedAt
                        ? "Deadline reopened."
                        : "Deadline completed.",
                    );
                    if (changed && !deadline.completedAt)
                      void playCompletionSound();
                  }}
                  onOpenProject={(id) => navigate("project", id)}
                />
              )}

              {screen === "projects-home" && (
                <>
                  <header className="page-heading">
                    <h1>Projects</h1>
                  </header>
                  <ProjectSearch
                    projects={state.projects}
                    onOpen={(id) => navigate("project", id)}
                  />
                  <div className="projects-menu">
                    <button
                      type="button"
                      className="projects-menu-button"
                      onClick={() => setModal({ kind: "project" })}
                    >
                      <span className="project-glyph">
                        <Plus size={22} />
                      </span>
                      <span>Add project</span>
                      <ChevronRight size={20} />
                    </button>
                    <button
                      type="button"
                      className="projects-menu-button"
                      onClick={() => {
                        setProjectTab("active");
                        navigate("projects");
                      }}
                    >
                      <span className="project-glyph">
                        <Layers size={22} />
                      </span>
                      <span>View projects</span>
                      <ChevronRight size={20} />
                    </button>
                    <button
                      type="button"
                      className="projects-menu-button"
                      onClick={() => {
                        setSearch("");
                        navigate("completed", "projects");
                      }}
                    >
                      <span className="project-glyph">
                        <CircleCheck size={22} />
                      </span>
                      <span>View completed projects</span>
                      <ChevronRight size={20} />
                    </button>
                  </div>
                </>
              )}

              {screen === "projects" && (
                <>
                  <button
                    type="button"
                    className="text-button projects-menu-back"
                    onClick={() => navigate("projects-home")}
                  >
                    <ArrowLeft size={17} />
                    Back to Projects
                  </button>
                  <PageHeading
                    eyebrow="ROOM FOR THE BIGGER PICTURE"
                    title="Your projects"
                    description="Big ideas, made of little steps."
                    action={
                      <button
                        className="primary-button compact"
                        onClick={() => setModal({ kind: "project" })}
                      >
                        <Plus size={18} />
                        Add project
                      </button>
                    }
                  />
                  <div className="list-toolbar">
                    <div
                      className="tabs"
                      role="tablist"
                      aria-label="Project status"
                    >
                      <button
                        role="tab"
                        aria-selected={projectTab === "active"}
                        onClick={() => setProjectTab("active")}
                      >
                        Active<span>{activeProjects.length}</span>
                      </button>
                      <button
                        role="tab"
                        aria-selected={projectTab === "inactive"}
                        onClick={() => setProjectTab("inactive")}
                      >
                        Upcoming
                        <span>
                          {
                            state.projects.filter(
                              (p) => p.status === "inactive",
                            ).length
                          }
                        </span>
                      </button>
                    </div>
                    <label className="sort-control">
                      Sort by
                      <select
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        <option value="name">Name</option>
                        <option value="created">Date created</option>
                        <option value="due">Due date</option>
                      </select>
                      <ChevronDown size={14} />
                    </label>
                  </div>
                  <div className="project-grid">
                    {state.projects
                      .filter((p) => p.status === projectTab)
                      .sort((a, b) =>
                        sort === "name"
                          ? a.name.localeCompare(b.name)
                          : sort === "due"
                            ? (a.dueDate || "9999").localeCompare(
                                b.dueDate || "9999",
                              )
                            : b.createdAt.localeCompare(a.createdAt),
                      )
                      .map((p, index) => {
                        const items = state.items.filter(
                          (i) => i.projectId === p.id && !i.isPlaceholder,
                        );
                        const done = items.filter((i) => i.completedAt).length;
                        return (
                          <article
                            className="project-card"
                            key={p.id}
                            aria-label={p.name}
                          >
                            <button
                              className="project-card-open"
                              aria-label={`Open project ${p.name}`}
                              onClick={() => navigate("project", p.id)}
                            >
                              <div className="project-card-top">
                                <span
                                  className={`project-glyph glyph-${index % 4}`}
                                >
                                  <Folder size={22} />
                                </span>
                              </div>
                              <h2>{p.name}</h2>
                              <p>
                                {items.length
                                  ? `${done} of ${items.length} little steps completed`
                                  : "A fresh space for your next idea"}
                              </p>
                              <div className="progress-track">
                                <span
                                  style={{
                                    width: `${items.length ? (done / items.length) * 100 : 0}%`,
                                  }}
                                />
                              </div>
                              <div className="project-meta">
                                <span>
                                  {p.dueDate
                                    ? `Due ${formatDate(p.dueDate + "T12:00:00")}`
                                    : "At your own pace"}
                                </span>
                                <span>{items.length - done} left</span>
                              </div>
                            </button>
                            <button
                              className="icon-button project-card-delete"
                              aria-label={`Delete project ${p.name}`}
                              title="Delete project"
                              onClick={() =>
                                setModal({ kind: "deleteProject", project: p })
                              }
                            >
                              <Trash2 size={18} />
                            </button>
                          </article>
                        );
                      })}
                  </div>
                  {!state.projects.some((p) => p.status === projectTab) && (
                    <EmptyState
                      icon={<Layers size={34} />}
                      title={
                        projectTab === "active"
                          ? "Make space for an idea."
                          : "Something for later."
                      }
                      description={
                        projectTab === "active"
                          ? "Create a project, then add a few small steps."
                          : "Pause a project to keep it here until you’re ready."
                      }
                      action={
                        <button
                          className="primary-button"
                          onClick={() => setModal({ kind: "project" })}
                        >
                          <Plus size={18} />
                          Add project
                        </button>
                      }
                    />
                  )}
                </>
              )}

              {screen === "project" &&
                (project ? (
                  <>
                    <div className="project-page-actions">
                      <button
                        type="button"
                        className="text-button project-focus-back"
                        onClick={() => navigate("focus")}
                      >
                        <ArrowLeft size={17} />
                        Back to Do now
                      </button>
                      <button
                        className="text-button page-back"
                        onClick={() => {
                          navigate(
                            project.status === "completed"
                              ? "completed"
                              : "projects",
                            project.status === "completed"
                              ? "projects"
                              : undefined,
                          );
                        }}
                      >
                        <ArrowLeft size={17} />
                        {project.status === "completed"
                          ? "Completed projects"
                          : "Your projects"}
                      </button>
                      <button
                        className="danger-text project-delete-action"
                        onClick={() =>
                          setModal({ kind: "deleteProject", project })
                        }
                      >
                        <Trash2 size={16} />
                        Delete project
                      </button>
                    </div>
                    <div className="project-detail-heading">
                      <span className="project-glyph">
                        <Folder size={25} />
                      </span>
                      <span className="status-label">
                        {project.status === "inactive"
                          ? "UPCOMING PROJECT"
                          : `${project.status.toUpperCase()} PROJECT`}
                      </span>
                    </div>
                    <form
                      className="project-title-form"
                      key={project.id + project.name}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const name = new FormData(e.currentTarget).get(
                          "projectName",
                        ) as string;
                        mutate(
                          (s) => updateProject(s, project.id, { name }),
                          "Project name saved.",
                        );
                      }}
                    >
                      <label className="sr-only" htmlFor="projectName">
                        Project name
                      </label>
                      <input
                        id="projectName"
                        name="projectName"
                        defaultValue={project.name}
                        maxLength={200}
                        required
                      />
                      <button
                        className="icon-button"
                        title="Save project name"
                        aria-label="Save project name"
                      >
                        <Check size={20} />
                      </button>
                    </form>
                    <div className="project-attributes">
                      <span>Created {formatDate(project.createdAt)}</span>
                      <label>
                        Due date
                        <input
                          aria-label="Project due date"
                          type="date"
                          value={project.dueDate || ""}
                          onChange={(e) =>
                            mutate((s) =>
                              updateProject(s, project.id, {
                                dueDate: e.target.value || null,
                              }),
                            )
                          }
                        />
                      </label>
                      <button
                        className="text-button"
                        onClick={() =>
                          mutate(
                            (s) =>
                              updateProject(s, project.id, {
                                status:
                                  project.status === "active"
                                    ? "inactive"
                                    : "active",
                              }),
                            project.status === "active"
                              ? "Project moved to upcoming."
                              : project.status === "completed"
                                ? "Project reopened."
                                : "Project activated.",
                          )
                        }
                      >
                        {project.status === "active"
                          ? "Move to upcoming"
                          : project.status === "completed"
                            ? "Reopen project"
                            : "Activate project"}
                        <ArrowRight size={14} />
                      </button>
                      {project.status !== "completed" && (
                        <button
                          type="button"
                          className="secondary-button project-complete-action"
                          onClick={() =>
                            setModal({ kind: "completeProject", project })
                          }
                        >
                          <CircleCheck size={17} />
                          Mark project complete
                        </button>
                      )}
                    </div>
                    <div className="project-detail-columns">
                      <div className="project-steps-column">
                        <ProjectFocus
                          state={state}
                          projectId={project.id}
                          onChange={changeFocusMode}
                        />
                        <div className="section-heading">
                          <h2>One step, then another.</h2>
                          <span>
                            {
                              remainingProjectItems.filter(
                                (item) => !item.isPlaceholder,
                              ).length
                            }{" "}
                            remaining
                          </span>
                        </div>
                        {remainingProjectItems.some(
                          (item) => !item.isPlaceholder,
                        ) ? (
                          <p className="small muted reorder-help">
                            Hold a handle to reorder. Select a step to add one
                            after it.
                          </p>
                        ) : (
                          <p className="small muted project-empty-note">
                            {project.status === "completed"
                              ? "This project is complete. Adding a step will reopen it."
                              : "No unfinished steps. Add more whenever you’re ready, or mark this project complete."}
                          </p>
                        )}
                        <div className="project-items">
                          {remainingProjectItems.map((item, index, items) =>
                            item.isPlaceholder ? (
                              <div
                                className="project-item project-placeholder"
                                key={item.id}
                                data-item-id={item.id}
                              >
                                <span className="placeholder-symbol">
                                  <Plus size={21} />
                                </span>
                                <button
                                  className="item-title"
                                  onClick={() =>
                                    setModal({ kind: "rename", item })
                                  }
                                >
                                  <strong>Blank placeholder</strong>
                                  <small>
                                    Add a task here, or mark this project
                                    complete.
                                  </small>
                                </button>
                                <button
                                  className="icon-button"
                                  aria-label="Edit placeholder"
                                  title="Edit placeholder"
                                  onClick={() =>
                                    setModal({ kind: "rename", item })
                                  }
                                >
                                  <Pencil size={18} />
                                </button>
                              </div>
                            ) : (
                              <ProjectItem
                                key={item.id}
                                item={item}
                                index={index}
                                count={items.length}
                                selected={selectedItem === item.id}
                                onSelect={() =>
                                  setSelectedItem(
                                    selectedItem === item.id ? null : item.id,
                                  )
                                }
                                onRename={() =>
                                  setModal({ kind: "rename", item })
                                }
                                onPoints={() =>
                                  setModal({ kind: "points", item })
                                }
                                onDelete={() =>
                                  setModal({ kind: "delete", item })
                                }
                                onDuplicate={() => duplicate(item)}
                                onReorder={(direction) =>
                                  mutate((s) =>
                                    reorderItem(s, item.id, direction),
                                  )
                                }
                                onMove={(target) =>
                                  mutate((s) => moveItem(s, item.id, target))
                                }
                              />
                            ),
                          )}
                        </div>
                        <button
                          className="add-project-item"
                          onClick={() =>
                            setModal({
                              kind: "item",
                              projectId: project.id,
                              afterId: selectedItem || undefined,
                            })
                          }
                        >
                          <Plus size={19} />
                          {selectedItem
                            ? "Add an item after selected step"
                            : "Add a little step"}
                        </button>
                        {state.items.some(
                          (i) => i.projectId === project.id && i.completedAt,
                        ) && (
                          <details className="finished-details">
                            <summary>
                              {
                                state.items.filter(
                                  (i) =>
                                    i.projectId === project.id && i.completedAt,
                                ).length
                              }{" "}
                              completed steps
                              <ChevronDown size={16} />
                            </summary>
                            {state.items
                              .filter(
                                (i) =>
                                  i.projectId === project.id && i.completedAt,
                              )
                              .map((item) => (
                                <div className="finished-step" key={item.id}>
                                  <CircleCheck size={17} />
                                  <span>{item.title}</span>
                                  <small>
                                    {formatDate(item.completedAt!)}
                                    {item.timeSpentSeconds !== undefined && (
                                      <span className="finished-task-time">
                                        {formatElapsedTime(
                                          item.timeSpentSeconds,
                                        )}{" "}
                                        spent
                                      </span>
                                    )}
                                  </small>
                                  <DuplicateButton
                                    item={item}
                                    onDuplicate={() => duplicate(item)}
                                  />
                                </div>
                              ))}
                          </details>
                        )}
                        {formError && (
                          <p className="form-error" role="alert">
                            {formError}
                          </p>
                        )}
                      </div>
                      {/* Beside the steps on wide screens; above them when narrow. */}
                      <div className="project-notes-column">
                        <ProjectNotesForm
                          key={`${project.id}:${project.notes ?? ""}`}
                          project={project}
                          inputId="projectNotes"
                          onSave={(notes) =>
                            mutate(
                              (current) =>
                                updateProject(current, project.id, { notes }),
                              "Project notes saved.",
                            )
                          }
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <EmptyState
                    icon={<Folder size={36} />}
                    title="This project isn’t here."
                    description="It may have been removed from your workspace."
                    action={
                      <button
                        className="primary-button"
                        onClick={() => navigate("projects")}
                      >
                        Back to projects
                      </button>
                    }
                  />
                ))}

              {screen === "completed" && (
                <>
                  <PageHeading
                    eyebrow="LOOK HOW FAR YOU’VE COME"
                    title="Little wins"
                    description="A record of the things you made happen."
                  />
                  <div className="wins-banner">
                    <span className="wins-icon">
                      <CheckCheck size={30} />
                    </span>
                    <div>
                      <strong>
                        {completedToday
                          ? `${completedToday} little ${completedToday === 1 ? "win" : "wins"} today.`
                          : "Progress, at your own pace."}
                      </strong>
                      <p>
                        {completedItems.length}{" "}
                        {completedItems.length === 1 ? "item" : "items"}{" "}
                        completed, one step at a time.
                      </p>
                    </div>
                    <span className="wins-decoration">✧</span>
                  </div>
                  <div className="list-toolbar">
                    <div
                      className="tabs"
                      role="tablist"
                      aria-label="Completed list"
                    >
                      <button
                        role="tab"
                        aria-selected={completedTab === "items"}
                        onClick={() => navigate("completed")}
                      >
                        Items<span>{completedItems.length}</span>
                      </button>
                      <button
                        role="tab"
                        aria-selected={completedTab === "projects"}
                        onClick={() => navigate("completed", "projects")}
                      >
                        Projects
                        <span>
                          {
                            state.projects.filter(
                              (p) => p.status === "completed",
                            ).length
                          }
                        </span>
                      </button>
                    </div>
                    <label className="search-box">
                      <Search size={17} />
                      <input
                        aria-label="Search completed entries"
                        placeholder="Find a little win"
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value);
                          setCompletedPage(1);
                        }}
                      />
                    </label>
                  </div>
                  <div className="completed-list">
                    {completedTab === "items"
                      ? visibleCompletedItems.map((item) => (
                          <div className="completed-row" key={item.id}>
                            <span className="completed-check">
                              <Check size={17} />
                            </span>
                            <div>
                              <strong>{item.title}</strong>
                              <p>
                                {state.projects.find(
                                  (p) => p.id === item.projectId,
                                )?.name ||
                                  (item.deletedProjectName
                                    ? `${item.deletedProjectName} (deleted project)`
                                    : "Errand")}
                                {item.recurrenceOf && " · Recurring"}
                              </p>
                              <time dateTime={item.completedAt!}>
                                {formatDate(item.completedAt!, true)}
                              </time>
                              {item.timeSpentSeconds !== undefined && (
                                <span className="completed-task-time">
                                  <Timer size={13} />
                                  Time spent:{" "}
                                  {formatElapsedTime(item.timeSpentSeconds)}
                                </span>
                              )}
                              {item.pointsEarned !== undefined && (
                                <span className="completed-task-time">
                                  <Star size={13} />+
                                  {formatPoints(item.pointsEarned)}{" "}
                                  {item.pointsEarned === 1 ? "point" : "points"}
                                </span>
                              )}
                            </div>
                            <span className="completed-actions">
                              <button
                                type="button"
                                className="secondary-button put-back-item"
                                aria-label={`Put back ${item.title}`}
                                title="Restore to the front of Do now"
                                onClick={() =>
                                  mutate(
                                    (s) => putBackItem(s, item.id),
                                    "Item put back at the front of Do now.",
                                  )
                                }
                              >
                                <RotateCcw size={16} />
                                Put back
                              </button>
                              <DuplicateButton
                                item={item}
                                onDuplicate={() => duplicate(item)}
                              />
                              <button
                                type="button"
                                className="icon-button subtle-delete"
                                aria-label={`Delete ${item.title}`}
                                title="Remove from completed history"
                                onClick={() =>
                                  setModal({ kind: "delete", item })
                                }
                              >
                                <Trash2 size={18} />
                              </button>
                            </span>
                          </div>
                        ))
                      : state.projects
                          .filter(
                            (p) =>
                              p.status === "completed" &&
                              p.name
                                .toLowerCase()
                                .includes(search.toLowerCase()),
                          )
                          .map((p) => (
                            <button
                              className="completed-row completed-project"
                              key={p.id}
                              onClick={() => navigate("project", p.id)}
                            >
                              <span className="completed-check">
                                <Folder size={17} />
                              </span>
                              <div>
                                <strong>{p.name}</strong>
                                <p>
                                  {p.completedAt
                                    ? formatDate(p.completedAt, true)
                                    : "Completed"}
                                </p>
                              </div>
                              <ArrowUpRight size={18} />
                            </button>
                          ))}
                  </div>
                  {completedTab === "items" && completedPageCount > 1 && (
                    <nav
                      className="completed-pagination"
                      aria-label="Completed items pagination"
                    >
                      <p className="completed-page-range">
                        {completedPageStart + 1}–
                        {completedPageStart + visibleCompletedItems.length} of{" "}
                        {matchingCompletedItems.length} items
                      </p>
                      <div className="completed-page-controls">
                        <button
                          type="button"
                          className="secondary-button"
                          aria-label="Previous page"
                          disabled={currentCompletedPage === 1}
                          onClick={() =>
                            changeCompletedPage(currentCompletedPage - 1)
                          }
                        >
                          <ArrowLeft size={16} /> Previous
                        </button>
                        <span aria-live="polite" aria-atomic="true">
                          Page {currentCompletedPage} of {completedPageCount}
                        </span>
                        <button
                          type="button"
                          className="secondary-button"
                          aria-label="Next page"
                          disabled={currentCompletedPage === completedPageCount}
                          onClick={() =>
                            changeCompletedPage(currentCompletedPage + 1)
                          }
                        >
                          Next <ArrowRight size={16} />
                        </button>
                      </div>
                    </nav>
                  )}
                  {formError && (
                    <p className="form-error" role="alert">
                      {formError}
                    </p>
                  )}
                  {(completedTab === "items"
                    ? matchingCompletedItems.length === 0
                    : !state.projects.some(
                        (p) =>
                          p.status === "completed" &&
                          p.name.toLowerCase().includes(search.toLowerCase()),
                      )) && (
                    <EmptyState
                      icon={<CircleCheck size={36} />}
                      title={
                        search
                          ? "No matching wins."
                          : "Your little wins will live here."
                      }
                      description={
                        search
                          ? "Try a different word."
                          : "Complete your first item when you’re ready. Every step counts."
                      }
                    />
                  )}
                </>
              )}

              {screen === "analytics" && (
                <>
                  <PageHeading
                    eyebrow="A LITTLE PROGRESS, EVERY DAY"
                    title="Analytics"
                    description="What you finished and what you added, day by day."
                  />
                  <Analytics items={state.items} />
                </>
              )}

              {screen === "log" && (
                <ActivityLog
                  state={state}
                  onOpenRoutine={() => navigate("routine")}
                  onSave={(draft, id) =>
                    update((current) => saveLogEntry(current, draft, id))
                  }
                  onDelete={(id) =>
                    update((current) => removeLogEntry(current, id))
                  }
                />
              )}

              {screen === "routine" && (
                <Routine
                  routines={state.routines ?? []}
                  weeklyItems={state.weeklyItems ?? []}
                  progress={routineProgress(state, now)}
                  now={now}
                  onLog={(routineId) => {
                    const entryId = crypto.randomUUID();
                    update((current) =>
                      logRoutine(current, routineId, entryId),
                    );
                    return entryId;
                  }}
                  onUndo={(entryId) =>
                    update((current) => removeLogEntry(current, entryId))
                  }
                  onSaveRoutine={(draft, id) =>
                    update((current) => saveRoutine(current, draft, id))
                  }
                  onDeleteRoutine={(id) =>
                    update((current) => removeRoutine(current, id))
                  }
                  onAddStarter={() =>
                    mutate(addStarterRoutine, "Your usual routine is ready.")
                  }
                  onSaveWeekly={(draft, id) =>
                    update((current) => saveWeeklyItem(current, draft, id))
                  }
                  onDeleteWeekly={(id) =>
                    update((current) => removeWeeklyItem(current, id))
                  }
                  onOpenCalendar={() => navigate("calendar")}
                />
              )}

              {screen === "diary" && (
                <Diary
                  entries={diaryEntries}
                  view={projectId === "list" ? "list" : "calendar"}
                  sort={state.settings.diarySort ?? "newest"}
                  {...diaryActions}
                />
              )}

              {screen === "queue" && (
                <>
                  <PageHeading
                    eyebrow="THE BIGGER PICTURE"
                    title="Master list"
                    description="View with care. You only need to do one thing at a time."
                    action={
                      <button
                        className="primary-button compact"
                        onClick={() => navigate("focus")}
                      >
                        Back to one item
                        <ArrowRight size={17} />
                      </button>
                    }
                  />
                  <p className="queue-note">
                    <Leaf size={17} />
                    {focusMode
                      ? "Focus mode selects your next item from this list without rearranging it."
                      : "This is your current queue. Project steps keep their reserved places as you edit them."}
                  </p>
                  <div className="queue-list">
                    {queue.map((entry, index) => (
                      <div className="queue-row" key={entry.slot.id}>
                        <span className="queue-index">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <div>
                          <strong>
                            {entry.item.isPlaceholder
                              ? "Blank placeholder"
                              : entry.item.title}
                          </strong>
                          <small>
                            {entry.project?.name || "Errand"}
                            {entry.item.recurring && " · Recurring"}
                          </small>
                        </div>
                        {entry.item.id === current?.item.id && (
                          <span className="now-badge">DO NOW</span>
                        )}
                        <button
                          className="icon-button"
                          aria-label={
                            entry.item.isPlaceholder
                              ? `Edit placeholder for ${entry.project?.name}`
                              : `Edit ${entry.item.title}`
                          }
                          onClick={() =>
                            setModal({ kind: "rename", item: entry.item })
                          }
                        >
                          <ChevronRight size={19} />
                        </button>
                        {!entry.item.isPlaceholder && (
                          <>
                            <button
                              className="icon-button subtle-delete"
                              aria-label={`Delete ${entry.item.title}`}
                              onClick={() =>
                                setModal({ kind: "delete", item: entry.item })
                              }
                            >
                              <Trash2 size={16} />
                            </button>
                            <DuplicateButton
                              item={entry.item}
                              onDuplicate={() => duplicate(entry.item)}
                            />
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  {!queue.length && (
                    <EmptyState
                      icon={<List size={36} />}
                      title="A clear page."
                      description="Add an errand or an active project to get started."
                    />
                  )}
                </>
              )}

              {screen === "settings" && (
                <>
                  <PageHeading
                    eyebrow="MAKE YOURSELF AT HOME"
                    title="Your space, your way"
                    description="A few simple things to make Elephant yours."
                    action={
                      <button
                        className="primary-button compact"
                        onClick={downloadBackup}
                        disabled={workspace.recoveryNeeded}
                      >
                        <Download size={18} />
                        Download backup
                      </button>
                    }
                  />
                  <div className="settings-sections">
                    <section className="settings-section">
                      <h2>A little about you</h2>
                      <form
                        className="profile-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const name = String(
                            new FormData(e.currentTarget).get("name"),
                          ).trim();
                          if (name)
                            mutate(
                              (s) => ({
                                ...s,
                                profile: { ...s.profile, name },
                              }),
                              "Nice to see you, " + name + ".",
                            );
                        }}
                      >
                        <Avatar profile={state.profile} />
                        <label>
                          Your name
                          <input
                            name="name"
                            defaultValue={state.profile.name}
                            key={state.profile.name}
                            maxLength={60}
                            required
                          />
                        </label>
                        <button className="secondary-button" type="submit">
                          Save
                        </button>
                      </form>
                      <div className="avatar-upload">
                        <button
                          className="text-button"
                          onClick={() => avatarRef.current?.click()}
                        >
                          <Upload size={15} />
                          {state.profile.avatarUrl
                            ? "Change profile photo"
                            : "Add a profile photo"}
                        </button>
                        {state.profile.avatarUrl && (
                          <button
                            className="text-button"
                            onClick={() =>
                              mutate(
                                (s) => ({
                                  ...s,
                                  profile: { name: s.profile.name },
                                }),
                                "Profile photo removed.",
                              )
                            }
                          >
                            Remove photo
                          </button>
                        )}
                        <input
                          className="sr-only"
                          ref={avatarRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          aria-label="Upload a profile photo"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (!file) return;
                            try {
                              if (
                                ![
                                  "image/png",
                                  "image/jpeg",
                                  "image/webp",
                                ].includes(file.type) ||
                                file.size > 10 * 1024 * 1024
                              )
                                throw new Error(
                                  "Choose a JPG, PNG, or WebP photo smaller than 10 MB.",
                                );
                              const bitmap = await createImageBitmap(file);
                              const canvas = document.createElement("canvas");
                              canvas.width = 192;
                              canvas.height = 192;
                              const context = canvas.getContext("2d");
                              if (!context)
                                throw new Error(
                                  "This browser couldn't prepare your photo.",
                                );
                              const side = Math.min(
                                bitmap.width,
                                bitmap.height,
                              );
                              context.drawImage(
                                bitmap,
                                (bitmap.width - side) / 2,
                                (bitmap.height - side) / 2,
                                side,
                                side,
                                0,
                                0,
                                192,
                                192,
                              );
                              bitmap.close();
                              const avatarUrl = canvas.toDataURL(
                                "image/jpeg",
                                0.86,
                              );
                              update((s) => ({
                                ...s,
                                profile: { ...s.profile, avatarUrl },
                              }));
                              setToast("A familiar face. Photo saved.");
                            } catch (error) {
                              setToast((error as Error).message);
                            }
                          }}
                        />
                      </div>
                    </section>
                    <section className="settings-section">
                      <h2>A calmer view</h2>
                      <div className="setting-row">
                        <div>
                          <strong>Show the master list</strong>
                          <p>Add a link to the full queue on your home page.</p>
                        </div>
                        <button
                          className="toggle"
                          role="switch"
                          aria-checked={state.settings.showMasterList}
                          aria-label="Show the master list"
                          onClick={() =>
                            mutate((s) => ({
                              ...s,
                              settings: {
                                ...s.settings,
                                showMasterList: !s.settings.showMasterList,
                              },
                            }))
                          }
                        >
                          <span />
                        </button>
                      </div>
                    </section>
                    <PointsSettings
                      summary={points}
                      weekStartsOn={weekStartsOn(state)}
                      onSaveGoal={(target) => {
                        update(setWeeklyTarget(state, target));
                        setToast("Weekly points goal saved.");
                      }}
                      onWeekStart={(weekday) =>
                        update(setWeekStart(state, weekday))
                      }
                    />
                    <section className="settings-section">
                      <h2>A little reward</h2>
                      <div className="setting-row completion-sound-setting">
                        <div>
                          <strong>Completion sound</strong>
                          <p>
                            Two warm marimba notes, with a soft, natural finish.
                          </p>
                        </div>
                        <button
                          className="secondary-button"
                          onClick={() => {
                            void playCompletionSound().then((played) => {
                              if (!played)
                                setToast(
                                  "Sound couldn’t play. Check your browser audio settings and try again.",
                                );
                            });
                          }}
                        >
                          <Volume2 size={17} />
                          Preview sound
                        </button>
                      </div>
                    </section>
                    <section className="settings-section">
                      <h2>
                        <Cloud size={19} />
                        Your workspace
                      </h2>
                      <p className="muted small">{workspace.syncStatus}</p>
                      {workspace.error && (
                        <p className="form-error" role="alert">
                          {workspace.error}
                        </p>
                      )}
                      {!localPiano.key && (
                        <p className="small local-explanation">
                          Already using Elephant on another device?{" "}
                          <a className="text-button" href="#/connect">
                            Connect existing workspace
                          </a>{" "}
                          to open the same tasks, calendar, and logs here.
                        </p>
                      )}
                      {localPiano.key ? (
                        <>
                          <p className="small local-explanation">
                            Your existing workspace saves automatically to
                            Supabase. This browser keeps a local copy. No
                            Elephant sign-in is needed.
                          </p>
                          <ConnectAnotherDevice
                            connectionKey={localPiano.key}
                          />
                          <button
                            className="text-button"
                            onClick={workspace.retrySync}
                          >
                            <RotateCcw size={15} /> Retry sync
                          </button>
                        </>
                      ) : workspace.userEmail ? (
                        <>
                          <div className="setting-row">
                            <div>
                              <strong>{workspace.userEmail}</strong>
                              <p>Your items travel with you.</p>
                            </div>
                            <button
                              className="secondary-button"
                              onClick={() => {
                                void workspace
                                  .signOut()
                                  .catch((e) => setEmailStatus(e.message));
                              }}
                            >
                              <LogOut size={16} />
                              Sign out
                            </button>
                          </div>
                          <button
                            className="text-button"
                            onClick={workspace.retrySync}
                          >
                            <RotateCcw size={15} />
                            Retry sync
                          </button>
                        </>
                      ) : workspace.configured ? (
                        <form
                          className="signin-form"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            setSending(true);
                            setEmailStatus("");
                            try {
                              await workspace.signIn(
                                String(
                                  new FormData(e.currentTarget).get("email"),
                                ),
                              );
                              setEmailStatus(
                                "Check your email for a sign-in link. Your account opens a separate personal workspace.",
                              );
                            } catch (e) {
                              setEmailStatus((e as Error).message);
                            } finally {
                              setSending(false);
                            }
                          }}
                        >
                          <label>
                            Email address
                            <input
                              type="email"
                              name="email"
                              placeholder="you@example.com"
                              autoComplete="email"
                              required
                            />
                          </label>
                          <button className="primary-button" disabled={sending}>
                            {sending ? (
                              <LoaderCircle className="spin" size={18} />
                            ) : (
                              <ArrowUpRight size={18} />
                            )}
                            Send sign-in link
                          </button>
                          <p className="small muted">
                            Use a personal account to keep your items across
                            devices. Your local workspace stays separate.
                          </p>
                        </form>
                      ) : (
                        <p className="small local-explanation">
                          Your changes are saved in this browser. Account sync
                          will be available when this app’s Supabase connection
                          is configured. Export a backup to keep a copy.
                        </p>
                      )}
                      {emailStatus && (
                        <p className="inline-message" role="status">
                          {emailStatus}
                        </p>
                      )}
                    </section>
                    <section className="settings-section">
                      <h2>Backups & exports</h2>
                      <p className="muted small">
                        Keep a JSON copy somewhere safe. Restore it here if you
                        ever need to recover your workspace.
                      </p>
                      {workspace.recoveryNeeded && (
                        <p className="inline-message" role="status">
                          Your saved workspace couldn’t be read, so backup
                          downloads are paused. Restore a previously downloaded
                          JSON backup below.
                        </p>
                      )}
                      <button
                        className="data-action"
                        onClick={downloadBackup}
                        disabled={workspace.recoveryNeeded}
                      >
                        <Download size={20} />
                        <span>
                          <strong>Download JSON backup</strong>
                          <small>
                            All projects, items, queue order, history, profile,
                            and settings
                          </small>
                        </span>
                        <ArrowUpRight size={18} />
                      </button>
                      <button
                        className="data-action"
                        onClick={() => importRef.current?.click()}
                      >
                        <Upload size={20} />
                        <span>
                          <strong>Restore JSON backup</strong>
                          <small>
                            Restore your space from an Elephant JSON file
                          </small>
                        </span>
                        <ArrowUpRight size={18} />
                      </button>
                      <input
                        className="sr-only"
                        ref={importRef}
                        type="file"
                        accept="application/json,.json"
                        aria-label="Import an Elephant backup"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          try {
                            if (file.size > 10 * 1024 * 1024)
                              throw new Error(
                                "Choose a backup smaller than 10 MB.",
                              );
                            setModal({
                              kind: "import",
                              data: validateImport(
                                JSON.parse(await file.text()),
                              ),
                            });
                          } catch (e) {
                            setToast(
                              "Could not import: " + (e as Error).message,
                            );
                          }
                        }}
                      />
                      <div className="csv-export">
                        <label>
                          Export a list
                          <select
                            value={csvList}
                            onChange={(e) =>
                              setCsvList(e.target.value as typeof csvList)
                            }
                          >
                            <option value="completed">Completed items</option>
                            <option value="completedProjects">
                              Completed projects
                            </option>
                            <option value="queue">Master list</option>
                            <option value="active">Active projects</option>
                            <option value="inactive">Upcoming projects</option>
                            <option value="items">
                              All project items & errands
                            </option>
                          </select>
                        </label>
                        <button
                          className="secondary-button"
                          onClick={() =>
                            downloadFile(
                              exportCsv(state, csvList),
                              `elephant-${csvList}.csv`,
                              "text/csv;charset=utf-8;",
                            )
                          }
                        >
                          <ArrowDownToLine size={17} />
                          Export CSV
                        </button>
                      </div>
                    </section>
                    <section className="settings-section reset-section">
                      <div>
                        <h2>A fresh start</h2>
                        <p>
                          Clear all items, projects, completion history, and
                          logged activities.
                        </p>
                      </div>
                      <button
                        className="danger-text"
                        onClick={() => setModal({ kind: "reset" })}
                      >
                        <RotateCcw size={16} />
                        Reset workspace
                      </button>
                    </section>
                  </div>
                </>
              )}
            </main>
          )}
        </div>
      </div>
      {nav(true)}
      {completionCelebration && (
        <CompletionCelebration key={completionCelebration} />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          <span>{toast}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={17} />
          </button>
        </div>
      )}
      {modal?.kind === "scheduled" && (
        <ScheduledItemSheet
          item={modal.item}
          date={modal.date}
          onClose={closeModal}
          onSave={(title, scheduledAt) => {
            update((s) =>
              saveScheduledItem(s, title, scheduledAt, modal.item?.id),
            );
            setModal(null);
            setToast(
              modal.item
                ? "Scheduled item updated."
                : "Added to your calendar.",
            );
          }}
        />
      )}
      {modal?.kind === "deadline" && (
        <DeadlineSheet
          deadline={modal.deadline}
          date={modal.date}
          onClose={closeModal}
          onSave={(draft) => {
            update(saveDeadline(state, draft, modal.deadline?.id));
            setModal(null);
            setToast(modal.deadline ? "Deadline updated." : "Deadline added.");
          }}
        />
      )}
      {modal?.kind === "deleteDeadline" && (
        <Sheet
          title="Remove this deadline?"
          description="This removes the deadline from your calendar. This can’t be undone."
          onClose={closeModal}
        >
          <p className="confirm-item">{modal.deadline.title}</p>
          <div className="sheet-actions">
            <button className="secondary-button" onClick={closeModal}>
              Keep deadline
            </button>
            <button
              className="danger-button"
              onClick={() =>
                submit(
                  (s) => removeDeadline(s, modal.deadline.id),
                  "Deadline removed.",
                )
              }
            >
              Remove deadline
            </button>
          </div>
        </Sheet>
      )}
      {modal?.kind === "deleteScheduled" && (
        <Sheet
          title="Remove scheduled item?"
          description="This removes the item and its reminders from your calendar."
          onClose={closeModal}
        >
          <p className="confirm-item">{modal.item.title}</p>
          <div className="sheet-actions">
            <button className="secondary-button" onClick={closeModal}>
              Keep item
            </button>
            <button
              className="danger-button"
              onClick={() =>
                submit(
                  (s) => deleteScheduledItem(s, modal.item.id),
                  "Scheduled item removed.",
                )
              }
            >
              Remove scheduled item
            </button>
          </div>
        </Sheet>
      )}
      {modal && !isScheduling && (
        <Sheet
          title={
            modal.kind === "completeItem"
              ? "Complete this task?"
              : modal.kind === "item"
                ? "One little thing."
                : modal.kind === "completedItem"
                  ? "Log a little win."
                  : modal.kind === "project"
                    ? "Make room for an idea."
                    : modal.kind === "bite"
                      ? "A smaller bite."
                      : modal.kind === "rename"
                        ? modal.item.isPlaceholder
                          ? "Add your next task"
                          : "Edit your item"
                        : modal.kind === "points"
                          ? "Points for this step"
                          : modal.kind === "delete"
                            ? modal.item.completedAt
                              ? "Remove completed item?"
                              : "Remove this item?"
                            : modal.kind === "deleteProject"
                              ? "Delete this project?"
                              : modal.kind === "completeProject"
                                ? "Complete this project?"
                                : modal.kind === "import"
                                  ? "Restore this workspace?"
                                  : "Ready for a fresh start?"
          }
          description={
            modal.kind === "completeItem"
              ? modal.timing
                ? "Save the time you spent, or finish without recording it."
                : "Enter how much you did to earn its points."
              : modal.kind === "bite"
                ? "Make the first step a little easier. The rest will be waiting for you."
                : modal.kind === "item"
                  ? "An errand for today, or a step toward something bigger."
                  : modal.kind === "completedItem"
                    ? "Add something you already finished without changing what’s next in Do now."
                    : modal.kind === "project"
                      ? "Give your project a name. We’ll take it one step at a time."
                      : modal.kind === "import"
                        ? `This backup has ${modal.data.projects.length} projects, ${modal.data.items.length} items, ${modal.data.scheduledItems.length} scheduled items, ${modal.data.activityLog?.length ?? 0} logged activities, ${modal.data.diary?.length ?? 0} diary entries, ${(modal.data.routines?.length ?? 0) + (modal.data.weeklyItems?.length ?? 0)} routine items, and ${modal.data.deadlines?.length ?? 0} deadlines. It will replace all current workspace data.`
                        : modal.kind === "reset"
                          ? "This deletes all items, projects, logged activities, diary entries, routine items, deadlines, and history in this workspace. Export a backup first if you want to keep them."
                          : modal.kind === "delete"
                            ? modal.item.completedAt
                              ? "This permanently removes the item from your completed history. This can’t be undone."
                              : "This item will be removed from the project and queue. This can’t be undone."
                            : modal.kind === "deleteProject"
                              ? "This permanently deletes the project and its unfinished items, removing them from the active queue. Completed items will stay in your history."
                              : modal.kind === "completeProject"
                                ? state.items.some(
                                    (item) =>
                                      item.projectId === modal.project.id &&
                                      !item.completedAt &&
                                      !item.isPlaceholder,
                                  )
                                  ? "This will mark the project and its remaining items as completed and remove them from Do now. You can reopen the project later."
                                  : "Move this project to Completed. You can reopen it later."
                                : undefined
          }
          onClose={closeModal}
        >
          {modal.kind === "completeItem" && (
            <>
              <p className="confirm-item">{modal.item.title}</p>
              {modal.timing && (
                <>
                  <div className="completion-time-summary">
                    <Timer size={24} />
                    <div>
                      <span>Time spent</span>
                      <strong>
                        {formatElapsedTime(modal.timing.elapsedSeconds)}
                      </strong>
                    </div>
                  </div>
                  <p className="small muted">Timer paused while you choose.</p>
                </>
              )}
              {modal.item.points && (
                <PointsAmountField
                  points={modal.item.points}
                  value={completionAmount}
                  autoFocus={!modal.timing}
                  onChange={setCompletionAmount}
                  onSubmit={() => confirmCompletion(Boolean(modal.timing))}
                />
              )}
              {formError && (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="timed-completion-actions">
                {modal.timing ? (
                  <>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => confirmCompletion(true)}
                    >
                      <Check size={18} /> Save time &amp; complete
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => confirmCompletion(false)}
                    >
                      Complete without time
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => confirmCompletion(false)}
                  >
                    <Check size={18} /> Complete
                  </button>
                )}
                <button
                  type="button"
                  className="text-button"
                  onClick={closeModal}
                >
                  Keep working
                </button>
              </div>
            </>
          )}
          {[
            "item",
            "completedItem",
            "project",
            "bite",
            "rename",
            "points",
          ].includes(modal.kind) && (
            <form onSubmit={submitForm} className="sheet-form">
              {modal.kind === "item" && (
                <>
                  <div className="sheet-alternatives">
                    <button
                      type="button"
                      className="text-button schedule-instead"
                      onClick={() => setModal({ kind: "scheduled" })}
                    >
                      <CalendarDays size={16} />
                      Schedule an item for a date and time
                    </button>
                    <button
                      type="button"
                      className="text-button schedule-instead"
                      onClick={() => setModal({ kind: "deadline" })}
                    >
                      <Flag size={16} />
                      Add a deadline
                    </button>
                  </div>
                  <label>
                    What would you like to do?
                    <textarea
                      name="title"
                      placeholder="Something small is a good place to start…"
                      aria-describedby="add-item-keyboard-hint"
                      enterKeyHint="done"
                      onKeyDown={submitTaskOnEnter}
                      rows={3}
                      maxLength={500}
                      autoFocus
                      required
                    />
                  </label>
                  <p id="add-item-keyboard-hint" className="small muted">
                    Enter to add · Shift+Enter for a new line
                  </p>
                  <label>
                    A little step in
                    <select
                      name="projectId"
                      defaultValue={modal.projectId || ""}
                    >
                      <option value="">Just an errand</option>
                      {state.projects
                        .filter(
                          (p) =>
                            p.status !== "completed" ||
                            p.id === modal.projectId,
                        )
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                            {p.status === "inactive" ? " (upcoming)" : ""}
                          </option>
                        ))}
                    </select>
                  </label>
                  {modal.afterId && (
                    <p className="small muted">
                      Added directly after your selected step when using the
                      same project.
                    </p>
                  )}
                  <PointsFields />
                  <RecurringField />
                </>
              )}
              {modal.kind === "completedItem" && (
                <>
                  <label>
                    What did you complete?
                    <textarea
                      name="title"
                      placeholder="Something you finished just now…"
                      aria-describedby="completed-item-keyboard-hint"
                      enterKeyHint="done"
                      onKeyDown={submitTaskOnEnter}
                      rows={3}
                      maxLength={500}
                      autoFocus
                      required
                    />
                  </label>
                  <p id="completed-item-keyboard-hint" className="small muted">
                    Enter to log · Shift+Enter for a new line
                  </p>
                  <label>
                    Part of
                    <select name="projectId" defaultValue="">
                      <option value="">Just a one-off item</option>
                      {state.projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name}
                          {project.status === "inactive"
                            ? " (upcoming)"
                            : project.status === "completed"
                              ? " (completed)"
                              : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              {modal.kind === "project" && (
                <label>
                  Project name
                  <input
                    autoFocus
                    name="name"
                    placeholder="A little idea with room to grow"
                    maxLength={200}
                    required
                  />
                </label>
              )}
              {modal.kind === "rename" && (
                <>
                  <label>
                    Item name
                    <textarea
                      name="title"
                      defaultValue={modal.item.title}
                      placeholder={
                        modal.item.isPlaceholder
                          ? "What’s the next small step?"
                          : undefined
                      }
                      aria-describedby="edit-item-keyboard-hint"
                      enterKeyHint="done"
                      onKeyDown={submitTaskOnEnter}
                      rows={3}
                      maxLength={500}
                      autoFocus
                      required
                    />
                  </label>
                  <p id="edit-item-keyboard-hint" className="small muted">
                    {modal.item.isPlaceholder
                      ? "Enter to add"
                      : "Enter to save"}
                    {" · Shift+Enter for a new line"}
                  </p>
                  <PointsFields
                    key={modal.item.id}
                    points={modal.item.points}
                  />
                  <RecurringField checked={modal.item.recurring} />
                </>
              )}
              {modal.kind === "points" && (
                <>
                  <p className="confirm-item">{modal.item.title}</p>
                  <PointsFields points={modal.item.points} />
                </>
              )}
              {modal.kind === "bite" && current && (
                <>
                  <label>
                    <span className="field-step">01</span>What can you do right
                    now?
                    <textarea
                      name="first"
                      placeholder="A smaller first step…"
                      aria-describedby="take-bite-keyboard-hint"
                      enterKeyHint="done"
                      onKeyDown={submitTaskOnEnter}
                      rows={3}
                      maxLength={500}
                      data-autofocus
                      required
                    />
                  </label>
                  <div className="split-connector">
                    <ArrowDown size={18} />
                  </div>
                  <label>
                    <span className="field-step">02</span>What will you do after
                    that?
                    <textarea
                      name="remainder"
                      defaultValue={current.item.title}
                      placeholder="Leave the next little step here…"
                      aria-describedby="take-bite-keyboard-hint"
                      enterKeyHint="done"
                      onKeyDown={submitTaskOnEnter}
                      rows={3}
                      maxLength={500}
                      required
                    />
                  </label>
                  <p id="take-bite-keyboard-hint" className="small muted">
                    Enter to save · Shift+Enter for a new line
                  </p>
                  <div className="bite-explainer">
                    <Leaf size={17} />
                    <p>
                      {current.project
                        ? "The next step stays right after this one in your project."
                        : "The next step joins the end of your queue."}{" "}
                      Your first step stays open until you mark it completed.
                    </p>
                  </div>
                </>
              )}
              {formError && (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="sheet-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setModal(null)}
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit">
                  {modal.kind === "bite"
                    ? "Make it smaller"
                    : modal.kind === "completedItem"
                      ? "Log completed item"
                      : modal.kind === "project"
                        ? "Create project"
                        : modal.kind === "rename"
                          ? modal.item.isPlaceholder
                            ? "Add task"
                            : "Save changes"
                          : modal.kind === "points"
                            ? "Save points"
                            : "Add item"}
                  {modal.kind === "bite" ? (
                    <Scissors size={17} />
                  ) : modal.kind === "completedItem" ? (
                    <CircleCheck size={17} />
                  ) : modal.kind === "points" ? (
                    <Check size={17} />
                  ) : (
                    <Plus size={17} />
                  )}
                </button>
              </div>
            </form>
          )}
          {modal.kind === "completeProject" && (
            <>
              <p className="confirm-item">{modal.project.name}</p>
              {formError && (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="sheet-actions complete-project-confirm">
                <button
                  className="secondary-button"
                  onClick={() => setModal(null)}
                >
                  Keep project open
                </button>
                <button
                  className="primary-button"
                  onClick={() => {
                    try {
                      update((s) => {
                        const finishingCurrent =
                          currentQueueEntry(s)?.project?.id ===
                          modal.project.id;
                        const next = updateProject(s, modal.project.id, {
                          status: "completed",
                        });
                        return finishingCurrent ? presentReminder(next) : next;
                      });
                      setModal(null);
                      setSelectedItem(null);
                      setToast("Project marked complete.");
                      void playCompletionSound();
                    } catch (error) {
                      setFormError(
                        error instanceof Error
                          ? error.message
                          : "Could not complete this project. Please try again.",
                      );
                    }
                  }}
                >
                  <CircleCheck size={17} />
                  Mark project complete
                </button>
              </div>
            </>
          )}
          {modal.kind === "deleteProject" && (
            <>
              <p className="confirm-item">{modal.project.name}</p>
              {formError && (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="sheet-actions">
                <button
                  className="secondary-button"
                  onClick={() => setModal(null)}
                >
                  Keep project
                </button>
                <button
                  className="danger-button"
                  onClick={() => {
                    try {
                      update((s) => deleteProject(s, modal.project.id));
                      setModal(null);
                      setToast("Project deleted. Completed items kept.");
                      if (screen === "project") {
                        if (modal.project.status === "completed") {
                          navigate("completed", "projects");
                        } else {
                          setProjectTab(modal.project.status);
                          navigate("projects");
                        }
                      }
                    } catch (error) {
                      setFormError(
                        error instanceof Error
                          ? error.message
                          : "Could not delete this project. Please try again.",
                      );
                    }
                  }}
                >
                  <Trash2 size={17} />
                  Delete project
                </button>
              </div>
            </>
          )}
          {modal.kind === "delete" && (
            <>
              <p className="confirm-item">{modal.item.title}</p>
              {formError && (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="sheet-actions">
                <button
                  className="secondary-button"
                  onClick={() => setModal(null)}
                >
                  Keep item
                </button>
                <button
                  className="danger-button"
                  onClick={() =>
                    submit(
                      (s) => deleteItem(s, modal.item.id),
                      modal.item.completedAt
                        ? "Completed item removed."
                        : "Item removed.",
                    )
                  }
                >
                  <Trash2 size={17} />
                  Remove item
                </button>
              </div>
            </>
          )}
          {modal.kind === "reset" && (
            <div className="sheet-actions">
              <button
                className="secondary-button"
                onClick={() => setModal(null)}
              >
                Keep my space
              </button>
              <button
                className="danger-button"
                onClick={() => {
                  const empty = createEmptyState();
                  // Keep this week's goal; its history described the cleared items.
                  const goal = rollPointsWeek(state).pointsGoal;
                  update({
                    ...empty,
                    activityLog: [],
                    focusMode: null,
                    diary: [],
                    routines: [],
                    weeklyItems: [],
                    deadlines: [],
                    pointsGoal: goal ? { ...goal, history: [] } : null,
                    profile: state.profile,
                    settings: state.settings,
                  });
                  setModal(null);
                  navigate("home");
                  setToast("A fresh start. One little step at a time.");
                }}
              >
                Reset everything
              </button>
            </div>
          )}
          {modal.kind === "import" && (
            <>
              {formError && (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="sheet-actions">
                <button
                  className="secondary-button"
                  onClick={() => setModal(null)}
                  disabled={restoring}
                >
                  Cancel
                </button>
                <button
                  className="danger-button"
                  disabled={restoring}
                  onClick={async () => {
                    setRestoring(true);
                    setFormError("");
                    try {
                      await workspace.restoreBackup({
                        ...modal.data,
                        activityLog: modal.data.activityLog ?? [],
                        focusMode: modal.data.focusMode ?? null,
                        diary: modal.data.diary ?? [],
                        routines: modal.data.routines ?? [],
                        weeklyItems: modal.data.weeklyItems ?? [],
                        deadlines: modal.data.deadlines ?? [],
                        pointsGoal: modal.data.pointsGoal ?? null,
                      });
                      setModal(null);
                      navigate("home");
                      setToast("Your workspace has been restored.");
                    } catch (error) {
                      setFormError(
                        error instanceof Error
                          ? error.message
                          : "Could not restore this backup. Please try again.",
                      );
                    } finally {
                      setRestoring(false);
                    }
                  }}
                >
                  {restoring ? (
                    <>
                      <LoaderCircle className="spin" size={17} />
                      Restoring…
                    </>
                  ) : (
                    "Replace current data"
                  )}
                </button>
              </div>
            </>
          )}
        </Sheet>
      )}
    </div>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="muted">{description}</p>
      </div>
      {action}
    </header>
  );
}

function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}

function ProjectNotesForm({
  project,
  inputId,
  onSave,
  onClose,
}: {
  project: Project;
  inputId: string;
  onSave: (notes: string) => void;
  onClose?: () => void;
}) {
  return (
    <form
      className={`project-notes${onClose ? " focus-project-notes" : ""}`}
      aria-label={`Project notes for ${project.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(String(new FormData(event.currentTarget).get("projectNotes")));
      }}
    >
      <div className="project-notes-heading">
        <span className="project-notes-icon" aria-hidden="true">
          <NotebookPen size={19} />
        </span>
        <div>
          <h2>Project notes</h2>
          <p>Keep the story of your progress in one place.</p>
        </div>
        {onClose && (
          <button
            type="button"
            className="icon-button project-notes-close"
            aria-label="Hide project notes"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        )}
      </div>
      <label className="sr-only" htmlFor={inputId}>
        Project notes
      </label>
      <textarea
        id={inputId}
        name="projectNotes"
        defaultValue={project.notes ?? ""}
        maxLength={MAX_PROJECT_NOTES_LENGTH}
        rows={6}
        placeholder="What’s been done, what changed, decisions, links, or anything you want to remember…"
      />
      <div className="project-notes-footer">
        <p>These notes stay with this project, even after it’s completed.</p>
        <button type="submit" className="secondary-button">
          <Check size={17} />
          Save notes
        </button>
      </div>
    </form>
  );
}

function ProjectCompletedItemsPanel({
  project,
  items,
  onClose,
}: {
  project: Project;
  items: Item[];
  onClose: () => void;
}) {
  return (
    <section className="focus-project-completed">
      <div className="project-notes-heading">
        <span className="project-notes-icon" aria-hidden="true">
          <CheckCheck size={19} />
        </span>
        <div>
          <h2>Completed in this project</h2>
          <p>
            {items.length} {items.length === 1 ? "item" : "items"} completed so
            far.
          </p>
        </div>
        <button
          type="button"
          className="icon-button project-notes-close"
          aria-label="Hide project completed items"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      {items.length ? (
        <ul className="focus-completed-list">
          {items.map((item) => (
            <li className="focus-completed-item" key={item.id}>
              <span className="focus-completed-check" aria-hidden="true">
                <Check size={15} />
              </span>
              <div>
                <strong>{item.title}</strong>
                <p>
                  Completed {formatDate(item.completedAt!, true)}
                  {item.timeSpentSeconds !== undefined && (
                    <span>
                      <Timer size={12} />
                      {formatElapsedTime(item.timeSpentSeconds)} spent
                    </span>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="focus-completed-empty">
          Nothing completed yet. Your finished project items will appear here.
        </p>
      )}
      <p className="sr-only">Completed items for {project.name}</p>
    </section>
  );
}

function ProjectItem({
  item,
  index,
  count,
  selected,
  onSelect,
  onRename,
  onPoints,
  onDelete,
  onDuplicate,
  onReorder,
  onMove,
}: {
  item: Item;
  index: number;
  count: number;
  selected: boolean;
  onSelect: () => void;
  onRename: () => void;
  onPoints: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onReorder: (direction: "up" | "down") => void;
  onMove: (targetId: string) => void;
}) {
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const drag = useRef<{
    timer: number;
    active: boolean;
    target?: string;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(
    () => () => {
      if (drag.current) clearTimeout(drag.current.timer);
    },
    [],
  );
  function startDrag(e: ReactPointerEvent<HTMLButtonElement>) {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      active: false,
      timer: window.setTimeout(() => {
        if (drag.current) {
          drag.current.active = true;
          setDragging(true);
        }
      }, 250),
    };
  }
  function moveDrag(e: ReactPointerEvent<HTMLButtonElement>) {
    if (!drag.current?.active) return;
    const target = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-item-id]")
      ?.getAttribute("data-item-id");
    if (target) drag.current.target = target;
    document
      .querySelectorAll(".drop-target")
      .forEach((el) => el.classList.remove("drop-target"));
    if (target && target !== item.id)
      document
        .querySelector(`[data-item-id="${CSS.escape(target)}"]`)
        ?.classList.add("drop-target");
  }
  function endDrag() {
    if (drag.current) {
      clearTimeout(drag.current.timer);
      if (
        drag.current.active &&
        drag.current.target &&
        drag.current.target !== item.id
      )
        onMove(drag.current.target);
    }
    drag.current = null;
    setDragging(false);
    document
      .querySelectorAll(".drop-target")
      .forEach((el) => el.classList.remove("drop-target"));
  }
  return (
    <div
      className={`project-item ${selected ? "selected" : ""} ${dragging ? "dragging" : ""}`}
      data-item-id={item.id}
      onPointerDown={(e) => {
        swiped.current = false;
        if (
          !(e.target as HTMLElement).closest(
            ".drag-handle, .item-actions, .item-number",
          )
        )
          swipe.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        if (
          swipe.current &&
          e.clientX - swipe.current.x < -70 &&
          Math.abs(e.clientY - swipe.current.y) < 45
        ) {
          swiped.current = true;
          onDelete();
        }
        swipe.current = null;
      }}
      onPointerCancel={() => {
        swipe.current = null;
      }}
    >
      <button
        className="drag-handle"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        aria-label={`Hold to reorder ${item.title}`}
      >
        <GripVertical size={18} />
      </button>
      <button
        className="item-number"
        onClick={onSelect}
        aria-label={`Select step ${index + 1}`}
        aria-pressed={selected}
      >
        {selected ? <Check size={14} /> : String(index + 1).padStart(2, "0")}
      </button>
      <div className="item-main">
        <button
          className="item-title"
          onClick={() => {
            if (!swiped.current) onRename();
          }}
        >
          {item.recurring && (
            <span className="recurring-mark" title="Recurring item">
              <Repeat size={13} aria-hidden="true" />
              <span className="sr-only">Recurring: </span>
            </span>
          )}
          {item.title}
        </button>
        <button
          className={`item-points${item.points ? "" : " is-empty"}`}
          aria-label={
            item.points
              ? `Points for ${item.title}: ${describePoints(item.points)}`
              : `Set points for ${item.title}`
          }
          onClick={() => {
            if (!swiped.current) onPoints();
          }}
        >
          <Star size={12} aria-hidden="true" />
          {item.points ? shortPoints(item.points) : "Points"}
        </button>
      </div>
      <div className="item-actions">
        <div className="reorder-buttons">
          <button
            className="icon-button"
            aria-label={`Move ${item.title} up`}
            disabled={index === 0}
            onClick={() => onReorder("up")}
          >
            <ArrowUp size={15} />
          </button>
          <button
            className="icon-button"
            aria-label={`Move ${item.title} down`}
            disabled={index === count - 1}
            onClick={() => onReorder("down")}
          >
            <ArrowDown size={15} />
          </button>
        </div>
        <div className="item-secondary-actions">
          <DuplicateButton item={item} onDuplicate={onDuplicate} />
          <button
            className="icon-button subtle-delete"
            aria-label={`Delete ${item.title}`}
            onClick={onDelete}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

function RecurringField({ checked = false }: { checked?: boolean }) {
  return (
    <label className="recurring-field">
      <input type="checkbox" name="recurring" defaultChecked={checked} />
      <span>
        <strong>Recurring item</strong>
        <small>
          Keeps coming back after you complete it, until you choose “Complete
          recurring item &amp; move on.”
        </small>
      </span>
    </label>
  );
}

function DuplicateButton({
  item,
  onDuplicate,
}: {
  item: Item;
  onDuplicate: () => void;
}) {
  return (
    <button
      className="icon-button duplicate-item"
      aria-label={`Duplicate ${item.title}`}
      title="Duplicate item"
      onClick={onDuplicate}
    >
      <Copy size={17} />
    </button>
  );
}

function Avatar({
  profile,
  large = false,
}: {
  profile: AppState["profile"];
  large?: boolean;
}) {
  return (
    <span className={`avatar${large ? " large-avatar" : ""}`}>
      {profile.avatarUrl ? (
        <img src={profile.avatarUrl} alt="Your profile" />
      ) : (
        profile.name.slice(0, 1).toUpperCase() || "Y"
      )}
    </span>
  );
}
