// The browser's own words for "no connection" mean nothing to an organizer.
export const plainReason = (message: string) =>
  message
    .replace(/(TypeError: )?(Failed to fetch|Load failed|NetworkError).*$/, "Check your connection.")
    .replace(/canceling statement due to statement timeout.*$/, "It took too long. Try again.");

export const NOT_FOUND = "Tournament not found.";

// Why a page didn't load. The database's own words never reach the page: the
// caller logs them and shows this.
export function loadReason(message: string): string {
  const known = [NOT_FOUND, "Check your connection.", "It took too long. Try again."];
  const plain = plainReason(message);
  return known.find((k) => plain.endsWith(k)) ?? "Something went wrong on our side.";
}

// The database turns down a change from someone without the role by changing
// nothing, and reports no error. Ask every save for the rows it changed
// (`.select("id")`) and read it through here, so the page never claims a
// change that didn't happen.
export function refusal(reply: { data: unknown[] | null; error: { message: string } | null }): { message: string; unchanged?: true } | null {
  if (reply.error) return { message: plainReason(reply.error.message) };
  if (reply.data?.length === 0) {
    return { message: "Nothing was changed. It may already be gone, or your role may not allow it.", unchanged: true };
  }
  return null;
}
