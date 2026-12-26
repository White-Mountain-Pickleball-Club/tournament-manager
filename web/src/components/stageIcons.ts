import {
  BookOpen,
  CalendarDays,
  CheckCheck,
  ClipboardList,
  FileText,
  Flag,
  Hammer,
  Heart,
  Hourglass,
  LayoutGrid,
  MapPin,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Send,
  Contact,
  Ticket,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { RowIcon, Stage } from "../lib/tournamentStage";

// Icons for the stage picker, the button row and All tools. One place, so the
// row and the menus never disagree about which picture means what.
export const STAGE_ICON: Record<Stage, LucideIcon> = {
  build: Hammer,
  signups: Users,
  setup: ClipboardList,
  run: Play,
  wrapup: Flag,
};

export const ROW_ICON: Record<RowIcon, LucideIcon> = {
  pin: MapPin,
  plus: Plus,
  send: Send,
  edit: Pencil,
  redo: RotateCcw,
  contacts: Contact,
  people: Users,
  waitlist: Hourglass,
  coupon: Ticket,
  schedule: CalendarDays,
  check: CheckCheck,
  briefing: BookOpen,
  courts: LayoutGrid,
  report: FileText,
  thanks: Heart,
};

export { LayoutGrid as AllToolsIcon };
