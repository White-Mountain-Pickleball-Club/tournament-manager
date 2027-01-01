import { dropLate, useLateResults } from "../lib/offerActivity";
import { OffScreenNotice } from "./OffScreenNotice";

/** Says what a waitlist action did when its own screen is no longer open. */
export function LateResults() {
  return (
    <>
      {useLateResults().map((r) => (
        <OffScreenNotice key={r.id} message={r.text} failed={r.failed} onDone={() => dropLate(r.id)} />
      ))}
    </>
  );
}
