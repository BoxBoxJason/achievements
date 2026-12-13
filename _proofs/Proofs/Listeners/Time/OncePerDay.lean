/-!
# One night owl / early bird session per day

Models `trackTimeOfDaySessionOnce` (`src/listeners/time.ts`): the window is in
local hours, the deduplication key is the UTC date.
-/

namespace OncePerDay

/-- `(last tracked date, sessions)` -/
def track (s : Option Nat × Nat) (utcDate : Nat) : Option Nat × Nat :=
  if s.1 = some utcDate then s else (some utcDate, s.2 + 1)

/-- At most one session per UTC date -/
theorem once_per_utc_date (s : Option Nat × Nat) (d : Nat) :
    track (track s d) d = track s d := by
  unfold track
  split
  · rename_i h; simp
  · simp

end OncePerDay
