export type NamedPlayer = { id: string; first_name: string | null; last_name: string | null };

export function fullName(p: NamedPlayer): string {
  return `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || "Unnamed player";
}
