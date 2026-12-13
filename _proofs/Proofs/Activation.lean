/-!
# The read-only warning

Models `activate` (`src/extension.ts`).
-/

namespace Activation

/-- `hasWriteAccess` stays false when the extension is disabled -/
def writeAccess (enabled lockedElsewhere : Bool) : Bool := enabled && !lockedElsewhere

/-- `showReadOnlyUI`, which blames another instance -/
def warns (enabled lockedElsewhere : Bool) : Bool := enabled && !writeAccess enabled lockedElsewhere

/-- The warning is shown only when another instance holds the lock -/
theorem warns_only_if_locked (enabled locked : Bool) (h : warns enabled locked = true) :
    locked = true := by
  cases enabled <;> cases locked <;> simp_all [warns, writeAccess]

/-- When enabled, every held lock is reported -/
theorem warns_iff_locked_when_enabled (locked : Bool) : warns true locked = locked := by
  cases locked <;> rfl

end Activation
